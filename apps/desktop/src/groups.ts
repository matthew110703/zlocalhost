import { useSyncExternalStore } from "react";
import { commands, type Group, type Id } from "./bindings";
import { showAlert } from "./ui";

export type GroupsState = {
  groups: Group[];
  activeGroupIds: ReadonlySet<Id>;
};

let state: GroupsState = { groups: [], activeGroupIds: new Set() };
const listeners = new Set<() => void>();

function update(change: Partial<GroupsState>) {
  state = { ...state, ...change };
  listeners.forEach((listener) => listener());
}

export async function loadGroups() {
  try {
    const groups = await commands.groups();
    update({ groups });
  } catch {
    // Tests or pre-ready environments without Tauri invoke.
  }
}

export function useGroups(): GroupsState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export async function saveGroup(group: Group): Promise<boolean> {
  const result = await commands.saveGroup(group);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  update({ groups: result.data });
  return true;
}

export async function removeGroup(id: Id): Promise<boolean> {
  const result = await commands.removeGroup(id);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  const nextActive = new Set(state.activeGroupIds);
  nextActive.delete(id);
  update({ groups: result.data, activeGroupIds: nextActive });
  return true;
}

export async function startGroup(id: Id): Promise<boolean> {
  const result = await commands.startGroup(id);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  const nextActive = new Set(state.activeGroupIds);
  nextActive.add(id);
  update({ activeGroupIds: nextActive });
  return true;
}

export async function stopGroup(id: Id): Promise<boolean> {
  const otherActive = [...state.activeGroupIds].filter((other) => other !== id);
  const result = await commands.stopGroup(id, otherActive);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return false;
  }
  const nextActive = new Set(state.activeGroupIds);
  nextActive.delete(id);
  update({ activeGroupIds: nextActive });
  return true;
}

export async function exportGroupYaml(id: Id): Promise<string | null> {
  const result = await commands.exportGroupYaml(id);
  if (result.status === "error") {
    showAlert({ kind: "error", message: result.error.message });
    return null;
  }
  return result.data;
}
