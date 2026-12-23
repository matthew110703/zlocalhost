import type { Id } from "./bindings";

/**
 * What the sidebar shows: global utility views (Ports, Scripts, System,
 * Agents), a cross-project Group, a Project, or a Project of another Machine.
 */
export type SidebarSelection =
  | { kind: "ports" }
  | { kind: "scripts" }
  | { kind: "system" }
  | { kind: "agents" }
  | { kind: "group"; groupId: Id }
  | { kind: "project"; projectId: Id }
  | { kind: "machineProject"; machineId: Id; projectId: Id };

/** Sub-tab inside the 345px Project column: Services or Git Checkouts (Worktrees). */
export type ProjectTab = "services" | "checkouts";

/** What the log column shows: one Service, every Service of the Project, or nothing yet (as a Project opens). */
export type ServiceSelection = { kind: "service"; serviceId: Id } | { kind: "all" } | { kind: "none" };

export const allServices: ServiceSelection = { kind: "all" };
export const noService: ServiceSelection = { kind: "none" };
