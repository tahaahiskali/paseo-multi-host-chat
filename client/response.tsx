import { useCopy } from "./locales/language";
import { panelKey } from "./layout";
import { useEffect, useState } from "react";
import { View, Text } from "react-native";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Button, surfaceColors, type Theme } from "./controls";
import { readAnswers, REQUEST_PAGES, MAX_PAGES } from "./timeline";
import { type Target } from "./collaboration";

export function Response({
  target,
  publish,
  forward,
  review,
  theme,
}: {
  publish: (key: string, value: string) => void;
  target: Target & { messageId?: string };
  review: (text: string) => void;
  forward: (text: string) => void;
  theme: Theme;
}) {
  const tr = useCopy();
  const [answers, setAnswers] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [pages, setPages] = useState(target.messageId ? REQUEST_PAGES : 1);
  const [more, setMore] = useState(false);
  const [live, setLive] = useState(true);
  useEffect(() => {
    let active = true;
    const cache = {};
    let delay = 3500;
    let timer: ReturnType<typeof setTimeout>;
    async function read(first = false) {
      if (!active) return;
      if (first) setLoading(true);
      try {
        if (typeof document !== "undefined" && document.hidden && !first)
          return;
        const timeline = getPaseoClient(target.hostId).agents.ref(
          target.agentId,
        ).timeline;
        const result = await readAnswers(
          timeline,
          target.messageId,
          pages,
          () => active,
          cache,
        );
        if (!active) return;
        delay = pages > 8 ? 12000 : 3500;
        setError("");
        setMore(result.more);
        setAnswers((previous) => {
          if (
            previous.length === result.answers.length &&
            previous.every((v, i) => v === result.answers[i])
          )
            return previous;
          return result.answers;
        });
      } catch {
        delay = Math.min(30000, delay * 2);
        if (active) setError("Could not refresh. Check the connection.");
      } finally {
        if (active) {
          setLoading(false);
          if (live) timer = setTimeout(() => void read(), delay);
        }
      }
    }
    void read(true);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [target.hostId, target.agentId, target.messageId, revision, pages, live]);
  const current = Math.min(index, Math.max(0, answers.length - 1));
  const value = answers[current];
  const key = panelKey(target);
  useEffect(
    () => publish(key, error || loading ? "" : (value ?? "")),
    [key, error, loading, value, publish],
  );
  const c = surfaceColors(theme);
  return (
    <View
      style={{
        flexGrow: 1,
        flexBasis: 300,
        minWidth: 0,
        padding: 15,
        gap: 8,
        backgroundColor: c.surface1,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: c.border,
      }}
    >
      <Text style={{ color: c.foreground, fontWeight: "600", fontSize: 15 }}>
        {target.title} · {target.host}
      </Text>
      <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
        {target.model} · {target.agentId.slice(0, 8)}
      </Text>
      <View
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 4,
        }}
      >
        {answers.length > 0 && (
          <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
            {current + 1} / {answers.length}
          </Text>
        )}
        <Button
          theme={theme}
          label={live ? tr("Pause live") : tr("Resume live")}
          action={() => {
            setLive(!live);
            setIndex(0);
          }}
        />
        {more && pages < MAX_PAGES && (
          <Button
            theme={theme}
            label={tr("Load earlier")}
            action={() =>
              setPages((n) => Math.min(n + REQUEST_PAGES, MAX_PAGES))
            }
          />
        )}
        <Button
          theme={theme}
          label={tr("Request review")}
          disabled={!value || !!error || loading}
          action={() => review(value)}
        />
        <Button
          label={tr("Refresh")}
          iconOnly
          icon="RefreshCw"
          variant="plain"
          action={() => setRevision((n) => n + 1)}
          disabled={loading}
          theme={theme}
        />
        <Button
          label={tr("Older")}
          icon="ChevronLeft"
          iconOnly
          variant="plain"
          action={() => {
            setLive(false);
            setIndex(current + 1);
          }}
          disabled={current + 1 >= answers.length}
          theme={theme}
        />
        <Button
          label={tr("Newer")}
          icon="ChevronRight"
          iconOnly
          variant="plain"
          action={() => setIndex(current - 1)}
          disabled={!current}
          theme={theme}
        />
        <Button
          label={tr("Forward")}
          icon="Forward"
          action={() => forward(value)}
          disabled={!value || !!error || loading}
          theme={theme}
        />
      </View>
      <ScrollView style={{ maxHeight: 480 }}>
        <Text
          selectable
          style={{ color: c.foreground, fontSize: 15, lineHeight: 23 }}
        >
          {loading && !value
            ? tr("Loading…")
            : tr(error) ||
              value ||
              tr(
                more && target.messageId
                  ? pages >= MAX_PAGES
                    ? "Search limit reached. Open the original conversation."
                    : "Request outside this window. Load earlier messages."
                  : target.messageId
                    ? "No matching reply yet."
                    : "No assistant reply in the recent history.",
              )}
        </Text>
      </ScrollView>
    </View>
  );
}
