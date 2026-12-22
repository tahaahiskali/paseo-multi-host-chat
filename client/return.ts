import type { PluginButtonRegistration } from "@getpaseo/plugin/client";

type Add = (workspaceId: string) => Pick<PluginButtonRegistration, "remove">;
type Board = { open: () => void };
type Shared = {
  board?: Board;
  workspaceIds: readonly string[];
  installs: Set<ReturnButtons>;
};
const slot = Symbol.for("multi-host-chat.return");
const scope = globalThis as unknown as Record<symbol, Shared | undefined>;

// Each host evaluates its own copy of this plugin, and Paseo shows a header
// button only on the host whose copy added it. The copies share the last board
// the user opened, so every one of them can lead back to it.
function shared() {
  return (scope[slot] ??= { workspaceIds: [], installs: new Set() });
}

export class ReturnButtons {
  private buttons = new Map<string, ReturnType<Add>>();
  private add: Add;
  constructor(add: Add) {
    this.add = add;
  }
  sync(workspaceIds: Iterable<string>) {
    const wanted = new Set(workspaceIds);
    for (const [id, button] of this.buttons)
      if (!wanted.has(id)) {
        button.remove();
        this.buttons.delete(id);
      }
    for (const id of wanted)
      if (id && !this.buttons.has(id)) this.buttons.set(id, this.add(id));
  }
}

// Leaving the board can end in any chat: another plugin's screen may close
// into a workspace that is not on the board. Offer the way back in all of them.
export function syncReturnButtons(workspaceIds: readonly string[]) {
  const state = shared();
  state.workspaceIds = workspaceIds;
  for (const buttons of state.installs) buttons.sync(workspaceIds);
}

export function installReturnButtons(add: Add) {
  const state = shared();
  const buttons = new ReturnButtons(add);
  state.installs.add(buttons);
  buttons.sync(state.workspaceIds);
  return () => {
    state.installs.delete(buttons);
    buttons.sync([]);
  };
}

let own: Board | undefined;
export function rememberBoard(open: () => void) {
  shared().board = own = { open };
}
export function forgetBoard() {
  const state = shared();
  if (own && state.board === own) {
    state.board = undefined;
    syncReturnButtons([]);
  }
  own = undefined;
}
export function returnToBoard(fallback: () => void) {
  (shared().board?.open ?? fallback)();
}
