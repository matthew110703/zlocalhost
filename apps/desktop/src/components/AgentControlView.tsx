import { useEffect, useId, useState } from "react";
import { loadAgentControl, resolveAgentChangeRequest, setAgentAccessEnabled, useAgentControl } from "../agentControl";
import type { Id } from "../bindings";
import { showSheet } from "../ui";
import { EmptyState } from "./EmptyState";
import { LinkIcon } from "./Icons";
import { Toolbar } from "./Toolbar";
import styles from "./MasterDetail.module.css";

/**
 * 3-column Agent Access control view: master switch (off by default), pending
 * `ChangeRequest` approvals with Allow/Deny, and append-only audit history.
 */
export function AgentControlView() {
  const { enabled, requests, history } = useAgentControl();
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  const [isToggling, setIsToggling] = useState(false);
  const listId = useId();

  useEffect(() => {
    void loadAgentControl();
  }, []);

  const pending = requests.filter((r) => r.status === "pending");
  const selected = requests.find((r) => r.id === selectedId) ?? pending[0] ?? requests[0] ?? null;

  const toggle = async () => {
    setIsToggling(true);
    await setAgentAccessEnabled(!enabled);
    setIsToggling(false);
  };

  return (
    <>
      <Toolbar
        title="Agent Access"
        subtitle={
          enabled
            ? "MCP agents can inspect and control saved services. Edits still require your click."
            : "Off — MCP agents are refused. Turning off never stops running services."
        }
        actions={
          <>
            <button className="button" onClick={() => showSheet({ kind: "connectAgents" })}>
              Connect Agents…
            </button>
            <button
              className={`button ${enabled ? "destructive" : "accent"}`}
              disabled={isToggling}
              aria-pressed={enabled}
              onClick={() => void toggle()}
            >
              {enabled ? "Turn Agent Access Off" : "Turn Agent Access On"}
            </button>
          </>
        }
      />

      <section className={styles.column} aria-label="Agent approval requests" data-column="list">
        <div className={styles.columnHeader}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>Approval Requests ({pending.length} pending)</span>
          <button className="button compact" onClick={() => void loadAgentControl()}>
            Refresh
          </button>
        </div>

        {requests.length === 0 ? (
          <EmptyState
            icon={<LinkIcon size={32} />}
            title="No Approval Requests"
            description="When an agent requests to add/edit a command, remove a service, or create/delete a worktree, it waits here for your click."
          />
        ) : (
          <ul
            className={styles.list}
            role="listbox"
            aria-label="Approval requests"
            aria-activedescendant={selected ? `${listId}-${selected.id}` : undefined}
            tabIndex={0}
          >
            {requests.map((req) => (
              <li
                key={req.id}
                id={`${listId}-${req.id}`}
                className={`${styles.row} selectable`}
                role="option"
                aria-selected={selected?.id === req.id}
                onClick={() => setSelectedId(req.id)}
              >
                <div className={styles.rowBody}>
                  <div className={styles.rowTitle}>
                    <span>{req.summary}</span>
                    <span
                      className={`${styles.pill} ${
                        req.status === "pending"
                          ? styles.pillWarn
                          : req.status === "approved"
                            ? styles.pillOk
                            : styles.pillDanger
                      }`}
                    >
                      {req.status}
                    </span>
                  </div>
                  <div className={styles.rowMeta}>
                    <span className="mono">{req.agentName}</span>
                    <span>·</span>
                    <span className="mono">{req.kind}</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.detail} aria-label="Approval detail and audit history" data-column="detail">
        {selected && (
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>{selected.summary}</h3>
              <span className={styles.pill}>{selected.status}</span>
            </div>
            <dl className={styles.dl}>
              <dt>Agent</dt>
              <dd className="mono">{selected.agentName}</dd>
              <dt>Action</dt>
              <dd className="mono">{selected.kind}</dd>
            </dl>
            <pre className={styles.codeBlock}>{selected.payloadJson}</pre>
            {selected.status === "pending" && (
              <div className={styles.actionsRow}>
                <button
                  className="button accent"
                  onClick={() => void resolveAgentChangeRequest(selected.id, true)}
                >
                  Allow
                </button>
                <button
                  className="button destructive"
                  onClick={() => void resolveAgentChangeRequest(selected.id, false)}
                >
                  Deny
                </button>
              </div>
            )}
          </div>
        )}

        <div className={styles.card}>
          <div className={styles.cardHeader}>
            <h3 className={styles.cardTitle}>Recent Agent History</h3>
            <span className="secondary" style={{ fontSize: 11 }}>
              {history.length} entries
            </span>
          </div>
          {history.length === 0 ? (
            <p className="secondary" style={{ margin: 0 }}>
              No agent actions recorded yet.
            </p>
          ) : (
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Agent</th>
                  <th>Action</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {[...history].reverse().map((entry, idx) => (
                  <tr key={`${entry.timestampSecs}-${idx}`}>
                    <td className="mono secondary">{new Date(entry.timestampSecs * 1000).toLocaleTimeString()}</td>
                    <td className="mono">{entry.agentName}</td>
                    <td className="mono">{entry.action}</td>
                    <td>{entry.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </>
  );
}
