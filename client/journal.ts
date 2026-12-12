import type { TeamDraft } from "./team";
import type { Dispatch, Outcome } from "./collaboration.ts";
import { panelKey } from "./layout.ts";
import type { Draft, DraftStore } from "./drafts.ts";

export type RecordItem = {
  board: string;
  id: string;
  when: number;
  title: string;
  targets: Dispatch[];
  statuses: Record<string, Outcome>;
};
export type Template = { name: string; prompt: string };
type Session = {
  history: RecordItem[];
  templates: Template[];
  tasks: Map<string, TeamDraft>;
};
type Backup = Session & { drafts: [string, Draft][]; revision: string };

function unfinished(task: TeamDraft) {
  if (!task.batch || !Object.keys(task.statuses).length) return task;
  const statuses = { ...task.statuses };
  for (const t of task.batch.targets) {
    const key = panelKey(t);
    if (!statuses[key] || statuses[key] === "Sending")
      statuses[key] = "Unconfirmed";
  }
  return { ...task, statuses };
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("multi-host-chat-recovery", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("devices");
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(Error("Database busy"));
    request.onsuccess = () => resolve(request.result);
  });
}

// Compare within the same transaction so a stale window cannot replace a newer draft.
function transact(
  db: IDBDatabase,
  key: string,
  revision?: string,
  value?: Backup,
): Promise<Backup | undefined> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "devices",
      revision === undefined ? "readonly" : "readwrite",
    );
    const store = tx.objectStore("devices");
    const current = store.get(key);
    current.onsuccess = () => {
      if (revision === undefined) return;
      if ((current.result?.revision ?? "") !== revision) {
        tx.abort();
        return;
      }
      if (value) store.put(value, key);
      else store.delete(key);
    };
    tx.oncomplete = () => resolve(current.result);
    tx.onabort = () => reject(Error("Could not save this window."));
  });
}

export class Journal {
  private state: Session = { history: [], templates: [], tasks: new Map() };
  private listeners = new Set<() => void>();
  private db?: IDBDatabase;
  private revision = "";
  private chain: Promise<unknown> = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private key: string;
  private drafts: DraftStore;
  private live = false;
  enabled = false;
  issue = "";
  ready = false;
  constructor(key: string, drafts: DraftStore) {
    this.key = key;
    this.drafts = drafts;
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  private patch(change: Partial<Session>, persist = true) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((fn) => fn());
    if (persist) this.schedule();
  }
  start = () => {
    let closed = false;
    this.live = true;
    const unsubscribe = this.drafts.subscribeInventory(this.schedule);
    const setup = async () => {
      if (typeof indexedDB === "undefined") return;
      const db = await open();
      if (closed) {
        db.close();
        return;
      }
      this.db = db;
      const saved = await transact(db, this.key);
      if (!saved || closed) return;
      this.enabled = true;
      this.revision = saved.revision;
      this.drafts.restore(saved.drafts);
      this.state = {
        tasks: new Map([...saved.tasks].map(([k, t]) => [k, unfinished(t)])),
        history: saved.history,
        templates: saved.templates,
      };
    };
    void setup()
      .catch(() => {
        if (!closed)
          this.issue =
            "Local recovery unavailable. This session stays in memory.";
      })
      .finally(() => {
        if (!closed) {
          this.ready = true;
          this.patch({}, false);
        }
      });
    if (typeof window !== "undefined")
      window.addEventListener("pagehide", this.flush);
    return () => {
      closed = true;
      this.live = false;
      unsubscribe();
      if (typeof window !== "undefined")
        window.removeEventListener("pagehide", this.flush);
      this.flush();
      const db = this.db;
      void this.chain.finally(() => db?.close());
    };
  };
  private schedule = () => {
    if (!this.enabled || !this.ready || !this.live || this.timer) return;
    this.timer = setTimeout(this.flush, 120);
  };
  private flush = () => {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.write();
  };
  toggle = () => {
    if (!this.ready || !this.db) return;
    this.enabled = !this.enabled;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.patch({}, false);
    this.write();
  };
  private write() {
    const db = this.db;
    if (!db) return;
    const value = this.enabled
      ? {
          ...this.state,
          drafts: this.drafts.snapshot(),
          revision:
            globalThis.crypto?.randomUUID?.() ??
            Date.now() + "-" + Math.random(),
        }
      : undefined;
    this.chain = this.chain
      .then(async () => {
        await transact(db, this.key, this.revision, value);
        this.revision = value?.revision ?? "";
        if (this.issue) {
          this.issue = "";
          this.patch({}, false);
        }
      })
      .catch(() => {
        this.issue =
          "Local recovery did not save. Check storage or another open window before closing.";
        this.patch({}, false);
      });
  }
  save(board: string, draft?: TeamDraft) {
    const tasks = new Map(this.state.tasks);
    if (draft) tasks.set(board, draft);
    else tasks.delete(board);
    const batch = draft?.batch;
    let history = this.state.history;
    if (batch && Object.keys(draft.statuses).length) {
      const id = batch.targets[0].messageId;
      const old = history.find((item) => item.id === id);
      const item = {
        board,
        id,
        when: old?.when ?? Date.now(),
        title: batch.text.trim().slice(0, 96) || "Image",
        targets: batch.targets,
        statuses: unfinished(draft).statuses,
      };
      history = [item, ...history.filter((rec) => rec.id !== id)].slice(0, 50);
    }
    this.patch({ tasks, history });
  }
  removeBoard(board: string) {
    const tasks = new Map(this.state.tasks);
    tasks.delete(board);
    this.patch({
      tasks,
      history: this.state.history.filter((item) => item.board !== board),
    });
  }
  remove(id: string) {
    this.patch({
      history: this.state.history.filter((item) => item.id !== id),
    });
  }
  template(name: string, prompt?: string) {
    const templates = this.state.templates.filter((t) => t.name !== name);
    if (prompt) templates.unshift({ name, prompt });
    this.patch({ templates: templates.slice(0, 20) });
  }
}
