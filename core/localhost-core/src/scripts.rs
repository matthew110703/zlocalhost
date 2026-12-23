//! Saved one-off Scripts with per-OS commands, `ask_first` confirmation, and
//! optional cleanup preview commands.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::{Id, Key, LocalhostError};

const FILE_NAME: &str = "scripts.json";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct Script {
    pub id: Id,
    pub name: String,
    pub key: Key,
    pub working_directory: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub macos_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub windows_command: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wsl_command: Option<String>,
    #[serde(default)]
    pub ask_first: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preview_command: Option<String>,
}

impl Script {
    pub fn command_for_current_os(&self) -> Option<&str> {
        if cfg!(windows) {
            self.windows_command.as_deref().or(self.wsl_command.as_deref())
        } else {
            self.macos_command.as_deref()
        }
    }
}

pub struct ScriptStore {
    path: PathBuf,
}

impl ScriptStore {
    pub fn open(storage_root: &Path) -> ScriptStore {
        ScriptStore { path: storage_root.join(FILE_NAME) }
    }

    pub fn list(&self) -> Vec<Script> {
        fs::read(&self.path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    fn write(&self, scripts: &[Script]) -> Result<(), LocalhostError> {
        if let Some(parent) = self.path.parent() {
            fs::create_dir_all(parent).map_err(|e| LocalhostError::PersistenceFailed {
                path: self.path.display().to_string(),
                reason: e.to_string(),
            })?;
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(scripts).expect("serialize scripts");
        fs::write(&tmp, bytes).and_then(|()| fs::rename(&tmp, &self.path)).map_err(|e| {
            LocalhostError::PersistenceFailed { path: self.path.display().to_string(), reason: e.to_string() }
        })
    }

    pub fn save(&self, script: Script) -> Result<Vec<Script>, LocalhostError> {
        let mut scripts = self.list();
        if let Some(existing) = scripts.iter_mut().find(|s| s.id == script.id) {
            *existing = script;
        } else {
            scripts.push(script);
        }
        self.write(&scripts)?;
        Ok(scripts)
    }

    pub fn remove(&self, id: Id) -> Result<Vec<Script>, LocalhostError> {
        let mut scripts = self.list();
        scripts.retain(|s| s.id != id);
        self.write(&scripts)?;
        Ok(scripts)
    }
}
