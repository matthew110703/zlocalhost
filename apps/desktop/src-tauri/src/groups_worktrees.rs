//! Stage 2 Tauri commands: cross-project Groups and Git Worktrees (Checkouts).

use std::path::PathBuf;

use localhost_core::{CheckoutInfo, Group, GroupStore, Id, Origin, create_worktree, list_worktrees, remove_worktree};

use crate::AppState;
use crate::bridge::CommandResult;

#[tauri::command]
#[specta::specta]
pub fn groups() -> Vec<Group> {
    GroupStore::open(&crate::storage_root()).list()
}

#[tauri::command]
#[specta::specta]
pub fn save_group(group: Group) -> CommandResult<Vec<Group>> {
    Ok(GroupStore::open(&crate::storage_root()).save(group)?)
}

#[tauri::command]
#[specta::specta]
pub fn remove_group(id: Id) -> CommandResult<Vec<Group>> {
    Ok(GroupStore::open(&crate::storage_root()).remove(id)?)
}

#[tauri::command]
#[specta::specta]
pub fn export_group_yaml(state: tauri::State<'_, AppState>, id: Id) -> CommandResult<String> {
    let projects = state.core()?.library.projects();
    let group = GroupStore::open(&crate::storage_root()).list().into_iter().find(|g| g.id == id).ok_or_else(|| {
        localhost_core::LocalhostError::PersistenceFailed {
            path: "groups.json".into(),
            reason: "Group not found.".into(),
        }
    })?;
    Ok(group.export_yaml(&projects))
}

#[tauri::command]
#[specta::specta]
pub async fn start_group(state: tauri::State<'_, AppState>, id: Id) -> CommandResult {
    let core = state.core()?;
    let group = GroupStore::open(&crate::storage_root()).list().into_iter().find(|g| g.id == id).ok_or_else(|| {
        localhost_core::LocalhostError::PersistenceFailed {
            path: "groups.json".into(),
            reason: "Group not found.".into(),
        }
    })?;
    for service_id in group.start_order()? {
        core.targets.start(service_id, None, Origin::MainWindow).await?;
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn stop_group(state: tauri::State<'_, AppState>, id: Id, other_active_group_ids: Vec<Id>) -> CommandResult {
    let core = state.core()?;
    let all = GroupStore::open(&crate::storage_root()).list();
    let group = all.iter().find(|g| g.id == id).ok_or_else(|| localhost_core::LocalhostError::PersistenceFailed {
        path: "groups.json".into(),
        reason: "Group not found.".into(),
    })?;
    let others: Vec<Group> = all.iter().filter(|g| other_active_group_ids.contains(&g.id)).cloned().collect();
    for service_id in group.stoppable_services(&others) {
        core.targets.stop(service_id, Origin::MainWindow).await?;
    }
    Ok(())
}

#[tauri::command]
#[specta::specta]
pub async fn project_worktrees(repo_path: String) -> Vec<CheckoutInfo> {
    tauri::async_runtime::spawn_blocking(move || list_worktrees(&PathBuf::from(repo_path), &[]))
        .await
        .expect("list worktrees")
}

#[tauri::command]
#[specta::specta]
pub async fn create_project_worktree(
    repo_path: String,
    dest_path: String,
    branch: String,
    env_files: Vec<String>,
) -> CommandResult<String> {
    let res = tauri::async_runtime::spawn_blocking(move || {
        create_worktree(&PathBuf::from(repo_path), &PathBuf::from(dest_path), &branch, &env_files)
    })
    .await
    .expect("create worktree")?;
    Ok(res)
}

#[tauri::command]
#[specta::specta]
pub async fn remove_project_worktree(repo_path: String, worktree_path: String) -> CommandResult {
    tauri::async_runtime::spawn_blocking(move || {
        remove_worktree(&PathBuf::from(repo_path), &PathBuf::from(worktree_path))
    })
    .await
    .expect("remove worktree")?;
    Ok(())
}
