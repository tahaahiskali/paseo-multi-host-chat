import type { PluginButtonRegistration } from "@getpaseo/plugin/client";

type Shared = { open?: () => void };
const slot = Symbol.for("multi-host-chat.last-board");
const scope = globalThis as unknown as Record<symbol, Shared | undefined>;

// Each host evaluates its own copy of this plugin. They share the last board
// the user opened, so returning never lands on another host's board.
let own: Shared | undefined;
export function rememberBoard(open: () => void) {
  scope[slot] = own = { open };
}
export function forgetBoard() {
  if (own && scope[slot] === own) scope[slot] = undefined;
  own = undefined;
}
export function returnToBoard(fallback: () => void) {
  (scope[slot]?.open ?? fallback)();
}

type Add = (workspaceId: string) => Pick<PluginButtonRegistration, "remove">;
// Paseo shows a header button only in workspaces of the plugin's own host.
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

let buttons: ReturnButtons | undefined;
export function installReturnButtons(add?: Add) {
  buttons?.sync([]);
  buttons = add && new ReturnButtons(add);
}
export function syncReturnButtons(workspaceIds: Iterable<string>) {
  buttons?.sync(workspaceIds);
}
