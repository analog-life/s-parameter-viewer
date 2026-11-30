import { t } from "../../i18n";
import { traceId } from "../chart/identity";
import type { ComplexValue, Trace, TracePoint } from "../chart/model";

export interface SingleEndedPortConfig {
  kind: "single";
  port: number;
}

export interface DifferentialPairConfig {
  kind: "pair";
  positive: number;
  negative: number;
}

export type MixedModePortConfig = SingleEndedPortConfig | DifferentialPairConfig;

/** 配置项的顺序同时决定同类逻辑端口的编号。 */
export interface MixedModeConfig {
  ports: readonly MixedModePortConfig[];
}

export type MixedModeKind = "single" | "differential" | "common";

export interface MixedModePort {
  id: string;
  kind: MixedModeKind;
  physicalPorts: readonly number[];
  referenceResistance: number;
}

export interface SingleEndedData {
  portCount: number;
  referenceResistance: number;
  referenceResistances?: readonly number[];
  traces: readonly Trace[];
}

export interface MixedModeData {
  portCount: number;
  singleEndedReferenceResistance: number;
  ports: readonly MixedModePort[];
  pointCount: number;
  traces: Trace[];
}

const SCALE = 1 / Math.sqrt(2);

function zeroMatrix(size: number): number[][] {
  return Array.from({ length: size }, () => Array<number>(size).fill(0));
}

function validatePhysicalPort(port: number, portCount: number, used: Set<number>): void {
  if (!Number.isInteger(port) || port < 1 || port > portCount) {
    throw new Error(t(`物理端口 ${port} 超出 1–${portCount} 的有效范围。`, `Physical port ${port} is outside the range 1–${portCount}.`));
  }
  if (used.has(port)) throw new Error(t(`物理端口 ${port} 被重复配置。`, `Physical port ${port} is configured more than once.`));
  used.add(port);
}

function createLogicalPorts(
  portCount: number,
  referenceResistance: number,
  config: MixedModeConfig,
): { ports: MixedModePort[]; transform: number[][] } {
  if (!Number.isInteger(portCount) || portCount < 1) throw new Error(t("端口数必须是正整数。", "The port count must be a positive integer."));
  if (!Number.isFinite(referenceResistance) || referenceResistance <= 0) {
    throw new Error(t("单端参考阻抗必须是正数。", "The single-ended reference impedance must be positive."));
  }
  if (config.ports.length === 0) throw new Error(t("至少需要配置一个单端端口或差分对。", "Configure at least one single-ended port or differential pair."));

  const used = new Set<number>();
  const singles: SingleEndedPortConfig[] = [];
  const pairs: DifferentialPairConfig[] = [];
  for (const item of config.ports) {
    if (item.kind === "single") {
      validatePhysicalPort(item.port, portCount, used);
      singles.push(item);
    } else {
      if (item.positive === item.negative) throw new Error(t("差分对的正端与负端不能相同。", "The positive and negative sides of a differential pair must use different ports."));
      validatePhysicalPort(item.positive, portCount, used);
      validatePhysicalPort(item.negative, portCount, used);
      pairs.push(item);
    }
  }
  if (used.size !== portCount) {
    const missing = Array.from({ length: portCount }, (_, index) => index + 1).filter((port) => !used.has(port));
    throw new Error(t(`物理端口 ${missing.join("、")} 尚未配置为单端端口或差分对。`, `Assign physical ports ${missing.join(", ")} to single-ended ports or differential pairs.`));
  }

  const ports: MixedModePort[] = [];
  const transform = zeroMatrix(portCount);
  singles.forEach((single, index) => {
    const row = ports.length;
    ports.push({
      id: `SE${index + 1}`,
      kind: "single",
      physicalPorts: [single.port],
      referenceResistance,
    });
    transform[row][single.port - 1] = 1;
  });
  pairs.forEach((pair, index) => {
    const row = ports.length;
    ports.push({
      id: `D${index + 1}`,
      kind: "differential",
      physicalPorts: [pair.positive, pair.negative],
      referenceResistance: referenceResistance * 2,
    });
    transform[row][pair.positive - 1] = SCALE;
    transform[row][pair.negative - 1] = -SCALE;
  });
  pairs.forEach((pair, index) => {
    const row = ports.length;
    ports.push({
      id: `C${index + 1}`,
      kind: "common",
      physicalPorts: [pair.positive, pair.negative],
      referenceResistance: referenceResistance / 2,
    });
    transform[row][pair.positive - 1] = SCALE;
    transform[row][pair.negative - 1] = SCALE;
  });
  return { ports, transform };
}

function portName(port: MixedModePort, english: boolean): string {
  const [positive, negative] = port.physicalPorts;
  if (english) {
    if (port.kind === "single") return `Single-ended port ${port.id} (physical port ${positive})`;
    return `${port.kind === "differential" ? "Differential" : "Common-mode"} port ${port.id} (physical ports ${positive}+/${negative}−)`;
  }
  if (port.kind === "single") return `单端端口 ${port.id}（物理端口 ${positive}）`;
  return `${port.kind === "differential" ? "差模" : "共模"}端口 ${port.id}（物理端口 ${positive}+／${negative}−）`;
}

function traceDescription(output: MixedModePort, input: MixedModePort, english = false): string {
  const destination = portName(output, english);
  if (output.id === input.id) return `${destination}${english ? " reflection coefficient" : "反射系数"}`;
  return `${portName(input, english)} → ${destination}${english ? " transmission coefficient" : "传输系数"}`;
}

function readSourceMatrix(data: SingleEndedData): Trace[] {
  const expectedCount = data.portCount ** 2;
  if (data.traces.length !== expectedCount) {
    throw new Error(t(`单端数据应包含 ${expectedCount} 条 S 参数曲线。`, `Single-ended data must contain ${expectedCount} S-parameter traces.`));
  }
  const byId = new Map(data.traces.map((trace) => [trace.id, trace]));
  if (byId.size !== expectedCount) throw new Error(t("单端数据包含重复的 S 参数曲线编号。", "Single-ended data contains duplicate S-parameter trace IDs."));
  return Array.from({ length: expectedCount }, (_, index) => {
    const row = Math.floor(index / data.portCount) + 1;
    const column = index % data.portCount + 1;
    const id = traceId(row, column);
    const trace = byId.get(id);
    if (!trace) throw new Error(t(`单端数据缺少 S(${row},${column}) 曲线。`, `Single-ended data is missing the S(${row},${column}) trace.`));
    return trace;
  });
}

function validatePoints(source: readonly Trace[]): number {
  const pointCount = source[0].points.length;
  if (pointCount === 0) throw new Error(t("单端数据没有可转换的频点。", "Single-ended data contains no frequencies to convert."));
  for (const trace of source) {
    if (trace.points.length !== pointCount) throw new Error(t(`曲线 ${trace.id} 的频点数量与其他曲线不一致。`, `Trace ${trace.id} has a different number of frequency points.`));
    trace.points.forEach((point, index) => {
      if (!Number.isFinite(point.frequency) || point.frequency < 0) {
        throw new Error(t(`曲线 ${trace.id} 包含无效频率。`, `Trace ${trace.id} contains an invalid frequency.`));
      }
      if (!Number.isFinite(point.real) || !Number.isFinite(point.imag)) {
        throw new Error(t(`曲线 ${trace.id} 包含无效复数数值。`, `Trace ${trace.id} contains an invalid complex value.`));
      }
      if (point.frequency !== source[0].points[index].frequency) {
        throw new Error(t(`曲线 ${trace.id} 的频点与其他曲线不一致。`, `Trace ${trace.id} uses different frequency points.`));
      }
    });
  }
  return pointCount;
}

function addScaled(target: ComplexValue, source: ComplexValue, scale: number): void {
  target.real += source.real * scale;
  target.imag += source.imag * scale;
}

/**
 * 将完整单端 S 矩阵转换为单端／差模／共模混合矩阵。
 * 适用于所有物理端口使用相同实数参考阻抗的功率波归一化；输入数据不会被修改。
 */
export function transformToMixedMode(data: SingleEndedData, config: MixedModeConfig): MixedModeData {
  if (data.referenceResistances?.some((value) => value !== data.referenceResistance)) {
    throw new Error(t("混合模转换需要各端口使用相同的参考阻抗。", "Mixed-mode conversion requires the same reference resistance on all ports."));
  }
  const source = readSourceMatrix(data);
  const pointCount = validatePoints(source);
  const { ports, transform } = createLogicalPorts(data.portCount, data.referenceResistance, config);
  const size = ports.length;
  const traces: Trace[] = ports.flatMap((output) => ports.map((input) => ({
    id: `S_${output.id}_${input.id}`,
    label: `S(${output.id}←${input.id})`,
    description: traceDescription(output, input),
    descriptionEn: traceDescription(output, input, true),
    points: [],
  })));

  for (let pointIndex = 0; pointIndex < pointCount; pointIndex++) {
    const single = source.map((trace) => trace.points[pointIndex]);
    const temporary: ComplexValue[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ real: 0, imag: 0 })),
    );
    const mixed: ComplexValue[][] = Array.from({ length: size }, () =>
      Array.from({ length: size }, () => ({ real: 0, imag: 0 })),
    );

    // temporary = M × S；只遍历 M 中的非零系数。
    for (let row = 0; row < size; row++) {
      for (let physicalRow = 0; physicalRow < size; physicalRow++) {
        const scale = transform[row][physicalRow];
        if (scale === 0) continue;
        for (let column = 0; column < size; column++) {
          addScaled(temporary[row][column], single[physicalRow * size + column], scale);
        }
      }
    }
    // mixed = temporary × Mᵀ。
    for (let row = 0; row < size; row++) {
      for (let column = 0; column < size; column++) {
        for (let physicalColumn = 0; physicalColumn < size; physicalColumn++) {
          const scale = transform[column][physicalColumn];
          if (scale !== 0) addScaled(mixed[row][column], temporary[row][physicalColumn], scale);
        }
        const value = mixed[row][column];
        if (!Number.isFinite(value.real) || !Number.isFinite(value.imag)) {
          throw new Error(t("混合模转换结果超出有效数字范围。", "The mixed-mode result is out of numeric range."));
        }
        const point: TracePoint = {
          frequency: single[0].frequency,
          real: value.real,
          imag: value.imag,
        };
        traces[row * size + column].points.push(point);
      }
    }
  }

  return {
    portCount: size,
    singleEndedReferenceResistance: data.referenceResistance,
    ports,
    pointCount,
    traces,
  };
}
