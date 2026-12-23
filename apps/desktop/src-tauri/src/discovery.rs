//! Stage 1 discovery commands: watched workspace roots, recursive Git repo &
//! worktree discovery, external Docker/system services, and converting an
//! unmanaged Listener into a Service draft.

use localhost_core::{
    DiscoveredRepository, ExternalService, Listener, WorkspaceRoots, WorkspaceRootsConfig, list_docker_containers,
    list_system_services, listener_to_new_service,
};
use serde::Serialize;
use specta::Type;

use crate::AppState;
use crate::bridge::CommandResult;

#[tauri::command]
#[specta::specta]
pub fn workspace_roots() -> WorkspaceRootsConfig {
    WorkspaceRoots::open(&crate::storage_root()).load()
}

#[tauri::command]
#[specta::specta]
pub fn add_workspace_root(root: String) -> CommandResult<WorkspaceRootsConfig> {
    Ok(WorkspaceRoots::open(&crate::storage_root()).add_root(&root)?)
}

#[tauri::command]
#[specta::specta]
pub fn remove_workspace_root(root: String) -> CommandResult<WorkspaceRootsConfig> {
    Ok(WorkspaceRoots::open(&crate::storage_root()).remove_root(&root)?)
}

#[tauri::command]
#[specta::specta]
pub fn dismiss_discovered_repo(repo_path: String) -> CommandResult<WorkspaceRootsConfig> {
    Ok(WorkspaceRoots::open(&crate::storage_root()).dismiss(&repo_path)?)
}

#[tauri::command]
#[specta::specta]
pub fn undismiss_discovered_repo(repo_path: String) -> CommandResult<WorkspaceRootsConfig> {
    Ok(WorkspaceRoots::open(&crate::storage_root()).undismiss(&repo_path)?)
}

#[tauri::command]
#[specta::specta]
pub async fn discover_repositories(state: tauri::State<'_, AppState>) -> CommandResult<Vec<DiscoveredRepository>> {
    let existing = state.core()?.library.projects();
    let root = crate::storage_root();
    let found = tauri::async_runtime::spawn_blocking(move || WorkspaceRoots::open(&root).discover(&existing))
        .await
        .expect("discover repositories");
    Ok(found)
}

#[tauri::command]
#[specta::specta]
pub async fn external_services() -> Vec<ExternalService> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut items = list_docker_containers();
        items.extend(list_system_services());
        items
    })
    .await
    .expect("external services")
}

#[derive(Clone, Debug, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ServiceDraft {
    pub name: String,
    pub key: String,
    pub command_line: String,
    pub port: Option<u16>,
}

#[tauri::command]
#[specta::specta]
pub fn listener_service_draft(listener: Listener) -> ServiceDraft {
    let draft = listener_to_new_service(&listener);
    ServiceDraft {
        name: draft.name,
        key: draft.key.to_string(),
        command_line: draft.command_line,
        port: draft.port.and_then(|p| u16::try_from(p).ok()),
    }
}
