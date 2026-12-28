import { isCandidateImageFile } from "./images.ts";

export const MAX_TEXT_FILE_BYTES = 128 * 1024;
export const COMPACT_FILE_ACCEPT = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "text/markdown",
  "text/plain",
  "application/json",
  ".md",
  ".markdown",
  ".mdx",
  ".txt",
  ".json",
  ".jsonl",
  ".yaml",
  ".yml",
  ".toml",
  ".ini",
  ".cfg",
  ".conf",
  ".csv",
  ".tsv",
  ".xml",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".ts",
  ".tsx",
  ".py",
  ".rb",
  ".rs",
  ".go",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".cs",
  ".php",
  ".sh",
  ".bash",
  ".zsh",
  ".sql",
  ".log",
  ".diff",
  ".patch",
  ".tex",
  ".rst",
  ".org",
].join(",");

const GENERIC_MIMES = new Set(["", "application/octet-stream"]);
const TEXT_MIMES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/xhtml+xml",
  "application/yaml",
  "application/x-yaml",
  "application/toml",
  "application/javascript",
  "application/x-javascript",
  "application/ecmascript",
  "application/typescript",
  "application/x-typescript",
  "application/x-sh",
  "application/x-shellscript",
  "application/sql",
  "application/graphql",
]);
const TEXT_NAME_RE =
  /\.(md|markdown|mdx|txt|json|jsonl|yaml|yml|toml|ini|cfg|conf|csv|tsv|xml|html?|css|scss|less|js|jsx|mjs|cjs|ts|tsx|mts|cts|py|rb|rs|go|java|kt|swift|c|h|cc|cpp|cxx|hpp|cs|php|sh|bash|zsh|fish|ps1|sql|graphql|gql|proto|tf|hcl|lua|r|tex|rst|org|log|diff|patch|cmake|urdf|xacro|sdf|launch|dockerfile|makefile|gitignore|editorconfig)$/i;
const TEXT_BASENAME_RE =
  /^(readme|license|changelog|makefile|dockerfile|gemfile|procfile)$/i;
const BINARY_CONTROL_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f]/;

export type TextAttachment = Readonly<{
  name: string;
  text: string;
  bytes: number;
}>;

export type ExtractedFiles = {
  images: File[];
  textFiles: File[];
  unsupported: File[];
};

function normalizeMime(raw: string): string {
  return raw.trim().toLowerCase().split(";")[0].trim();
}

export function isCandidateTextFile(file: Pick<File, "name" | "type">): boolean {
  const mime = normalizeMime(file.type || "");
  if (mime === "image/svg+xml" || mime.startsWith("image/")) return false;
  if (mime.startsWith("text/")) return true;
  if (TEXT_MIMES.has(mime)) return true;
  if (GENERIC_MIMES.has(mime) && file.name) {
    const base = file.name.split(/[\\/]/).pop() ?? file.name;
    return TEXT_NAME_RE.test(base) || TEXT_BASENAME_RE.test(base);
  }
  return false;
}

export function classifyFiles(files: readonly File[]): ExtractedFiles {
  const images: File[] = [];
  const textFiles: File[] = [];
  const unsupported: File[] = [];
  for (const file of files) {
    if (isCandidateImageFile(file)) {
      images.push(file);
    } else if (isCandidateTextFile(file)) {
      textFiles.push(file);
    } else {
      unsupported.push(file);
    }
  }
  return { images, textFiles, unsupported };
}

export function extractClipboardFiles(
  data: DataTransfer | null | undefined,
): ExtractedFiles {
  if (!data) return { images: [], textFiles: [], unsupported: [] };
  const fromItems: File[] = [];
  if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind !== "file") continue;
      const file = item.getAsFile();
      if (file) fromItems.push(file);
    }
  }
  const fromFiles = Array.from(data.files ?? []);
  // Prefer the fuller list without collapsing distinct files that share metadata.
  const all = fromFiles.length > fromItems.length ? fromFiles : fromItems;
  return classifyFiles(all);
}

export function isClipboardFileNameList(
  text: string,
  files: readonly Pick<File, "name">[],
): boolean {
  const trimmed = text.trim();
  if (!trimmed || !files.length) return false;
  const names = new Set(
    files
      .map((file) => (file.name.split(/[\\/]/).pop() ?? file.name).trim())
      .filter(Boolean),
  );
  if (!names.size) return false;
  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return (
    lines.length > 0 &&
    lines.length <= files.length &&
    lines.every((line) => names.has(line))
  );
}

export function sanitizeFileName(raw: string): string {
  const base = (raw.split(/[\\/]/).pop() ?? raw)
    .replace(/[\x00-\x1f\x7f]+/g, " ")
    .trim();
  if (!base) return "file.txt";
  return base.length > 120 ? base.slice(0, 120) : base;
}

export async function prepareTextAttachment(
  file: Blob & { name?: string },
): Promise<TextAttachment> {
  if (file.size === 0 || file.size > MAX_TEXT_FILE_BYTES) {
    throw new Error("Attach a non-empty UTF-8 text file of up to 128 KiB.");
  }
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(
      await file.arrayBuffer(),
    );
  } catch {
    throw new Error("Attach a non-empty UTF-8 text file of up to 128 KiB.");
  }
  const text = decoded.startsWith("\uFEFF") ? decoded.slice(1) : decoded;
  if (!text.trim() || BINARY_CONTROL_RE.test(text)) {
    throw new Error("Attach a non-empty UTF-8 text file of up to 128 KiB.");
  }
  return {
    name: sanitizeFileName(file.name ?? ""),
    text,
    bytes: file.size,
  };
}

export function formatTextAttachment(file: TextAttachment): string {
  return `Attached file · ${file.name}\n${file.text}`;
}

export function composeDraftText(
  text: string,
  textFiles?: readonly TextAttachment[],
): string {
  if (!textFiles?.length) return text;
  const blocks = textFiles.map(formatTextAttachment);
  const body = text.trimEnd();
  return body ? `${body}\n\n${blocks.join("\n\n")}` : blocks.join("\n\n");
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
}
