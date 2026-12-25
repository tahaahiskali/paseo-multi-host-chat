import assert from "node:assert/strict";
import test from "node:test";
import {
  codePalette,
  detectLanguage,
  highlightSource,
  MAX_HIGHLIGHT_LINES,
} from "../client/code-highlight.ts";

function luminance(hex) {
  const clean = hex.replace(/^#/, "");
  const [r, g, b] = [0, 2, 4].map((offset) => {
    const v = parseInt(clean.slice(offset, offset + 2), 16) / 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("detectLanguage recognizes C++, INI, YAML, JSON, Python, Shell, Markup, Markdown and Diff", () => {
  assert.equal(detectLanguage("src/controller.cpp"), "cpp");
  assert.equal(detectLanguage("include/driver.hpp"), "cpp");
  assert.equal(detectLanguage("config/sensor.ini"), "ini");
  assert.equal(detectLanguage("service/app.conf"), "ini");
  assert.equal(detectLanguage("config/robot.yaml"), "yaml");
  assert.equal(detectLanguage("package.json"), "json");
  assert.equal(detectLanguage("scripts/eval.py"), "python");
  assert.equal(detectLanguage("CMakeLists.txt"), "shell");
  assert.equal(detectLanguage("web/page.html"), "markup");
  assert.equal(detectLanguage("docs/README.md"), "markdown");
  assert.equal(detectLanguage("changes.patch"), "diff");
  assert.equal(detectLanguage("notes.txt"), "plain");
});

test("highlightSource tokenizes C++ preprocessor, keywords, types, comments, strings and numbers", () => {
  const sample = [
    "#include <vector>",
    "/* multi-line",
    "   comment */",
    "static int count = 42; // inline",
    'const char* msg = "hello";',
  ].join("\n");
  const result = highlightSource(sample, "src/main.cpp");
  assert.equal(result.language, "cpp");
  assert.equal(result.plainFallback, false);
  assert.equal(result.lines.length, 5);
  assert.deepEqual(
    result.lines[0].tokens.map((t) => [t.kind, t.text]),
    [
      ["section", "#include"],
      ["plain", " "],
      ["string", "<vector>"],
    ],
  );
  assert.deepEqual(result.lines[1].tokens, [
    { kind: "comment", text: "/* multi-line" },
  ]);
  assert.deepEqual(result.lines[2].tokens, [
    { kind: "comment", text: "   comment */" },
  ]);
  assert.ok(result.lines[3].tokens.some((t) => t.kind === "keyword" && t.text === "static"));
  assert.ok(result.lines[3].tokens.some((t) => t.kind === "type" && t.text === "int"));
  assert.ok(result.lines[3].tokens.some((t) => t.kind === "number" && t.text === "42"));
  assert.ok(result.lines[3].tokens.some((t) => t.kind === "comment" && t.text === "// inline"));
  assert.ok(result.lines[4].tokens.some((t) => t.kind === "string" && t.text === '"hello"'));
});

test("highlightSource tokenizes INI sections, keys, values and comments", () => {
  const sample = [
    "; camera defaults",
    "[camera.front]",
    "fps = 30 # target rate",
    'mode = "rgb"',
    "enabled = true",
  ].join("\n");
  const result = highlightSource(sample, "config/camera.ini");
  assert.equal(result.language, "ini");
  assert.deepEqual(result.lines[0].tokens, [
    { kind: "comment", text: "; camera defaults" },
  ]);
  assert.deepEqual(result.lines[1].tokens, [
    { kind: "section", text: "[camera.front]" },
  ]);
  assert.ok(result.lines[2].tokens.some((t) => t.kind === "property" && t.text.trim() === "fps"));
  assert.ok(result.lines[2].tokens.some((t) => t.kind === "number" && t.text === "30"));
  assert.ok(result.lines[2].tokens.some((t) => t.kind === "comment" && t.text === "# target rate"));
  assert.ok(result.lines[3].tokens.some((t) => t.kind === "string" && t.text === '"rgb"'));
  assert.ok(result.lines[4].tokens.some((t) => t.kind === "keyword" && t.text === "true"));
});

test("highlightSource classifies unified diff lines with row tones", () => {
  const patch = [
    "diff --git a/a.cpp b/a.cpp",
    "--- a/a.cpp",
    "+++ b/a.cpp",
    "@@ -1,2 +1,2 @@",
    " int x = 1;",
    "-int y = 2;",
    "+int y = 3;",
  ].join("\n");
  const result = highlightSource(patch, "a.cpp", "diff");
  assert.equal(result.lines[0].tokens[0].kind, "diffMeta");
  assert.equal(result.lines[3].rowTone, "hunk");
  assert.equal(result.lines[5].rowTone, "del");
  assert.equal(result.lines[6].rowTone, "add");
});

test("highlightSource falls back cleanly above line limit for code, plain text and diffs", () => {
  const huge = Array.from({ length: MAX_HIGHLIGHT_LINES + 5 }, (_, i) => `int x${i} = ${i};`).join("\n");
  const code = highlightSource(huge, "big.cpp");
  assert.equal(code.plainFallback, true);
  assert.equal(code.largePlain, true);
  assert.equal(code.lineCount, MAX_HIGHLIGHT_LINES + 5);
  assert.equal(code.lines.length, 0);

  const hugePlain = Array.from({ length: MAX_HIGHLIGHT_LINES + 5 }, (_, i) => `row ${i}`).join("\n");
  const plain = highlightSource(hugePlain, "big.txt");
  assert.equal(plain.largePlain, true);
  assert.equal(plain.lineCount, MAX_HIGHLIGHT_LINES + 5);
  assert.equal(plain.lines.length, 0);

  const hugeDiff = Array.from({ length: MAX_HIGHLIGHT_LINES + 5 }, (_, i) => `+line ${i}`).join("\n");
  const diff = highlightSource(hugeDiff, "big.diff", "diff");
  assert.equal(diff.largePlain, true);
  assert.equal(diff.lineCount, MAX_HIGHLIGHT_LINES + 5);
  assert.equal(diff.lines.length, 0);
});

test("highlightSource handles Rust lifetimes without turning the rest of the line into a string", () => {
  const sample = "fn pick<'a>(x: &'a str) -> char { 'x' }";
  const result = highlightSource(sample, "src/lib.rs");
  assert.equal(result.language, "rust");
  const tokens = result.lines[0].tokens;
  assert.equal(tokens.map((t) => t.text).join(""), sample);
  assert.ok(tokens.filter((t) => t.kind === "type" && t.text === "'a").length === 2);
  assert.ok(tokens.some((t) => t.kind === "string" && t.text === "'x'"));
  assert.ok(!tokens.some((t) => t.kind === "string" && t.text.includes("str")));
});

test("codePalette meets WCAG AA contrast on dark and light surfaces", () => {
  const darkBg = "#11151c";
  const dark = codePalette(darkBg, "#e6edf3", "#8b949e");
  assert.equal(dark.light, false);
  for (const [kind, color] of Object.entries(dark.tokens)) {
    assert.ok(
      contrast(color, darkBg) >= 4.5,
      `Dark token ${kind} (${color}) contrast below 4.5`,
    );
  }
  const lightBg = "#faf8f4";
  const light = codePalette(lightBg, "#1f2328", "#57606a");
  assert.equal(light.light, true);
  for (const [kind, color] of Object.entries(light.tokens)) {
    assert.ok(
      contrast(color, lightBg) >= 4.5,
      `Light token ${kind} (${color}) contrast below 4.5`,
    );
  }
});
