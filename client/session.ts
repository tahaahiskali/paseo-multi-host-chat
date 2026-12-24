import { DraftStore } from "./drafts.ts";
import { Journal, type Session } from "./journal.ts";

type Live = { journal: Journal; boards: number; stop: () => void };
type Kept = { store: DraftStore; state?: Session; live?: Live };
// Opening a file or another chat unmounts the board. Unsent work belongs to
// the plugin installation, so it stays here until the plugin itself stops.
const kept = new Map<string, Kept>();

// Paseo can keep a covered board mounted and open another one above it. Both
// use one journal, or they would overwrite each other's saved copy.
export function openSession(hostId: string) {
  let entry = kept.get(hostId);
  if (!entry) kept.set(hostId, (entry = { store: new DraftStore() }));
  return {
    store: entry.store,
    journal:
      entry.live?.journal ?? new Journal(hostId, entry.store, entry.state),
  };
}

export function runSession(hostId: string, store: DraftStore, journal: Journal) {
  const entry = kept.get(hostId) ?? { store };
  kept.set(hostId, entry);
  if (entry.live?.journal !== journal) {
    const stop = journal.start();
    const unsubscribe = journal.subscribe(() => {
      if (journal.protected) store.unlockWithdrawals();
    });
    entry.live = {
      journal,
      boards: 0,
      stop: () => {
        unsubscribe();
        stop();
      },
    };
  }
  const live = entry.live;
  live.boards++;
  return () => {
    if (--live.boards) return;
    // React cleans up the old screen before mounting its replacement in
    // the same commit. Let the replacement claim this exact live journal.
    queueMicrotask(() => {
      if (live.boards || entry.live !== live) return;
      live.stop();
      if (entry.live === live) entry.live = undefined;
      // A protected board locks again when it closes. Its encrypted copy holds
      // the drafts, so do not leave readable ones behind.
      if (journal.protected && !journal.issue) {
        if (kept.get(hostId) === entry)
          kept.set(hostId, { store: store.afterLock() });
      } else entry.state = journal.snapshot();
    });
  };
}

export function clearSessions() {
  kept.clear();
}
