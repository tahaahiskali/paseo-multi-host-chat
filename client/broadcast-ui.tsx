import { useCopy } from "./locales/language";
import { useRef, useState } from "react";
import { Text, View } from "react-native";
import { getPaseoClient } from "@getpaseo/plugin/client";
import type { DraftStore } from "./drafts";
import { Button, surfaceColors, type Theme } from "./controls";
import type { Target } from "./collaboration";
import { inspect, execute, type Operation, type Intent } from "./broadcast";
import { panelKey } from "./layout";

export function Broadcast({
  theme,
  selected,
  store,
  busy,
  setBusy,
  back,
}: {
  theme: Theme;
  selected: Target[];
  store: DraftStore;
  busy: boolean;
  setBusy: (v: boolean) => void;
  back: () => void;
}) {
  const tr = useCopy();
  const [plan, set] = useState<{ intent?: Intent; status: string }[]>([]);
  const [op, choose] = useState<Operation>("Stop turns");
  const lock = useRef(false);
  const c = surfaceColors(theme);
  async function preview(action: Operation) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    choose(action);
    set([]);
    try {
      set(
        await Promise.all(
          selected.map(async (target) => {
            try {
              const intent = await inspect(getPaseoClient, target, action);
              return { intent, status: intent.preview };
            } catch {
              return { status: "Skipped · target unavailable" };
            }
          }),
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function run() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      set(
        await Promise.all(
          plan.map(async (row) => {
            if (!row.intent) return row;
            try {
              return {
                status: await execute(getPaseoClient, row.intent, store),
              };
            } catch {
              return {
                status:
                  "Unconfirmed or changed. Inspect the chat before retrying.",
              };
            }
          }),
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Text style={{ color: c.foreground }}>
        {tr(
          "Review each target. Stop affects the active turn. Promote steers the next queued message and may interrupt work. Restore moves the next message to an empty Compact draft.",
        )}
      </Text>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        {(["Stop turns", "Promote next", "Restore next"] as const).map((v) => (
          <Button
            key={v}
            label={tr(v)}
            disabled={busy}
            theme={theme}
            action={() => void preview(v)}
            selected={v === op && !!plan.length}
          />
        ))}
      </View>
      {selected.map((t, i) => (
        <Text key={panelKey(t)} style={{ color: c.foreground }}>
          {t.host} · {t.title} · {t.agentId.slice(0, 8)} ·{" "}
          {plan[i]?.intent
            ? plan[i].intent?.action === "Stop turns"
              ? tr("Running turn {id}", { id: plan[i].intent.id.slice(0, 8) })
              : plan[i].intent?.preview
            : tr(plan[i]?.status ?? (busy ? "Checking…" : "Select an action"))}
        </Text>
      ))}
      {plan.some((v) => v.intent) && (
        <Button
          theme={theme}
          danger
          disabled={busy}
          label={tr("Confirm ·") + " " + tr(op)}
          action={() => void run()}
        />
      )}
      <Button
        label={tr("Back to tasks")}
        theme={theme}
        disabled={busy}
        action={back}
      />
    </>
  );
}
