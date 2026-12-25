import { bounded } from "./deadline.ts";
import {
  interruptAgent,
  promoteQueuedMessage,
  withdrawQueuedMessage,
} from "./queue.ts";
import { panelKey } from "./layout.ts";
import type { DraftStore } from "./drafts.ts";
import type { Target } from "./collaboration.ts";
import type { getPaseoClient } from "@getpaseo/plugin/client";

export type Operation = "Stop turns" | "Promote next" | "Restore next";
export type Intent = {
  target: Target;
  action: Operation;
  id: string;
  preview: string;
};
type Connect = typeof getPaseoClient;

export async function inspect(
  connect: Connect,
  target: Target,
  action: Operation,
): Promise<Intent> {
  const ref = connect(target.hostId).agents.ref(target.agentId);
  if (action === "Stop turns") {
    const snapshot = await bounded(ref.refresh(), 5000);
    const id = snapshot?.agent.activeTurn?.turnId;
    if (!id || snapshot?.agent.status !== "running")
      throw Error("No confirmed active turn");
    return { action, target, id, preview: "Running turn " + id.slice(0, 8) };
  }
  const item = (await bounded(ref.queue.list(), 5000)).items[0];
  if (!item?.id || item.state !== "queued") throw Error("No pending message");
  return {
    target,
    action,
    id: item.id,
    preview: item.text.slice(0, 120) || "Attachment",
  };
}
export async function execute(
  connect: Connect,
  intent: Intent,
  store: DraftStore,
) {
  const { target, action, id } = intent;
  const fresh = await inspect(connect, target, action);
  if (fresh.id !== id) throw Error("Target changed. Review again.");
  const { hostId, agentId } = target;
  if (action === "Stop turns") {
    await bounded(interruptAgent(connect, hostId, agentId));
    return "Stop requested";
  }
  if (action === "Promote next") {
    const r = await bounded(promoteQueuedMessage(connect, hostId, agentId, id));
    if (!r.promoted) throw Error("Message already changed");
    if (r.dispatched === false) return "Still queued";
    return "Promoted";
  }
  // Bound the UI wait, not the withdrawal. Once the daemon removes the
  // message, its late reply may be the only copy of the text and files.
  await bounded(
    store.restoreQueued(panelKey(target), async () => {
      const r = await withdrawQueuedMessage(connect, hostId, agentId, id);
      if (!r.withdrawn) throw Error("Message already changed");
      return { text: r.text, attachments: r.attachments };
    }),
  );
  return "Restored to Compact";
}
