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
  descriptionEn?: string;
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
  positiveFrequenciesOnly = false,
): ChartViewport {
  let minFrequency = Infinity;
  let maxFrequency = -Infinity;
  let minValue = Infinity;
  let maxValue = -Infinity;
  for (const trace of traces) {
    for (const point of trace.points) {
      if (positiveFrequenciesOnly && point.frequency === 0) continue;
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
    maxFrequency = maxFrequency === 0 ? 1 : maxFrequency * Math.sqrt(10);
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

function zoomSpan(currentSpan: number, factor: number, minimumSpan: number): number {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return currentSpan;
  if (factor < 1) return Math.min(currentSpan, Math.max(currentSpan * factor, minimumSpan));
  return currentSpan * factor;
}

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
  const currentSpan = logMax - logMin;
  const minimumSpan = originalSpan / 1000;
  if (factor < 1 && currentSpan <= minimumSpan) return [min, max];
  const span = zoomSpan(currentSpan, factor, minimumSpan);
  const center = (logMin + logMax) / 2;
  const nextMin = center - span / 2;
  return [10 ** nextMin, 10 ** (nextMin + span)];
}

function zoomLinearRange(
  min: number,
  max: number,
  factor: number,
  originalMin: number,
  originalMax: number,
  minimum = -Infinity,
): [number, number] {
  const originalSpan = originalMax - originalMin;
  const span = zoomSpan(max - min, factor, originalSpan / 1000);
  const center = (min + max) / 2;
  const nextMin = Math.max(minimum, center - span / 2);
  return [nextMin, nextMin + span];
}

export function zoomViewport(
  viewport: ChartViewport,
  factor: number,
  bounds: Readonly<ChartViewport> = DEFAULT_VIEWPORT,
  logFrequency = true,
): ChartViewport {
  const [minFrequency, maxFrequency] = logFrequency
    ? zoomLogRange(
      viewport.minFrequency,
      viewport.maxFrequency,
      factor,
      bounds.minFrequency,
      bounds.maxFrequency,
    )
    : zoomLinearRange(
      viewport.minFrequency,
      viewport.maxFrequency,
      factor,
      bounds.minFrequency,
      bounds.maxFrequency,
      0,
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

/** LogdB 横轴使用不带 Hz 的工程标号，例如 10、100、1k、10M、1G、1T。 */
export function formatLogFrequency(frequency: number): string {
  const prefixes = ["p", "n", "u", "m", "", "k", "M", "G", "T"];
  const group = Math.floor(Math.log10(frequency) / 3);
  if (group < -4 || group > 4) return Number(frequency.toExponential(6)).toExponential();
  const scaled = frequency / 10 ** (group * 3);
  return `${Number(scaled.toPrecision(12))}${prefixes[group + 4]}`;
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

function interpolateFrequency(left: number, right: number, position: number): number {
  if (position === 0) return left;
  if (position === 1) return right;
  if (left === 0) return right * position;
  return Math.exp(Math.log(left) * (1 - position) + Math.log(right) * position);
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
  const ratio = left.frequency === 0 ? frequency / right.frequency
    : (Math.log10(frequency) - Math.log10(left.frequency)) /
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

export interface XYCurveSample {
  frequency: number;
  value: number;
}

/**
 * 与 XY 绘图使用同一组采样：先把每个频点转换为显示量，对数频率轴跳过 0 Hz。
 * 标记、标尺和命中检测都应基于这些采样和可见折线，而不是再次插值复数。
 */
export function xyCurveSamples(
  trace: Trace,
  quantity: TraceQuantity,
  logFrequency = false,
): XYCurveSample[] {
  const points = logFrequency && trace.points[0]?.frequency === 0 ? trace.points.slice(1) : trace.points;
  return points.map((point) => ({ frequency: point.frequency, value: quantityValue(point, quantity) }));
}

function frequencyPosition(left: number, right: number, frequency: number, logFrequency: boolean): number {
  if (logFrequency) {
    return (Math.log10(frequency) - Math.log10(left)) / (Math.log10(right) - Math.log10(left));
  }
  return (frequency - left) / (right - left);
}

/** 沿 XY 图实际绘制的相邻采样连线读取显示量，端点外与绘图一样钳制。 */
export function xyValueAtFrequency(
  trace: Trace,
  frequency: number,
  quantity: TraceQuantity,
  logFrequency = false,
): number {
  const samples = xyCurveSamples(trace, quantity, logFrequency);
  if (samples.length === 0) return Number.NaN;
  if (frequency <= samples[0].frequency) return samples[0].value;
  const last = samples[samples.length - 1];
  if (frequency >= last.frequency) return last.value;

  let low = 0;
  let high = samples.length - 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (samples[middle].frequency <= frequency) low = middle;
    else high = middle;
  }
  const left = samples[low];
  const right = samples[high];
  return left.value
    + (right.value - left.value) * frequencyPosition(left.frequency, right.frequency, frequency, logFrequency);
}

function interpolateAxisFrequency(
  left: number,
  right: number,
  position: number,
  logFrequency: boolean,
): number {
  if (position === 0) return left;
  if (position === 1) return right;
  if (logFrequency) return Math.exp(Math.log(left) + Math.log(right / left) * position);
  return left + (right - left) * position;
}

/** 在当前频率范围内沿可见 XY 折线寻找等值点；频率轴设置决定交点位置。 */
export function nearestXyFrequencyForValue(
  trace: Trace,
  quantity: TraceQuantity,
  target: number,
  referenceFrequency: number,
  minimumFrequency = trace.points[0]?.frequency ?? 0,
  maximumFrequency = trace.points.at(-1)?.frequency ?? 0,
  logFrequency = false,
): ValueSearchResult {
  const samples = xyCurveSamples(trace, quantity, logFrequency);
  if (samples.length === 0 || !Number.isFinite(target)) {
    return { frequency: minimumFrequency, matched: false };
  }
  const minimum = Math.max(minimumFrequency, samples[0].frequency);
  const maximum = Math.min(maximumFrequency, samples[samples.length - 1].frequency);
  if (minimum > maximum) return { frequency: minimumFrequency, matched: false };

  const candidates: number[] = [];
  const tolerance = Math.max(1, Math.abs(target)) * 1e-7;
  const addCandidate = (frequency: number): void => {
    const value = xyValueAtFrequency(trace, frequency, quantity, logFrequency);
    if (Math.abs(value - target) <= tolerance) candidates.push(frequency);
  };

  for (const sample of samples) {
    if (sample.frequency >= minimum && sample.frequency <= maximum
      && Math.abs(sample.value - target) <= tolerance) {
      candidates.push(sample.frequency);
    }
  }
  addCandidate(minimum);
  addCandidate(maximum);

  for (let index = 0; index < samples.length - 1; index += 1) {
    const left = samples[index];
    const right = samples[index + 1];
    if (right.frequency < minimum || left.frequency > maximum) continue;
    const leftDelta = left.value - target;
    const rightDelta = right.value - target;
    if (!(Math.sign(leftDelta) === -Math.sign(rightDelta))) continue;
    const frequency = interpolateAxisFrequency(
      left.frequency,
      right.frequency,
      leftDelta / (leftDelta - rightDelta),
      logFrequency,
    );
    if (frequency >= minimum && frequency <= maximum) candidates.push(frequency);
  }

  if (candidates.length === 0) return { frequency: minimum, matched: false };
  candidates.sort((a, b) => Math.abs(a - referenceFrequency) - Math.abs(b - referenceFrequency));
  return { frequency: candidates[0], matched: true };
}

/** Project onto the part of the complex trace visible inside the unit circle. */
export function nearestComplexFrequency(
  trace: Trace,
  target: ComplexValue,
  maximumDistance: number,
): { frequency: number; distance: number } | null {
  let nearest: { frequency: number; distance: number } | null = null;
  for (let index = 0; index < trace.points.length; index++) {
    const start = trace.points[index];
    const end = trace.points[index + 1] ?? start;
    const realDelta = end.real - start.real;
    const imagDelta = end.imag - start.imag;
    const lengthSquared = realDelta ** 2 + imagDelta ** 2;
    if (!Number.isFinite(lengthSquared)) continue;
    let position = 0;
    if (lengthSquared > 0) {
      const originProjection = -(start.real * realDelta + start.imag * imagDelta) / lengthSquared;
      const distanceFromOrigin = (start.real * imagDelta - start.imag * realDelta) / Math.sqrt(lengthSquared);
      const halfChord = Math.sqrt((1 - distanceFromOrigin ** 2) / lengthSquared);
      const minimum = Math.max(0, originProjection - halfChord);
      const maximum = Math.min(1, originProjection + halfChord);
      if (!Number.isFinite(minimum) || minimum > maximum) continue;
      const projection = ((target.real - start.real) * realDelta + (target.imag - start.imag) * imagDelta) / lengthSquared;
      position = Math.max(minimum, Math.min(maximum, projection));
    } else if (Math.hypot(start.real, start.imag) > 1) {
      continue;
    }
    const distance = Math.hypot(
      start.real + position * realDelta - target.real,
      start.imag + position * imagDelta - target.imag,
    );
    if (distance > maximumDistance || (nearest && distance >= nearest.distance)) continue;
    const frequency = interpolateFrequency(start.frequency, end.frequency, position);
    nearest = { frequency, distance };
  }
  return nearest;
}

export interface ValueSearchResult {
  frequency: number;
  matched: boolean;
}

/** 在当前频率范围内寻找距参考频率最近的等值点；没有交点时返回左端点。 */
export function nearestFrequencyForValue(
  trace: Trace,
  quantity: TraceQuantity,
  target: number,
  referenceFrequency: number,
  minimumFrequency = trace.points[0]?.frequency ?? 0,
  maximumFrequency = trace.points.at(-1)?.frequency ?? 0,
): ValueSearchResult {
  if (trace.points.length === 0 || !Number.isFinite(target)) {
    return { frequency: minimumFrequency, matched: false };
  }
  const minimum = Math.max(minimumFrequency, trace.points[0].frequency);
  const maximum = Math.min(maximumFrequency, trace.points[trace.points.length - 1].frequency);
  if (minimum > maximum) return { frequency: minimumFrequency, matched: false };

  const frequencies = new Set<number>([minimum, maximum]);
  for (const point of trace.points) {
    if (point.frequency >= minimum && point.frequency <= maximum) frequencies.add(point.frequency);
  }
  const samples = [...frequencies].sort((a, b) => a - b);
  const candidates: number[] = [];
  const tolerance = Math.max(1, Math.abs(target)) * 1e-7;
  const addCandidate = (frequency: number): void => {
    if (Math.abs(valueAtFrequency(trace, frequency, quantity) - target) <= tolerance) {
      candidates.push(frequency);
    }
  };

  for (let index = 0; index < samples.length - 1; index += 1) {
    const left = samples[index];
    const right = samples[index + 1];
    // 细分可发现两个原始采样点之间先升后降等产生的额外交点。
    for (let subdivision = 0; subdivision < 8; subdivision += 1) {
      const a = interpolateFrequency(left, right, subdivision / 8);
      const b = interpolateFrequency(left, right, (subdivision + 1) / 8);
      const fa = valueAtFrequency(trace, a, quantity) - target;
      const fb = valueAtFrequency(trace, b, quantity) - target;
      if (Math.abs(fa) <= tolerance) addCandidate(a);
      if (fa * fb >= 0) continue;
      let low = a;
      let high = b;
      let lowValue = fa;
      for (let iteration = 0; iteration < 48; iteration += 1) {
        const middle = interpolateFrequency(low, high, 0.5);
        const middleValue = valueAtFrequency(trace, middle, quantity) - target;
        if (Math.sign(middleValue) === Math.sign(lowValue)) {
          low = middle;
          lowValue = middleValue;
        } else {
          high = middle;
        }
      }
      addCandidate(interpolateFrequency(low, high, 0.5));
    }
  }
  addCandidate(minimum);
  addCandidate(maximum);
  if (candidates.length === 0) return { frequency: minimum, matched: false };
  candidates.sort((a, b) => Math.abs(a - referenceFrequency) - Math.abs(b - referenceFrequency));
  return { frequency: candidates[0], matched: true };
}
