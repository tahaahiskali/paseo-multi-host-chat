import { useCopy } from "./locales/language";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type DragEvent,
} from "react";
import { View, Text } from "react-native";
import {
  getPaseoClient,
  useAgent,
  type AgentRef,
} from "@getpaseo/plugin/client";
import {
  prepareAttachment,
  readClipboardApiImages,
} from "./images";
import {
  COMPACT_FILE_ACCEPT,
  classifyFiles,
  extractClipboardFiles,
  formatFileSize,
  isClipboardFileNameList,
  prepareTextAttachment,
  type ExtractedFiles,
} from "./text-files";
import {
  compactBehavior,
  DraftStore,
  hasAttachments,
  hasBinaryAttachments,
  MAX_TEXT_LENGTH,
} from "./drafts";
import { useComposerInput } from "./composer-input";
import { deliver } from "./delivery";
import { matchesRequest } from "./collaboration";
import {
  INITIAL_HISTORY_NAV,
  PromptHistoryStore,
  type HistoryNavState,
} from "./history";
import { DEFAULT_FONT_SCALE, panelKey } from "./layout";
import { Button, surfaceColors, type Theme } from "./controls";
import {
  EMPTY_QUEUE_VIEW,
  interruptAgent,
  previewQueueItem,
  promoteQueuedMessage,
  refreshAgentQueue,
  subscribeAgentQueue,
  withdrawQueuedMessage,
  type AgentQueueView,
} from "./queue";

const NOTICE_MS = 2500;
const QUEUE_ISSUE_MS = 4000;

export function CompactComposer({
  agent,
  theme,
  label,
  store,
  historyStore,
  fontScale = DEFAULT_FONT_SCALE,
}: {
  agent: AgentRef;
  theme: Theme;
  label: string;
  store: DraftStore;
  historyStore: PromptHistoryStore;
  fontScale?: number;
}) {
  const tr = useCopy();
  const key = panelKey({ hostId: agent.hostId, agentId: agent.id });
  const subscribe = useCallback(
    (notify: () => void) => store.subscribe(key, notify),
    [store, key],
  );
  const snapshot = useCallback(() => store.get(key), [store, key]);
  const draft = useSyncExternalStore(subscribe, snapshot, snapshot);
  const historyNavRef = useRef<HistoryNavState>(INITIAL_HISTORY_NAV);
  // Browsing history is a preview. Only an edit or an explicit send commits
  // the recalled text, so returning to the draft retains its receipt identity.
  const [preview, setPreview] = useState<{
    base: typeof draft;
    text: string;
  } | null>(null);
  const recalled = preview?.base === draft ? preview.text : undefined;
  const displayText = recalled ?? draft.text;
  useEffect(() => {
    if (preview && preview.base !== draft) {
      historyNavRef.current = INITIAL_HISTORY_NAV;
      setPreview(null);
    }
  }, [draft, preview]);
  const status = useAgent(agent, (a) => a.status);
  const isRunning = status === "running";
  const [issue, setIssue] = useState("");
  const [queueIssue, setQueueIssue] = useState<{
    messageId: string;
    text: string;
  } | null>(null);
  const [receipt, setReceipt] = useState("");
  const [notice, setNotice] = useState("");
  const [stopping, setStopping] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [queue, setQueue] = useState<AgentQueueView>(EMPTY_QUEUE_VIEW);
  const [queueBusyId, setQueueBusyId] = useState("");
  const input = useRef<HTMLTextAreaElement>(null);
  const pendingCaret = useRef<number | null>(null);
  useLayoutEffect(() => {
    const pos = pendingCaret.current;
    pendingCaret.current = null;
    if (pos !== null && input.current === document.activeElement)
      input.current?.setSelectionRange(pos, pos);
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueIssueTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const keyRef = useRef(key);
  keyRef.current = key;
  const stoppingRef = useRef(false);
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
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

  const clearQueueIssue = useCallback(() => {
    if (queueIssueTimer.current) {
      clearTimeout(queueIssueTimer.current);
      queueIssueTimer.current = null;
    }
    setQueueIssue(null);
  }, []);

  const showQueueIssue = useCallback((messageId: string, text: string) => {
    if (queueIssueTimer.current) clearTimeout(queueIssueTimer.current);
    setQueueIssue({ messageId, text });
    queueIssueTimer.current = setTimeout(() => {
      setQueueIssue(null);
      queueIssueTimer.current = null;
    }, QUEUE_ISSUE_MS);
  }, []);

  const resyncQueue = useCallback(async () => {
    const seq = ++queueSeqRef.current;
    const fresh = await refreshAgentQueue(
      getPaseoClient,
      agent.hostId,
      agent.id,
    );
    if (!fresh || queueSeqRef.current !== seq) return null;
    setQueue(fresh);
    return fresh;
  }, [agent.hostId, agent.id]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      queueSeqRef.current += 1;
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
      if (queueIssueTimer.current) clearTimeout(queueIssueTimer.current);
    };
  }, []);

  useEffect(() => {
    queueSeqRef.current += 1;
    setQueue(EMPTY_QUEUE_VIEW);
    clearQueueIssue();
    historyNavRef.current = INITIAL_HISTORY_NAV;
    setPreview(null);
    return subscribeAgentQueue(
      getPaseoClient,
      agent.hostId,
      agent.id,
      (next) => {
        queueSeqRef.current += 1;
        setQueue(next);
        setQueueIssue((prev) => {
          if (!prev) return null;
          if (!next.items.some((item) => item.id === prev.messageId)) {
            if (queueIssueTimer.current) {
              clearTimeout(queueIssueTimer.current);
              queueIssueTimer.current = null;
            }
            return null;
          }
          return prev;
        });
      },
    );
  }, [agent.hostId, agent.id, clearQueueIssue]);

  useEffect(() => {
    if (!receipt || queue.items.some((item) => item.id === receipt)) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function check(remaining: number) {
      try {
        const timeline = await getPaseoClient(agent.hostId)
          .agents.ref(agent.id)
          .timeline.refetch({ direction: "tail", limit: 40 });
        if (!active) return;
        const found = timeline.entries.some((entry) =>
          matchesRequest(entry, receipt),
        );
        if (found) {
          setReceipt("");
          flashNotice("Delivered");
          return;
        }
      } catch {
        /* The accepted send must never be retried by the receipt check. */
      }
      if (active && remaining > 0)
        timer = setTimeout(() => void check(remaining - 1), 1200);
    }
    timer = setTimeout(() => void check(1), 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [receipt, agent.hostId, agent.id, queue.items, flashNotice]);

  useLayoutEffect(() => {
    const field = input.current;
    if (field) {
      field.style.height = `${minFieldHeight}px`;
      field.style.height =
        Math.min(maxFieldHeight, Math.max(minFieldHeight, field.scrollHeight)) +
        "px";
    }
  }, [displayText, minFieldHeight, maxFieldHeight]);

  const attachFiles = useCallback(
    async (batch: ExtractedFiles) => {
      if (batch.unsupported.length > 0) {
        setIssue(
          "Choose an image up to 8 MiB or a UTF-8 text file up to 128 KiB.",
        );
        return;
      }
      if (!batch.images.length && !batch.textFiles.length) return;
      setIssue("");
      try {
        if (
          recalled !== undefined &&
          historyNavRef.current.index !== -1 &&
          store.get(key) === preview?.base
        ) {
          store.setText(key, recalled);
          historyNavRef.current = INITIAL_HISTORY_NAV;
          setPreview(null);
        }
        await store.pasteFiles(
          key,
          { images: batch.images, textFiles: batch.textFiles },
          { image: prepareAttachment, text: prepareTextAttachment },
        );
      } catch (error) {
        setIssue(error instanceof Error ? error.message : "Paste failed.");
      }
    },
    [key, store, recalled, preview],
  );

  const handleNativePaste = useCallback(
    async (
      field: HTMLTextAreaElement,
      files: ExtractedFiles,
      text: string,
    ) => {
      const accepted = [...files.images, ...files.textFiles];
      if (!accepted.length && !files.unsupported.length) {
        // Some WebView / Electron environments strip image blobs from ClipboardEvent.clipboardData
        // while keeping them readable via navigator.clipboard.read().
        if (!text) {
          const beforeRead = store.get(key);
          const fromApi = await readClipboardApiImages();
          if (input.current !== field || store.get(key) !== beforeRead) return;
          if (fromApi.length) {
            await attachFiles({
              images: fromApi,
              textFiles: [],
              unsupported: [],
            });
          }
        }
        return;
      }
      setIssue("");
      if (files.unsupported.length > 0) {
        setIssue(
          "Choose an image up to 8 MiB or a UTF-8 text file up to 128 KiB.",
        );
        return;
      }
      if (
        text &&
        !store.get(key).busy &&
        !isClipboardFileNameList(text, accepted)
      ) {
        historyNavRef.current = INITIAL_HISTORY_NAV;
        const start = field.selectionStart;
        store.setText(
          key,
          field.value.slice(0, start) +
            text +
            field.value.slice(field.selectionEnd),
        );
        setPreview(null);
        pendingCaret.current = start + text.length;
      }
      await attachFiles(files);
    },
    [attachFiles, key, store],
  );

  function handleFilePick(event: ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (picked.length) void attachFiles(classifyFiles(picked));
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer?.types?.includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    if (!dragging) setDragging(true);
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    )
      return;
    if (dragging) setDragging(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!dragging && !event.dataTransfer?.files?.length) return;
    event.preventDefault();
    event.stopPropagation();
    setDragging(false);
    const files = extractClipboardFiles(event.dataTransfer);
    if (
      files.images.length ||
      files.textFiles.length ||
      files.unsupported.length
    ) {
      void attachFiles(files);
    }
  }

  const send = useCallback(
    async (modifier: boolean) => {
      setIssue("");
      clearQueueIssue();
      setNotice("");
      if (store.get(key).busy) return;
      try {
        if (recalled !== undefined) {
          store.setText(key, recalled);
          setPreview(null);
          historyNavRef.current = INITIAL_HISTORY_NAV;
        }
        const before = store.get(key);
        if (!before.text.trim() && !hasAttachments(before)) return;
        const behavior =
          before.attempt?.activeTurnBehavior ??
          compactBehavior(modifier, hasBinaryAttachments(before));
        const sentText = before.text;
        const queuedWhileRunning =
          behavior === "queue" && (isRunningRef.current || queue.held);
        setReceipt("");
        let messageId = "";
        await store.send(key, behavior, (submitted, attempt) => {
          messageId = attempt.messageId;
          return deliver(getPaseoClient, agent, submitted, attempt);
        });
        const after = store.get(key);
        if (
          !after.error &&
          !after.busy &&
          !after.text &&
          !hasAttachments(after)
        ) {
          if (sentText.trim()) historyStore.record(key, sentText);
          historyNavRef.current = INITIAL_HISTORY_NAV;
          setReceipt(messageId);
          flashNotice(queuedWhileRunning ? "Queued" : "Accepted");
        }
      } catch {
        setIssue(
          "Could not prepare the message. Check the connection and try again.",
        );
      }
    },
    [agent, clearQueueIssue, flashNotice, historyStore, key, store, recalled, queue.held],
  );

  const handleInterrupt = useCallback(async () => {
    if (!isRunningRef.current || stoppingRef.current) return;
    stoppingRef.current = true;
    setStopping(true);
    setIssue("");
    clearQueueIssue();
    try {
      await interruptAgent(getPaseoClient, agent.hostId, agent.id);
      flashNotice("Stopped");
    } catch {
      setIssue("Could not stop the active turn.");
    } finally {
      stoppingRef.current = false;
      setStopping(false);
    }
  }, [agent.hostId, agent.id, clearQueueIssue, flashNotice]);

  const applyHistoryText = useCallback(
    (
      field: HTMLTextAreaElement,
      nextText: string,
      nextNav: HistoryNavState,
      caret: "start" | "end",
    ) => {
      try {
        if (nextText.length > MAX_TEXT_LENGTH) {
          setIssue("This message is too long for Compact.");
          return;
        }
        historyNavRef.current = nextNav;
        setPreview(
          nextNav.index === -1
            ? null
            : { base: store.get(key), text: nextText },
        );
        setIssue("");
        clearQueueIssue();
        setNotice("");
        if (field === document.activeElement)
          pendingCaret.current = caret === "start" ? 0 : nextText.length;
      } catch (e) {
        setIssue(e instanceof Error ? e.message : "Cannot update this draft.");
      }
    },
    [clearQueueIssue, key, store],
  );

  useComposerInput({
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
  });

  async function handleWithdraw(messageId: string) {
    if (queueBusyId) return;
    const targetKey = key;
    setQueueBusyId(messageId);
    setIssue("");
    clearQueueIssue();
    let missCode: "already_dispatching" | "not_found" | "unavailable" | null =
      null;
    try {
      if (recalled !== undefined) {
        setIssue("Return to your draft before withdrawing a message.");
        return;
      }
      await store.restoreQueued(key, async () => {
        const result = await withdrawQueuedMessage(
          getPaseoClient,
          agent.hostId,
          agent.id,
          messageId,
        );
        if (!result.withdrawn) {
          missCode = result.code;
          throw new Error(result.reason);
        }
        return { text: result.text, attachments: result.attachments };
      });
      if (!mountedRef.current || keyRef.current !== targetKey) return;
      historyNavRef.current = INITIAL_HISTORY_NAV;
      if (receipt === messageId) setReceipt("");
      flashNotice("Restored to draft");
    } catch (error) {
      if (!mountedRef.current || keyRef.current !== targetKey) return;
      const reason =
        error instanceof Error
          ? error.message
          : "Could not restore the queued message.";
      if (missCode === "not_found") {
        await resyncQueue();
        if (!mountedRef.current || keyRef.current !== targetKey) return;
        showQueueIssue(messageId, reason);
      } else if (missCode === "already_dispatching") {
        showQueueIssue(messageId, reason);
      } else {
        setIssue(reason);
      }
    } finally {
      if (mountedRef.current && keyRef.current === targetKey) {
        setQueueBusyId("");
      }
    }
  }

  async function handlePromote(messageId: string) {
    if (queueBusyId) return;
    const targetKey = key;
    setQueueBusyId(messageId);
    setIssue("");
    clearQueueIssue();
    try {
      const result = await promoteQueuedMessage(
        getPaseoClient,
        agent.hostId,
        agent.id,
        messageId,
      );
      if (!mountedRef.current || keyRef.current !== targetKey) return;
      if (result.promoted) {
        if (result.dispatched === false) {
          await resyncQueue();
          if (!mountedRef.current || keyRef.current !== targetKey) return;
          showQueueIssue(
            messageId,
            result.reason ??
              "Message stayed queued until the active turn settles.",
          );
        } else {
          flashNotice("Sending now");
        }
      } else if (result.code === "not_found") {
        const fresh = await resyncQueue();
        if (!mountedRef.current || keyRef.current !== targetKey) return;
        if (fresh && !fresh.items.some((item) => item.id === messageId)) {
          flashNotice(result.reason);
        } else {
          showQueueIssue(messageId, result.reason);
        }
      } else if (result.reason) {
        showQueueIssue(messageId, result.reason);
      }
    } catch {
      if (mountedRef.current && keyRef.current === targetKey) {
        setIssue("Could not send the queued message now.");
      }
    } finally {
      if (mountedRef.current && keyRef.current === targetKey) {
        setQueueBusyId("");
      }
    }
  }

  const colors = surfaceColors(theme);
  const canSend =
    !draft.busy && (Boolean(displayText.trim()) || hasAttachments(draft));
  const metaFontSize = Math.max(10, Math.round(11 * scale));

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 4,
        padding: 5,
        minHeight: 0,
        maxHeight: "100%",
        overflowY: "auto",
        flexShrink: 0,
        borderTop: `1px solid ${dragging ? colors.accent : colors.border}`,
        background: colors.surface1,
        outline: dragging ? `1px dashed ${colors.accent}` : "none",
        outlineOffset: -2,
      }}
    >
      <input
        ref={fileInput}
        type="file"
        accept={COMPACT_FILE_ACCEPT}
        multiple
        onChange={handleFilePick}
        style={{ display: "none" }}
        aria-hidden="true"
        tabIndex={-1}
      />
      <div
        style={{
          maxHeight: "min(115px, 29cqh)",
          overflowY: "auto",
          overscrollBehavior: "contain",
          flexShrink: 1,
          minHeight: 0,
          display:
            queue.items.length ||
            draft.attachments?.length ||
            draft.textFiles?.length ||
            draft.images.length
              ? "block"
              : "none",
        }}
      >
        {queue.items.length > 0 && (
          <View
            accessibilityLabel={`${tr("Queued messages for")} ${label}`}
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
                {tr("Queued (")}
                {queue.items.length}){queue.held ? " " + tr("· held") : ""}
              </Text>
            </View>
            {queue.items.map((item) => {
              const dispatching = item.state === "dispatching";
              const busyItem = !!queueBusyId || !!draft.busy;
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
                    {previewQueueItem(item, tr)}
                  </Text>
                  {dispatching ? (
                    <Text
                      style={{
                        fontSize: Math.max(9, metaFontSize - 1),
                        color: colors.accent,
                      }}
                    >
                      {tr("Sending…")}
                    </Text>
                  ) : (
                    <>
                      <Button
                        label={tr("Now")}
                        accessibilityLabel={tr("Send queued message now")}
                        theme={theme}
                        disabled={busyItem}
                        action={() => void handlePromote(item.id)}
                      />
                      <Button
                        label="×"
                        accessibilityLabel={tr("Remove queued message")}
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
        {!!draft.attachments?.length && (
          <div
            style={{
              display: "flex",
              gap: 4,
              overflowX: "auto",
              flexShrink: 0,
            }}
          >
            {draft.attachments.map((attachment, index) => (
              <Button
                key={index}
                label={`${attachment.type === "uploaded_file" ? attachment.fileName : attachment.type || tr("Attachment")} ×`}
                accessibilityLabel={`${tr("Remove restored attachment")} ${index + 1}`}
                theme={theme}
                disabled={!!draft.busy}
                action={() => store.removeAttachment(key, index)}
              />
            ))}
          </div>
        )}
        {!!draft.textFiles?.length && (
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {draft.textFiles.map((file, index) => (
              <div
                key={`${file.name}-${index}`}
                data-testid="mhc-text-file-chip"
                title={`${file.name} (${formatFileSize(file.bytes)})`}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  maxWidth: 220,
                  padding: "2px 4px 2px 7px",
                  borderRadius: 6,
                  border: `1px solid ${colors.border}`,
                  background: colors.surface2,
                  color: colors.foreground,
                  fontSize: metaFontSize,
                }}
              >
                <span
                  style={{
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    minWidth: 0,
                  }}
                >
                  {file.name}
                </span>
                <span
                  style={{
                    color: colors.foregroundMuted,
                    flexShrink: 0,
                  }}
                >
                  {formatFileSize(file.bytes)}
                </span>
                <Button
                  label="×"
                  accessibilityLabel={`${tr("Remove file")} ${file.name}`}
                  theme={theme}
                  disabled={!!draft.busy}
                  action={() => store.removeTextFile(key, index)}
                />
              </div>
            ))}
          </View>
        )}
        {draft.images.length > 0 && (
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            {draft.images.map((image, index) => (
              <View
                key={index}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  padding: 3,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.surface2,
                }}
              >
                <img
                  alt={tr("Pasted image")}
                  src={image.preview}
                  width={38}
                  height={38}
                  style={{ objectFit: "contain", borderRadius: 3 }}
                />
                <Button
                  label="×"
                  accessibilityLabel={tr("Remove image")}
                  theme={theme}
                  disabled={!!draft.busy}
                  action={() => store.removeImage(key, index)}
                />
              </View>
            ))}
          </View>
        )}
      </div>
      {draft.busy === "sending" && (
        <Text style={{ color: colors.foregroundMuted, fontSize: metaFontSize }}>
          {tr("Sending…")}
        </Text>
      )}
      {draft.busy === "reading" && (
        <Text style={{ color: colors.foregroundMuted, fontSize: metaFontSize }}>
          {tr("Attaching file…")}
        </Text>
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Button
          label="+"
          icon="Paperclip"
          variant="plain"
          iconOnly
          accessibilityLabel={`${tr("Attach file to")} ${label}`}
          theme={theme}
          disabled={!!draft.busy}
          action={() => fileInput.current?.click()}
        />
        <textarea
          data-compact-input=""
          ref={input}
          aria-label={`${tr("Compact message")}: ${label}`}
          placeholder={tr("Message…")}
          title={tr("Enter to send, Cmd/Ctrl+Enter to queue")}
          rows={1}
          value={displayText}
          maxLength={MAX_TEXT_LENGTH}
          disabled={!!draft.busy && draft.busy !== "reading"}
          onFocus={() => {
            if (!historyStore.isHydrated(key)) {
              void historyStore.hydrate(
                key,
                getPaseoClient,
                agent.hostId,
                agent.id,
              );
            }
          }}
          onChange={(event) => {
            try {
              historyNavRef.current = INITIAL_HISTORY_NAV;
              setPreview(null);
              store.setText(key, event.target.value);
              setIssue("");
              clearQueueIssue();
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
            borderRadius: 8,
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
        {isRunning && (
          <Button
            label={stopping ? "…" : "■"}
            icon="Square"
            iconOnly
            danger
            variant="plain"
            accessibilityLabel={`${tr("Stop")} ${label}`}
            theme={theme}
            disabled={stopping}
            action={() => void handleInterrupt()}
          />
        )}
        <Button
          label="Q"
          icon="ListPlus"
          iconOnly
          variant="plain"
          hint={tr("Queue message (Cmd/Ctrl+Enter)")}
          accessibilityLabel={`${tr("Queue to")} ${label}`}
          theme={theme}
          disabled={!canSend}
          action={() => void send(true)}
        />
        <Button
          label={draft.busy ? "…" : "↑"}
          icon="ArrowUp"
          iconOnly
          variant="primary"
          accessibilityLabel={`${tr("Send to")} ${label}`}
          theme={theme}
          disabled={!canSend}
          action={() => void send(false)}
        />
      </View>
      {!!(issue || queueIssue?.text || draft.error || queue.error) && (
        <Text style={{ color: colors.statusDanger, fontSize: metaFontSize }}>
          {tr(issue || queueIssue?.text || draft.error || queue.error || "")}
        </Text>
      )}
      {!!notice && !(issue || queueIssue?.text || draft.error || queue.error) && (
        <Text style={{ color: colors.statusSuccess, fontSize: metaFontSize }}>
          {tr(notice || "")}
        </Text>
      )}
    </div>
  );
}
