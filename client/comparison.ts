import type { Target } from "./collaboration.ts";
import { translator, type CopyFn } from "./locales/copy.ts";
export type Answer = { target: Target; value: string };
const defaultCopy = translator("en");

export function commonPoints(items: Answer[]) {
  const groups = new Map<string, { line: string; origins: number[] }>();
  items.forEach(({ value }, i) => {
    const unique = new Set<string>();
    for (const raw of value.replace(/([.!?])\s+/gu, "$1\n").split(/\n+/u)) {
      const line = raw.trim().replace(/^[-*•#]+\s+/, "");
      const key = line.normalize("NFC").replace(/\s+/g, " ").toLowerCase();
      if (!key || key === "\x60\x60\x60" || unique.has(key)) continue;
      unique.add(key);
      const row = groups.get(key) ?? { line, origins: [] };
      row.origins.push(i + 1);
      groups.set(key, row);
    }
  });
  const all = [...groups.values()];
  return {
    shared: all.filter((row) => row.origins.length === items.length),
    partial: all.filter((row) => row.origins.length < items.length),
  };
}

export function answerLabel({ target: t }: Answer) {
  return [t.host, t.title, t.model, t.agentId.slice(0, 8)]
    .filter(Boolean)
    .join(" · ")
    .replace(/[\r\n]+/g, " ");
}
export function markdown(items: Answer[], tr: CopyFn = defaultCopy) {
  return (
    [
      "# " + tr("Reply comparison"),
      ...items.map((item, i) => {
        const heading = answerLabel(item).replace(/[\\*_[\]<>#`!|]/g, "\\$&");
        let width = 3;
        for (const match of item.value.matchAll(/`+/g))
          width = Math.max(width, match[0].length + 1);
        const fence = "`".repeat(width);
        return [
          "## " + (i + 1) + ". " + heading,
          "",
          fence + "text",
          item.value,
          fence,
        ].join("\n");
      }),
    ].join("\n\n") + "\n"
  );
}
export function exportComparison(
  items: Answer[],
  format: "md" | "print",
  tr: CopyFn = defaultCopy,
) {
  if (format === "md") {
    const url = URL.createObjectURL(
      new Blob([markdown(items, tr)], { type: "text/markdown;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "reply-comparison.md";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    return;
  }
  const frame = document.createElement("iframe");
  frame.title = tr("Reply comparison print preview");
  frame.style.cssText =
    "position:fixed;left:-200vw;top:0;width:800px;height:1000px;border:0";
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument,
      win = frame.contentWindow;
    if (!doc || !win) throw Error();
    doc.title = tr("Reply comparison");
    doc.body.style.cssText =
      "font:14px/1.55 system-ui;color:#14283d;margin:30px;overflow-wrap:anywhere";
    function append(tag: string, text: string) {
      const el = doc!.createElement(tag);
      el.textContent = text;
      doc!.body.appendChild(el);
      return el;
    }
    append("h1", doc.title);
    items.forEach((item, i) => {
      append("h2", i + 1 + ". " + answerLabel(item)).style.breakAfter = "avoid";
      append("div", item.value).style.whiteSpace = "pre-wrap";
    });
    win.addEventListener("afterprint", () => frame.remove(), { once: true });
    win.focus();
    win.print();
    setTimeout(() => frame.remove(), 120000);
  } catch {
    frame.remove();
    throw Error(tr("Print is unavailable in this client. Use Markdown."));
  }
}
