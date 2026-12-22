import { bounded } from "./deadline.ts";
import { translator, type CopyFn } from "./locales/copy.ts";
export type UsageTone = "ok" | "warning" | "danger" | "default";
const defaultCopy = translator("en");

export interface RawUsageWindow {
  id: string;
  label: string;
  shortLabel?: string;
  summary?: boolean;
  usedPct?: number | null;
  remainingPct?: number | null;
  resetsAt?: string | null;
  durationSeconds?: number;
  tone?: UsageTone;
}

export interface RawUsageBalance {
  id: string;
  label: string;
  shortLabel?: string;
  used?: number | null;
  remaining?: number | null;
  limit?: number | null;
  unit: "usd" | "credits" | "requests" | "tokens";
  resetsAt?: string | null;
  tone?: UsageTone;
}

export interface RawProviderUsage {
  providerId: string;
  displayName: string;
  status: "available" | "unavailable" | "error";
  planLabel?: string | null;
  fetchedAt?: string | null;
  nextRefreshAt?: string | null;
  windows: readonly RawUsageWindow[];
  balances?: readonly RawUsageBalance[];
  error?: string | null;
}

export interface RawUsageResponse {
  fetchedAt: string;
  providers: readonly RawProviderUsage[];
}

export interface RawAvailableProvider {
  provider?: string;
  id?: string;
  available?: boolean;
}

export interface RawProviderSnapshotEntry {
  provider?: string;
  enabled?: boolean;
  status?: string;
}

export interface UsageHostClient {
  providers?: {
    listUsage?: (options?: { requestId?: string }) => Promise<RawUsageResponse>;
    listAvailable?: (options?: { requestId?: string }) => Promise<{
      providers?: readonly RawAvailableProvider[];
    }>;
    snapshot?: (options?: { requestId?: string }) => Promise<{
      entries?: readonly RawProviderSnapshotEntry[];
    }>;
  };
}

export interface NormalizedWindow {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly summary: boolean;
  readonly remainingPct: number | null;
  readonly usedPct: number | null;
  readonly resetsAt: string | null;
  readonly tone: UsageTone;
}

export interface NormalizedBalance {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly remaining: number | null;
  readonly used: number | null;
  readonly limit: number | null;
  readonly unit: RawUsageBalance["unit"];
  readonly tone: UsageTone;
}

export interface NormalizedProviderUsage {
  readonly providerId: string;
  readonly baseId: string;
  readonly name: string;
  readonly status: RawProviderUsage["status"];
  readonly planLabel: string | null;
  readonly windows: readonly NormalizedWindow[];
  readonly primary: NormalizedWindow | null;
  readonly balances: readonly NormalizedBalance[];
  readonly error: string | null;
}

export interface HostUsageState {
  readonly status: "idle" | "loading" | "ready" | "error" | "unsupported";
  readonly loading: boolean;
  readonly fetchedAt: string | null;
  readonly lastAttemptMs: number;
  readonly nextRefreshMs: number;
  readonly providers: readonly NormalizedProviderUsage[];
  readonly enabledProviders: readonly string[] | null;
  readonly error: string | null;
}

const DEFAULT_COOLDOWN_MS = 180_000;
const EMPTY_HOST_STATE: HostUsageState = Object.freeze({
  status: "idle",
  loading: false,
  fetchedAt: null,
  lastAttemptMs: 0,
  nextRefreshMs: 0,
  providers: Object.freeze([]),
  enabledProviders: null,
  error: null,
});

const TONE_RANK: Record<UsageTone, number> = {
  default: 0,
  ok: 1,
  warning: 2,
  danger: 3,
};

function clampPct(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function baseProviderId(provider: string): string {
  return provider.trim().split("/")[0].toLowerCase();
}

export function sanitizeProviderName(
  providerId: string,
  displayName: string,
): string {
  const cleaned = displayName
    .replace(/\s*\([^)]*@[^)]*\)\s*/g, " ")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned) return cleaned;
  const base = baseProviderId(providerId);
  return base ? base[0].toUpperCase() + base.slice(1) : "Provider";
}

export function resolveWindowTone(
  explicit: UsageTone | undefined,
  remainingPct: number | null,
): UsageTone {
  if (explicit && explicit !== "default") return explicit;
  if (remainingPct === null) return "default";
  if (remainingPct <= 15) return "danger";
  if (remainingPct <= 35) return "warning";
  return "ok";
}

export function normalizeWindow(raw: RawUsageWindow): NormalizedWindow {
  const remaining =
    typeof raw.remainingPct === "number" && Number.isFinite(raw.remainingPct)
      ? clampPct(raw.remainingPct)
      : typeof raw.usedPct === "number" && Number.isFinite(raw.usedPct)
        ? clampPct(100 - raw.usedPct)
        : null;
  const used =
    typeof raw.usedPct === "number" && Number.isFinite(raw.usedPct)
      ? clampPct(raw.usedPct)
      : remaining !== null
        ? 100 - remaining
        : null;
  const shortLabel =
    raw.shortLabel !== undefined ? raw.shortLabel.trim() : raw.label.trim();
  return {
    id: raw.id,
    label: raw.label.trim() || raw.id,
    shortLabel,
    summary: raw.summary === true,
    remainingPct: remaining,
    usedPct: used,
    resetsAt: raw.resetsAt ?? null,
    tone: resolveWindowTone(raw.tone, remaining),
  };
}

export function selectPrimaryWindow(
  windows: readonly NormalizedWindow[],
): NormalizedWindow | null {
  if (!windows.length) return null;
  const summaryWindows = windows.filter(
    (w) => w.summary && w.remainingPct !== null,
  );
  if (summaryWindows.length) return summaryWindows[0];
  const anyNumeric = windows.filter((w) => w.remainingPct !== null);
  if (anyNumeric.length) return anyNumeric[0];
  return windows[0];
}

export function compactWindowTag(window: NormalizedWindow): string {
  const source = (window.shortLabel || window.label).trim();
  if (!source) return "";
  const lower = source.toLowerCase();
  if (/\b5h\b/.test(lower)) return "5h";
  if (/\b(wk|week|weekly)\b/.test(lower)) return "wk";
  if (/\b(day|daily|24h)\b/.test(lower)) return "1d";
  if (/\b(mo|month|monthly)\b/.test(lower)) return "mo";
  const parts = source.split(/\s+/);
  return parts[parts.length - 1].slice(0, 8);
}

export function normalizeProviderUsage(
  raw: RawProviderUsage,
): NormalizedProviderUsage {
  const windows = (raw.windows ?? []).map(normalizeWindow);
  const balances: NormalizedBalance[] = (raw.balances ?? []).map((b) => ({
    id: b.id,
    label: b.label.trim() || b.id,
    shortLabel: (b.shortLabel ?? b.label).trim(),
    remaining:
      typeof b.remaining === "number" && Number.isFinite(b.remaining)
        ? b.remaining
        : null,
    used: typeof b.used === "number" && Number.isFinite(b.used) ? b.used : null,
    limit:
      typeof b.limit === "number" && Number.isFinite(b.limit) ? b.limit : null,
    unit: b.unit,
    tone: b.tone ?? "default",
  }));
  return {
    providerId: raw.providerId,
    baseId: baseProviderId(raw.providerId),
    name: sanitizeProviderName(raw.providerId, raw.displayName),
    status: raw.status,
    planLabel: raw.planLabel?.trim() || null,
    windows,
    primary: selectPrimaryWindow(windows),
    balances,
    error: raw.error?.trim() || null,
  };
}

export function formatResetCountdown(
  resetsAt: string | null | undefined,
  nowMs = Date.now(),
  tr: CopyFn = defaultCopy,
): string | null {
  if (!resetsAt) return null;
  const target = Date.parse(resetsAt);
  if (!Number.isFinite(target) || target <= nowMs) return null;
  const totalMinutes = Math.floor((target - nowMs) / 60_000);
  if (totalMinutes < 1) return tr("<1m");
  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0)
    return hours > 0
      ? tr("{days}d {hours}h", { days, hours })
      : tr("{count}d", { count: days });
  if (hours > 0)
    return minutes > 0
      ? tr("{hours}h {minutes}m", { hours, minutes })
      : tr("{count}h", { count: hours });
  return tr("{count}m", { count: minutes });
}

export function formatBalance(balance: NormalizedBalance): string {
  const value = balance.remaining ?? balance.used;
  if (value === null) return balance.label;
  if (balance.unit === "usd") {
    const formatted = `$${value.toFixed(2)}`;
    return balance.limit !== null
      ? `${formatted} / $${balance.limit.toFixed(2)}`
      : formatted;
  }
  const rounded = Number.isInteger(value) ? String(value) : value.toFixed(1);
  return balance.limit !== null
    ? `${rounded} / ${balance.limit} ${balance.unit}`
    : `${rounded} ${balance.unit}`;
}

export function findProviderUsage(
  state: HostUsageState,
  provider: string,
): NormalizedProviderUsage | null {
  const base = baseProviderId(provider);
  if (!base) return null;
  return (
    state.providers.find(
      (entry) => entry.baseId === base && entry.status === "available",
    ) ??
    state.providers.find((entry) => entry.baseId === base) ??
    null
  );
}

export interface ToolbarUsageChip {
  readonly key: string;
  readonly hostId: string;
  readonly providerId: string;
  readonly baseId: string;
  readonly name: string;
  readonly remainingPct: number;
  readonly unitTag: string;
  readonly tone: UsageTone;
}

export function usageKey(hostId: string, baseId: string) {
  return JSON.stringify([hostId, baseId]);
}

export interface ToolbarUsageOptions {
  readonly activeProviders?: ReadonlySet<string>;
  readonly scope?: "enabled" | "board";
  readonly overrides?: Readonly<Record<string, boolean>>;
  readonly nowMs?: number;
}

export interface UsageProviderFilterItem {
  readonly baseId: string;
  readonly providerId: string;
  readonly hostId: string;
  readonly name: string;
  readonly enabledOnAnyHost: boolean;
  readonly visibleInToolbar: boolean;
  readonly overridden: boolean;
}

function selectToolbarWindow(
  provider: NormalizedProviderUsage,
  allowPrimaryFallback: boolean,
): NormalizedWindow | null {
  const summary = provider.windows.find(
    (w) => w.summary && w.remainingPct !== null,
  );
  if (summary) return summary;
  if (allowPrimaryFallback && provider.primary?.remainingPct !== null) {
    return provider.primary ?? null;
  }
  return null;
}

export function isProviderEnabledOnHost(
  state: HostUsageState,
  baseId: string,
): boolean | null {
  if (state.enabledProviders === null) return null;
  return state.enabledProviders.includes(baseId);
}

export function isProviderVisibleInToolbar(
  provider: NormalizedProviderUsage,
  hostState: HostUsageState,
  hostId: string,
  options?: ToolbarUsageOptions,
): NormalizedWindow | null {
  if (provider.status !== "available") return null;
  const override = options?.overrides?.[provider.baseId];
  if (override === false) return null;
  if (override === true) {
    return selectToolbarWindow(provider, true);
  }
  const active =
    options?.activeProviders?.has(usageKey(hostId, provider.baseId)) === true;
  const scope = options?.scope ?? "enabled";
  if (scope === "board") {
    if (!active) return null;
    return selectToolbarWindow(provider, true);
  }
  const enabledOnHost = isProviderEnabledOnHost(hostState, provider.baseId);
  if (enabledOnHost === false && !active) return null;
  return selectToolbarWindow(provider, active);
}

export function listUsageProviderFilters(
  hosts: readonly { serverId: string; label: string; state: HostUsageState }[],
  options?: ToolbarUsageOptions,
): UsageProviderFilterItem[] {
  const byBase = new Map<
    string,
    {
      baseId: string;
      providerId: string;
      hostId: string;
      name: string;
      enabledOnAnyHost: boolean;
      visibleInToolbar: boolean;
      overridden: boolean;
    }
  >();
  for (const host of hosts) {
    for (const provider of host.state.providers) {
      if (provider.status !== "available") continue;
      if (!provider.windows.some((w) => w.remainingPct !== null)) continue;
      const enabledOnHost = isProviderEnabledOnHost(
        host.state,
        provider.baseId,
      );
      const visible =
        isProviderVisibleInToolbar(
          provider,
          host.state,
          host.serverId,
          options,
        ) !== null;
      const existing = byBase.get(provider.baseId);
      if (existing) {
        existing.enabledOnAnyHost =
          existing.enabledOnAnyHost || enabledOnHost !== false;
        existing.visibleInToolbar = existing.visibleInToolbar || visible;
      } else {
        byBase.set(provider.baseId, {
          baseId: provider.baseId,
          providerId: provider.providerId,
          hostId: host.serverId,
          name: provider.name,
          enabledOnAnyHost: enabledOnHost !== false,
          visibleInToolbar: visible,
          overridden:
            options?.overrides !== undefined &&
            Object.prototype.hasOwnProperty.call(
              options.overrides,
              provider.baseId,
            ),
        });
      }
    }
  }
  return [...byBase.values()];
}

function isWindowExpired(resetsAt: string | null, nowMs: number): boolean {
  if (!resetsAt) return false;
  const target = Date.parse(resetsAt);
  return Number.isFinite(target) && target <= nowMs;
}

export function buildToolbarUsageChips(
  hosts: readonly { serverId: string; label: string; state: HostUsageState }[],
  options?: ToolbarUsageOptions,
): ToolbarUsageChip[] {
  const nowMs = options?.nowMs ?? Date.now();
  const byProvider = new Map<
    string,
    { chip: ToolbarUsageChip; expired: boolean }
  >();
  for (const host of hosts) {
    for (const provider of host.state.providers) {
      const chosenWindow = isProviderVisibleInToolbar(
        provider,
        host.state,
        host.serverId,
        options,
      );
      if (!chosenWindow || chosenWindow.remainingPct === null) continue;
      const unitTag = compactWindowTag(chosenWindow);
      const expired = isWindowExpired(chosenWindow.resetsAt, nowMs);
      const candidate: ToolbarUsageChip = {
        key: provider.baseId,
        hostId: host.serverId,
        providerId: provider.providerId,
        baseId: provider.baseId,
        name: provider.name,
        remainingPct: chosenWindow.remainingPct,
        unitTag,
        tone: chosenWindow.tone,
      };
      const existing = byProvider.get(provider.baseId);
      if (!existing) {
        byProvider.set(provider.baseId, { chip: candidate, expired });
        continue;
      }
      // Prefer active (non-expired) quota windows over stale pre-reset caches;
      // among equal validity, prefer the lowest remaining percentage so cache
      // drift on shared accounts always shows the latest consumption.
      if (existing.expired && !expired) {
        byProvider.set(provider.baseId, { chip: candidate, expired });
      } else if (
        existing.expired === expired &&
        candidate.remainingPct < existing.chip.remainingPct
      ) {
        byProvider.set(provider.baseId, { chip: candidate, expired });
      }
    }
  }
  return [...byProvider.values()].map((entry) => entry.chip);
}

async function readEnabledProviders(
  providersApi: UsageHostClient["providers"],
  fallback: readonly string[] | null,
): Promise<readonly string[] | null> {
  if (!providersApi) return fallback;
  if (typeof providersApi.listAvailable === "function") {
    try {
      const res = await providersApi.listAvailable();
      const ids = [
        ...new Set(
          (res?.providers ?? [])
            .filter((p) => p.available === true)
            .map((p) => baseProviderId(p.provider ?? p.id ?? ""))
            .filter(Boolean),
        ),
      ];
      if (Array.isArray(res?.providers)) return ids;
    } catch {}
  }
  if (typeof providersApi.snapshot === "function") {
    try {
      const snap = await providersApi.snapshot();
      const ids = [
        ...new Set(
          (snap?.entries ?? [])
            .filter((e) => e.enabled === true)
            .map((e) => baseProviderId(e.provider ?? ""))
            .filter(Boolean),
        ),
      ];
      if (Array.isArray(snap?.entries)) return ids;
    } catch {}
  }
  return fallback;
}

export function summarizeHostsUsage(states: readonly HostUsageState[]): {
  remainingPct: number | null;
  tone: UsageTone;
  availableCount: number;
  loading: boolean;
} {
  let lowest: number | null = null;
  let worstTone: UsageTone = "default";
  let availableCount = 0;
  let loading = false;
  for (const state of states) {
    if (state.loading) loading = true;
    for (const provider of state.providers) {
      if (provider.status !== "available") continue;
      const summaryWin = provider.windows.find(
        (w) => w.summary && w.remainingPct !== null,
      );
      if (!summaryWin) continue;
      availableCount += 1;
      const pct = summaryWin.remainingPct;
      const tone = summaryWin.tone;
      if (pct !== null && (lowest === null || pct < lowest)) {
        lowest = pct;
      }
      if (TONE_RANK[tone] > TONE_RANK[worstTone]) {
        worstTone = tone;
      }
    }
  }
  return { remainingPct: lowest, tone: worstTone, availableCount, loading };
}

export class UsageStore {
  private entries = new Map<string, HostUsageState>();
  private inFlight = new Map<string, Promise<void>>();
  private hostListeners = new Map<string, Set<() => void>>();
  private allListeners = new Set<() => void>();
  private version = 0;
  private disposed = false;
  private cooldownMs: number;

  constructor(cooldownMs = DEFAULT_COOLDOWN_MS) {
    this.cooldownMs = cooldownMs;
  }

  getHost(hostId: string): HostUsageState {
    return this.entries.get(hostId) ?? EMPTY_HOST_STATE;
  }

  getVersion = (): number => this.version;

  subscribeHost(hostId: string, listener: () => void): () => void {
    const set = this.hostListeners.get(hostId) ?? new Set();
    set.add(listener);
    this.hostListeners.set(hostId, set);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.hostListeners.delete(hostId);
    };
  }

  subscribeAll = (listener: () => void): (() => void) => {
    this.allListeners.add(listener);
    return () => {
      this.allListeners.delete(listener);
    };
  };

  private write(hostId: string, next: HostUsageState) {
    if (this.disposed) return;
    this.entries.set(hostId, next);
    this.version += 1;
    this.hostListeners.get(hostId)?.forEach((listener) => listener());
    this.allListeners.forEach((listener) => listener());
  }

  refreshHost(
    hostId: string,
    connect: (id: string) => UsageHostClient,
    options?: { force?: boolean; now?: number },
  ): Promise<void> {
    if (this.disposed) return Promise.resolve();
    const existing = this.inFlight.get(hostId);
    if (existing) return existing;
    const now = options?.now ?? Date.now();
    const current = this.getHost(hostId);
    if (
      !options?.force &&
      current.status !== "idle" &&
      (now < current.nextRefreshMs ||
        now - current.lastAttemptMs < this.cooldownMs)
    ) {
      return Promise.resolve();
    }

    let providersApi: UsageHostClient["providers"];
    try {
      providersApi = connect(hostId)?.providers;
    } catch (error) {
      this.write(hostId, {
        ...current,
        status: current.providers.length ? "ready" : "error",
        loading: false,
        lastAttemptMs: now,
        error:
          error instanceof Error ? error.message : "Usage check unavailable.",
      });
      return Promise.resolve();
    }

    const listUsage = providersApi?.listUsage;
    if (typeof listUsage !== "function") {
      this.write(hostId, {
        ...EMPTY_HOST_STATE,
        status: "unsupported",
        lastAttemptMs: now,
        nextRefreshMs: now + this.cooldownMs,
      });
      return Promise.resolve();
    }

    this.write(hostId, {
      ...current,
      status: current.providers.length ? "ready" : "loading",
      loading: true,
      lastAttemptMs: now,
      error: null,
    });

    const task = bounded(
      Promise.all([
        listUsage(),
        readEnabledProviders(providersApi, current.enabledProviders),
      ]),
      20000,
    )
      .then(([response, enabledProviders]) => {
        const providers = (response.providers ?? []).map(
          normalizeProviderUsage,
        );
        const hintTimes = (response.providers ?? [])
          .map((item) =>
            item.nextRefreshAt ? Date.parse(item.nextRefreshAt) : Number.NaN,
          )
          .filter((t) => Number.isFinite(t) && t > now);
        const nextRefreshMs = hintTimes.length
          ? Math.max(now + 30_000, Math.min(...hintTimes))
          : now + this.cooldownMs;
        this.write(hostId, {
          status: "ready",
          loading: false,
          fetchedAt: response.fetchedAt ?? new Date(now).toISOString(),
          lastAttemptMs: now,
          nextRefreshMs,
          providers,
          enabledProviders,
          error: null,
        });
      })
      .catch((error) => {
        const latest = this.getHost(hostId);
        this.write(hostId, {
          ...latest,
          status: latest.providers.length ? "ready" : "error",
          loading: false,
          lastAttemptMs: now,
          nextRefreshMs: now + 30_000,
          error:
            error instanceof Error
              ? error.message
              : "Could not read provider usage.",
        });
      })
      .finally(() => {
        this.inFlight.delete(hostId);
      });

    this.inFlight.set(hostId, task);
    return task;
  }

  dispose() {
    this.disposed = true;
    this.hostListeners.clear();
    this.allListeners.clear();
  }
}
