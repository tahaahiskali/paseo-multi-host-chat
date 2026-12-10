import { Pressable, Text } from "react-native";
import type { PluginScreenProps } from "@getpaseo/plugin/client";

export type Theme = PluginScreenProps["theme"];
export function Button({
  label,
  theme,
  action,
  selected,
  disabled,
  accessibilityLabel,
}: {
  label: string;
  theme: Theme;
  action(): void;
  selected?: boolean;
  disabled?: boolean;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      disabled={disabled}
      onPress={action}
      style={{
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 5,
        borderWidth: 1,
        borderColor: selected ? theme.colors.accent : theme.colors.border,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <Text
        style={{
          fontSize: 11,
          color: selected ? theme.colors.accent : theme.colors.foregroundMuted,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );
}
