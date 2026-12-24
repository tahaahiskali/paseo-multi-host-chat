export const BOARD_WINDOW_TITLE = "Multi-Host Chat";

export interface TitleElementLike {
  readonly isConnected?: boolean;
  getClientRects(): { readonly length: number };
  getBoundingClientRect(): { readonly width: number; readonly height: number };
}

export interface TitleDocumentLike {
  title: string;
}

interface ObserverLike {
  observe(target: unknown): void;
  disconnect(): void;
}

type ObserverCtor = new (callback: () => void) => ObserverLike;

export interface ObserveTitleOptions {
  readonly title?: string;
  readonly ResizeObserver?: ObserverCtor;
  readonly IntersectionObserver?: ObserverCtor;
}

function isElementVisible(el: TitleElementLike): boolean {
  if (el.isConnected === false) return false;
  if (!el.getClientRects().length) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 || rect.height > 0;
}

// Keep the browser/Electron window title aligned with the board whenever it
// mounts or is uncovered from a navigation stack, without overwriting another
// route's title while this board stays hidden behind it.
export function observeBoardTitle(
  element: TitleElementLike | null | undefined,
  doc: TitleDocumentLike | null | undefined,
  options?: ObserveTitleOptions,
): () => void {
  if (!element || !doc) return () => {};
  const title = options?.title ?? BOARD_WINDOW_TITLE;
  const ResizeCtor =
    options && "ResizeObserver" in options
      ? options.ResizeObserver
      : typeof ResizeObserver === "function"
        ? (ResizeObserver as unknown as ObserverCtor)
        : undefined;
  const IntersectionCtor =
    options && "IntersectionObserver" in options
      ? options.IntersectionObserver
      : typeof IntersectionObserver === "function"
        ? (IntersectionObserver as unknown as ObserverCtor)
        : undefined;

  let shown = false;
  const sync = () => {
    const visible = isElementVisible(element);
    if (visible && !shown) doc.title = title;
    shown = visible;
  };

  sync();
  const resize = ResizeCtor ? new ResizeCtor(sync) : null;
  resize?.observe(element);
  const intersection = IntersectionCtor ? new IntersectionCtor(sync) : null;
  intersection?.observe(element);
  return () => {
    resize?.disconnect();
    intersection?.disconnect();
  };
}
