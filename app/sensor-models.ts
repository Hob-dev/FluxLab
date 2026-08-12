export type Vec3 = [number, number, number];

export type SensorModelId =
  | "tmag5170-a1"
  | "tmag5253"
  | "tmag5231-a1c"
  | "tmag5133-d5d"
  | "tmag5134-b5d"
  | "drv5055-a3"
  | "tmr2584s"
  | "ct130"
  | "tad2141"
  | "tas8240-baaa";

export type SensorSensitiveAxis = "x" | "y" | "z";

export type Tmag5170Range = 25 | 50 | 100;
export type Tmag5170Ranges = [Tmag5170Range, Tmag5170Range, Tmag5170Range];
export type Tmag5253Range = 20 | 40 | 80 | 160;
export type Drv5055Range = 21 | 42 | 85 | 169;
export type Drv5055SupplyV = 3.3 | 5;
export type SensorPackageVariantId = "dbz-sot23" | "lpg-to92";
export type HallRange = Tmag5170Range | Tmag5253Range | Drv5055Range;

export type SensorMechanicalDefinition = {
  packageName: string;
  packageStyle: "leaded" | "no-lead";
  bodyMm: Vec3;
  leadSpanMm: number;
  leadAxis: "x" | "y";
  pinRows: [number, number];
  leadLayout?: "dual-row" | "single-row";
  leadPitchMm?: number;
  leadLengthRangeMm?: [number, number];
  renderedLeadLengthMm?: number;
  sensingOffsetMm: Vec3;
  sensingOffsetsMm?: Vec3[];
  mechanicalNote: string;
};

export type SensorPackageVariant = SensorMechanicalDefinition & {
  id: SensorPackageVariantId;
  label: string;
  partNumber: string;
};

export type SensorDefinition = SensorMechanicalDefinition & {
  name: string;
  manufacturer: string;
  partNumber: string;
  technology: string;
  detail: string;
  outputKind: "digital-vector" | "analog-linear" | "digital-switch" | "analog-tmr" | "digital-angle" | "analog-angle";
  source: string;
  defaultPackageVariant?: SensorPackageVariantId;
  packageVariants?: readonly SensorPackageVariant[];
};

export const SENSOR_MODELS: Record<SensorModelId, SensorDefinition> = {
  "tmag5170-a1": {
    name: "TI TMAG5170 A1",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5170A1",
    technology: "3-axis Hall effect",
    detail: "Signed 12-bit field results · independent X/Y/Z ±25/±50/±100 mT ranges",
    outputKind: "digital-vector",
    source: "https://www.ti.com/lit/ds/symlink/tmag5170.pdf",
    packageName: "DGK VSSOP-8",
    packageStyle: "leaded",
    bodyMm: [3, 3, 1.1],
    leadSpanMm: 4.9,
    leadAxis: "x",
    pinRows: [4, 4],
    // Figure 7-2: 1.77 mm and 1.54 mm from the nominal 3 mm body edges,
    // and 0.32 mm below the top. Z uses the 1.1 mm maximum package envelope.
    sensingOffsetMm: [-0.27, -0.04, 0.23],
    mechanicalNote: "Hall center from TI Figure 7-2, expressed in the displayed local-axis frame. Z uses the 1.1 mm maximum package envelope.",
  },
  tmag5253: {
    name: "TI TMAG5253 BA",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5253BAx",
    technology: "Low-power Z-axis linear Hall effect",
    detail: "Ratiometric analog output · ±20/±40/±80/±160 mT · duty-cycle capable",
    outputKind: "analog-linear",
    source: "https://www.ti.com/lit/ds/symlink/tmag5253.pdf",
    packageName: "DMR X2SON-4",
    packageStyle: "no-lead",
    bodyMm: [1.4, 1.1, 0.4],
    leadSpanMm: 1.1,
    leadAxis: "y",
    pinRows: [2, 2],
    // Figure 8-3: element is centered in plan and 0.130 mm below the top.
    sensingOffsetMm: [0, 0, 0.07],
    mechanicalNote: "The X2SON Hall element is centered in plan and 0.130 ±0.015 mm below the top. FluxLab uses z = +0.070 mm relative to the 0.4 mm maximum package envelope.",
  },
  "tmag5231-a1c": {
    name: "TI TMAG5231 A1C",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5231A1CQDBZR",
    technology: "Low-power Z-axis Hall switch",
    detail: "Omnipolar push-pull switch · 1.8 mT typical operate · 1.3 µA at 10 Hz",
    outputKind: "digital-switch",
    source: "https://www.ti.com/lit/ds/symlink/tmag5231.pdf",
    packageName: "DBZ SOT-23-3",
    packageStyle: "leaded",
    bodyMm: [2.92, 1.3, 1.12],
    leadSpanMm: 2.37,
    leadAxis: "y",
    pinRows: [2, 1],
    // Figure 8-6: centered in plan and 0.650 mm below the package top.
    sensingOffsetMm: [0, 0, -0.09],
    mechanicalNote: "The SOT-23 Hall element is centered in plan and 0.650 ±0.080 mm below the top. FluxLab uses z = −0.090 mm relative to the 1.12 mm maximum body envelope.",
  },
  "tmag5133-d5d": {
    name: "TI TMAG5133 D5D",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5133D5DZFCR",
    technology: "Dual-unipolar X-axis Hall switch",
    detail: "Separate +Bx/−Bx outputs · 3.0 mT typical operate · 20 Hz, 1.8 µA",
    outputKind: "digital-switch",
    source: "https://www.ti.com/lit/ds/symlink/tmag5133.pdf",
    packageName: "ZFC X1LGA-4",
    packageStyle: "no-lead",
    bodyMm: [1.3, 0.9, 0.4],
    leadSpanMm: 0.9,
    leadAxis: "y",
    pinRows: [2, 2],
    // Figure 7-6: 0.637 mm and 0.425 mm from the nominal package edges,
    // with the Hall element 0.225 mm below the package top.
    sensingOffsetMm: [-0.013, -0.025, -0.025],
    mechanicalNote: "TI Figure 7-6 locates the Hall element 0.637 ±0.050 mm and 0.425 ±0.050 mm from the package edges, and 0.225 ±0.0125 mm below the top. FluxLab aligns the documented in-plane sensitivity direction with local X.",
  },
  "tmag5134-b5d": {
    name: "TI TMAG5134 B5D",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5134B5DZFCR",
    technology: "Concentrator-assisted dual-unipolar X-axis Hall switch",
    detail: "Separate +Bx/−Bx outputs · 1.3 mT typical operate · 20 Hz, 1.4 µA",
    outputKind: "digital-switch",
    source: "https://www.ti.com/lit/ds/symlink/tmag5134.pdf",
    packageName: "ZFC X1LGA-4",
    packageStyle: "no-lead",
    bodyMm: [1.3, 0.9, 0.4],
    leadSpanMm: 0.9,
    leadAxis: "y",
    pinRows: [2, 2],
    // Figure 7-13 uses the same published X1LGA active-site location.
    sensingOffsetMm: [-0.013, -0.025, -0.025],
    mechanicalNote: "TI Figure 7-13 locates the Hall element 0.637 ±0.050 mm and 0.425 ±0.050 mm from the package edges, and 0.225 ±0.0125 mm below the top. FluxLab aligns the documented in-plane sensitivity direction with local X.",
  },
  "drv5055-a3": {
    name: "TI DRV5055 A3",
    manufacturer: "Texas Instruments",
    partNumber: "DRV5055A3QDBZR",
    technology: "Z-axis ratiometric linear Hall effect",
    detail: "3.3/5 V ratiometric output · 20 kHz · ±21/±42/±85/±169 mT options",
    outputKind: "analog-linear",
    source: "https://www.ti.com/lit/ds/symlink/drv5055.pdf",
    packageName: "DBZ SOT-23-3",
    packageStyle: "leaded",
    bodyMm: [2.92, 1.3, 1.12],
    leadSpanMm: 2.37,
    leadAxis: "y",
    pinRows: [2, 1],
    // Figure 6-5: centered in plan and 0.650 mm below the package top.
    sensingOffsetMm: [0, 0, -0.09],
    mechanicalNote: "The SOT-23 Hall element is centered in plan and 0.650 ±0.080 mm below the top. FluxLab uses z = −0.090 mm relative to the 1.12 mm maximum body envelope.",
    defaultPackageVariant: "dbz-sot23",
    packageVariants: [{
      id: "dbz-sot23",
      label: "SOT-23 (DBZ)",
      partNumber: "DRV5055A3QDBZR",
      packageName: "DBZ SOT-23-3",
      packageStyle: "leaded",
      bodyMm: [2.92, 1.3, 1.12],
      leadSpanMm: 2.37,
      leadAxis: "y",
      pinRows: [2, 1],
      sensingOffsetMm: [0, 0, -0.09],
      mechanicalNote: "The SOT-23 Hall element is centered in plan and 0.650 ±0.080 mm below the top. FluxLab uses z = −0.090 mm relative to the 1.12 mm maximum body envelope.",
    }, {
      id: "lpg-to92",
      label: "TO-92 (LPG)",
      partNumber: "DRV5055A3QLPG",
      packageName: "LPG TO-92-3",
      packageStyle: "leaded",
      // LPG0003A body: 3.9–4.1 mm wide, 3.05–3.25 mm high, and
      // 1.42–1.62 mm deep. The displayed envelope uses nominal X/Y and max Z.
      bodyMm: [4, 3.15, 1.62],
      leadSpanMm: 2.54,
      leadAxis: "y",
      pinRows: [3, 0],
      leadLayout: "single-row",
      leadPitchMm: 1.27,
      leadLengthRangeMm: [15.1, 15.5],
      // Through-hole leads are normally trimmed after installation. Keep the
      // published length in metadata while avoiding a 15 mm selection handle.
      renderedLeadLengthMm: 4,
      // Figure 6-5: x is centered; y is 1.61 mm above the lead-side edge and
      // 1.54 mm below the top. The Hall plane is 1.030 mm from the rear datum.
      // Relative to the 4.00 x 3.15 x 1.62 mm displayed body this is:
      // x = 0, y = 1.61 - 3.15/2, z = 1.03 - 1.62/2.
      sensingOffsetMm: [0, 0.035, 0.22],
      mechanicalNote: "TI Figure 6-5 places the TO-92 Hall center at local (0, +0.035, +0.220) mm in FluxLab's package frame. The LPG0003A body is 3.9–4.1 × 3.05–3.25 × 1.42–1.62 mm, with 1.27 ±0.05 mm lead pitch and 15.1–15.5 mm supplied lead length. The 3D view shows the leads trimmed to 4 mm because installed length is assembly-specific.",
    }],
  },
  tmr2584s: {
    name: "MDT TMR2584S",
    manufacturer: "MultiDimension Technology",
    partNumber: "TMR2584S",
    technology: "Z-axis analog TMR bridge",
    detail: "−0.5 mV/V/G differential sensitivity · ±20 mT linear range · ±30 mT saturation field",
    outputKind: "analog-tmr",
    source: "https://www.dowaytech.com/en/res/202403/04/cea08454c8ddd8ec.pdf",
    packageName: "SOT23-5",
    packageStyle: "leaded",
    bodyMm: [2.9, 1.6, 1.1],
    leadSpanMm: 2.8,
    leadAxis: "y",
    pinRows: [3, 2],
    sensingOffsetMm: [0, 0, 0],
    mechanicalNote: "The MDT package drawing identifies the sensor area and perpendicular sensing surface but does not publish a numeric die-center offset. FluxLab therefore samples at the nominal SOT23-5 geometric center.",
  },
  ct130: {
    name: "Allegro CT130",
    manufacturer: "Allegro MicroSystems",
    partNumber: "CT130LN-IF4",
    technology: "Wide-range Z-axis analog TMR bridge",
    detail: "0.08 mV/V/G differential sensitivity · ±150 mT operating range · 0.8 × 0.5 mm WLFOP",
    outputKind: "analog-tmr",
    source: "https://www.allegromicro.com/-/media/files/datasheets/ct130-datasheet-sf.pdf",
    packageName: "FB WLFOP-4",
    packageStyle: "no-lead",
    bodyMm: [0.8, 0.5, 0.25],
    leadSpanMm: 0.5,
    leadAxis: "y",
    pinRows: [2, 2],
    // Figure 2: centered in plan and 0.175 mm below the package top.
    sensingOffsetMm: [0, 0, -0.05],
    mechanicalNote: "Allegro Figure 2 places the active area 0.175 ±0.020 mm below the top of the 0.250 mm maximum WLFOP. FluxLab uses z = −0.050 mm at the centered TMR location.",
  },
  tad2141: {
    name: "TDK TAD2141-BIDB",
    manufacturer: "TDK",
    partNumber: "TAD2141-BIDB",
    technology: "2-axis TMR angle sensor",
    detail: "12-bit encoder angle · 20–80 mT normal in-plane field",
    outputKind: "digital-angle",
    source: "https://product.tdk.com/en/system/files/dam/doc/product/sensor/angle/tmr-angle/data_sheet/ds_sensor_tmr-angle_tad2141_en.pdf",
    packageName: "TSSOP-16",
    packageStyle: "leaded",
    bodyMm: [5, 4.4, 1],
    leadSpanMm: 6.4,
    leadAxis: "y",
    pinRows: [8, 8],
    sensingOffsetMm: [0, 0, 0],
    mechanicalNote: "TDK does not specify the die-center offset; FluxLab samples at the package geometric center.",
  },
  "tas8240-baaa": {
    name: "TDK TAS8240-BAAA",
    manufacturer: "TDK",
    partNumber: "TAS8240-BAAA",
    technology: "Redundant 2-axis analog TMR angle sensor",
    detail: "Four bridge outputs · two redundant SIN/COS pairs · 20–80 mT normal field",
    outputKind: "analog-angle",
    source: "https://product.tdk.com/system/files/dam/doc/product/sensor/angle/tmr-angle/data_sheet/tdk_angle_sensor_tas8240-baaa.pdf",
    packageName: "TSSOP-16",
    packageStyle: "leaded",
    bodyMm: [5, 4.4, 1],
    leadSpanMm: 6.4,
    leadAxis: "y",
    pinRows: [8, 8],
    // Figure 7: two physical sensor centers separated by 0.85 mm, with the
    // sensor surface 0.23 mm below the package top.
    sensingOffsetMm: [0, 0, 0.27],
    sensingOffsetsMm: [[-0.425, 0, 0.27], [0.425, 0, 0.27]],
    mechanicalNote: "TDK Figure 7 places two sensing centers 0.85 mm apart and the sensor surface 0.23 ±0.05 mm below the top. FluxLab samples both ±0.425 mm X sites at z = +0.27 mm and averages them for the package readout.",
  },
};

const SENSOR_SENSITIVE_AXES: Record<SensorModelId, readonly SensorSensitiveAxis[]> = {
  "tmag5170-a1": ["x", "y", "z"],
  tmag5253: ["z"],
  "tmag5231-a1c": ["z"],
  "tmag5133-d5d": ["x"],
  "tmag5134-b5d": ["x"],
  "drv5055-a3": ["z"],
  tmr2584s: ["z"],
  ct130: ["z"],
  tad2141: ["x", "y"],
  "tas8240-baaa": ["x", "y"],
};

export function getSensorSensitiveAxes(model: SensorModelId): readonly SensorSensitiveAxis[] {
  return SENSOR_SENSITIVE_AXES[model];
}

export function normalizeSensorPackageVariant(
  model: SensorModelId,
  value: unknown,
): SensorPackageVariantId | undefined {
  if (typeof value !== "string") return undefined;
  return SENSOR_MODELS[model].packageVariants?.some((variant) => variant.id === value)
    ? value as SensorPackageVariantId
    : undefined;
}

export function defaultSensorPackageVariant(model: SensorModelId): SensorPackageVariantId | undefined {
  return SENSOR_MODELS[model].defaultPackageVariant;
}

export function resolveSensorDefinition(
  model: SensorModelId,
  packageVariant: unknown,
): SensorDefinition {
  const definition = SENSOR_MODELS[model];
  const resolvedId = normalizeSensorPackageVariant(model, packageVariant)
    ?? definition.defaultPackageVariant;
  const resolvedPackage = definition.packageVariants?.find((variant) => variant.id === resolvedId);
  return resolvedPackage ? { ...definition, ...resolvedPackage } : definition;
}

export function defaultHallRange(model: SensorModelId): HallRange {
  if (model === "tmag5253") return 80;
  if (model === "drv5055-a3") return 85;
  return 50;
}

export function normalizeHallRange(model: SensorModelId, value: unknown): HallRange {
  const numeric = Number(value);
  if (model === "tmag5253" && ([20, 40, 80, 160] as number[]).includes(numeric)) return numeric as Tmag5253Range;
  if (model === "drv5055-a3" && ([21, 42, 85, 169] as number[]).includes(numeric)) return numeric as Drv5055Range;
  if (model === "tmag5170-a1" && ([25, 50, 100] as number[]).includes(numeric)) return numeric as Tmag5170Range;
  return defaultHallRange(model);
}

export function normalizeTmag5170Ranges(value: unknown, fallback: unknown = 50): Tmag5170Ranges {
  const common = normalizeHallRange("tmag5170-a1", fallback) as Tmag5170Range;
  if (!Array.isArray(value) || value.length !== 3) return [common, common, common];
  return value.map((range) => normalizeHallRange("tmag5170-a1", range) as Tmag5170Range) as Tmag5170Ranges;
}

export function normalizeDrv5055Supply(value: unknown): Drv5055SupplyV {
  return Number(value) === 3.3 ? 3.3 : 5;
}

export type HallAxisResult = {
  fieldMt: number;
  rangeMt: Tmag5170Range;
  lsbUt: number;
  code12: number;
  register: number;
  hex: string;
  saturated: boolean;
};

export type HallResult = {
  axes: HallAxisResult[];
  rangesMt: Tmag5170Ranges;
  xyAngleDeg: number;
  angleCodeQuarterDeg: number;
};

export function calculateTmag5170(field: Vec3, ranges: Tmag5170Range | Tmag5170Ranges): HallResult {
  const rangesMt: Tmag5170Ranges = Array.isArray(ranges) ? [...ranges] : [ranges, ranges, ranges];
  const axes = field.map((value, index): HallAxisResult => {
    const rangeMt = rangesMt[index];
    const saturated = value < -rangeMt || value >= rangeMt;
    const clamped = Math.max(-rangeMt, Math.min(rangeMt * (2047 / 2048), value));
    const code12 = Math.max(-2048, Math.min(2047, Math.round(clamped / rangeMt * 2048)));
    const register = code12 * 16;
    const unsigned = register < 0 ? register + 65536 : register;
    return {
      fieldMt: value,
      rangeMt,
      lsbUt: rangeMt * 1000 / 2048,
      code12,
      register,
      hex: `0x${unsigned.toString(16).toUpperCase().padStart(4, "0")}`,
      saturated,
    };
  });
  const xyAngleDeg = (Math.atan2(field[1], field[0]) * 180 / Math.PI + 360) % 360;
  return {
    axes,
    rangesMt,
    xyAngleDeg,
    angleCodeQuarterDeg: Math.round(xyAngleDeg * 4) % 1440,
  };
}

export type AnalogHallResult = {
  fieldMt: number;
  rangeMt: Tmag5253Range | Drv5055Range;
  supplyV: number;
  quiescentV: number;
  sensitivityMvPerMt: number;
  idealOutputV: number;
  outputV: number;
  outputRatio: number;
  saturated: boolean;
  bandwidthLabel: string;
};

function calculateAnalogHall(field: Vec3, rangeMt: Tmag5253Range | Drv5055Range, supplyV: number, sensitivityMvPerMt: number, bandwidthLabel: string): AnalogHallResult {
  const fieldMt = field[2];
  const quiescentV = supplyV / 2;
  const idealOutputV = quiescentV + fieldMt * sensitivityMvPerMt / 1000;
  const outputV = Math.max(0.2, Math.min(supplyV - 0.2, idealOutputV));
  return {
    fieldMt,
    rangeMt,
    supplyV,
    quiescentV,
    sensitivityMvPerMt,
    idealOutputV,
    outputV,
    outputRatio: outputV / supplyV,
    saturated: Math.abs(fieldMt) > rangeMt,
    bandwidthLabel,
  };
}

export function calculateTmag5253(field: Vec3, rangeMt: Tmag5253Range): AnalogHallResult {
  const sensitivity = ({ 20: 60, 40: 30, 80: 15, 160: 7.5 } as Record<Tmag5253Range, number>)[rangeMt];
  return calculateAnalogHall(field, rangeMt, 3.3, sensitivity, "<25 µs startup · duty-cycle capable");
}

export function calculateDrv5055(field: Vec3, rangeMt: Drv5055Range, supplyV: Drv5055SupplyV = 5): AnalogHallResult {
  const sensitivityAt5V = ({ 21: 100, 42: 50, 85: 25, 169: 12.5 } as Record<Drv5055Range, number>)[rangeMt];
  const sensitivity = sensitivityAt5V * supplyV / 5;
  return calculateAnalogHall(field, rangeMt, supplyV, sensitivity, "20 kHz bandwidth");
}

export type ZAxisTmrFieldState = "linear" | "outside-linear" | "saturated" | "outside-published" | "absolute-max";

export type ZAxisTmrResult = {
  fieldMt: number;
  modeledFieldMt: number;
  linearRangeMt: number;
  outputLimitMt: number;
  absoluteMaximumMt: number | null;
  sensitivityMvPerVPerMt: number;
  normalizedOutputMvPerV: number;
  differentialOutputMv: number;
  supplyV: number;
  fieldState: ZAxisTmrFieldState;
  fieldLabel: string;
  outputClipped: boolean;
  nonlinearityPctFs: number | null;
  hysteresisLabel: string;
};

function calculateZAxisTmr(field: Vec3, config: {
  linearRangeMt: number;
  outputLimitMt: number;
  absoluteMaximumMt: number | null;
  sensitivityMvPerVPerMt: number;
  saturationIsSpecified: boolean;
  nonlinearityPctFs: number | null;
  hysteresisLabel: string;
}): ZAxisTmrResult {
  const fieldMt = field[2];
  const magnitudeMt = Math.abs(fieldMt);
  const modeledFieldMt = Math.max(-config.outputLimitMt, Math.min(config.outputLimitMt, fieldMt));
  let fieldState: ZAxisTmrFieldState = "linear";
  let fieldLabel = `Within ±${config.linearRangeMt} mT published range`;

  if (config.absoluteMaximumMt !== null && magnitudeMt > config.absoluteMaximumMt) {
    fieldState = "absolute-max";
    fieldLabel = `Above ±${config.absoluteMaximumMt} mT absolute maximum`;
  } else if (magnitudeMt > config.outputLimitMt) {
    fieldState = config.saturationIsSpecified ? "saturated" : "outside-published";
    fieldLabel = config.saturationIsSpecified
      ? `Beyond the ±${config.outputLimitMt} mT typical saturation field`
      : `Beyond the ±${config.outputLimitMt} mT published operating range`;
  } else if (magnitudeMt > config.linearRangeMt) {
    fieldState = config.saturationIsSpecified ? "outside-linear" : "outside-published";
    fieldLabel = config.saturationIsSpecified
      ? `Outside ±${config.linearRangeMt} mT linearity specification`
      : `Outside the published operating range`;
  }

  const normalizedOutputMvPerV = modeledFieldMt * config.sensitivityMvPerVPerMt;
  const supplyV = 1;
  return {
    fieldMt,
    modeledFieldMt,
    linearRangeMt: config.linearRangeMt,
    outputLimitMt: config.outputLimitMt,
    absoluteMaximumMt: config.absoluteMaximumMt,
    sensitivityMvPerVPerMt: config.sensitivityMvPerVPerMt,
    normalizedOutputMvPerV,
    differentialOutputMv: normalizedOutputMvPerV * supplyV,
    supplyV,
    fieldState,
    fieldLabel,
    outputClipped: magnitudeMt > config.outputLimitMt,
    nonlinearityPctFs: config.nonlinearityPctFs,
    hysteresisLabel: config.hysteresisLabel,
  };
}

export function calculateTmr2584(field: Vec3): ZAxisTmrResult {
  return calculateZAxisTmr(field, {
    linearRangeMt: 20,
    outputLimitMt: 30,
    absoluteMaximumMt: 400,
    // −0.5 mV/V/G and 1 mT = 10 G.
    sensitivityMvPerVPerMt: -5,
    saturationIsSpecified: true,
    nonlinearityPctFs: 0.3,
    hysteresisLabel: "≤2 G (0.2 mT)",
  });
}

export function calculateCt130(field: Vec3): ZAxisTmrResult {
  return calculateZAxisTmr(field, {
    linearRangeMt: 150,
    outputLimitMt: 150,
    absoluteMaximumMt: null,
    // 0.08 mV/V/G and 1 mT = 10 G.
    sensitivityMvPerVPerMt: 0.8,
    saturationIsSpecified: false,
    nonlinearityPctFs: null,
    hysteresisLabel: "as low as ±20 µV/V",
  });
}

export type HallSwitchResult = {
  fieldMt: number;
  magnitudeMt: number;
  active: boolean;
  outputV: number;
  supplyV: number;
  operateMt: number;
  releaseMt: number;
  hysteresisMt: number;
  sampleRateHz: number;
  supplyCurrentUa: number;
  transitionLabel: string;
};

export function calculateTmag5231(field: Vec3, previousActive = false): HallSwitchResult {
  const magnitudeMt = Math.abs(field[2]);
  const operateMt = 1.8;
  const releaseMt = 1.2;
  let active = previousActive;
  let transitionLabel = previousActive ? "Holding active inside hysteresis" : "Holding released inside hysteresis";
  if (magnitudeMt >= operateMt) {
    active = true;
    transitionLabel = "Operate threshold reached";
  } else if (magnitudeMt <= releaseMt) {
    active = false;
    transitionLabel = "Release threshold reached";
  }
  return {
    fieldMt: field[2],
    magnitudeMt,
    active,
    outputV: active ? 0.1 : 2.9,
    supplyV: 3,
    operateMt,
    releaseMt,
    hysteresisMt: operateMt - releaseMt,
    sampleRateHz: 10,
    supplyCurrentUa: 1.3,
    transitionLabel,
  };
}

export type DualHallSwitchState = {
  positive: boolean;
  negative: boolean;
};

export type DirectionalHallOutput = {
  direction: "+Bx" | "−Bx";
  active: boolean;
  logicLevel: "LOW" | "HIGH";
  transitionLabel: string;
};

export type DualHallSwitchResult = {
  fieldMt: number;
  operateMt: number;
  releaseMt: number;
  hysteresisMt: number;
  sampleRateHz: number;
  supplyCurrentUa: number;
  positive: DirectionalHallOutput;
  negative: DirectionalHallOutput;
};

function calculateDirectionalHallOutput(
  directionalFieldMt: number,
  direction: "+Bx" | "−Bx",
  previousActive: boolean,
  operateMt: number,
  releaseMt: number,
): DirectionalHallOutput {
  let active = previousActive;
  let transitionLabel = previousActive ? "Holding active inside hysteresis" : "Holding released inside hysteresis";
  if (directionalFieldMt >= operateMt) {
    active = true;
    transitionLabel = "Operate threshold reached";
  } else if (directionalFieldMt <= releaseMt) {
    active = false;
    transitionLabel = "Release threshold reached";
  }
  return { direction, active, logicLevel: active ? "LOW" : "HIGH", transitionLabel };
}

function calculateDualHallSwitch(field: Vec3, previous: DualHallSwitchState, config: {
  operateMt: number;
  releaseMt: number;
  sampleRateHz: number;
  supplyCurrentUa: number;
}): DualHallSwitchResult {
  const fieldMt = field[0];
  return {
    fieldMt,
    ...config,
    hysteresisMt: config.operateMt - config.releaseMt,
    positive: calculateDirectionalHallOutput(fieldMt, "+Bx", previous.positive, config.operateMt, config.releaseMt),
    negative: calculateDirectionalHallOutput(-fieldMt, "−Bx", previous.negative, config.operateMt, config.releaseMt),
  };
}

export function calculateTmag5133(field: Vec3, previous: DualHallSwitchState = { positive: false, negative: false }): DualHallSwitchResult {
  return calculateDualHallSwitch(field, previous, {
    operateMt: 3,
    releaseMt: 2.2,
    sampleRateHz: 20,
    supplyCurrentUa: 1.8,
  });
}

export function calculateTmag5134(field: Vec3, previous: DualHallSwitchState = { positive: false, negative: false }): DualHallSwitchResult {
  return calculateDualHallSwitch(field, previous, {
    operateMt: 1.3,
    releaseMt: 0.9,
    sampleRateHz: 20,
    supplyCurrentUa: 1.4,
  });
}

export type TmrFieldState = "magnet-loss" | "normal" | "extended" | "outside" | "absolute-max";

export type TmrResult = {
  angleDeg: number;
  encoderCode: number;
  quantizedAngleDeg: number;
  inPlaneMt: number;
  verticalMt: number;
  sinBridge: number;
  cosBridge: number;
  fieldState: TmrFieldState;
  fieldLabel: string;
  accuracyDeg: number | null;
  verticalQualified: boolean;
  angleValid: boolean;
};

function tmrFieldRegion(inPlaneMt: number, normalAccuracy: number, extendedAccuracy: number) {
  if (inPlaneMt < 20) return { fieldState: "magnet-loss" as const, fieldLabel: "Below 20 mT operating field", accuracyDeg: null };
  if (inPlaneMt <= 80) return { fieldState: "normal" as const, fieldLabel: "Normal 20–80 mT field", accuracyDeg: normalAccuracy };
  if (inPlaneMt <= 120) return { fieldState: "extended" as const, fieldLabel: "Extended 80–120 mT field", accuracyDeg: extendedAccuracy };
  if (inPlaneMt <= 200) return { fieldState: "outside" as const, fieldLabel: "Outside operating range", accuracyDeg: null };
  return { fieldState: "absolute-max" as const, fieldLabel: "Above 200 mT absolute maximum", accuracyDeg: null };
}

export function calculateTad2141(field: Vec3): TmrResult {
  const inPlaneMt = Math.hypot(field[0], field[1]);
  const angleDeg = inPlaneMt > 1e-9 ? (Math.atan2(field[1], field[0]) * 180 / Math.PI + 360) % 360 : 0;
  const encoderCode = Math.round(angleDeg / 360 * 4096) % 4096;
  const region = tmrFieldRegion(inPlaneMt, 0.2, 0.7);
  return {
    angleDeg,
    encoderCode,
    quantizedAngleDeg: encoderCode * 360 / 4096,
    inPlaneMt,
    verticalMt: field[2],
    sinBridge: inPlaneMt > 1e-12 ? field[1] / inPlaneMt : 0,
    cosBridge: inPlaneMt > 1e-12 ? field[0] / inPlaneMt : 0,
    ...region,
    // The TDK operating-field table is specified for an in-plane field. A tiny
    // tolerance avoids flagging floating-point noise without inventing a Bz limit.
    verticalQualified: Math.abs(field[2]) <= 0.001,
    angleValid: region.accuracyDeg !== null,
  };
}

export type Tas8240Channel = {
  bridge: number;
  site: number;
  signal: "sin" | "cos";
  angleDeg: number;
  outputV: number;
};

export type Tas8240Result = Omit<TmrResult, "encoderCode" | "quantizedAngleDeg"> & {
  typicalAccuracyDeg: number | null;
  outputVpP: number;
  supplyV: number;
  channels: Tas8240Channel[];
};

export function calculateTas8240(field: Vec3, siteFields: Vec3[] = [field]): Tas8240Result {
  const inPlaneMt = Math.hypot(field[0], field[1]);
  const angleDeg = inPlaneMt > 1e-9 ? (Math.atan2(field[1], field[0]) * 180 / Math.PI + 360) % 360 : 0;
  const region = tmrFieldRegion(inPlaneMt, 1, 1.4);
  const supplyV = 5;
  const amplitudeV = 0.75;
  const sites = siteFields.length ? siteFields : [field];
  const channels = Array.from({ length: 4 }, (_, index): Tas8240Channel => {
    const site = index < 2 ? 0 : Math.min(1, sites.length - 1);
    const siteField = sites[site];
    const siteAngle = Math.hypot(siteField[0], siteField[1]) > 1e-9
      ? (Math.atan2(siteField[1], siteField[0]) * 180 / Math.PI + 360) % 360
      : 0;
    const radians = siteAngle * Math.PI / 180;
    const signal = index % 2 === 0 ? "cos" : "sin";
    return {
      bridge: index + 1,
      site: site + 1,
      signal,
      angleDeg: siteAngle,
      outputV: supplyV / 2 + amplitudeV * (signal === "sin" ? Math.sin(radians) : Math.cos(radians)),
    };
  });
  return {
    angleDeg,
    inPlaneMt,
    verticalMt: field[2],
    sinBridge: inPlaneMt > 1e-12 ? field[1] / inPlaneMt : 0,
    cosBridge: inPlaneMt > 1e-12 ? field[0] / inPlaneMt : 0,
    ...region,
    typicalAccuracyDeg: region.accuracyDeg === null ? null : 0.3,
    outputVpP: 1.5,
    supplyV,
    channels,
    verticalQualified: Math.abs(field[2]) <= 0.001,
    angleValid: region.accuracyDeg !== null,
  };
}

export function normalizeSensorModel(value: unknown): SensorModelId {
  if (value === "tad2141" || value === "generic-tmr") return "tad2141";
  if (
    value === "tas8240-baaa"
    || value === "tmag5253"
    || value === "tmag5231-a1c"
    || value === "tmag5133-d5d"
    || value === "tmag5134-b5d"
    || value === "drv5055-a3"
    || value === "tmr2584s"
    || value === "ct130"
    || value === "tmag5170-a1"
  ) return value;
  return "tmag5170-a1";
}
