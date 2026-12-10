import { z } from "zod";

export const MAX_PANELS = 10;
export const panelSchema = z.object({
  hostId: z.string().min(1),
  agentId: z.string().min(1),
});
export type Panel = z.infer<typeof panelSchema>;
export const panelKey = (panel: Panel) =>
  JSON.stringify([panel.hostId, panel.agentId]);
export type PickTarget = { kind: "add" } | { kind: "replace"; key: string };

function isBoundedList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length <= MAX_PANELS;
}

const panels = z
  .custom<unknown[]>(isBoundedList)
  .pipe(z.array(panelSchema))
  .refine(
    (items) => new Set(items.map(panelKey)).size === items.length,
    "Duplicate conversations",
  );

export const boardSchema = z.object({
  panels: panels.nullable().default(null),
  columns: z.number().int().min(1).max(5).default(2),
  mode: z.enum(["focus", "compact", "full"]).default("compact"),
});
export type Board = z.output<typeof boardSchema>;

export function choosePanel(
  current: readonly Panel[],
  target: PickTarget,
  panel: Panel,
): Panel[] {
  const next = current.slice();
  if (target.kind === "add") {
    if (current.length >= MAX_PANELS)
      throw new Error("The board already has ten chats.");
    next.push(panel);
  } else {
    const index = current.findIndex((item) => panelKey(item) === target.key);
    if (index < 0)
      throw new Error("The original panel changed. Reopen the picker.");
    next[index] = panel;
  }
  if (new Set(next.map(panelKey)).size !== next.length)
    throw new Error("This chat is already on the board.");
  return next;
}

export function movePanel(
  current: readonly Panel[],
  key: string,
  delta: -1 | 1,
): Panel[] {
  const index = current.findIndex((panel) => panelKey(panel) === key);
  const next = current.slice();
  const destination = index + delta;
  if (index >= 0 && destination >= 0 && destination < next.length) {
    [next[index], next[destination]] = [next[destination], next[index]];
  }
  return next;
}
