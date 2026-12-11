import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
} from "react";
import { View, Text } from "react-native";
import { getPaseoClient, type AgentRef } from "@getpaseo/plugin/client";
import { prepareAttachment } from "./images";
import {
  compactBehavior,
  DraftStore,
  isAntigravityProvider,
  MAX_TEXT_LENGTH,
} from "./drafts";
import { deliver } from "./delivery";
import { DEFAULT_FONT_SCALE, panelKey } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";
import {
  EMPTY_QUEUE_VIEW,
  previewQueueItem,
  promoteQueuedMessage,
  subscribeAgentQueue,
  withdrawQueuedMessage,
  type AgentQueueView,
} from "./queue";

const NOTICE_MS = 2500;

export function CompactComposer({
  agent,
  provider,
  theme,
  label,
  store,
  fontScale = DEFAULT_FONT_SCALE,
}: {
  agent: AgentRef;
  provider: string;
  theme: Theme;
  label: string;
  store: DraftStore;
  fontScale?: number;
}) {
  const key = panelKey({ hostId: agent.hostId, agentId: agent.id });
  const subscribe = useCallback(
    (notify: () => void) => store.subscribe(key, notify),
    [store, key],
  );
  const snapshot = useCallback(() => store.get(key), [store, key]);
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);
  const [issue, setIssue] = useState("");
  const [notice, setNotice] = useState("");
  const [queue, setQueue] = useState<AgentQueueView>(EMPTY_QUEUE_VIEW);
  const [queueBusyId, setQueueBusyId] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const antigravity = isAntigravityProvider(provider);
  const scale = fontScale / 100;
  const fieldFontSize = Math.round(13 * scale);
  const fieldLineHeight = Math.round(18 * scale);
  const minFieldHeight = Math.round(32 * scale);
  const maxFieldHeight = Math.round(88 * scale);

  const flashNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => {
      setNotice("");
      noticeTimer.current = null;
    }, NOTICE_MS);
  }, []);

  useEffect(
    () => () => {
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    },
    [],
  );

  useEffect(() => {
    setQueue(EMPTY_QUEUE_VIEW);
    return subscribeAgentQueue(
      getPaseoClient,
      agent.hostId,
      agent.id,
      setQueue,
    );
  }, [agent.hostId, agent.id]);

  useLayoutEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = `${minFieldHeight}px`;
      field.style.height =
        Math.min(maxFieldHeight, Math.max(minFieldHeight, field.scrollHeight)) +
        "px";
    }
  }, [draft.text, minFieldHeight, maxFieldHeight]);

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

  const send = useCallback(
    async (modifier: boolean) => {
      setIssue("");
      setNotice("");
      const behavior = compactBehavior(modifier, provider);
      const hadContent =
        Boolean(store.get(key).text.trim()) || store.get(key).images.length > 0;
      if (!hadContent) return;
      try {
        await store.send(key, behavior, (submitted, attempt) =>
          deliver(getPaseoClient, agent, submitted, attempt),
        );
        const after = store.get(key);
        if (!after.error && !after.busy && !after.text && !after.images.length) {
          flashNotice(behavior === "queue" ? "Queued" : "Sent");
        }
      } catch {
        setIssue(
          "Could not prepare the message. Check the connection and try again.",
        );
      }
    },
    [agent, flashNotice, key, provider, store],
  );

  const sendRef = useRef(send);
  sendRef.current = send;

  // Capture-phase keydown on window ensures Cmd+Enter / Ctrl+Enter reaches
  // CompactComposer before desktop global keybinding listeners can swallow it.
  useEffect(() => {
    const onNativeKeyDown = (event: globalThis.KeyboardEvent) => {
      const field = input.current;
      if (!field || event.target !== field) return;
      if (
        event.key !== "Enter" &&
        event.code !== "Enter" &&
        event.code !== "NumpadEnter"
      )
        return;
      if (event.shiftKey || event.altKey || event.isComposing) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void sendRef.current(event.metaKey || event.ctrlKey);
    };
    window.addEventListener("keydown", onNativeKeyDown, { capture: true });
    return () =>
      window.removeEventListener("keydown", onNativeKeyDown, { capture: true });
  }, []);

  async function handleWithdraw(messageId: string) {
    if (queueBusyId) return;
    setQueueBusyId(messageId);
    setIssue("");
    try {
      const result = await withdrawQueuedMessage(
        getPaseoClient,
        agent.hostId,
        agent.id,
        messageId,
      );
      if (result.withdrawn) {
        const current = store.get(key);
        if (result.text && !current.text.trim() && !current.busy) {
          store.setText(key, result.text);
        }
        flashNotice("Removed from queue");
      } else if (result.reason) {
        setIssue(result.reason);
      }
    } catch {
      setIssue("Could not remove the queued message.");
    } finally {
      setQueueBusyId("");
    }
  }

  async function handlePromote(messageId: string) {
    if (queueBusyId) return;
    setQueueBusyId(messageId);
    setIssue("");
    try {
      const result = await promoteQueuedMessage(
        getPaseoClient,
        agent.hostId,
        agent.id,
        messageId,
      );
      if (result.promoted) flashNotice("Sending now");
      else if (result.reason) setIssue(result.reason);
    } catch {
      setIssue("Could not send the queued message now.");
    } finally {
      setQueueBusyId("");
    }
  }

  const colors = surfaceColors(theme);
  const canSend =
    !draft.busy && (Boolean(draft.text.trim()) || draft.images.length > 0);
  const metaFontSize = Math.max(10, Math.round(11 * scale));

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
      {queue.items.length > 0 && (
        <View
          accessibilityLabel={`Queued messages for ${label}`}
          style={{
            gap: 3,
            padding: 5,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface2,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
            }}
          >
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 3,
                backgroundColor: colors.statusWarning,
              }}
            />
            <Text
              style={{
                fontSize: metaFontSize,
                fontWeight: "600",
                color: colors.foreground,
              }}
            >
              Queued ({queue.items.length}){queue.held ? " · held" : ""}
            </Text>
          </View>
          {queue.items.map((item) => {
            const dispatching = item.state === "dispatching";
            const busyItem = queueBusyId === item.id;
            return (
              <View
                key={item.id}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                }}
              >
                <Text
                  numberOfLines={1}
                  style={{
                    flex: 1,
                    fontSize: metaFontSize,
                    color: colors.foregroundMuted,
                  }}
                >
                  {previewQueueItem(item)}
                </Text>
                {dispatching ? (
                  <Text
                    style={{
                      fontSize: Math.max(9, metaFontSize - 1),
                      color: colors.accent,
                    }}
                  >
                    Sending…
                  </Text>
                ) : (
                  <>
                    {!antigravity && (
                      <Button
                        label="Now"
                        accessibilityLabel="Send queued message now"
                        theme={theme}
                        disabled={busyItem}
                        action={() => void handlePromote(item.id)}
                      />
                    )}
                    <Button
                      label="×"
                      accessibilityLabel="Remove queued message"
                      theme={theme}
                      disabled={busyItem}
                      action={() => void handleWithdraw(item.id)}
                    />
                  </>
                )}
              </View>
            );
          })}
        </View>
      )}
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
          placeholder={
            antigravity
              ? "Queue message… (Enter / ⌘↵)"
              : "Message… (Enter · ⌘↵ queue)"
          }
          rows={1}
          value={draft.text}
          maxLength={MAX_TEXT_LENGTH}
          disabled={draft.busy === "sending" || draft.busy === "layout"}
          onPaste={paste}
          onChange={(event) => {
            try {
              store.setText(key, event.target.value);
              setIssue("");
              if (notice) setNotice("");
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
            lineHeight: `${fieldLineHeight}px`,
            height: minFieldHeight,
            fontFamily: "inherit",
            fontSize: fieldFontSize,
            background: colors.surface2,
            color: colors.foreground,
          }}
        />
        {!antigravity && (
          <Button
            label="Q"
            accessibilityLabel={`Queue to ${label}`}
            theme={theme}
            disabled={!canSend}
            action={() => void send(true)}
          />
        )}
        <Button
          label={draft.busy ? "…" : antigravity ? "Queue" : "↑"}
          accessibilityLabel={
            antigravity ? `Queue to ${label}` : `Send to ${label}`
          }
          theme={theme}
          disabled={!canSend}
          action={() => void send(false)}
        />
      </View>
      {!!(issue || draft.error || queue.error) && (
        <Text style={{ color: colors.statusDanger, fontSize: metaFontSize }}>
          {issue || draft.error || queue.error}
        </Text>
      )}
      {!!notice && !(issue || draft.error) && (
        <Text style={{ color: colors.statusSuccess, fontSize: metaFontSize }}>
          {notice}
        </Text>
      )}
    </View>
  );
}
