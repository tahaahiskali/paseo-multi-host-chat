import { Pressable, Text } from "react-native";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import type { UsageTone } from "./usage";

export type Theme = PluginScreenProps["theme"];

export function surfaceColors(theme: Theme) {
  const c = theme.colors;
  return {
    surface0: c.surface0,
    surface1: c.surface1 ?? c.surface0,
    surface2: c.surface2 ?? c.surface1 ?? c.surface0,
    border: c.border,
    foreground: c.foreground,
    foregroundMuted: c.foregroundMuted,
    accent: c.accent,
    accentForeground: c.accentForeground ?? c.surface0,
    statusSuccess: c.statusSuccess ?? c.accent,
    statusWarning: c.statusWarning ?? c.accent,
    statusDanger: c.statusDanger ?? c.foreground,
  };
}

export function toneColor(theme: Theme, tone: UsageTone): string {
  const c = surfaceColors(theme);
  if (tone === "ok") return c.statusSuccess;
  if (tone === "warning") return c.statusWarning;
  if (tone === "danger") return c.statusDanger;
  return c.foregroundMuted;
}

export function agentStatusColor(theme: Theme, status?: string): string {
  const c = surfaceColors(theme);
  if (status === "running") return c.accent;
  if (status === "idle") return c.statusSuccess;
  if (status === "initializing") return c.statusWarning;
  if (status === "error") return c.statusDanger;
  return c.foregroundMuted;
}

export function Button({
  label,
  theme,
  action,
  selected,
  disabled,
  danger,
  accessibilityLabel,
}: {
  label: string;
  theme: Theme;
  action(): void;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
}) {
  const colors = surfaceColors(theme);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={action}
      style={{
        flexShrink: 0,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 5,
        borderWidth: 1,
        borderColor: selected
          ? colors.accent
          : danger
            ? colors.statusDanger
            : colors.border,
        backgroundColor: selected ? colors.accent : colors.surface1,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Text
        numberOfLines={1}
        style={{
          fontSize: 11,
          fontWeight: selected ? "600" : "500",
          color: selected
            ? colors.accentForeground
            : danger
              ? colors.statusDanger
              : colors.foreground,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
