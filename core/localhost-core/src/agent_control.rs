//! Controlled agent access: master switch (off by default), human-in-the-loop
//! `ChangeRequest` approval queue, append-only agent audit history, and secret
//! redaction for MCP log responses.

use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use crate::{Id, LocalhostError};

const ACCESS_FILE: &str = "agent_access.json";
const REQUESTS_FILE: &str = "agent_requests.json";
const HISTORY_FILE: &str = "agent_history.jsonl";

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AgentAccessConfig {
    /// Off by default: while false, MCP refuses all tool calls.
    pub enabled: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub enum ChangeRequestStatus {
    Pending,
    Approved,
    Denied,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ChangeRequest {
    pub id: Id,
    pub agent_name: String,
    pub kind: String,
    pub summary: String,
    pub payload_json: String,
    pub status: ChangeRequestStatus,
    pub created_at_secs: u64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct AgentHistoryEntry {
    pub timestamp_secs: u64,
    pub agent_name: String,
    pub action: String,
    pub outcome: String,
}

pub struct AgentControl {
    root: PathBuf,
}

impl AgentControl {
    pub fn open(storage_root: &Path) -> AgentControl {
        AgentControl { root: storage_root.to_path_buf() }
    }

    pub fn is_enabled(&self) -> bool {
        fs::read(self.root.join(ACCESS_FILE))
            .ok()
            .and_then(|b| serde_json::from_slice::<AgentAccessConfig>(&b).ok())
            .is_some_and(|c| c.enabled)
    }

    pub fn set_enabled(&self, enabled: bool) -> Result<AgentAccessConfig, LocalhostError> {
        let config = AgentAccessConfig { enabled };
        write_json(&self.root.join(ACCESS_FILE), &config)?;
        Ok(config)
    }

    pub fn list_requests(&self) -> Vec<ChangeRequest> {
        fs::read(self.root.join(REQUESTS_FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn submit_request(
        &self,
        agent_name: String,
        kind: String,
        summary: String,
        payload_json: String,
    ) -> Result<ChangeRequest, LocalhostError> {
        let req = ChangeRequest {
            id: Id::new(),
            agent_name,
            kind,
            summary,
            payload_json,
            status: ChangeRequestStatus::Pending,
            created_at_secs: now_secs(),
        };
        let mut all = self.list_requests();
        all.push(req.clone());
        write_json(&self.root.join(REQUESTS_FILE), &all)?;
        Ok(req)
    }

    pub fn resolve_request(&self, id: Id, approved: bool) -> Result<Option<ChangeRequest>, LocalhostError> {
        let mut all = self.list_requests();
        let mut resolved = None;
        for req in &mut all {
            if req.id == id {
                req.status = if approved { ChangeRequestStatus::Approved } else { ChangeRequestStatus::Denied };
                resolved = Some(req.clone());
            }
        }
        write_json(&self.root.join(REQUESTS_FILE), &all)?;
        Ok(resolved)
    }

    pub fn record_history(&self, agent_name: &str, action: &str, outcome: &str) {
        let entry = AgentHistoryEntry {
            timestamp_secs: now_secs(),
            agent_name: agent_name.to_string(),
            action: action.to_string(),
            outcome: outcome.to_string(),
        };
        let _ = fs::create_dir_all(&self.root);
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(self.root.join(HISTORY_FILE))
            && let Ok(line) = serde_json::to_string(&entry)
        {
            let _ = writeln!(file, "{line}");
        }
    }

    pub fn history(&self, limit: usize) -> Vec<AgentHistoryEntry> {
        let Ok(text) = fs::read_to_string(self.root.join(HISTORY_FILE)) else { return Vec::new() };
        let mut entries: Vec<AgentHistoryEntry> = text.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
        if entries.len() > limit {
            entries = entries.split_off(entries.len() - limit);
        }
        entries
    }
}

/// Redacts known Secret values and common token prefixes from log lines before
/// returning them to an MCP agent.
pub fn redact_secrets(text: &str, known_secrets: &[String]) -> String {
    let mut out = text.to_string();
    for secret in known_secrets {
        if secret.len() >= 4 {
            out = out.replace(secret, "[REDACTED]");
        }
    }
    for prefix in ["ghp_", "gho_", "sk-", "xoxb-", "xoxp-"] {
        while let Some(idx) = out.find(prefix) {
            let end = out[idx..]
                .find(|c: char| c.is_whitespace() || matches!(c, '"' | '\'' | ',' | ';' | ')'))
                .map_or(out.len(), |off| idx + off);
            out.replace_range(idx..end, "[REDACTED]");
        }
    }
    out
}

fn now_secs() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs())
}

fn write_json<T: Serialize>(path: &Path, value: &T) -> Result<(), LocalhostError> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| LocalhostError::PersistenceFailed {
            path: path.display().to_string(),
            reason: e.to_string(),
        })?;
    }
    let tmp = path.with_extension("json.tmp");
    let bytes = serde_json::to_vec_pretty(value).expect("serialize");
    fs::write(&tmp, bytes)
        .and_then(|()| fs::rename(&tmp, path))
        .map_err(|e| LocalhostError::PersistenceFailed { path: path.display().to_string(), reason: e.to_string() })
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;

    #[test]
    fn defaults_off_queues_requests_and_redacts_secrets() {
        let dir = tempdir().unwrap();
        let ctrl = AgentControl::open(dir.path());
        assert!(!ctrl.is_enabled());
        ctrl.set_enabled(true).unwrap();
        assert!(ctrl.is_enabled());

        let req = ctrl
            .submit_request("claude-code".into(), "create_worktree".into(), "Add feat".into(), "{}".into())
            .unwrap();
        assert_eq!(req.status, ChangeRequestStatus::Pending);
        let resolved = ctrl.resolve_request(req.id, true).unwrap().unwrap();
        assert_eq!(resolved.status, ChangeRequestStatus::Approved);

        ctrl.record_history("claude-code", "start_service", "ok");
        assert_eq!(ctrl.history(10).len(), 1);

        let clean = redact_secrets("token=ghp_1234567890 secret=my-db-pass", &["my-db-pass".into()]);
        assert_eq!(clean, "token=[REDACTED] secret=[REDACTED]");
    }
}
