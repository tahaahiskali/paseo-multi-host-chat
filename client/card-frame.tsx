import { useCopy } from "./locales/language";
import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { Platform, View, Text } from "react-native";
import { surfaceColors, type Theme } from "./controls";

export function useCardMove() {
  const [selectedMoveKey, setSelectedMoveKey] = useState("");
  const [draggingKey, setDraggingKey] = useState("");
  const [dragOverKey, setDragOverKey] = useState("");
  const draggingKeyRef = useRef("");

  function clearDragState() {
    setSelectedMoveKey("");
    setDraggingKey("");
    setDragOverKey("");
    draggingKeyRef.current = "";
  }
  return {
    selectedMoveKey,
    setSelectedMoveKey,
    draggingKey,
    setDraggingKey,
    dragOverKey,
    setDragOverKey,
    draggingKeyRef,
    clearDragState,
  };
}

type Props = {
  order: string[];
  panelId: string;
  theme: Theme;
  selected: boolean;
  hostTint: string;
  hostLabel: string;
  editing: boolean;
  canReorder: boolean;
  move: ReturnType<typeof useCardMove>;
  activate: (id: string) => void;
  swap: (from: string, to: string) => Promise<void>;
  identity: ReactNode;
  actions: ReactNode;
  children: ReactNode;
};
export function CardFrame({
  order,
  panelId: key,
  theme,
  selected,
  hostTint,
  hostLabel,
  editing,
  canReorder,
  move,
  activate: setActiveKey,
  swap: handleSwapPanels,
  identity: identityNode,
  actions: headerActions,
  children: chatBody,
}: Props) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  const {
    selectedMoveKey,
    setSelectedMoveKey,
    draggingKey,
    setDraggingKey,
    dragOverKey,
    setDragOverKey,
    draggingKeyRef,
  } = move;
  const isSelected = canReorder && selectedMoveKey === key;
  const isSwapTarget = canReorder && !!selectedMoveKey && !isSelected;
  const isDragging = canReorder && draggingKey === key;
  const highlighted =
    isSelected || (canReorder && dragOverKey === key && !isDragging);
  const edgeColor = highlighted ? colors.accent : colors.border;
  function select() {
    if (!canReorder) return;
    if (!selectedMoveKey) setSelectedMoveKey(key);
    else if (isSelected) setSelectedMoveKey("");
    else void handleSwapPanels(selectedMoveKey, key);
  }
  if (Platform.OS === "web") {
    return (
      <div
        data-testid="mhc-card"
        tabIndex={-1}
        onFocusCapture={() => setActiveKey(key)}
        onClick={() => setActiveKey(key)}
        data-panel-key={key}
        onDragOver={(event: DragEvent<HTMLDivElement>) => {
          if (!canReorder) return;
          const activeDrag = draggingKeyRef.current;
          if (!activeDrag || activeDrag === key) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          if (dragOverKey !== key) setDragOverKey(key);
        }}
        onDragLeave={(event: DragEvent<HTMLDivElement>) => {
          if (
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )
            return;
          if (dragOverKey === key) setDragOverKey("");
        }}
        onDrop={(event: DragEvent<HTMLDivElement>) => {
          if (!canReorder) return;
          const activeDrag = draggingKeyRef.current;
          if (!activeDrag || activeDrag === key) return;
          event.preventDefault();
          event.stopPropagation();
          void handleSwapPanels(activeDrag, key);
        }}
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          position: "relative",
          boxSizing: "border-box",
          borderTop: `1px solid ${edgeColor}`,
          borderRight: `1px solid ${edgeColor}`,
          borderBottom: `1px solid ${edgeColor}`,
          borderLeft: `3px solid ${hostTint}`,
          boxShadow: "0 1px 2px #00000009",
          outline: highlighted
            ? `2px solid ${colors.accent}`
            : isSwapTarget
              ? `1px dashed ${colors.accent}`
              : "none",
          outlineOffset: -2,
          borderRadius: 10,
          overflow: "hidden",
          containerType: "size",
          backgroundColor: colors.surface0,
          opacity: isDragging ? 0.6 : 1,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            flexWrap: editing ? "wrap" : "nowrap",
            gap: 5,
            paddingHorizontal: 8,
            paddingVertical: 4,
            borderBottomWidth: 1,
            borderColor: highlighted ? colors.accent : colors.border,
            backgroundColor:
              selected && !editing ? colors.surface2 : colors.surface1,
          }}
        >
          <div
            data-testid="mhc-drag-handle"
            draggable={canReorder}
            role={canReorder ? "button" : undefined}
            tabIndex={canReorder ? 0 : undefined}
            aria-label={
              canReorder
                ? isSelected
                  ? tr("Selected card to move")
                  : isSwapTarget
                    ? tr("Swap selected card into this position")
                    : tr("Drag or click to reorder card")
                : undefined
            }
            title={
              canReorder
                ? tr("Drag onto another card or click two cards to swap")
                : tr("Left stripe: {host} · Dot: chat status", {
                    host: hostLabel,
                  })
            }
            onDragStart={(event: DragEvent<HTMLDivElement>) => {
              if (!canReorder) return;
              draggingKeyRef.current = key;
              setDraggingKey(key);
              setSelectedMoveKey("");
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("application/x-mhc-panel", key);
            }}
            onDragEnd={() => {
              draggingKeyRef.current = "";
              setDraggingKey("");
              setDragOverKey("");
            }}
            onClick={select}
            onKeyDown={(event) => {
              if (!canReorder) return;
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                select();
              }
            }}
            style={{
              display: "flex",
              flex: editing ? "1 1 130px" : 1,
              minWidth: 0,
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              cursor: canReorder
                ? isDragging
                  ? "grabbing"
                  : isSwapTarget
                    ? "pointer"
                    : "grab"
                : "default",
              userSelect: canReorder ? "none" : "auto",
            }}
          >
            {canReorder && (
              <Text
                style={{
                  fontSize: 12,
                  color: highlighted ? colors.accent : colors.foregroundMuted,
                  fontWeight: "700",
                  lineHeight: 14,
                }}
              >
                ⋮⋮
              </Text>
            )}
            {identityNode}
          </div>
          {editing ? (
            <div
              style={{
                display: "flex",
                gap: 4,
                minWidth: 0,
                maxWidth: "100%",
                flexWrap: "wrap",
              }}
            >
              {headerActions}
            </div>
          ) : (
            headerActions
          )}
        </View>
        {canReorder &&
          dragOverKey === key &&
          draggingKey &&
          draggingKey !== key && (
            <div
              aria-live="polite"
              style={{
                position: "absolute",
                inset: 8,
                zIndex: 8,
                pointerEvents: "none",
                display: "grid",
                placeItems: "center",
                borderRadius: 10,
                background: colors.surface1,
                opacity: 0.94,
                color: colors.foreground,
                border: "2px dashed " + colors.accent,
              }}
            >
              {tr("Swap with card")} {order.indexOf(draggingKey) + 1}{" "}
              {tr("· Drop here")}
            </div>
          )}
        {chatBody}
      </div>
    );
  }

  return (
    <View
      testID="mhc-card"
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        borderWidth: 1,
        borderColor: edgeColor,
        borderLeftWidth: 3,
        borderLeftColor: hostTint,
        borderRadius: 7,
        overflow: "hidden",
        backgroundColor: colors.surface0,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 5,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderBottomWidth: 1,
          borderColor: highlighted ? colors.accent : colors.border,
          backgroundColor:
            selected && !editing ? colors.surface2 : colors.surface1,
        }}
      >
        {identityNode}
        {headerActions}
      </View>
      {chatBody}
    </View>
  );
}
