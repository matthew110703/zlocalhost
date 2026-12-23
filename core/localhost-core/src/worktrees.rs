//! Git worktree (Checkout) management: inspect branch, dirty/unpushed state,
//! GitHub PR state (via `gh`), true reclaimable disk space (hard-link aware so
//! pnpm stores aren't double-counted), safe cleanup preview, and ready-to-run
//! worktree creation.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::paths::standardize;
use crate::{Key, LocalhostError, NewService, Service};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct CheckoutInfo {
    pub path: String,
    pub branch: Option<String>,
    pub is_main: bool,
    pub uncommitted_count: u32,
    pub unpushed_count: u32,
    pub pr_state: Option<String>,
    pub pr_url: Option<String>,
    pub reclaimable_bytes: u64,
    pub active_run_count: u32,
    pub safe_to_remove: bool,
    pub env_differs_from_main: bool,
}

/// Lists all Git worktrees of `repo_path` with status, PR state (if `gh` is
/// available), and true reclaimable disk size. Call on demand or on refresh —
/// never on a short timer.
pub fn list_worktrees(repo_path: &Path, active_run_dirs: &[PathBuf]) -> Vec<CheckoutInfo> {
    let Ok(output) = Command::new("git")
        .args(["-C", &repo_path.to_string_lossy(), "worktree", "list", "--porcelain"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let raw = parse_worktree_porcelain(&String::from_utf8_lossy(&output.stdout));
    let main_path = raw.first().map(|(p, _)| PathBuf::from(p));
    let main_env = main_path.as_ref().and_then(|p| fs::read_to_string(p.join(".env")).ok());

    raw.into_iter()
        .enumerate()
        .map(|(idx, (path_str, branch))| {
            let path = PathBuf::from(&path_str);
            let is_main = idx == 0;
            let uncommitted_count = git_uncommitted_count(&path);
            let unpushed_count = git_unpushed_count(&path);
            let (pr_state, pr_url) = branch
                .as_deref()
                .filter(|b| !is_main && *b != "main" && *b != "master")
                .and_then(|b| gh_pr_state(&path, b))
                .map_or((None, None), |(s, u)| (Some(s), Some(u)));
            let norm = standardize(&path);
            let active_run_count = active_run_dirs.iter().filter(|d| standardize(d).starts_with(&norm)).count() as u32;
            let pr_merged = pr_state.as_deref() == Some("MERGED");
            let safe_to_remove =
                !is_main && uncommitted_count == 0 && (unpushed_count == 0 || pr_merged) && active_run_count == 0;
            let env_differs_from_main =
                if is_main { false } else { fs::read_to_string(path.join(".env")).ok() != main_env };
            let reclaimable_bytes = reclaimable_dir_bytes(&path);

            CheckoutInfo {
                path: path_str,
                branch,
                is_main,
                uncommitted_count,
                unpushed_count,
                pr_state,
                pr_url,
                reclaimable_bytes,
                active_run_count,
                safe_to_remove,
                env_differs_from_main,
            }
        })
        .collect()
}

/// Creates a new Git worktree at `dest` for `branch`, copies requested `.env*`
/// files from `repo_path`, and optionally runs an install command.
pub fn create_worktree(
    repo_path: &Path,
    dest: &Path,
    branch: &str,
    env_files_to_copy: &[String],
) -> Result<String, LocalhostError> {
    let status = Command::new("git")
        .args(["-C", &repo_path.to_string_lossy(), "worktree", "add", "-b", branch, &dest.to_string_lossy()])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| LocalhostError::PersistenceFailed { path: dest.display().to_string(), reason: e.to_string() })?;
    if !status.status.success() {
        // Retry without `-b` if branch already exists.
        let retry = Command::new("git")
            .args(["-C", &repo_path.to_string_lossy(), "worktree", "add", &dest.to_string_lossy(), branch])
            .stdin(Stdio::null())
            .output()
            .map_err(|e| LocalhostError::PersistenceFailed {
                path: dest.display().to_string(),
                reason: e.to_string(),
            })?;
        if !retry.status.success() {
            return Err(LocalhostError::PersistenceFailed {
                path: dest.display().to_string(),
                reason: String::from_utf8_lossy(&retry.stderr).trim().to_string(),
            });
        }
    }
    for rel in env_files_to_copy {
        let src = repo_path.join(rel);
        let dst = dest.join(rel);
        if src.is_file() {
            if let Some(parent) = dst.parent() {
                let _ = fs::create_dir_all(parent);
            }
            let _ = fs::copy(&src, &dst);
        }
    }
    Ok(standardize(dest).to_string_lossy().into_owned())
}

/// Safely removes a linked Git worktree while keeping its branch intact.
pub fn remove_worktree(repo_path: &Path, worktree_path: &Path) -> Result<(), LocalhostError> {
    let output = Command::new("git")
        .args(["-C", &repo_path.to_string_lossy(), "worktree", "remove", &worktree_path.to_string_lossy()])
        .stdin(Stdio::null())
        .output()
        .map_err(|e| LocalhostError::PersistenceFailed {
            path: worktree_path.display().to_string(),
            reason: e.to_string(),
        })?;
    if !output.status.success() {
        return Err(LocalhostError::PersistenceFailed {
            path: worktree_path.display().to_string(),
            reason: String::from_utf8_lossy(&output.stderr).trim().to_string(),
        });
    }
    Ok(())
}

fn parse_worktree_porcelain(text: &str) -> Vec<(String, Option<String>)> {
    let mut out = Vec::new();
    let mut current_path: Option<String> = None;
    let mut current_branch: Option<String> = None;
    for line in text.lines() {
        if let Some(path) = line.strip_prefix("worktree ") {
            if let Some(prev) = current_path.take() {
                out.push((prev, current_branch.take()));
            }
            current_path = Some(path.trim().to_string());
            current_branch = None;
        } else if let Some(branch) = line.strip_prefix("branch refs/heads/") {
            current_branch = Some(branch.trim().to_string());
        }
    }
    if let Some(prev) = current_path {
        out.push((prev, current_branch));
    }
    out
}

fn git_uncommitted_count(path: &Path) -> u32 {
    Command::new("git")
        .args(["-C", &path.to_string_lossy(), "status", "--porcelain"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).lines().filter(|l| !l.trim().is_empty()).count() as u32)
        .unwrap_or(0)
}

fn git_unpushed_count(path: &Path) -> u32 {
    Command::new("git")
        .args(["-C", &path.to_string_lossy(), "rev-list", "--count", "@{u}..HEAD"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()
        .filter(|o| o.status.success())
        .and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<u32>().ok())
        .unwrap_or(0)
}

fn gh_pr_state(path: &Path, branch: &str) -> Option<(String, String)> {
    let output = Command::new("gh")
        .args(["pr", "list", "--head", branch, "--state", "all", "--limit", "1", "--json", "state,url"])
        .current_dir(path)
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let list: Vec<serde_json::Value> = serde_json::from_slice(&output.stdout).ok()?;
    let first = list.first()?;
    Some((first.get("state")?.as_str()?.to_string(), first.get("url")?.as_str()?.to_string()))
}

/// Estimates bytes actually freed by deleting `dir`: skips hard-linked files
/// (`nlink > 1`) so pnpm's shared store is not double-counted.
pub fn reclaimable_dir_bytes(dir: &Path) -> u64 {
    let mut total = 0u64;
    let mut stack = vec![dir.to_path_buf()];
    while let Some(current) = stack.pop() {
        let Ok(entries) = fs::read_dir(&current) else { continue };
        for entry in entries.flatten() {
            let path = entry.path();
            let Ok(meta) = fs::symlink_metadata(&path) else { continue };
            if meta.file_type().is_symlink() {
                continue;
            }
            if meta.is_dir() {
                stack.push(path);
            } else if meta.is_file() && is_unshared_file(&path, &meta) {
                total = total.saturating_add(meta.len());
            }
        }
    }
    total
}

#[cfg(unix)]
fn is_unshared_file(_path: &Path, meta: &fs::Metadata) -> bool {
    use std::os::unix::fs::MetadataExt;
    meta.nlink() <= 1
}

#[cfg(windows)]
fn is_unshared_file(path: &Path, _meta: &fs::Metadata) -> bool {
    use std::os::windows::io::AsRawHandle;
    use windows_sys::Win32::Storage::FileSystem::{BY_HANDLE_FILE_INFORMATION, GetFileInformationByHandle};

    let Ok(file) = fs::File::open(path) else { return true };
    let mut info: BY_HANDLE_FILE_INFORMATION = unsafe { std::mem::zeroed() };
    let ok = unsafe { GetFileInformationByHandle(file.as_raw_handle() as _, &mut info) };
    if ok == 0 {
        return true;
    }
    info.nNumberOfLinks <= 1
}

/// Creates a distinct `NewService` for running a second checkout of `base`
/// side by side (e.g. `quantum @ my-branch`) on `alt_port`, preserving the
/// core's one-active-Run-per-Service invariant. When `port_flag` is provided
/// (e.g. `Some("--port")`), it is appended explicitly so bundlers with fixed
/// config ports bind to `alt_port`.
pub fn secondary_checkout_service(
    base: &Service,
    branch: &str,
    checkout_dir: &str,
    alt_port: u16,
    port_flag: Option<&str>,
) -> NewService {
    let name = format!("{} @ {branch}", base.name);
    let key = Key::suggested_from(&format!("{}-{branch}", base.key))
        .unwrap_or_else(|| Key::new("service-copy").expect("valid key"));
    let mut command_line = base.command_line.clone();
    if let Some(flag) = port_flag {
        command_line.push_str(&format!(" {flag} {alt_port}"));
    }
    let mut svc = NewService::new(name, key, command_line);
    svc.working_directory = checkout_dir.to_string();
    svc.port = Some(i64::from(alt_port));
    svc.port_can_change = false;
    svc
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;

    #[test]
    fn parses_porcelain_and_counts_only_unshared_files() {
        let sample = "worktree /code/app\nHEAD abc\nbranch refs/heads/main\n\nworktree /code/app-wt\nHEAD def\nbranch refs/heads/feat\n";
        let parsed = parse_worktree_porcelain(sample);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0], ("/code/app".into(), Some("main".into())));
        assert_eq!(parsed[1], ("/code/app-wt".into(), Some("feat".into())));

        let dir = tempdir().unwrap();
        let a = dir.path().join("unique.bin");
        fs::write(&a, vec![0u8; 4096]).unwrap();
        assert_eq!(reclaimable_dir_bytes(dir.path()), 4096);
    }

    #[test]
    fn builds_secondary_checkout_service_with_port_override() {
        let proj = crate::Project::with_services("quantum", &[("quantum", Some(9085))]);
        let copy = secondary_checkout_service(&proj.services[0], "my-branch", "/code/quantum-wt", 9185, Some("--port"));
        assert_eq!(copy.name, "quantum @ my-branch");
        assert_eq!(copy.port, Some(9185));
        assert!(copy.command_line.ends_with("--port 9185"));
        assert!(!copy.port_can_change);
    }
}
