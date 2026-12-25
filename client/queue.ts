import type { getPaseoClient } from "@getpaseo/plugin/client";

type AgentHandle = ReturnType<
  ReturnType<typeof getPaseoClient>["agents"]["ref"]
>;
type PaseoAgentQueueItem = Awaited<
  ReturnType<AgentHandle["queue"]["list"]>
>["items"][number];
export type QueueAttachments = PaseoAgentQueueItem["attachments"];

export interface QueueItemSummary {
  readonly id: string;
  readonly text: string;
  readonly state: "queued" | "dispatching";
  readonly attachmentCount: number;
}

export interface AgentQueueView {
  readonly supported: boolean;
  readonly held: boolean;
  readonly items: readonly QueueItemSummary[];
  readonly error: string | null;
}

export interface QueueAgentRefLike {
  cancel?: () => Promise<void>;
  reload?: () => Promise<unknown>;
  queue?: {
    list?: () => Promise<{
      held?: boolean;
      items: readonly {
        id: string;
        text: string;
        state: "queued" | "dispatching";
        attachments?: readonly unknown[];
      }[];
    }>;
    subscribe?: (
      listener: (state: {
        held: boolean;
        items: readonly {
          id: string;
          text: string;
          state: "queued" | "dispatching";
          attachments?: readonly unknown[];
        }[];
      }) => void,
      options?: { onError?: (error: unknown) => void },
    ) => () => void;
    withdraw?: (messageId: string) => Promise<
      | {
          withdrawn: true;
          item: Pick<PaseoAgentQueueItem, "id" | "text" | "attachments">;
        }
      | { withdrawn: false; reason: string }
    >;
    promote?: (
      messageId: string,
      activeTurnBehavior: "steer" | "interrupt",
    ) => Promise<
      | { promoted: true; dispatchedIds?: readonly string[] }
      | { promoted: false; reason: string }
    >;
  };
}

export interface QueueHostClient {
  agents?: {
    ref?: (id: string) => QueueAgentRefLike;
  };
}

export const EMPTY_QUEUE_VIEW: AgentQueueView = Object.freeze({
  supported: false,
  held: false,
  items: Object.freeze([]),
  error: null,
});

export function normalizeQueueItems(
  items: readonly {
    id: string;
    text: string;
    state: "queued" | "dispatching";
    attachments?: readonly unknown[];
  }[],
): QueueItemSummary[] {
  return items.map((item) => ({
    id: item.id,
    text: item.text ?? "",
    state: item.state === "dispatching" ? "dispatching" : "queued",
    attachmentCount: Array.isArray(item.attachments)
      ? item.attachments.length
      : 0,
  }));
}

export function previewQueueItem(
  item: QueueItemSummary,
  tr: (label: string) => string = (label) => label,
): string {
  const oneLine = item.text.replace(/\s+/g, " ").trim();
  const suffix =
    item.attachmentCount > 0
      ? ` (+${item.attachmentCount} ${tr(item.attachmentCount === 1 ? "file" : "files")})`
      : "";
  if (!oneLine) {
    return item.attachmentCount > 0
      ? `[${item.attachmentCount} ${tr(item.attachmentCount === 1 ? "attachment" : "attachments")}]`
      : tr("(empty message)");
  }
  const clipped =
    oneLine.length > 90 ? oneLine.slice(0, 89).trimEnd() + "…" : oneLine;
  return clipped + suffix;
}

export function subscribeAgentQueue(
  connect: (hostId: string) => QueueHostClient,
  hostId: string,
  agentId: string,
  onChange: (next: AgentQueueView) => void,
): () => void {
  let ref: QueueAgentRefLike | undefined;
  try {
    ref = connect(hostId)?.agents?.ref?.(agentId);
  } catch {
    onChange(EMPTY_QUEUE_VIEW);
    return () => {};
  }
  const subscribe = ref?.queue?.subscribe;
  if (typeof subscribe !== "function") {
    onChange(EMPTY_QUEUE_VIEW);
    return () => {};
  }
  let active = true;
  let unsub: (() => void) | undefined;
  try {
    unsub = subscribe(
      (state) => {
        if (!active) return;
        onChange({
          supported: true,
          held: state.held === true,
          items: normalizeQueueItems(state.items ?? []),
          error: null,
        });
      },
      {
        onError(error) {
          if (!active) return;
          onChange({
            supported: true,
            held: false,
            items: [],
            error:
              error instanceof Error
                ? error.message
                : "Could not read message queue.",
          });
        },
      },
    );
  } catch {
    onChange(EMPTY_QUEUE_VIEW);
    return () => {};
  }
  return () => {
    active = false;
    try {
      unsub?.();
    } catch {}
  };
}

export async function refreshAgentQueue(
  connect: (hostId: string) => QueueHostClient,
  hostId: string,
  agentId: string,
): Promise<AgentQueueView | null> {
  const list = connect(hostId)?.agents?.ref?.(agentId)?.queue?.list;
  if (typeof list !== "function") return null;
  try {
    const state = await list();
    return {
      supported: true,
      held: state.held === true,
      items: normalizeQueueItems(state.items ?? []),
      error: null,
    };
  } catch {
    return null;
  }
}

export async function withdrawQueuedMessage(
  connect: (hostId: string) => QueueHostClient,
  hostId: string,
  agentId: string,
  messageId: string,
): Promise<
  | {
      withdrawn: true;
      text: string;
      attachments?: PaseoAgentQueueItem["attachments"];
    }
  | {
      withdrawn: false;
      code: "already_dispatching" | "not_found" | "unavailable";
      reason: string;
    }
> {
  const withdraw = connect(hostId)?.agents?.ref?.(agentId)?.queue?.withdraw;
  if (typeof withdraw !== "function") {
    return {
      withdrawn: false,
      code: "unavailable",
      reason: "Queue withdrawal is unavailable.",
    };
  }
  const result = await withdraw(messageId);
  if (result.withdrawn) {
    return {
      withdrawn: true,
      text: result.item.text,
      ...(result.item.attachments?.length
        ? { attachments: result.item.attachments }
        : {}),
    };
  }
  const alreadyDispatching = result.reason === "already_dispatching";
  return {
    withdrawn: false,
    code: alreadyDispatching ? "already_dispatching" : "not_found",
    reason: alreadyDispatching
      ? "Message is already being sent."
      : "Queued message was already dispatched.",
  };
}

export async function promoteQueuedMessage(
  connect: (hostId: string) => QueueHostClient,
  hostId: string,
  agentId: string,
  messageId: string,
): Promise<
  | { promoted: true; dispatched?: false; reason?: string }
  | {
      promoted: false;
      code: "already_dispatching" | "not_found" | "unavailable";
      reason: string;
    }
> {
  const promote = connect(hostId)?.agents?.ref?.(agentId)?.queue?.promote;
  if (typeof promote !== "function") {
    return {
      promoted: false,
      code: "unavailable",
      reason: "Queue promotion is unavailable.",
    };
  }
  const result = await promote(messageId, "steer");
  if (result.promoted) {
    if (
      Array.isArray(result.dispatchedIds) &&
      result.dispatchedIds.length === 0
    ) {
      return {
        promoted: true,
        dispatched: false,
        reason: "Message stayed queued until the active turn settles.",
      };
    }
    return { promoted: true };
  }
  const alreadyDispatching = result.reason === "already_dispatching";
  return {
    promoted: false,
    code: alreadyDispatching ? "already_dispatching" : "not_found",
    reason: alreadyDispatching
      ? "Message is already being sent."
      : "Queued message was already dispatched.",
  };
}

export async function interruptAgent(
  connect: (hostId: string) => QueueHostClient,
  hostId: string,
  agentId: string,
): Promise<{ method: "cancel" | "reload" }> {
  const ref = connect(hostId)?.agents?.ref?.(agentId);
  if (typeof ref?.cancel === "function") {
    await ref.cancel();
    return { method: "cancel" };
  }
  // @getpaseo/client 0.20.3 exposes cancelAgent only on the internal DaemonClient,
  // not on PaseoAgentHandle; handle.reload() is the public SDK method documented
  // to interrupt a running turn while preserving the timeline and holding queued messages.
  if (typeof ref?.reload === "function") {
    await ref.reload();
    return { method: "reload" };
  }
  throw new Error("Stopping an active turn is unavailable on this host.");
}
