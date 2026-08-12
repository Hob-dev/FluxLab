import type { Drv5055SupplyV, HallRange, SensorModelId, SensorPackageVariantId, Tmag5170Ranges } from "./sensor-models.ts";
import {
  materialRemanence,
} from "./magnet-materials.ts";
import type {
  MagnetMaterialId,
  MaterialSettings,
  RemanenceBand,
} from "./magnet-materials.ts";

export type Vec3 = [number, number, number];
export type Shape = "cylinder" | "cuboid";

export type Magnet = {
  id: string;
  name: string;
  shape: Shape;
  position: Vec3;
  rotation: Vec3;
  dimensions: number[];
  remanence: number;
  materialId: MagnetMaterialId;
  gradeId: string;
  remanenceBand: RemanenceBand;
  temperatureC: number;
  polarity: 1 | -1;
  visible: boolean;
};

export type Sensor = {
  id: string;
  name: string;
  position: Vec3;
  rotation: Vec3;
  model: SensorModelId;
  hallRange: HallRange;
  hallRanges?: Tmag5170Ranges;
  supplyVoltage?: Drv5055SupplyV;
  packageVariant?: SensorPackageVariantId;
};

export type BenchmarkSample = {
  label: string;
  positionMm: number;
  sensorId?: string;
  targetFieldMt?: number;
};

export type ReferenceBenchmark = {
  id: string;
  optionLabel: string;
  title: string;
  badge: "Direct" | "Curve" | "Geometry" | "Fitted";
  source: string;
  sourceLabel: string;
  description: string;
  note: string;
  publishedLabel: string;
  publishedValue: string;
  fieldLabel: "FluxLab Bz" | "FluxLab Bx / Bz";
  outputLabel: string;
  comparisonLabel: string;
  comparisonMode?: "signed" | "magnitude";
  magnets: Magnet[];
  sensors: Sensor[];
  selectedSensorId: string;
  movingMagnetId: string;
  movementAxis: 0 | 1 | 2;
  plane: "xy" | "xz" | "yz";
  planeOffset: number;
  samples: BenchmarkSample[];
  defaultSample: number;
};

const remanence = (settings: MaterialSettings) => Number(materialRemanence(settings).toFixed(3));

const n52At25: MaterialSettings = {
  materialId: "ndfeb-sintered",
  gradeId: "N52",
  remanenceBand: "average",
  temperatureC: 25,
};

const n45At25: MaterialSettings = {
  materialId: "ndfeb-sintered",
  gradeId: "N45",
  remanenceBand: "average",
  temperatureC: 25,
};

const n35At25: MaterialSettings = {
  materialId: "ndfeb-sintered",
  gradeId: "N35",
  remanenceBand: "average",
  temperatureC: 25,
};

const tiTmag5253SlideBy: ReferenceBenchmark = {
  id: "ti-tmag5253-slide-by",
  optionLabel: "TI TMAG5253 - slide-by (curve)",
  title: "TI TMAG5253 slide-by application",
  badge: "Curve",
  source: "https://www.ti.com/lit/ds/symlink/tmag5253.pdf",
  sourceLabel: "Open TI TMAG5253 datasheet",
  description: "Move the 5 mm N52 cube across the BA3 sensor over TI's published 20 mm travel and 3.0 mm package air gap.",
  note: "No gap fitting: the model uses TI's N52 grade, 5 mm cube, 3.0 mm package gap, 0.13 mm sensing depth, and 25 C condition. Figure 9-6 visually peaks near 72 mT; Table 9-2 lists +/-80 mT as the maximum design field. The comparison uses magnitude because TI's plotted Bz sign is opposite FluxLab's local +Z convention.",
  publishedLabel: "TI Figure 9-6",
  publishedValue: "about 72 mT peak (table: +/-80 mT)",
  fieldLabel: "FluxLab Bz",
  outputLabel: "BA3 output",
  comparisonLabel: "Curve-read difference",
  comparisonMode: "magnitude",
  magnets: [{
    id: "ti-tmag5253-magnet",
    name: "TI 5 mm N52 slide magnet",
    shape: "cuboid",
    position: [-3.1, 0, 5.7],
    rotation: [0, 90, 0],
    dimensions: [5, 5, 5],
    remanence: remanence(n52At25),
    ...n52At25,
    polarity: 1,
    visible: true,
  }],
  sensors: [{
    id: "ti-tmag5253-sensor",
    name: "TI TMAG5253 BA3 slide-by sensor",
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    model: "tmag5253",
    hallRange: 80,
  }],
  selectedSensorId: "ti-tmag5253-sensor",
  movingMagnetId: "ti-tmag5253-magnet",
  movementAxis: 0,
  plane: "xz",
  planeOffset: 0,
  samples: [
    { label: "-10 mm", positionMm: -10 },
    { label: "-3.1 mm", positionMm: -3.1, targetFieldMt: 72 },
    { label: "0 mm", positionMm: 0 },
    { label: "+3.1 mm", positionMm: 3.1, targetFieldMt: 72 },
    { label: "+10 mm", positionMm: 10 },
  ],
  defaultSample: 1,
};

const tiTmag5253HeadOn: ReferenceBenchmark = {
  id: "ti-tmag5253-head-on",
  optionLabel: "TI TMAG5253 - head-on (curve)",
  title: "TI TMAG5253 head-on application",
  badge: "Curve",
  source: "https://www.ti.com/lit/ds/symlink/tmag5253.pdf",
  sourceLabel: "Open TI TMAG5253 datasheet",
  description: "Move TI's 5 mm N45 cube from a 10 mm to 5 mm magnet-surface-to-package-surface gap above a TMAG5253 BA3.",
  note: "Geometry comes directly from TI Table 9-3, with the published 0.13 mm sensing depth and average N45 remanence corrected to 25 C; no distance is fitted. The table says 80 mT to 13 mT, but Figure 9-9 plots about 56 mT at 5 mm, 24 mT at 7.5 mm, and 13 mT at 10 mm. These approximate curve readings are the comparison targets.",
  publishedLabel: "TI Figure 9-9",
  publishedValue: "about 56 to 13 mT (table: 80 to 13 mT)",
  fieldLabel: "FluxLab Bz",
  outputLabel: "BA3 output",
  comparisonLabel: "Curve-read difference",
  magnets: [{
    id: "ti-tmag5253-head-magnet",
    name: "TI 5 mm N45 head-on magnet",
    shape: "cuboid",
    position: [0, 0, 12.7],
    rotation: [0, 0, 0],
    dimensions: [5, 5, 5],
    remanence: remanence(n45At25),
    ...n45At25,
    polarity: 1,
    visible: true,
  }],
  sensors: [{
    id: "ti-tmag5253-head-sensor",
    name: "TI TMAG5253 BA3 head-on sensor",
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    model: "tmag5253",
    hallRange: 80,
  }],
  selectedSensorId: "ti-tmag5253-head-sensor",
  movingMagnetId: "ti-tmag5253-head-magnet",
  movementAxis: 2,
  plane: "xz",
  planeOffset: 0,
  samples: [
    { label: "10 mm gap", positionMm: 12.7, targetFieldMt: 13 },
    { label: "7.5 mm gap", positionMm: 10.2, targetFieldMt: 24 },
    { label: "5 mm gap", positionMm: 7.7, targetFieldMt: 56 },
  ],
  defaultSample: 0,
};

const tiTmag5170Quad: ReferenceBenchmark = {
  id: "ti-tmag5170-quad-encoder",
  optionLabel: "TI TMAG5170 - quad encoder (geometry)",
  title: "TI TMAG5170 quad linear encoder",
  badge: "Geometry",
  source: "https://www.ti.com/document-viewer/lit/html/TIDUF78",
  sourceLabel: "Open TI TIDA-060045 design guide",
  description: "Sweep TI's 25 mm x 3 mm N45 disc beneath four TMAG5170A1 sensors across the published 100 mm measurement range.",
  note: "The guide specifies the magnet, 25 mm sensor pitch, four sensors, a tested 15.2 mm Hall-center air gap, and independent +/-25 mT X and +/-50 mT Z ranges. FluxLab recreates that geometry. Figure 4-6 visually peaks near 14 mT on X and 29 mT on Z, while the ideal model reaches 16.658 mT and 34.846 mT; these are approximate trend checks because TI provides no numeric dataset and reports fixture tilt.",
  publishedLabel: "TI setup",
  publishedValue: "25 mm pitch / 15.2 mm gap",
  fieldLabel: "FluxLab Bx / Bz",
  outputLabel: "TMAG5170 codes",
  comparisonLabel: "Comparison",
  magnets: [{
    id: "ti-tmag5170-encoder-magnet",
    name: "TI N45-1350 encoder disc",
    shape: "cylinder",
    position: [-50, 0, -16.47],
    rotation: [0, 0, 0],
    dimensions: [25, 3],
    remanence: remanence(n45At25),
    ...n45At25,
    polarity: 1,
    visible: true,
  }],
  sensors: [-37.5, -12.5, 12.5, 37.5].map((sampleX, index): Sensor => ({
    id: `ti-tmag5170-sensor-${index + 1}`,
    name: `TI TMAG5170 sensor ${index + 1}`,
    // Offset the package so the published sensor centers land on the exact pitch.
    position: [sampleX + 0.27, 0.04, 0],
    rotation: [0, 0, 0],
    model: "tmag5170-a1",
    hallRange: 25,
    hallRanges: [25, 50, 50],
  })),
  selectedSensorId: "ti-tmag5170-sensor-1",
  movingMagnetId: "ti-tmag5170-encoder-magnet",
  movementAxis: 0,
  plane: "xz",
  planeOffset: 0,
  samples: [
    { label: "-50 mm", positionMm: -50, sensorId: "ti-tmag5170-sensor-1" },
    { label: "Sensor 1", positionMm: -37.5, sensorId: "ti-tmag5170-sensor-1" },
    { label: "Sensor 2", positionMm: -12.5, sensorId: "ti-tmag5170-sensor-2" },
    { label: "Sensor 3", positionMm: 12.5, sensorId: "ti-tmag5170-sensor-3" },
    { label: "Sensor 4", positionMm: 37.5, sensorId: "ti-tmag5170-sensor-4" },
    { label: "+50 mm", positionMm: 50, sensorId: "ti-tmag5170-sensor-4" },
  ],
  defaultSample: 0,
};

const tiDrv5055SlideBy: ReferenceBenchmark = {
  id: "ti-drv5055-slide-by",
  optionLabel: "TI DRV5055 - slide-by (fitted)",
  title: "TI DRV5055 slide-by application",
  badge: "Fitted",
  source: "https://www.ti.com/lit/ds/symlink/drv5055.pdf",
  sourceLabel: "Open TI DRV5055 datasheet",
  description: "Sweep TI's 15 mm x 5 mm x 5 mm NdFeB magnet through 12 mm of travel above a DRV5055A3 sensor.",
  note: "TI publishes the magnet size, travel, and +/-75 mT maximum, but not the grade or gap. FluxLab assumes average N35 at 25 C and fits a 2.116 mm package-top gap to the target. This reproduces the case; it is not an independent accuracy check.",
  publishedLabel: "TI maximum",
  publishedValue: "+/-75.0 mT",
  fieldLabel: "FluxLab Bz",
  outputLabel: "A3 output",
  comparisonLabel: "Fitted difference",
  magnets: [{
    id: "ti-drv5055-slide-magnet",
    name: "TI 15 mm fitted slide magnet",
    shape: "cuboid",
    position: [-6, 0, 5.176],
    rotation: [0, 90, 0],
    dimensions: [5, 5, 15],
    remanence: remanence(n35At25),
    ...n35At25,
    polarity: 1,
    visible: true,
  }],
  sensors: [{
    id: "ti-drv5055-slide-sensor",
    name: "TI DRV5055 A3 fitted sensor",
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    model: "drv5055-a3",
    hallRange: 85,
    supplyVoltage: 5,
  }],
  selectedSensorId: "ti-drv5055-slide-sensor",
  movingMagnetId: "ti-drv5055-slide-magnet",
  movementAxis: 0,
  plane: "xz",
  planeOffset: 0,
  samples: [
    { label: "-6 mm", positionMm: -6, targetFieldMt: -75 },
    { label: "-3 mm", positionMm: -3 },
    { label: "0 mm", positionMm: 0 },
    { label: "+3 mm", positionMm: 3 },
    { label: "+6 mm", positionMm: 6, targetFieldMt: 75 },
  ],
  defaultSample: 0,
};

export const REFERENCE_BENCHMARKS: ReferenceBenchmark[] = [
  tiTmag5253SlideBy,
  tiTmag5253HeadOn,
  tiTmag5170Quad,
  tiDrv5055SlideBy,
];

export function getReferenceBenchmark(id: unknown) {
  return REFERENCE_BENCHMARKS.find((benchmark) => benchmark.id === id) ?? null;
}

export function instantiateReferenceBenchmark(benchmark: ReferenceBenchmark) {
  return {
    magnets: benchmark.magnets.map((magnet) => ({
      ...magnet,
      position: [...magnet.position] as Vec3,
      rotation: [...magnet.rotation] as Vec3,
      dimensions: [...magnet.dimensions],
    })),
    sensors: benchmark.sensors.map((sensor) => ({
      ...sensor,
      position: [...sensor.position] as Vec3,
      rotation: [...sensor.rotation] as Vec3,
      hallRanges: sensor.hallRanges ? [...sensor.hallRanges] as Tmag5170Ranges : undefined,
    })),
  };
}
