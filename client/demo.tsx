import { useState } from "react";
import { Text, View } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";
import { TaskDialog } from "./task-dialog";

// Deliberately no agent refs, live hooks, journal or settings writes.
const examples = [
  [
    "Studio",
    "Interface",
    "How does search work?",
    "Results update while you type. Escape clears the search.",
  ],
  [
    "Lab",
    "Review",
    "How does search work?",
    "Results update while you type. Check focus after Escape.",
  ],
  [
    "Studio",
    "Design",
    "How is contrast?",
    "Both themes use a visible focus ring.",
  ],
  [
    "Lab",
    "Accessibility",
    "Can I use the keyboard?",
    "Tab reaches all six controls.",
  ],
  [
    "Studio",
    "Release notes",
    "Summarize the change.",
    "Search projects and open results from the keyboard.",
  ],
  ["Lab", "Browser checks", "Any failures?", "All 18 sample checks passed."],
] as const;

export function Demo({
  theme,
  narrow,
  close,
  pick,
}: {
  theme: Theme;
  narrow: boolean;
  close(): void;
  pick(): void;
}) {
  const c = surfaceColors(theme);
  const [group, setGroup] = useState(true);
  const [focus, setFocus] = useState<number | null>(null);
  const [compare, setCompare] = useState(false);
  const order =
    focus !== null
      ? [focus]
      : compare
        ? [0, 1]
        : group
          ? [0, 1, 2, 3, 4, 5]
          : [0, 2, 4, 1, 3, 5];
  return (
    <TaskDialog
      theme={theme}
      title="Demo · Sample conversations"
      comparing
      busy={false}
      close={close}
    >
      <Text style={{ color: c.foregroundMuted }}>
        These fictional chats stay here. Nothing is sent or saved.
      </Text>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
        <Button
          theme={theme}
          label="By host"
          selected={group && !compare && focus === null}
          action={() => {
            setGroup(true);
            setCompare(false);
            setFocus(null);
          }}
        />
        <Button
          theme={theme}
          label="Grid"
          selected={!group && !compare && focus === null}
          action={() => {
            setGroup(false);
            setCompare(false);
            setFocus(null);
          }}
        />
        <Button
          theme={theme}
          label="Compare sample replies"
          selected={compare}
          action={() => {
            setFocus(null);
            setCompare(!compare);
          }}
        />
        <Button
          theme={theme}
          variant="primary"
          label="Choose my chats"
          action={pick}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10 }}>
        {order.map((i) => {
          const [machine, title, question, answer] = examples[i];
          return (
            <View
              key={i}
              style={{
                flexBasis: narrow || focus !== null ? "100%" : "48%",
                flexGrow: 1,
                minWidth: 0,
                padding: 14,
                gap: 10,
                backgroundColor: c.surface1,
                borderRadius: 10,
                borderLeftWidth: 3,
                borderLeftColor: i % 2 ? c.statusWarning : c.accent,
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 6,
                }}
              >
                <Text
                  style={{
                    color: c.foreground,
                    fontWeight: "700",
                    flexGrow: 1,
                  }}
                >
                  {machine} · {title}
                </Text>
                <Button
                  theme={theme}
                  label={focus === null ? "Expand" : "Restore"}
                  action={() => setFocus(focus === null ? i : null)}
                />
              </View>
              <Text
                style={{
                  alignSelf: "flex-end",
                  backgroundColor: c.surface2,
                  color: c.foreground,
                  padding: 9,
                  borderRadius: 8,
                }}
              >
                {question}
              </Text>
              <Text style={{ color: c.foreground, lineHeight: 21 }}>
                {answer}
              </Text>
            </View>
          );
        })}
      </View>
    </TaskDialog>
  );
}
