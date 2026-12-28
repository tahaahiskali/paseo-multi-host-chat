import { useRef, useEffect, type RefObject } from "react";
import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import type { DraftStore } from "./drafts";
import { extractClipboardFiles, type ExtractedFiles } from "./text-files";
import {
  INITIAL_HISTORY_NAV,
  isCaretOnFirstLine,
  isCaretOnLastLine,
  stepHistoryUp,
  stepHistoryDown,
  type HistoryNavState,
  type PromptHistoryStore,
} from "./history";

// Register one pair of capture listeners per plugin instance. Only the
// originating card may consume a key, an interrupt, or clipboard data.
type Handlers = {
  key: (event: KeyboardEvent) => void;
  paste: (event: ClipboardEvent) => void;
};
const handlers = new Map<Element, Handlers>();
const onKey = (event: KeyboardEvent) => {
  if (!(event.target instanceof Element)) return;
  if (event.key === "Escape") {
    if (event.defaultPrevented) return;
    // A menu can be portaled outside the card while focus stays in its field.
    const overlays = document.querySelectorAll(
      'dialog[open], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [aria-modal="true"]',
    );
    for (const overlay of Array.from(overlays)) {
      if (
        !overlay.closest('[hidden], [aria-hidden="true"], [inert]') &&
        overlay.getClientRects().length &&
        getComputedStyle(overlay).visibility !== "hidden"
      ) return;
    }
  }
  const target = event.target;
  const field =
    event.key === "Escape"
      ? target
          .closest('[data-testid="mhc-card"]')
          ?.querySelector("textarea[data-compact-input]")
      : target;
  if (field) handlers.get(field)?.key(event);
};
const onPaste = (event: ClipboardEvent) => {
  const target =
    event.target instanceof Element ? event.target : document.activeElement;
  if (target) handlers.get(target)?.paste(event);
};
function register(field: HTMLTextAreaElement, events: Handlers) {
  if (!handlers.size) {
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("paste", onPaste, true);
  }
  handlers.set(field, events);
  return () => {
    handlers.delete(field);
    if (!handlers.size) {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("paste", onPaste, true);
    }
  };
}

interface ComposerInput {
  input: RefObject<HTMLTextAreaElement | null>;
  agent: AgentRef;
  key: string;
  historyStore: PromptHistoryStore;
  store: DraftStore;
  isRunningRef: RefObject<boolean>;
  historyNavRef: RefObject<HistoryNavState>;
  send: (modifier: boolean) => Promise<void>;
  handleInterrupt: () => Promise<void>;
  applyHistoryText: (
    field: HTMLTextAreaElement,
    text: string,
    nav: HistoryNavState,
    caret: "start" | "end",
  ) => void;
  handleNativePaste: (
    field: HTMLTextAreaElement,
    files: ExtractedFiles,
    text: string,
  ) => Promise<void>;
  setIssue: (message: string) => void;
}
export function useComposerInput({
  input,
  agent,
  key,
  historyStore,
  store,
  isRunningRef,
  historyNavRef,
  send,
  handleInterrupt,
  applyHistoryText,
  handleNativePaste,
  setIssue,
}: ComposerInput) {
  const sendRef = useRef(send);
  sendRef.current = send;
  const interruptRef = useRef(handleInterrupt);
  interruptRef.current = handleInterrupt;
  const applyHistoryRef = useRef(applyHistoryText);
  applyHistoryRef.current = applyHistoryText;
  const keyRef = useRef(key);
  keyRef.current = key;
  const agentRef = useRef(agent);
  agentRef.current = agent;

  const pasteRef = useRef(handleNativePaste);
  pasteRef.current = handleNativePaste;
  useEffect(() => {
    const element = input.current;
    if (!element) return;
    const onPaste = (event: ClipboardEvent) => {
      const files = extractClipboardFiles(event.clipboardData);
      const text = event.clipboardData?.getData("text/plain") ?? "";
      if (
        files.images.length ||
        files.textFiles.length ||
        files.unsupported.length
      ) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      void pasteRef
        .current(element, files, text)
        .catch((error) =>
          setIssue(error instanceof Error ? error.message : "Paste failed."),
        );
    };
    const onNativeKeyDown = (event: globalThis.KeyboardEvent) => {
      const field = input.current;
      if (!field) return;

      if (
        event.key === "Escape" &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.isComposing
      ) {
        if (event.target === field) {
          if (isRunningRef.current) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) void interruptRef.current();
            return;
          }
          if (historyNavRef.current.index !== -1) {
            event.preventDefault();
            event.stopImmediatePropagation();
            applyHistoryRef.current(
              field,
              historyNavRef.current.savedDraft,
              INITIAL_HISTORY_NAV,
              "end",
            );
          }
          return;
        }
        if (
          isRunningRef.current &&
          event.target instanceof Node
        ) {
          const cardRoot = field.closest('[data-testid="mhc-card"]');
          if (cardRoot && cardRoot.contains(event.target)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) void interruptRef.current();
          }
        }
        return;
      }

      if (event.target !== field) return;
      if (event.isComposing) return;

      if (
        (event.key === "ArrowUp" || event.key === "ArrowDown") &&
        !event.shiftKey &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        const currentKey = keyRef.current;
        if (store.get(currentKey).busy) return;
        if (event.key === "ArrowUp") {
          if (
            !isCaretOnFirstLine(
              field.value,
              field.selectionStart,
              field.selectionEnd,
            )
          )
            return;
          const items = historyStore.get(currentKey);
          const step = stepHistoryUp(items, historyNavRef.current, field.value);
          if (step) {
            event.preventDefault();
            event.stopImmediatePropagation();
            applyHistoryRef.current(
              field,
              step.nextText,
              step.nextNav,
              step.caret,
            );
            return;
          }
          if (!historyStore.isHydrated(currentKey)) {
            event.preventDefault();
            event.stopImmediatePropagation();
            const snapshotValue = field.value;
            const prevLen = items.length;
            const prevNav = historyNavRef.current;
            const activeAgent = agentRef.current;
            void historyStore
              .hydrate(
                currentKey,
                getPaseoClient,
                activeAgent.hostId,
                activeAgent.id,
              )
              .then((hydrated) => {
                if (
                  input.current !== field ||
                  document.activeElement !== field ||
                  keyRef.current !== currentKey ||
                  field.value !== snapshotValue ||
                  store.get(currentKey).busy ||
                  !hydrated.length
                )
                  return;
                const adjustedNav =
                  prevNav.index === -1
                    ? prevNav
                    : {
                        index: prevNav.index + (hydrated.length - prevLen),
                        savedDraft: prevNav.savedDraft,
                      };
                const hydratedStep = stepHistoryUp(
                  hydrated,
                  adjustedNav,
                  snapshotValue,
                );
                if (hydratedStep) {
                  applyHistoryRef.current(
                    field,
                    hydratedStep.nextText,
                    hydratedStep.nextNav,
                    hydratedStep.caret,
                  );
                }
              });
          }
          return;
        }
        if (historyNavRef.current.index === -1) return;
        if (
          !isCaretOnLastLine(
            field.value,
            field.selectionStart,
            field.selectionEnd,
          )
        )
          return;
        const step = stepHistoryDown(
          historyStore.get(currentKey),
          historyNavRef.current,
        );
        if (step) {
          event.preventDefault();
          event.stopImmediatePropagation();
          applyHistoryRef.current(
            field,
            step.nextText,
            step.nextNav,
            step.caret,
          );
        }
        return;
      }

      if (
        event.key !== "Enter" &&
        event.code !== "Enter" &&
        event.code !== "NumpadEnter"
      )
        return;
      if (event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void sendRef.current(event.metaKey || event.ctrlKey);
    };
    return register(element, { key: onNativeKeyDown, paste: onPaste });
  }, [input, historyStore, store, historyNavRef, isRunningRef, setIssue]);
}
