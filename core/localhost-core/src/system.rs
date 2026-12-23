//! On-demand System view snapshot: disk usage (with warning threshold), memory,
//! and heaviest processes. Never polled in the background.

use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ProcessUsage {
    pub pid: u32,
    pub name: String,
    pub memory_mb: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct WindowsDiagnostics {
    pub long_paths_enabled: bool,
    pub git_long_paths_enabled: bool,
    pub guidance: Option<String>,
}

/// Checks Windows long-path support (`LongPathsEnabled` registry key and Git
/// `core.longpaths`). Always returns enabled on non-Windows platforms.
pub fn check_windows_environment() -> WindowsDiagnostics {
    #[cfg(not(windows))]
    {
        WindowsDiagnostics { long_paths_enabled: true, git_long_paths_enabled: true, guidance: None }
    }
    #[cfg(windows)]
    {
        let os_ok = Command::new("reg")
            .args(["query", r"HKLM\SYSTEM\CurrentControlSet\Control\FileSystem", "/v", "LongPathsEnabled"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()
            .is_some_and(|o| String::from_utf8_lossy(&o.stdout).contains("0x1"));
        let git_ok = Command::new("git")
            .args(["config", "--get", "core.longpaths"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
            .ok()
            .is_some_and(|o| String::from_utf8_lossy(&o.stdout).trim().eq_ignore_ascii_case("true"));
        let guidance = if os_ok && git_ok {
            None
        } else {
            Some(
                "Enable Windows LongPathsEnabled and run `git config --global core.longpaths true` to avoid 260-character path errors in worktrees."
                    .into(),
            )
        };
        WindowsDiagnostics { long_paths_enabled: os_ok, git_long_paths_enabled: git_ok, guidance }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct SystemSnapshot {
    pub disk_free_gb: u64,
    pub disk_total_gb: u64,
    pub disk_used_percent: u8,
    pub disk_warning: bool,
    pub heaviest_processes: Vec<ProcessUsage>,
}

/// Samples disk usage and top processes on demand.
pub fn sample_system(disk_warning_threshold_percent: u8) -> SystemSnapshot {
    let (disk_free_gb, disk_total_gb, disk_used_percent) = sample_disk();
    let disk_warning = disk_used_percent >= disk_warning_threshold_percent;
    let heaviest_processes = sample_heaviest_processes();
    SystemSnapshot { disk_free_gb, disk_total_gb, disk_used_percent, disk_warning, heaviest_processes }
}

#[cfg(windows)]
fn sample_disk() -> (u64, u64, u8) {
    let Ok(output) = Command::new("powershell")
        .args(["-NoProfile", "-Command", "$d = Get-PSDrive C; Write-Output \"$($d.Free) $($d.Used)\""])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return (0, 0, 0);
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let mut parts = text.split_whitespace();
    let free = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let used = parts.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0);
    let total = free.saturating_add(used);
    let pct = used.saturating_mul(100).checked_div(total).unwrap_or(0).min(100) as u8;
    (free / 1_073_741_824, total / 1_073_741_824, pct)
}

#[cfg(unix)]
fn sample_disk() -> (u64, u64, u8) {
    let Ok(output) = Command::new("df").args(["-k", "/"]).stdin(Stdio::null()).stderr(Stdio::null()).output() else {
        return (0, 0, 0);
    };
    let text = String::from_utf8_lossy(&output.stdout);
    let Some(line) = text.lines().nth(1) else { return (0, 0, 0) };
    let cols: Vec<&str> = line.split_whitespace().collect();
    if cols.len() < 5 {
        return (0, 0, 0);
    }
    let total_kb = cols[1].parse::<u64>().unwrap_or(0);
    let avail_kb = cols[3].parse::<u64>().unwrap_or(0);
    let pct = cols[4].trim_end_matches('%').parse::<u8>().unwrap_or(0);
    (avail_kb / 1_048_576, total_kb / 1_048_576, pct)
}

#[cfg(windows)]
fn sample_heaviest_processes() -> Vec<ProcessUsage> {
    let Ok(output) = Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 8 | ForEach-Object { \"$($_.Id)|$($_.ProcessName)|$([math]::Round($_.WorkingSet64/1MB))\" }",
        ])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return Vec::new();
    };
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split('|');
            let pid = parts.next()?.trim().parse::<u32>().ok()?;
            let name = parts.next()?.trim().to_string();
            let memory_mb = parts.next()?.trim().parse::<u64>().ok()?;
            Some(ProcessUsage { pid, name, memory_mb })
        })
        .collect()
}

#[cfg(unix)]
fn sample_heaviest_processes() -> Vec<ProcessUsage> {
    let Ok(output) =
        Command::new("ps").args(["-axo", "pid=,rss=,comm="]).stdin(Stdio::null()).stderr(Stdio::null()).output()
    else {
        return Vec::new();
    };
    let mut procs: Vec<ProcessUsage> = String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let pid = parts.next()?.parse::<u32>().ok()?;
            let rss_kb = parts.next()?.parse::<u64>().ok()?;
            let name = parts.next()?.to_string();
            Some(ProcessUsage { pid, name, memory_mb: rss_kb / 1024 })
        })
        .collect();
    procs.sort_by_key(|p| std::cmp::Reverse(p.memory_mb));
    procs.truncate(8);
    procs
}
