import type { PluginServerContext } from "@getpaseo/plugin/server";
import { browse } from "./server/files";
import { filesRpc } from "./shared/files-rpc";

export default function contribute(server: PluginServerContext) {
  server.handle(filesRpc, (input, { paseo }) =>
    browse(
      input,
      async (agentId) =>
        (await paseo.agents.ref(agentId).refresh())?.agent?.cwd ?? null,
    ),
  );
  return () => {};
}
