import { useCopy } from "./locales/language";
import { useCallback, useSyncExternalStore } from "react";
import { Pressable, Text, View } from "react-native";
import {
  useAgents,
  type PluginHostSummary as Host,
} from "@getpaseo/plugin/client";
import { Modal, ProviderIcon, ScrollView } from "@getpaseo/plugin/client/ui";
import { Button, surfaceColors, toneColor, type Theme } from "./controls";
import { panelKey, type Panel, type UsageScope } from "./layout";
import {
  baseProviderId,
  usageKey,
  buildToolbarUsageChips,
  compactWindowTag,
  findProviderUsage,
  formatBalance,
  formatResetCountdown,
  isProviderEnabledOnHost,
  listUsageProviderFilters,
  type NormalizedProviderUsage,
  type UsageStore,
} from "./usage";

function useActiveBoardProviders(
  panels: readonly Panel[],
): ReadonlySet<string> {
  const keys = new Set(panels.map(panelKey));
  const groups = useAgents({
    where: (a) => keys.has(panelKey({ hostId: a.hostId, agentId: a.id })),
    groupBy: (a) => usageKey(a.hostId, baseProviderId(a.provider)),
  });
  return new Set(groups.map((g) => g.key).filter(Boolean));
}

function ProviderBadgeIcon({
  provider,
  hostId,
  color,
}: {
  provider: string;
  hostId: string;
  color: string;
}) {
  if (typeof ProviderIcon !== "function") return null;
  return (
    <ProviderIcon provider={provider} hostId={hostId} size={13} color={color} />
  );
}

export function CardUsageBadge({
  hostId,
  provider,
  store,
  theme,
  onPress,
}: {
  hostId: string;
  provider: string;
  store: UsageStore;
  theme: Theme;
  onPress(): void;
}) {
  const subscribe = useCallback(
    (notify: () => void) => store.subscribeHost(hostId, notify),
    [store, hostId],
  );
  const snapshot = useCallback(() => store.getHost(hostId), [store, hostId]);
  const state = useSyncExternalStore(subscribe, snapshot, snapshot);
  const entry = findProviderUsage(state, provider);
  if (!entry || entry.status !== "available" || !entry.primary) return null;
  if (entry.primary.remainingPct === null) return null;

  const colors = surfaceColors(theme);
  const pctColor =
    entry.primary.tone === "danger" || entry.primary.tone === "warning"
      ? toneColor(theme, entry.primary.tone)
      : colors.foreground;
  const unit = compactWindowTag(entry.primary);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${entry.name} remaining quota ${entry.primary.remainingPct}%`}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 3,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        backgroundColor: colors.surface2,
      }}
    >
      <Text style={{ fontSize: 10, fontWeight: "600", color: pctColor }}>
        {entry.primary.remainingPct}%
      </Text>
      {!!unit && (
        <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>
          {unit}
        </Text>
      )}
    </Pressable>
  );
}

export function UsageToolbarButton({
  hosts,
  panels,
  usageScope,
  usageOverrides,
  store,
  theme,
  onPress,
}: {
  hosts: readonly Host[];
  panels: readonly Panel[];
  usageScope: UsageScope;
  usageOverrides: Readonly<Record<string, boolean>>;
  store: UsageStore;
  theme: Theme;
  onPress(): void;
}) {
  const tr = useCopy();
  useSyncExternalStore(store.subscribeAll, store.getVersion, store.getVersion);
  const activeProviders = useActiveBoardProviders(panels);
  const colors = surfaceColors(theme);
  const hostEntries = hosts
    .filter((h) => h.status === "online")
    .map((h) => ({
      serverId: h.serverId,
      label: h.label,
      state: store.getHost(h.serverId),
    }));
  const chips = buildToolbarUsageChips(hostEntries, {
    activeProviders,
    scope: usageScope,
    overrides: usageOverrides,
  });
  const loading = hostEntries.some((h) => h.state.loading);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={tr("Provider usage across hosts")}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 5,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface0,
      }}
    >
      {chips.length > 0 ? (
        chips.map((chip) => {
          const pctColor =
            chip.tone === "danger"
              ? colors.statusDanger
              : chip.tone === "warning"
                ? colors.statusWarning
                : colors.foreground;
          return (
            <View
              key={chip.key}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 3,
              }}
            >
              <ProviderBadgeIcon
                provider={chip.providerId}
                hostId={chip.hostId}
                color={colors.foregroundMuted}
              />
              <Text
                style={{
                  fontSize: 11,
                  fontWeight: "600",
                  color: pctColor,
                }}
              >
                {chip.remainingPct}%
              </Text>
              {!!chip.unitTag && (
                <Text
                  style={{
                    fontSize: 10,
                    color: colors.foregroundMuted,
                  }}
                >
                  {chip.unitTag}
                </Text>
              )}
            </View>
          );
        })
      ) : (
        <Text
          style={{
            fontSize: 11,
            fontWeight: "500",
            color: colors.foregroundMuted,
          }}
        >
          {loading ? tr("Usage…") : tr("Usage")}
        </Text>
      )}
    </Pressable>
  );
}

function ProviderUsageCard({
  hostId,
  provider,
  enabledOnHost,
  theme,
}: {
  hostId: string;
  provider: NormalizedProviderUsage;
  enabledOnHost: boolean | null;
  theme: Theme;
}) {
  const tr = useCopy();
  const colors = surfaceColors(theme);
  return (
    <View
      style={{
        padding: 9,
        gap: 6,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface1,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <ProviderBadgeIcon
            provider={provider.providerId}
            hostId={hostId}
            color={colors.foreground}
          />
          <Text
            style={{
              fontSize: 12,
              fontWeight: "600",
              color: colors.foreground,
            }}
          >
            {provider.name}
          </Text>
          {!!provider.planLabel && (
            <Text
              style={{
                fontSize: 10,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface2,
                color: colors.foregroundMuted,
              }}
            >
              {provider.planLabel}
            </Text>
          )}
          {enabledOnHost === false && (
            <Text
              style={{
                fontSize: 10,
                paddingHorizontal: 5,
                paddingVertical: 1,
                borderRadius: 4,
                backgroundColor: colors.surface2,
                color: colors.foregroundMuted,
              }}
            >
              {tr("Not enabled")}
            </Text>
          )}
        </View>
        {provider.status !== "available" && (
          <Text style={{ fontSize: 10, color: colors.foregroundMuted }}>
            {provider.status}
          </Text>
        )}
      </View>

      {provider.status === "available" ? (
        <>
          {provider.windows.map((window) => {
            const pct = window.remainingPct;
            const fillColor = toneColor(theme, window.tone);
            const countdown = formatResetCountdown(window.resetsAt);
            return (
              <View key={window.id} style={{ gap: 3 }}>
                <View
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                  }}
                >
                  <Text
                    style={{ fontSize: 11, color: colors.foreground }}
                    numberOfLines={1}
                  >
                    {window.label}
                  </Text>
                  <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
                    {pct !== null ? `${pct}% left` : "—"}
                    {countdown ? ` · resets ${countdown}` : ""}
                  </Text>
                </View>
                {pct !== null && (
                  <View
                    style={{
                      height: 5,
                      borderRadius: 3,
                      overflow: "hidden",
                      backgroundColor: colors.surface2,
                    }}
                  >
                    <View
                      style={{
                        height: "100%",
                        width: `${pct}%`,
                        borderRadius: 3,
                        backgroundColor: fillColor,
                      }}
                    />
                  </View>
                )}
              </View>
            );
          })}
          {provider.balances.length > 0 && (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {provider.balances.map((balance) => (
                <Text
                  key={balance.id}
                  style={{
                    fontSize: 10,
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                    borderRadius: 4,
                    backgroundColor: colors.surface2,
                    color: colors.foregroundMuted,
                  }}
                >
                  {balance.label}: {formatBalance(balance)}
                </Text>
              ))}
            </View>
          )}
          {!provider.windows.length && !provider.balances.length && (
            <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
              {tr("No quota windows reported.")}
            </Text>
          )}
        </>
      ) : (
        <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
          {provider.error ?? tr("Usage data is unavailable on this host.")}
        </Text>
      )}
    </View>
  );
}

export function UsageModal({
  hosts,
  panels,
  store,
  theme,
  showUsage,
  usageScope,
  usageOverrides,
  onToggleShowUsage,
  onToggleUsageScope,
  onToggleProvider,
  onResetProviders,
  onRefresh,
  close,
}: {
  hosts: readonly Host[];
  panels: readonly Panel[];
  store: UsageStore;
  theme: Theme;
  showUsage: boolean;
  usageScope: UsageScope;
  usageOverrides: Readonly<Record<string, boolean>>;
  onToggleShowUsage(): void;
  onToggleUsageScope(): void;
  onToggleProvider(baseId: string, nextVisible: boolean): void;
  onResetProviders(): void;
  onRefresh(): void;
  close(): void;
}) {
  const tr = useCopy();
  useSyncExternalStore(store.subscribeAll, store.getVersion, store.getVersion);
  const activeProviders = useActiveBoardProviders(panels);
  const colors = surfaceColors(theme);
  const online = hosts.filter((h) => h.status === "online");
  const hostEntries = online.map((h) => ({
    serverId: h.serverId,
    label: h.label,
    state: store.getHost(h.serverId),
  }));
  const filterItems = listUsageProviderFilters(hostEntries, {
    activeProviders,
    scope: usageScope,
    overrides: usageOverrides,
  });
  const hasOverrides = Object.keys(usageOverrides).length > 0;
  const anyLoading = hostEntries.some((h) => h.state.loading);

  return (
    <Modal
      title={tr("Provider usage across hosts")}
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Modal.Content scrollable={false} style={{ flex: 1 }}>
        <View style={{ gap: 10, flex: 1, minHeight: 280 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 6,
              flexWrap: "wrap",
            }}
          >
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              <Button
                label={
                  showUsage ? tr("Card badges: On") : tr("Card badges: Off")
                }
                theme={theme}
                selected={showUsage}
                action={onToggleShowUsage}
              />
              <Button
                label={
                  usageScope === "board"
                    ? tr("Toolbar: Board only")
                    : tr("Toolbar: Enabled")
                }
                accessibilityLabel={tr("Toggle toolbar usage scope")}
                theme={theme}
                selected={usageScope === "board"}
                action={onToggleUsageScope}
              />
            </View>
            <View style={{ flexDirection: "row", gap: 6 }}>
              <Button
                label={anyLoading ? tr("Refreshing…") : tr("Refresh all")}
                theme={theme}
                disabled={anyLoading || !online.length}
                action={onRefresh}
              />
              <Button label={tr("Close")} theme={theme} action={close} />
            </View>
          </View>
          {filterItems.length > 0 && (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                flexWrap: "wrap",
              }}
            >
              <Text style={{ fontSize: 11, color: colors.foregroundMuted }}>
                {tr("Show in bar:")}
              </Text>
              {filterItems.map((item) => (
                <Pressable
                  key={item.baseId}
                  accessibilityRole="button"
                  accessibilityLabel={`Toggle ${item.name} in toolbar`}
                  accessibilityState={{ selected: item.visibleInToolbar }}
                  onPress={() =>
                    onToggleProvider(item.baseId, !item.visibleInToolbar)
                  }
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    paddingHorizontal: 7,
                    paddingVertical: 3,
                    borderRadius: 5,
                    borderWidth: 1,
                    borderColor: item.visibleInToolbar
                      ? colors.accent
                      : colors.border,
                    backgroundColor: item.visibleInToolbar
                      ? colors.surface2
                      : colors.surface0,
                    opacity: item.visibleInToolbar ? 1 : 0.65,
                  }}
                >
                  <ProviderBadgeIcon
                    provider={item.providerId}
                    hostId={item.hostId}
                    color={
                      item.visibleInToolbar
                        ? colors.foreground
                        : colors.foregroundMuted
                    }
                  />
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: item.visibleInToolbar ? "600" : "400",
                      color: item.visibleInToolbar
                        ? colors.foreground
                        : colors.foregroundMuted,
                    }}
                  >
                    {item.name}
                  </Text>
                </Pressable>
              ))}
              {hasOverrides && (
                <Button
                  label={tr("Reset auto")}
                  accessibilityLabel={tr(
                    "Reset toolbar providers to automatic",
                  )}
                  theme={theme}
                  action={onResetProviders}
                />
              )}
            </View>
          )}
          <ScrollView style={{ flex: 1, minHeight: 220 }}>
            <View style={{ gap: 12 }}>
              {online.map((host) => {
                const state = store.getHost(host.serverId);
                return (
                  <View key={host.serverId} style={{ gap: 6 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 12,
                          fontWeight: "700",
                          color: colors.foreground,
                        }}
                      >
                        {host.label}
                      </Text>
                      <Text
                        style={{ fontSize: 10, color: colors.foregroundMuted }}
                      >
                        {state.loading
                          ? tr("Updating…")
                          : state.status === "unsupported"
                            ? tr("Host does not report usage")
                            : state.error
                              ? state.error
                              : `${state.providers.filter((p) => p.status === "available").length} available`}
                      </Text>
                    </View>
                    {state.providers.map((provider) => (
                      <ProviderUsageCard
                        key={`${host.serverId}:${provider.providerId}`}
                        hostId={host.serverId}
                        provider={provider}
                        enabledOnHost={isProviderEnabledOnHost(
                          state,
                          provider.baseId,
                        )}
                        theme={theme}
                      />
                    ))}
                    {state.status === "ready" && !state.providers.length && (
                      <Text
                        style={{ fontSize: 11, color: colors.foregroundMuted }}
                      >
                        {tr("No providers reported usage on this host.")}
                      </Text>
                    )}
                  </View>
                );
              })}
              {!online.length && (
                <Text style={{ fontSize: 12, color: colors.foregroundMuted }}>
                  {tr(
                    "Connect a Paseo host to inspect remaining provider quota.",
                  )}
                </Text>
              )}
            </View>
          </ScrollView>
        </View>
      </Modal.Content>
    </Modal>
  );
}
