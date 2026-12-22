import type { Plan, StepState } from "./pipeline";
import { reconcile } from "./reconcile.ts";
import { derive, seal, unseal, type Keys, type Sealed } from "./vault.ts";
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
  pipelineSteps?: number;
};
export type Template = { name: string; prompt: string };
export type Session = {
  history: RecordItem[];
  templates: Template[];
  tasks: Map<string, TeamDraft>;
};
export type Backup = Session & { drafts: [string, Draft][]; revision: string };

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
  value?: Backup | Sealed,
): Promise<Backup | Sealed | undefined> {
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
  private baseline?: Backup;
  private persisted?: Backup;
  private keys?: Keys;
  private sealed?: Sealed;
  private changed = false;
  private working = false;
  isWorking = () => this.working;
  skipped = false;
  get locked() {
    return !!this.sealed && !this.skipped;
  }
  get available() {
    return !!this.db && !this.skipped;
  }
  get protected() {
    return !!this.keys;
  }
  enabled = false;
  issue = "";
  ready = false;
  constructor(key: string, drafts: DraftStore, state?: Session) {
    this.key = key;
    this.drafts = drafts;
    if (state)
      this.state = {
        ...state,
        tasks: new Map([...state.tasks].map(([k, t]) => [k, unfinished(t)])),
      };
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.state;
  // Busy-only updates leave the session snapshot unchanged. Only controls
  // observing the write state need to render during a background save.
  private notify() {
    this.listeners.forEach((fn) => fn());
  }
  private patch(change: Partial<Session>, persist = true) {
    this.state = { ...this.state, ...change };
    this.notify();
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
      this.revision = saved.revision;
      if ("format" in saved) {
        this.sealed = saved;
        return;
      }
      this.load(saved);
      this.issue =
        "Legacy recovery is unencrypted. Protect or erase it in board settings before saving more changes.";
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
    // React Native exposes window as a global alias without DOM listeners.
    const page =
      typeof window !== "undefined" &&
      typeof window.addEventListener === "function" &&
      typeof window.removeEventListener === "function"
        ? window
        : null;
    page?.addEventListener("pagehide", this.flush);
    return () => {
      closed = true;
      this.live = false;
      unsubscribe();
      page?.removeEventListener("pagehide", this.flush);
      this.flush();
      const db = this.db;
      void this.chain.finally(async () => {
        await this.chain;
        db?.close();
      });
    };
  };
  // Work kept in memory since the board last closed is newer than the saved
  // copy. Keep it, and leave it out of the baseline so the next save adds it.
  private load(saved: Backup) {
    const memory = this.state;
    const newer = new Set(this.drafts.snapshot().map(([key]) => key));
    this.drafts.restore(saved.drafts);
    const loaded: Session = {
      tasks: new Map([...saved.tasks].map(([k, t]) => [k, unfinished(t)])),
      history: saved.history,
      templates: saved.templates,
    };
    const ids = new Set(memory.history.map((item) => item.id));
    const names = new Set(memory.templates.map((item) => item.name));
    this.state = {
      tasks: new Map([...loaded.tasks, ...memory.tasks]),
      history: [
        ...memory.history,
        ...loaded.history.filter((item) => !ids.has(item.id)),
      ].slice(0, 50),
      templates: [
        ...memory.templates,
        ...loaded.templates.filter((item) => !names.has(item.name)),
      ].slice(0, 20),
    };
    this.enabled = true;
    this.persisted = saved;
    this.baseline = {
      ...loaded,
      drafts: [
        ...this.drafts.snapshot().filter(([key]) => !newer.has(key)),
        ...saved.drafts.filter(([key]) => newer.has(key)),
      ],
      revision: saved.revision,
    };
    this.revision = saved.revision;
    return (
      newer.size + memory.tasks.size + ids.size + names.size > 0
    );
  }
  skip() {
    if (this.working) return;
    this.skipped = true;
    this.issue = "Recovery locked. Reopen this board to unlock saved drafts.";
    this.patch({}, false);
  }
  private schedule = () => {
    if (!this.ready || !this.live) return;
    if (this.working) {
      this.changed = true;
      return;
    }
    if (!this.enabled || this.timer || this.issue) return;
    this.timer = setTimeout(this.flush, 160);
  };
  private flush = () => {
    if (!this.timer) return;
    clearTimeout(this.timer);
    this.timer = undefined;
    this.write("save");
  };
  write(action: "enable" | "erase" | "unlock" | "save", password = "") {
    const db = this.db;
    if (!this.ready || !db || this.working || this.skipped) return;
    if (action === "enable" && password.length < 10) {
      this.issue = "Use at least 10 characters.";
      this.patch({}, false);
      return;
    }
    clearTimeout(this.timer);
    this.timer = undefined;
    this.working = true;
    this.changed = false;
    if (action !== "save") this.patch({}, false);
    else this.notify();
    this.chain = this.chain
      .then(async () => {
        if (action === "unlock") {
          const saved = this.sealed;
          if (!saved) return;
          const keys = await derive(password, saved.salt);
          const data = await unseal(saved, this.key, keys);
          const kept = this.load(data);
          this.keys = keys;
          this.sealed = undefined;
          this.changed = kept;
        } else if (action === "erase") {
          await transact(db, this.key, this.revision, undefined);
          this.enabled = false;
          this.persisted = undefined;
          this.baseline = undefined;
          this.sealed = undefined;
          this.keys = undefined;
          this.revision = "";
        } else {
          const keys = action === "enable" ? await derive(password) : this.keys;
          if (!keys) throw Error("Protect legacy data first");
          const data = {
            ...this.state,
            drafts: this.drafts.snapshot(),
            revision: crypto.randomUUID(),
          };
          let saved = this.persisted;
          if (action === "save") {
            const current = await transact(db, this.key);
            if (!current || !("format" in current))
              throw Error("Saved copy unavailable");
            if (current.revision !== this.revision)
              saved = await unseal(current, this.key, keys);
          }
          const next =
            this.baseline && saved
              ? await reconcile(this.baseline, data, saved)
              : data;
          const value = await seal(next, this.key, keys);
          await transact(db, this.key, saved?.revision ?? this.revision, value);
          this.persisted = next;
          this.baseline = data;
          this.revision = data.revision;
          this.keys = keys;
          this.enabled = true;
        }
        this.issue = "";
      })
      .catch(() => {
        this.issue =
          action === "unlock"
            ? "Could not unlock. Check the passphrase and saved data."
            : action === "erase"
              ? "Could not erase local recovery. The saved copy may still exist."
              : "Local recovery did not save. Check storage or another open window before closing.";
      })
      .finally(() => {
        this.working = false;
        if (action !== "save" || this.issue) this.patch({}, false);
        else this.notify();
        if (this.changed) {
          if (this.live) this.schedule();
          else if (this.enabled && !this.issue) void this.write("save");
        }
      });
    return this.chain;
  }
  readonly contexts = new Map<string, string>();
  track(board: string, plan: Plan, step: number, state: StepState) {
    const id = plan.stages[0].target.messageId;
    const old = this.state.history.find((item) => item.id === id);
    const targets = plan.stages.slice(0, step + 1).map((s) => s.target);
    const outcome: Outcome =
      state === "Complete"
        ? "Delivered"
        : state === "Waiting"
          ? "Accepted"
          : "Unconfirmed";
    const item = {
      board,
      id,
      title: "Pipeline · " + plan.context.slice(0, 82),
      targets,
      pipelineSteps: plan.stages.length,
      when: old?.when ?? Date.now(),
      statuses: { ...old?.statuses, [panelKey(targets[step])]: outcome },
    };
    this.patch({
      history: [item, ...this.state.history.filter((h) => h.id !== id)].slice(
        0,
        50,
      ),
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
    this.contexts.delete(board);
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
