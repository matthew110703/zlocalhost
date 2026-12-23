//! Watched workspace root folders: recursively discovers Git repositories
//! (grouping worktrees of the same repository together) and tracks dismissed
//! finds so they stay dismissed.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::detection::{ProjectScanner, ServiceSuggestion};
use crate::paths::{expand_tilde, standardize};
use crate::{LocalhostError, Project};

const FILE_NAME: &str = "roots.json";
const MAX_REPOS: usize = 500;
const SKIP_DIRS: [&str; 15] = [
    "node_modules",
    "bower_components",
    "vendor",
    "venv",
    "virtualenv",
    "env",
    "__pycache__",
    "site-packages",
    "target",
    "dist",
    "build",
    "out",
    "coverage",
    "Pods",
    "DerivedData",
];

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct WorkspaceRootsConfig {
    pub roots: Vec<String>,
    pub dismissed: Vec<String>,
}

/// A Git repository discovered under a watched root, grouping its main
/// checkout and any Git worktrees into one candidate Project.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct DiscoveredRepository {
    pub name: String,
    pub path: String,
    pub checkouts: Vec<String>,
    pub suggestions: Vec<ServiceSuggestion>,
}

pub struct WorkspaceRoots {
    path: PathBuf,
}

impl WorkspaceRoots {
    pub fn open(storage_root: &Path) -> WorkspaceRoots {
        WorkspaceRoots { path: storage_root.join(FILE_NAME) }
    }

    pub fn load(&self) -> WorkspaceRootsConfig {
        fs::read(&self.path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default()
    }

    pub fn save(&self, config: &WorkspaceRootsConfig) -> Result<(), LocalhostError> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| LocalhostError::PersistenceFailed {
                path: self.path.display().to_string(),
                reason: e.to_string(),
            })?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(config).expect("serialize roots");
        fs::write(&tmp, bytes).and_then(|()| fs::rename(&tmp, &self.path)).map_err(|e| {
            LocalhostError::PersistenceFailed { path: self.path.display().to_string(), reason: e.to_string() }
        })
    }

    pub fn add_root(&self, root: &str) -> Result<WorkspaceRootsConfig, LocalhostError> {
        let norm = standardize(Path::new(&expand_tilde(root.trim()))).to_string_lossy().into_owned();
        let mut config = self.load();
        if !config.roots.iter().any(|r| r == &norm) {
            config.roots.push(norm);
        }
        self.save(&config)?;
        Ok(config)
    }

    pub fn remove_root(&self, root: &str) -> Result<WorkspaceRootsConfig, LocalhostError> {
        let mut config = self.load();
        config.roots.retain(|r| r != root);
        self.save(&config)?;
        Ok(config)
    }

    pub fn dismiss(&self, repo_path: &str) -> Result<WorkspaceRootsConfig, LocalhostError> {
        let norm = standardize(Path::new(repo_path)).to_string_lossy().into_owned();
        let mut config = self.load();
        if !config.dismissed.iter().any(|d| d == &norm) {
            config.dismissed.push(norm);
        }
        self.save(&config)?;
        Ok(config)
    }

    pub fn undismiss(&self, repo_path: &str) -> Result<WorkspaceRootsConfig, LocalhostError> {
        let norm = standardize(Path::new(repo_path)).to_string_lossy().into_owned();
        let mut config = self.load();
        config.dismissed.retain(|d| d != &norm && d != repo_path);
        self.save(&config)?;
        Ok(config)
    }

    /// Walks every configured root, finds Git repositories, groups worktrees
    /// sharing a common `.git` directory, and skips already-configured or
    /// dismissed repositories.
    pub fn discover(&self, existing_projects: &[Project]) -> Vec<DiscoveredRepository> {
        let config = self.load();
        let dismissed: BTreeSet<String> = config.dismissed.into_iter().collect();
        let existing: BTreeSet<String> =
            existing_projects.iter().map(|p| standardize(Path::new(&p.path)).to_string_lossy().into_owned()).collect();

        let mut grouped: BTreeMap<String, Vec<String>> = BTreeMap::new();
        for root in &config.roots {
            let root_path = PathBuf::from(root);
            if root_path.is_dir() {
                walk_git_repos(&root_path, &mut grouped);
            }
        }

        let scanner = ProjectScanner::default();
        grouped
            .into_values()
            .filter_map(|mut checkouts| {
                checkouts.sort();
                checkouts.dedup();
                let main_path = checkouts.first()?.clone();
                if dismissed.contains(&main_path) || existing.contains(&main_path) {
                    return None;
                }
                let name = Path::new(&main_path)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| main_path.clone());
                let suggestions = scanner.scan_folder(&main_path);
                Some(DiscoveredRepository { name, path: main_path, checkouts, suggestions })
            })
            .collect()
    }
}

fn walk_git_repos(dir: &Path, grouped: &mut BTreeMap<String, Vec<String>>) {
    if grouped.len() >= MAX_REPOS {
        return;
    }
    let dot_git = dir.join(".git");
    if dot_git.exists() {
        let common = common_git_dir(&dot_git).unwrap_or_else(|| standardize(dir).to_string_lossy().into_owned());
        grouped.entry(common).or_default().push(standardize(dir).to_string_lossy().into_owned());
        return;
    }
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with('.') || SKIP_DIRS.contains(&name.as_ref()) {
            continue;
        }
        walk_git_repos(&path, grouped);
    }
}

/// Resolves the common `.git` directory for both normal repos (`.git/` dir)
/// and linked Git worktrees (`.git` file containing `gitdir: .../worktrees/<name>`).
fn common_git_dir(dot_git: &Path) -> Option<String> {
    if dot_git.is_dir() {
        return Some(standardize(dot_git).to_string_lossy().into_owned());
    }
    let text = fs::read_to_string(dot_git).ok()?;
    let gitdir_raw = text.lines().find_map(|l| l.trim().strip_prefix("gitdir:"))?.trim();
    let gitdir = if Path::new(gitdir_raw).is_absolute() {
        PathBuf::from(gitdir_raw)
    } else {
        dot_git.parent()?.join(gitdir_raw)
    };
    let gitdir = standardize(&gitdir);
    if let Ok(commondir) = fs::read_to_string(gitdir.join("commondir")) {
        let common = gitdir.join(commondir.trim());
        return Some(standardize(&common).to_string_lossy().into_owned());
    }
    Some(gitdir.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;

    #[test]
    fn groups_worktrees_and_respects_dismissed() {
        let storage = tempdir().unwrap();
        let ws = tempdir().unwrap();
        let main_repo = ws.path().join("frontend/remotes/quantum");
        let wt_repo = ws.path().join("worktrees/quantum-feat");
        fs::create_dir_all(main_repo.join(".git/worktrees/quantum-feat")).unwrap();
        fs::write(main_repo.join(".git/worktrees/quantum-feat/commondir"), "../..\n").unwrap();
        fs::create_dir_all(&wt_repo).unwrap();
        fs::write(
            wt_repo.join(".git"),
            format!("gitdir: {}\n", main_repo.join(".git/worktrees/quantum-feat").display()),
        )
        .unwrap();

        let roots = WorkspaceRoots::open(storage.path());
        roots.add_root(ws.path().to_str().unwrap()).unwrap();
        let found = roots.discover(&[]);
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].checkouts.len(), 2);

        roots.dismiss(&found[0].path).unwrap();
        assert!(roots.discover(&[]).is_empty());
    }
}
