use super::{ScannedDirectory, ServiceDetector, ServiceSuggestion};

/// Suggests Services for targets in a `Makefile`. Common dev/run targets are
/// recommended; other targets are folded away for review.
pub struct MakefileDetector;

const PREFERRED_TARGETS: [&str; 6] = ["dev", "run", "start", "serve", "up", "backend"];

impl ServiceDetector for MakefileDetector {
    fn suggestions(&self, directory: &ScannedDirectory) -> Vec<ServiceSuggestion> {
        let Some((file, text)) = ["Makefile", "makefile", "GNUmakefile"]
            .into_iter()
            .find_map(|name| directory.read(name).map(|text| (name, text)))
        else {
            return Vec::new();
        };
        let targets = parse_targets(&text);
        let mut suggestions: Vec<ServiceSuggestion> = targets
            .into_iter()
            .map(|target| {
                let is_recommended = PREFERRED_TARGETS.contains(&target.as_str())
                    || PREFERRED_TARGETS.iter().any(|p| target.starts_with(&format!("{p}-")));
                let name = if directory.is_root() { target.clone() } else { format!("{} {target}", directory.name()) };
                ServiceSuggestion::new(
                    name,
                    &directory.path,
                    format!("make {target}"),
                    is_recommended,
                    directory.relative_path(file),
                    format!("Makefile target `{target}`"),
                )
            })
            .collect();
        suggestions.sort_by_key(|s| !s.is_recommended);
        suggestions
    }
}

fn parse_targets(text: &str) -> Vec<String> {
    let mut targets = Vec::new();
    for line in text.lines() {
        if line.starts_with([' ', '\t', '#']) || line.is_empty() {
            continue;
        }
        let Some((lhs, rhs)) = line.split_once(':') else { continue };
        // Skip variable assignments (`:=`, `::=`, `?=`) and pattern rules (`%`).
        if rhs.starts_with('=') || lhs.contains(['=', '%', '$', '/']) {
            continue;
        }
        for raw in lhs.split_whitespace() {
            if raw.starts_with('.') || raw.starts_with('_') {
                continue;
            }
            if raw.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
                && !targets.iter().any(|t| t == raw)
            {
                targets.push(raw.to_string());
            }
        }
    }
    targets
}

#[cfg(test)]
mod tests {
    use tempfile::tempdir;

    use super::*;
    use crate::ProjectScanner;

    #[test]
    fn detects_makefile_dev_targets_and_skips_assignments() {
        let dir = tempdir().unwrap();
        std::fs::write(
            dir.path().join("Makefile"),
            ".PHONY: dev build\nFOO := bar\ndev:\n\tgo run ./cmd/api\nbuild:\n\tgo build ./...\n",
        )
        .unwrap();

        let scanner = ProjectScanner::new(vec![Box::new(MakefileDetector)]);
        let found = scanner.scan_folder(dir.path().to_str().unwrap());
        assert_eq!(found.len(), 2);
        assert_eq!(found[0].command_line, "make dev");
        assert!(found[0].is_recommended);
        assert_eq!(found[1].command_line, "make build");
        assert!(!found[1].is_recommended);
    }
}
