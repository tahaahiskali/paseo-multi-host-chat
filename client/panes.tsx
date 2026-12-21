import { useCopy } from "./locales/language";
import { Fragment, type ReactNode, type PointerEvent } from "react";
import { Platform, View } from "react-native";
import {
  panelKey,
  partitionBoardRows,
  hostGroups,
  partitionTallLayout,
  resizePair,
  type Board,
  type Panel,
} from "./layout";

type Sizes = NonNullable<Board["sizes"]>;
interface Part {
  id: string;
  content: ReactNode;
}
interface SplitProps {
  name: string;
  parts: Part[];
  vertical?: boolean;
  sizes: Sizes;
  save: (sizes: Sizes) => void;
  initial?: number[];
  editable: boolean;
  accent: string;
}
function Split({
  name,
  parts,
  vertical = false,
  sizes,
  save,
  initial,
  editable,
  accent,
}: SplitProps) {
  const tr = useCopy();
  const weights =
    sizes[name]?.length === parts.length
      ? sizes[name]
      : (initial ?? parts.map(() => 1));
  const direction = vertical ? "column" : "row";
  if (Platform.OS !== "web")
    return (
      <View style={{ flex: 1, flexDirection: direction, gap: 6 }}>
        {parts.map((p, i) => (
          <View
            key={p.id}
            style={{ flex: weights[i], minHeight: 0, minWidth: 0 }}
          >
            {p.content}
          </View>
        ))}
      </View>
    );
  function drag(event: PointerEvent<HTMLDivElement>, i: number) {
    if (event.button !== 0) return;
    const bar = event.currentTarget;
    const parent = bar.parentElement!;
    const nodes = Array.from(parent.children).filter((n): n is HTMLDivElement =>
      n.hasAttribute("data-cell"),
    );
    const start = vertical ? event.clientY : event.clientX;
    const length = vertical ? parent.clientHeight : parent.clientWidth;
    if (length <= 0) return;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    let current = weights;
    const paint = (values: number[]) =>
      nodes.forEach((node, index) => (node.style.flex = String(values[index])));
    bar.onpointermove = (e) => {
      current = resizePair(
        weights,
        i,
        ((vertical ? e.clientY : e.clientX) - start) / length,
        (vertical ? 110 : 160) / length,
      );
      paint(current);
    };
    const finish = (commit: boolean) => {
      bar.onpointermove = null;
      bar.onpointerup = null;
      bar.onpointercancel = null;
      bar.onlostpointercapture = null;
      paint(weights);
      if (commit && current !== weights) save({ ...sizes, [name]: current });
    };
    bar.onpointerup = () => finish(true);
    bar.onpointercancel = bar.onlostpointercapture = () => finish(false);
  }
  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        display: "flex",
        flexDirection: direction,
      }}
    >
      {parts.map((part, i) => (
        <Fragment key={part.id}>
          {i > 0 && (
            <div
              key={editable ? "resize" : "gap"}
              data-split={vertical ? "rows" : "columns"}
              {...(editable
                ? {
                    role: "separator",
                    "aria-label": vertical
                      ? tr("Resize rows")
                      : tr("Resize columns"),
                    "aria-orientation": vertical
                      ? ("horizontal" as const)
                      : ("vertical" as const),
                    "aria-valuenow": Math.round(
                      (100 * weights[i - 1]) / (weights[i - 1] + weights[i]),
                    ),
                    "aria-valuemin": 0,
                    "aria-valuemax": 100,
                    title: tr("Drag or use arrow keys to resize"),
                    tabIndex: 0,
                  }
                : { "aria-hidden": true })}
              style={{
                flex: "0 0 6px",
                background: "transparent",
                touchAction: editable ? "none" : "auto",
                cursor: editable
                  ? vertical
                    ? "row-resize"
                    : "col-resize"
                  : "default",
              }}
              onPointerEnter={(e) => {
                if (editable) e.currentTarget.style.background = accent;
              }}
              onPointerLeave={(e) => {
                e.currentTarget.style.background = "transparent";
              }}
              onPointerDown={(e) => {
                if (editable) drag(e, i - 1);
                // A mouse drag starting in the gutter can otherwise drop a
                // page selection into a neighboring composer. Keep touch scrolling.
                else if (e.pointerType === "mouse" && e.button === 0)
                  e.preventDefault();
              }}
              onKeyDown={(e) => {
                if (!editable) return;
                const delta =
                  e.key === (vertical ? "ArrowDown" : "ArrowRight")
                    ? 1
                    : e.key === (vertical ? "ArrowUp" : "ArrowLeft")
                      ? -1
                      : 0;
                if (delta) {
                  e.preventDefault();
                  save({
                    ...sizes,
                    [name]: resizePair(weights, i - 1, 0.04 * delta, 0.12),
                  });
                }
              }}
            />
          )}
          <div
            data-cell=""
            style={{
              display: "flex",
              flexDirection: "column",
              flex: weights[i],
              minHeight: 0,
              minWidth: 0,
            }}
          >
            {part.content}
          </div>
        </Fragment>
      ))}
    </div>
  );
}

export function Panes({
  board,
  panels,
  spotlight,
  minimum,
  card,
  save,
  editable,
  accent,
  narrow,
}: {
  board: Board;
  panels: Panel[];
  spotlight: string;
  minimum: number;
  card: (p: Panel) => ReactNode;
  save: (sizes: Sizes) => void;
  editable: boolean;
  accent: string;
  narrow: boolean;
}) {
  const star = panels.find((p) => panelKey(p) === spotlight);
  const ordered = star ? [star, ...panels.filter((p) => p !== star)] : panels;
  const split = star ? "tall-left" : board.arrangement;
  const tall =
    split === "grid" || split === "hosts" || narrow
      ? null
      : partitionTallLayout(ordered, split, star ? 2 : board.columns);
  const rows =
    tall?.secondaryRows ??
    partitionBoardRows(ordered, narrow ? 1 : board.columns);
  const props = {
    sizes: star || narrow ? {} : (board.sizes ?? {}),
    editable: editable && !star && !narrow,
    accent,
    save,
  };
  if (split === "hosts" && !narrow) {
    const groups = hostGroups(ordered);
    const columns = groups.map((group, i) => ({
      id: group[0].hostId,
      content: (
        <Split
          {...props}
          name={"host-" + i}
          vertical
          parts={group.map((panel) => ({
            id: panelKey(panel),
            content: card(panel),
          }))}
        />
      ),
    }));
    const height = Math.max(...groups.map((g) => g.length)) * (minimum + 6) - 6;
    return (
      <View style={{ flex: 1, minHeight: 0, overflow: "scroll" }}>
        <View
          testID="mhc-hosts"
          style={{
            flex: 1,
            minHeight: height,
            minWidth: groups.length * 240,
            flexDirection: "row",
          }}
        >
          <Split {...props} name="hosts" parts={columns} />
        </View>
      </View>
    );
  }
  const rowParts = rows.map((row, i) => ({
    id: String(i),
    content: (
      <View testID="mhc-row" style={{ flex: 1, minHeight: 0, minWidth: 0 }}>
        <Split
          {...props}
          name={"row-" + i}
          parts={row.map((p) => ({ id: panelKey(p), content: card(p) }))}
        />
      </View>
    ),
  }));
  const stack = <Split {...props} name="rows" vertical parts={rowParts} />;
  const primary = tall
    ? {
        id: "primary",
        content: (
          <View
            testID="mhc-tall-pane"
            style={{ flex: 1, minWidth: 0, minHeight: 0 }}
          >
            {card(tall.primary)}
          </View>
        ),
      }
    : null;
  const side = {
    id: "stack",
    content: (
      <View
        testID="mhc-stack-pane"
        style={{ flex: 1, minWidth: 0, minHeight: 0, overflow: "scroll" }}
      >
        <View style={{ flex: 1, minHeight: star ? rows.length * 150 : 0 }}>
          {stack}
        </View>
      </View>
    ),
  };
  const height = star ? minimum : rows.length * (minimum + 6) - 6;
  return (
    <View style={{ flex: 1, minHeight: 0, overflow: "scroll" }}>
      <View
        testID={tall ? "mhc-tall-layout" : "mhc-grid"}
        style={{ flex: 1, minHeight: Math.max(0, height) }}
      >
        {tall && primary ? (
          <Split
            {...props}
            name="sides"
            parts={tall.side === "left" ? [primary, side] : [side, primary]}
            initial={
              star
                ? [2, 1]
                : tall.side === "left"
                  ? [tall.primaryFlex, tall.secondaryFlex]
                  : [tall.secondaryFlex, tall.primaryFlex]
            }
          />
        ) : (
          stack
        )}
      </View>
    </View>
  );
}
