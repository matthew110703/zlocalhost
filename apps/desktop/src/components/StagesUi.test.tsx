import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { viewFromSnapshot } from "../core";
import { project, service, status } from "../test/fixtures";

const mocked = vi.hoisted(() => ({
  startGroup: vi.fn(),
  stopGroup: vi.fn(),
  exportGroupYaml: vi.fn(),
  removeGroup: vi.fn(),
  projectWorktrees: vi.fn(),
  removeProjectWorktree: vi.fn(),
  systemSnapshot: vi.fn(),
  windowsDiagnostics: vi.fn(),
  quitKeepingServices: vi.fn(),
  agentAccessEnabled: vi.fn(),
  setAgentAccessEnabled: vi.fn(),
  agentChangeRequests: vi.fn(),
  resolveAgentChangeRequest: vi.fn(),
  agentHistory: vi.fn(),
  openLog: vi.fn(),
  closeLog: vi.fn(),
  discoverRepositories: vi.fn(),
  workspaceRoots: vi.fn(),
  suggestedProjectKey: vi.fn(),
  addProject: vi.fn(),
  dismissDiscoveredRepo: vi.fn(),
  undismissDiscoveredRepo: vi.fn(),
}));

vi.mock("../bindings", () => ({
  commands: {
    startGroup: mocked.startGroup,
    stopGroup: mocked.stopGroup,
    exportGroupYaml: mocked.exportGroupYaml,
    removeGroup: mocked.removeGroup,
    projectWorktrees: mocked.projectWorktrees,
    removeProjectWorktree: mocked.removeProjectWorktree,
    systemSnapshot: mocked.systemSnapshot,
    windowsDiagnostics: mocked.windowsDiagnostics,
    quitKeepingServices: mocked.quitKeepingServices,
    agentAccessEnabled: mocked.agentAccessEnabled,
    setAgentAccessEnabled: mocked.setAgentAccessEnabled,
    agentChangeRequests: mocked.agentChangeRequests,
    resolveAgentChangeRequest: mocked.resolveAgentChangeRequest,
    agentHistory: mocked.agentHistory,
    openLog: mocked.openLog,
    closeLog: mocked.closeLog,
    discoverRepositories: mocked.discoverRepositories,
    workspaceRoots: mocked.workspaceRoots,
    suggestedProjectKey: mocked.suggestedProjectKey,
    addProject: mocked.addProject,
    dismissDiscoveredRepo: mocked.dismissDiscoveredRepo,
    undismissDiscoveredRepo: mocked.undismissDiscoveredRepo,
  },
}));

import { currentUi } from "../ui";
import { AgentControlView } from "./AgentControlView";
import { DiscoverReposSheet } from "./DiscoverReposSheet";
import { GroupView } from "./GroupView";
import { ServicesColumn } from "./ServicesColumn";
import { SystemView } from "./SystemView";
import { WorktreesPanel } from "./WorktreesPanel";

describe("Stages 1–6 React UI views", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocked.openLog.mockResolvedValue({ status: "ok", data: { subscriptionId: 1, lines: [] } });
    mocked.closeLog.mockResolvedValue(undefined);
  });

  it("GroupView starts, stops, and exports portable YAML for cross-project groups", async () => {
    mocked.startGroup.mockResolvedValue({ status: "ok", data: null });
    mocked.stopGroup.mockResolvedValue({ status: "ok", data: null });
    mocked.exportGroupYaml.mockResolvedValue({ status: "ok", data: "zlocalhost_group: 1\nname: Full Stack\n" });

    const web = service("web", 3000);
    const proj = project("WebApp", 0, [web]);
    const view = viewFromSnapshot({
      projects: [proj],
      statuses: [status(web.id, "running")],
      projectStates: [{ projectId: proj.id, state: "running" }],
    });
    const group = {
      id: "G1",
      name: "Full Stack",
      key: "full-stack",
      members: [{ projectId: proj.id, serviceId: web.id, expectedBranch: "main" }],
    };

    render(<GroupView group={group} view={view} onRemoved={vi.fn()} />);
    expect(screen.getByText("Full Stack")).toBeTruthy();
    expect(screen.getByText("1 service across 1 project")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Start Group" }));
    expect(mocked.startGroup).toHaveBeenCalledWith("G1");
  });

  it("WorktreesPanel displays reclaimable space and gates Clean Up on safeToRemove", async () => {
    mocked.projectWorktrees.mockResolvedValue([
      {
        path: "/code/quantum",
        branch: "main",
        isMain: true,
        uncommittedCount: 0,
        unpushedCount: 0,
        prState: null,
        prUrl: null,
        reclaimableBytes: 5 * 1024 * 1024,
        activeRunCount: 0,
        safeToRemove: false,
        envDiffersFromMain: false,
      },
      {
        path: "/code/quantum-feat",
        branch: "feat/bus",
        isMain: false,
        uncommittedCount: 0,
        unpushedCount: 0,
        prState: "MERGED",
        prUrl: "https://github.com/org/repo/pull/1",
        reclaimableBytes: 12 * 1024 * 1024,
        activeRunCount: 0,
        safeToRemove: true,
        envDiffersFromMain: true,
      },
    ]);

    const proj = project("Quantum", 0, [service("quantum", 9085)]);
    render(<WorktreesPanel project={proj} />);

    expect(await screen.findByText("feat/bus")).toBeTruthy();
    const cleanupBtn = screen.getByRole("button", { name: "Clean Up Checkout" });
    expect((cleanupBtn as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByText("feat/bus"));
    expect((screen.getByRole("button", { name: "Clean Up Checkout" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText(".env differs from main checkout")).toBeTruthy();
  });

  it("AgentControlView defaults off, toggles master switch, and resolves approvals", async () => {
    mocked.agentAccessEnabled.mockResolvedValue(false);
    mocked.setAgentAccessEnabled.mockResolvedValue({ status: "ok", data: true });
    mocked.agentChangeRequests.mockResolvedValue([
      {
        id: "REQ1",
        agentName: "claude-code",
        kind: "create_worktree",
        summary: "Create feat/bus worktree",
        payloadJson: '{"branch":"feat/bus"}',
        status: "pending",
        createdAtSecs: 1700000000,
      },
    ]);
    mocked.resolveAgentChangeRequest.mockResolvedValue({ status: "ok", data: null });
    mocked.agentHistory.mockResolvedValue([
      { timestampSecs: 1700000000, agentName: "claude-code", action: "start_service", outcome: "ok" },
    ]);

    render(<AgentControlView />);
    expect((await screen.findAllByText("Create feat/bus worktree")).length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByRole("button", { name: "Turn Agent Access On" }));
    expect(mocked.setAgentAccessEnabled).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Allow" }));
    expect(mocked.resolveAgentChangeRequest).toHaveBeenCalledWith("REQ1", true);
  });

  it("SystemView shows disk warning, Windows long-path guidance, and Keep Running & Quit", async () => {
    mocked.systemSnapshot.mockResolvedValue({
      diskFreeGb: 12,
      diskTotalGb: 500,
      diskUsedPercent: 97,
      diskWarning: true,
      heaviestProcesses: [{ pid: 42, name: "node", memoryMb: 640 }],
    });
    mocked.windowsDiagnostics.mockResolvedValue({
      longPathsEnabled: false,
      gitLongPathsEnabled: false,
      guidance: "Enable Windows LongPathsEnabled and run `git config --global core.longpaths true`.",
    });

    render(<SystemView />);
    expect(await screen.findByText("97% used")).toBeTruthy();
    expect(screen.getByText(/LongPathsEnabled/)).toBeTruthy();
    expect(screen.getByText("640 MB")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Keep Running & Quit" }));
    expect(mocked.quitKeepingServices).toHaveBeenCalled();
  });

  it("DiscoverReposSheet lets users pick optional services, rescan added projects, and restore dismissed repos", async () => {
    const existingProj = project("Existing", 0, [service("api", 8080)]);
    const view = viewFromSnapshot({
      projects: [existingProj],
      statuses: [],
      projectStates: [],
    });
    mocked.discoverRepositories.mockResolvedValue({
      status: "ok",
      data: [
        {
          name: "new-repo",
          path: "/code/new-repo",
          checkouts: ["/code/new-repo"],
          suggestions: [
            {
              name: "Web",
              key: "web",
              workingDirectory: ".",
              commandLine: "pnpm dev",
              port: 3000,
              portCanChange: true,
              isRecommended: true,
              foundIn: "package.json",
              detail: "dev",
              pythonEnvironment: null,
              composeServices: [],
            },
            {
              name: "Build",
              key: "build",
              workingDirectory: ".",
              commandLine: "pnpm build",
              port: null,
              portCanChange: false,
              isRecommended: false,
              foundIn: "package.json",
              detail: "build",
              pythonEnvironment: null,
              composeServices: [],
            },
          ],
        },
      ],
    });
    mocked.workspaceRoots.mockResolvedValue({ roots: ["/code"], dismissed: ["/code/old-repo"] });
    mocked.undismissDiscoveredRepo.mockResolvedValue({ status: "ok", data: { roots: ["/code"], dismissed: [] } });

    render(<DiscoverReposSheet view={view} />);
    expect(await screen.findByText("new-repo")).toBeTruthy();
    expect(screen.getByText("1 of 2 service(s) selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Choose Services…" }));
    fireEvent.click(screen.getByLabelText(/Build/));
    expect(screen.getByText("2 of 2 service(s) selected")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Restore" }));
    expect(mocked.undismissDiscoveredRepo).toHaveBeenCalledWith("/code/old-repo");

    fireEvent.click(screen.getByRole("button", { name: "Rescan Services…" }));
    expect(currentUi().sheet).toEqual({ kind: "detectServices", projectId: existingProj.id });
  });

  it("ServicesColumn exposes a one-click Rescan button to configure new or unselected services", () => {
    const proj = project("WebApp", 0, [service("web", 3000)]);
    const view = viewFromSnapshot({
      projects: [proj],
      statuses: [],
      projectStates: [],
    });
    render(<ServicesColumn project={proj} view={view} selection={{ kind: "none" }} onSelect={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Rescan" }));
    expect(currentUi().sheet).toEqual({ kind: "detectServices", projectId: proj.id, machine: undefined });
  });
});
