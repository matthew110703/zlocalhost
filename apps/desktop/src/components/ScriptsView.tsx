import { useCallback, useEffect, useId, useState } from "react";
import { commands, type Id, type Script } from "../bindings";
import { showAlert, showSheet } from "../ui";
import { EmptyState } from "./EmptyState";
import { PlusIcon, TerminalIcon } from "./Icons";
import { Toolbar } from "./Toolbar";
import styles from "./MasterDetail.module.css";

/**
 * 3-column Scripts view: middle column lists saved one-off Scripts; right
 * column displays per-OS commands, `askFirst` policy, preview command, and
 * Edit/Delete actions.
 */
export function ScriptsView() {
  const [scripts, setScripts] = useState<Script[]>([]);
  const [selectedId, setSelectedId] = useState<Id | null>(null);
  const listId = useId();

  const load = useCallback(async () => {
    const list = await commands.scripts().catch(() => []);
    setScripts(list);
    setSelectedId((prev) => (prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? null)));
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = scripts.find((s) => s.id === selectedId) ?? scripts[0] ?? null;

  const handleRemove = async (id: Id) => {
    const res = await commands.removeScript(id);
    if (res.status === "error") {
      showAlert({ kind: "error", message: res.error.message });
      return;
    }
    setScripts(res.data);
  };

  return (
    <>
      <Toolbar
        title="Scripts"
        subtitle="Saved one-off commands with per-OS variants and optional confirmations."
        actions={
          <button className="button accent" onClick={() => showSheet({ kind: "scriptForm" })}>
            <PlusIcon size={12} />
            New Script…
          </button>
        }
      />

      <section className={styles.column} aria-label="Scripts" data-column="list">
        {scripts.length === 0 ? (
          <EmptyState
            icon={<TerminalIcon size={36} />}
            title="No Scripts"
            description="Save repeatable one-off commands (cleanups, DB seeds, cache clears) with macOS, Windows, or WSL variants."
          >
            <button className="button accent" onClick={() => showSheet({ kind: "scriptForm" })}>
              New Script…
            </button>
          </EmptyState>
        ) : (
          <ul
            className={styles.list}
            role="listbox"
            aria-label="Scripts"
            aria-activedescendant={selected ? `${listId}-${selected.id}` : undefined}
            tabIndex={0}
          >
            {scripts.map((script) => (
              <li
                key={script.id}
                id={`${listId}-${script.id}`}
                className={`${styles.row} selectable`}
                role="option"
                aria-selected={selected?.id === script.id}
                onClick={() => setSelectedId(script.id)}
              >
                <TerminalIcon size={14} />
                <div className={styles.rowBody}>
                  <div className={styles.rowTitle}>
                    <span>{script.name}</span>
                    {script.askFirst && <span className={`${styles.pill} ${styles.pillWarn}`}>Ask first</span>}
                  </div>
                  <div className={`${styles.rowMeta} mono`}>{script.key}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={styles.detail} aria-label="Script details" data-column="detail">
        {selected ? (
          <>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>{selected.name}</h3>
                <div className={styles.actionsRow}>
                  <button
                    className="button compact"
                    onClick={() => showSheet({ kind: "scriptForm", scriptId: selected.id })}
                  >
                    Edit…
                  </button>
                  <button
                    className="button compact destructive"
                    onClick={() => void handleRemove(selected.id)}
                  >
                    Remove
                  </button>
                </div>
              </div>
              <dl className={styles.dl}>
                <dt>Key</dt>
                <dd className="mono">{selected.key}</dd>
                <dt>Working directory</dt>
                <dd className="mono">{selected.workingDirectory}</dd>
                <dt>Confirmation</dt>
                <dd>{selected.askFirst ? "Requires approval before running" : "Runs immediately"}</dd>
                {selected.macosCommand && (
                  <>
                    <dt>macOS command</dt>
                    <dd className="mono">{selected.macosCommand}</dd>
                  </>
                )}
                {selected.windowsCommand && (
                  <>
                    <dt>Windows command</dt>
                    <dd className="mono">{selected.windowsCommand}</dd>
                  </>
                )}
                {selected.wslCommand && (
                  <>
                    <dt>WSL command</dt>
                    <dd className="mono">{selected.wslCommand}</dd>
                  </>
                )}
                {selected.previewCommand && (
                  <>
                    <dt>Preview command</dt>
                    <dd className="mono">{selected.previewCommand}</dd>
                  </>
                )}
              </dl>
            </div>
          </>
        ) : (
          <EmptyState
            icon={<TerminalIcon size={36} />}
            title="No Script Selected"
            description="Select a saved script to inspect its per-OS commands."
          />
        )}
      </section>
    </>
  );
}
