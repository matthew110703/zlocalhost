import { useCallback, useEffect, useState } from "react";
import { commands, type DiscoveredRepository, type Project, type ServiceSuggestion } from "../bindings";
import type { CoreView } from "../core";
import { tildePath } from "../paths";
import { closeSheet, showAlert, showSheet } from "../ui";
import { FormSheet } from "./Form";
import { DetectIcon, FolderIcon } from "./Icons";
import styles from "./MasterDetail.module.css";

type Props = {
  view: CoreView;
  onAdded?: (project: Project) => void;
};

function makeKey(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "project";
}

function suggestionId(s: ServiceSuggestion, index: number): string {
  return `${s.key}:${s.workingDirectory}:${index}`;
}

export function DiscoverReposSheet({ view, onAdded }: Props) {
  const [repos, setRepos] = useState<DiscoveredRepository[] | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [selectedByRepo, setSelectedByRepo] = useState<Record<string, Set<string>>>({});
  const [expandedRepo, setExpandedRepo] = useState<string | null>(null);
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const scan = useCallback(async () => {
    setRepos(null);
    const [discoverResult, rootsConfig] = await Promise.all([
      commands.discoverRepositories(),
      commands.workspaceRoots().catch(() => ({ roots: [], dismissed: [] })),
    ]);
    setDismissed(rootsConfig.dismissed);
    if (discoverResult.status === "ok") {
      const nextRepos = discoverResult.data;
      setRepos(nextRepos);
      const initialSelection: Record<string, Set<string>> = {};
      for (const repo of nextRepos) {
        const picked = new Set<string>();
        repo.suggestions.forEach((s, idx) => {
          if (s.isRecommended) picked.add(suggestionId(s, idx));
        });
        initialSelection[repo.path] = picked;
      }
      setSelectedByRepo(initialSelection);
    } else {
      setRepos([]);
      showAlert({ kind: "error", message: discoverResult.error.message });
    }
  }, []);

  useEffect(() => {
    void scan();
  }, [scan]);

  const toggleSuggestion = (repoPath: string, id: string) => {
    setSelectedByRepo((prev) => {
      const current = new Set(prev[repoPath] ?? []);
      if (current.has(id)) current.delete(id);
      else current.add(id);
      return { ...prev, [repoPath]: current };
    });
  };

  const addRepo = async (repo: DiscoveredRepository) => {
    setBusyPath(repo.path);
    const keyRes = await commands.suggestedProjectKey(repo.name, null);
    const key = keyRes.status === "ok" ? keyRes.data : makeKey(repo.name);
    const pickedIds = selectedByRepo[repo.path] ?? new Set<string>();
    const services = repo.suggestions
      .filter((s, idx) => pickedIds.has(suggestionId(s, idx)))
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
    const res = await commands.dismissDiscoveredRepo(repo.path);
    setBusyPath(null);
    if (res.status === "ok") {
      setDismissed(res.data.dismissed);
    }
    setRepos((prev) => prev?.filter((r) => r.path !== repo.path) ?? []);
  };

  const restoreRepo = async (repoPath: string) => {
    setBusyPath(repoPath);
    const res = await commands.undismissDiscoveredRepo(repoPath);
    setBusyPath(null);
    if (res.status === "error") {
      showAlert({ kind: "error", message: res.error.message });
      return;
    }
    setDismissed(res.data.dismissed);
    await scan();
  };

  return (
    <FormSheet
      icon={<FolderIcon size={18} />}
      title="Discovered Repositories"
      subtitle="Add repos from Watched Folders, rescan existing projects, or restore dismissed folders."
      primaryTitle="Done"
      width={660}
      onCancel={closeSheet}
      onSubmit={closeSheet}
    >
      <div className={styles.sectionHeaderRow}>
        <p className={styles.sectionHeading}>New Repositories</p>
        <div className={styles.actionsRow}>
          <button
            type="button"
            className="button compact"
            onClick={() => {
              closeSheet();
              showAlert({ kind: "settings", section: "general" });
            }}
          >
            Watched Folders…
          </button>
          <button
            type="button"
            className="button compact"
            disabled={repos === null}
            onClick={() => void scan()}
          >
            <DetectIcon size={11} />
            Rescan
          </button>
        </div>
      </div>

      {repos === null ? (
        <p className={styles.mutedNote}>Scanning watched folders…</p>
      ) : repos.length === 0 ? (
        <p className={styles.mutedNote}>
          No new repositories found. Add root folders in Settings → General → Watched Folders.
        </p>
      ) : (
        <div className={styles.stack}>
          {repos.map((repo) => {
            const isBusy = busyPath === repo.path;
            const picked = selectedByRepo[repo.path] ?? new Set<string>();
            const isExpanded = expandedRepo === repo.path;
            return (
              <div key={repo.path} className={styles.card}>
                <div className={styles.cardHeader}>
                  <div>
                    <div className={styles.repoTitle}>{repo.name}</div>
                    <div className={`${styles.repoPath} mono`}>{tildePath(repo.path)}</div>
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
                <div className={styles.sectionHeaderRow}>
                  <div className={styles.rowMeta}>
                    <span className={styles.pill}>{repo.checkouts.length} checkout(s)</span>
                    <span className={styles.pill}>
                      {picked.size} of {repo.suggestions.length} service(s) selected
                    </span>
                  </div>
                  {repo.suggestions.length > 0 && (
                    <button
                      type="button"
                      className="button compact"
                      onClick={() => setExpandedRepo(isExpanded ? null : repo.path)}
                    >
                      {isExpanded ? "Hide Services" : "Choose Services…"}
                    </button>
                  )}
                </div>
                {isExpanded && repo.suggestions.length > 0 && (
                  <div className={styles.servicePicker}>
                    {repo.suggestions.map((s, idx) => {
                      const id = suggestionId(s, idx);
                      return (
                        <div key={id} className={styles.checkRow}>
                          <label className={styles.checkLabel}>
                            <input
                              type="checkbox"
                              checked={picked.has(id)}
                              onChange={() => toggleSuggestion(repo.path, id)}
                            />
                            <span>{s.name}</span>
                            <span className={`${styles.mutedMeta} mono`}>{s.commandLine}</span>
                            {s.port != null && <span className="portPill">:{s.port}</span>}
                            {!s.isRecommended && <span className={styles.pill}>optional</span>}
                          </label>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {view.projects.length > 0 && (
        <div className={styles.stack}>
          <p className={styles.sectionHeading}>Already Added Projects (Rescan or Reconfigure)</p>
          {view.projects.map((project) => (
            <div key={project.id} className={styles.card}>
              <div className={styles.cardHeader}>
                <div>
                  <div className={styles.repoTitle}>{project.name}</div>
                  <div className={`${styles.repoPath} mono`}>{tildePath(project.path)}</div>
                </div>
                <div className={styles.actionsRow}>
                  <button
                    type="button"
                    className="button compact"
                    onClick={() => showSheet({ kind: "editProject", projectId: project.id })}
                  >
                    Edit…
                  </button>
                  <button
                    type="button"
                    className="button compact accent"
                    onClick={() => showSheet({ kind: "detectServices", projectId: project.id })}
                  >
                    <DetectIcon size={11} />
                    Rescan Services…
                  </button>
                </div>
              </div>
              <div className={styles.rowMeta}>
                <span className={styles.pill}>{project.services.length} configured service(s)</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {dismissed.length > 0 && (
        <div className={styles.stack}>
          <p className={styles.sectionHeading}>Dismissed Repositories</p>
          {dismissed.map((repoPath) => (
            <div key={repoPath} className={styles.card}>
              <div className={styles.cardHeader}>
                <div className={`${styles.repoPath} mono`}>{tildePath(repoPath)}</div>
                <button
                  type="button"
                  className="button compact"
                  disabled={busyPath === repoPath}
                  onClick={() => void restoreRepo(repoPath)}
                >
                  Restore
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </FormSheet>
  );
}
