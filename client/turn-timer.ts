export interface TurnSnapshot {
  readonly activeTurn?: {
    readonly startedAt?: string | Date | null;
  } | null;
}

export type TurnAgentUpdate =
  | { readonly kind: "upsert"; readonly agent?: TurnSnapshot | null }
  | { readonly kind: "remove" };

export interface TurnAgentHandle {
  readonly refresh?: () => Promise<{
    readonly agent?: TurnSnapshot | null;
  } | null>;
  readonly subscribe?: (
    handler: (update: TurnAgentUpdate) => void,
  ) => () => void;
}

export function parseTurnStart(snapshot?: TurnSnapshot | null): number | null {
  const stamp = snapshot?.activeTurn?.startedAt;
  if (stamp instanceof Date) {
    const ms = stamp.getTime();
    return Number.isFinite(ms) ? ms : null;
  }
  if (typeof stamp !== "string" || !stamp) return null;
  const ms = Date.parse(stamp);
  return Number.isFinite(ms) ? ms : null;
}

export function observeTurnStart(
  connect: () => TurnAgentHandle | null | undefined,
  onChange: (startMs: number | null) => void,
): () => void {
  let active = true;
  let sawLiveUpdate = false;
  let unsubscribe: (() => void) | undefined;
  onChange(null);
  try {
    const handle = connect();
    if (typeof handle?.subscribe === "function") {
      unsubscribe = handle.subscribe((update) => {
        if (!active) return;
        sawLiveUpdate = true;
        if (update.kind === "remove") onChange(null);
        else if (update.kind === "upsert")
          onChange(parseTurnStart(update.agent));
      });
    }
    if (typeof handle?.refresh === "function") {
      void handle
        .refresh()
        .then((result) => {
          if (!active || sawLiveUpdate) return;
          onChange(parseTurnStart(result?.agent));
        })
        .catch(() => {});
    }
  } catch {
    // Host disconnected or unavailable; leave elapsed hidden.
  }
  return () => {
    active = false;
    try {
      unsubscribe?.();
    } catch {}
  };
}
