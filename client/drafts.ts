import { bounded } from "./deadline.ts";
import type { Batch, Outcome } from "./collaboration.ts";
import { MAX_BOARDS, MAX_PANELS, panelKey } from "./layout.ts";
import type { QueueAttachments } from "./queue.ts";
import { MAX_IMAGE_BYTES, type Attachment } from "./images.ts";
import {
  composeDraftText,
  MAX_TEXT_FILE_BYTES,
  type TextAttachment,
} from "./text-files.ts";

export type { TextAttachment } from "./text-files.ts";

const MAX_FILES = 4;
export const BOARD_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_DRAFTS = MAX_BOARDS * MAX_PANELS;
export const MAX_TEXT_LENGTH = 128 * 1024;
export type Delivery = "steer" | "queue";
export type SendAttempt = Readonly<{
  messageId: string;
  activeTurnBehavior: Delivery;
}>;
export type Draft = Readonly<{
  text: string;
  images: readonly Attachment[];
  textFiles?: readonly TextAttachment[];
  attachments?: QueueAttachments;
  busy?: "reading" | "sending" | "layout" | "withdrawing";
  error?: string;
  attempt?: SendAttempt;
}>;
export function hasAttachments(draft: Draft) {
  return (
    draft.images.length > 0 ||
    !!draft.textFiles?.length ||
    !!draft.attachments?.length
  );
}
export function hasBinaryAttachments(draft: Draft) {
  return draft.images.length > 0 || !!draft.attachments?.length;
}

const empty: Draft = Object.freeze({ text: "", images: Object.freeze([]) });
const changingLayout: Draft = Object.freeze({ ...empty, busy: "layout" });
export class AttachmentReadError extends Error {}

export function compactBehavior(
  modifier: boolean,
  hasImages = false,
): Delivery {
  // Paseo persists inline plugin images into timeline `user_message.images`
  // only on the queued delivery path; direct steer drops them from bubbles.
  return modifier || hasImages ? "queue" : "steer";
}

// Shared across a board remount, even when protected drafts must be dropped.
// Never retain request bodies, images or recipient identities here.
export class DeliveryResults {
  private recent = new Map<string, Outcome>();
  private listeners = new Set<() => void>();

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  record(id: string, status: Outcome) {
    this.recent.delete(id);
    this.recent.set(id, status);
    if (this.recent.size > 200)
      this.recent.delete(this.recent.keys().next().value!);
    this.listeners.forEach((notify) => notify());
  }

  resolve(batch: Batch | null, saved: Record<string, Outcome>) {
    let next = saved;
    for (const target of batch?.targets ?? []) {
      const key = panelKey(target);
      const prior = saved[key];
      const result = this.recent.get(target.messageId);
      if (!result || result === prior) continue;
      if (
        prior && prior !== "Sending" && prior !== "Unconfirmed" &&
        !(prior === "Accepted" && (result === "Queued" || result === "Delivered"))
      ) continue;
      if (next === saved) next = { ...saved };
      next[key] = result;
    }
    return next;
  }
}

type Withdrawal = { owner: DraftStore; locked: boolean; result?: Draft };

export class DraftStore {
  private withdrawals = new Map<string, Withdrawal>();

  // Carry only outstanding reservations into the locked session. A completed
  // withdrawal must not be exposed by get/list/snapshot when recovery is skipped.
  afterLock() {
    const next = new DraftStore(this.results);
    for (const [key, pending] of this.withdrawals) {
      pending.owner = next;
      pending.locked = true;
      next.withdrawals.set(key, pending);
      next.write(key, { ...empty, busy: "withdrawing" });
    }
    this.withdrawals.clear();
    return next;
  }

  unlockWithdrawals() {
    for (const [key, pending] of this.withdrawals) {
      pending.locked = false;
      if (pending.result) {
        this.withdrawals.delete(key);
        this.write(key, pending.result);
      }
    }
  }

  readonly results: DeliveryResults;
  constructor(results = new DeliveryResults()) {
    this.results = results;
  }

  private entries = new Map<string, Draft>();
  private listeners = new Map<string, Set<() => void>>();
  private revision = 0;
  private inventoryListeners = new Set<() => void>();
  private reserved = 0;
  private detaching = new Set<string>();

  get(key: string): Draft {
    return this.detaching.has(key)
      ? changingLayout
      : (this.entries.get(key) ?? empty);
  }

  subscribe(key: string, listener: () => void) {
    const set = this.listeners.get(key) ?? new Set();
    set.add(listener);
    this.listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(key);
    };
  }

  subscribeInventory = (notify: () => void) => {
    this.inventoryListeners.add(notify);
    return () => {
      this.inventoryListeners.delete(notify);
    };
  };

  getRevision = () => this.revision;
  snapshot(): [string, Draft][] {
    return [...this.entries].map(([key, { busy, ...rest }]) => [key, rest]);
  }
  restore(entries: [string, Draft][]) {
    for (const [key, draft] of entries) {
      if (!this.entries.has(key))
        this.write(key, {
          ...draft,
          busy: undefined,
          error: draft.attempt
            ? "Restored uncertain delivery. Check this chat before retrying."
            : undefined,
        });
    }
  }
  list() {
    return Array.from(this.entries, ([key, draft]) => {
      const [hostId, agentId] = JSON.parse(key);
      return { key, panel: { hostId, agentId }, draft };
    });
  }

  hiddenIdleKeys(visible: ReadonlySet<string>) {
    return [...this.entries.keys()].filter(
      (key) => !visible.has(key) && !this.get(key).busy,
    );
  }

  private write(key: string, draft: Draft) {
    if (!draft.text && !hasAttachments(draft) && !draft.busy && !draft.error)
      this.entries.delete(key);
    else {
      if (!this.entries.has(key) && this.entries.size >= MAX_DRAFTS)
        throw new Error("Discard an unused compact draft first.");
      this.entries.set(key, draft);
    }
    this.listeners.get(key)?.forEach((listener) => listener());
    this.revision++;
    this.inventoryListeners.forEach((listener) => listener());
  }

  setText(key: string, text: string) {
    const draft = this.get(key);
    if ((draft.busy && draft.busy !== "reading") || draft.text === text) return;
    if (text.length > MAX_TEXT_LENGTH)
      throw new Error("Compact messages allow up to 128 Ki characters.");
    if (
      draft.textFiles?.length &&
      composeDraftText(text, draft.textFiles).length > MAX_TEXT_LENGTH
    )
      throw new Error("The combined message exceeds 128 Ki characters.");
    this.write(key, { ...draft, text, error: undefined, attempt: undefined });
  }

  removeImage(key: string, index: number) {
    const draft = this.get(key);
    if (draft.busy) return;
    this.write(key, {
      ...draft,
      images: draft.images.filter((_, i) => i !== index),
      error: undefined,
      attempt: undefined,
    });
  }

  removeTextFile(key: string, index: number) {
    const draft = this.get(key);
    if (draft.busy || !draft.textFiles?.[index]) return;
    const next = draft.textFiles.filter((_, i) => i !== index);
    this.write(key, {
      ...draft,
      textFiles: next.length ? next : undefined,
      error: undefined,
      attempt: undefined,
    });
  }

  removeAttachment(key: string, index: number) {
    const draft = this.get(key);
    if (draft.busy || !draft.attachments?.[index]) return;
    this.write(key, {
      ...draft,
      attachments: draft.attachments.filter((_, i) => i !== index),
      error: undefined,
      attempt: undefined,
    });
  }

  // Claim the empty composer before withdrawing anything from the daemon.
  // The reservation survives board switches and closes the edit/withdraw race.
  async restoreQueued(
    key: string,
    withdraw: () => Promise<Pick<Draft, "text" | "attachments">>,
  ) {
    const previous = this.get(key);
    if (previous.busy || previous.text || hasAttachments(previous))
      throw new Error(
        "Finish or discard the current draft before withdrawing.",
      );
    const pending: Withdrawal = { owner: this, locked: false };
    this.withdrawals.set(key, pending);
    this.write(key, { ...previous, busy: "withdrawing" });
    let restored;
    try {
      restored = await withdraw();
    } catch (error) {
      pending.owner.withdrawals.delete(key);
      pending.owner.write(key, pending.owner === this ? previous : empty);
      throw error;
    }
    const result = { ...empty, ...restored };
    if (pending.locked) pending.result = result;
    else {
      pending.owner.withdrawals.delete(key);
      pending.owner.write(key, result);
    }
  }

  discard(key: string) {
    if (!this.get(key).busy) this.write(key, empty);
  }

  canDetach(key: string) {
    const draft = this.get(key);
    return !draft.busy && !draft.text.trim() && !hasAttachments(draft);
  }

  // A settings write can outlive the event that checked the draft was empty.
  // Reserve its identity until Paseo accepts or refuses that layout revision.
  async detach(key: string, save: () => Promise<boolean>): Promise<boolean> {
    if (!this.canDetach(key)) return false;
    this.detaching.add(key);
    try {
      this.listeners.get(key)?.forEach((listener) => listener());
      const accepted = await save();
      if (accepted) this.entries.delete(key);
      return accepted;
    } finally {
      this.detaching.delete(key);
      this.listeners.get(key)?.forEach((listener) => listener());
    }
  }

  async paste(
    key: string,
    files: readonly File[],
    prepare: (file: File) => Promise<Attachment>,
  ) {
    const draft = this.get(key);
    if (draft.busy === "reading")
      throw new Error(
        "Wait for the current paste to finish, then paste again.",
      );
    if (draft.busy || !files.length) return;
    if (
      draft.images.length +
        (draft.textFiles?.length ?? 0) +
        (draft.attachments?.length ?? 0) +
        files.length >
      MAX_FILES
    )
      throw new Error("Attach up to four images per chat.");
    if (files.some((f) => f.size > MAX_IMAGE_BYTES))
      throw new Error("Attach images up to 8 MiB each.");
    const bytes = files.reduce((sum, file) => sum + file.size, 0);
    const checkBudget = (additional: number) => {
      let used = this.reserved + additional;
      for (const entry of this.entries.values())
        for (const image of entry.images) used += image.file.size;
      if (used > BOARD_IMAGE_BYTES)
        throw new Error(
          "Compact drafts can hold 16 MiB of images across the board.",
        );
    };
    checkBudget(bytes);
    this.write(key, { ...draft, busy: "reading", error: undefined });
    let reservation = bytes;
    this.reserved += reservation;
    try {
      const images = [];
      for (const file of files) {
        const image = await prepare(file);
        // A clipboard format converted to PNG can be larger than its input.
        const delta = image.file.size - file.size;
        checkBudget(delta);
        this.reserved += delta;
        reservation += delta;
        images.push(image);
      }
      const current = this.get(key);
      this.write(key, {
        ...current,
        images: [...current.images, ...images],
        busy: undefined,
        attempt: undefined,
      });
    } catch (error) {
      this.write(key, {
        ...this.get(key),
        busy: undefined,
        error: error instanceof Error ? error.message : "Image unavailable.",
      });
    } finally {
      this.reserved -= reservation;
    }
  }

  async pasteFiles(
    key: string,
    batch: { images?: readonly File[]; textFiles?: readonly File[] },
    prepare: {
      image: (file: File) => Promise<Attachment>;
      text: (file: File) => Promise<TextAttachment>;
    },
  ) {
    const imageFiles = batch.images ?? [];
    const textFiles = batch.textFiles ?? [];
    const totalIncoming = imageFiles.length + textFiles.length;
    const draft = this.get(key);
    if (draft.busy === "reading")
      throw new Error(
        "Wait for the current paste to finish, then paste again.",
      );
    if (draft.busy || !totalIncoming) return;
    if (
      draft.images.length +
        (draft.textFiles?.length ?? 0) +
        (draft.attachments?.length ?? 0) +
        totalIncoming >
      MAX_FILES
    )
      throw new Error("Attach up to four files per chat.");
    if (imageFiles.some((f) => f.size > MAX_IMAGE_BYTES))
      throw new Error("Attach images up to 8 MiB each.");
    if (textFiles.some((f) => f.size === 0 || f.size > MAX_TEXT_FILE_BYTES))
      throw new Error("Attach a non-empty UTF-8 text file of up to 128 KiB.");
    const imageBytes = imageFiles.reduce((sum, file) => sum + file.size, 0);
    const checkBudget = (additional: number) => {
      if (additional <= 0) return;
      let used = this.reserved + additional;
      for (const entry of this.entries.values())
        for (const image of entry.images) used += image.file.size;
      if (used > BOARD_IMAGE_BYTES)
        throw new Error(
          "Compact drafts can hold 16 MiB of images across the board.",
        );
    };
    checkBudget(imageBytes);
    this.write(key, { ...draft, busy: "reading", error: undefined });
    let reservation = imageBytes;
    this.reserved += reservation;
    try {
      const preparedImages: Attachment[] = [];
      for (const file of imageFiles) {
        const image = await prepare.image(file);
        const delta = image.file.size - file.size;
        checkBudget(delta);
        this.reserved += delta;
        reservation += delta;
        preparedImages.push(image);
      }
      const preparedTexts: TextAttachment[] = [];
      for (const file of textFiles) {
        preparedTexts.push(await prepare.text(file));
      }
      const current = this.get(key);
      const nextTextFiles = [...(current.textFiles ?? []), ...preparedTexts];
      if (
        nextTextFiles.length &&
        composeDraftText(current.text, nextTextFiles).length > MAX_TEXT_LENGTH
      ) {
        throw new Error("The combined message exceeds 128 Ki characters.");
      }
      this.write(key, {
        ...current,
        images: [...current.images, ...preparedImages],
        textFiles: nextTextFiles.length ? nextTextFiles : undefined,
        busy: undefined,
        attempt: undefined,
      });
    } catch (error) {
      this.write(key, {
        ...this.get(key),
        busy: undefined,
        error:
          error instanceof Error ? error.message : "Attachment unavailable.",
      });
    } finally {
      this.reserved -= reservation;
    }
  }

  async send(
    key: string,
    behavior: Delivery,
    deliver: (draft: Draft, attempt: SendAttempt) => Promise<void>,
  ) {
    const draft = this.get(key);
    if (draft.busy || (!draft.text.trim() && !hasAttachments(draft))) return;
    if (!draft.attempt && typeof globalThis.crypto?.randomUUID !== "function") {
      this.write(key, {
        ...draft,
        error:
          "Compact sending requires HTTPS or localhost. Your draft is still here.",
      });
      return;
    }
    // Paseo checks delivery options as well as content when deduplicating a request.
    const attempt = draft.attempt ?? {
      messageId: globalThis.crypto.randomUUID(),
      activeTurnBehavior: behavior,
    };
    this.write(key, {
      ...draft,
      busy: "sending",
      attempt,
      error: undefined,
    });
    try {
      await bounded(deliver(draft, attempt), 30000);
      this.write(key, empty);
    } catch (error) {
      this.write(key, {
        ...draft,
        attempt: error instanceof AttachmentReadError ? draft.attempt : attempt,
        error:
          error instanceof AttachmentReadError
            ? "Failed · " + error.message
            : "Delivery unconfirmed. Check this chat before retrying.",
      });
    }
  }
}
