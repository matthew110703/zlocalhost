import { useCallback, useEffect, useId, useState } from "react";
import { openFolder, openUrl } from "../actions";
import { type CheckoutInfo, commands, type Project } from "../bindings";
import { tildePath } from "../paths";
import { showAlert, showSheet } from "../ui";
import { EmptyState } from "./EmptyState";
import { BranchIcon, PlusIcon } from "./Icons";
import styles from "./MasterDetail.module.css";

type Props = {
  project: Project;
  headerSlot?: React.ReactNode;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function cleanupBlockReason(checkout: CheckoutInfo): string {
  if (checkout.isMain) return "The main repository checkout cannot be removed.";
  if (checkout.activeRunCount > 0) return `${checkout.activeRunCount} service(s) are still running from this checkout.`;
  if (checkout.uncommittedCount > 0) return `${checkout.uncommittedCount} uncommitted file(s) would be lost.`;
  if (checkout.unpushedCount > 0 && checkout.prState !== "MERGED") {
    return `${checkout.unpushedCount} unpushed commit(s) and PR is not merged.`;
  }
  return "Safe to remove — branch will be kept.";
}

/**
 * 3-column Checkouts (Git Worktrees) panel rendered when the Checkouts segment
 * is active inside a Project. Loaded on demand (never polled).
 */
export function WorktreesPanel({ project, headerSlot }: Props) {
  const [checkouts, setCheckouts] = useState<CheckoutInfo[] | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);
  const listId = useId();

  const load = useCallback(async () => {
    setCheckouts(null);
    const list = await commands.projectWorktrees(project.path);
    setCheckouts(list);
    setSelectedPath((prev) => (prev && list.some((c) => c.path === prev) ? prev : (list[0]?.path ?? null)));
  }, [project.path]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = checkouts?.find((c) => c.path === selectedPath) ?? checkouts?.[0] ?? null;

  const handleRemove = async (checkout: CheckoutInfo) => {
    if (!checkout.safeToRemove) return;
    setIsRemoving(true);
    const result = await commands.removeProjectWorktree(project.path, checkout.path);
    setIsRemoving(false);
    if (result.status === "error") {
      showAlert({ kind: "error", message: result.error.message });
      return;
    }
    await load();
  };

  return (
    <>
      <section className={styles.column} aria-label={`${project.name} checkouts`} data-column="list">
        <div className={styles.columnHeader}>
          {headerSlot}
          <div className={styles.actionsRow}>
            <button className="button compact" onClick={() => void load()}>
              Refresh
            </button>
            <button
              className="button compact accent"
              onClick={() => showSheet({ kind: "createWorktree", projectId: project.id })}
            >
              <PlusIcon size={11} />
              New
            </button>
          </div>
        </div>

        {checkouts === null ? (
          <EmptyState icon={<BranchIcon size={32} />} title="Scanning checkouts…" description="Inspecting Git worktrees and reclaimable disk space." />
        ) : checkouts.length === 0 ? (
          <EmptyState
            icon={<BranchIcon size={32} />}
            title="Not a Git Repository"
            description="Git worktrees appear here for repositories with a .git directory."
          />
        ) : (
          <ul
            className={styles.list}
            role="listbox"
            aria-label="Checkouts"
            aria-activedescendant={selected ? `${listId}-${selected.path}` : undefined}
            tabIndex={0}
          >
            {checkouts.map((checkout) => {
              const isSelected = selected?.path === checkout.path;
              return (
                <li
                  key={checkout.path}
                  id={`${listId}-${checkout.path}`}
                  className={`${styles.row} selectable`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => setSelectedPath(checkout.path)}
                >
                  <BranchIcon size={14} />
                  <div className={styles.rowBody}>
                    <div className={styles.rowTitle}>
                      <span className="mono">{checkout.branch ?? "detached HEAD"}</span>
                      {checkout.isMain && <span className={styles.pill}>main</span>}
                      {checkout.prState && (
                        <span
                          className={`${styles.pill} ${
                            checkout.prState === "MERGED" ? styles.pillOk : styles.pillWarn
                          }`}
                        >
                          PR {checkout.prState.toLowerCase()}
                        </span>
                      )}
                    </div>
                    <div className={styles.rowMeta}>
                      <span className="mono">{formatBytes(checkout.reclaimableBytes)}</span>
                      {checkout.uncommittedCount > 0 && <span>· {checkout.uncommittedCount} dirty</span>}
                      {checkout.unpushedCount > 0 && <span>· {checkout.unpushedCount} unpushed</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className={styles.detail} aria-label="Checkout details" data-column="detail">
        {selected ? (
          <>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={`${styles.cardTitle} mono`}>{selected.branch ?? "detached HEAD"}</h3>
                <span className={`${styles.pill} ${selected.safeToRemove ? styles.pillOk : ""}`}>
                  {selected.isMain ? "Main checkout" : selected.safeToRemove ? "Safe to clean up" : "In use / protected"}
                </span>
              </div>
              <dl className={styles.dl}>
                <dt>Folder</dt>
                <dd className="mono">{tildePath(selected.path)}</dd>
                <dt>Reclaimable space</dt>
                <dd className="mono">{formatBytes(selected.reclaimableBytes)} (excluding shared hard-links)</dd>
                <dt>Uncommitted files</dt>
                <dd>{selected.uncommittedCount}</dd>
                <dt>Unpushed commits</dt>
                <dd>{selected.unpushedCount}</dd>
                <dt>Active runs</dt>
                <dd>{selected.activeRunCount}</dd>
                {selected.prState && (
                  <>
                    <dt>Pull request</dt>
                    <dd>
                      {selected.prUrl ? (
                        <button className="button compact" onClick={() => void openUrl(selected.prUrl!)}>
                          {selected.prState} — Open PR
                        </button>
                      ) : (
                        selected.prState
                      )}
                    </dd>
                  </>
                )}
              </dl>
            </div>

            {selected.envDiffersFromMain && (
              <div className={styles.banner} role="status">
                <strong>.env differs from main checkout</strong>
                <span>Review your local environment file before removing this worktree.</span>
              </div>
            )}

            <div className={styles.actionsRow}>
              <button
                className="button accent"
                disabled={project.services.length === 0}
                onClick={() =>
                  showSheet({
                    kind: "sideBySideCopy",
                    projectId: project.id,
                    checkoutPath: selected.path,
                    branch: selected.branch ?? "copy",
                  })
                }
              >
                Run Copy Side-by-Side…
              </button>
              <button className="button" onClick={() => void openFolder({ kind: "project", projectId: project.id }, "terminal")}>
                Open Terminal
              </button>
              <button
                className="button destructive"
                disabled={!selected.safeToRemove || isRemoving}
                title={cleanupBlockReason(selected)}
                onClick={() => void handleRemove(selected)}
              >
                {isRemoving ? "Removing…" : "Clean Up Checkout"}
              </button>
            </div>
            {!selected.safeToRemove && <p className="secondary">{cleanupBlockReason(selected)}</p>}
          </>
        ) : (
          <EmptyState icon={<BranchIcon size={36} />} title="No Checkout Selected" description="Select a worktree to inspect its branch, PR state, and reclaimable space." />
        )}
      </section>
    </>
  );
}
