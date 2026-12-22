import { useCopy } from "./locales/language";
import { useState, useEffect } from "react";
import { Text, View, TextInput } from "react-native";
import { Button, surfaceColors, type Theme } from "./controls";
import { activeBoard, updateActiveBoard, type Workspace } from "./layout";
export function Preferences({
  workspace,
  theme,
  busy,
  save,
}: {
  workspace: Workspace;
  theme: Theme;
  busy: boolean;
  save: (ws: Workspace) => void;
}) {
  const tr = useCopy();
  const [name, set] = useState("");
  const c = surfaceColors(theme);
  const list = workspace.presets;
  const current = activeBoard(workspace);
  return (
    <>
      <Text style={{ color: c.foreground, fontWeight: "600" }}>
        {tr("Personal layouts")}
      </Text>
      <Text style={{ color: c.foregroundMuted }}>
        {tr(
          "Reuse proportions, column layout and input mode with the current chats.",
        )}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
        <TextInput
          accessibilityLabel={tr("Layout name")}
          maxLength={32}
          value={name}
          onChangeText={set}
          placeholder={tr("Layout name")}
          placeholderTextColor={c.foregroundMuted}
          style={{
            padding: 7,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: c.border,
            color: c.foreground,
            minWidth: 140,
          }}
        />
        <Button
          theme={theme}
          label={tr("Save layout")}
          disabled={
            busy ||
            !name.trim() ||
            list.length >= 12 ||
            list.some((p) => p.name === name.trim())
          }
          action={() => {
            const { columns, arrangement, mode, sizes } = current;
            save({
              ...workspace,
              presets: [
                ...list,
                {
                  name: name.trim(),
                  columns,
                  arrangement,
                  mode,
                  sizes: sizes ?? {},
                },
              ],
            });
          }}
        />
      </View>
      {list.map(({ name, ...patch }) => (
        <View
          key={name}
          style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
        >
          <Button
            theme={theme}
            label={tr("Apply") + " " + name}
            disabled={busy}
            action={() => save(updateActiveBoard(workspace, patch))}
          />
          <Button
            theme={theme}
            label={tr("Remove") + " " + name}
            disabled={busy}
            action={() =>
              save({
                ...workspace,
                presets: list.filter((p) => p.name !== name),
              })
            }
          />
        </View>
      ))}
      <Button
        theme={theme}
        label={tr("Notify on errors and approvals")}
        disabled={busy}
        selected={workspace.notify}
        action={() => save({ ...workspace, notify: !workspace.notify })}
      />
    </>
  );
}

export function AttentionNotice({
  signature,
  theme,
  show,
}: {
  signature: string;
  theme: Theme;
  show: () => void;
}) {
  const tr = useCopy();
  const [hidden, hide] = useState("");
  const c = surfaceColors(theme);
  const count = JSON.parse(signature).length;
  useEffect(() => {
    if (!count) hide("");
  }, [count]);
  if (!count || hidden === signature) return null;
  return (
    <View
      style={{
        flexDirection: "row",
        gap: 6,
        alignItems: "center",
        flexWrap: "wrap",
        backgroundColor: c.surface2,
        padding: 6,
        borderRadius: 8,
      }}
    >
      <Text accessibilityLiveRegion="assertive" style={{ color: c.foreground }}>
        {tr(
          count === 1
            ? "{count} chat needs approval or error review"
            : "{count} chats need approval or error review",
          { count },
        )}
      </Text>
      <Button label={tr("Inspect")} action={show} theme={theme} />
      <Button
        label={tr("Dismiss")}
        theme={theme}
        action={() => hide(signature)}
      />
    </View>
  );
}
