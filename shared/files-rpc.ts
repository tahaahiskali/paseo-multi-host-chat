import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const filesRpc = defineRpc({
  name: "files.inspect",
  input: z.object({
    agentId: z.string().min(1).max(512),
    cwd: z.string().min(1).max(8192),
    path: z.string().max(8192),
    action: z.enum(["list", "read"]),
    hidden: z.boolean(),
  }),
  output: z.union([
    z.object({
      kind: z.literal("directory"),
      entries: z.array(z.object({ name: z.string(), directory: z.boolean() })),
      truncated: z.boolean(),
    }),
    z.object({ kind: z.literal("text"), text: z.string(), truncated: z.boolean() }),
    z.object({
      kind: z.literal("image"),
      uri: z.string().regex(/^data:image\/(png|jpeg|gif|webp);base64,[a-zA-Z0-9+/]+=*$/),
    }),
    z.object({
      kind: z.literal("pdf"),
      uri: z.string().regex(/^data:application\/pdf;base64,[a-zA-Z0-9+/]+=*$/),
    }),
    z.object({
      kind: z.literal("error"),
      code: z.enum(["unavailable", "blocked", "large", "unsupported", "missing"]),
    }),
  ]),
});

export type FilesInput = z.infer<typeof filesRpc.input>;
export type FilesResult = z.infer<typeof filesRpc.output>;
