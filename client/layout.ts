import { z } from "zod";

export const MAX_PANELS = 10;
export const MAX_BOARDS = 8;
export const MAX_BOARD_NAME = 32;
export const DEFAULT_BOARD_ID = "main";
export const DEFAULT_BOARD_NAME = "Main";
export const MIN_FONT_SCALE = 80;
export const MAX_FONT_SCALE = 150;
export const FONT_SCALE_STEP = 10;
export const DEFAULT_FONT_SCALE = 100;
export const MAX_USAGE_OVERRIDES = 32;
export type UsageScope = "enabled" | "board";
export type BoardColumns = "auto" | 1 | 2 | 3 | 4 | 5;
export type BoardArrangement = "grid" | "tall-left" | "tall-right" | "hosts";
export const COLUMN_CHOICES: readonly BoardColumns[] = ["auto", 1, 2, 3, 4, 5];
export const ARRANGEMENT_CHOICES: readonly BoardArrangement[] = [
  "grid",
  "tall-left",
  "tall-right",
  "hosts",
];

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

function isBoundedBoards(value: unknown): value is unknown[] {
  return (
    Array.isArray(value) && value.length >= 1 && value.length <= MAX_BOARDS
  );
}

const panels = z
  .custom<unknown[]>(isBoundedList)
  .pipe(z.array(panelSchema))
  .refine(
    (items) => new Set(items.map(panelKey)).size === items.length,
    "Duplicate conversations",
  );

export const boardColumnsSchema = z.union([
  z.literal("auto"),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
]);

export const boardArrangementSchema = z.enum([
  "grid",
  "tall-left",
  "tall-right",
  "hosts",
]);

export const boardSchema = z.object({
  panels: panels.nullable().default(null),
  columns: boardColumnsSchema.default("auto"),
  arrangement: boardArrangementSchema.default("grid"),
  sizes: z
    .record(
      z.string().max(32),
      z.array(z.number().finite().min(0.01).max(10)).max(MAX_PANELS),
    )
    .optional(),
  mode: z.enum(["focus", "compact", "full"]).default("compact"),
});
export type Board = z.output<typeof boardSchema>;

const boardIdSchema = z.string().min(1).max(64);
const boardNameSchema = z
  .string()
  .min(1)
  .max(MAX_BOARD_NAME)
  .refine(
    (value) => value.trim().length > 0 && value.trim() === value,
    "Board name must not be blank",
  );

export const namedBoardSchema = boardSchema.extend({
  id: boardIdSchema,
  name: boardNameSchema,
});
export type NamedBoard = z.output<typeof namedBoardSchema>;

const defaultBoard: NamedBoard = {
  id: DEFAULT_BOARD_ID,
  name: DEFAULT_BOARD_NAME,
  panels: null,
  columns: "auto",
  arrangement: "grid",
  mode: "compact",
};

export const workspaceSchema = z
  .object({
    activeBoardId: boardIdSchema.default(DEFAULT_BOARD_ID),
    boards: z
      .custom<unknown[]>(isBoundedBoards)
      .pipe(z.array(namedBoardSchema))
      .refine(
        (items) => new Set(items.map((item) => item.id)).size === items.length,
        "Duplicate board identifiers",
      )
      .default([defaultBoard]),
    presets: z
      .array(
        boardSchema.omit({ panels: true }).extend({ name: boardNameSchema }),
      )
      .max(12)
      .refine(
        (items) => new Set(items.map((p) => p.name)).size === items.length,
      )
      .default([]),
    notify: z.boolean().default(false),
    hideToolbar: z.boolean().default(false),
    autoHide: z.boolean().default(false),
    minimal: z.boolean().default(false),
    showUsage: z.boolean().default(true),
    usageScope: z.enum(["enabled", "board"]).default("enabled"),
    usageProviders: z
      .record(z.string().min(1).max(64), z.boolean())
      .refine(
        (map) => Object.keys(map).length <= MAX_USAGE_OVERRIDES,
        "Too many provider usage overrides",
      )
      .default({}),
    fontScale: z
      .number()
      .int()
      .min(MIN_FONT_SCALE)
      .max(MAX_FONT_SCALE)
      .default(DEFAULT_FONT_SCALE),
  })
  .strict()
  .refine(
    (workspace) =>
      workspace.boards.some((item) => item.id === workspace.activeBoardId),
    "Active board does not exist",
  );
export type Workspace = z.output<typeof workspaceSchema>;

export function migrateWorkspace(
  values: unknown,
  fromVersion: number,
): unknown {
  if (fromVersion >= 2) return values;
  if (values === null || values === undefined) return {};
  const legacy = boardSchema.safeParse(values);
  if (!legacy.success) return values;
  return {
    activeBoardId: DEFAULT_BOARD_ID,
    boards: [
      {
        id: DEFAULT_BOARD_ID,
        name: DEFAULT_BOARD_NAME,
        ...legacy.data,
      },
    ],
    showUsage: true,
    fontScale: DEFAULT_FONT_SCALE,
  };
}

export function stepFontScale(current: number, delta: -1 | 1): number {
  const next = current + delta * FONT_SCALE_STEP;
  return Math.max(MIN_FONT_SCALE, Math.min(MAX_FONT_SCALE, next));
}

export function setUsageProviderVisibility(
  workspace: Workspace,
  providerId: string,
  visible: boolean,
): Workspace {
  const key = providerId.trim().split("/")[0].toLowerCase();
  if (!key) return workspace;
  const current = workspace.usageProviders ?? {};
  if (current[key] === visible) return workspace;
  const next: Record<string, boolean> = { ...current, [key]: visible };
  const keys = Object.keys(next);
  if (keys.length > MAX_USAGE_OVERRIDES) {
    delete next[keys[0]];
  }
  return { ...workspace, usageProviders: next };
}

export function resetUsageProviderOverrides(workspace: Workspace): Workspace {
  if (!Object.keys(workspace.usageProviders ?? {}).length) return workspace;
  return { ...workspace, usageProviders: {} };
}

export function activeBoard(workspace: Workspace): NamedBoard {
  return (
    workspace.boards.find((item) => item.id === workspace.activeBoardId) ??
    workspace.boards[0]
  );
}

export function allPanelKeys(workspace: Workspace): Set<string> {
  const keys = new Set<string>();
  for (const board of workspace.boards) {
    for (const panel of board.panels ?? []) keys.add(panelKey(panel));
  }
  return keys;
}

export function exclusivePanelKeys(
  workspace: Workspace,
  boardId: string,
): string[] {
  const target = workspace.boards.find((item) => item.id === boardId);
  if (!target) return [];
  const otherKeys = new Set<string>();
  for (const board of workspace.boards) {
    if (board.id === boardId) continue;
    for (const panel of board.panels ?? []) otherKeys.add(panelKey(panel));
  }
  return (target.panels ?? [])
    .map(panelKey)
    .filter((key) => !otherKeys.has(key));
}

export function normalizeBoardName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (!name) throw new Error("Enter a board name.");
  if (name.length > MAX_BOARD_NAME)
    throw new Error(`Board names allow up to ${MAX_BOARD_NAME} characters.`);
  return name;
}

function makeBoardId(
  name: string,
  existing: ReadonlySet<string>,
  preferred?: string,
): string {
  if (preferred) {
    if (existing.has(preferred))
      throw new Error("A board with that identifier already exists.");
    return preferred;
  }
  const slug =
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 24) || "board";
  if (!existing.has(slug)) return slug;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${slug}-${n}`;
    if (!existing.has(candidate)) return candidate;
  }
  throw new Error("Could not allocate a board identifier.");
}

export function switchBoard(workspace: Workspace, boardId: string): Workspace {
  if (!workspace.boards.some((item) => item.id === boardId))
    throw new Error("The selected board no longer exists.");
  if (workspace.activeBoardId === boardId) return workspace;
  return { ...workspace, activeBoardId: boardId };
}

export function updateActiveBoard(
  workspace: Workspace,
  patch: Partial<Board>,
): Workspace {
  const current = activeBoard(workspace);
  const resetSizes =
    (patch.columns !== undefined && patch.columns !== current.columns) ||
    (patch.arrangement !== undefined &&
      patch.arrangement !== current.arrangement) ||
    (patch.panels !== undefined &&
      patch.panels?.length !== current.panels?.length);
  const nextBoard = namedBoardSchema.parse({ ...current, ...patch });
  if (resetSizes && patch.sizes === undefined) delete nextBoard.sizes;
  return {
    ...workspace,
    boards: workspace.boards.map((item) =>
      item.id === current.id ? nextBoard : item,
    ),
  };
}

export function createBoard(
  workspace: Workspace,
  rawName: string,
  options?: { duplicateFromId?: string; id?: string },
): Workspace {
  if (workspace.boards.length >= MAX_BOARDS)
    throw new Error(`You can keep up to ${MAX_BOARDS} boards.`);
  const name = normalizeBoardName(rawName);
  if (
    workspace.boards.some(
      (item) => item.name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw new Error("A board with that name already exists.");
  const source = options?.duplicateFromId
    ? workspace.boards.find((item) => item.id === options.duplicateFromId)
    : undefined;
  if (options?.duplicateFromId && !source)
    throw new Error("The source board no longer exists.");
  const id = makeBoardId(
    name,
    new Set(workspace.boards.map((item) => item.id)),
    options?.id,
  );
  const created: NamedBoard = source
    ? {
        id,
        name,
        panels: source.panels ? source.panels.map((p) => ({ ...p })) : null,
        ...(source.sizes ? { sizes: source.sizes } : {}),
        columns: source.columns,
        arrangement: source.arrangement,
        mode: source.mode,
      }
    : {
        id,
        name,
        panels: null,
        columns: "auto",
        arrangement: "grid",
        mode: "compact",
      };
  return {
    ...workspace,
    activeBoardId: id,
    boards: [...workspace.boards, created],
  };
}

export function renameBoard(
  workspace: Workspace,
  boardId: string,
  rawName: string,
): Workspace {
  const index = workspace.boards.findIndex((item) => item.id === boardId);
  if (index < 0) throw new Error("The selected board no longer exists.");
  const name = normalizeBoardName(rawName);
  if (
    workspace.boards.some(
      (item) =>
        item.id !== boardId && item.name.toLowerCase() === name.toLowerCase(),
    )
  )
    throw new Error("A board with that name already exists.");
  if (workspace.boards[index].name === name) return workspace;
  return {
    ...workspace,
    boards: workspace.boards.map((item) =>
      item.id === boardId ? { ...item, name } : item,
    ),
  };
}

export function deleteBoard(workspace: Workspace, boardId: string): Workspace {
  if (workspace.boards.length <= 1) throw new Error("Keep at least one board.");
  const index = workspace.boards.findIndex((item) => item.id === boardId);
  if (index < 0) throw new Error("The selected board no longer exists.");
  const boards = workspace.boards.filter((item) => item.id !== boardId);
  const activeBoardId =
    workspace.activeBoardId === boardId
      ? boards[Math.max(0, index - 1)].id
      : workspace.activeBoardId;
  return {
    ...workspace,
    activeBoardId,
    boards,
  };
}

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

export function swapPanels(
  current: readonly Panel[],
  firstKey: string,
  secondKey: string,
): Panel[] {
  if (firstKey === secondKey) return current.slice();
  const a = current.findIndex((panel) => panelKey(panel) === firstKey);
  const b = current.findIndex((panel) => panelKey(panel) === secondKey);
  if (a < 0 || b < 0) return current.slice();
  const next = current.slice();
  [next[a], next[b]] = [next[b], next[a]];
  return next;
}

/**
 * Partition visible cards into rows without leaving blank grid holes.
 * In "auto" mode, rows balance smoothly across 1..10 panels:
 * 1:[1], 2:[2], 3:[2,1], 4:[2,2], 5:[3,2], 6:[3,3], 7:[4,3], 8:[4,4], 9:[3,3,3], 10:[4,3,3].
 * With an explicit column cap (1..5), each row holds up to that many cards and
 * any partial final row stretches to fill the full row width.
 */
export function partitionBoardRows<T>(
  items: readonly T[],
  columns: BoardColumns,
): T[][] {
  const n = items.length;
  if (n === 0) return [];
  if (columns === "auto") {
    const rowCount = n <= 2 ? 1 : n <= 8 ? 2 : 3;
    const base = Math.floor(n / rowCount);
    const extra = n % rowCount;
    const rows: T[][] = [];
    let offset = 0;
    for (let i = 0; i < rowCount; i++) {
      const size = base + (i < extra ? 1 : 0);
      rows.push(items.slice(offset, offset + size));
      offset += size;
    }
    return rows;
  }
  const perRow = Math.min(columns, n);
  const rows: T[][] = [];
  for (let i = 0; i < n; i += perRow) {
    rows.push(items.slice(i, i + perRow));
  }
  return rows;
}

export interface TallBoardSplit<T> {
  readonly side: "left" | "right";
  readonly primary: T;
  readonly secondaryRows: T[][];
  readonly primaryFlex: number;
  readonly secondaryFlex: number;
}

/**
 * Partition 2..10 cards into one full-height primary side column and a balanced
 * secondary stack/grid. For 3 cards in "auto" mode, the two secondary cards
 * stack vertically (2 rows × 1 col) alongside the full-height tall card.
 */
export function partitionTallLayout<T>(
  items: readonly T[],
  arrangement: "tall-left" | "tall-right",
  columns: BoardColumns,
): TallBoardSplit<T> | null {
  if (items.length < 2) return null;
  const side = arrangement === "tall-left" ? "left" : "right";
  const primary = side === "left" ? items[0] : items[items.length - 1];
  const secondary = side === "left" ? items.slice(1) : items.slice(0, -1);
  let secondaryRows: T[][];
  if (columns === "auto") {
    const m = secondary.length;
    const rowCount = m === 1 ? 1 : m <= 6 ? 2 : 3;
    const base = Math.floor(m / rowCount);
    const extra = m % rowCount;
    secondaryRows = [];
    let offset = 0;
    for (let i = 0; i < rowCount; i++) {
      const size = base + (i < extra ? 1 : 0);
      secondaryRows.push(secondary.slice(offset, offset + size));
      offset += size;
    }
  } else {
    // Reserve one column for the tall primary pane so a 2-column board stacks
    // its secondary chats vertically alongside the tall column.
    const secondaryCols = Math.max(1, columns - 1) as 1 | 2 | 3 | 4;
    secondaryRows = partitionBoardRows(secondary, secondaryCols);
  }
  const maxCols = Math.max(1, ...secondaryRows.map((row) => row.length));
  const primaryFlex = maxCols === 1 ? 1 : maxCols === 2 ? 2 : 1;
  const secondaryFlex = maxCols === 1 ? 1 : maxCols === 2 ? 3 : 2;
  return { side, primary, secondaryRows, primaryFlex, secondaryFlex };
}

export function exportLayout(workspace: Workspace) {
  return JSON.stringify(
    {
      format: "multi-host-chat",
      version: 2,
      layout: workspaceSchema.parse(workspace),
    },
    null,
    2,
  );
}

export function importLayout(raw: string): Workspace {
  if (raw.length > 512 * 1024) throw Error("Layout exceeds 512 KiB.");
  const doc = JSON.parse(raw);
  if (
    doc?.format !== "multi-host-chat" ||
    ![1, 2].includes(doc.version) ||
    !doc.layout ||
    typeof doc.layout !== "object"
  )
    throw Error("Choose a Multi-Host Chat layout file.");
  if (doc.version === 2 && !Array.isArray(doc.layout.boards))
    throw Error("A saved workspace must contain boards.");
  if (doc.version === 1 && !("panels" in doc.layout))
    throw Error("A legacy layout must contain panels.");
  const result = workspaceSchema.safeParse(
    migrateWorkspace(doc.layout, doc.version),
  );
  if (!result.success)
    throw Error("The layout contains invalid panels or settings.");
  return result.data;
}

export function resizePair(
  weights: number[],
  index: number,
  shift: number,
  minFraction: number,
) {
  const total = weights.reduce((a, b) => a + b, 0);
  const sum = weights[index] + weights[index + 1];
  const min = Math.min(sum / 2, minFraction * total);
  const next = weights.slice();
  next[index] = Math.max(
    min,
    Math.min(sum - min, weights[index] + shift * total),
  );
  next[index + 1] = sum - next[index];
  return next;
}

export function distinguishHosts<T extends { label: string; serverId: string }>(
  hosts: readonly T[],
): T[] {
  const names = new Map<string, number>();
  const name = (host: T) => host.label.trim().toLowerCase();
  for (const host of hosts)
    names.set(name(host), (names.get(name(host)) ?? 0) + 1);
  return hosts.map((host) => {
    if (names.get(name(host)) === 1) return host;
    const peers = hosts.filter(
      (other) => other.serverId !== host.serverId && name(other) === name(host),
    );
    let length = 6;
    while (
      length < host.serverId.length &&
      peers.some(
        (other) =>
          other.serverId.slice(-length) === host.serverId.slice(-length),
      )
    )
      length++;
    return {
      ...host,
      label: host.label + " · " + host.serverId.slice(-length),
    };
  });
}

export function hostGroups(panels: readonly Panel[]) {
  const groups = new Map<string, Panel[]>();
  for (const panel of panels) {
    const group = groups.get(panel.hostId);
    if (group) group.push(panel);
    else groups.set(panel.hostId, [panel]);
  }
  return [...groups.values()];
}
