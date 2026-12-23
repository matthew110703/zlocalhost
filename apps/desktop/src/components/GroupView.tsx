import { useId, useState } from "react";
import { openUrl, start, stop } from "../actions";
import type { Group, Id, Project, Service } from "../bindings";
import { type CoreView, serviceStatus } from "../core";
import { exportGroupYaml, removeGroup, startGroup, stopGroup } from "../groups";
import { isActive, isStoppable } from "../status";
import { showSheet } from "../ui";
import { EmptyState } from "./EmptyState";
import { EllipsisIcon, LayersIcon, LinesIcon, PlayIcon, StopIcon } from "./Icons";
import { LogPane } from "./LogPane";
import { Menu } from "./Menu";
import { thisComputer } from "./ServicesColumn";
import { StateGlyph } from "./StateGlyph";
import { Toolbar } from "./Toolbar";
import styles from "./MasterDetail.module.css";

type Props = {
  group: Group;
  view: CoreView;
  onRemoved: () => void;
};

type ResolvedMember = {
  project: Project;
  service: Service;
  expectedBranch: string | null;
};

/**
 * 3-column Group view: toolbar with Start/Stop/Edit/Export, middle column with
 * ordered cross-project Services, and right column streaming the selected
 * Service's live logs (or exported YAML preview).
 */
export function GroupView({ group, view, onRemoved }: Props) {
  const [selectedServiceId, setSelectedServiceId] = useState<Id | null>(group.members[0]?.serviceId ?? null);
  const [exportedYaml, setExportedYaml] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const listId = useId();

  const members: ResolvedMember[] = group.members.flatMap((member) => {
    const project = view.projects.find((p) => p.id === member.projectId);
    const service = project?.services.find((s) => s.id === member.serviceId);
    return project && service ? [{ project, service, expectedBranch: member.expectedBranch ?? null }] : [];
  });

  const projectCount = new Set(members.map((m) => m.project.id)).size;
  const activeCount = members.filter((m) => isActive(serviceStatus(view, m.service.id).state)).length;
  const selected = members.find((m) => m.service.id === selectedServiceId) ?? members[0] ?? null;

  const handleStart = async () => {
    setIsBusy(true);
    const ok = await startGroup(group.id);
    setIsBusy(false);
    if (ok && group.openUrlAfterStart) void openUrl(group.openUrlAfterStart);
  };

  const handleStop = async () => {
    setIsBusy(true);
    await stopGroup(group.id);
    setIsBusy(false);
  };

  const handleExport = async () => {
    const yaml = await exportGroupYaml(group.id);
    if (yaml) setExportedYaml(yaml);
  };

  const handleRemove = async () => {
    if (await removeGroup(group.id)) onRemoved();
  };

  return (
    <>
      <Toolbar
        title={group.name}
        subtitle={`${members.length} ${members.length === 1 ? "service" : "services"} across ${projectCount} ${projectCount === 1 ? "project" : "projects"}`}
        actions={
          <>
            <button className="button accent" disabled={isBusy || members.length === 0} onClick={() => void handleStart()}>
              <PlayIcon size={11} />
              Start Group
            </button>
            <button className="button" disabled={isBusy || activeCount === 0} onClick={() => void handleStop()}>
              <StopIcon size={11} />
              Stop Group
            </button>
            <button className="button" onClick={() => showSheet({ kind: "groupForm", groupId: group.id })}>
              Edit…
            </button>
            <Menu
              label={`${group.name} options`}
              button={{ className: "iconButton", content: <EllipsisIcon size={15} /> }}
              items={[
                { label: "Export Portable YAML", onSelect: () => void handleExport() },
                "separator",
                { label: "Remove Group", isDestructive: true, onSelect: () => void handleRemove() },
              ]}
            />
          </>
        }
      />

      <section className={styles.column} aria-label={`${group.name} services`} data-column="list">
        {members.length === 0 ? (
          <EmptyState
            icon={<LayersIcon size={36} />}
            title="Empty Group"
            description="Add services from any of your projects to start and stop them together."
          >
            <button className="button accent" onClick={() => showSheet({ kind: "groupForm", groupId: group.id })}>
              Edit Group…
            </button>
          </EmptyState>
        ) : (
          <ul
            className={styles.list}
            role="listbox"
            aria-label="Group services"
            aria-activedescendant={selected ? `${listId}-${selected.service.id}` : undefined}
            tabIndex={0}
          >
            {members.map(({ project, service, expectedBranch }) => {
              const status = serviceStatus(view, service.id);
              const isSelected = selected?.service.id === service.id && exportedYaml === null;
              return (
                <li
                  key={service.id}
                  id={`${listId}-${service.id}`}
                  className={`${styles.row} selectable`}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setExportedYaml(null);
                    setSelectedServiceId(service.id);
                  }}
                >
                  <StateGlyph state={status.state} />
                  <div className={styles.rowBody}>
                    <div className={styles.rowTitle}>
                      <span>{service.name}</span>
                      <span className={styles.pill}>{project.name}</span>
                    </div>
                    <div className={styles.rowMeta}>
                      {service.port !== null && <span className="mono">:{service.port}</span>}
                      {expectedBranch && <span className="mono">branch:{expectedBranch}</span>}
                    </div>
                  </div>
                  {isStoppable(status.state) ? (
                    <button
                      className="button compact"
                      aria-label={`Stop ${service.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void stop(service.id);
                      }}
                    >
                      Stop
                    </button>
                  ) : (
                    <button
                      className="button compact"
                      aria-label={`Start ${service.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        void start(service.id);
                      }}
                    >
                      Start
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {exportedYaml !== null ? (
        <section className={styles.detail} aria-label="Exported group YAML" data-column="detail">
          <div className={styles.card}>
            <div className={styles.cardHeader}>
              <h3 className={styles.cardTitle}>Portable Group YAML (Path-Free)</h3>
              <div className={styles.actionsRow}>
                <button
                  className="button compact accent"
                  onClick={() => void navigator.clipboard?.writeText(exportedYaml)}
                >
                  Copy
                </button>
                <button className="button compact" onClick={() => setExportedYaml(null)}>
                  Back to Logs
                </button>
              </div>
            </div>
            <pre className={styles.codeBlock}>{exportedYaml}</pre>
          </div>
        </section>
      ) : selected ? (
        <LogPane
          project={selected.project}
          view={view}
          selection={{ kind: "service", serviceId: selected.service.id }}
          place={thisComputer}
        />
      ) : (
        <section className="emptyLog" data-column="detail">
          <EmptyState
            icon={<LinesIcon size={40} />}
            title="No Service Selected"
            description="Select a service in this group to watch its live output."
          />
        </section>
      )}
    </>
  );
}
