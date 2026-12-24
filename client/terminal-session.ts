import { bounded } from "./deadline.ts";
// The app supplies this function. The npm package only declares it, so a named
// import would stop the Node tests from loading.
import * as sdk from "@getpaseo/plugin/client";

type Terminals = Pick<
  ReturnType<typeof sdk.getPaseoClient>["terminals"],
  "create"
>;
export type TerminalConnect = (hostId: string) => { terminals: Terminals };
const TIMEOUT_MS = 12000;
// A fast host can answer between the two clicks of a double click.
const DOUBLE_CLICK_MS = 600;
const pending = new Map<string, Promise<string>>();

async function request(
  connect: TerminalConnect,
  hostId: string,
  workspaceId: string,
  cwd: string,
) {
  // Pass the place only. A command here would run without the user typing it.
  const terminal = await connect(hostId).terminals.create({ workspaceId, cwd });
  if (!terminal?.id) throw Error("The host did not open a terminal.");
  return terminal.id;
}

// Call this only from a user's click. The host cannot cancel a request, so one
// that timed out may still open a terminal. Until it settles, another click
// waits for the same one instead of opening a second.
export async function createTerminal(
  hostId: string,
  workspaceId: string,
  cwd: string,
  connect: TerminalConnect = sdk.getPaseoClient,
): Promise<string> {
  if (!hostId || !workspaceId || !cwd)
    throw Error("This chat has no folder for a terminal.");
  const key = JSON.stringify([hostId, workspaceId, cwd]);
  let opening = pending.get(key);
  if (!opening) {
    opening = request(connect, hostId, workspaceId, cwd);
    pending.set(key, opening);
    const release = () => void pending.delete(key);
    // Handling the failure here also covers one that arrives after the timeout.
    opening.then(() => setTimeout(release, DOUBLE_CLICK_MS), release);
  }
  return bounded(opening, TIMEOUT_MS);
}
