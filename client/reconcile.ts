import type { Backup } from "./journal";
import type { Draft } from "./drafts";

async function equal(a: unknown, b: unknown) {
  if (a === b) return true;
  if (JSON.stringify(a) !== JSON.stringify(b)) return false;
  const x = (a as Draft | undefined)?.images,
    y = (b as Draft | undefined)?.images;
  if (!x || !y) return true;
  for (const [i, image] of x.entries()) {
    const other = y[i]?.file;
    if (image.file === other) continue;
    if (
      !other ||
      image.file.type !== other.type ||
      image.file.size !== other.size
    )
      return false;
    const first = new Uint8Array(await image.file.arrayBuffer()),
      second = new Uint8Array(await other.arrayBuffer());
    if (!first.every((v, j) => v === second[j])) return false;
  }
  return true;
}

// Apply only this window's changes. An edit to the same key in the saved
// copy requires a human choice. Never resurrect a remotely deleted draft.
async function merge<T>(
  before: Map<string, T>,
  current: Map<string, T>,
  saved: Map<string, T>,
) {
  const out = new Map(saved);
  for (const key of new Set([...before.keys(), ...current.keys()])) {
    const prev = before.get(key),
      next = current.get(key),
      remote = saved.get(key);
    if ((await equal(prev, next)) || (await equal(next, remote))) continue;
    if (!(await equal(prev, remote))) throw Error("Concurrent changes");
    if (next === undefined) out.delete(key);
    else out.set(key, next);
  }
  return out;
}
export async function reconcile(
  before: Backup,
  current: Backup,
  saved: Backup,
): Promise<Backup> {
  const index = (b: Backup) => new Map(b.history.map((t) => [t.id, t]));
  const templates = (b: Backup) => new Map(b.templates.map((t) => [t.name, t]));
  const named = await merge(
    templates(before),
    templates(current),
    templates(saved),
  );
  const drafts = await merge(
    new Map(before.drafts),
    new Map(current.drafts),
    new Map(saved.drafts),
  );
  const tasks = await merge(before.tasks, current.tasks, saved.tasks);
  const history = await merge(index(before), index(current), index(saved));
  if (named.size > 20 || drafts.size > 80 || tasks.size > 8)
    throw Error("Capacity exceeded");
  return {
    revision: current.revision,
    tasks,
    drafts: [...drafts],
    templates: [...named.values()],
    history: [...history.values()].sort((a, b) => b.when - a.when).slice(0, 50),
  };
}
