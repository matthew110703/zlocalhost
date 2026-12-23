import { useId, useState } from "react";
import { report, startAll, stopAll } from "../actions";
import { useAgentControl } from "../agentControl";
import { commands, type Group, type Project } from "../bindings";
import { type CoreView, serviceState } from "../core";
import { machineRef } from "../editing";
import { importProject } from "../editors";
import { removeGroup, startGroup, stopGroup, useGroups } from "../groups";
import { SHORTCUTS, shortcutLabel } from "../keyboard";
import type { ShownMachine } from "../machines";
import { showChecklistAgain } from "../onboarding";
import type { SidebarSelection } from "../selection";
import { isActive, isStoppable, projectServicesSummary } from "../status";
import { showAlert, showSheet } from "../ui";
import { GetStarted } from "./GetStarted";
import { ClearIcon, GaugeIcon, GearIcon, GlobeIcon, HelpIcon, LayersIcon, PlusIcon, SearchIcon, TerminalIcon } from "./Icons";
import { Menu, type MenuItem, useContextMenu } from "./Menu";
import { machinePlace, projectMenuItems } from "./ServicesColumn";
import { ShortcutBadge } from "./ShortcutBadge";
import { StateGlyph } from "./StateGlyph";
import styles from "./Sidebar.module.css";

type Props = {
  view: CoreView;
  /** Other Machines, each shown below this computer's Projects. */
  machines?: ShownMachine[];
  selection: SidebarSelection | null;
  onSelect: (selection: SidebarSelection) => void;
};

/**
 * The wordmark and project search, Ports and the Projects, then each other
 * Machine's, a newer version when there is one, and a footer with Settings,
 * Help and how many Services run.
 */
export function Sidebar({ view, machines = [], selection, onSelect }: Props) {
  const [search, setSearch] = useState("");
  const { groups } = useGroups();
  const agentControl = useAgentControl();
  const pendingApprovals = agentControl.requests.filter((r) => r.status === "pending").length;
  const query = search.trim().toLowerCase();
  const matching = (projects: Project[]) =>
    query ? projects.filter((p) => p.name.toLowerCase().includes(query) || p.key.includes(query)) : projects;
  const matchingGroups = query
    ? groups.filter((g) => g.name.toLowerCase().includes(query) || g.key.includes(query))
    : groups;
  const projects = matching(view.projects);
  const running = [...view.statuses.values()].filter((status) => isActive(status.state)).length;
  // Orca follows the selected row, as focus stays on the list.
  const listId = useId();
  const optionId = (key: string) => `${listId}-${key}`;
  const machineKey = (machineId: string, projectId: string) => `${machineId}:${projectId}`;
  const selectedKey =
    selection?.kind === "ports"
      ? "ports"
      : selection?.kind === "scripts"
        ? "scripts"
        : selection?.kind === "system"
          ? "system"
          : selection?.kind === "group" && matchingGroups.some((g) => g.id === selection.groupId)
            ? `group:${selection.groupId}`
            : selection?.kind === "project" && projects.some((project) => project.id === selection.projectId)
              ? selection.projectId
              : selection?.kind === "machineProject"
                ? machineKey(selection.machineId, selection.projectId)
                : null;

  return (
    <nav className={styles.sidebar} aria-label="Sidebar" data-column="sidebar">
      <header className={styles.header}>
        <span className={styles.wordmark} aria-label="zlocalhost">
          zlocalhost<span className={styles.colon}>:</span>
        </span>
        <div className={styles.searchRow}>
          <label className={styles.search}>
            <SearchIcon size={12} />
            <input
              type="search"
              placeholder="Search projects"
              aria-label="Search projects"
              value={search}
              spellCheck={false}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setSearch("");
                // ↩ opens the first match.
                if (event.key === "Enter" && projects[0]) onSelect({ kind: "project", projectId: projects[0].id });
              }}
            />
            {search && (
              <button className={styles.clear} aria-label="Clear Search" onClick={() => setSearch("")}>
                <ClearIcon size={13} />
              </button>
            )}
          </label>
          <Menu
            label="Add Project"
            button={{ className: "iconButton", content: <PlusIcon size={14} /> }}
            items={[
              { label: "New Project…", onSelect: () => showSheet({ kind: "addProject" }) },
              { label: "New Group…", onSelect: () => showSheet({ kind: "groupForm" }) },
              "separator",
              { label: "Discover from Watched Folders…", onSelect: () => showSheet({ kind: "discoverRepos" }) },
              { label: "Import Project…", onSelect: () => void importProject() },
            ]}
          />
        </div>
      </header>
      <ul
        className={styles.list}
        role="listbox"
        aria-label="Projects and Ports"
        aria-activedescendant={selectedKey ? optionId(selectedKey) : undefined}
        tabIndex={0}
      >
        <li
          id={optionId("ports")}
          className={`${styles.row} selectable`}
          role="option"
          aria-selected={selection?.kind === "ports"}
          aria-label="Ports"
          onClick={() => onSelect({ kind: "ports" })}
        >
          <GlobeIcon className={styles.portsIcon} size={14} />
          <span className={styles.name}>Ports</span>
        </li>
        <li
          id={optionId("scripts")}
          className={`${styles.row} selectable`}
          role="option"
          aria-selected={selection?.kind === "scripts"}
          aria-label="Scripts"
          onClick={() => onSelect({ kind: "scripts" })}
        >
          <TerminalIcon className={styles.portsIcon} size={14} />
          <span className={styles.name}>Scripts</span>
        </li>
        <li
          id={optionId("system")}
          className={`${styles.row} selectable`}
          role="option"
          aria-selected={selection?.kind === "system"}
          aria-label="System"
          onClick={() => onSelect({ kind: "system" })}
        >
          <GaugeIcon className={styles.portsIcon} size={14} />
          <span className={styles.name}>System</span>
        </li>
        <li className={`${styles.heading} ${styles.machineHeading}`} role="presentation">
          <span className={styles.machineName}>Groups</span>
          <button
            className={`iconButton ${styles.machineAdd}`}
            aria-label="New Group"
            title="New Group…"
            onClick={() => showSheet({ kind: "groupForm" })}
          >
            <PlusIcon size={12} />
          </button>
        </li>
        {matchingGroups.map((group) => (
          <GroupRow
            key={group.id}
            group={group}
            view={view}
            id={optionId(`group:${group.id}`)}
            isSelected={selection?.kind === "group" && selection.groupId === group.id}
            onSelect={() => onSelect({ kind: "group", groupId: group.id })}
          />
        ))}
        {matchingGroups.length === 0 && !query && (
          <li className={`${styles.note} secondary`} role="presentation">
            <button
              className="button compact"
              onClick={() => showSheet({ kind: "groupForm" })}
            >
              + Create Group…
            </button>
          </li>
        )}
        <li className={styles.heading} role="presentation">
          Projects
        </li>
        {projects.map((project) => (
          <ProjectRow
            key={project.id}
            project={project}
            view={view}
            index={view.projects.indexOf(project)}
            id={optionId(project.id)}
            isSelected={selection?.kind === "project" && selection.projectId === project.id}
            onSelect={() => onSelect({ kind: "project", projectId: project.id })}
          />
        ))}
        {projects.length === 0 && query && (
          <li className={`${styles.note} secondary`} role="presentation">
            No projects match “{search.trim()}”.
          </li>
        )}
        {machines.map((shown) => {
          const machineId = shown.machine.id;
          return [
            <li key={`${machineId}:heading`} className={`${styles.heading} ${styles.machineHeading}`} role="presentation">
              <span className={styles.machineName}>{shown.machine.name}</span>
              <Menu
                label={`Add Project on ${shown.machine.name}`}
                button={{ className: `iconButton ${styles.machineAdd}`, content: <PlusIcon size={12} /> }}
                items={machineAddItems(shown)}
              />
            </li>,
            <MachineNote key={`${machineId}:note`} shown={shown} />,
            ...matching(shown.view.projects).map((project) => (
              <ProjectRow
                key={machineKey(machineId, project.id)}
                project={project}
                view={shown.view}
                id={optionId(machineKey(machineId, project.id))}
                isSelected={selection?.kind === "machineProject" && selectedKey === machineKey(machineId, project.id)}
                isDimmed={!shown.isConnected}
                menuItems={() => machineProjectMenuItems(shown, project)}
                onSelect={() => onSelect({ kind: "machineProject", machineId, projectId: project.id })}
              />
            )),
          ];
        })}
      </ul>
      <GetStarted
        view={view}
        selectedProjectId={selection?.kind === "project" ? selection.projectId : null}
        onSelectProject={(projectId) => onSelect({ kind: "project", projectId })}
      />
      {pendingApprovals > 0 && (
        <div className={styles.approvalNotice} role="status">
          <span>
            {pendingApprovals} agent {pendingApprovals === 1 ? "request" : "requests"} waiting
          </span>
          <button className="button compact accent" onClick={() => onSelect({ kind: "agents" })}>
            Review
          </button>
        </div>
      )}
      <footer className={styles.footer}>
        <div className={styles.footerButtons}>
          <button
            className="iconButton"
            aria-label="Settings"
            title={`Settings (${shortcutLabel(SHORTCUTS.settings)})`}
            onClick={() => showAlert({ kind: "settings" })}
          >
            <GearIcon size={15} />
          </button>
          <Menu
            label="Help"
            items={helpMenuItems()}
            button={{ content: <HelpIcon size={15} />, className: "iconButton" }}
            align="left"
            isAbove
          />
        </div>
        <button
          className={`${styles.agentPill} ${agentControl.enabled ? styles.agentPillOn : ""}`}
          aria-label={`Agent Access: ${agentControl.enabled ? "On" : "Off"}`}
          title="Agent Access switch, approvals, and audit history"
          onClick={() => onSelect({ kind: "agents" })}
        >
          <span className={styles.agentDot} aria-hidden="true" />
          <span>{agentControl.enabled ? "Agents: On" : "Agents: Off"}</span>
        </button>
        {running > 0 && <span className={`${styles.running} mono secondary`}>{running}</span>}
      </footer>
    </nav>
  );
}

/**
 * The macOS app's Help menu, as this window has no menu bar: Keyboard
 * Shortcuts, and the first run's welcome and checklist on request.
 */
export function helpMenuItems(): MenuItem[] {
  return [
    { label: "Keyboard Shortcuts", onSelect: () => showAlert({ kind: "keyboardShortcuts" }) },
    "separator",
    { label: "Show Welcome…", onSelect: () => showSheet({ kind: "welcome" }) },
    { label: "Show Get Started Checklist", onSelect: showChecklistAgain },
  ];
}

function GroupRow({
  group,
  view,
  id,
  isSelected,
  onSelect,
}: {
  group: Group;
  view: CoreView;
  id: string;
  isSelected: boolean;
  onSelect: () => void;
}) {
  const total = group.members.length;
  const activeCount = group.members.filter((m) => isActive(serviceState(view, m.serviceId))).length;
  const context = useContextMenu(`${group.name} actions`, () => [
    { label: "Start Group", onSelect: () => void startGroup(group.id) },
    { label: "Stop Group", onSelect: () => void stopGroup(group.id) },
    "separator",
    { label: "Edit Group…", onSelect: () => showSheet({ kind: "groupForm", groupId: group.id }) },
    { label: "Remove Group", isDestructive: true, onSelect: () => void removeGroup(group.id) },
  ]);
  return (
    <li
      id={id}
      className={`${styles.row} selectable`}
      role="option"
      aria-selected={isSelected}
      aria-label={`Group ${group.name}, ${activeCount} of ${total} running`}
      onClick={onSelect}
      onContextMenu={context.onContextMenu}
    >
      <LayersIcon className={styles.portsIcon} size={14} />
      <span className={styles.name}>{group.name}</span>
      {total > 0 && (
        <span className={`${styles.groupCount} mono`}>
          {activeCount}/{total}
        </span>
      )}
      {context.menu}
    </li>
  );
}

type ProjectRowProps = {
  project: Project;
  view: CoreView;
  /** Its place among this computer's Projects, for its shortcut; none on another Machine. */
  index?: number;
  id: string;
  isSelected: boolean;
  onSelect: () => void;
  /** Its Machine isn't connected: what it shows is from before. */
  isDimmed?: boolean;
  menuItems?: () => MenuItem[];
};

function ProjectRow({ project, view, index, id, isSelected, onSelect, isDimmed = false, menuItems }: ProjectRowProps) {
  const state = view.projectStates.get(project.id) ?? null;
  const context = useContextMenu(`${project.name} actions`, menuItems ?? (() => projectMenuItems(project, true)));
  return (
    <li
      id={id}
      className={`${styles.row} selectable ${isDimmed ? styles.dimmed : ""}`}
      role="option"
      aria-selected={isSelected}
      aria-label={`${project.name}${project.isFavorite ? ", favourite" : ""}, ${projectServicesSummary(
        project,
        project.services.map((service) => serviceState(view, service.id)),
      )}`}
      onClick={onSelect}
      onContextMenu={context.onContextMenu}
    >
      <StateGlyph state={state} />
      <span className={styles.name}>{project.name}</span>
      {project.isFavorite && (
        <span className={styles.star} aria-hidden="true">
          ★
        </span>
      )}
      {index !== undefined && <ShortcutBadge kind="projects" index={index} />}
      {context.menu}
    </li>
  );
}

/**
 * How another Machine is, under its name, while that isn't plainly
 * connected: connecting, why it can't be reached (with Reconnect when it
 * waits for the user), or that it has no Projects.
 */
function MachineNote({ shown }: { shown: ShownMachine }) {
  const isReconnecting = shown.state.kind === "connecting" && shown.view.projects.length > 0;
  const text = shown.isConnected
    ? // Connected to an older localhost: its Projects are shown and run only.
      (shown.editProblem ?? (shown.view.projects.length === 0 ? `No projects on ${shown.machine.name}.` : null))
    : isReconnecting
      ? null
      : shown.summary;
  if (!text) return null;
  return (
    <li className={`${styles.note} ${styles.machineNote} secondary`} role="presentation">
      <span>{text}</span>
      {shown.needsUser && (
        <button
          className="button compact"
          aria-label={`Reconnect ${shown.machine.name}`}
          onClick={() => void reconnect(shown.machine.id)}
        >
          Reconnect
        </button>
      )}
    </li>
  );
}

async function reconnect(machineId: string) {
  report(await commands.reconnectMachine(machineId));
}

/** New Project… and Import Project… on another Machine, with why not while they can't be. */
export function machineAddItems(shown: ShownMachine): MenuItem[] {
  const machine = machineRef(shown);
  const disabledReason = shown.editProblem;
  return [
    { label: `New Project on ${machine.name}…`, disabledReason, onSelect: () => showSheet({ kind: "addProject", machine }) },
    { label: `Import Project on ${machine.name}…`, disabledReason, onSelect: () => void importProject(machine) },
  ];
}

/** Another Machine's Project: Start All and Stop All, then its edits, made there. */
function machineProjectMenuItems(shown: ShownMachine, project: Project): MenuItem[] {
  const machineId = shown.machine.id;
  const anyStoppable = project.services.some((service) => isStoppable(serviceState(shown.view, service.id)));
  return [
    ...(shown.isConnected && project.services.length > 0
      ? [{ label: "Start All", onSelect: () => void startAll(project.id, machineId) }]
      : []),
    ...(shown.isConnected && anyStoppable ? [{ label: "Stop All", onSelect: () => void stopAll(project.id, machineId) }] : []),
    { label: "Reconnect", onSelect: () => void reconnect(machineId) },
    "separator",
    ...projectMenuItems(project, true, machinePlace(shown)),
  ];
}
