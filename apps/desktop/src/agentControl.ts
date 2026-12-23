import { useSyncExternalStore } from "react";
import { type AgentHistoryEntry, type ChangeRequest, commands, type Id } from "./bindings";
import { showAlert } from "./ui";

export type AgentControlState = {
  enabled: boolean;
  requests: ChangeRequest[];
  history: AgentHistoryEntry[];
};

let state: AgentControlState = { enabled: false, requests: [], history: [] };
const listeners = new Set<() => void>();

function update(change: Partial<AgentControlState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

export async function loadAgentControl() {
  try {
    const [enabled, requests, history] = await Promise.all([
      commands.agentAccessEnabled(),
      commands.agentChangeRequests(),
      commands.agentHistory(50),
    ]);
    update({ enabled, requests, history });
  } catch {
    // Outside Tauri window (e.g. unit tests).
  }
}

export function useAgentControl(): AgentControlState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export async function setAgentAccessEnabled(enabled: boolean): Promise<boolean> {
  const result = await commands.setAgentAccessEnabled(enabled);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  update({ enabled: result.data });
  return true;
}

export async function resolveAgentChangeRequest(id: Id, approved: boolean): Promise<boolean> {
  const result = await commands.resolveAgentChangeRequest(id, approved);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  await loadAgentControl();
  return true;
}
