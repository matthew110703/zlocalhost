//! Per-Service crash, restart, and health-check rules.
//! Stored separately in `rules.json` keyed by Service ID so Project JSON files
//! remain backwards-compatible.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::{Deserialize, Serialize};

use crate::{Id, LocalhostError};

const FILE_NAME: &str = "rules.json";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub enum CrashPolicy {
    Nothing,
    #[default]
    Notify,
    RestartThenNotify,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub enum UnresponsivePolicy {
    Nothing,
    #[default]
    Notify,
    Restart,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub enum HealthCheck {
    #[default]
    PortOpen,
    Http {
        url: String,
        interval_secs: u32,
        timeout_secs: u32,
    },
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ServiceRules {
    pub on_crash: CrashPolicy,
    pub restart_limit: u32,
    pub backoff_secs: Vec<u32>,
    pub on_unresponsive: UnresponsivePolicy,
    pub health_check: HealthCheck,
}

impl Default for ServiceRules {
    fn default() -> ServiceRules {
        ServiceRules {
            on_crash: CrashPolicy::Notify,
            restart_limit: 3,
            backoff_secs: vec![1, 3, 10],
            on_unresponsive: UnresponsivePolicy::Notify,
            health_check: HealthCheck::PortOpen,
        }
    }
}

impl ServiceRules {
    /// Returns the wait duration before retry `attempt` (0-indexed), or `None`
    /// if the policy does not restart or the retry limit has been reached.
    pub fn next_backoff(&self, attempt: u32) -> Option<Duration> {
        if self.on_crash != CrashPolicy::RestartThenNotify || attempt >= self.restart_limit {
            return None;
        }
        let secs = self.backoff_secs.get(attempt as usize).or_else(|| self.backoff_secs.last()).copied().unwrap_or(5);
        Some(Duration::from_secs(u64::from(secs)))
    }
}

pub struct RulesStore {
    path: PathBuf,
}

impl RulesStore {
    pub fn open(storage_root: &Path) -> RulesStore {
        RulesStore { path: storage_root.join(FILE_NAME) }
    }

    pub fn load_all(&self) -> BTreeMap<Id, ServiceRules> {
        fs::read(&self.path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn get(&self, service_id: Id) -> ServiceRules {
        self.load_all().get(&service_id).cloned().unwrap_or_default()
    }

    pub fn save(&self, service_id: Id, rules: ServiceRules) -> Result<(), LocalhostError> {
        let mut all = self.load_all();
        all.insert(service_id, rules);
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| LocalhostError::PersistenceFailed {
                path: self.path.display().to_string(),
                reason: e.to_string(),
            })?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(&all).expect("serialize rules");
        fs::write(&tmp, bytes).and_then(|()| fs::rename(&tmp, &self.path)).map_err(|e| {
            LocalhostError::PersistenceFailed { path: self.path.display().to_string(), reason: e.to_string() }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_respects_policy_and_restart_limit() {
        let mut rules = ServiceRules::default();
        assert_eq!(rules.next_backoff(0), None);
        rules.on_crash = CrashPolicy::RestartThenNotify;
        assert_eq!(rules.next_backoff(0), Some(Duration::from_secs(1)));
        assert_eq!(rules.next_backoff(1), Some(Duration::from_secs(3)));
        assert_eq!(rules.next_backoff(2), Some(Duration::from_secs(10)));
        assert_eq!(rules.next_backoff(3), None);
    }
}
