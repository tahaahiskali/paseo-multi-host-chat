import { useEffect, useState, useRef } from "react";
import { View, Text, TextInput, Platform } from "react-native";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import {
  getPaseoClient,
  useAgent,
  type AgentRef,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { Button, surfaceColors, type Theme } from "./controls";
import { panelKey, type Panel } from "./layout";
import {
  readReceipt,
  prepareBatch,
  replies,
  sendBatch,
  sharedText,
  type Dispatch,
  type Target,
  type Outcome,
  type Batch,
} from "./collaboration";
import { MAX_TEXT_LENGTH, type Delivery } from "./drafts";
import { prepareAttachment, encodeImage } from "./images";
import { Elapsed } from "./chat-card";

function Response({
  target,
  forward,
  theme,
}: {
  target: Target;
  forward: (text: string) => void;
  theme: Theme;
}) {
  const [answers, setAnswers] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    setAnswers([]);
    setIndex(0);
    async function read() {
      const result = await getPaseoClient(target.hostId)
        .agents.ref(target.agentId)
        .timeline.refetch({ direction: "tail", limit: 150 });
      if (result.error) throw Error();
      if (active) setAnswers(replies(result.entries));
    }
    void read()
      .catch(() => {
        if (active) setError("Could not read this conversation.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [target.hostId, target.agentId, revision]);
  const c = surfaceColors(theme);
  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: 200,
        minWidth: 0,
        padding: 12,
        gap: 8,
        backgroundColor: c.surface1,
        borderRadius: 8,
      }}
    >
      <Text style={{ color: c.foreground, fontWeight: "600" }}>
        {target.title} · {target.host}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
        <Button
          label="Refresh"
          action={() => setRevision((n) => n + 1)}
          disabled={loading}
          theme={theme}
        />
        <Button
          label="Older"
          action={() => setIndex((i) => i + 1)}
          disabled={index + 1 >= answers.length}
          theme={theme}
        />
        <Button
          label="Newer"
          action={() => setIndex((i) => i - 1)}
          disabled={!index}
          theme={theme}
        />
        <Button
          label="Forward"
          action={() => forward(answers[index])}
          disabled={!answers[index]}
          theme={theme}
        />
      </View>
      <ScrollView style={{ maxHeight: 360 }}>
        <Text
          selectable
          style={{ color: c.foreground, fontSize: 14, lineHeight: 21 }}
        >
          {loading
            ? "Loading…"
            : error ||
              answers[index] ||
              "No assistant reply in the recent history."}
        </Text>
      </ScrollView>
    </View>
  );
}
function SessionRow({
  agent,
  host,
  selected,
  toggle,
  theme,
  open,
  compare,
}: {
  agent: AgentRef;
  host: string;
  selected: boolean;
  toggle: (target: Target) => void;
  theme: Theme;
  open: () => void;
  compare: (target: Target) => void;
}) {
  const info = useAgent(agent, (a) => ({
    title: a.title,
    provider: a.provider,
    model: a.model,
    thinkingOptionId: a.thinkingOptionId,
    status: a.status,
    requiresAttention: a.requiresAttention,
    attentionReason: a.attentionReason,
  }));
  if (!info) return null;
  const target = {
    agentId: agent.id,
    hostId: agent.hostId,
    host,
    title: info.title || info.provider,
  };
  const c = surfaceColors(theme);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 7,
        padding: 7,
        borderBottomWidth: 1,
        borderColor: c.border,
      }}
    >
      <Button
        theme={theme}
        accessibilityLabel={"Select " + target.title + " on " + host}
        label={selected ? "Selected" : "Select"}
        selected={selected}
        action={() => toggle(target)}
      />
      <View style={{ flex: 1, minWidth: 95 }}>
        <Text style={{ color: c.foreground, fontWeight: "600" }}>
          {target.title} · {host}
        </Text>
        <Text
          style={{
            color: info.requiresAttention ? c.statusWarning : c.foregroundMuted,
            fontSize: 12,
          }}
        >
          {[
            info.model || info.provider,
            info.thinkingOptionId,
            info.status,
            info.requiresAttention
              ? info.attentionReason === "permission"
                ? "Approval needed"
                : "Needs attention"
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </Text>
      </View>
      {info.status === "running" && <Elapsed agent={agent} theme={theme} />}
      <Button theme={theme} label="Replies" action={() => compare(target)} />
      <Button theme={theme} label="Open" action={open} />
    </View>
  );
}

export function Team({
  panels,
  refs,
  hosts,
  theme,
  narrow,
  close,
  open,
}: {
  panels: Panel[];
  refs: Map<string, AgentRef>;
  hosts: readonly PluginHostSummary[];
  theme: Theme;
  narrow: boolean;
  close: () => void;
  open: (key: string) => void;
}) {
  const [selected, setSelected] = useState<Target[]>([]);
  const [compare, setCompare] = useState<Target[]>([]);
  const [prompt, setPrompt] = useState("");
  const [file, setFile] = useState<{ name: string; text: string }>();
  const [picture, setPicture] = useState<{
    preview: string;
    name: string;
    image: NonNullable<Batch["image"]>;
  }>();
  const [mode, setMode] = useState<Delivery>("queue");
  const [batch, setBatch] = useState<Batch | null>(null);
  const [statuses, setStatuses] = useState<Record<string, Outcome>>({});
  const [sending, setSending] = useState(false);
  const [reading, setReading] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState("");
  const [showCompose, setShowCompose] = useState(false);
  const [forwardFrom, setForwardFrom] = useState("");
  const colors = surfaceColors(theme);
  const text = { color: colors.foreground, fontSize: 13 };
  const muted = { color: colors.foregroundMuted, fontSize: 12 };
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    flexWrap: "wrap" as const,
    gap: 6,
  };
  const online = new Set(
    panels
      .filter(
        (p) =>
          refs.has(panelKey(p)) &&
          hosts.some((h) => h.serverId === p.hostId && h.status === "online"),
      )
      .map(panelKey),
  );
  const pending =
    batch?.targets.filter((t) =>
      ["Unconfirmed", "Offline"].includes(statuses[panelKey(t)]),
    ) ?? [];
  const attempted = Object.keys(statuses).length > 0;
  useEffect(() => {
    if (!batch || sending || !attempted) return;
    let active = true;
    const targets = batch.targets.filter((t) =>
      ["Queued", "Accepted"].includes(statuses[panelKey(t)]),
    );
    if (!targets.length) return;
    const timer = setTimeout(() => {
      for (const target of targets)
        void readReceipt(getPaseoClient, target)
          .then((status) => {
            const key = panelKey(target);
            if (active && status !== statuses[key])
              setStatuses((prev) => ({ ...prev, [key]: status }));
          })
          .catch(() => {});
    }, 1200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [batch, sending, attempted, statuses]);
  async function dispatch(targets: Dispatch[]) {
    if (!batch || lock.current) return;
    lock.current = true;
    setSending(true);
    try {
      await sendBatch(
        getPaseoClient,
        { ...batch, targets },
        online,
        (key, status) =>
          setStatuses((previous) => ({ ...previous, [key]: status })),
      );
    } finally {
      setSending(false);
      lock.current = false;
    }
  }
  function preview() {
    setError("");
    try {
      setBatch(
        prepareBatch(selected, sharedText(prompt, file), mode, picture?.image),
      );
      setStatuses({});
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cannot prepare message.");
    }
  }
  function forward(source: Target, value: string) {
    setSelected((prev) => prev.filter((t) => panelKey(t) !== panelKey(source)));
    setPrompt(value);
    setForwardFrom(source.title + " · " + source.host);
    setCompare([]);
    setShowCompose(true);
    setError("");
  }
  return (
    <Modal
      title="Board tasks"
      open
      onOpenChange={(v) => {
        if (!v && !lock.current) close();
      }}
    >
      <Modal.Content scrollable={false} style={{ flex: 1 }}>
        <ScrollView style={{ flex: 1, minHeight: 200 }}>
          <View style={{ gap: 10, padding: 8 }}>
            {batch ? (
              <>
                <Text style={text}>
                  {batch.behavior === "queue" ? "Queue" : "Steer"} ·{" "}
                  {batch.targets.length}{" "}
                  {batch.targets.length === 1 ? "recipient" : "recipients"}
                </Text>
                {picture && Platform.OS === "web" && (
                  <img
                    src={picture.preview}
                    alt={picture.name}
                    width={82}
                    style={{ objectFit: "contain" }}
                  />
                )}
                {batch.targets.map((t) => (
                  <Text
                    key={panelKey(t)}
                    style={{
                      ...text,
                      color: ["Offline", "Unconfirmed"].includes(
                        statuses[panelKey(t)],
                      )
                        ? colors.statusWarning
                        : colors.foreground,
                    }}
                  >
                    {t.title} · {t.host} ·{" "}
                    {statuses[panelKey(t)] ??
                      (online.has(panelKey(t)) ? "Ready" : "Offline")}
                  </Text>
                ))}
                <Text
                  selectable
                  style={{
                    ...text,
                    padding: 10,
                    backgroundColor: colors.surface1,
                  }}
                >
                  {batch.text}
                </Text>
                {!!pending.length && !sending && (
                  <Text style={muted}>
                    Check unconfirmed conversations before retrying. Only
                    unresolved recipients will be retried.
                  </Text>
                )}
                <View style={row}>
                  {!attempted && (
                    <Button
                      theme={theme}
                      label="Edit"
                      action={() => setBatch(null)}
                    />
                  )}
                  {!attempted && (
                    <Button
                      theme={theme}
                      label="Confirm send"
                      disabled={sending}
                      action={() => void dispatch(batch.targets)}
                    />
                  )}
                  {attempted && !!pending.length && (
                    <Button
                      theme={theme}
                      label="Retry unresolved"
                      disabled={sending}
                      action={() => void dispatch(pending)}
                    />
                  )}
                  {attempted && !pending.length && !sending && (
                    <Button
                      theme={theme}
                      label="Compare replies"
                      action={() => {
                        setCompare(batch.targets);
                        setBatch(null);
                        setShowCompose(false);
                        setPrompt("");
                        setFile(undefined);
                        setPicture(undefined);
                        setForwardFrom("");
                      }}
                    />
                  )}
                </View>
              </>
            ) : compare.length ? (
              <>
                <View style={row}>
                  <Button
                    label="Back to tasks"
                    theme={theme}
                    action={() => setCompare([])}
                  />
                  <Text style={muted}>
                    Latest replies · refresh each chat to read new output.
                  </Text>
                </View>
                <View
                  style={{
                    flexDirection: narrow ? "column" : "row",
                    gap: 8,
                    flexWrap: "wrap",
                  }}
                >
                  {compare.map((t) => (
                    <Response
                      key={panelKey(t)}
                      target={t}
                      theme={theme}
                      forward={(value) => forward(t, value)}
                    />
                  ))}
                </View>
              </>
            ) : (
              <>
                <View style={row}>
                  <Button
                    theme={theme}
                    label={`Send to selected (${selected.length})`}
                    action={() => setShowCompose(true)}
                  />
                  <Button
                    theme={theme}
                    label="Compare"
                    disabled={selected.length < 2 || showCompose}
                    action={() => setCompare(selected)}
                  />
                  <Button
                    theme={theme}
                    label="Clear selection"
                    disabled={!selected.length}
                    action={() => setSelected([])}
                  />
                </View>
                {panels.map((p) => {
                  const k = panelKey(p),
                    ref = refs.get(k),
                    host =
                      hosts.find((h) => h.serverId === p.hostId)?.label ??
                      p.hostId;
                  return ref && online.has(k) ? (
                    <SessionRow
                      key={k}
                      agent={ref}
                      host={host}
                      theme={theme}
                      selected={selected.some((t) => panelKey(t) === k)}
                      toggle={(t) =>
                        setSelected((prev) =>
                          prev.some((x) => panelKey(x) === k)
                            ? prev.filter((x) => panelKey(x) !== k)
                            : [...prev, t],
                        )
                      }
                      open={() => open(k)}
                      compare={(t) => {
                        if (
                          showCompose &&
                          (reading || picture || file || prompt.trim())
                        ) {
                          setError(
                            "Finish this message before forwarding another reply.",
                          );
                          return;
                        }
                        setCompare([t]);
                      }}
                    />
                  ) : (
                    <Text key={k} style={muted}>
                      {host} · Offline
                    </Text>
                  );
                })}
                {showCompose && (
                  <>
                    {!!forwardFrom && (
                      <Text style={muted}>Forwarding from {forwardFrom}</Text>
                    )}
                    <TextInput
                      accessibilityLabel="Shared message"
                      multiline
                      value={prompt}
                      placeholder="Message for the selected chats"
                      placeholderTextColor={colors.foregroundMuted}
                      onChangeText={setPrompt}
                      style={{
                        ...text,
                        backgroundColor: colors.surface1,
                        borderColor: colors.border,
                        borderWidth: 1,
                        padding: 10,
                        height: 130,
                      }}
                    />
                    <View style={row}>
                      {(["queue", "steer"] as const).map((v) => (
                        <Button
                          key={v}
                          label={v === "queue" ? "Queue" : "Steer"}
                          theme={theme}
                          selected={picture ? v === "queue" : v === mode}
                          disabled={!!picture}
                          action={() => setMode(v)}
                        />
                      ))}
                      {Platform.OS === "web" && (
                        <label
                          style={{
                            color: colors.foreground,
                            cursor: "pointer",
                            fontSize: 13,
                          }}
                        >
                          Attach file
                          <input
                            aria-label="Shared file"
                            type="file"
                            hidden
                            disabled={reading}
                            onChange={async (event) => {
                              const chosen = event.target.files?.[0];
                              event.target.value = "";
                              if (!chosen) return;
                              setError("");
                              setPicture(undefined);
                              setFile(undefined);
                              setReading(true);
                              try {
                                if (chosen.type.startsWith("image/")) {
                                  const blob = await prepareAttachment(chosen);
                                  setPicture({
                                    name: chosen.name,
                                    preview: blob.preview,
                                    image: await encodeImage(blob),
                                  });
                                  return;
                                }
                                if (chosen.size > MAX_TEXT_LENGTH)
                                  throw Error();
                                const value = new TextDecoder("utf-8", {
                                  fatal: true,
                                }).decode(await chosen.arrayBuffer());
                                if (value.includes("\0") || !value.trim())
                                  throw Error();
                                setFile({ name: chosen.name, text: value });
                              } catch {
                                setError(
                                  "Choose an image up to 8 MiB or a UTF-8 text file up to 128 KiB.",
                                );
                              } finally {
                                setReading(false);
                              }
                            }}
                          />
                        </label>
                      )}
                      {picture && (
                        <Button
                          theme={theme}
                          label={"Remove " + picture.name}
                          action={() => setPicture(undefined)}
                        />
                      )}
                      {file && (
                        <Button
                          theme={theme}
                          label={"Remove " + file.name}
                          action={() => setFile(undefined)}
                        />
                      )}
                      <Button
                        theme={theme}
                        label="Review message"
                        action={preview}
                        disabled={
                          reading ||
                          !selected.length ||
                          (!picture && !file && !prompt.trim())
                        }
                      />
                    </View>
                    <Text style={muted}>
                      Each selected host and its configured provider receive the
                      reviewed message and attachment. Steer may interrupt a
                      running tool on some providers.
                    </Text>
                  </>
                )}
              </>
            )}
            {!!error && (
              <Text style={{ color: colors.statusDanger }}>{error}</Text>
            )}
            <Button
              label="Close"
              theme={theme}
              disabled={sending}
              action={close}
            />
          </View>
        </ScrollView>
      </Modal.Content>
    </Modal>
  );
}
