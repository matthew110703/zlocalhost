import { useCallback, useEffect, useState } from "react";
import { commands, type DiscoveredRepository, type Project } from "../bindings";
import { tildePath } from "../paths";
import { closeSheet, showAlert } from "../ui";
import { FormSheet } from "./Form";
import { FolderIcon } from "./Icons";
import styles from "./MasterDetail.module.css";

type Props = {
  onAdded?: (project: Project) => void;
};

function makeKey(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "project";
}

export function DiscoverReposSheet({ onAdded }: Props) {
  const [repos, setRepos] = useState<DiscoveredRepository[] | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setRepos(null);
    const result = await commands.discoverRepositories();
    if (result.status === "ok") setRepos(result.data);
    else {
      setRepos([]);
      showAlert({ kind: "error", message: result.error.message });
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const addRepo = async (repo: DiscoveredRepository) => {
    setBusyPath(repo.path);
    const keyRes = await commands.suggestedProjectKey(repo.name, null);
    const key = keyRes.status === "ok" ? keyRes.data : makeKey(repo.name);
    const services = repo.suggestions
      .filter((s) => s.isRecommended)
      .map((s) => ({
        name: s.name,
        key: s.key,
        workingDirectory: s.workingDirectory,
        commandLine: s.commandLine,
        port: s.port != null ? String(s.port) : "",
        portCanChange: s.portCanChange,
        dependencyKeys: [],
        pythonEnvironment: s.pythonEnvironment ?? "",
      }));
    const result = await commands.addProject(
      repo.name,
      key,
      { path: repo.path, target: { kind: "thisMachine" } },
      services,
    );
    setBusyPath(null);
    if (result.status === "error") {
      showAlert({ kind: "error", message: result.error.message });
      return;
    }
    setRepos((prev) => prev?.filter((r) => r.path !== repo.path) ?? []);
    onAdded?.(result.data);
  };

  const dismissRepo = async (repo: DiscoveredRepository) => {
    setBusyPath(repo.path);
    await commands.dismissDiscoveredRepo(repo.path);
    setBusyPath(null);
    setRepos((prev) => prev?.filter((r) => r.path !== repo.path) ?? []);
  };

  return (
    <FormSheet
      icon={<FolderIcon size={18} />}
      title="Discovered Repositories"
      subtitle="Git repositories found under your Watched Folders (worktrees grouped together)."
      primaryTitle="Done"
      width={620}
      onCancel={closeSheet}
      onSubmit={closeSheet}
    >
      {repos === null ? (
        <p className="secondary">Scanning watched folders…</p>
      ) : repos.length === 0 ? (
        <p className="secondary">
          No new repositories found. Add root folders in Settings → General → Watched Folders.
        </p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {repos.map((repo) => {
            const isBusy = busyPath === repo.path;
            return (
              <div key={repo.path} className={styles.card}>
                <div className={styles.cardHeader}>
                  <div>
                    <strong style={{ fontSize: 13 }}>{repo.name}</strong>
                    <div className="mono secondary" style={{ fontSize: 11 }}>
                      {tildePath(repo.path)}
                    </div>
                  </div>
                  <div className={styles.actionsRow}>
                    <button
                      type="button"
                      className="button compact"
                      disabled={isBusy}
                      onClick={() => void dismissRepo(repo)}
                    >
                      Dismiss
                    </button>
                    <button
                      type="button"
                      className="button compact accent"
                      disabled={isBusy}
                      onClick={() => void addRepo(repo)}
                    >
                      Add Project
                    </button>
                  </div>
                </div>
                <div className={styles.rowMeta}>
                  <span className={styles.pill}>{repo.checkouts.length} checkout(s)</span>
                  <span className={styles.pill}>{repo.suggestions.length} service(s) detected</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </FormSheet>
  );
}
