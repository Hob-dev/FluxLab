export type Vec3 = [number, number, number];

export type SensorModelId = "tmag5170-a1" | "tad2141";
export type HallRange = 25 | 50 | 100;

export type SensorDefinition = {
  name: string;
  manufacturer: string;
  partNumber: string;
  technology: string;
  detail: string;
  source: string;
  packageName: string;
  bodyMm: Vec3;
  leadSpanMm: number;
  leadAxis: "x" | "y";
  pinsPerSide: number;
  sensingOffsetMm: Vec3;
  mechanicalNote: string;
};

export const SENSOR_MODELS: Record<SensorModelId, SensorDefinition> = {
  "tmag5170-a1": {
    name: "TI TMAG5170 A1",
    manufacturer: "Texas Instruments",
    partNumber: "TMAG5170A1",
    technology: "3-axis Hall effect",
    detail: "Signed 12-bit field results · selectable ±25/±50/±100 mT",
    source: "https://www.ti.com/lit/ds/symlink/tmag5170.pdf",
    packageName: "DGK VSSOP-8",
    bodyMm: [3, 3, 1.1],
    leadSpanMm: 4.9,
    leadAxis: "x",
    pinsPerSide: 4,
    // Figure 7-2: 1.77 mm and 1.54 mm from the nominal 3 mm body edges,
    // and 0.32 mm below the top. Z uses the 1.1 mm maximum package envelope.
    sensingOffsetMm: [-0.27, -0.04, 0.23],
    mechanicalNote: "Hall center from TI Figure 7-2, expressed in the displayed local-axis frame. Z uses the 1.1 mm maximum package envelope.",
  },
  tad2141: {
    name: "TDK TAD2141-BIDB",
    manufacturer: "TDK",
    partNumber: "TAD2141-BIDB",
    technology: "2-axis TMR angle sensor",
    detail: "12-bit encoder angle · 20–80 mT normal in-plane field",
    source: "https://product.tdk.com/en/system/files/dam/doc/product/sensor/angle/tmr-angle/data_sheet/ds_sensor_tmr-angle_tad2141_en.pdf",
    packageName: "TSSOP-16",
    bodyMm: [5, 4.4, 1],
    leadSpanMm: 6.4,
    leadAxis: "y",
    pinsPerSide: 8,
    sensingOffsetMm: [0, 0, 0],
    mechanicalNote: "TDK does not specify the die-center offset; FluxLab samples at the package geometric center.",
  },
};

export type HallAxisResult = {
  fieldMt: number;
  code12: number;
  register: number;
  hex: string;
  saturated: boolean;
};

export type HallResult = {
  axes: HallAxisResult[];
  rangeMt: HallRange;
  lsbUt: number;
  xyAngleDeg: number;
  angleCodeQuarterDeg: number;
};

export function calculateTmag5170(field: Vec3, rangeMt: HallRange): HallResult {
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

export function calculateTad2141(field: Vec3): TmrResult {
  const inPlaneMt = Math.hypot(field[0], field[1]);
  const angleDeg = inPlaneMt > 1e-9 ? (Math.atan2(field[1], field[0]) * 180 / Math.PI + 360) % 360 : 0;
  const encoderCode = Math.round(angleDeg / 360 * 4096) % 4096;
  let fieldState: TmrFieldState = "normal";
  let fieldLabel = "Normal operating field";
  let accuracyDeg: number | null = 0.2;
  if (inPlaneMt < 20) {
    fieldState = "magnet-loss";
    fieldLabel = "Below 20 mT operating field";
    accuracyDeg = null;
  } else if (inPlaneMt <= 80) {
    // Normal range, no change.
  } else if (inPlaneMt <= 120) {
    fieldState = "extended";
    fieldLabel = "Extended 80–120 mT field";
    accuracyDeg = 0.7;
  } else if (inPlaneMt <= 200) {
    fieldState = "outside";
    fieldLabel = "Outside operating range";
    accuracyDeg = null;
  } else {
    fieldState = "absolute-max";
    fieldLabel = "Above 200 mT absolute maximum";
    accuracyDeg = null;
  }
  return {
    angleDeg,
    encoderCode,
    quantizedAngleDeg: encoderCode * 360 / 4096,
    inPlaneMt,
    verticalMt: field[2],
    sinBridge: inPlaneMt > 1e-12 ? field[1] / inPlaneMt : 0,
    cosBridge: inPlaneMt > 1e-12 ? field[0] / inPlaneMt : 0,
    fieldState,
    fieldLabel,
    accuracyDeg,
    // The TDK operating-field table is specified at Bz = 0 mT. A tiny tolerance
    // avoids flagging floating-point noise while making no unsupported Bz claim.
    verticalQualified: Math.abs(field[2]) <= 0.001,
    angleValid: accuracyDeg !== null,
  };
}

export function normalizeSensorModel(value: unknown): SensorModelId {
  if (value === "tad2141" || value === "generic-tmr") return "tad2141";
  return "tmag5170-a1";
}
