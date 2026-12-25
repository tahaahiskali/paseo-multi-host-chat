import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  changesRpc,
  filesRpc,
  type ChangeEntry,
  type ChangesInput,
  type ChangesResult,
  type FilesInput,
  type FilesResult,
} from "../shared/files-rpc.ts";
import { bounded } from "./deadline.ts";
export type {
  ChangeEntry,
  ChangesInput,
  ChangesResult,
  FilesInput,
  FilesResult,
} from "../shared/files-rpc.ts";

type Endpoint = {
  identify(): Promise<string>;
  requestFiles(input: FilesInput): Promise<FilesResult>;
  requestChanges(input: ChangesInput): Promise<ChangesResult>;
};
const slot = Symbol.for("multi-host-chat.files.v2");
const scope = globalThis as unknown as Record<symbol, Set<Endpoint> | undefined>;
const endpoints = (scope[slot] ??= new Set<Endpoint>());

// Each copy of the client can invoke RPCs only on its own daemon.
// Resolve identities on demand. Never broadcast paths or fall back to another host.
export function registerFiles(client: Pick<PluginClientContext, "rpc" | "paseo">) {
  let identity: Promise<string> | undefined;
  const endpoint: Endpoint = {
    identify() {
      return (identity ??= bounded(client.paseo.hosts.list(), 4000)
        .then(({ self }) => self.serverId)
        .catch((error) => {
          identity = undefined;
          throw error;
        }));
    },
    requestFiles: (input) => client.rpc(filesRpc, input),
    requestChanges: (input) => client.rpc(changesRpc, input),
  };
  endpoints.add(endpoint);
  return () => {
    endpoints.delete(endpoint);
  };
}

async function resolveEndpoint(hostId: string): Promise<Endpoint | null> {
  if (!hostId) return null;
  try {
    const endpoint = await Promise.any(
      Array.from(endpoints, async (candidate) => {
        if ((await candidate.identify()) !== hostId) throw Error("Different host");
        return candidate;
      }),
    );
    return endpoints.has(endpoint) ? endpoint : null;
  } catch {
    return null;
  }
}

export async function requestFiles(
  hostId: string,
  input: FilesInput,
): Promise<FilesResult> {
  const unavailable = { kind: "error", code: "unavailable" } as const;
  const endpoint = await resolveEndpoint(hostId);
  if (!endpoint) return unavailable;
  try {
    const result = await bounded(endpoint.requestFiles(input), 12000);
    return endpoints.has(endpoint) ? result : unavailable;
  } catch {
    return unavailable;
  }
}

export async function requestChanges(
  hostId: string,
  input: ChangesInput,
): Promise<ChangesResult> {
  const unavailable = { kind: "error", code: "unavailable" } as const;
  const endpoint = await resolveEndpoint(hostId);
  if (!endpoint) return unavailable;
  try {
    const result = await bounded(endpoint.requestChanges(input), 12000);
    return endpoints.has(endpoint) ? result : unavailable;
  } catch {
    return unavailable;
  }
}
