import type { AgentRef } from "@getpaseo/plugin/client";
import { AttachmentReadError, MAX_TEXT_LENGTH } from "./drafts.ts";
import { encodeImage } from "./images.ts";
import { composeDraftText } from "./text-files.ts";
import type { Draft, SendAttempt } from "./drafts.ts";

type SendArgs = SendAttempt & {
  attachments?: Draft["attachments"];
  images: { data: string; mimeType: string }[];
};
type HostClient = {
  agents: {
    ref(id: string): { send(text: string, options: SendArgs): Promise<void> };
  };
};

export async function deliver(
  connect: (hostId: string) => HostClient,
  agent: Pick<AgentRef, "hostId" | "id">,
  draft: Draft,
  attempt: SendAttempt,
) {
  const text = composeDraftText(draft.text, draft.textFiles);
  if (text.length > MAX_TEXT_LENGTH) {
    throw new AttachmentReadError(
      "The combined message exceeds 128 Ki characters.",
    );
  }
  const images = await Promise.all(draft.images.map(encodeImage)).catch(() => {
    throw new AttachmentReadError(
      "Attachment could not be read. Remove it and paste again.",
    );
  });
  await connect(agent.hostId)
    .agents.ref(agent.id)
    .send(text, {
      ...attempt,
      ...(draft.attachments?.length ? { attachments: draft.attachments } : {}),
      images,
    });
}
