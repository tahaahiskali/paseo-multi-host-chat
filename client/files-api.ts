import type { PluginClientContext } from "@getpaseo/plugin/client";
import { filesRpc, type FilesInput, type FilesResult } from "../shared/files-rpc.ts";
import { bounded } from "./deadline.ts";
export type { FilesInput, FilesResult } from "../shared/files-rpc.ts";

type Endpoint = {
  identify(): Promise<string>;
  request(input: FilesInput): Promise<FilesResult>;
};
const slot = Symbol.for("multi-host-chat.files.v1");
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
    request: (input) => client.rpc(filesRpc, input),
  };
  endpoints.add(endpoint);
  return () => { endpoints.delete(endpoint); };
}

export async function requestFiles(hostId: string, input: FilesInput): Promise<FilesResult> {
  const unavailable = { kind: "error", code: "unavailable" } as const;
  if (!hostId) return unavailable;
  try {
    const endpoint = await Promise.any(Array.from(endpoints, async (candidate) => {
      if (await candidate.identify() !== hostId) throw Error("Different host");
      return candidate;
    }));
    if (!endpoints.has(endpoint)) return unavailable;
    const result = await bounded(endpoint.request(input), 12000);
    return endpoints.has(endpoint) ? result : unavailable;
  } catch {
    return unavailable;
  }
}
