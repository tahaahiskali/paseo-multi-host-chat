import { useState } from "react";
import { Platform, Pressable, Text } from "react-native";
import { Icon } from "@getpaseo/plugin/client/ui";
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

type ButtonProps = {
  label: string;
  theme: Theme;
  action(): void;
  selected?: boolean;
  disabled?: boolean;
  danger?: boolean;
  accessibilityLabel?: string;
  icon?: string;
  iconOnly?: boolean;
  dense?: boolean;
  variant?: "default" | "plain" | "primary" | "segment";
  hint?: string;
};

// Keep a readable label on clients without the optional icon renderer.
export function Button({
  label,
  theme,
  action,
  selected,
  disabled,
  danger,
  accessibilityLabel,
  icon,
  iconOnly,
  dense,
  variant = "default",
  hint,
}: ButtonProps) {
  const [focusVisible, setFocusVisible] = useState(false);
  const c = surfaceColors(theme);
  const filled = variant === "primary" || (selected && variant !== "segment");
  const idle = variant === "plain" || variant === "segment";
  const fg = filled
    ? c.accentForeground
    : danger
      ? c.statusDanger
      : idle && !selected
        ? c.foregroundMuted
        : c.foreground;
  const bg = filled
    ? c.accent
    : selected
      ? c.surface0
      : idle
        ? "transparent"
        : c.surface1;
  const border = filled
    ? c.accent
    : idle && !selected
      ? "transparent"
      : c.border;
  const name = accessibilityLabel ?? label;
  const useIcon = !!icon && !!Icon;
  const only = useIcon && iconOnly;
  const content = (
    <>
      {useIcon && <Icon name={icon} size={only ? 15 : 14} color={fg} />}
      {!only && (
        <Text
          numberOfLines={1}
          style={{
            fontSize: 12,
            fontWeight: selected || filled ? "600" : "500",
            color: fg,
          }}
        >
          {label}
        </Text>
      )}
    </>
  );
  const shared = {
    flexShrink: 0,
    gap: 5,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    flexDirection: "row" as const,
    borderRadius: 6,
    opacity: disabled ? 0.48 : 1,
  };
  if (Platform.OS === "web") {
    const ringVisible = focusVisible && !disabled;
    const baseShadow =
      variant === "segment" && selected ? "0 1px 3px #00000012" : "none";
    return (
      <button
        type="button"
        disabled={disabled}
        aria-label={name}
        aria-pressed={selected}
        title={hint ?? name}
        onClick={action}
        onPointerDown={() => setFocusVisible(false)}
        onPointerEnter={(e) => {
          if (!disabled)
            e.currentTarget.style.boxShadow = "inset 0 0 0 1px " + c.accent;
        }}
        onPointerLeave={(e) => {
          e.currentTarget.style.boxShadow = baseShadow;
        }}
        onFocus={(e) => {
          let visible = true;
          try {
            visible = e.currentTarget.matches(":focus-visible");
          } catch {}
          setFocusVisible(visible);
        }}
        onBlur={() => setFocusVisible(false)}
        style={{
          ...shared,
          display: "inline-flex",
          font: "inherit",
          maxWidth: "100%",
          boxSizing: "border-box",
          padding: only ? "0" : dense ? "4px" : "4px 9px",
          minHeight: only ? 28 : 29,
          minWidth: only ? 28 : undefined,
          cursor: disabled ? "default" : "pointer",
          border: "1px solid " + border,
          backgroundColor: bg,
          boxShadow: baseShadow,
          outline: ringVisible ? "2px solid " + c.accent : "none",
          outlineOffset: 2,
          transition: "background-color 100ms ease",
        }}
      >
        {content}
      </button>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={action}
      style={{
        ...shared,
        paddingHorizontal: dense ? 4 : 9,
        minHeight: 37,
        borderWidth: 1,
        borderColor: border,
        backgroundColor: bg,
      }}
    >
      {content}
    </Pressable>
  );
}
