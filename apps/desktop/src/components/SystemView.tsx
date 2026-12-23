import { useCallback, useEffect, useState } from "react";
import { commands, type SystemSnapshot, type WindowsDiagnostics } from "../bindings";
import { showAlert, showSheet } from "../ui";
import { GaugeIcon } from "./Icons";
import { Toolbar } from "./Toolbar";
import styles from "./MasterDetail.module.css";

/**
 * 3-column System view: on-demand disk usage with warning threshold, Windows
 * long-path diagnostics, Watched Folders shortcut, Keep Running & Quit, and
 * heaviest processes table. Never polled in the background.
 */
export function SystemView() {
  const [threshold, setThreshold] = useState(90);
  const [snapshot, setSnapshot] = useState<SystemSnapshot | null>(null);
  const [winDiag, setWinDiag] = useState<WindowsDiagnostics | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const refresh = useCallback(async () => {
    setIsLoading(true);
    try {
      const [sys, win] = await Promise.all([commands.systemSnapshot(threshold), commands.windowsDiagnostics()]);
      setSnapshot(sys);
      setWinDiag(win);
    } finally {
      setIsLoading(false);
    }
  }, [threshold]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return (
    <>
      <Toolbar
        title="System"
        subtitle="On-demand disk, process memory, and OS environment health."
        actions={
          <>
            <button className="button" disabled={isLoading} onClick={() => void refresh()}>
              {isLoading ? "Sampling…" : "Refresh"}
            </button>
            <button className="button" onClick={() => showSheet({ kind: "discoverRepos" })}>
              Discover Repos…
            </button>
            <button
              className="button"
              title="Close the desktop UI while keeping active Services alive in the background zlocalhost core"
              onClick={() => void commands.quitKeepingServices()}
            >
              Keep Running & Quit
            </button>
          </>
        }
      />

      <section className={styles.column} aria-label="System health" data-column="list">
        <div style={{ padding: 12, display: "flex", flexDirection: "column", gap: 12, overflowY: "auto" }}>
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>
                <GaugeIcon size={13} /> Disk Usage
              </h3>
              {snapshot && (
                <span className={`${styles.pill} ${snapshot.diskWarning ? styles.pillDanger : styles.pillOk}`}>
                  {snapshot.diskUsedPercent}% used
                </span>
              )}
            </div>
            {snapshot ? (
              <>
                <div className={styles.meterTrack}>
                  <div
                    className={`${styles.meterFill} ${snapshot.diskWarning ? styles.meterFillWarn : ""}`}
                    style={{ width: `${Math.min(100, snapshot.diskUsedPercent)}%` }}
                  />
                </div>
                <div className={styles.rowMeta}>
                  <span className="mono">{snapshot.diskFreeGb} GB free</span>
                  <span>of</span>
                  <span className="mono">{snapshot.diskTotalGb} GB</span>
                </div>
                <label className={styles.rowMeta} style={{ marginTop: 4 }}>
                  <span>Warn above:</span>
                  <select
                    aria-label="Disk warning threshold"
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                  >
                    {[80, 85, 90, 95].map((pct) => (
                      <option key={pct} value={pct}>
                        {pct}%
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <span className="secondary">Sampling disk…</span>
            )}
          </div>

          {winDiag && (
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>OS & Git Long Paths</h3>
                <span
                  className={`${styles.pill} ${
                    winDiag.longPathsEnabled && winDiag.gitLongPathsEnabled ? styles.pillOk : styles.pillWarn
                  }`}
                >
                  {winDiag.longPathsEnabled && winDiag.gitLongPathsEnabled ? "OK" : "Action recommended"}
                </span>
              </div>
              <dl className={styles.dl}>
                <dt>Windows LongPaths</dt>
                <dd>{winDiag.longPathsEnabled ? "Enabled" : "Disabled (260-char limit)"}</dd>
                <dt>Git core.longpaths</dt>
                <dd>{winDiag.gitLongPathsEnabled ? "Enabled" : "Disabled"}</dd>
              </dl>
              {winDiag.guidance && (
                <div className={styles.banner} role="status">
                  <span>{winDiag.guidance}</span>
                </div>
              )}
            </div>
          )}

          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>Watched Folders</h3>
              <button className="button compact" onClick={() => showAlert({ kind: "settings", section: "general" })}>
                Configure…
              </button>
            </div>
            <p className="secondary" style={{ margin: 0, fontSize: 12 }}>
              Configure root workspace folders to auto-discover Git repositories and worktrees.
            </p>
          </div>
        </div>
      </section>

      <section className={styles.detail} aria-label="Heaviest processes" data-column="detail">
        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>Heaviest Processes</h3>
            <span className="secondary" style={{ fontSize: 11 }}>
              Sampled on demand
            </span>
          </div>
          {snapshot && snapshot.heaviestProcesses.length > 0 ? (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Process</th>
                  <th>PID</th>
                  <th>Memory</th>
                </tr>
              </thead>
              <tbody>
                {snapshot.heaviestProcesses.map((proc) => (
                  <tr key={proc.pid}>
                    <td>{proc.name}</td>
                    <td className="mono secondary">{proc.pid}</td>
                    <td className="mono">{proc.memoryMb} MB</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="secondary" style={{ margin: 0 }}>
              {isLoading ? "Sampling running processes…" : "No process samples available."}
            </p>
          )}
        </div>
      </section>
    </>
  );
}
