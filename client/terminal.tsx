import { useEffect, useRef, useState } from "react";
import { Text, View } from "react-native";
import {
  getPaseoClient, useAgent, usePaseo, useTerminal, useTerminals,
  type AgentRef, type TerminalRef,
} from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { BoardModal, useCopy } from "./locales/language";
import { Button, surfaceColors, type Theme } from "./controls";
import { createTerminal } from "./terminal-session";

function Existing({ item, theme, open, disabled }: {
  item: TerminalRef;
  theme: Theme;
  open(): void;
  disabled: boolean;
}) {
  const title = useTerminal(item, t => t.title);
  const tr = useCopy();
  return <Button theme={theme} label={title || tr("Terminal")} icon="Terminal"
    disabled={disabled} action={open} />;
}

export function TerminalPicker({ agent, host, close, theme }: {
  agent: AgentRef;
  host: string;
  close(): void;
  theme: Theme;
}) {
  const tr = useCopy();
  const c = surfaceColors(theme);
  const api = usePaseo();
  const info = useAgent(agent, a => ({ cwd: a.cwd, workspaceId: a.workspaceId, title: a.title }));
  const workspaceId = info?.workspaceId;
  const cwd = info?.cwd;
  const hostId = agent.hostId;
  const sessions = useTerminals({
    hosts: [hostId],
    where: t => t.hostId === hostId && t.workspace.id === workspaceId && !t.isScript,
  });
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const lock = useRef(false);
  const generation = useRef(0);
  useEffect(() => {
    lock.current = false;
    setPending("");
    setError("");
    return () => { generation.current++; };
  }, [workspaceId, cwd]);
  function focus(item: TerminalRef) {
    try {
      api.terminals.ref(item).focus();
      close();
    } catch {
      lock.current = false;
      setPending("");
      setError(tr("The host did not open a terminal."));
    }
  }
  const selected = sessions.find(t => t.id === pending && t.hostId === hostId);
  useEffect(() => {
    if (!pending || !lock.current) return;
    if (selected) {
      lock.current = false;
      focus(selected);
      return;
    }
    if (pending === "creating") return;
    const timer = setTimeout(() => {
      lock.current = false;
      setPending("");
      setError(tr("The host did not open a terminal."));
    }, 8000);
    return () => clearTimeout(timer);
  }, [pending, selected]);
  async function start() {
    if (lock.current || !cwd || !workspaceId) return;
    lock.current = true;
    const current = generation.current;
    setError("");
    setPending("creating");
    try {
      const id = await createTerminal(hostId, workspaceId, cwd, getPaseoClient);
      if (generation.current === current) setPending(id);
    } catch (cause) {
      if (generation.current !== current) return;
      lock.current = false;
      setPending("");
      setError(cause instanceof Error && cause.message === "Host did not respond in time."
        ? tr("Host did not respond in time.")
        : tr("The host did not open a terminal."));
    }
  }
  return (
    <BoardModal title={tr("Terminal")} close={close}>
      <ScrollView contentContainerStyle={{ gap: 10, padding: 8 }}>
        <Text style={{ color: c.foreground, fontWeight: "600" }}>{host} · {info?.title}</Text>
        <Text selectable style={{ color: c.foregroundMuted }}>{cwd}</Text>
        <Button theme={theme} label={pending ? tr("Opening terminal…") : tr("New terminal")}
          variant="primary" icon="Terminal" disabled={!!pending || !workspaceId || !cwd}
          action={() => void start()} />
        {(error || !workspaceId || !cwd) && <Text style={{ color: c.statusDanger }}>
          {error ? error + " " + tr("Check the terminal list before trying again.")
            : tr("This chat has no folder for a terminal.")}
        </Text>}
        {!!sessions.length && <Text style={{ color: c.foregroundMuted }}>{tr("Workspace terminals")}</Text>}
        {sessions.map(item => <Existing key={item.key} item={item} theme={theme}
          disabled={!!pending} open={() => focus(item)} />)}
        <Button label={tr("Close")} theme={theme} action={close} />
      </ScrollView>
    </BoardModal>
  );
}
