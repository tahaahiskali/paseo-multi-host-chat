import { MAX_IMAGE_BYTES, type Attachment } from "./images.ts";

const MAX_FILES = 4;
export const BOARD_IMAGE_BYTES = 16 * 1024 * 1024;
const MAX_DRAFTS = 20;
export const MAX_TEXT_LENGTH = 128 * 1024;
export type Draft = Readonly<{
  text: string;
  images: readonly Attachment[];
  busy?: "reading" | "sending" | "layout";
  error?: string;
  messageId?: string;
}>;
const empty: Draft = Object.freeze({ text: "", images: Object.freeze([]) });
const changingLayout: Draft = Object.freeze({ ...empty, busy: "layout" });
export class AttachmentReadError extends Error {}

export type Delivery = "steer" | "queue";

export function compactBehavior(
  modifier: boolean,
  provider?: string,
): Delivery {
  // Querying turn status before dispatch races the next turn on ACP hosts.
  return modifier || provider === "antigravity" ? "queue" : "steer";
}

export class DraftStore {
  private entries = new Map<string, Draft>();
  private listeners = new Map<string, Set<() => void>>();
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

  hiddenIdleKeys(visible: ReadonlySet<string>) {
    return [...this.entries.keys()].filter(
      (key) => !visible.has(key) && !this.get(key).busy,
    );
  }

  private write(key: string, draft: Draft) {
    const previous = this.entries.get(key);
    if (!draft.text && !draft.images.length && !draft.busy && !draft.error)
      this.entries.delete(key);
    else {
      if (!this.entries.has(key) && this.entries.size >= MAX_DRAFTS)
        throw new Error("Discard an unused compact draft first.");
      this.entries.set(key, draft);
    }
    this.listeners.get(key)?.forEach((listener) => listener());
    if (!!previous !== this.entries.has(key) || previous?.busy !== draft.busy)
      this.inventoryListeners.forEach((listener) => listener());
  }

  setText(key: string, text: string) {
    const draft = this.get(key);
    if (
      draft.busy === "sending" ||
      draft.busy === "layout" ||
      draft.text === text
    )
      return;
    if (text.length > MAX_TEXT_LENGTH)
      throw new Error("Compact messages allow up to 128 Ki characters.");
    this.write(key, { ...draft, text, error: undefined, messageId: undefined });
  }

  removeImage(key: string, index: number) {
    const draft = this.get(key);
    if (draft.busy) return;
    this.write(key, {
      ...draft,
      images: draft.images.filter((_, i) => i !== index),
      error: undefined,
      messageId: undefined,
    });
  }

  discard(key: string) {
    if (!this.get(key).busy) this.write(key, empty);
  }

  canDetach(key: string) {
    const draft = this.get(key);
    return !draft.busy && !draft.text.trim() && draft.images.length === 0;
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
    if (draft.images.length + files.length > MAX_FILES)
      throw new Error("Attach up to four images per chat.");
    if (files.some((f) => f.size > MAX_IMAGE_BYTES))
      throw new Error("Attach images up to 8 MiB each.");
    const bytes = files.reduce((sum, file) => sum + file.size, 0);
    let used = this.reserved;
    for (const entry of this.entries.values())
      for (const image of entry.images) used += image.file.size;
    if (used + bytes > BOARD_IMAGE_BYTES)
      throw new Error(
        "Compact drafts can hold 16 MiB of images across the board.",
      );
    this.write(key, { ...draft, busy: "reading", error: undefined });
    this.reserved += bytes;
    try {
      const images = [];
      for (const file of files) images.push(await prepare(file));
      const current = this.get(key);
      this.write(key, {
        ...current,
        images: [...current.images, ...images],
        busy: undefined,
        messageId: undefined,
      });
    } catch (error) {
      this.write(key, {
        ...this.get(key),
        busy: undefined,
        error: error instanceof Error ? error.message : "Image unavailable.",
      });
    } finally {
      this.reserved -= bytes;
    }
  }

  async send(
    key: string,
    deliver: (draft: Draft, id: string) => Promise<void>,
  ) {
    const draft = this.get(key);
    if (draft.busy || (!draft.text.trim() && !draft.images.length)) return;
    const id = draft.messageId ?? globalThis.crypto.randomUUID();
    this.write(key, {
      ...draft,
      busy: "sending",
      messageId: id,
      error: undefined,
    });
    try {
      await deliver(draft, id);
      this.write(key, empty);
    } catch (error) {
      this.write(key, {
        ...draft,
        messageId: id,
        error:
          error instanceof AttachmentReadError
            ? error.message
            : "Delivery unconfirmed. Check this chat before retrying.",
      });
    }
  }
}
