import { test } from "node:test";
import assert from "node:assert/strict";
import { BOARD_THEMES } from "../client/themes.ts";

function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, `Expected 6-digit hex color, got ${hex}`);
  const rgb = [0, 2, 4].map((offset) => {
    const channel = parseInt(m[1].slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928
      ? channel / 12.92
      : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}

function contrastRatio(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

test("curated Paseo themes have unique ids, both appearances, and WCAG-AA text contrast", () => {
  assert.ok(BOARD_THEMES.length >= 2);
  const ids = new Set(BOARD_THEMES.map((t) => t.id));
  const names = new Set(BOARD_THEMES.map((t) => t.name));
  assert.equal(ids.size, BOARD_THEMES.length);
  assert.equal(names.size, BOARD_THEMES.length);
  assert.ok(BOARD_THEMES.some((t) => t.appearance === "dark"));
  assert.ok(BOARD_THEMES.some((t) => t.appearance === "light"));

  for (const theme of BOARD_THEMES) {
    const {
      background,
      raised,
      foreground,
      mutedForeground,
      border,
      control,
      accent,
      ring,
    } = theme.colors;
    assert.ok(accent, `${theme.id} must define an accent color`);
    for (const color of [
      background,
      raised,
      foreground,
      mutedForeground,
      border,
      control,
      accent,
      ring,
    ]) {
      assert.match(color, /^#[0-9a-f]{6}$/i);
    }
    assert.ok(
      contrastRatio(foreground, background) >= 7,
      `${theme.id} foreground on background contrast too low`,
    );
    assert.ok(
      contrastRatio(foreground, raised) >= 7,
      `${theme.id} foreground on raised contrast too low`,
    );
    assert.ok(
      contrastRatio(mutedForeground, raised) >= 4.5,
      `${theme.id} mutedForeground on raised contrast too low`,
    );
    const accentForeground =
      theme.appearance === "light" ? "#ffffff" : background;
    assert.ok(
      contrastRatio(accent, accentForeground) >= 4.5,
      `${theme.id} accent vs accentForeground contrast too low`,
    );
    assert.ok(
      contrastRatio(accent, background) >= 4.5,
      `${theme.id} accent on background contrast too low`,
    );
    assert.ok(
      contrastRatio(accent, raised) >= 4.5,
      `${theme.id} accent on raised contrast too low`,
    );
    assert.ok(
      contrastRatio(accent, control) >= 4.5,
      `${theme.id} accent on control contrast too low`,
    );
    assert.ok(
      contrastRatio(ring, background) >= 3,
      `${theme.id} ring on background contrast too low`,
    );
  }
});
