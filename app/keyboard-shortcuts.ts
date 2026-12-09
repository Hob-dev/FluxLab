export type ShortcutAction = "copy" | "paste" | "addObject" | "deleteObject" | "quickSave" | "undo" | "redo";

export type Keybind = {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
};

export type KeybindSettings = Record<ShortcutAction, Keybind>;

type KeyboardInput = Pick<KeyboardEvent, "key" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey">;

const MODIFIER_KEYS = new Set(["Alt", "Control", "Meta", "Shift"]);
const KEYBIND_STORAGE_VERSION = 5;
const LEGACY_ADD_OBJECT_DEFAULT: Keybind = { key: "A", ctrl: true, alt: false, shift: true, meta: false };

export const DEFAULT_KEYBINDS: KeybindSettings = {
  copy: { key: "C", ctrl: true, alt: false, shift: false, meta: false },
  paste: { key: "V", ctrl: true, alt: false, shift: false, meta: false },
  addObject: { key: "A", ctrl: true, alt: false, shift: false, meta: false },
  deleteObject: { key: "D", ctrl: true, alt: false, shift: false, meta: false },
  quickSave: { key: "S", ctrl: true, alt: false, shift: false, meta: false },
  undo: { key: "Z", ctrl: true, alt: false, shift: false, meta: false },
  redo: { key: "Z", ctrl: true, alt: false, shift: true, meta: false },
};

const isRecord = (value: unknown): value is Record<string, unknown> => (
  value !== null && typeof value === "object" && !Array.isArray(value)
);

const normalizeKey = (value: string) => {
  if (value === " ") return "Space";
  return value.length === 1 ? value.toUpperCase() : value;
};

export const cloneDefaultKeybinds = (): KeybindSettings => ({
  copy: { ...DEFAULT_KEYBINDS.copy },
  paste: { ...DEFAULT_KEYBINDS.paste },
  addObject: { ...DEFAULT_KEYBINDS.addObject },
  deleteObject: { ...DEFAULT_KEYBINDS.deleteObject },
  quickSave: { ...DEFAULT_KEYBINDS.quickSave },
  undo: { ...DEFAULT_KEYBINDS.undo },
  redo: { ...DEFAULT_KEYBINDS.redo },
});

export const keybindFromKeyboardEvent = (event: KeyboardInput): Keybind | null => {
  if (!event.key || MODIFIER_KEYS.has(event.key)) return null;
  return {
    key: normalizeKey(event.key),
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
  };
};

export const keybindsEqual = (left: Keybind, right: Keybind) => (
  left.key === right.key
  && left.ctrl === right.ctrl
  && left.alt === right.alt
  && left.shift === right.shift
  && left.meta === right.meta
);

export const keybindMatches = (event: KeyboardInput, keybind: Keybind) => {
  const candidate = keybindFromKeyboardEvent(event);
  return candidate !== null && keybindsEqual(candidate, keybind);
};

export const isSafeKeybind = (keybind: Keybind) => (
  keybind.ctrl
  || keybind.alt
  || keybind.meta
  || /^F(?:[1-9]|1[0-2])$/.test(keybind.key)
);

export const formatKeybind = (keybind: Keybind) => [
  keybind.ctrl ? "Ctrl" : null,
  keybind.alt ? "Alt" : null,
  keybind.shift ? "Shift" : null,
  keybind.meta ? "Meta" : null,
  keybind.key,
].filter(Boolean).join(" + ");

const normalizeKeybind = (value: unknown, fallback: Keybind): Keybind => {
  if (!isRecord(value) || typeof value.key !== "string") return { ...fallback };
  const candidate: Keybind = {
    key: normalizeKey(value.key.trim()).slice(0, 24),
    ctrl: value.ctrl === true,
    alt: value.alt === true,
    shift: value.shift === true,
    meta: value.meta === true,
  };
  if (!candidate.key || MODIFIER_KEYS.has(candidate.key) || !isSafeKeybind(candidate)) return { ...fallback };
  return candidate;
};

export const normalizeKeybindSettings = (value: unknown): KeybindSettings => {
  const settings = isRecord(value) ? value : {};
  const normalized: KeybindSettings = {
    copy: normalizeKeybind(settings.copy, DEFAULT_KEYBINDS.copy),
    paste: normalizeKeybind(settings.paste, DEFAULT_KEYBINDS.paste),
    addObject: normalizeKeybind(settings.addObject, DEFAULT_KEYBINDS.addObject),
    deleteObject: normalizeKeybind(settings.deleteObject, DEFAULT_KEYBINDS.deleteObject),
    quickSave: normalizeKeybind(settings.quickSave, DEFAULT_KEYBINDS.quickSave),
    undo: normalizeKeybind(settings.undo, DEFAULT_KEYBINDS.undo),
    redo: normalizeKeybind(settings.redo, DEFAULT_KEYBINDS.redo),
  };
  // Adding new defaults must not erase an older user's custom Ctrl+Z binding.
  for (const action of ["undo", "redo"] as const) {
    if (settings[action] !== undefined) continue;
    const used = (binding: Keybind) => Object.entries(normalized).some(([other, value]) => other !== action && keybindsEqual(binding, value));
    if (used(normalized[action])) {
      const alternatives: Keybind[] = [
        { key: "Z", ctrl: true, alt: true, shift: action === "redo", meta: false },
        { key: "Y", ctrl: true, alt: action === "undo", shift: false, meta: false },
        { key: action === "undo" ? "F11" : "F12", ctrl: true, alt: true, shift: true, meta: false },
      ];
      normalized[action] = alternatives.find((binding) => !used(binding)) ?? normalized[action];
    }
  }
  const bindings = Object.values(normalized);
  if (bindings.some((binding, index) => bindings.slice(index + 1).some((other) => keybindsEqual(binding, other)))) {
    return cloneDefaultKeybinds();
  }
  return normalized;
};

export const normalizeStoredKeybindSettings = (value: unknown): KeybindSettings => {
  if (isRecord(value) && (value.version === KEYBIND_STORAGE_VERSION || value.version === 4)) {
    return normalizeKeybindSettings(value.bindings);
  }
  const legacyBindings = isRecord(value) && isRecord(value.bindings) ? value.bindings : value;
  const normalized = normalizeKeybindSettings(legacyBindings);
  if (isRecord(legacyBindings) && isRecord(legacyBindings.addObject)) {
    const legacyAddObject = normalizeKeybind(legacyBindings.addObject, DEFAULT_KEYBINDS.addObject);
    if (keybindsEqual(legacyAddObject, LEGACY_ADD_OBJECT_DEFAULT)) {
      return { ...normalized, addObject: { ...DEFAULT_KEYBINDS.addObject } };
    }
  }
  return normalized;
};

export const keybindStorageValue = (bindings: KeybindSettings) => ({
  version: KEYBIND_STORAGE_VERSION,
  bindings,
});

export const isCurrentKeybindStorage = (value: unknown) => (
  isRecord(value) && value.version === KEYBIND_STORAGE_VERSION
);
