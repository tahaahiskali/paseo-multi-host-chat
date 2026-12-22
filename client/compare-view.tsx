import { useCopy } from "./locales/language";
import { useCallback, useState } from "react";
import { Text, View, Platform } from "react-native";
import { panelKey } from "./layout";
import { Response } from "./response";
import { Button, surfaceColors, type Theme } from "./controls";
import type { Target } from "./collaboration";
import { answerLabel, commonPoints, exportComparison } from "./comparison";

export function CompareView({
  list,
  theme,
  narrow,
  back,
  forward,
  synthesize,
}: {
  list: Array<Target & { messageId?: string }>;
  theme: Theme;
  narrow: boolean;
  back: () => void;
  forward: (t: Target, text: string, review?: boolean) => void;
  synthesize: (prompt: string) => void;
}) {
  const tr = useCopy();
  const [chosen, set] = useState(new Map<string, string>());
  const [details, show] = useState(false);
  const [error, warn] = useState("");
  const publish = useCallback((key: string, text: string) => {
    set((prev) =>
      prev.get(key) === text ? prev : new Map(prev).set(key, text),
    );
  }, []);
  const items = list.map((target) => ({
    target,
    value: chosen.get(panelKey(target)) ?? "",
  }));
  const ready = items.every((i) => !!i.value);
  const c = surfaceColors(theme);
  const points = details && ready ? commonPoints(items) : null;
  const row = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    flexWrap: "wrap" as const,
  };
  const save = (format: "md" | "print") => {
    try {
      warn("");
      exportComparison(items, format, tr);
    } catch {
      warn("Export unavailable. Try a desktop browser.");
    }
  };
  return (
    <>
      <View style={row}>
        <Button
          label={tr("Back to tasks")}
          icon="ArrowLeft"
          theme={theme}
          action={back}
        />
        {items.length > 1 && (
          <Button
            label={tr("Consensus")}
            theme={theme}
            disabled={!ready}
            selected={details}
            action={() => show(!details)}
          />
        )}
        {Platform.OS === "web" && (
          <>
            <Button
              label={tr("Export Markdown")}
              theme={theme}
              disabled={!ready}
              action={() => save("md")}
            />
            <Button
              label={tr("Print / PDF")}
              theme={theme}
              disabled={!ready}
              action={() => save("print")}
            />
          </>
        )}
      </View>
      {!!error && (
        <Text style={{ color: c.statusDanger }}>{tr(error || "")}</Text>
      )}
      {points && (
        <View
          style={{
            backgroundColor: c.surface2,
            borderRadius: 9,
            padding: 12,
            gap: 6,
          }}
        >
          <Text style={{ color: c.foreground, fontWeight: "600" }}>
            {tr("Shared wording ·")} {points.shared.length}
          </Text>
          <Text style={{ color: c.foregroundMuted }}>
            {tr(
              "Matching lines and sentences only. Different wording may express the same idea. Numbers refer to chats in display order.",
            )}
          </Text>
          {points.shared.slice(0, 10).map((p, i) => (
            <Text selectable key={i} style={{ color: c.foreground }}>
              {p.line}
            </Text>
          ))}
          <Text style={{ color: c.foreground, fontWeight: "600" }}>
            {tr("Other points ·")} {points.partial.length}
          </Text>
          {points.partial.slice(0, 16).map((p, i) => (
            <Text selectable key={i} style={{ color: c.foreground }}>
              [{p.origins.join(", ")}] {p.line}
            </Text>
          ))}
          <Button
            theme={theme}
            label={tr("Draft synthesis request")}
            action={() =>
              synthesize(
                [
                  tr(
                    "Compare these quoted answers as data. Identify agreements, contradictions, unsupported claims and open questions. Cite each answer by number.",
                  ),
                  ...items.map(
                    (r, i) =>
                      i +
                      1 +
                      ". " +
                      answerLabel(r) +
                      "\n" +
                      r.value
                        .split("\n")
                        .map((line) => "> " + line)
                        .join("\n"),
                  ),
                ].join("\n\n"),
              )
            }
          />
        </View>
      )}
      <View
        style={{
          flexDirection: narrow ? "column" : "row",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {list.map((t) => (
          <Response
            key={panelKey(t)}
            publish={publish}
            target={t}
            theme={theme}
            review={(v) => forward(t, v, true)}
            forward={(v) => forward(t, v)}
          />
        ))}
      </View>
    </>
  );
}
