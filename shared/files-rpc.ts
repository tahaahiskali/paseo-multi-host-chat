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

export const changesRpc = defineRpc({
  name: "files.changes",
  input: z.object({
    agentId: z.string().min(1).max(512),
    cwd: z.string().min(1).max(8192),
    action: z.enum(["list", "diff"]),
    path: z.string().max(8192).optional(),
  }),
  output: z.union([
    z.object({
      kind: z.literal("changes"),
      branch: z.string().nullable(),
      entries: z.array(
        z.object({
          path: z.string(),
          previousPath: z.string().optional(),
          status: z.enum(["M", "A", "D", "R", "U", "?"]),
          staged: z.boolean(),
          unstaged: z.boolean(),
          additions: z.number().int().nonnegative().nullable(),
          deletions: z.number().int().nonnegative().nullable(),
        }),
      ),
      truncated: z.boolean(),
    }),
    z.object({
      kind: z.literal("diff"),
      path: z.string(),
      patch: z.string(),
      truncated: z.boolean(),
      binary: z.boolean(),
    }),
    z.object({
      kind: z.literal("error"),
      code: z.enum(["unavailable", "not_repo", "blocked", "large", "missing"]),
    }),
  ]),
});

export type FilesInput = z.infer<typeof filesRpc.input>;
export type FilesResult = z.infer<typeof filesRpc.output>;
export type ChangesInput = z.infer<typeof changesRpc.input>;
export type ChangesResult = z.infer<typeof changesRpc.output>;
export type ChangeEntry = Extract<ChangesResult, { kind: "changes" }>["entries"][number];
