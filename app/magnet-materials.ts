export type RemanenceBand = "low" | "average" | "high";

export type MagnetMaterialId =
  | "ndfeb-sintered"
  | "smco"
  | "ndfeb-bonded"
  | "alnico"
  | "ceramic"
  | "rubber"
  | "custom";

export type MagnetGrade = {
  id: string;
  label: string;
  remanenceMt: [number, number];
  coercivityKaM: [number, number];
  intrinsicCoercivityKaM: [number, number];
  temperatureCoefficientPctPerC: number;
  maxOperatingTemperatureC: number;
  referenceTemperatureC: number;
  sourceName: string;
  sourceUrl: string;
  temperatureSourceName?: string;
  temperatureSourceUrl?: string;
  dataKind?: "range" | "typical";
};

export type MagnetMaterial = {
  id: Exclude<MagnetMaterialId, "custom">;
  label: string;
  shortLabel: string;
  description: string;
  grades: MagnetGrade[];
};

export type MaterialSettings = {
  materialId: MagnetMaterialId;
  gradeId: string;
  remanenceBand: RemanenceBand;
  temperatureC: number;
};

const OE_TO_KA_M = 0.0795774715;
const oe = (value: number) => Number((value * OE_TO_KA_M).toFixed(1));
const allianceNeo = "https://allianceorg.com/magnetic-materials/";
const allianceSmCo = "https://allianceorg.com/magnetic-materials/samarium-cobalt-magnets/";
const allianceBondedNeo = "https://allianceorg.com/magnetic-materials/bonded-magnets/compression-bonded-neo/";
const allianceAlnico = "https://allianceorg.com/magnetic-materials/alnico-magnets/";
const allianceCeramic = "https://allianceorg.com/magnetic-materials/ceramic-magnets/";
const arnold1037 = "https://www.arnoldmagnetics.com/wp-content/uploads/2017/10/Plastiform-1037-Magnet-Material-Datasheet-1.pdf";
const arnold1530 = "https://www.arnoldmagnetics.com/wp-content/uploads/2017/10/1530-Data-Sheet.pdf";
const arnold1533 = "https://www.arnoldmagnetics.com/wp-content/uploads/2017/10/1533-Data-Sheet.pdf";

const allianceGrade = (
  id: string,
  remanenceMt: [number, number],
  coercivityOe: [number, number],
  intrinsicCoercivityOe: [number, number],
  temperatureCoefficientPctPerC: number,
  maxOperatingTemperatureC: number,
  sourceName: string,
  sourceUrl: string,
  label = id,
): MagnetGrade => ({
  id,
  label,
  remanenceMt,
  coercivityKaM: [oe(coercivityOe[0]), oe(coercivityOe[1])],
  intrinsicCoercivityKaM: [oe(intrinsicCoercivityOe[0]), oe(intrinsicCoercivityOe[1])],
  temperatureCoefficientPctPerC,
  maxOperatingTemperatureC,
  referenceTemperatureC: 20,
  sourceName,
  sourceUrl,
  dataKind: "range",
});

export const MAGNET_MATERIALS: MagnetMaterial[] = [
  {
    id: "ndfeb-sintered",
    label: "NdFeB (sintered)",
    shortLabel: "Sintered NdFeB",
    description: "High-flux rare-earth magnet. Base N grades are temperature-limited; H and SH grades trade some output for higher intrinsic coercivity.",
    grades: [
      allianceGrade("N35", [1170, 1220], [10800, 12800], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N40", [1260, 1290], [10800, 12800], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N42", [1290, 1330], [10500, 12500], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N45", [1330, 1370], [10500, 12500], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N48", [1360, 1420], [10500, 12500], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N50", [1400, 1450], [10500, 12500], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N52", [1420, 1480], [10500, 12500], [12000, 18000], -0.12, 80, "Alliance NdFeB grade table", allianceNeo),
      allianceGrade("N35H", [1170, 1220], [11000, 13000], [17000, 25000], -0.11, 120, "Alliance NdFeB grade table", allianceNeo, "N35H · 120 °C"),
      allianceGrade("N42H", [1290, 1330], [12000, 14000], [17000, 25000], -0.11, 120, "Alliance NdFeB grade table", allianceNeo, "N42H · 120 °C"),
      allianceGrade("N35SH", [1170, 1220], [11000, 12000], [20000, 28000], -0.11, 150, "Alliance NdFeB grade table", allianceNeo, "N35SH · 150 °C"),
      allianceGrade("N42SH", [1290, 1320], [12100, 14100], [20000, 28000], -0.11, 150, "Alliance NdFeB grade table", allianceNeo, "N42SH · 150 °C"),
    ],
  },
  {
    id: "smco",
    label: "SmCo",
    shortLabel: "SmCo",
    description: "Rare-earth material with strong resistance to demagnetization and substantially better high-temperature behavior than standard NdFeB.",
    grades: [
      allianceGrade("S-18", [800, 900], [7800, 8800], [25000, 35000], -0.05, 250, "Alliance SmCo grade table", allianceSmCo),
      allianceGrade("S-22", [950, 1000], [9000, 9500], [15000, 23000], -0.05, 250, "Alliance SmCo grade table", allianceSmCo),
      allianceGrade("S-22T", [950, 1000], [8500, 9500], [20000, 30000], -0.01, 350, "Alliance SmCo grade table", allianceSmCo, "S-22T · low tempco"),
      allianceGrade("S-26U", [1000, 1080], [9500, 10500], [25000, 35000], -0.03, 300, "Alliance SmCo grade table", allianceSmCo),
      allianceGrade("S-28U", [1040, 1100], [9500, 10500], [25000, 35000], -0.03, 300, "Alliance SmCo grade table", allianceSmCo),
      allianceGrade("S-32", [1100, 1160], [7000, 10500], [8000, 15000], -0.03, 250, "Alliance SmCo grade table", allianceSmCo),
    ],
  },
  {
    id: "ndfeb-bonded",
    label: "NdFeB (bonded)",
    shortLabel: "Bonded NdFeB",
    description: "Compression-bonded NdFeB has lower remanence than sintered Neo but supports useful geometry, tolerance, and coercivity tradeoffs.",
    grades: [
      { id: "BCN-10", label: "BCN-10", remanenceMt: [680, 710], coercivityKaM: [440, 480], intrinsicCoercivityKaM: [680, 800], temperatureCoefficientPctPerC: -0.11, maxOperatingTemperatureC: 120, referenceTemperatureC: 20, sourceName: "Alliance compression-bonded Neo table", sourceUrl: allianceBondedNeo, dataKind: "range" },
      { id: "BCN-10-3", label: "BCN-10-3", remanenceMt: [710, 760], coercivityKaM: [397, 446], intrinsicCoercivityKaM: [636, 708], temperatureCoefficientPctPerC: -0.11, maxOperatingTemperatureC: 110, referenceTemperatureC: 20, sourceName: "Alliance compression-bonded Neo table", sourceUrl: allianceBondedNeo, dataKind: "range" },
      { id: "BCN-12", label: "BCN-12 · high Hci", remanenceMt: [590, 640], coercivityKaM: [400, 448], intrinsicCoercivityKaM: [1040, 1360], temperatureCoefficientPctPerC: -0.13, maxOperatingTemperatureC: 120, referenceTemperatureC: 20, sourceName: "Alliance compression-bonded Neo table", sourceUrl: allianceBondedNeo, dataKind: "range" },
      { id: "BCN-19", label: "BCN-19 · 140 °C", remanenceMt: [650, 690], coercivityKaM: [416, 496], intrinsicCoercivityKaM: [880, 1080], temperatureCoefficientPctPerC: -0.14, maxOperatingTemperatureC: 140, referenceTemperatureC: 20, sourceName: "Alliance compression-bonded Neo table", sourceUrl: allianceBondedNeo, dataKind: "range" },
      { id: "BCN-29", label: "BCN-29 · 140 °C", remanenceMt: [640, 680], coercivityKaM: [416, 496], intrinsicCoercivityKaM: [880, 1080], temperatureCoefficientPctPerC: -0.14, maxOperatingTemperatureC: 140, referenceTemperatureC: 20, sourceName: "Alliance compression-bonded Neo table", sourceUrl: allianceBondedNeo, dataKind: "range" },
    ],
  },
  {
    id: "alnico",
    label: "AlNiCo",
    shortLabel: "AlNiCo",
    description: "High-remanence, high-temperature material with much lower coercivity than rare-earth or ceramic magnets; geometry and magnetic circuit strongly matter.",
    grades: [
      allianceGrade("A-2", [680, 730], [550, 600], [570, 620], -0.03, 450, "Alliance AlNiCo grade table", allianceAlnico, "A-2 · cast"),
      allianceGrade("A-5", [1200, 1290], [600, 660], [620, 680], -0.02, 525, "Alliance AlNiCo grade table", allianceAlnico, "A-5 · cast"),
      allianceGrade("A-5DG", [1280, 1370], [680, 730], [690, 740], -0.02, 525, "Alliance AlNiCo grade table", allianceAlnico, "A-5DG · cast"),
      allianceGrade("A-8", [790, 850], [1450, 1550], [1500, 1600], -0.02, 550, "Alliance AlNiCo grade table", allianceAlnico, "A-8 · cast"),
      allianceGrade("A-5S", [1180, 1260], [600, 650], [610, 660], -0.02, 525, "Alliance AlNiCo grade table", allianceAlnico, "A-5S · sintered"),
      allianceGrade("A-6S", [900, 970], [680, 730], [690, 740], -0.02, 525, "Alliance AlNiCo grade table", allianceAlnico, "A-6S · sintered"),
      allianceGrade("A-8S", [780, 840], [1430, 1530], [1480, 1580], -0.02, 550, "Alliance AlNiCo grade table", allianceAlnico, "A-8S · sintered"),
    ],
  },
  {
    id: "ceramic",
    label: "Ceramic (ferrite)",
    shortLabel: "Ceramic",
    description: "Low-cost strontium ferrite with modest remanence, good coercivity, and a larger negative remanence temperature coefficient.",
    grades: [
      allianceGrade("C1", [225, 245], [1750, 2050], [3100, 3400], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C5", [380, 405], [2200, 2600], [2250, 2650], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C7", [370, 390], [3300, 3650], [3850, 4150], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C8", [390, 410], [3000, 3400], [3050, 3450], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C8H", [370, 390], [3500, 3800], [4800, 5100], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C9B", [430, 450], [3100, 3400], [3150, 3450], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
      allianceGrade("C12", [450, 470], [3200, 3500], [3450, 3750], -0.20, 350, "Alliance ceramic grade table", allianceCeramic),
    ],
  },
  {
    id: "rubber",
    label: "Rubber / flexible ferrite",
    shortLabel: "Rubber ferrite",
    description: "Ferrite powder in a flexible rubber binder. Arnold values are typical rather than specification limits; NRF-25 publishes a remanence range.",
    grades: [
      {
        id: "NRF-25",
        label: "NRF-25 · sensor strip",
        remanenceMt: [230, 260],
        coercivityKaM: [oe(2100), oe(2300)],
        intrinsicCoercivityKaM: [oe(2400), oe(3400)],
        temperatureCoefficientPctPerC: -0.20,
        maxOperatingTemperatureC: 70,
        referenceTemperatureC: 20,
        sourceName: "Alliance NRF-25 drawing",
        sourceUrl: "https://allianceorg.com/pdfs/magnetic_sensor_drawings/FLX073110.pdf",
        temperatureSourceName: "Arnold 1530 rubber ferrite datasheet",
        temperatureSourceUrl: arnold1530,
        dataKind: "range",
      },
      { id: "PLASTIFORM-1037", label: "PLASTIFORM 1037", remanenceMt: [215, 215], coercivityKaM: [oe(1650), oe(1650)], intrinsicCoercivityKaM: [oe(2150), oe(2150)], temperatureCoefficientPctPerC: -0.19, maxOperatingTemperatureC: 95, referenceTemperatureC: 23, sourceName: "Arnold PLASTIFORM 1037 datasheet", sourceUrl: arnold1037, dataKind: "typical" },
      { id: "PLASTIFORM-1530", label: "PLASTIFORM 1530", remanenceMt: [245, 245], coercivityKaM: [186, 186], intrinsicCoercivityKaM: [257, 257], temperatureCoefficientPctPerC: -0.20, maxOperatingTemperatureC: 120, referenceTemperatureC: 23, sourceName: "Arnold PLASTIFORM 1530 datasheet", sourceUrl: arnold1530, dataKind: "typical" },
      { id: "PLASTIFORM-1533", label: "PLASTIFORM 1533", remanenceMt: [255, 255], coercivityKaM: [186, 186], intrinsicCoercivityKaM: [271, 271], temperatureCoefficientPctPerC: -0.20, maxOperatingTemperatureC: 120, referenceTemperatureC: 23, sourceName: "Arnold PLASTIFORM 1533 datasheet", sourceUrl: arnold1533, dataKind: "typical" },
    ],
  },
];

export const DEFAULT_MATERIAL_SETTINGS: MaterialSettings = {
  materialId: "ndfeb-sintered",
  gradeId: "N35",
  remanenceBand: "average",
  temperatureC: 20,
};

export const getMaterial = (materialId: MagnetMaterialId) =>
  materialId === "custom" ? null : MAGNET_MATERIALS.find((material) => material.id === materialId) ?? null;

export const getGrade = (materialId: MagnetMaterialId, gradeId: string) =>
  getMaterial(materialId)?.grades.find((grade) => grade.id === gradeId) ?? null;

export const remanenceAt20C = (grade: MagnetGrade, band: RemanenceBand) => {
  const atReference = band === "low"
    ? grade.remanenceMt[0]
    : band === "high"
      ? grade.remanenceMt[1]
      : (grade.remanenceMt[0] + grade.remanenceMt[1]) / 2;
  const referenceFactor = 1 + grade.temperatureCoefficientPctPerC / 100 * (grade.referenceTemperatureC - 20);
  return atReference / referenceFactor;
};

export const remanenceAtTemperature = (grade: MagnetGrade, band: RemanenceBand, temperatureC: number) => {
  const value = remanenceAt20C(grade, band) * (1 + grade.temperatureCoefficientPctPerC / 100 * (temperatureC - 20));
  return Math.max(0, value);
};

export const materialRemanence = (settings: MaterialSettings, customRemanenceMt = 1200) => {
  const grade = getGrade(settings.materialId, settings.gradeId);
  return grade ? remanenceAtTemperature(grade, settings.remanenceBand, settings.temperatureC) : customRemanenceMt;
};

export const normalizeMaterialSettings = (value: Partial<MaterialSettings>): MaterialSettings => {
  if (!value.materialId || value.materialId === "custom") {
    return { materialId: "custom", gradeId: "custom", remanenceBand: "average", temperatureC: 20 };
  }
  const material = getMaterial(value.materialId);
  if (!material) return { ...DEFAULT_MATERIAL_SETTINGS };
  const gradeId = material.grades.some((grade) => grade.id === value.gradeId) ? value.gradeId! : material.grades[0].id;
  const remanenceBand = value.remanenceBand === "low" || value.remanenceBand === "high" ? value.remanenceBand : "average";
  return {
    materialId: material.id,
    gradeId,
    remanenceBand,
    temperatureC: Number.isFinite(value.temperatureC) ? Number(value.temperatureC) : 20,
  };
};

