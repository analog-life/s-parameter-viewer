/** 参数编号由输入文件的端口数决定，例如 S11、S23、S41。 */
export type TraceId = string;
export type TraceQuantity = "db" | "real" | "imag" | "magnitude" | "phase";

export interface TracePoint {
  frequency: number;
  real: number;
  imag: number;
}

export interface ComplexValue {
  real: number;
  imag: number;
}

export interface Trace {
  id: TraceId;
  label: string;
  description: string;
  points: TracePoint[];
}

export interface ChartViewport {
  minFrequency: number;
  maxFrequency: number;
  minDb: number;
  maxDb: number;
}

export const DEFAULT_VIEWPORT: Readonly<ChartViewport> = {
  minFrequency: 1e6,
  maxFrequency: 2e9,
  minDb: -50,
  maxDb: 2,
};

export type XYQuantity = "db" | "complex" | "magnitude";

/** 根据当前曲线和显示量生成视口，并为单频点、恒定值保留可显示范围。 */
export function createViewport(
  traces: readonly Trace[],
  quantity: XYQuantity = "db",
): ChartViewport {
  let minFrequency = Infinity;
  let maxFrequency = -Infinity;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const trace of traces) {
    for (const point of trace.points) {
      minFrequency = Math.min(minFrequency, point.frequency);
      maxFrequency = Math.max(maxFrequency, point.frequency);
      const magnitude = Math.hypot(point.real, point.imag);
      const values = quantity === "complex"
        ? [point.real, point.imag]
        : [quantity === "db" ? 20 * Math.log10(Math.max(magnitude, 1e-12)) : magnitude];
      for (const value of values) {
        minValue = Math.min(minValue, value);
        maxValue = Math.max(maxValue, value);
      }
    }
  }
  if (!Number.isFinite(minFrequency) || !Number.isFinite(minValue)) return { ...DEFAULT_VIEWPORT };
  if (minFrequency === maxFrequency) {
    minFrequency /= Math.sqrt(10);
    maxFrequency *= Math.sqrt(10);
  }
  const span = maxValue - minValue;
  const padding = quantity === "db"
    ? Math.max(2, span * 0.08)
    : span > 0
      ? span * 0.08
      : maxValue === 0
        ? 0.1
        : Math.max(Math.abs(maxValue) * 0.1, 1e-9);
  const paddedMin = minValue - padding;
  return {
    minFrequency,
    maxFrequency,
    minDb: quantity === "magnitude" ? Math.max(0, paddedMin) : paddedMin,
    maxDb: maxValue + padding,
  };
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

function zoomLogRange(
  min: number,
  max: number,
  factor: number,
  originalMin: number,
  originalMax: number,
): [number, number] {
  const logMin = Math.log10(min);
  const logMax = Math.log10(max);
  const originalSpan = Math.log10(originalMax) - Math.log10(originalMin);
  const span = clamp((logMax - logMin) * factor, originalSpan / 1000, originalSpan);
  const center = (logMin + logMax) / 2;
  const centeredMin = center - span / 2;
  const originalLogMin = Math.log10(originalMin);
  const originalLogMax = Math.log10(originalMax);
  const nextMin = clamp(centeredMin, originalLogMin, originalLogMax - span);
  return [10 ** nextMin, 10 ** (nextMin + span)];
}

function zoomLinearRange(
  min: number,
  max: number,
  factor: number,
  originalMin: number,
  originalMax: number,
): [number, number] {
  const originalSpan = originalMax - originalMin;
  const span = clamp((max - min) * factor, originalSpan / 1000, originalSpan);
  const center = (min + max) / 2;
  const nextMin = clamp(center - span / 2, originalMin, originalMax - span);
  return [nextMin, nextMin + span];
}

export function zoomViewport(
  viewport: ChartViewport,
  factor: number,
  bounds: Readonly<ChartViewport> = DEFAULT_VIEWPORT,
): ChartViewport {
  const [minFrequency, maxFrequency] = zoomLogRange(
    viewport.minFrequency,
    viewport.maxFrequency,
    factor,
    bounds.minFrequency,
    bounds.maxFrequency,
  );
  const [minDb, maxDb] = zoomLinearRange(
    viewport.minDb,
    viewport.maxDb,
    factor,
    bounds.minDb,
    bounds.maxDb,
  );
  return { minFrequency, maxFrequency, minDb, maxDb };
}

export function formatFrequency(frequency: number): string {
  const format = (value: number): string =>
    value >= 100 ? value.toFixed(0) : value >= 10 ? value.toFixed(1) : value.toFixed(2);

  if (frequency >= 1e9) return `${format(frequency / 1e9)} GHz`;
  if (frequency >= 1e6) return `${format(frequency / 1e6)} MHz`;
  if (frequency >= 1e3) return `${format(frequency / 1e3)} kHz`;
  return `${format(frequency)} Hz`;
}

export function quantityValue(point: ComplexValue, quantity: TraceQuantity): number {
  const magnitude = Math.hypot(point.real, point.imag);
  switch (quantity) {
    case "db":
      return 20 * Math.log10(Math.max(magnitude, 1e-12));
    case "real":
      return point.real;
    case "imag":
      return point.imag;
    case "magnitude":
      return magnitude;
    case "phase":
      return Math.atan2(point.imag, point.real) * 180 / Math.PI;
  }
}

export function complexAtFrequency(trace: Trace, frequency: number): ComplexValue {
  const points = trace.points;
  if (points.length === 0) return { real: Number.NaN, imag: Number.NaN };
  if (frequency <= points[0].frequency) return { real: points[0].real, imag: points[0].imag };
  const last = points[points.length - 1];
  if (frequency >= last.frequency) return { real: last.real, imag: last.imag };

  let low = 0;
  let high = points.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (points[middle].frequency <= frequency) low = middle;
    else high = middle;
  }

  const left = points[low];
  const right = points[high];
  const ratio =
    (Math.log10(frequency) - Math.log10(left.frequency)) /
    (Math.log10(right.frequency) - Math.log10(left.frequency));
  return {
    real: left.real + (right.real - left.real) * ratio,
    imag: left.imag + (right.imag - left.imag) * ratio,
  };
}

export function valueAtFrequency(
  trace: Trace,
  frequency: number,
  quantity: TraceQuantity = "db",
): number {
  return quantityValue(complexAtFrequency(trace, frequency), quantity);
}
