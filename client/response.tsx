import { useEffect, useState } from "react";
import { View, Text } from "react-native";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Button, surfaceColors, type Theme } from "./controls";
import { replies, type Target } from "./collaboration";

export function Response({
  target,
  forward,
  theme,
}: {
  target: Target & { messageId?: string };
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
      if (active) setAnswers(replies(result.entries, target.messageId));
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
  }, [target.hostId, target.agentId, target.messageId, revision]);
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
            {index + 1} / {answers.length}
          </Text>
        )}
        <Button
          label="Refresh"
          iconOnly
          icon="RefreshCw"
          variant="plain"
          action={() => setRevision((n) => n + 1)}
          disabled={loading}
          theme={theme}
        />
        <Button
          label="Older"
          icon="ChevronLeft"
          iconOnly
          variant="plain"
          action={() => setIndex((i) => i + 1)}
          disabled={index + 1 >= answers.length}
          theme={theme}
        />
        <Button
          label="Newer"
          icon="ChevronRight"
          iconOnly
          variant="plain"
          action={() => setIndex((i) => i - 1)}
          disabled={!index}
          theme={theme}
        />
        <Button
          label="Forward"
          icon="Forward"
          action={() => forward(answers[index])}
          disabled={!answers[index]}
          theme={theme}
        />
      </View>
      <ScrollView style={{ maxHeight: 480 }}>
        <Text
          selectable
          style={{ color: c.foreground, fontSize: 15, lineHeight: 23 }}
        >
          {loading
            ? "Loading…"
            : error ||
              answers[index] ||
              (target.messageId
                ? "No matching reply yet. Refresh after the agent responds."
                : "No assistant reply in the recent history.")}
        </Text>
      </ScrollView>
    </View>
  );
}
