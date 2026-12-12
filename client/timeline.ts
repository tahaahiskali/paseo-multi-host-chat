import { bounded } from "./deadline.ts";
export const REQUEST_PAGES = 8;
export const MAX_PAGES = 64;
export type Entry = {
  turnId?: string;
  timestamp?: string;
  item: {
    type: string;
    text?: unknown;
    messageId?: string;
    clientMessageId?: string;
  };
};

export function matchesRequest({ item }: Entry, id: string) {
  return (
    item.type === "user_message" &&
    (item.messageId === id || item.clientMessageId === id)
  );
}

// A queued request can arrive well after the previous answer. Only compare
// messages after its receipt. Cross a follow-up only with a matching turn ID.
export function replies(entries: readonly Entry[], requestId?: string) {
  const offset = requestId
    ? entries.findIndex((entry) => matchesRequest(entry, requestId))
    : -1;
  if (requestId && offset < 0) return [];
  const turn = entries[offset]?.turnId;
  let crossed = false;
  const answers: string[] = [];
  for (let i = offset + 1; i < entries.length; i++) {
    const { item } = entries[i];
    if (requestId) {
      const next = entries[i].turnId;
      if (turn && next && turn !== next) break;
      if (item.type === "user_message") {
        if (!turn || next !== turn) break;
        crossed = true;
      }
      if (crossed && !next) continue;
    }
    if (
      item.type === "assistant_message" &&
      typeof item.text === "string" &&
      item.text.trim()
    )
      answers.push(item.text);
  }
  return answers.reverse();
}

type Cursor = { epoch: string; seq: number };
export type Timeline = {
  refetch(options: {
    direction: "tail" | "before";
    cursor?: Cursor;
    limit: number;
  }): Promise<{
    entries: readonly Entry[];
    error?: unknown;
    staleCursor?: boolean;
    gap?: boolean;
    startCursor?: Cursor | null;
    hasOlder?: boolean;
    endCursor?: Cursor | null;
  }>;
};

// Retain only visible replies and message boundaries, never tool payloads.
export async function readAnswers(
  timeline: Timeline,
  id?: string,
  pages = REQUEST_PAGES,
  active = () => true,
  cache?: {
    cursor?: Cursor;
    result?: { answers: string[]; more: boolean; found: boolean };
  },
) {
  let cursor: Cursor | undefined;
  let entries: Entry[] = [];
  let found = !id;
  let head: Cursor | undefined;
  const deadline = Date.now() + 12000;
  function finish(more: boolean) {
    const result = { answers: replies(entries, id), more, found };
    if (cache) {
      cache.result = result;
      cache.cursor = head;
    }
    return result;
  }
  for (let page = 0; page < pages; page++) {
    if (!active() || Date.now() >= deadline) throw Error("Closed or timed out");
    const data = await bounded(
      timeline.refetch(
        cursor
          ? { direction: "before", cursor, limit: 150 }
          : { direction: "tail", limit: 150 },
      ),
      Math.max(1, deadline - Date.now()),
    );
    if (data.error || data.staleCursor || data.gap)
      throw Error("History changed");
    if (!cursor) {
      head = data.endCursor ?? undefined;
      // The current page may contain streaming edits even when the cursor has not advanced.
      // Only reuse old pages when the requested item lies outside this tail.
      if (
        head &&
        id &&
        cache?.result &&
        cache.cursor?.epoch === head.epoch &&
        cache.cursor.seq === head.seq &&
        !data.entries.some((entry) => matchesRequest(entry, id)) &&
        data.entries.some(({ item }) => item.type === "user_message")
      )
        return cache.result;
    }
    const slice = data.entries.filter(
      ({ item }) =>
        item.type === "user_message" || item.type === "assistant_message",
    );
    entries = slice.concat(entries);
    if (id && slice.some((entry) => matchesRequest(entry, id))) found = true;
    const next = data.startCursor;
    if (
      !data.hasOlder ||
      !next ||
      (id && found) ||
      (!id && page + 1 >= pages)
    ) {
      return finish(!!data.hasOlder && !!next && (!id || !found));
    }
    if (cursor && (next.epoch !== cursor.epoch || next.seq >= cursor.seq))
      throw Error("Invalid cursor");
    cursor = next;
  }
  return finish(!found);
}
