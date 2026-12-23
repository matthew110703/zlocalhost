import { useEffect, useMemo, useState } from "react";
import { askAboutFoundOrphans, runLaunchChecks } from "./actions";
import { loadAgentControl } from "./agentControl";
import { commands, events, type Reveal } from "./bindings";
import { AgentControlView } from "./components/AgentControlView";
import { Alerts } from "./components/Alerts";
import { Announcer, MachinesAnnouncer } from "./components/Announcer";
import { CommandPalette } from "./components/CommandPalette";
import { EmptyState, KeyTip } from "./components/EmptyState";
import { GroupView } from "./components/GroupView";
import { BranchIcon, FolderIcon, LinesIcon, TerminalIcon } from "./components/Icons";
import { LogPane } from "./components/LogPane";
import { PortsView } from "./components/PortsView";
import { ScriptsView } from "./components/ScriptsView";
import { machinePlace, type Place, ProjectActions, ServicesColumn, thisComputer } from "./components/ServicesColumn";
import { Sheets } from "./components/Sheets";
import { Sidebar } from "./components/Sidebar";
import { SystemView } from "./components/SystemView";
import { Toolbar } from "./components/Toolbar";
import { WorktreesPanel } from "./components/WorktreesPanel";
import type { CoreView } from "./core";
import { importProject } from "./editors";
import { loadGroups, useGroups } from "./groups";
import { SHORTCUTS, serviceShortcut, shortcutLabel } from "./keyboard";
import { startMachines, useMachines } from "./machines";
import { PROJECT_CONCEPT } from "./onboarding";
import type { Navigator } from "./palette";
import { loadHome, tildePath } from "./paths";
import { onPerfMeasurement, runPerfMeasurement } from "./perf";
import { allServices, noService, type ProjectTab, type ServiceSelection, type SidebarSelection } from "./selection";
import { loadSettings } from "./settings";
import { useWindowShortcuts } from "./shortcuts";
import { startCore, useCore } from "./store";
import { showSheet, useUi } from "./ui";
import mdStyles from "./components/MasterDetail.module.css";

let started: Promise<void> | null = null;

/**
 * Subscribes to the core, then asks the launch questions: once per window, though effects may run twice.
 * A WSL distro's Orphans are asked about when it connects, which may be later.
 */
function start(): Promise<void> {
  started ??= Promise.all([
    loadSettings(),
    loadHome(),
    startCore(),
    startMachines(),
    loadGroups(),
    loadAgentControl(),
  ]).then(async () => {
    void events.orphansFound.listen(() => void askAboutFoundOrphans());
    await runLaunchChecks();
    await runPerfMeasurement();
  });
  return started;
}

export function App() {
  const core = useCore();

  useEffect(() => {
    void start();
  }, []);

  if (core.phase === "loading") return null;
  if (core.phase === "failed") {
    return (
      <main className="failed" role="alert">
        <EmptyState icon={<FolderIcon size={40} />} title="zlocalhost couldn’t open its data" description={core.message} />
      </main>
    );
  }

  return <MainWindow view={core.view} />;
}

/** Sidebar → Services (or Ports) → log, the sheets and alerts over them, and the keyboard. */
function MainWindow({ view }: { view: CoreView }) {
  const [sidebarSelection, setSidebarSelection] = useState<SidebarSelection | null>(null);
  const [selection, setSelection] = useState<ServiceSelection>(noService);
  const [projectTab, setProjectTab] = useState<ProjectTab>("services");
  const { isPaletteOpen, sheet, alerts } = useUi();
  const { groups } = useGroups();
  // Under a sheet, an alert or the palette, the window behind can't be reached, by screen readers either.
  const isBehindModal = isPaletteOpen || sheet !== null || alerts.length > 0;

  const machines = useMachines();
  const isPorts = sidebarSelection?.kind === "ports";
  const isScripts = sidebarSelection?.kind === "scripts";
  const isSystem = sidebarSelection?.kind === "system";
  const isAgents = sidebarSelection?.kind === "agents";
  const selectedGroup =
    sidebarSelection?.kind === "group" ? groups.find((g) => g.id === sidebarSelection.groupId) : undefined;
  const isGlobalView = isPorts || isScripts || isSystem || isAgents || selectedGroup !== undefined;
  const selectedId = sidebarSelection?.kind === "project" ? sidebarSelection.projectId : null;
  // A Project of another Machine, while it still has it.
  const onMachine = sidebarSelection?.kind === "machineProject" ? sidebarSelection : null;
  const machine = onMachine ? machines.find((shown) => shown.machine.id === onMachine.machineId) : undefined;
  const machineProject = machine?.view.projects.find((project) => project.id === onMachine?.projectId);
  const place: Place = machine && machineProject ? machinePlace(machine) : thisComputer;
  const selectedView = machine && machineProject ? machine.view : view;
  const selected = isGlobalView
    ? undefined
    : (machineProject ?? view.projects.find((project) => project.id === selectedId) ?? view.projects[0]);
  const select = (next: SidebarSelection) => {
    setSidebarSelection(next);
    setSelection(noService);
    setProjectTab("services");
  };
  const navigator = useMemo<Navigator>(
    () => ({
      selectPorts: () => select({ kind: "ports" }),
      selectScripts: () => select({ kind: "scripts" }),
      selectSystem: () => select({ kind: "system" }),
      selectAgents: () => select({ kind: "agents" }),
      selectProject: (projectId) => select({ kind: "project", projectId }),
      selectService: (projectId, serviceId) => {
        setSidebarSelection({ kind: "project", projectId });
        setSelection({ kind: "service", serviceId });
        setProjectTab("services");
      },
    }),
    [],
  );
  useWindowShortcuts({ view, selected, selection, setSelection, navigator, place, selectedView });
  useReveal(navigator);
  useEffect(() => onPerfMeasurement(() => setSelection(allServices)), []);

  const projectTabSwitcher =
    !place.machineId && selected ? (
      <div className={mdStyles.segmented} role="group" aria-label="Project view">
        <button
          className={mdStyles.segment}
          aria-pressed={projectTab === "services"}
          onClick={() => setProjectTab("services")}
        >
          <TerminalIcon size={11} />
          Services
        </button>
        <button
          className={mdStyles.segment}
          aria-pressed={projectTab === "checkouts"}
          onClick={() => setProjectTab("checkouts")}
        >
          <BranchIcon size={11} />
          Checkouts
        </button>
      </div>
    ) : undefined;

  return (
    <div className="app">
      <div className="contents" inert={isBehindModal}>
        <Sidebar
          view={view}
          machines={machines}
          selection={
            isPorts || isScripts || isSystem || isAgents || selectedGroup
              ? sidebarSelection
              : machine && machineProject
                ? { kind: "machineProject", machineId: machine.machine.id, projectId: machineProject.id }
                : selected
                  ? { kind: "project", projectId: selected.id }
                  : null
          }
          onSelect={select}
        />
        {isPorts ? (
          <>
            <Toolbar title="Ports" />
            <PortsView view={view} />
          </>
        ) : isScripts ? (
          <ScriptsView />
        ) : isSystem ? (
          <SystemView />
        ) : isAgents ? (
          <AgentControlView />
        ) : selectedGroup ? (
          <GroupView group={selectedGroup} view={view} onRemoved={() => setSidebarSelection(null)} />
        ) : selected ? (
          <>
            <Toolbar
              title={selected.name}
              // A path on another Machine isn't one here.
              subtitle={machine && place.machineId ? `${machine.machine.name} · ${selected.path}` : tildePath(selected.path)}
              actions={<ProjectActions project={selected} view={selectedView} place={place} />}
            />
            {projectTab === "checkouts" && !place.machineId ? (
              <WorktreesPanel project={selected} headerSlot={projectTabSwitcher} />
            ) : (
              <>
                <ServicesColumn
                  project={selected}
                  view={selectedView}
                  selection={selection}
                  onSelect={setSelection}
                  place={place}
                  headerSlot={projectTabSwitcher}
                />
                {selection.kind === "none" ? (
                  <section className="emptyLog" data-column="detail">
                    <EmptyState
                      icon={<LinesIcon size={40} />}
                      title="No Service Selected"
                      description="Select a service to see its output."
                      tip={
                        selected.services.length > 0 && (
                          <KeyTip before="or press" keys={`${shortcutLabel(serviceShortcut(0)!)}–9`} />
                        )
                      }
                    />
                  </section>
                ) : (
                  <LogPane project={selected} view={selectedView} selection={selection} place={place} />
                )}
              </>
            )}
          </>
        ) : (
          <>
            <Toolbar title="zlocalhost" />
            <section className="emptyColumn" data-column="list">
              <EmptyState
                icon={<FolderIcon size={40} />}
                title="Add Your First Project"
                description={PROJECT_CONCEPT}
                links={[
                  { label: "Import Project…", onClick: () => void importProject() },
                  { label: "Connect Your Agents…", onClick: () => showSheet({ kind: "connectAgents" }) },
                ]}
                tip={
                  <KeyTip
                    before="Press"
                    keys={shortcutLabel(SHORTCUTS.keyboardShortcuts)}
                    after="to see every keyboard shortcut."
                  />
                }
              >
                <button className="button accent" onClick={() => showSheet({ kind: "addProject" })}>
                  Add Project…
                </button>
              </EmptyState>
            </section>
            <section className="emptyLog" data-column="detail">
              <EmptyState
                icon={<LinesIcon size={40} />}
                title="No Service Selected"
                description="Select a service to see its output."
              />
            </section>
          </>
        )}
      </div>
      <Sheets
        view={view}
        onSelectProject={(projectId, onMachine) =>
          onMachine ? select({ kind: "machineProject", machineId: onMachine.id, projectId }) : navigator.selectProject(projectId)
        }
        onSelectService={(projectId, serviceId, onMachine) => {
          if (!onMachine) return navigator.selectService(projectId, serviceId);
          setSidebarSelection({ kind: "machineProject", machineId: onMachine.id, projectId });
          setSelection({ kind: "service", serviceId });
        }}
      />
      {isPaletteOpen && (
        <CommandPalette
          view={view}
          selected={place.machineId ? undefined : selected}
          selection={selection}
          navigator={navigator}
          machines={machines}
          onMachine={machine && machineProject ? { machine, project: machineProject } : null}
        />
      )}
      <Alerts view={view} />
      <Announcer view={view} selectedProjectId={place.machineId ? null : (selected?.id ?? null)} />
      <MachinesAnnouncer machines={machines} selected={place.machineId ? { machineId: place.machineId, projectId: selected?.id ?? null } : null} />
    </div>
  );
}

/** Goes where the tray asks: once as the window opens, then on each reveal while it is open. */
function useReveal(navigator: Navigator) {
  useEffect(() => {
    const go = (reveal: Reveal | null) => {
      if (reveal?.kind === "ports") navigator.selectPorts();
      else if (reveal?.serviceId) navigator.selectService(reveal.projectId, reveal.serviceId);
      else if (reveal) navigator.selectProject(reveal.projectId);
    };
    void commands.takeReveal().then(go);
    const unlisten = events.reveal.listen((event) => go(event.payload));
    return () => void unlisten.then((stop) => stop());
  }, [navigator]);
}
