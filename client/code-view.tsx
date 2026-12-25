import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Platform, Text, View } from "react-native";
import * as PaseoUi from "@getpaseo/plugin/client/ui";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import {
  codePalette,
  highlightSource,
  type CodeLanguage,
} from "./code-highlight";
import { Button, surfaceColors, type Theme } from "./controls";
import { useCopy } from "./locales/language";

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    const sdkCopy = (PaseoUi as { copyText?: (value: string) => Promise<void> }).copyText;
    if (typeof sdkCopy === "function") {
      await sdkCopy(text);
      return true;
    }
    if (
      Platform.OS === "web" &&
      typeof navigator !== "undefined" &&
      typeof navigator.clipboard?.writeText === "function"
    ) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {}
  return false;
}

export function CodeView({
  text,
  filePath,
  language,
  theme,
  testID,
  truncated,
  truncatedLabel,
  extraActions,
}: {
  text: string;
  filePath: string;
  language?: CodeLanguage;
  theme: Theme;
  testID?: string;
  truncated?: boolean;
  truncatedLabel?: string;
  extraActions?: ReactNode;
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCopied(false);
  }, [filePath, language]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  const highlighted = useMemo(
    () => highlightSource(text, filePath, language),
    [text, filePath, language],
  );
  const palette = useMemo(
    () => codePalette(colors.surface0, colors.foreground, colors.foregroundMuted),
    [colors.surface0, colors.foreground, colors.foregroundMuted],
  );

  const gutterChars = Math.max(2, String(highlighted.lineCount).length);
  const gutterWidth = gutterChars * 8 + 14;
  const nativeMono = Platform.OS === "ios" ? "Menlo" : "monospace";

  function handleCopy() {
    void copyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    });
  }

  return (
    <View style={{ flex: 1, minHeight: 0, gap: 6 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text
            testID="mhc-code-lang"
            style={{
              fontSize: 10,
              fontWeight: "600",
              color: colors.foregroundMuted,
              backgroundColor: colors.surface2,
              paddingHorizontal: 6,
              paddingVertical: 2,
              borderRadius: 4,
            }}
          >
            {highlighted.label}
          </Text>
          <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>
            {tr("{count} lines", { count: highlighted.lineCount })}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {extraActions}
          <Button
            label={copied ? tr("Copied") : tr("Copy")}
            icon={copied ? "Check" : "Copy"}
            variant="plain"
            dense
            theme={theme}
            action={handleCopy}
          />
        </View>
      </View>

      {truncated && (
        <Text style={{ fontSize: 11, color: colors.statusWarning }}>
          {truncatedLabel ?? tr("Preview truncated.")}
        </Text>
      )}
      {highlighted.plainFallback && (
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
          {tr("Plain text shown for large files.")}
        </Text>
      )}

      {highlighted.largePlain ? (
        Platform.OS === "web" ? (
          <pre
            data-testid={testID}
            data-language={highlighted.language}
            data-large-plain="true"
            style={{
              flex: 1,
              minHeight: 0,
              margin: 0,
              overflow: "auto",
              borderRadius: 6,
              border: `1px solid ${colors.border}`,
              backgroundColor: colors.surface0,
              color: colors.foreground,
              fontFamily:
                'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
              fontSize: 12,
              lineHeight: "18px",
              padding: "8px 10px",
              whiteSpace: "pre",
            }}
          >
            {text}
          </pre>
        ) : (
          <ScrollView
            style={{
              flex: 1,
              minHeight: 0,
              borderRadius: 6,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.surface0,
            }}
            contentContainerStyle={{ padding: 10 }}
          >
            <Text
              testID={testID}
              selectable
              style={{
                fontFamily: nativeMono,
                fontSize: 12,
                lineHeight: 17,
                color: colors.foreground,
              }}
            >
              {text}
            </Text>
          </ScrollView>
        )
      ) : Platform.OS === "web" ? (
        <div
          data-testid={testID}
          data-language={highlighted.language}
          style={{
            flex: 1,
            minHeight: 0,
            overflow: "auto",
            borderRadius: 6,
            border: `1px solid ${colors.border}`,
            backgroundColor: colors.surface0,
            fontFamily:
              'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
            fontSize: 12,
            lineHeight: "18px",
            paddingTop: 6,
            paddingBottom: 6,
          }}
        >
          <div style={{ minWidth: "max-content" }}>
            {highlighted.lines.map((line) => (
              <div
                key={line.number}
                data-line-tone={line.rowTone}
                style={{
                  display: "flex",
                  flexDirection: "row",
                  alignItems: "stretch",
                  backgroundColor: line.rowTone
                    ? palette.rowBg[line.rowTone]
                    : "transparent",
                  paddingRight: 10,
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: gutterWidth,
                    flexShrink: 0,
                    textAlign: "right",
                    paddingRight: 8,
                    marginRight: 8,
                    borderRight: `1px solid ${colors.border}`,
                    color: colors.foregroundMuted,
                    opacity: 0.72,
                    userSelect: "none",
                    boxSizing: "border-box",
                  }}
                >
                  {line.number}
                </span>
                <span style={{ whiteSpace: "pre", flex: 1 }}>
                  {line.tokens.length === 0
                    ? "\n"
                    : line.tokens.map((tok, idx) => (
                        <span
                          key={idx}
                          data-token={tok.kind}
                          style={{
                            color: palette.tokens[tok.kind],
                            fontStyle:
                              tok.kind === "comment" ? "italic" : "normal",
                            fontWeight:
                              tok.kind === "keyword" ||
                              tok.kind === "section" ||
                              tok.kind === "diffHunk"
                                ? 600
                                : 400,
                          }}
                        >
                          {tok.text}
                        </span>
                      ))}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <ScrollView
          style={{
            flex: 1,
            minHeight: 0,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface0,
          }}
          contentContainerStyle={{ paddingVertical: 6 }}
        >
          <View testID={testID}>
            {highlighted.lines.map((line) => (
              <View
                key={line.number}
                style={{
                  flexDirection: "row",
                  paddingHorizontal: 8,
                  backgroundColor: line.rowTone
                    ? palette.rowBg[line.rowTone]
                    : "transparent",
                }}
              >
                <Text
                  style={{
                    width: gutterWidth - 8,
                    textAlign: "right",
                    marginRight: 8,
                    fontFamily: nativeMono,
                    fontSize: 11,
                    lineHeight: 17,
                    color: colors.foregroundMuted,
                  }}
                >
                  {line.number}
                </Text>
                <Text
                  selectable
                  style={{
                    flex: 1,
                    fontFamily: nativeMono,
                    fontSize: 12,
                    lineHeight: 17,
                    color: colors.foreground,
                  }}
                >
                  {line.tokens.length === 0
                    ? " "
                    : line.tokens.map((tok, idx) => (
                        <Text
                          key={idx}
                          style={{
                            color: palette.tokens[tok.kind],
                            fontWeight:
                              tok.kind === "keyword" ||
                              tok.kind === "section" ||
                              tok.kind === "diffHunk"
                                ? "600"
                                : "400",
                          }}
                        >
                          {tok.text}
                        </Text>
                      ))}
                </Text>
              </View>
            ))}
          </View>
        </ScrollView>
      )}
    </View>
  );
}
