import type {
  PluginHandlerContext,
  PluginServerContext,
} from "@getpaseo/plugin/server";
import { inspectChanges } from "./server/changes";
import { browse } from "./server/files";
import { changesRpc, filesRpc } from "./shared/files-rpc";

function cwdLookup(paseo: PluginHandlerContext["paseo"]) {
  return async (agentId: string) =>
    (await paseo.agents.ref(agentId).refresh())?.agent?.cwd ?? null;
}

export default function contribute(server: PluginServerContext) {
  server.handle(filesRpc, (input, { paseo }) => browse(input, cwdLookup(paseo)));
  server.handle(changesRpc, (input, { paseo }) =>
    inspectChanges(input, cwdLookup(paseo)),
  );
  return () => {};
}
