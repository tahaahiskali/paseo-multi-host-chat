import { useCopy } from "./locales/language";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import {
  getPaseoClient,
  type PluginHostSummary,
} from "@getpaseo/plugin/client";
import { surfaceColors, type Theme } from "./controls";
import { bounded } from "./deadline";
import { pooled, responseTimes } from "./discovery";
import type { UsageStore } from "./usage";
import type { Panel } from "./layout";

export function Metrics({
  theme,
  hosts,
  panels,
  usage,
}: {
  theme: Theme;
  hosts: readonly PluginHostSummary[];
  panels: Panel[];
  usage: UsageStore;
}) {
  const tr = useCopy();
  const c = surfaceColors(theme);
  useSyncExternalStore(usage.subscribeAll, usage.getVersion, usage.getVersion);
  const key = JSON.stringify(hosts.map((h) => [h.serverId, h.status]));
  const ids = JSON.stringify(panels);
  const [stats, store] = useState(
    new Map<
      string,
      { api: string; median: number | undefined; count: number; missed: number }
    >(),
  );
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const online = hosts.filter((h) => h.status === "online");
    async function sample() {
      await pooled(
        online,
        () => active,
        async (h) => {
          const start = Date.now();
          let api = "Unavailable",
            missed = 0;
          const times: number[] = [];
          try {
            const client = getPaseoClient(h.serverId);
            await bounded(client.providers.listAvailable(), 5000);
            api = Math.max(0, Date.now() - start) + " ms";
            for (const p of panels.filter((p) => p.hostId === h.serverId)) {
              if (!active) return;
              try {
                const data = await bounded(
                  client.agents
                    .ref(p.agentId)
                    .timeline.refetch({ direction: "tail", limit: 150 }),
                  5000,
                );
                if (data.error || data.gap) throw Error();
                times.push(...responseTimes(data.entries));
              } catch {
                missed++;
              }
            }
          } catch {}
          if (!active) return;
          const median = times.sort((a, b) => a - b)[
            Math.floor(times.length / 2)
          ];
          const summary = { api, median, count: times.length, missed };
          store((prev) => new Map(prev).set(h.serverId, summary));
        },
      );
      if (active) timer = setTimeout(() => void sample(), 30000);
    }
    store(new Map());
    void sample();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [key, ids]);
  function summary(host: string) {
    const data = stats.get(host);
    if (!data) return tr("Measuring…");
    const { api, median, count, missed } = data;
    const response =
      median === undefined
        ? "—"
        : tr("{seconds}s median ({count} samples)", {
            seconds: (median / 1000).toFixed(1),
            count,
          });
    return (
      "API " +
      tr(api) +
      " " +
      tr("· First response") +
      " " +
      response +
      (missed ? " · " + tr("{count} chats unavailable", { count: missed }) : "")
    );
  }
  return (
    <>
      <Text style={{ color: c.foregroundMuted }}>
        {tr(
          "API round trip and time from a user message to the first assistant message. Samples use up to 150 events per active board chat. Refreshed every 30 seconds.",
        )}
      </Text>
      {hosts.map((h) => (
        <View
          key={h.serverId}
          style={{
            gap: 8,
            padding: 12,
            borderRadius: 10,
            backgroundColor: c.surface2,
          }}
        >
          <Text style={{ fontWeight: "600", color: c.foreground }}>
            {h.label} · {tr(h.status)}
          </Text>
          {h.status === "online" && (
            <>
              <Text style={{ color: c.foreground }}>{summary(h.serverId)}</Text>
              {usage.getHost(h.serverId).providers.map(
                (p) =>
                  p.primary?.remainingPct != null && (
                    <View key={p.providerId} style={{ gap: 3 }}>
                      <Text style={{ color: c.foregroundMuted }}>
                        {p.name} ·{" "}
                        {tr("{percent}% remaining", {
                          percent: Math.round(p.primary.remainingPct),
                        })}
                      </Text>
                      <View
                        style={{
                          height: 4,
                          borderRadius: 3,
                          backgroundColor: c.border,
                        }}
                      >
                        <View
                          style={{
                            backgroundColor: c.accent,
                            height: 4,
                            width: `${Math.min(100, Math.max(0, p.primary.remainingPct))}%`,
                            borderRadius: 3,
                          }}
                        />
                      </View>
                    </View>
                  ),
              )}
            </>
          )}
        </View>
      ))}
    </>
  );
}
