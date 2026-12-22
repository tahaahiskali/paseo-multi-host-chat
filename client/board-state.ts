import { useCallback, useState, useEffect, useRef } from "react";
import { defineSettings } from "@getpaseo/plugin";
import {
  useSettings,
  getPaseoClient,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { useCopy } from "./locales/language";
import { formatBoardIssue } from "./locales/format";
import {
  migrateWorkspace,
  workspaceSchema,
  updateActiveBoard,
  type Board,
  type Workspace,
} from "./layout";
import type { DraftStore } from "./drafts";
import { UsageStore } from "./usage";
const USAGE_POLL_MS = 180_000;
const settingsDefinition = defineSettings({
  id: "board",
  scope: "device",
  version: 2,
  schema: workspaceSchema,
  migrate: migrateWorkspace,
});
const initial = workspaceSchema.parse({});

type IssueState =
  | { kind: "raw"; text: string }
  | {
      kind: "detail";
      key:
        | "Could not save the layout: {error}"
        | "Could not update the board: {error}";
      detail: string;
    };

export function useWorkspace(store: DraftStore) {
  const tr = useCopy();
  const settings = useSettings(settingsDefinition);
  const workspace = settings.status === "ready" ? settings.values : initial;
  const [issueState, setIssueState] = useState<IssueState>({
    kind: "raw",
    text: "",
  });
  const setIssue = useCallback(
    (text: string) => setIssueState({ kind: "raw", text }),
    [],
  );
  const issue =
    issueState.kind === "detail"
      ? formatBoardIssue(issueState.key, issueState.detail, tr)
      : issueState.text;
  const saving = useRef(false);
  const busy = settings.status !== "ready" || settings.saving;
  async function saveWorkspace(next: Workspace, detachingKey?: string) {
    if (settings.status !== "ready" || settings.saving || saving.current) {
      setIssue("A layout change is pending. Try again in a moment.");
      return false;
    }
    saving.current = true;
    try {
      const persist = () => settings.save(next, settings.revision);
      const accepted =
        detachingKey === undefined
          ? await persist()
          : await store.detach(detachingKey, persist);
      if (accepted) {
        setIssue("");
        return true;
      }
      await settings.reload();
      setIssue(
        "The layout changed or could not be saved. Check the board and retry.",
      );
    } catch (err) {
      if (err instanceof Error && err.message) {
        setIssueState({
          kind: "detail",
          key: "Could not save the layout: {error}",
          detail: err.message,
        });
      } else {
        setIssue("Could not save the layout.");
      }
    } finally {
      saving.current = false;
    }
    return false;
  }

  function saveBoard(change: Partial<Board>, detachingKey?: string) {
    try {
      return saveWorkspace(updateActiveBoard(workspace, change), detachingKey);
    } catch (err) {
      if (err instanceof Error && err.message) {
        setIssueState({
          kind: "detail",
          key: "Could not update the board: {error}",
          detail: err.message,
        });
      } else {
        setIssue("Could not update the board.");
      }
      return Promise.resolve(false);
    }
  }

  return {
    settings,
    workspace,
    issue,
    setIssue,
    busy,
    saveBoard,
    saveWorkspace,
  };
}

export function useHostStatus(hosts: readonly PluginHostSummary[]) {
  const [usageOpen, setUsageOpen] = useState(false);
  const [lastOnline, setLastOnline] = useState(() => new Map<string, number>());
  const connected = useRef<string[]>([]);
  const [usageStore] = useState(() => new UsageStore());
  const onlineHostIds = hosts
    .filter((h) => h.status === "online")
    .map((h) => h.serverId);
  const onlineHostKey = onlineHostIds.join("\0");

  useEffect(() => {
    const online = onlineHostKey ? onlineHostKey.split("\0") : [];
    const lost = connected.current.filter((id) => !online.includes(id));
    connected.current = online;
    if (lost.length) {
      const now = Date.now();
      setLastOnline((previous) => {
        const next = new Map(previous);
        for (const id of lost) next.set(id, now);
        return next;
      });
    }
  }, [onlineHostKey]);

  useEffect(() => () => usageStore.dispose(), [usageStore]);

  useEffect(() => {
    const ids = onlineHostKey ? onlineHostKey.split("\0") : [];
    if (!ids.length) return;
    const poll = () => {
      for (const id of ids) {
        void usageStore.refreshHost(id, getPaseoClient);
      }
    };
    poll();
    const timer = setInterval(poll, USAGE_POLL_MS);
    return () => clearInterval(timer);
  }, [onlineHostKey, usageStore]);

  function openUsageModal() {
    setUsageOpen(true);
    for (const id of onlineHostIds) {
      void usageStore.refreshHost(id, getPaseoClient);
    }
  }

  function refreshAllUsage() {
    for (const id of onlineHostIds) {
      void usageStore.refreshHost(id, getPaseoClient, { force: true });
    }
  }

  return {
    lastOnline,
    usageStore,
    usageOpen,
    setUsageOpen,
    openUsageModal,
    refreshAllUsage,
  };
}
