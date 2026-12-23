//! Stage 3 Tauri commands: per-service crash/health rules, saved one-off
//! Scripts, on-demand System snapshot, and quitting while keeping Services
//! running in the shared core.

use localhost_core::{
    Id, RulesStore, Script, ScriptStore, ServiceRules, SystemSnapshot, WindowsDiagnostics, check_windows_environment,
    sample_system,
};
use tauri::AppHandle;

use crate::bridge::CommandResult;

#[tauri::command]
#[specta::specta]
pub fn service_rules(service_id: Id) -> ServiceRules {
    RulesStore::open(&crate::storage_root()).get(service_id)
}

#[tauri::command]
#[specta::specta]
pub fn save_service_rules(service_id: Id, rules: ServiceRules) -> CommandResult {
    Ok(RulesStore::open(&crate::storage_root()).save(service_id, rules)?)
}

#[tauri::command]
#[specta::specta]
pub fn scripts() -> Vec<Script> {
    ScriptStore::open(&crate::storage_root()).list()
}

#[tauri::command]
#[specta::specta]
pub fn save_script(script: Script) -> CommandResult<Vec<Script>> {
    Ok(ScriptStore::open(&crate::storage_root()).save(script)?)
}

#[tauri::command]
#[specta::specta]
pub fn remove_script(id: Id) -> CommandResult<Vec<Script>> {
    Ok(ScriptStore::open(&crate::storage_root()).remove(id)?)
}

#[tauri::command]
#[specta::specta]
pub async fn system_snapshot(disk_warning_threshold_percent: u8) -> SystemSnapshot {
    tauri::async_runtime::spawn_blocking(move || sample_system(disk_warning_threshold_percent))
        .await
        .expect("sample system")
}

#[tauri::command]
#[specta::specta]
pub async fn windows_diagnostics() -> WindowsDiagnostics {
    tauri::async_runtime::spawn_blocking(check_windows_environment).await.expect("windows diagnostics")
}

/// Quits the desktop UI shell without stopping active Services in the shared
/// background core (on Windows, Job Objects remain owned by the shared core).
#[tauri::command]
#[specta::specta]
pub fn quit_keeping_services(app: AppHandle) {
    crate::lifecycle::exit_now(&app);
}
