import type { Timeline, Entry } from "./timeline.ts";
import { bounded } from "./deadline.ts";

export function excerpt(entry: Entry, term: string) {
  const { type, text } = entry.item;
  if (
    (type !== "user_message" && type !== "assistant_message") ||
    typeof text !== "string"
  )
    return;
  const offset = text.toLowerCase().indexOf(term.trim().toLowerCase());
  if (offset < 0 || !term.trim()) return;
  const start = Math.max(0, offset - 60),
    end = Math.min(text.length, offset + term.length + 100);
  return (
    (start ? "…" : "") +
    text.slice(start, end).replace(/\s+/g, " ") +
    (end < text.length ? "…" : "")
  );
}
export async function searchChat(
  timeline: Timeline,
  term: string,
  active: () => boolean,
  depth: number,
) {
  const hits: string[] = [];
  let cursor:
    | NonNullable<Awaited<ReturnType<Timeline["refetch"]>>["startCursor"]>
    | undefined;
  for (let i = 0; i < depth && active(); i++) {
    const page = await bounded(
      timeline.refetch(
        cursor
          ? { direction: "before", cursor, limit: 150 }
          : { direction: "tail", limit: 150 },
      ),
      5000,
    );
    if (page.error || page.gap || page.staleCursor)
      throw Error("History unavailable");
    for (let n = page.entries.length - 1; n >= 0; n--) {
      const sample = excerpt(page.entries[n], term);
      if (sample) hits.push(sample);
      if (hits.length === 3) return hits;
    }
    if (!page.hasOlder || !page.startCursor) break;
    if (
      cursor &&
      (page.startCursor.epoch !== cursor.epoch ||
        page.startCursor.seq >= cursor.seq)
    )
      throw Error("Timeline changed");
    cursor = page.startCursor;
  }
  return hits;
}

export function responseTimes(entries: readonly Entry[]) {
  let start = 0;
  const times: number[] = [];
  for (const e of entries) {
    const time = Date.parse(e.timestamp ?? "");
    if (e.item.type === "user_message") start = time;
    else if (e.item.type === "assistant_message" && start && time >= start) {
      times.push(time - start);
      start = 0;
    }
  }
  return times;
}
export async function pooled<T>(
  items: readonly T[],
  active: () => boolean,
  run: (value: T) => Promise<void>,
) {
  let pos = 0;
  await Promise.all(
    Array.from({ length: Math.min(items.length, 3) }, async () => {
      while (active() && pos < items.length) await run(items[pos++]);
    }),
  );
}
