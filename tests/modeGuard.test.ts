import assert from "node:assert/strict";
import test from "node:test";

import {
  BOARDRELAY_MODE_ATTRIBUTE,
  checkModeGuard,
  isModeAuthorized,
  readConfiguredAppMode,
  writeConfiguredAppMode,
} from "../src/engine/modeGuard.js";
import type { AppMode } from "../src/engine/engineTypes.js";

// ---------------------------------------------------------------------------
// ModeGuard tests
// ---------------------------------------------------------------------------

test("HUMAN_LIVE is authorized", () => {
  const result = checkModeGuard("HUMAN_LIVE");
  assert.equal(result.allowed, true);
});

test("BOT is authorized", () => {
  const result = checkModeGuard("BOT");
  assert.equal(result.allowed, true);
});

test("TRAINING is authorized", () => {
  const result = checkModeGuard("TRAINING");
  assert.equal(result.allowed, true);
});

test("ANALYSIS is authorized", () => {
  const result = checkModeGuard("ANALYSIS");
  assert.equal(result.allowed, true);
});

test("POST_GAME is authorized", () => {
  const result = checkModeGuard("POST_GAME");
  assert.equal(result.allowed, true);
});

test("isModeAuthorized returns true for HUMAN_LIVE", () => {
  assert.equal(isModeAuthorized("HUMAN_LIVE"), true);
});

test("isModeAuthorized returns true for authorized modes", () => {
  const authorized: AppMode[] = ["HUMAN_LIVE", "BOT", "TRAINING", "ANALYSIS", "POST_GAME"];
  for (const mode of authorized) {
    assert.equal(isModeAuthorized(mode), true, `Expected ${mode} to be authorized`);
  }
});

test("writeConfiguredAppMode updates the existing data-boardrelay-mode source of truth", () => {
  const attributes = new Map<string, string>();
  const root = {
    documentElement: {
      getAttribute(name: string): string | null {
        return attributes.get(name) ?? null;
      },
      setAttribute(name: string, value: string): void {
        attributes.set(name, value);
      },
    },
  } as unknown as ParentNode;

  assert.equal(writeConfiguredAppMode(root, "BOT"), "BOT");
  assert.equal(attributes.get(BOARDRELAY_MODE_ATTRIBUTE), "BOT");
  assert.equal(readConfiguredAppMode(root), "BOT");
});

test("unknown configured modes are refused without replacing the effective mode", () => {
  const attributes = new Map<string, string>([[BOARDRELAY_MODE_ATTRIBUTE, "TRAINING"]]);
  const root = {
    documentElement: {
      getAttribute(name: string): string | null {
        return attributes.get(name) ?? null;
      },
      setAttribute(name: string, value: string): void {
        attributes.set(name, value);
      },
    },
  } as unknown as ParentNode;

  assert.equal(writeConfiguredAppMode(root, "???"), null);
  assert.equal(attributes.get(BOARDRELAY_MODE_ATTRIBUTE), "TRAINING");
  assert.equal(readConfiguredAppMode(root), "TRAINING");
});
