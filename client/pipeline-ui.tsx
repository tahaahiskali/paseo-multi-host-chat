import { useCopy } from "./locales/language";
import { useState, useEffect, useRef } from "react";
import { Text, View, TextInput } from "react-native";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { Button, surfaceColors, type Theme } from "./controls";
import { panelKey } from "./layout";
import { ReplyLinks } from "./pipeline-links";
import {
  replySources,
  INVALID_SOURCE,
  preparePlan,
  runPlan,
  type Plan,
  type StepState,
} from "./pipeline";
import type { Target, Dispatch } from "./collaboration";

export function Pipeline({
  theme,
  selected,
  busy,
  setBusy,
  back,
  compare,
  record,
  context,
  setContext,
}: {
  theme: Theme;
  selected: Target[];
  busy: boolean;
  setBusy: (v: boolean) => void;
  back: () => void;
  compare: (targets: Dispatch[]) => void;
  record: (plan: Plan, step: number, status: StepState) => void;
  context: string;
  setContext: (s: string) => void;
}) {
  const tr = useCopy();
  const [plan, review] = useState<Plan>();
  const [steps, configure] = useState(
    // Seed the editable instruction once. Later locale changes must preserve it.
    () =>
      selected.map((target, i) => ({
        target,
        source: i === 0 ? null : panelKey(selected[i - 1]),
        instruction:
          i === 0
            ? tr("Propose an implementation and explain how to verify it.")
            : i === 1
              ? tr("Review the proposal and list any concrete defects.")
              : tr(
                  "Check the preceding result and propose tests for missing cases.",
                ),
      })),
  );
  const dependencies = replySources(steps);
  const [visual, setVisual] = useState(false);
  // Web observes size changes, but a row can move without resizing.
  // Subscribe from mount and derive offsets by identity after every reorder.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const gap = 10;
  const positions: Record<number, number> = {};
  let offset = 0;
  for (const [i, step] of steps.entries()) {
    const height = heights[panelKey(step.target)];
    if (!height) break;
    positions[i] = offset;
    offset += height + gap;
  }
  const [expanded, expand] = useState<string | null>(null);
  const invalid = dependencies.includes(INVALID_SOURCE);
  function move(i: number, delta: number) {
    configure((prev) => {
      const next = prev.slice();
      const to = i + delta;
      if (!next[to]) return prev;
      [next[i], next[to]] = [next[to], next[i]];
      return next;
    });
    warn("");
  }
  const [progress, update] = useState<
    Record<number, { state: StepState; excerpt: string }>
  >({});
  const [error, warn] = useState("");
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const c = surfaceColors(theme);
  const text = { color: c.foreground, fontSize: 13 };
  const input = {
    ...text,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 6,
    padding: 8,
    minHeight: 58,
  };
  const started = !!Object.keys(progress).length;
  async function start() {
    if (!plan || controller.current || started) return;
    const run = new AbortController();
    controller.current = run;
    setBusy(true);
    try {
      await runPlan(plan, getPaseoClient, run.signal, (i, state, answer) => {
        update((prev) => ({
          ...prev,
          [i]: { state, excerpt: answer ? answer.slice(0, 160) : "" },
        }));
        record(plan, i, state);
      });
    } catch (e) {
      if (!run.signal.aborted)
        warn(
          e instanceof Error
            ? e.message
            : "Could not continue. Inspect the last chat.",
        );
    } finally {
      if (!run.signal.aborted) setBusy(false);
      controller.current = null;
    }
  }
  return (
    <>
      <View
        style={{
          flexDirection: "row",
          gap: 6,
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <Button
          theme={theme}
          label={tr("List")}
          selected={!visual}
          action={() => setVisual(false)}
        />
        <Button
          theme={theme}
          label={tr("Visual")}
          selected={visual}
          action={() => setVisual(true)}
        />
        {visual && (
          <Text style={{ ...text, flexShrink: 1 }}>
            {tr("Numbers show order. Arrows show which reply is shared.")}
          </Text>
        )}
      </View>
      <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
        {tr(
          "Steps run in order. Each chat receives the context below and only the reply you select. Keep this window open.",
        )}
      </Text>
      <Text style={{ ...text, fontWeight: "600" }}>{tr("Shared context")}</Text>
      {plan ? (
        <Text selectable style={text}>
          {plan.context}
        </Text>
      ) : (
        <TextInput
          style={input}
          accessibilityLabel={tr("Pipeline context")}
          placeholder={tr("Shared context and objective")}
          placeholderTextColor={c.foregroundMuted}
          value={context}
          onChangeText={setContext}
          multiline
        />
      )}
      <View style={{ gap, paddingLeft: visual ? 19 + steps.length * 5 : 0 }}>
        {visual && (
          <ReplyLinks
            theme={theme}
            sources={dependencies}
            positions={positions}
          />
        )}
        {steps.map(({ target, instruction }, i) => (
          <View
            key={panelKey(target)}
            onLayout={(e) => {
              const key = panelKey(target);
              const height = e.nativeEvent.layout.height;
              setHeights((previous) =>
                previous[key] === height
                  ? previous
                  : { ...previous, [key]: height },
              );
            }}
            style={{
              gap: 6,
              borderWidth: visual ? 1 : 0,
              borderColor:
                dependencies[i] === INVALID_SOURCE
                  ? c.statusDanger
                  : expanded === panelKey(target) && !plan
                    ? c.accent
                    : c.border,
              padding: 13,
              backgroundColor: c.surface2,
              borderRadius: 8,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                flexWrap: "wrap",
              }}
            >
              <View
                style={{
                  borderRadius: 12,
                  height: 24,
                  width: 24,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: c.accent,
                }}
              >
                <Text
                  style={{
                    fontWeight: "700",
                    color: c.accentForeground,
                    fontSize: 12,
                  }}
                >
                  {i + 1}
                </Text>
              </View>
              <Text style={{ ...text, fontWeight: "700" }}>{target.title}</Text>
              <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
                {target.host} · {target.agentId.slice(0, 8)}
              </Text>
              <View style={{ flex: 1 }} />
              <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
                {dependencies[i] === INVALID_SOURCE
                  ? tr("Select a new source")
                  : dependencies[i] < 0
                    ? tr("Context only")
                    : tr("Reply from step") + " " + (dependencies[i] + 1)}
              </Text>
            </View>
            {visual && !plan && (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Button
                  theme={theme}
                  label={
                    (expanded === panelKey(target) ? tr("Done") : tr("Edit")) +
                    " · " +
                    (i + 1)
                  }
                  action={() =>
                    expand(
                      expanded === panelKey(target) ? null : panelKey(target),
                    )
                  }
                />
                {i > 0 && (
                  <Button
                    theme={theme}
                    label={tr("Move earlier") + " · " + (i + 1)}
                    action={() => move(i, -1)}
                  />
                )}
                {i + 1 < steps.length && (
                  <Button
                    theme={theme}
                    label={tr("Move later") + " · " + (i + 1)}
                    action={() => move(i, 1)}
                  />
                )}
              </View>
            )}
            {plan || (visual && expanded !== panelKey(target)) ? (
              <Text style={text}>{instruction}</Text>
            ) : (
              <>
                <TextInput
                  multiline
                  style={input}
                  value={instruction}
                  accessibilityLabel={tr("Instruction") + " " + (i + 1)}
                  onChangeText={(value) =>
                    configure((prev) =>
                      prev.map((s, k) =>
                        i === k ? { ...s, instruction: value } : s,
                      ),
                    )
                  }
                />
                {(i > 0 || dependencies[i] === INVALID_SOURCE) && (
                  <View
                    style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}
                  >
                    {Array.from({ length: i + 1 }, (_, n) => n - 1).map((n) => (
                      <Button
                        key={n}
                        theme={theme}
                        label={
                          n < 0
                            ? tr("Context only")
                            : tr("Use reply") + " " + (n + 1)
                        }
                        selected={dependencies[i] === n}
                        action={() =>
                          configure((prev) =>
                            prev.map((v, k) =>
                              k === i
                                ? {
                                    ...v,
                                    source:
                                      n < 0 ? null : panelKey(prev[n].target),
                                  }
                                : v,
                            ),
                          )
                        }
                      />
                    ))}
                  </View>
                )}
                {!visual && i > 0 && (
                  <Button
                    label={tr("Move earlier") + " · " + (i + 1)}
                    theme={theme}
                    action={() => move(i, -1)}
                  />
                )}
              </>
            )}
            {!!progress[i] && (
              <Text accessibilityLiveRegion="polite" style={text}>
                {tr(progress[i].state)}
                {progress[i].excerpt && " · " + progress[i].excerpt}
              </Text>
            )}
          </View>
        ))}
      </View>
      {invalid && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: c.statusDanger }}
        >
          {tr(
            "A reply source now follows its recipient. Edit the marked step before review.",
          )}
        </Text>
      )}
      {!!error && (
        <Text style={{ color: c.statusDanger }}>{tr(error || "")}</Text>
      )}
      {!plan && (
        <Button
          theme={theme}
          variant="primary"
          label={tr("Review pipeline")}
          disabled={
            !context.trim() ||
            invalid ||
            steps.some((s) => !s.instruction.trim())
          }
          action={() => {
            try {
              warn("");
              review(
                preparePlan(
                  steps.map((s) => s.target),
                  context,
                  steps.map((s) => s.instruction),
                  dependencies,
                ),
              );
            } catch (e) {
              warn(e instanceof Error ? e.message : "Invalid plan");
            }
          }}
        />
      )}
      {plan && !started && !busy && (
        <Text style={{ color: c.foregroundMuted, fontSize: 12 }}>
          {tr(
            "Starting sends the instructions and shares replies automatically. Stopping prevents future steps. Sent messages remain in their chats.",
          )}
        </Text>
      )}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        {!busy && (
          <Button
            theme={theme}
            variant="plain"
            label={tr("Back to tasks")}
            action={back}
          />
        )}
        <View style={{ flex: 1 }} />
        {plan && !started && !busy && (
          <>
            <Button
              label={tr("Edit steps")}
              theme={theme}
              action={() => review(undefined)}
            />
            <Button
              variant="primary"
              label={tr("Start pipeline")}
              theme={theme}
              action={() => void start()}
            />
          </>
        )}
        {busy && (
          <Button
            theme={theme}
            label={tr("Stop pipeline")}
            danger
            action={() => {
              controller.current?.abort();
              setBusy(false);
              warn("Pipeline stopped. Check any in-flight message.");
            }}
          />
        )}
        {!busy && plan && started && (
          <Button
            theme={theme}
            label={tr("Compare stage replies")}
            action={() =>
              compare(
                plan.stages.filter((_, i) => progress[i]).map((s) => s.target),
              )
            }
          />
        )}
      </View>
    </>
  );
}
