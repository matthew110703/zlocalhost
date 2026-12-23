//! Discovery of external runtimes: Docker containers (Docker Desktop / Colima /
//! WSL Docker), Homebrew services (macOS), Windows services, and converting an
//! unmanaged running Listener into a saved Service draft.

use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

use crate::{Key, Listener, NewService};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub enum ExternalServiceKind {
    DockerContainer,
    HomebrewService,
    WindowsService,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(feature = "specta", derive(specta::Type))]
pub struct ExternalService {
    pub id: String,
    pub name: String,
    pub kind: ExternalServiceKind,
    pub state: String,
    pub ports: Vec<u16>,
    pub detail: String,
}

/// Lists Docker containers (running and stopped). Returns empty if Docker is
/// not installed or its daemon is not running.
pub fn list_docker_containers() -> Vec<ExternalService> {
    let Ok(output) = Command::new("docker")
        .args(["ps", "-a", "--format", "{{json .}}"])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
    else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&output.stdout);
    parse_docker_ps_json(&text)
}

fn parse_docker_ps_json(text: &str) -> Vec<ExternalService> {
    let mut result = Vec::new();
    for line in text.lines().filter(|l| !l.trim().is_empty()) {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        let id = value.get("ID").and_then(|v| v.as_str()).unwrap_or_default().to_string();
        let name = value.get("Names").and_then(|v| v.as_str()).unwrap_or(&id).to_string();
        let state = value.get("State").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();
        let image = value.get("Image").and_then(|v| v.as_str()).unwrap_or_default();
        let status = value.get("Status").and_then(|v| v.as_str()).unwrap_or_default();
        let ports_str = value.get("Ports").and_then(|v| v.as_str()).unwrap_or_default();
        let ports = extract_docker_host_ports(ports_str);
        result.push(ExternalService {
            id,
            name,
            kind: ExternalServiceKind::DockerContainer,
            state,
            ports,
            detail: format!("{image} · {status}"),
        });
    }
    result
}

fn extract_docker_host_ports(ports: &str) -> Vec<u16> {
    let mut out = Vec::new();
    for entry in ports.split(',') {
        let Some((lhs, _)) = entry.split_once("->") else { continue };
        let Some(port_str) = lhs.rsplit(':').next() else { continue };
        if let Ok(port) = port_str.trim().parse::<u16>()
            && !out.contains(&port)
        {
            out.push(port);
        }
    }
    out
}

/// Lists system services on the current platform (Homebrew on macOS; empty on
/// Linux; Windows services can be queried via `sc` when needed).
pub fn list_system_services() -> Vec<ExternalService> {
    #[cfg(target_os = "macos")]
    {
        let Ok(output) = Command::new("brew")
            .args(["services", "list", "--json"])
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .output()
        else {
            return Vec::new();
        };
        if !output.status.success() {
            return Vec::new();
        }
        let Ok(items) = serde_json::from_slice::<Vec<serde_json::Value>>(&output.stdout) else {
            return Vec::new();
        };
        return items
            .into_iter()
            .filter_map(|v| {
                let name = v.get("name")?.as_str()?.to_string();
                let status = v.get("status").and_then(|s| s.as_str()).unwrap_or("unknown").to_string();
                Some(ExternalService {
                    id: format!("brew:{name}"),
                    name,
                    kind: ExternalServiceKind::HomebrewService,
                    state: status,
                    ports: Vec::new(),
                    detail: "Homebrew service".into(),
                })
            })
            .collect();
    }
    #[cfg(not(target_os = "macos"))]
    {
        Vec::new()
    }
}

/// Builds a `NewService` draft from a running unmanaged `Listener` so the user
/// can save it with one click. Saving never adopts or kills the running process.
pub fn listener_to_new_service(listener: &Listener) -> NewService {
    let key = Key::suggested_from(&listener.name).unwrap_or_else(|| Key::new("service").expect("valid key"));
    let command_line =
        if listener.command.trim().is_empty() { listener.name.clone() } else { listener.command.clone() };
    let mut service = NewService::new(listener.name.clone(), key, command_line);
    service.port = listener.ports.first().map(|p| i64::from(*p));
    service
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_docker_ps_json_and_host_ports() {
        let sample = r#"{"ID":"abc123","Names":"bus-mysql","State":"running","Image":"mysql:8","Status":"Up 2 hours","Ports":"0.0.0.0:3307->3306/tcp, [::]:3307->3306/tcp"}"#;
        let containers = parse_docker_ps_json(sample);
        assert_eq!(containers.len(), 1);
        assert_eq!(containers[0].name, "bus-mysql");
        assert_eq!(containers[0].ports, [3307]);
        assert_eq!(containers[0].state, "running");
    }
}
