import { DraftStore } from "./drafts.ts";
import { Journal, type Session } from "./journal.ts";

type Kept = { store: DraftStore; state?: Session };
// Opening a file or another chat unmounts the board. Unsent work belongs to
// the plugin installation, so it stays here until the plugin itself stops.
const kept = new Map<string, Kept>();

export function openSession(hostId: string) {
  let entry = kept.get(hostId);
  if (!entry) kept.set(hostId, (entry = { store: new DraftStore() }));
  return {
    store: entry.store,
    journal: new Journal(hostId, entry.store, entry.state),
  };
}

export function runSession(hostId: string, store: DraftStore, journal: Journal) {
  const entry = kept.get(hostId) ?? { store };
  kept.set(hostId, entry);
  const stop = journal.start();
  const unsubscribe = journal.subscribe(() => {
    if (journal.protected) store.unlockWithdrawals();
  });
  return () => {
    unsubscribe();
    stop();
    // A protected board locks again when it closes. Its encrypted copy holds
    // the drafts, so do not leave readable ones behind.
    if (journal.protected && !journal.issue) {
      if (kept.get(hostId) === entry)
        kept.set(hostId, { store: store.afterLock() });
    } else entry.state = journal.snapshot();
  };
}

export function clearSessions() {
  kept.clear();
}
