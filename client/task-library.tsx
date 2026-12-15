import { useCopy } from "./locales/language";
import { useState } from "react";
import { Text, TextInput, View } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";
import type { Journal } from "./journal";
import type { Dispatch } from "./collaboration";
import { panelKey } from "./layout";

export function Library({
  theme,
  journal,
  boardId,
  load,
  compare,
  composing,
  prompt,
}: {
  theme: Theme;
  journal: Journal;
  boardId: string;
  load: (text: string) => void;
  compare: (targets: Dispatch[]) => void;
  composing: boolean;
  prompt: string;
}) {
  const tr = useCopy();
  const [section, setSection] = useState("");
  const [name, setName] = useState("");
  const { history, templates } = journal.snapshot();
  const items = history.filter((t) => t.board === boardId);
  const c = surfaceColors(theme);
  const text = { color: c.foreground, fontSize: 13 };
  const row = {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    gap: 6,
  };
  const toggle = (value: string) => setSection(section === value ? "" : value);
  return (
    <>
      <View style={row}>
        {!composing && (
          <Button
            theme={theme}
            label={tr("Task history")}
            selected={section === "tasks"}
            action={() => toggle("tasks")}
          />
        )}
        <Button
          theme={theme}
          label={tr("Prompt templates")}
          selected={section === "templates"}
          action={() => toggle("templates")}
        />
      </View>
      {!composing && section === "tasks" && (
        <>
          {!items.length && (
            <Text style={text}>{tr("No tasks sent from this board yet.")}</Text>
          )}
          {items.map((item) => (
            <View
              key={item.id}
              style={{
                gap: 5,
                padding: 10,
                borderRadius: 8,
                backgroundColor: c.surface2,
              }}
            >
              <Text numberOfLines={2} style={{ ...text, fontWeight: "600" }}>
                {item.title}
              </Text>
              <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
                {new Date(item.when).toLocaleString()} {tr("· Last observed")}
              </Text>
              {item.targets.map((t) => (
                <Text key={t.messageId} style={text}>
                  {t.title} · {t.host} · {t.agentId.slice(0, 8)} ·{" "}
                  {tr(item.statuses[panelKey(t)] ?? "")}
                </Text>
              ))}
              <View style={row}>
                <Button
                  theme={theme}
                  label={tr("Reopen replies")}
                  action={() => compare(item.targets)}
                />
                <Button
                  theme={theme}
                  label={tr("Forget task")}
                  action={() => journal.remove(item.id)}
                />
              </View>
            </View>
          ))}
        </>
      )}
      {section === "templates" && (
        <>
          <Text style={text}>
            {tr(
              "Save prompt text only. Attachments and recipients are excluded.",
            )}
          </Text>
          {prompt.trim().length > 0 && (
            <View style={row}>
              <TextInput
                accessibilityLabel={tr("Template name")}
                maxLength={48}
                placeholder={tr("Template name")}
                placeholderTextColor={c.foregroundMuted}
                value={name}
                onChangeText={setName}
                style={{
                  ...text,
                  borderWidth: 1,
                  borderColor: c.border,
                  borderRadius: 6,
                  padding: 7,
                  minWidth: 150,
                }}
              />
              <Button
                theme={theme}
                label={tr("Save template")}
                disabled={
                  !name.trim() ||
                  templates.length >= 20 ||
                  templates.some((t) => t.name === name.trim())
                }
                action={() => {
                  journal.template(name.trim(), prompt);
                  setName("");
                }}
              />
            </View>
          )}
          {templates.length === 0 && (
            <Text style={text}>
              {tr("Write a shared message to save your first template.")}
            </Text>
          )}
          {templates.map((t) => (
            <View style={row} key={t.name}>
              <Button
                theme={theme}
                label={t.name}
                hint={t.prompt.slice(0, 120)}
                action={() => {
                  load([prompt, t.prompt].filter(Boolean).join("\n\n"));
                  setSection("");
                }}
              />
              <Button
                theme={theme}
                label={tr("Remove") + " " + t.name}
                action={() => journal.template(t.name)}
              />
            </View>
          ))}
        </>
      )}
    </>
  );
}
