import type { AgentRef } from "@getpaseo/plugin/client";
import { AttachmentReadError } from "./drafts.ts";
import { encodeImage } from "./images.ts";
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
  const images = await Promise.all(draft.images.map(encodeImage)).catch(() => {
    throw new AttachmentReadError(
      "Attachment could not be read. Remove it and paste again.",
    );
  });
  await connect(agent.hostId)
    .agents.ref(agent.id)
    .send(draft.text, {
      ...attempt,
      ...(draft.attachments?.length ? { attachments: draft.attachments } : {}),
      images,
    });
}
