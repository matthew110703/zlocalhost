import { useState } from "react";
import { commands, type Project } from "../bindings";
import { closeSheet } from "../ui";
import { Field, FieldGroup, FormSheet, TextField } from "./Form";
import { BranchIcon, LayersIcon } from "./Icons";

export function CreateWorktreeSheet({ project }: { project: Project }) {
  const [branch, setBranch] = useState("");
  const [destPath, setDestPath] = useState("");
  const [envFiles, setEnvFiles] = useState(".env, .env.local");
  const [error, setError] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  const submit = async () => {
    const cleanBranch = branch.trim();
    const cleanDest = destPath.trim() || `${project.path}-${cleanBranch.replace(/[^a-zA-Z0-9_-]+/g, "-")}`;
    if (!cleanBranch) {
      setError("Enter a branch name.");
      return;
    }
    setIsWorking(true);
    setError(null);
    const envs = envFiles
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const result = await commands.createProjectWorktree(project.path, cleanDest, cleanBranch, envs);
    setIsWorking(false);
    if (result.status === "error") {
      setError(result.error.message);
      return;
    }
    closeSheet();
  };

  return (
    <FormSheet
      icon={<BranchIcon size={18} />}
      title={`New Checkout — ${project.name}`}
      subtitle="Creates a Git worktree and copies selected environment files."
      primaryTitle={isWorking ? "Creating…" : "Create Checkout"}
      isPrimaryDisabled={isWorking || !branch.trim()}
      error={error}
      onCancel={closeSheet}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field title="Branch name">
          {(id) => <TextField id={id} value={branch} onChange={setBranch} placeholder="feat/bus-booking" isMonospaced autoFocus />}
        </Field>
        <Field title="Folder path" note="optional — defaults beside main repo">
          {(id) => (
            <TextField
              id={id}
              value={destPath}
              onChange={setDestPath}
              placeholder={`${project.path}-feat`}
              isMonospaced
            />
          )}
        </Field>
        <Field title="Copy env files" note="comma-separated">
          {(id) => <TextField id={id} value={envFiles} onChange={setEnvFiles} placeholder=".env, .env.local" isMonospaced />}
        </Field>
      </FieldGroup>
    </FormSheet>
  );
}

/**
 * Stage 5: creates a distinct secondary Service (`<name> @ <branch>`) pointed
 * at a second checkout on an alternate port with optional `--port` override.
 */
export function SideBySideCopySheet({
  project,
  checkoutPath,
  branch,
}: {
  project: Project;
  checkoutPath: string;
  branch: string;
}) {
  const [serviceId, setServiceId] = useState(project.services[0]?.id ?? "");
  const base = project.services.find((s) => s.id === serviceId) ?? project.services[0];
  const [altPort, setAltPort] = useState(base?.port ? String(base.port + 100) : "9100");
  const [portFlag, setPortFlag] = useState("--port");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const submit = async () => {
    if (!base) return;
    const portNum = Number(altPort.trim());
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      setError("Enter a valid port between 1 and 65535.");
      return;
    }
    setIsSaving(true);
    setError(null);
    const keySlug = `${base.key}-${branch}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    const flag = portFlag.trim();
    const commandLine = flag ? `${base.commandLine} ${flag} ${portNum}` : base.commandLine;
    const result = await commands.addService(project.id, {
      name: `${base.name} @ ${branch}`,
      key: keySlug || `${base.key}-copy`,
      workingDirectory: checkoutPath,
      commandLine,
      port: String(portNum),
      url: "",
      portCanChange: false,
      variables: [],
      dependencies: [],
      isExcludedFromStartAll: true,
      pythonEnvironment: base.pythonEnvironment ?? "",
      runBefore: base.runBefore ?? "",
    });
    setIsSaving(false);
    if (result.status === "error") {
      setError(result.error.message);
      return;
    }
    closeSheet();
  };

  return (
    <FormSheet
      icon={<LayersIcon size={18} />}
      title={`Run Side-by-Side — ${branch}`}
      subtitle="Creates a second Service copy on its own port so both checkouts run together."
      primaryTitle={isSaving ? "Adding…" : "Add Side-by-Side Service"}
      isPrimaryDisabled={isSaving || !base}
      error={error}
      onCancel={closeSheet}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field title="Base service">
          {(id) => (
            <select
              id={id}
              value={serviceId}
              onChange={(e) => setServiceId(e.target.value)}
              style={{
                width: "100%",
                height: 30,
                padding: "0 8px",
                borderRadius: 6,
                border: "1px solid var(--separator)",
                background: "var(--surface-column)",
                color: "var(--text)",
              }}
            >
              {project.services.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.port ? `(:${s.port})` : ""}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field title="Alternate port">
          {(id) => <TextField id={id} value={altPort} onChange={setAltPort} isMonospaced />}
        </Field>
        <Field title="Port override flag" note="leave empty if command reads $PORT">
          {(id) => <TextField id={id} value={portFlag} onChange={setPortFlag} placeholder="--port" isMonospaced />}
        </Field>
      </FieldGroup>
    </FormSheet>
  );
}
