import { t } from "../../i18n";
import { traceId, traceLabel } from "../chart/identity";
import type { Trace } from "../chart/model";
import { portCountFromFileName } from "./fileName";
import { readStructuredTouchstone, type MatrixFormat } from "./structured";
import { NUMBER, lineError, readNumbers, readSourceLines, type NumericToken, type SourceLine } from "./syntax";

export const MAX_PORT_COUNT = 16;

export type TouchstoneFormat = "MA" | "DB" | "RI";
export type FrequencyUnit = "Hz" | "kHz" | "MHz" | "GHz";

export interface TouchstoneData {
  portCount: number;
  referenceResistance: number;
  referenceResistances?: number[];
  mixedModePorts?: string[];
  frequencyUnit: FrequencyUnit;
  format: TouchstoneFormat;
  pointCount: number;
  traces: Trace[];
}

const FREQUENCY_SCALE: Record<FrequencyUnit, number> = {
  Hz: 1,
  kHz: 1e3,
  MHz: 1e6,
  GHz: 1e9,
};

function parameterDescription(row: number, column: number): string {
  return row === column
    ? `端口 ${row} 反射系数`
    : `端口 ${column} → 端口 ${row} 传输系数`;
}

function complexValue(format: TouchstoneFormat, first: number, second: number) {
  if (format === "RI") return { real: first, imag: second };
  const magnitude = format === "DB" ? 10 ** (first / 20) : first;
  const angle = second * Math.PI / 180;
  return {
    real: magnitude * Math.cos(angle),
    imag: magnitude * Math.sin(angle),
  };
}

function supportedPortCount(portCount: number): number {
  if (portCount > MAX_PORT_COUNT) {
    throw new Error(t(`当前文件为 ${portCount} 端口，本阅读器最多支持 ${MAX_PORT_COUNT} 端口。`, `This file has ${portCount} ports. The viewer supports up to ${MAX_PORT_COUNT}.`));
  }
  return portCount;
}

function readOptions(option?: SourceLine) {
  let frequencyUnit: FrequencyUnit = "GHz";
  let format: TouchstoneFormat = "MA";
  let references = [50];
  if (!option) return { frequencyUnit, format, references };
  const tokens = option.text.slice(1).trim().toUpperCase().split(/\s+/).filter(Boolean);
  const units = { HZ: "Hz", KHZ: "kHz", MHZ: "MHz", GHZ: "GHz" } as const;
  const seen = new Set<string>();
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    const unit = Object.hasOwn(units, token) ? units[token as keyof typeof units] : undefined;
    const kind = unit ? "unit" : ["MA", "DB", "RI"].includes(token) ? "format" : token;
    if (seen.has(kind)) throw lineError(option.line, `选项“${token}”重复。`, `Duplicate option “${token}”.`);
    seen.add(kind);
    if (unit) frequencyUnit = unit;
    else if (kind === "format") format = token as TouchstoneFormat;
    else if (token === "R") {
      references = [];
      while (NUMBER.test(tokens[index + 1] ?? "")) {
        references.push(Number(tokens[++index]));
      }
      if (!references.length || references.some((value) => !Number.isFinite(value) || value <= 0)) {
        throw lineError(option.line, "R 后必须是正数参考阻抗。", "R must be followed by positive reference resistances.");
      }
    } else if (["Y", "Z", "G", "H"].includes(token)) {
      throw lineError(option.line, `此文件包含 ${token} 参数，本阅读器仅支持 S 参数。`,
        `This file contains ${token}-parameters. The viewer supports S-parameters.`);
    } else if (token !== "S") {
      throw lineError(option.line, `无法识别选项“${token}”。`, `Unknown option “${token}”.`);
    }
  }
  return { frequencyUnit, format, references };
}

function readLegacyOptions(lines: readonly SourceLine[]): SourceLine | undefined {
  const option = lines[0]?.text.startsWith("#") ? lines[0] : undefined;
  for (const source of lines.slice(option ? 1 : 0)) {
    if (source.text.startsWith("#")) {
      if (option && source === lines[1]) throw lineError(source.line, "选项行只能出现一次。", "Only one option line is allowed.");
      throw lineError(source.line, "选项行必须位于数据之前。", "Put the option line before the data.");
    }
  }
  return option;
}

// In legacy Touchstone, the frequency starts a line with an odd number of
// values (frequency plus pairs). Continuation lines contain pairs only.
function inferPortCount(numbers: readonly NumericToken[]): number {
  let firstBlockEnd = 0;
  for (let start = 0; start < numbers.length;) {
    let end = start + 1;
    while (end < numbers.length && numbers[end].line === numbers[start].line) end++;
    if ((end - start) % 2 === 1) {
      if (start !== 0) {
        firstBlockEnd = start;
        break;
      }
    } else if (start === 0) {
      throw lineError(numbers[0].line, "每个频点必须从频率和成对的 S 参数开始。",
        "Each frequency record must start with a frequency and contain paired S-parameter values.");
    }
    start = end;
  }
  const pairs = ((firstBlockEnd || numbers.length) - 1) / 2;
  const portCount = Math.sqrt(pairs);
  if (!Number.isSafeInteger(portCount) || portCount < 1) {
    throw lineError(numbers[0].line, `无法确定端口数。首个频点的 ${pairs} 对数值无法组成完整的 N × N 矩阵。`,
      `Cannot determine the port count. The first frequency has ${pairs} value pairs, which do not form a full N × N matrix.`);
  }
  return supportedPortCount(portCount);
}

function lineStart(numbers: readonly NumericToken[], offset: number): boolean {
  return offset === 0 || numbers[offset].line !== numbers[offset - 1].line;
}

function validateLegacyBoundaries(numbers: readonly NumericToken[], recordSize: number): void {
  for (let start = 0; start < numbers.length;) {
    let end = start + 1;
    while (end < numbers.length && !lineStart(numbers, end)) end++;
    const startsRecord = (end - start) % 2 === 1;
    if (startsRecord !== (start % recordSize === 0) || end - start > recordSize - start % recordSize) {
      throw lineError(numbers[start].line, "频点记录的矩阵大小不一致，请检查数据和换行。",
        "Frequency records have inconsistent matrix sizes. Check the data and line breaks.");
    }
    start = end;
  }
}

function validateNoise(numbers: readonly NumericToken[], pointCount: number, lastNetworkFrequency: number, unit: FrequencyUnit): void {
  if (numbers.length !== pointCount * 5 || pointCount < 1) {
    throw new Error(t("噪声段的数据数量与频点数不符。", "The noise data size does not match its frequency count."));
  }
  let previous = -1;
  for (let offset = 0; offset < numbers.length; offset += 5) {
    const frequency = numbers[offset].value * FREQUENCY_SCALE[unit];
    if (!Number.isFinite(frequency) || frequency <= previous || !lineStart(numbers, offset)
      || (offset === 0 && frequency > lastNetworkFrequency)) {
      throw lineError(numbers[offset].line, "噪声频率或记录位置无效。", "Invalid noise frequency or record boundary.");
    }
    previous = frequency;
  }
}

function splitLegacyNoise(numbers: NumericToken[], portCount: number, unit: FrequencyUnit): NumericToken[] {
  if (portCount !== 2) return numbers;
  for (let offset = 9; offset < numbers.length; offset += 9) {
    if (!lineStart(numbers, offset) || numbers[offset].value > numbers[offset - 9].value) continue;
    const noise = numbers.slice(offset);
    if (noise.length % 5 !== 0 || !noise.every((_, index) => index % 5 !== 0 || lineStart(noise, index))) break;
    validateNoise(noise, noise.length / 5, numbers[offset - 9].value * FREQUENCY_SCALE[unit], unit);
    return numbers.slice(0, offset);
  }
  return numbers;
}

function matrixIndices(portCount: number, matrix: MatrixFormat, transposeTwoPort: boolean): number[] {
  if (matrix === "full" && portCount === 2 && transposeTwoPort) return [0, 2, 1, 3];
  const indices: number[] = [];
  for (let row = 0; row < portCount; row++) {
    for (let column = 0; column < portCount; column++) {
      if ((matrix === "lower" && column > row) || (matrix === "upper" && column < row)) continue;
      indices.push(row * portCount + column);
    }
  }
  return indices;
}

function createTraces(portCount: number, mixedModePorts?: readonly string[]): Trace[] {
  return Array.from({ length: portCount ** 2 }, (_, index) => {
    const row = Math.floor(index / portCount) + 1;
    const column = index % portCount + 1;
    const output = mixedModePorts?.[row - 1];
    const input = mixedModePorts?.[column - 1];
    const label = output && input ? `S(${output}←${input})` : traceLabel(row, column);
    const description = output && input ? `混合模端口 ${input} → ${output}` : parameterDescription(row, column);
    const descriptionEn = output && input ? `Mixed-mode ports ${input} → ${output}`
      : row === column ? `Port ${row} reflection coefficient` : `Port ${column} → port ${row} transmission coefficient`;
    return { id: traceId(row, column), label, description, descriptionEn, points: [] };
  });
}

/** Read S-parameter matrices from numbered or generic Touchstone files. */
export function parseTouchstone(fileName: string, source: string): TouchstoneData {
  const namePortCount = portCountFromFileName(fileName);
  if (namePortCount === null && !/\.(snp|ts)$/i.test(fileName.trim())) {
    throw new Error(t("请选择 .s1p 至 .s16p、.snp 或 .ts 格式的 Touchstone S 参数文件。",
      "Choose a Touchstone S-parameter file (.s1p to .s16p, .snp or .ts)."));
  }
  if (namePortCount !== null) supportedPortCount(namePortCount);
  const lines = readSourceLines(source);
  const structured = lines.some(({ text }) => text.startsWith("[")) ? readStructuredTouchstone(lines) : undefined;
  if (structured) {
    supportedPortCount(structured.portCount);
    if (namePortCount !== null && structured.portCount !== namePortCount) {
      throw new Error(t(`文件名标明 ${namePortCount} 端口，但 [Number of Ports] 声明 ${structured.portCount} 端口。`,
        `The extension specifies ${namePortCount} ports, but [Number of Ports] declares ${structured.portCount}.`));
    }
  }
  const option = structured?.option ?? readLegacyOptions(lines);
  const { frequencyUnit, format, references: optionReferences } = readOptions(option);
  const rawNumbers = readNumbers(structured?.network ?? lines.slice(option ? 1 : 0));
  if (rawNumbers.length === 0) throw new Error(t("文件中没有 S 参数频点数据。", "The file contains no S-parameter data."));
  const portCount = structured?.portCount ?? namePortCount ?? inferPortCount(rawNumbers);
  if ((structured && optionReferences.length !== 1) || (optionReferences.length !== 1 && optionReferences.length !== portCount)) {
    throw lineError(option!.line, "选项行参考阻抗数量与端口数或文件版本不符。",
      "The option line reference count does not match the port count or file version.");
  }
  const references = structured?.references ?? optionReferences;
  const matrix = structured?.matrix ?? "full";
  const indices = matrixIndices(portCount, matrix, !structured || structured.twoPortOrder === "21_12");
  const numbers = structured ? rawNumbers : splitLegacyNoise(rawNumbers, portCount, frequencyUnit);
  const recordSize = 1 + 2 * indices.length;
  if (numbers.length % recordSize !== 0) {
    throw new Error(t(`S 参数数据不完整：${portCount} 端口文件的每个频点应包含 ${recordSize} 个数字。`, `Incomplete S-parameter data. A ${portCount}-port file needs ${recordSize} numbers per frequency.`));
  }
  if (!structured && namePortCount === null) validateLegacyBoundaries(numbers, recordSize);
  const pointCount = numbers.length / recordSize;
  if (structured && pointCount !== structured.pointCount) {
    throw new Error(t(`[Number of Frequencies] 声明 ${structured.pointCount} 个频点，但实际有 ${pointCount} 个。`,
      `[Number of Frequencies] declares ${structured.pointCount} points, but the file contains ${pointCount}.`));
  }
  const traces = createTraces(portCount, structured?.mixedModePorts);
  let previousFrequency = -1;
  for (let offset = 0; offset < numbers.length; offset += recordSize) {
    const frequencyToken = numbers[offset];
    const frequency = frequencyToken.value * FREQUENCY_SCALE[frequencyUnit];
    if (!Number.isFinite(frequency) || frequency < 0) {
      throw lineError(frequencyToken.line, "频率必须是非负有限数值。", "Frequency must be finite and non-negative.");
    }
    if (frequency <= previousFrequency) {
      throw lineError(frequencyToken.line, "频率必须按升序排列，且不能重复。", "Frequencies must be strictly increasing.");
    }
    if (structured && !lineStart(numbers, offset)) {
      throw lineError(frequencyToken.line, "每个频点必须从新的一行开始，请检查矩阵长度。", "Each frequency must start on a new line. Check the matrix length.");
    }
    previousFrequency = frequency;

    for (let index = 0; index < indices.length; index++) {
      const first = numbers[offset + 1 + index * 2];
      const second = numbers[offset + 2 + index * 2].value;
      if (format === "MA" && first.value < 0) {
        throw lineError(first.line, "MA 数据的幅值不能为负。", "Magnitude must be non-negative in MA data.");
      }
      const value = complexValue(format, first.value, second);
      if (!Number.isFinite(value.real) || !Number.isFinite(value.imag)) {
        throw lineError(first.line, "参数转换结果超出有效数字范围。", "Converted value is out of numeric range.");
      }
      const traceIndex = indices[index];
      const point = { frequency, ...value };
      traces[traceIndex].points.push(point);
      if (matrix !== "full") {
        const reflected = (traceIndex % portCount) * portCount + Math.floor(traceIndex / portCount);
        if (reflected !== traceIndex) traces[reflected].points.push({ ...point });
      }
    }
  }
  if (structured?.noiseCount) validateNoise(readNumbers(structured.noise), structured.noiseCount, previousFrequency, frequencyUnit);
  return {
    portCount,
    referenceResistance: references[0],
    referenceResistances: references.length > 1 ? references : undefined,
    mixedModePorts: structured?.mixedModePorts,
    frequencyUnit,
    format,
    pointCount,
    traces,
  };
}
