export const PERFORMANCE_SETTINGS_STORAGE_KEY = "fluxlab-performance";

export type PerformanceSettings = {
  version: 1;
  liveFieldLinesWhileDragging: boolean;
};

export const DEFAULT_PERFORMANCE_SETTINGS: PerformanceSettings = {
  version: 1,
  liveFieldLinesWhileDragging: false,
};

export const createSimulationClientId = (
  randomUuid: () => string = () => crypto.randomUUID(),
) => `fluxlab-${randomUuid()}`;

export const normalizePerformanceSettings = (value: unknown): PerformanceSettings => {
  if (!value || typeof value !== "object") return { ...DEFAULT_PERFORMANCE_SETTINGS };
  const stored = value as Partial<PerformanceSettings>;
  return {
    version: 1,
    liveFieldLinesWhileDragging: stored.liveFieldLinesWhileDragging === true,
  };
};

export const readPerformanceSettings = (storage: Pick<Storage, "getItem">): PerformanceSettings => {
  try {
    const raw = storage.getItem(PERFORMANCE_SETTINGS_STORAGE_KEY);
    return raw ? normalizePerformanceSettings(JSON.parse(raw)) : { ...DEFAULT_PERFORMANCE_SETTINGS };
  } catch {
    return { ...DEFAULT_PERFORMANCE_SETTINGS };
  }
};

export const writePerformanceSettings = (
  storage: Pick<Storage, "setItem">,
  settings: PerformanceSettings,
) => storage.setItem(PERFORMANCE_SETTINGS_STORAGE_KEY, JSON.stringify(normalizePerformanceSettings(settings)));
