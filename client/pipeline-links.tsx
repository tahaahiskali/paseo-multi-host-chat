import { View, Text } from "react-native";
import { surfaceColors, type Theme } from "./controls";

// Row heights change with the instructions, live responses and device width.
// The left gutter is measured in the same coordinate space as the cards.
export function ReplyLinks({
  sources,
  positions,
  theme,
}: {
  sources: number[];
  positions: Record<number, number>;
  theme: Theme;
}) {
  const c = surfaceColors(theme);
  const colors = [c.accent, c.statusSuccess, c.statusWarning];
  return (
    <>
      {sources.map((from, to) => {
        if (
          from < 0 ||
          from >= to ||
          positions[from] == null ||
          positions[to] == null
        )
          return null;
        const start = positions[from] + 29,
          end = positions[to] + 20;
        if (end <= start) return null;
        const color = colors[from % colors.length];
        // Reuse a lane when multiple stages quote the same source.
        return (
          <View
            key={to}
            testID={`reply-link-${from + 1}-${to + 1}`}
            pointerEvents="none"
            style={{
              position: "absolute",
              top: start,
              height: end - start,
              left: 6 + (sources.length - 1 - from) * 5,
              width: 18 + from * 5,
              borderColor: color,
              borderTopWidth: 2,
              borderBottomWidth: 2,
              borderLeftWidth: 2,
              borderTopLeftRadius: 6,
              borderBottomLeftRadius: 6,
            }}
          >
            <View
              style={{
                position: "absolute",
                right: -2,
                top: -5,
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: color,
              }}
            />
            <Text
              style={{
                position: "absolute",
                right: -3,
                bottom: -9,
                fontSize: 14,
                lineHeight: 16,
                color,
              }}
            >
              ▶
            </Text>
          </View>
        );
      })}
    </>
  );
}
