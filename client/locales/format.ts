import type { CopyFn } from "./copy.ts";

export function formatElapsed(seconds: number, tr: CopyFn): string {
  const clamped = Math.max(0, Math.floor(seconds));
  return tr("{minutes}m {seconds}s", {
    minutes: Math.floor(clamped / 60),
    seconds: clamped % 60,
  });
}

export function formatLastActivity(seconds: number, tr: CopyFn): string {
  const clamped = Math.max(0, seconds);
  if (clamped < 60) return tr("now");
  if (clamped < 3600)
    return tr("{count}m", { count: Math.floor(clamped / 60) });
  if (clamped < 86400)
    return tr("{count}h", { count: Math.floor(clamped / 3600) });
  return tr("{count}d", { count: Math.floor(clamped / 86400) });
}

export function formatBoardIssue(
  key:
    | "Could not save the layout: {error}"
    | "Could not update the board: {error}",
  detail: string,
  tr: CopyFn,
): string {
  return tr(key, { error: tr(detail) });
}
