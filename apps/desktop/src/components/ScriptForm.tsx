import { useEffect, useState } from "react";
import { commands, type Id, type Script } from "../bindings";
import { closeSheet } from "../ui";
import { Field, FieldGroup, FormSheet, SwitchRow, TextField } from "./Form";
import { TerminalIcon } from "./Icons";

function makeKey(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "script"
  );
}

function newUuid(): string {
  return (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`).toUpperCase();
}

export function ScriptForm({ scriptId }: { scriptId?: Id }) {
  const [existing, setExisting] = useState<Script | null>(null);
  const [name, setName] = useState("");
  const [workingDirectory, setWorkingDirectory] = useState(".");
  const [macosCommand, setMacosCommand] = useState("");
  const [windowsCommand, setWindowsCommand] = useState("");
  const [wslCommand, setWslCommand] = useState("");
  const [previewCommand, setPreviewCommand] = useState("");
  const [askFirst, setAskFirst] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!scriptId) return;
    void commands.scripts().then((list) => {
      const found = list.find((s) => s.id === scriptId);
      if (!found) return;
      setExisting(found);
      setName(found.name);
      setWorkingDirectory(found.workingDirectory);
      setMacosCommand(found.macosCommand ?? "");
      setWindowsCommand(found.windowsCommand ?? "");
      setWslCommand(found.wslCommand ?? "");
      setPreviewCommand(found.previewCommand ?? "");
      setAskFirst(found.askFirst ?? false);
    });
  }, [scriptId]);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a script name.");
      return;
    }
    if (!macosCommand.trim() && !windowsCommand.trim() && !wslCommand.trim()) {
      setError("Enter at least one command (macOS, Windows, or WSL).");
      return;
    }
    setIsSaving(true);
    setError(null);
    const script: Script = {
      id: existing?.id ?? newUuid(),
      name: trimmed,
      key: existing?.key ?? makeKey(trimmed),
      workingDirectory: workingDirectory.trim() || ".",
      macosCommand: macosCommand.trim() || null,
      windowsCommand: windowsCommand.trim() || null,
      wslCommand: wslCommand.trim() || null,
      askFirst,
      previewCommand: previewCommand.trim() || null,
    };
    const res = await commands.saveScript(script);
    setIsSaving(false);
    if (res.status === "error") {
      setError(res.error.message);
      return;
    }
    closeSheet();
  };

  return (
    <FormSheet
      icon={<TerminalIcon size={18} />}
      title={existing ? `Edit ${existing.name}` : "New Script"}
      subtitle="One-off command with optional OS variants and confirmation."
      primaryTitle={existing ? "Save Script" : "Create Script"}
      isPrimaryDisabled={isSaving || !name.trim()}
      error={error}
      onCancel={closeSheet}
      onSubmit={() => void submit()}
    >
      <FieldGroup>
        <Field title="Name">
          {(id) => <TextField id={id} value={name} onChange={setName} placeholder="Prune pnpm store" autoFocus />}
        </Field>
        <Field title="Working directory">
          {(id) => <TextField id={id} value={workingDirectory} onChange={setWorkingDirectory} placeholder="." isMonospaced />}
        </Field>
        <Field title="macOS command" note="optional">
          {(id) => <TextField id={id} value={macosCommand} onChange={setMacosCommand} placeholder="pnpm store prune" isMonospaced />}
        </Field>
        <Field title="Windows command" note="optional">
          {(id) => <TextField id={id} value={windowsCommand} onChange={setWindowsCommand} placeholder="pnpm store prune" isMonospaced />}
        </Field>
        <Field title="WSL command" note="optional">
          {(id) => <TextField id={id} value={wslCommand} onChange={setWslCommand} placeholder="pnpm store prune" isMonospaced />}
        </Field>
        <Field title="Cleanup preview command" note="optional">
          {(id) => <TextField id={id} value={previewCommand} onChange={setPreviewCommand} placeholder="git clean -nd" isMonospaced />}
        </Field>
        <SwitchRow
          title="Ask before running"
          detail="Requires explicit confirmation from you or an agent approval request."
          isOn={askFirst}
          onChange={setAskFirst}
        />
      </FieldGroup>
    </FormSheet>
  );
}
