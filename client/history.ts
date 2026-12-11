export const MAX_PROMPTS_PER_CHAT = 50;
export const MAX_HISTORY_CHATS = 40;
export const TIMELINE_HYDRATE_LIMIT = 150;

export interface HistoryNavState {
  readonly index: number;
  readonly savedDraft: string;
}

export const INITIAL_HISTORY_NAV: HistoryNavState = Object.freeze({
  index: -1,
  savedDraft: "",
});

export interface TimelineEntryLike {
  readonly item?: {
    readonly type?: string;
    readonly text?: unknown;
  };
}

export interface TimelinePayloadLike {
  readonly entries?: readonly TimelineEntryLike[];
}

export interface HistoryHostClient {
  agents?: {
    ref?: (id: string) => {
      timeline?: {
        refetch?: (options?: {
          direction?: "tail" | "before" | "after";
          limit?: number;
        }) => Promise<TimelinePayloadLike>;
      };
    };
  };
}

function collapseAndCap(items: readonly string[]): string[] {
  const result: string[] = [];
  for (const raw of items) {
    if (typeof raw !== "string" || !raw.trim()) continue;
    if (result.length > 0 && result[result.length - 1] === raw) continue;
    result.push(raw);
  }
  return result.length > MAX_PROMPTS_PER_CHAT
    ? result.slice(-MAX_PROMPTS_PER_CHAT)
    : result;
}

export function extractUserPromptsFromTimeline(
  payload: TimelinePayloadLike | null | undefined,
): string[] {
  const entries = payload?.entries;
  if (!Array.isArray(entries)) return [];
  const prompts: string[] = [];
  for (const entry of entries) {
    const item = entry?.item;
    if (item?.type !== "user_message" || typeof item.text !== "string") continue;
    if (!item.text.trim()) continue;
    prompts.push(item.text);
  }
  return collapseAndCap(prompts);
}

export function mergePromptHistory(
  remote: readonly string[],
  local: readonly string[],
): string[] {
  const base = collapseAndCap(remote);
  const extra = collapseAndCap(local);
  if (!base.length) return extra;
  if (!extra.length) return base;

  // Avoid duplicating prompts that were sent locally and also appear at the tail
  // of a subsequent timeline hydration.
  let overlap = 0;
  const maxOverlap = Math.min(base.length, extra.length);
  for (let len = maxOverlap; len >= 1; len--) {
    let matched = true;
    for (let i = 0; i < len; i++) {
      if (base[base.length - len + i] !== extra[i]) {
        matched = false;
        break;
      }
    }
    if (matched) {
      overlap = len;
      break;
    }
  }
  return collapseAndCap([...base, ...extra.slice(overlap)]);
}

export function isCaretOnFirstLine(
  text: string,
  selectionStart: number,
  selectionEnd: number,
): boolean {
  if (selectionStart !== selectionEnd) return false;
  return !text.slice(0, selectionStart).includes("\n");
}

export function isCaretOnLastLine(
  text: string,
  selectionStart: number,
  selectionEnd: number,
): boolean {
  if (selectionStart !== selectionEnd) return false;
  return !text.slice(selectionEnd).includes("\n");
}

export function stepHistoryUp(
  items: readonly string[],
  nav: HistoryNavState,
  currentText: string,
): {
  nextText: string;
  nextNav: HistoryNavState;
  caret: "start" | "end";
} | null {
  if (!items.length) return null;
  const nextIndex =
    nav.index === -1
      ? items.length - 1
      : nav.index > 0
        ? nav.index - 1
        : -1;
  if (nextIndex === -1) return null;
  const savedDraft = nav.index === -1 ? currentText : nav.savedDraft;
  const nextText = items[nextIndex];
  return {
    nextText,
    nextNav: { index: nextIndex, savedDraft },
    caret: nextText.includes("\n") ? "start" : "end",
  };
}

export function stepHistoryDown(
  items: readonly string[],
  nav: HistoryNavState,
): {
  nextText: string;
  nextNav: HistoryNavState;
  caret: "end";
} | null {
  if (nav.index === -1) return null;
  const nextIndex = nav.index + 1;
  if (nextIndex < items.length) {
    return {
      nextText: items[nextIndex],
      nextNav: { index: nextIndex, savedDraft: nav.savedDraft },
      caret: "end",
    };
  }
  return {
    nextText: nav.savedDraft,
    nextNav: INITIAL_HISTORY_NAV,
    caret: "end",
  };
}

interface ChatHistoryEntry {
  remote: string[];
  local: string[];
  merged: string[];
  hydrated: boolean;
}

export class PromptHistoryStore {
  private entries = new Map<string, ChatHistoryEntry>();
  private inFlight = new Map<string, Promise<readonly string[]>>();

  private touch(key: string): ChatHistoryEntry {
    const existing = this.entries.get(key);
    if (existing) {
      this.entries.delete(key);
      this.entries.set(key, existing);
      return existing;
    }
    if (this.entries.size >= MAX_HISTORY_CHATS) {
      const oldest = this.entries.keys().next().value;
      if (oldest !== undefined) this.entries.delete(oldest);
    }
    const created: ChatHistoryEntry = {
      remote: [],
      local: [],
      merged: [],
      hydrated: false,
    };
    this.entries.set(key, created);
    return created;
  }

  get(key: string): readonly string[] {
    return this.entries.get(key)?.merged ?? [];
  }

  isHydrated(key: string): boolean {
    return this.entries.get(key)?.hydrated === true;
  }

  record(key: string, text: string): void {
    if (!text.trim()) return;
    const entry = this.touch(key);
    if (entry.local[entry.local.length - 1] !== text) {
      entry.local = collapseAndCap([...entry.local, text]);
    }
    entry.merged = mergePromptHistory(entry.remote, entry.local);
  }

  hydrate(
    key: string,
    connect: (hostId: string) => HistoryHostClient,
    hostId: string,
    agentId: string,
  ): Promise<readonly string[]> {
    const existing = this.entries.get(key);
    if (existing?.hydrated) return Promise.resolve(existing.merged);
    const pending = this.inFlight.get(key);
    if (pending) return pending;

    let refetch:
      | ((options?: {
          direction?: "tail" | "before" | "after";
          limit?: number;
        }) => Promise<TimelinePayloadLike>)
      | undefined;
    try {
      refetch = connect(hostId)?.agents?.ref?.(agentId)?.timeline?.refetch;
    } catch {
      return Promise.resolve(this.get(key));
    }
    if (typeof refetch !== "function") {
      const entry = this.touch(key);
      entry.hydrated = true;
      return Promise.resolve(entry.merged);
    }

    const task = refetch({ direction: "tail", limit: TIMELINE_HYDRATE_LIMIT })
      .then((payload) => {
        const entry = this.touch(key);
        entry.remote = extractUserPromptsFromTimeline(payload);
        entry.hydrated = true;
        entry.merged = mergePromptHistory(entry.remote, entry.local);
        return entry.merged;
      })
      .catch(() => this.get(key))
      .finally(() => {
        this.inFlight.delete(key);
      });

    this.inFlight.set(key, task);
    return task;
  }
}
