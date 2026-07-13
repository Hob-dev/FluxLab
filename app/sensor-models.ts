export type Vec3 = [number, number, number];

export type SensorModelId =
  | "tmag5170-a1"
  | "tmag5253"
  | "tmag5231-a1c"
  | "drv5055-a3"
  | "tad2141"
  | "tas8240-baaa";

export type Tmag5170Range = 25 | 50 | 100;
export type Tmag5253Range = 20 | 40 | 80 | 160;
export type Drv5055Range = 21 | 42 | 85 | 169;
export type HallRange = Tmag5170Range | Tmag5253Range | Drv5055Range;

export type SensorDefinition = {
  name: string;
  manufacturer: string;
  partNumber: string;
  technology: string;
  detail: string;
  outputKind: "digital-vector" | "analog-linear" | "digital-switch" | "digital-angle" | "analog-angle";
  source: string;
  packageName: string;
  packageStyle: "leaded" | "no-lead";
  bodyMm: Vec3;
  leadSpanMm: number;
  leadAxis: "x" | "y";
  pinRows: [number, number];
  sensingOffsetMm: Vec3;
  sensingOffsetsMm?: Vec3[];
  mechanicalNote: string;
};

export const SENSOR_MODELS: Record<SensorModelId, SensorDefinition> = {
  "tmag5170-a1": {
    name: "TI TMAG5170 A1",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5170A1",
    technology: "3-axis Hall effect",
    detail: "Signed 12-bit field results · selectable ±25/±50/±100 mT",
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
  "drv5055-a3": {
    name: "TI DRV5055 A3",
    manufacturer: "Texas Instruments",
    partNumber: "DRV5055A3QDBZR",
    technology: "Z-axis ratiometric linear Hall effect",
    detail: "20 kHz analog output · ±21/±42/±85/±169 mT SOT-23 options",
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

export type HallAxisResult = {
  fieldMt: number;
  code12: number;
  register: number;
  hex: string;
  saturated: boolean;
};

export type HallResult = {
  axes: HallAxisResult[];
  rangeMt: Tmag5170Range;
  lsbUt: number;
  xyAngleDeg: number;
  angleCodeQuarterDeg: number;
};

export function calculateTmag5170(field: Vec3, rangeMt: Tmag5170Range): HallResult {
  const axes = field.map((value): HallAxisResult => {
    const saturated = value < -rangeMt || value >= rangeMt;
    const clamped = Math.max(-rangeMt, Math.min(rangeMt * (2047 / 2048), value));
    const code12 = Math.max(-2048, Math.min(2047, Math.round(clamped / rangeMt * 2048)));
    const register = code12 * 16;
    const unsigned = register < 0 ? register + 65536 : register;
    return {
      fieldMt: value,
      code12,
      register,
      hex: `0x${unsigned.toString(16).toUpperCase().padStart(4, "0")}`,
      saturated,
    };
  });
  const xyAngleDeg = (Math.atan2(field[1], field[0]) * 180 / Math.PI + 360) % 360;
  return {
    axes,
    rangeMt,
    lsbUt: rangeMt * 1000 / 2048,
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

export function calculateDrv5055(field: Vec3, rangeMt: Drv5055Range): AnalogHallResult {
  const sensitivity = ({ 21: 100, 42: 50, 85: 25, 169: 12.5 } as Record<Drv5055Range, number>)[rangeMt];
  return calculateAnalogHall(field, rangeMt, 5, sensitivity, "20 kHz bandwidth");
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
  if (value === "tas8240-baaa" || value === "tmag5253" || value === "tmag5231-a1c" || value === "drv5055-a3" || value === "tmag5170-a1") return value;
  return "tmag5170-a1";
}
