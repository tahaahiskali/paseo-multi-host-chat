import { useCopy } from "./locales/language";
import { useEffect, useRef, type ReactNode } from "react";
import { Platform, View, Text } from "react-native";
import { Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { Button, surfaceColors, type Theme } from "./controls";

type Props = {
  theme: Theme;
  title: string;
  comparing: boolean;
  busy: boolean;
  close: () => void;
  children: ReactNode;
};

export function TaskDialog({
  theme,
  title,
  comparing,
  busy,
  close,
  children,
}: Props) {
  const tr = useCopy();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);
  const c = surfaceColors(theme);
  if (Platform.OS !== "web") {
    return (
      <Modal
        title={title}
        open
        onOpenChange={(v) => {
          if (!v && !busy) close();
        }}
      >
        <Modal.Content scrollable={false} style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1, minHeight: 180 }}>
            {children}
          </ScrollView>
          <Button
            theme={theme}
            label={tr("Close")}
            disabled={busy}
            action={close}
          />
        </Modal.Content>
      </Modal>
    );
  }
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      onClick={(e) => {
        if (e.target !== ref.current || busy) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          close();
      }}
      style={{
        border: "1px solid " + c.border,
        color: c.foreground,
        background: c.surface0,
        padding: 0,
        margin: "auto",
        boxSizing: "border-box",
        width: comparing ? "min(1180px, 95vw)" : "min(760px, 95vw)",
        maxWidth: "95vw",
        maxHeight: "90dvh",
        borderRadius: 15,
        boxShadow: "0 15px 70px #0004, 0 0 0 100vmax #10182855",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          maxHeight: "calc(90dvh - 2px)",
        }}
      >
        <View
          style={{
            paddingHorizontal: 20,
            paddingVertical: 14,
            borderBottomWidth: 1,
            borderColor: c.border,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ fontSize: 17, fontWeight: "600", color: c.foreground }}
          >
            {title}
          </Text>
          <Button
            label={tr("Close")}
            variant="plain"
            icon="X"
            iconOnly
            theme={theme}
            disabled={busy}
            action={close}
          />
        </View>
        <div
          key={title}
          style={{
            minHeight: 0,
            overflowY: "auto",
            padding: "10px",
            overscrollBehavior: "contain",
          }}
        >
          {children}
        </div>
      </div>
    </dialog>
  );
}
