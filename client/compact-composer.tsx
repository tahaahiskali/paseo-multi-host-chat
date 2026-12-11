import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { View, Text } from "react-native";
import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import { prepareAttachment } from "./images";
import { compactBehavior, DraftStore, MAX_TEXT_LENGTH } from "./drafts";
import { deliver } from "./delivery";
import { panelKey } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";

export function CompactComposer({
  agent,
  provider,
  theme,
  label,
  store,
}: {
  agent: AgentRef;
  provider: string;
  theme: Theme;
  label: string;
  store: DraftStore;
}) {
  const key = panelKey({ hostId: agent.hostId, agentId: agent.id });
  const subscribe = useCallback(
    (notify: () => void) => store.subscribe(key, notify),
    [store, key],
  );
  const snapshot = useCallback(() => store.get(key), [store, key]);
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [issue, setIssue] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = "32px";
      field.style.height =
        Math.min(82, Math.max(32, field.scrollHeight)) + "px";
    }
  }, [draft.text]);

  async function paste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = Array.from(event.clipboardData.items)
      .filter((item) => item.kind === "file" && item.type.startsWith("image/"))
      .map((item) => item.getAsFile())
      .filter((file): file is File => file !== null);
    if (!files.length) return;
    event.preventDefault();
    event.stopPropagation();
    setIssue("");
    try {
      const field = event.currentTarget;
      const text = event.clipboardData.getData("text/plain");
      if (text && !store.get(key).busy) {
        const start = field.selectionStart;
        store.setText(
          key,
          field.value.slice(0, start) +
            text +
            field.value.slice(field.selectionEnd),
        );
        const caret = start + text.length;
        requestAnimationFrame(() => {
          if (field === document.activeElement)
            field.setSelectionRange(caret, caret);
        });
      }
      await store.paste(key, files, prepareAttachment);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "Paste failed.");
    }
  }

  async function send(modifier: boolean) {
    setIssue("");
    try {
      await store.send(
        key,
        compactBehavior(modifier, provider),
        (submitted, attempt) =>
          deliver(getPaseoClient, agent, submitted, attempt),
      );
    } catch {
      setIssue(
        "Could not prepare the message. Check the connection and try again.",
      );
    }
  }

  function keyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) void send(event.metaKey || event.ctrlKey);
  }

  const colors = surfaceColors(theme);
  return (
    <View
      style={{
        gap: 4,
        padding: 5,
        borderTopWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      {draft.images.length > 0 && (
        <View style={{ flexDirection: "row", gap: 5, flexWrap: "wrap" }}>
          {draft.images.map((image, index) => (
            <View
              key={index}
              style={{ flexDirection: "row", alignItems: "center" }}
            >
              <img
                alt="Pasted image"
                src={image.preview}
                width={34}
                height={34}
                style={{ objectFit: "contain" }}
              />
              <Button
                label="×"
                accessibilityLabel="Remove image"
                theme={theme}
                disabled={!!draft.busy}
                action={() => store.removeImage(key, index)}
              />
            </View>
          ))}
        </View>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <textarea
          ref={input}
          aria-label={`Compact message: ${label}`}
          placeholder="Message…"
          rows={1}
          value={draft.text}
          maxLength={MAX_TEXT_LENGTH}
          disabled={draft.busy === "sending" || draft.busy === "layout"}
          onPaste={paste}
          onKeyDown={keyDown}
          onChange={(event) => {
            try {
              store.setText(key, event.target.value);
              setIssue("");
            } catch (e) {
              setIssue(
                e instanceof Error ? e.message : "Cannot update this draft.",
              );
            }
          }}
          style={{
            flex: 1,
            minWidth: 0,
            boxSizing: "border-box",
            resize: "none",
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            padding: "6px 8px",
            lineHeight: "18px",
            height: 32,
            fontFamily: "inherit",
            fontSize: 13,
            background: colors.surface2,
            color: colors.foreground,
          }}
        />
        <Button
          label={draft.busy ? "…" : "↑"}
          accessibilityLabel={`Send to ${label}`}
          theme={theme}
          disabled={
            !!draft.busy || (!draft.text.trim() && !draft.images.length)
          }
          action={() => void send(false)}
        />
      </View>
      {!!(issue || draft.error) && (
        <Text style={{ color: colors.statusDanger, fontSize: 11 }}>
          {issue || draft.error}
        </Text>
      )}
    </View>
  );
}
