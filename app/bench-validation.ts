import type { Vec3 } from "./reference-benchmarks";

export type BenchAxis = "x" | "y" | "z";

export type BenchMeasurement = {
  caseId: string;
  materialId: string;
  plateDimensions: Vec3;
  platePosition: Vec3;
  plateRotation: Vec3;
  magnetDimensions: Vec3;
  magnetPosition: Vec3;
  magnetRotation: Vec3;
  magnetRemanenceMt: number;
  sensorPosition: Vec3;
  sensorRotation: Vec3;
  axis: BenchAxis;
  temperatureC: number;
  measuredMt: number;
  uncertaintyMt: number;
  replicate: number;
};

export type BenchCase = {
  caseId: string;
  measurement: BenchMeasurement;
  measuredMeanMt: number;
  measuredStdDevMt: number;
  uncertaintyMt: number;
  replicates: number;
};

export type BenchComparison = BenchCase & {
  simulatedMt: number;
  absoluteErrorMt: number;
  percentError: number;
  toleranceMt: number;
  directionMatches: boolean;
  passes: boolean;
};

const COLUMNS = [
  "case_id", "material_id",
  "plate_x_mm", "plate_y_mm", "plate_z_mm", "plate_px_mm", "plate_py_mm", "plate_pz_mm", "plate_rx_deg", "plate_ry_deg", "plate_rz_deg",
  "magnet_x_mm", "magnet_y_mm", "magnet_z_mm", "magnet_px_mm", "magnet_py_mm", "magnet_pz_mm", "magnet_rx_deg", "magnet_ry_deg", "magnet_rz_deg", "magnet_remanence_mt",
  "sensor_px_mm", "sensor_py_mm", "sensor_pz_mm", "sensor_rx_deg", "sensor_ry_deg", "sensor_rz_deg",
  "axis", "temperature_c", "measured_mt", "uncertainty_mt", "replicate",
] as const;

export const BENCH_CSV_HEADER = COLUMNS.join(",");

const splitCsvLine = (line: string) => {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"' && quoted) {
      value += '"';
      index += 1;
    } else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) {
      values.push(value.trim());
      value = "";
    } else value += char;
  }
  values.push(value.trim());
  return values;
};

const finite = (record: Record<string, string>, name: string, row: number) => {
  const value = Number(record[name]);
  if (!Number.isFinite(value)) throw new Error(`Row ${row}: ${name} must be a finite number.`);
  return value;
};

const vector = (record: Record<string, string>, names: [string, string, string], row: number): Vec3 =>
  names.map((name) => finite(record, name, row)) as Vec3;

export const parseBenchCsv = (text: string): BenchMeasurement[] => {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (lines.length < 2) throw new Error("The validation CSV must contain a header and at least one measurement.");
  const headers = splitCsvLine(lines[0]).map((header) => header.toLowerCase());
  const missing = COLUMNS.filter((column) => !headers.includes(column));
  if (missing.length) throw new Error(`Missing CSV columns: ${missing.join(", ")}`);

  return lines.slice(1).map((line, lineIndex) => {
    const values = splitCsvLine(line);
    const record = Object.fromEntries(headers.map((header, index) => [header, values[index] ?? ""]));
    const row = lineIndex + 2;
    const axis = record.axis.toLowerCase();
    if (axis !== "x" && axis !== "y" && axis !== "z") throw new Error(`Row ${row}: axis must be x, y, or z.`);
    if (!record.case_id || !record.material_id) throw new Error(`Row ${row}: case_id and material_id are required.`);
    const measurement: BenchMeasurement = {
      caseId: record.case_id,
      materialId: record.material_id,
      plateDimensions: vector(record, ["plate_x_mm", "plate_y_mm", "plate_z_mm"], row),
      platePosition: vector(record, ["plate_px_mm", "plate_py_mm", "plate_pz_mm"], row),
      plateRotation: vector(record, ["plate_rx_deg", "plate_ry_deg", "plate_rz_deg"], row),
      magnetDimensions: vector(record, ["magnet_x_mm", "magnet_y_mm", "magnet_z_mm"], row),
      magnetPosition: vector(record, ["magnet_px_mm", "magnet_py_mm", "magnet_pz_mm"], row),
      magnetRotation: vector(record, ["magnet_rx_deg", "magnet_ry_deg", "magnet_rz_deg"], row),
      magnetRemanenceMt: finite(record, "magnet_remanence_mt", row),
      sensorPosition: vector(record, ["sensor_px_mm", "sensor_py_mm", "sensor_pz_mm"], row),
      sensorRotation: vector(record, ["sensor_rx_deg", "sensor_ry_deg", "sensor_rz_deg"], row),
      axis,
      temperatureC: finite(record, "temperature_c", row),
      measuredMt: finite(record, "measured_mt", row),
      uncertaintyMt: Math.max(0, finite(record, "uncertainty_mt", row)),
      replicate: Math.round(finite(record, "replicate", row)),
    };
    if (measurement.plateDimensions.some((value) => value <= 0) || measurement.magnetDimensions.some((value) => value <= 0)) {
      throw new Error(`Row ${row}: plate and magnet dimensions must be positive.`);
    }
    return measurement;
  });
};

export const groupBenchMeasurements = (measurements: BenchMeasurement[]): BenchCase[] => {
  const groups = Map.groupBy(measurements, (measurement) => measurement.caseId);
  return Array.from(groups, ([caseId, rows]) => {
    const signature = (row: BenchMeasurement) => JSON.stringify({
      materialId: row.materialId,
      plateDimensions: row.plateDimensions,
      platePosition: row.platePosition,
      plateRotation: row.plateRotation,
      magnetDimensions: row.magnetDimensions,
      magnetPosition: row.magnetPosition,
      magnetRotation: row.magnetRotation,
      magnetRemanenceMt: row.magnetRemanenceMt,
      sensorPosition: row.sensorPosition,
      sensorRotation: row.sensorRotation,
      axis: row.axis,
      temperatureC: row.temperatureC,
    });
    if (rows.some((row) => signature(row) !== signature(rows[0]))) {
      throw new Error(`Case ${caseId}: replicate rows must use identical geometry, material, axis, and temperature.`);
    }
    const mean = rows.reduce((sum, row) => sum + row.measuredMt, 0) / rows.length;
    const variance = rows.length > 1
      ? rows.reduce((sum, row) => sum + (row.measuredMt - mean) ** 2, 0) / (rows.length - 1)
      : 0;
    return {
      caseId,
      measurement: rows[0],
      measuredMeanMt: mean,
      measuredStdDevMt: Math.sqrt(variance),
      uncertaintyMt: Math.max(...rows.map((row) => row.uncertaintyMt)),
      replicates: rows.length,
    };
  });
};

export const compareBenchCase = (benchCase: BenchCase, simulatedMt: number): BenchComparison => {
  const absoluteErrorMt = Math.abs(simulatedMt - benchCase.measuredMeanMt);
  const percentError = Math.abs(benchCase.measuredMeanMt) > 1e-9
    ? absoluteErrorMt / Math.abs(benchCase.measuredMeanMt) * 100
    : absoluteErrorMt === 0 ? 0 : Number.POSITIVE_INFINITY;
  const toleranceMt = Math.max(benchCase.uncertaintyMt, Math.abs(benchCase.measuredMeanMt) * 0.1);
  const directionMatches = Math.abs(benchCase.measuredMeanMt) <= benchCase.uncertaintyMt
    || Math.abs(simulatedMt) <= benchCase.uncertaintyMt
    || Math.sign(simulatedMt) === Math.sign(benchCase.measuredMeanMt);
  return {
    ...benchCase,
    simulatedMt,
    absoluteErrorMt,
    percentError,
    toleranceMt,
    directionMatches,
    passes: absoluteErrorMt <= toleranceMt && directionMatches,
  };
};
