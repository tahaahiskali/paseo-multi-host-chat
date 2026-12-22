import { readAnswers } from "./timeline.ts";
export { replies, matchesRequest } from "./timeline.ts";
import { bounded } from "./deadline.ts";
import { panelKey, type Panel } from "./layout.ts";
import { MAX_TEXT_LENGTH, type Delivery, type DeliveryResults } from "./drafts.ts";
import type { getPaseoClient } from "@getpaseo/plugin/client";

type Connect = typeof getPaseoClient;
export type Target = Panel & { title: string; host: string; model?: string };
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
  const state = await bounded(ref.queue.list());
  if (state.items.some((item) => item.id === target.messageId)) return "Queued";
  const result = await readAnswers(ref.timeline, target.messageId);
  return result.found ? "Delivered" : "Accepted";
}
export async function sendBatch(
  connect: Connect,
  batch: Batch,
  online: ReadonlySet<string>,
  report: (key: string, status: Outcome) => void,
  timeoutMs = 15000,
  results?: DeliveryResults,
) {
  await Promise.all(
    batch.targets.map(async (target) => {
      const key = panelKey(target);
      const update = (status: Outcome) => {
        results?.record(target.messageId, status);
        report(key, status);
      };
      if (!online.has(key)) {
        update("Offline");
        return;
      }
      update("Sending");
      try {
        const ref = connect(target.hostId).agents.ref(target.agentId);
        await bounded(
          ref.send(batch.text, {
            messageId: target.messageId,
            activeTurnBehavior: batch.behavior,
            ...(batch.image ? { images: [batch.image] } : {}),
          }),
          timeoutMs,
        );
        update("Accepted");
        try {
          update(await bounded(readReceipt(connect, target), timeoutMs));
        } catch {
          /* Acceptance remains valid if a receipt cannot be read. */
        }
      } catch {
        update("Unconfirmed");
      }
    }),
  );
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
