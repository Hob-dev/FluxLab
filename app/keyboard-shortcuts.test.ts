import assert from "node:assert/strict";
import test from "node:test";

import {
  cloneDefaultKeybinds,
  formatKeybind,
  isSafeKeybind,
  isCurrentKeybindStorage,
  keybindStorageValue,
  keybindFromKeyboardEvent,
  keybindMatches,
  normalizeKeybindSettings,
  normalizeStoredKeybindSettings,
} from "./keyboard-shortcuts.ts";

const keyboardEvent = (key: string, overrides: Partial<KeyboardEvent> = {}) => ({
  key,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...overrides,
}) as KeyboardEvent;

test("default scene shortcuts include copy, paste, add, delete, and quick save", () => {
  const defaults = cloneDefaultKeybinds();
  assert.equal(formatKeybind(defaults.copy), "Ctrl + C");
  assert.equal(formatKeybind(defaults.paste), "Ctrl + V");
  assert.equal(formatKeybind(defaults.addObject), "Ctrl + A");
  assert.equal(formatKeybind(defaults.deleteObject), "Ctrl + D");
  assert.equal(formatKeybind(defaults.quickSave), "Ctrl + S");
  assert.equal(keybindMatches(keyboardEvent("c", { ctrlKey: true }), defaults.copy), true);
  assert.equal(keybindMatches(keyboardEvent("v", { ctrlKey: true }), defaults.paste), true);
  assert.equal(keybindMatches(keyboardEvent("a", { ctrlKey: true }), defaults.addObject), true);
  assert.equal(keybindMatches(keyboardEvent("d", { ctrlKey: true }), defaults.deleteObject), true);
  assert.equal(keybindMatches(keyboardEvent("s", { ctrlKey: true }), defaults.quickSave), true);
  assert.equal(keybindMatches(keyboardEvent("c", { ctrlKey: true, shiftKey: true }), defaults.copy), false);
});

test("shortcut capture normalizes printable keys and ignores modifier-only presses", () => {
  assert.deepEqual(keybindFromKeyboardEvent(keyboardEvent("k", { ctrlKey: true, altKey: true })), {
    key: "K",
    ctrl: true,
    alt: true,
    shift: false,
    meta: false,
  });
  assert.equal(keybindFromKeyboardEvent(keyboardEvent("Control", { ctrlKey: true })), null);
});

test("unsafe, malformed, and conflicting stored keybinds fall back to defaults", () => {
  assert.equal(isSafeKeybind({ key: "C", ctrl: false, alt: false, shift: false, meta: false }), false);
  assert.equal(isSafeKeybind({ key: "F4", ctrl: false, alt: false, shift: false, meta: false }), true);
  assert.deepEqual(normalizeKeybindSettings({
    copy: { key: "x", ctrl: true },
    paste: { key: "x", ctrl: true },
  }), cloneDefaultKeybinds());
  assert.deepEqual(normalizeKeybindSettings({ copy: { key: "q" }, paste: null }), cloneDefaultKeybinds());
});

test("older stored settings receive the new add-object default without changing valid bindings", () => {
  assert.deepEqual(normalizeKeybindSettings({
    copy: { key: "k", ctrl: true },
    paste: { key: "l", ctrl: true },
  }), {
    copy: { key: "K", ctrl: true, alt: false, shift: false, meta: false },
    paste: { key: "L", ctrl: true, alt: false, shift: false, meta: false },
    addObject: { key: "A", ctrl: true, alt: false, shift: false, meta: false },
    deleteObject: { key: "D", ctrl: true, alt: false, shift: false, meta: false },
    quickSave: { key: "S", ctrl: true, alt: false, shift: false, meta: false },
  });
});

test("stored settings migrate the former add-object default once but preserve later customization", () => {
  const formerDefaults = {
    copy: { key: "C", ctrl: true, alt: false, shift: false, meta: false },
    paste: { key: "V", ctrl: true, alt: false, shift: false, meta: false },
    addObject: { key: "A", ctrl: true, alt: false, shift: true, meta: false },
    deleteObject: { key: "D", ctrl: true, alt: false, shift: false, meta: false },
    quickSave: { key: "S", ctrl: true, alt: false, shift: false, meta: false },
  };
  assert.equal(formatKeybind(normalizeStoredKeybindSettings(formerDefaults).addObject), "Ctrl + A");
  assert.equal(formatKeybind(normalizeStoredKeybindSettings({ version: 2, bindings: formerDefaults }).addObject), "Ctrl + A");
  assert.equal(formatKeybind(normalizeStoredKeybindSettings(keybindStorageValue(formerDefaults)).addObject), "Ctrl + Shift + A");
  assert.equal(isCurrentKeybindStorage(keybindStorageValue(formerDefaults)), true);
});

test("version-three settings receive delete and quick-save defaults", () => {
  const migrated = normalizeStoredKeybindSettings({
    version: 3,
    bindings: {
      copy: { key: "K", ctrl: true, alt: false, shift: false, meta: false },
      paste: { key: "L", ctrl: true, alt: false, shift: false, meta: false },
      addObject: { key: "A", ctrl: true, alt: false, shift: false, meta: false },
    },
  });
  assert.equal(formatKeybind(migrated.copy), "Ctrl + K");
  assert.equal(formatKeybind(migrated.deleteObject), "Ctrl + D");
  assert.equal(formatKeybind(migrated.quickSave), "Ctrl + S");
});
