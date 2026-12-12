import { panelKey, type Panel } from "./layout.ts";
import { MAX_TEXT_LENGTH, type Delivery } from "./drafts.ts";
import type { getPaseoClient } from "@getpaseo/plugin/client";

type Connect = typeof getPaseoClient;
export type Target = Panel & { title: string; host: string };
export type Dispatch = Target & { messageId: string };
export type Outcome =
  | "Sending"
  | "Queued"
  | "Accepted"
  | "Delivered"
  | "Unconfirmed"
  | "Offline";
export type Batch = {
  text: string;
  targets: Dispatch[];
  behavior: Delivery;
  image?: { data: string; mimeType: string };
};
export function prepareBatch(
  targets: Target[],
  text: string,
  behavior: Delivery,
  image?: Batch["image"],
): Batch {
  if (!targets.length || (!text.trim() && !image))
    throw Error("Select recipients and enter a message.");
  if (new Set(targets.map(panelKey)).size !== targets.length)
    throw Error("Choose each chat once.");
  if (text.length > MAX_TEXT_LENGTH)
    throw Error("The combined message exceeds 128 Ki characters.");
  if (!globalThis.crypto?.randomUUID)
    throw Error("Use HTTPS or localhost to send messages.");
  return {
    targets: targets.map((target) => ({
      ...target,
      messageId: globalThis.crypto.randomUUID(),
    })),
    text,
    behavior: image ? "queue" : behavior,
    image,
  };
}
export async function readReceipt(
  connect: Connect,
  target: Dispatch,
): Promise<"Queued" | "Delivered" | "Accepted"> {
  const ref = connect(target.hostId).agents.ref(target.agentId);
  const state = await ref.queue.list();
  if (state.items.some((item) => item.id === target.messageId)) return "Queued";
  const history = await ref.timeline.refetch({ direction: "tail", limit: 60 });
  return history.entries.some(
    ({ item }) =>
      item.type === "user_message" &&
      (item.messageId === target.messageId ||
        item.clientMessageId === target.messageId),
  )
    ? "Delivered"
    : "Accepted";
}
export async function sendBatch(
  connect: Connect,
  batch: Batch,
  online: ReadonlySet<string>,
  report: (key: string, status: Outcome) => void,
) {
  await Promise.all(
    batch.targets.map(async (target) => {
      const key = panelKey(target);
      if (!online.has(key)) {
        report(key, "Offline");
        return;
      }
      report(key, "Sending");
      try {
        const ref = connect(target.hostId).agents.ref(target.agentId);
        await ref.send(batch.text, {
          messageId: target.messageId,
          activeTurnBehavior: batch.behavior,
          ...(batch.image ? { images: [batch.image] } : {}),
        });
        report(key, "Accepted");
        try {
          report(key, await readReceipt(connect, target));
        } catch {
          /* Acceptance remains valid if a receipt cannot be read. */
        }
      } catch {
        report(key, "Unconfirmed");
      }
    }),
  );
}
export function replies(
  entries: readonly { item: { type: string; text?: unknown } }[],
) {
  return entries
    .flatMap(({ item }) =>
      item.type === "assistant_message" &&
      typeof item.text === "string" &&
      item.text.trim()
        ? [item.text]
        : [],
    )
    .reverse();
}

export function sharedText(
  prompt: string,
  file?: { name: string; text: string },
) {
  return file
    ? [prompt, `Shared file · ${file.name}\n${file.text}`]
        .filter(Boolean)
        .join("\n\n")
    : prompt;
}
