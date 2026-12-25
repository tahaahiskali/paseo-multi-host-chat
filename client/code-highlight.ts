export type CodeLanguage =
  | "cpp"
  | "ini"
  | "yaml"
  | "json"
  | "python"
  | "rust"
  | "script"
  | "shell"
  | "markup"
  | "markdown"
  | "diff"
  | "plain";

export type TokenKind =
  | "plain"
  | "comment"
  | "string"
  | "number"
  | "keyword"
  | "type"
  | "property"
  | "section"
  | "operator"
  | "tag"
  | "attr"
  | "diffAdd"
  | "diffDel"
  | "diffHunk"
  | "diffMeta";

export interface CodeToken {
  readonly kind: TokenKind;
  readonly text: string;
}

export interface HighlightedLine {
  readonly number: number;
  readonly tokens: readonly CodeToken[];
  readonly rowTone?: "add" | "del" | "hunk";
}

export interface HighlightResult {
  readonly language: CodeLanguage;
  readonly label: string;
  readonly lines: readonly HighlightedLine[];
  readonly lineCount: number;
  readonly plainFallback: boolean;
  readonly largePlain: boolean;
}

export const MAX_HIGHLIGHT_LINES = 1_500;
export const MAX_HIGHLIGHT_CHARS = 160_000;

const LANGUAGE_LABELS: Record<CodeLanguage, string> = {
  cpp: "C/C++",
  ini: "INI",
  yaml: "YAML",
  json: "JSON",
  python: "Python",
  rust: "Rust",
  script: "Code",
  shell: "Shell",
  markup: "Markup",
  markdown: "Markdown",
  diff: "Diff",
  plain: "Text",
};

const EXT_TO_LANGUAGE: Readonly<Record<string, CodeLanguage>> = {
  c: "cpp",
  h: "cpp",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hh: "cpp",
  hpp: "cpp",
  hxx: "cpp",
  cu: "cpp",
  cuh: "cpp",
  ino: "cpp",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  properties: "ini",
  toml: "ini",
  desktop: "ini",
  service: "ini",
  timer: "ini",
  socket: "ini",
  yml: "yaml",
  yaml: "yaml",
  json: "json",
  jsonc: "json",
  jsonl: "json",
  ndjson: "json",
  py: "python",
  pyi: "python",
  pyw: "python",
  js: "script",
  jsx: "script",
  mjs: "script",
  cjs: "script",
  ts: "script",
  tsx: "script",
  mts: "script",
  cts: "script",
  go: "script",
  rs: "rust",
  java: "script",
  kt: "script",
  swift: "script",
  cs: "script",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  fish: "shell",
  mk: "shell",
  cmake: "shell",
  html: "markup",
  htm: "markup",
  xml: "markup",
  svg: "markup",
  urdf: "markup",
  xacro: "markup",
  sdf: "markup",
  launch: "markup",
  plist: "markup",
  css: "markup",
  scss: "markup",
  md: "markdown",
  mdx: "markdown",
  diff: "diff",
  patch: "diff",
};

const FILE_TO_LANGUAGE: Readonly<Record<string, CodeLanguage>> = {
  cmakelists: "shell",
  "cmakelists.txt": "shell",
  dockerfile: "shell",
  makefile: "shell",
  gnumakefile: "shell",
  ".gitignore": "ini",
  ".gitattributes": "ini",
  ".editorconfig": "ini",
  ".env.example": "ini",
  ".env.sample": "ini",
  ".env.template": "ini",
};

const CPP_KEYWORDS = new Set([
  "alignas", "alignof", "and", "asm", "auto", "break", "case", "catch",
  "class", "co_await", "co_return", "co_yield", "concept", "const",
  "consteval", "constexpr", "constinit", "continue", "decltype", "default",
  "delete", "do", "else", "enum", "explicit", "export", "extern", "false",
  "final", "for", "friend", "goto", "if", "inline", "mutable", "namespace",
  "new", "noexcept", "not", "nullptr", "operator", "or", "override", "private",
  "protected", "public", "register", "reinterpret_cast", "requires", "return",
  "sizeof", "static", "static_assert", "static_cast", "struct", "switch",
  "template", "this", "throw", "true", "try", "typedef", "typeid", "typename",
  "union", "using", "virtual", "volatile", "while", "const_cast",
  "dynamic_cast", "__global__", "__device__", "__host__", "__shared__",
]);

const CPP_TYPES = new Set([
  "bool", "char", "char8_t", "char16_t", "char32_t", "double", "float", "int",
  "long", "short", "signed", "unsigned", "void", "wchar_t", "size_t",
  "ssize_t", "ptrdiff_t", "int8_t", "int16_t", "int32_t", "int64_t",
  "uint8_t", "uint16_t", "uint32_t", "uint64_t", "string", "vector", "map",
  "unordered_map", "set", "optional", "variant", "unique_ptr", "shared_ptr",
  "span", "array", "tuple", "pair", "std",
]);

const PYTHON_KEYWORDS = new Set([
  "and", "as", "assert", "async", "await", "break", "class", "continue", "def",
  "del", "elif", "else", "except", "False", "finally", "for", "from", "global",
  "if", "import", "in", "is", "lambda", "match", "case", "None", "nonlocal",
  "not", "or", "pass", "raise", "return", "True", "try", "while", "with",
  "yield",
]);

const PYTHON_TYPES = new Set([
  "bool", "bytes", "dict", "float", "frozenset", "int", "list", "object",
  "set", "str", "tuple", "type", "Any", "Callable", "Dict", "Iterable",
  "List", "Mapping", "Optional", "Sequence", "Set", "Tuple", "Union", "self",
  "cls",
]);

const SCRIPT_KEYWORDS = new Set([
  "as", "async", "await", "break", "case", "catch", "class", "const",
  "continue", "debugger", "default", "defer", "delete", "do", "else", "enum",
  "export", "extends", "false", "finally", "fn", "for", "from", "func",
  "function", "go", "if", "impl", "implements", "import", "in", "instanceof",
  "interface", "let", "loop", "match", "mod", "mut", "new", "nil", "null",
  "of", "package", "private", "protected", "pub", "public", "range",
  "readonly", "return", "select", "self", "static", "struct", "super",
  "switch", "this", "throw", "trait", "true", "try", "type", "typeof",
  "undefined", "unsafe", "use", "var", "void", "where", "while", "yield",
]);

const SCRIPT_TYPES = new Set([
  "any", "bigint", "bool", "boolean", "byte", "char", "error", "f32", "f64",
  "float32", "float64", "i8", "i16", "i32", "i64", "int", "int8", "int16",
  "int32", "int64", "isize", "never", "number", "object", "rune", "str",
  "string", "symbol", "u8", "u16", "u32", "u64", "uint", "unknown", "usize",
  "Array", "Map", "Promise", "Record", "Set", "Option", "Result", "String",
  "Vec",
]);

const SHELL_KEYWORDS = new Set([
  "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while",
  "until", "case", "esac", "function", "return", "exit", "local", "export",
  "readonly", "unset", "set", "shift", "source", "true", "false", "FROM",
  "RUN", "CMD", "COPY", "ADD", "ENV", "ARG", "WORKDIR", "EXPOSE", "ENTRYPOINT",
  "USER", "LABEL", "cmake_minimum_required", "project", "add_executable",
  "add_library", "target_link_libraries", "target_include_directories",
  "find_package", "include", "option", "endif", "endforeach", "endfunction",
]);

export function detectLanguage(filePath: string): CodeLanguage {
  const base = filePath.split("/").filter(Boolean).at(-1)?.toLowerCase() ?? "";
  if (!base) return "plain";
  if (Object.hasOwn(FILE_TO_LANGUAGE, base)) return FILE_TO_LANGUAGE[base];
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "plain";
  const ext = base.slice(dot + 1);
  return Object.hasOwn(EXT_TO_LANGUAGE, ext) ? EXT_TO_LANGUAGE[ext] : "plain";
}

export function languageLabel(language: CodeLanguage): string {
  return LANGUAGE_LABELS[language];
}

function pushToken(out: CodeToken[], kind: TokenKind, text: string) {
  if (!text) return;
  const last = out[out.length - 1];
  if (last && last.kind === kind) {
    out[out.length - 1] = { kind, text: last.text + text };
  } else {
    out.push({ kind, text });
  }
}

function isIdentStart(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36
  );
}

function isIdentChar(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return isIdentStart(ch) || (code >= 48 && code <= 57);
}

function isDigit(ch: string): boolean {
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

function readQuoted(line: string, start: number, quote: string): number {
  let i = start + 1;
  while (i < line.length) {
    if (line[i] === "\\" && i + 1 < line.length) {
      i += 2;
      continue;
    }
    if (line[i] === quote) return i + 1;
    i += 1;
  }
  return line.length;
}

function readNumber(line: string, start: number): number {
  let i = start;
  if (line[i] === "0" && (line[i + 1] === "x" || line[i + 1] === "X" || line[i + 1] === "b" || line[i + 1] === "B")) {
    i += 2;
    while (i < line.length && /[0-9a-fA-F_]/.test(line[i])) i += 1;
  } else {
    while (i < line.length && /[0-9_]/.test(line[i])) i += 1;
    if (line[i] === "." && i + 1 < line.length && isDigit(line[i + 1])) {
      i += 1;
      while (i < line.length && /[0-9_]/.test(line[i])) i += 1;
    }
    if (line[i] === "e" || line[i] === "E") {
      let j = i + 1;
      if (line[j] === "+" || line[j] === "-") j += 1;
      if (j < line.length && isDigit(line[j])) {
        i = j;
        while (i < line.length && /[0-9_]/.test(line[i])) i += 1;
      }
    }
  }
  while (i < line.length && /[uUlLfF]/.test(line[i])) i += 1;
  return i;
}

function tokenizeIniLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  const trimmed = line.trimStart();
  const lead = line.length - trimmed.length;
  if (lead > 0) pushToken(out, "plain", line.slice(0, lead));
  if (!trimmed) return out;
  if (trimmed.startsWith("#") || trimmed.startsWith(";")) {
    pushToken(out, "comment", trimmed);
    return out;
  }
  if (trimmed.startsWith("[")) {
    const close = trimmed.indexOf("]");
    if (close > 0) {
      pushToken(out, "section", trimmed.slice(0, close + 1));
      const rest = trimmed.slice(close + 1);
      const commentIdx = rest.search(/\s[#;]/);
      if (commentIdx >= 0) {
        pushToken(out, "plain", rest.slice(0, commentIdx));
        pushToken(out, "comment", rest.slice(commentIdx));
      } else {
        pushToken(out, "plain", rest);
      }
      return out;
    }
  }
  const eq = trimmed.search(/[=:]/);
  if (eq > 0 && !/[\s"']/.test(trimmed[0])) {
    pushToken(out, "property", trimmed.slice(0, eq));
    pushToken(out, "operator", trimmed[eq]);
    tokenizeValueSpan(trimmed.slice(eq + 1), out, true);
    return out;
  }
  pushToken(out, "plain", trimmed);
  return out;
}

function tokenizeValueSpan(value: string, out: CodeToken[], allowSemicolonComment: boolean) {
  let i = 0;
  while (i < value.length) {
    const ch = value[i];
    if (ch === "\"" || ch === "'") {
      const end = readQuoted(value, i, ch);
      pushToken(out, "string", value.slice(i, end));
      i = end;
      continue;
    }
    if ((ch === "#" || (allowSemicolonComment && ch === ";")) && (i === 0 || /\s/.test(value[i - 1]))) {
      pushToken(out, "comment", value.slice(i));
      return;
    }
    if (isDigit(ch) || (ch === "-" && i + 1 < value.length && isDigit(value[i + 1]))) {
      const start = i;
      if (ch === "-") i += 1;
      const end = readNumber(value, i);
      if (start === 0 || /[\s,([=:]/.test(value[start - 1])) {
        pushToken(out, "number", value.slice(start, end));
        i = end;
        continue;
      }
      i = start;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < value.length && (isIdentChar(value[end]) || value[end] === "-")) end += 1;
      const word = value.slice(i, end);
      const lower = word.toLowerCase();
      if (lower === "true" || lower === "false" || lower === "null" || lower === "yes" || lower === "no" || lower === "on" || lower === "off") {
        pushToken(out, "keyword", word);
      } else {
        pushToken(out, "plain", word);
      }
      i = end;
      continue;
    }
    pushToken(out, "plain", ch);
    i += 1;
  }
}

function tokenizeYamlLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  const trimmed = line.trimStart();
  const lead = line.length - trimmed.length;
  if (lead > 0) pushToken(out, "plain", line.slice(0, lead));
  if (!trimmed) return out;
  if (trimmed.startsWith("#")) {
    pushToken(out, "comment", trimmed);
    return out;
  }
  if (trimmed === "---" || trimmed === "...") {
    pushToken(out, "section", trimmed);
    return out;
  }
  let rest = trimmed;
  if (rest.startsWith("- ")) {
    pushToken(out, "operator", "-");
    pushToken(out, "plain", " ");
    rest = rest.slice(2);
  }
  const colon = rest.search(/:\s|:$|:\t/);
  if (colon > 0 && !rest.startsWith("\"") && !rest.startsWith("'")) {
    pushToken(out, "property", rest.slice(0, colon));
    pushToken(out, "operator", ":");
    tokenizeValueSpan(rest.slice(colon + 1), out, false);
    return out;
  }
  tokenizeValueSpan(rest, out, false);
  return out;
}

function tokenizeJsonLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === "/" && line[i + 1] === "/") {
      pushToken(out, "comment", line.slice(i));
      break;
    }
    if (ch === "\"") {
      const end = readQuoted(line, i, "\"");
      let j = end;
      while (j < line.length && (line[j] === " " || line[j] === "\t")) j += 1;
      pushToken(out, line[j] === ":" ? "property" : "string", line.slice(i, end));
      i = end;
      continue;
    }
    if (isDigit(ch) || (ch === "-" && i + 1 < line.length && isDigit(line[i + 1]))) {
      const start = i;
      if (ch === "-") i += 1;
      const end = readNumber(line, i);
      pushToken(out, "number", line.slice(start, end));
      i = end;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentChar(line[end])) end += 1;
      const word = line.slice(i, end);
      pushToken(
        out,
        word === "true" || word === "false" || word === "null" ? "keyword" : "plain",
        word,
      );
      i = end;
      continue;
    }
    if ("{}[]:,".includes(ch)) {
      pushToken(out, "operator", ch);
      i += 1;
      continue;
    }
    pushToken(out, "plain", ch);
    i += 1;
  }
  return out;
}

function tokenizeCLikeLine(
  line: string,
  lang: "cpp" | "rust" | "script" | "python" | "shell",
  state: { inBlockComment: boolean },
): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  const hasBlockComment = lang === "cpp" || lang === "rust" || lang === "script";
  const hasHashComment = lang === "python" || lang === "shell";
  const hasSlashComment = lang === "cpp" || lang === "rust" || lang === "script";
  const keywords =
    lang === "cpp"
      ? CPP_KEYWORDS
      : lang === "python"
        ? PYTHON_KEYWORDS
        : lang === "shell"
          ? SHELL_KEYWORDS
          : SCRIPT_KEYWORDS;
  const types =
    lang === "cpp"
      ? CPP_TYPES
      : lang === "python"
        ? PYTHON_TYPES
        : lang === "script" || lang === "rust"
          ? SCRIPT_TYPES
          : null;

  if (lang === "cpp" && !state.inBlockComment) {
    const trimmed = line.trimStart();
    if (trimmed.startsWith("#")) {
      const lead = line.length - trimmed.length;
      if (lead > 0) pushToken(out, "plain", line.slice(0, lead));
      const directiveEnd = trimmed.search(/[\s<"]/);
      if (directiveEnd > 0) {
        pushToken(out, "section", trimmed.slice(0, directiveEnd));
        i = lead + directiveEnd;
      } else {
        pushToken(out, "section", trimmed);
        return out;
      }
    }
  }

  while (i < line.length) {
    if (state.inBlockComment) {
      const close = line.indexOf("*/", i);
      if (close < 0) {
        pushToken(out, "comment", line.slice(i));
        return out;
      }
      pushToken(out, "comment", line.slice(i, close + 2));
      state.inBlockComment = false;
      i = close + 2;
      continue;
    }
    const ch = line[i];
    if (hasSlashComment && ch === "/" && line[i + 1] === "/") {
      pushToken(out, "comment", line.slice(i));
      return out;
    }
    if (hasBlockComment && ch === "/" && line[i + 1] === "*") {
      const close = line.indexOf("*/", i + 2);
      if (close < 0) {
        pushToken(out, "comment", line.slice(i));
        state.inBlockComment = true;
        return out;
      }
      pushToken(out, "comment", line.slice(i, close + 2));
      i = close + 2;
      continue;
    }
    if (hasHashComment && ch === "#") {
      pushToken(out, "comment", line.slice(i));
      return out;
    }
    if (lang === "rust" && ch === "'") {
      const charMatch = /^'(?:[^'\\]|\\(?:.|x[0-9a-fA-F]{2}|u\{[0-9a-fA-F_]+\}))'/.exec(
        line.slice(i),
      );
      if (charMatch) {
        pushToken(out, "string", charMatch[0]);
        i += charMatch[0].length;
        continue;
      }
      const lifeMatch = /^'[A-Za-z_][A-Za-z0-9_]*/.exec(line.slice(i));
      if (lifeMatch) {
        pushToken(out, "type", lifeMatch[0]);
        i += lifeMatch[0].length;
        continue;
      }
      pushToken(out, "plain", ch);
      i += 1;
      continue;
    }
    if (ch === "\"" || ch === "'" || (lang === "script" && ch === "`")) {
      const end = readQuoted(line, i, ch);
      pushToken(out, "string", line.slice(i, end));
      i = end;
      continue;
    }
    if (lang === "cpp" && ch === "<" && out[0]?.kind === "section" && out[0].text.startsWith("#include")) {
      const close = line.indexOf(">", i + 1);
      if (close > i) {
        pushToken(out, "string", line.slice(i, close + 1));
        i = close + 1;
        continue;
      }
    }
    if (lang === "shell" && ch === "$") {
      let end = i + 1;
      if (line[end] === "{") {
        const close = line.indexOf("}", end + 1);
        end = close > end ? close + 1 : line.length;
      } else {
        while (end < line.length && isIdentChar(line[end])) end += 1;
      }
      pushToken(out, "property", line.slice(i, end));
      i = end;
      continue;
    }
    if (lang === "python" && ch === "@" && (i === 0 || /^\s+$/.test(line.slice(0, i)))) {
      let end = i + 1;
      while (end < line.length && (isIdentChar(line[end]) || line[end] === ".")) end += 1;
      pushToken(out, "section", line.slice(i, end));
      i = end;
      continue;
    }
    if (isDigit(ch)) {
      const end = readNumber(line, i);
      pushToken(out, "number", line.slice(i, end));
      i = end;
      continue;
    }
    if (isIdentStart(ch)) {
      let end = i + 1;
      while (end < line.length && isIdentChar(line[end])) end += 1;
      const word = line.slice(i, end);
      if (keywords.has(word)) {
        pushToken(out, "keyword", word);
      } else if (types?.has(word)) {
        pushToken(out, "type", word);
      } else if (
        lang === "cpp" &&
        word.length > 1 &&
        /^[A-Z][A-Z0-9_]+$/.test(word)
      ) {
        pushToken(out, "number", word);
      } else if (
        (lang === "cpp" || lang === "rust" || lang === "script") &&
        /^[A-Z][A-Za-z0-9_]*$/.test(word) &&
        /[a-z]/.test(word)
      ) {
        pushToken(out, "type", word);
      } else {
        pushToken(out, "plain", word);
      }
      i = end;
      continue;
    }
    if ("=+-*/%!&|^~<>?:".includes(ch)) {
      pushToken(out, "operator", ch);
      i += 1;
      continue;
    }
    pushToken(out, "plain", ch);
    i += 1;
  }
  return out;
}

function tokenizeMarkupLine(
  line: string,
  state: { inBlockComment: boolean },
): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  while (i < line.length) {
    if (state.inBlockComment) {
      const close = line.indexOf("-->", i);
      if (close < 0) {
        pushToken(out, "comment", line.slice(i));
        return out;
      }
      pushToken(out, "comment", line.slice(i, close + 3));
      state.inBlockComment = false;
      i = close + 3;
      continue;
    }
    if (line.startsWith("<!--", i)) {
      const close = line.indexOf("-->", i + 4);
      if (close < 0) {
        pushToken(out, "comment", line.slice(i));
        state.inBlockComment = true;
        return out;
      }
      pushToken(out, "comment", line.slice(i, close + 3));
      i = close + 3;
      continue;
    }
    if (line[i] === "<") {
      const close = line.indexOf(">", i + 1);
      if (close > i) {
        const inner = line.slice(i + 1, close);
        pushToken(out, "operator", "<");
        let j = 0;
        if (inner.startsWith("/") || inner.startsWith("!") || inner.startsWith("?")) {
          pushToken(out, "operator", inner[0]);
          j = 1;
        }
        let tagEnd = j;
        while (tagEnd < inner.length && !/[\s/?]/.test(inner[tagEnd])) tagEnd += 1;
        pushToken(out, "tag", inner.slice(j, tagEnd));
        j = tagEnd;
        while (j < inner.length) {
          const ch = inner[j];
          if (ch === "\"" || ch === "'") {
            const end = readQuoted(inner, j, ch);
            pushToken(out, "string", inner.slice(j, end));
            j = end;
            continue;
          }
          if (isIdentStart(ch)) {
            let end = j + 1;
            while (end < inner.length && (isIdentChar(inner[end]) || inner[end] === "-" || inner[end] === ":")) end += 1;
            pushToken(out, "attr", inner.slice(j, end));
            j = end;
            continue;
          }
          if (ch === "=" || ch === "/") {
            pushToken(out, "operator", ch);
            j += 1;
            continue;
          }
          pushToken(out, "plain", ch);
          j += 1;
        }
        pushToken(out, "operator", ">");
        i = close + 1;
        continue;
      }
    }
    pushToken(out, "plain", line[i]);
    i += 1;
  }
  return out;
}

function tokenizeMarkdownLine(line: string): CodeToken[] {
  const out: CodeToken[] = [];
  if (/^\s*#{1,6}\s/.test(line)) {
    pushToken(out, "section", line);
    return out;
  }
  if (/^\s*```/.test(line)) {
    pushToken(out, "keyword", line);
    return out;
  }
  if (/^\s*>/.test(line)) {
    pushToken(out, "comment", line);
    return out;
  }
  let i = 0;
  while (i < line.length) {
    if (line[i] === "`") {
      const close = line.indexOf("`", i + 1);
      if (close > i) {
        pushToken(out, "string", line.slice(i, close + 1));
        i = close + 1;
        continue;
      }
    }
    pushToken(out, "plain", line[i]);
    i += 1;
  }
  return out;
}

function tokenizeDiffLine(line: string): {
  tokens: CodeToken[];
  rowTone?: "add" | "del" | "hunk";
} {
  if (
    line.startsWith("diff --git ") ||
    line.startsWith("index ") ||
    line.startsWith("+++ ") ||
    line.startsWith("--- ") ||
    line.startsWith("new file mode") ||
    line.startsWith("deleted file mode") ||
    line.startsWith("rename ")
  ) {
    return { tokens: [{ kind: "diffMeta", text: line }] };
  }
  if (line.startsWith("@@")) {
    return { tokens: [{ kind: "diffHunk", text: line }], rowTone: "hunk" };
  }
  if (line.startsWith("+")) {
    return { tokens: [{ kind: "diffAdd", text: line }], rowTone: "add" };
  }
  if (line.startsWith("-")) {
    return { tokens: [{ kind: "diffDel", text: line }], rowTone: "del" };
  }
  return { tokens: [{ kind: "plain", text: line }] };
}

export function highlightSource(
  text: string,
  filePathOrLanguage: string,
  explicitLanguage?: CodeLanguage,
): HighlightResult {
  const language = explicitLanguage ?? detectLanguage(filePathOrLanguage);
  const label = languageLabel(language);
  const rawLines = text.replace(/\r\n/g, "\n").split("\n");
  const lineCount = rawLines.length;
  const largePlain =
    text.length > MAX_HIGHLIGHT_CHARS || lineCount > MAX_HIGHLIGHT_LINES;
  if (largePlain) {
    return {
      language,
      label,
      lines: [],
      lineCount,
      plainFallback: language !== "plain",
      largePlain: true,
    };
  }
  if (language === "plain") {
    return {
      language,
      label,
      lineCount,
      plainFallback: false,
      largePlain: false,
      lines: rawLines.map((line, index) => ({
        number: index + 1,
        tokens: line ? [{ kind: "plain", text: line }] : [],
      })),
    };
  }

  const state = { inBlockComment: false };
  const lines: HighlightedLine[] = rawLines.map((line, index) => {
    const number = index + 1;
    if (language === "diff") {
      return { number, ...tokenizeDiffLine(line) };
    }
    if (language === "ini") {
      return { number, tokens: tokenizeIniLine(line) };
    }
    if (language === "yaml") {
      return { number, tokens: tokenizeYamlLine(line) };
    }
    if (language === "json") {
      return { number, tokens: tokenizeJsonLine(line) };
    }
    if (language === "markup") {
      return { number, tokens: tokenizeMarkupLine(line, state) };
    }
    if (language === "markdown") {
      return { number, tokens: tokenizeMarkdownLine(line) };
    }
    return { number, tokens: tokenizeCLikeLine(line, language, state) };
  });

  return { language, label, lines, lineCount, plainFallback: false, largePlain: false };
}

function parseHexColor(color: string): [number, number, number] | null {
  const hex = color.trim().replace(/^#/, "");
  if (hex.length === 3) {
    return [
      parseInt(hex[0] + hex[0], 16),
      parseInt(hex[1] + hex[1], 16),
      parseInt(hex[2] + hex[2], 16),
    ];
  }
  if (hex.length === 6 || hex.length === 8) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  return null;
}

export function isLightBackground(color: string): boolean {
  const rgb = parseHexColor(color);
  if (!rgb) return false;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.35;
}

export interface CodePalette {
  readonly light: boolean;
  readonly tokens: Readonly<Record<TokenKind, string>>;
  readonly rowBg: Readonly<Record<"add" | "del" | "hunk", string>>;
}

export function codePalette(
  surface0: string,
  foreground: string,
  foregroundMuted: string,
): CodePalette {
  const light = isLightBackground(surface0);
  if (light) {
    return {
      light: true,
      tokens: {
        plain: foreground,
        comment: "#57606a",
        string: "#116329",
        number: "#9a3412",
        keyword: "#7c3aed",
        type: "#0e7490",
        property: "#0550ae",
        section: "#9a3412",
        operator: "#0369a1",
        tag: "#116329",
        attr: "#0550ae",
        diffAdd: "#116329",
        diffDel: "#b42318",
        diffHunk: "#0550ae",
        diffMeta: foregroundMuted,
      },
      rowBg: {
        add: "#dafbe1",
        del: "#ffebe9",
        hunk: "#ddf4ff",
      },
    };
  }
  return {
    light: false,
    tokens: {
      plain: foreground,
      comment: "#8b949e",
      string: "#7ee787",
      number: "#f0a45d",
      keyword: "#d2a8ff",
      type: "#79c0ff",
      property: "#79c0ff",
      section: "#f2cc60",
      operator: "#a5d6ff",
      tag: "#7ee787",
      attr: "#79c0ff",
      diffAdd: "#7ee787",
      diffDel: "#ff938a",
      diffHunk: "#79c0ff",
      diffMeta: foregroundMuted,
    },
    rowBg: {
      add: "#2ea04329",
      del: "#f8514929",
      hunk: "#388bfd24",
    },
  };
}
