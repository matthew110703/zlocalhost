//! Stage 4 Tauri commands: Agent Access master switch (off by default),
//! pending `ChangeRequest` approvals, and agent action history.

use localhost_core::{AgentControl, AgentHistoryEntry, ChangeRequest, Id};

use crate::AppState;
use crate::bridge::CommandResult;

#[tauri::command]
#[specta::specta]
pub fn agent_access_enabled() -> bool {
    AgentControl::open(&crate::storage_root()).is_enabled()
}

#[tauri::command]
#[specta::specta]
pub async fn set_agent_access_enabled(state: tauri::State<'_, AppState>, enabled: bool) -> CommandResult<bool> {
    AgentControl::open(&crate::storage_root()).set_enabled(enabled)?;
    if !enabled && let Ok(core) = state.core() {
        let _ = core.targets.disconnect_agents().await;
    }
    Ok(enabled)
}

#[tauri::command]
#[specta::specta]
pub fn agent_change_requests() -> Vec<ChangeRequest> {
    AgentControl::open(&crate::storage_root()).list_requests()
}

#[tauri::command]
#[specta::specta]
pub fn resolve_agent_change_request(id: Id, approved: bool) -> CommandResult<Option<ChangeRequest>> {
    Ok(AgentControl::open(&crate::storage_root()).resolve_request(id, approved)?)
}

#[tauri::command]
#[specta::specta]
pub fn agent_history(limit: u32) -> Vec<AgentHistoryEntry> {
    AgentControl::open(&crate::storage_root()).history(limit as usize)
}
