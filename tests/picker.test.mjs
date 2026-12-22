import assert from "node:assert/strict";
import { test } from "node:test";
import { SHEET_BREAKPOINT, usesBottomSheet } from "../client/locales/sheet.ts";

test("usesBottomSheet matches Paseo's compact/native sheet boundary", () => {
  assert.equal(usesBottomSheet("web", SHEET_BREAKPOINT), false);
  assert.equal(usesBottomSheet("web", 1280), false);
  assert.equal(usesBottomSheet("web", SHEET_BREAKPOINT - 1), true);
  assert.equal(usesBottomSheet("web", 390), true);
  assert.equal(usesBottomSheet("android", 1024), true);
  assert.equal(usesBottomSheet("ios", 1024), true);
});
