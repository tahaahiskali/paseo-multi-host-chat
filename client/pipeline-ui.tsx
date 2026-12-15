import { useState, useEffect, useRef } from "react";
import { Text, View, TextInput } from "react-native";
import { getPaseoClient } from "@getpaseo/plugin/client";
import { Button, surfaceColors, type Theme } from "./controls";
import { panelKey } from "./layout";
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
  const [plan, review] = useState<Plan>();
  const [steps, configure] = useState(
    selected.map((target, i) => ({
      target,
      source: i ? panelKey(selected[i - 1]) : null,
      instruction:
        i === 0
          ? "Propose an implementation and explain how to verify it."
          : i === 1
            ? "Review the proposal and list any concrete defects."
            : "Check the preceding result and propose tests for missing cases.",
    })),
  );
  const dependencies = replySources(steps);
  const invalid = dependencies.includes(INVALID_SOURCE);
  const [progress, update] = useState<Record<number, string>>({});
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
          [i]: state + (answer ? " · " + answer.slice(0, 160) : ""),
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
      <Text style={{ fontSize: 12, color: c.foregroundMuted }}>
        Steps run in order. Each chat receives the context below and only the
        reply you select. Keep this window open.
      </Text>
      <Text style={{ ...text, fontWeight: "600" }}>Shared context</Text>
      {plan ? (
        <Text selectable style={text}>
          {plan.context}
        </Text>
      ) : (
        <TextInput
          style={input}
          accessibilityLabel="Pipeline context"
          placeholder="Shared context and objective"
          placeholderTextColor={c.foregroundMuted}
          value={context}
          onChangeText={setContext}
          multiline
        />
      )}
      {steps.map(({ target, instruction }, i) => (
        <View
          key={panelKey(target)}
          style={{
            gap: 6,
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
                ? "Select a new source"
                : dependencies[i] < 0
                  ? "Context only"
                  : "Reply from step " + (dependencies[i] + 1)}
            </Text>
          </View>
          {plan ? (
            <Text style={text}>{instruction}</Text>
          ) : (
            <>
              <TextInput
                multiline
                style={input}
                value={instruction}
                accessibilityLabel={"Instruction " + (i + 1)}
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
                      label={n < 0 ? "Context only" : "Use reply " + (n + 1)}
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
              {i > 0 && (
                <Button
                  label={"Move step " + (i + 1) + " up"}
                  theme={theme}
                  action={() =>
                    configure((prev) => {
                      const next = prev.slice();
                      [next[i], next[i - 1]] = [next[i - 1], next[i]];
                      return next;
                    })
                  }
                />
              )}
            </>
          )}
          {!!progress[i] && (
            <Text accessibilityLiveRegion="polite" style={text}>
              {progress[i]}
            </Text>
          )}
        </View>
      ))}
      {invalid && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: c.statusDanger }}
        >
          A reply source now follows its recipient. Edit the marked step before
          review.
        </Text>
      )}
      {!!error && <Text style={{ color: c.statusDanger }}>{error}</Text>}
      {!plan && (
        <Button
          theme={theme}
          variant="primary"
          label="Review pipeline"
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
          Starting sends the instructions and shares replies automatically.
          Stopping prevents future steps. Sent messages remain in their chats.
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
            label="Back to tasks"
            action={back}
          />
        )}
        <View style={{ flex: 1 }} />
        {plan && !started && !busy && (
          <>
            <Button
              label="Edit steps"
              theme={theme}
              action={() => review(undefined)}
            />
            <Button
              variant="primary"
              label="Start pipeline"
              theme={theme}
              action={() => void start()}
            />
          </>
        )}
        {busy && (
          <Button
            theme={theme}
            label="Stop pipeline"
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
            label="Compare stage replies"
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
