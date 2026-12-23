use super::{ScannedDirectory, ServiceDetector, ServiceSuggestion};

/// Suggests Services for Go modules (`go.mod`): one per `cmd/<name>/main.go`,
/// or `go run .` when `main.go` sits in the module root.
pub struct GoDetector;

impl ServiceDetector for GoDetector {
    fn suggestions(&self, directory: &ScannedDirectory) -> Vec<ServiceSuggestion> {
        if directory.read("go.mod").is_none() {
            return Vec::new();
        }
        let mut suggestions = Vec::new();
        let cmd = directory.subdirectory("cmd");
        if cmd.exists() {
            for entry in cmd.subdirectory_names() {
                let sub = cmd.subdirectory(&entry);
                if sub.read("main.go").is_some() {
                    let command_line = format!("go run ./cmd/{entry}");
                    suggestions.push(ServiceSuggestion::new(
                        entry.clone(),
                        &directory.path,
                        command_line,
                        true,
                        directory.relative_path("go.mod"),
                        format!("cmd/{entry}/main.go"),
                    ));
                }
            }
        }
        if suggestions.is_empty() && directory.read("main.go").is_some() {
            let name = directory.name();
            suggestions.push(ServiceSuggestion::new(
                name,
                &directory.path,
                "go run .",
                true,
                directory.relative_path("go.mod"),
                "main.go",
            ));
        }
        suggestions
    }
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use crate::ProjectScanner;

    #[test]
    fn detects_go_cmd_binaries_and_root_main() {
        let dir = tempdir().unwrap();
        std::fs::write(dir.path().join("go.mod"), "module example.com/demo\n\ngo 1.23\n").unwrap();
        std::fs::create_dir_all(dir.path().join("cmd/nimbus")).unwrap();
        std::fs::write(dir.path().join("cmd/nimbus/main.go"), "package main\nfunc main() {}\n").unwrap();
        std::fs::create_dir_all(dir.path().join("cmd/plutus")).unwrap();
        std::fs::write(dir.path().join("cmd/plutus/main.go"), "package main\nfunc main() {}\n").unwrap();

        let scanner = ProjectScanner::new(vec![Box::new(GoDetector)]);
        let found = scanner.scan_folder(dir.path().to_str().unwrap());
        let commands: Vec<&str> = found.iter().map(|s| s.command_line.as_str()).collect();
        assert_eq!(commands, ["go run ./cmd/nimbus", "go run ./cmd/plutus"]);
        assert!(found.iter().all(|s| s.is_recommended));
    }
}
