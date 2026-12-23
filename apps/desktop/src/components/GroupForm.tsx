import { useState } from "react";
import type { Group, GroupMember, Id } from "../bindings";
import type { CoreView } from "../core";
import { saveGroup, useGroups } from "../groups";
import { closeSheet } from "../ui";
import { Field, FieldGroup, FormSheet, TextField } from "./Form";
import { LayersIcon } from "./Icons";
import styles from "./MasterDetail.module.css";

type Props = {
  view: CoreView;
  groupId?: Id;
  onSaved?: (group: Group) => void;
};

function makeKey(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "group";
}

function newUuid(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).toUpperCase();
}

export function GroupForm({ view, groupId, onSaved }: Props) {
  const { groups } = useGroups();
  const editing = groupId ? groups.find((g) => g.id === groupId) : undefined;
  const [name, setName] = useState(editing?.name ?? "");
  const [openUrl, setOpenUrl] = useState(editing?.openUrlAfterStart ?? "");
  const [members, setMembers] = useState<GroupMember[]>(editing?.members ?? []);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const toggleService = (projectId: Id, serviceId: Id) => {
    setMembers((prev) => {
      if (prev.some((m) => m.serviceId === serviceId)) {
        return prev.filter((m) => m.serviceId !== serviceId);
      }
      return [...prev, { projectId, serviceId, checkoutPath: null, expectedBranch: null, dependsOn: [] }];
    });
  };

  const setBranch = (serviceId: Id, branch: string) => {
    setMembers((prev) =>
      prev.map((m) => (m.serviceId === serviceId ? { ...m, expectedBranch: branch.trim() || null } : m)),
    );
  };

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a group name.");
      return;
    }
    setIsSaving(true);
    setError(null);
    const group: Group = {
      id: editing?.id ?? newUuid(),
      name: trimmed,
      key: editing?.key ?? makeKey(trimmed),
      members,
      openUrlAfterStart: openUrl.trim() || null,
    };
    const ok = await saveGroup(group);
    setIsSaving(false);
    if (ok) {
      onSaved?.(group);
      closeSheet();
    }
  };

  return (
    <FormSheet
      icon={<LayersIcon size={18} />}
      title={editing ? `Edit ${editing.name}` : "New Group"}
      subtitle="Start and stop services from multiple projects together in order."
      primaryTitle={editing ? "Save Group" : "Create Group"}
      isPrimaryDisabled={isSaving || !name.trim()}
      error={error}
      onCancel={closeSheet}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field title="Group name">
          {(id) => (
            <TextField
              id={id}
              value={name}
              onChange={setName}
              placeholder="Bus Booking"
              autoFocus
            />
          )}
        </Field>
        <Field title="Open URL after start" note="optional">
          {(id) => (
            <TextField
              id={id}
              value={openUrl}
              onChange={setOpenUrl}
              placeholder="http://localhost:3000"
              isMonospaced
            />
          )}
        </Field>
      </FieldGroup>

      <FieldGroup>
        <p className="secondary" style={{ margin: 0, fontSize: 11, fontWeight: 600 }}>
          Services (in start order)
        </p>
        {view.projects.length === 0 ? (
          <p className="secondary">Add at least one Project first.</p>
        ) : (
          view.projects.map((project) => (
            <div key={project.id} className={styles.card}>
              <div className={styles.cardHeader}>
                <strong style={{ fontSize: 12 }}>{project.name}</strong>
                <span className="mono secondary" style={{ fontSize: 11 }}>
                  {project.key}
                </span>
              </div>
              {project.services.length === 0 ? (
                <span className="secondary" style={{ fontSize: 11.5 }}>
                  No services configured
                </span>
              ) : (
                project.services.map((service) => {
                  const member = members.find((m) => m.serviceId === service.id);
                  const checked = member !== undefined;
                  return (
                    <div key={service.id} className={styles.actionsRow}>
                      <label style={{ display: "flex", alignItems: "center", gap: 6, flex: 1 }}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleService(project.id, service.id)}
                        />
                        <span>{service.name}</span>
                        {service.port !== null && <span className="mono secondary">:{service.port}</span>}
                      </label>
                      {checked && (
                        <input
                          className="mono"
                          style={{
                            width: 120,
                            height: 24,
                            padding: "0 6px",
                            borderRadius: 5,
                            border: "1px solid var(--separator)",
                            background: "var(--surface-column)",
                            color: "var(--text)",
                            fontSize: 11,
                          }}
                          placeholder="branch (opt)"
                          aria-label={`Expected branch for ${service.name}`}
                          value={member.expectedBranch ?? ""}
                          onChange={(e) => setBranch(service.id, e.target.value)}
                        />
                      )}
                    </div>
                  );
                })
              )}
            </div>
          ))
        )}
      </FieldGroup>
    </FormSheet>
  );
}
