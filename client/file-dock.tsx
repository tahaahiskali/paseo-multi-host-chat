import { useEffect, useState, type ReactNode } from "react";
import { View, Text, Platform } from "react-native";
import type { AgentRef } from "@getpaseo/plugin/client";
import { BoardModal, useCopy } from "./locales/language";
import { Button, surfaceColors, type Theme } from "./controls";
import { FilesPanel, type FilesPanelTab } from "./files-panel";

export function FileDock({
  children, agent, host, theme, pinned, togglePin, close, narrow,
}: {
  children: ReactNode;
  agent?: AgentRef;
  host: string;
  theme: Theme;
  pinned: boolean;
  togglePin(): void;
  close(): void;
  narrow: boolean;
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const [width, measure] = useState(0);
  const [desired, resize] = useState(360);
  const [tab, setTab] = useState<FilesPanelTab>("files");
  useEffect(() => {
    if (!host) setTab("files");
  }, [host]);
  const max = Math.max(280, width - 440);
  const size = Math.min(desired, max);
  const clamp = (value: number) => Math.max(280, Math.min(max, value));
  const sheet = narrow || width < 760;
  const panel = !host ? null : agent ? (
    <FilesPanel
      key={agent.key}
      agent={agent}
      host={host}
      theme={theme}
      tab={tab}
      onTabChange={setTab}
      close={close}
      extra={
        <Button
          label={pinned ? tr("Follow chat") : tr("Pin project")}
          icon={pinned ? "PinOff" : "Pin"}
          iconOnly
          theme={theme}
          variant="plain"
          selected={pinned}
          action={togglePin}
        />
      }
    />
  ) : (
    <View style={{ gap: 8, padding: 12 }}>
      <Text style={{ color: colors.foreground }}>{host}</Text>
      <Text style={{ color: colors.foregroundMuted }}>{tr("Files unavailable on this host.")}</Text>
      <Button label={tr("Close files")} theme={theme} action={close} />
    </View>
  );
  return (
    <View
      style={{ flex: 1, flexDirection: "row", minHeight: 0, minWidth: 0 }}
      onLayout={e => measure(e.nativeEvent.layout.width)}
    >
      <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>{children}</View>
      {panel && width > 0 && (sheet ? (
        <BoardModal title={tr("Files")} close={close}>{panel}</BoardModal>
      ) : (
        <>
          {Platform.OS === "web" && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label={tr("Resize files panel")}
              aria-valuemin={280} aria-valuemax={max} aria-valuenow={Math.round(size)}
              tabIndex={0}
              style={{ width: 8, cursor: "col-resize", touchAction: "none" }}
              onPointerDown={e => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={e => {
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  const right = e.currentTarget.parentElement!.getBoundingClientRect().right;
                  resize(clamp(right - e.clientX - 4));
                }
              }}
              onKeyDown={e => {
                if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
                e.preventDefault();
                resize(clamp(size + (e.key === "ArrowLeft" ? 32 : -32)));
              }}
            />
          )}
          <View testID="mhc-files" style={{
            width: size, minHeight: 0, overflow: "hidden", borderWidth: 1,
            borderColor: colors.border, borderRadius: 10, backgroundColor: colors.surface1,
          }}>{panel}</View>
        </>
      ))}
    </View>
  );
}
