import type { AgentRef } from "@getpaseo/plugin/client";
import { AttachmentReadError, compactBehavior } from "./drafts.ts";
import { encodeImage } from "./images.ts";
import type { Draft } from "./drafts.ts";

type SendArgs = {
  activeTurnBehavior: "queue" | "steer";
  images: { data: string; mimeType: string }[];
  messageId: string;
};
type HostClient = {
  agents: {
    ref(id: string): { send(text: string, options: SendArgs): Promise<void> };
  };
};

export async function deliver(
  connect: (hostId: string) => HostClient,
  agent: Pick<AgentRef, "hostId" | "id">,
  provider: string,
  modifier: boolean,
  draft: Draft,
  messageId: string,
) {
  const images = await Promise.all(draft.images.map(encodeImage)).catch(() => {
    throw new AttachmentReadError(
      "Attachment could not be read. Remove it and paste again.",
    );
  });
  await connect(agent.hostId)
    .agents.ref(agent.id)
    .send(draft.text, {
      activeTurnBehavior: compactBehavior(modifier, provider),
      images,
      messageId,
    });
}
