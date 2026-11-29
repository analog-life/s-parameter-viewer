import { traceId, traceLabel } from "../chart/identity";
import type { Trace, TracePoint } from "../chart/model";
import { portCountFromFileName } from "./fileName";

export const MAX_PORT_COUNT = 16;

export type TouchstoneFormat = "MA" | "DB" | "RI";
export type FrequencyUnit = "Hz" | "kHz" | "MHz" | "GHz";

export interface TouchstoneData {
  portCount: number;
  referenceResistance: number;
  frequencyUnit: FrequencyUnit;
  format: TouchstoneFormat;
  pointCount: number;
  traces: Trace[];
}

interface NumericToken {
  value: number;
  line: number;
}

const FREQUENCY_SCALE: Record<FrequencyUnit, number> = {
  Hz: 1,
  kHz: 1e3,
  MHz: 1e6,
  GHz: 1e9,
};

const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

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

/**
 * 解析 Touchstone 1.x 的完整单端 S 参数矩阵。
 * 支持数字扩展名 .s1p–.s16p，以及 RI、MA、DB 三种数据格式。
 */
export function parseTouchstone(fileName: string, source: string): TouchstoneData {
  const portCount = portCountFromFileName(fileName);
  if (portCount === null) {
    if (/\.(snp|ts)$/i.test(fileName.trim())) {
      throw new Error("通用 .snp／.ts 扩展名无法确定端口数，请使用 .s1p 至 .s16p 数字扩展名。");
    }
    throw new Error("请选择扩展名为 .s1p 至 .s16p 的 Touchstone 文件。");
  }
  if (portCount > MAX_PORT_COUNT) {
    throw new Error(`当前文件为 ${portCount} 端口，本阅读器最多支持 ${MAX_PORT_COUNT} 端口。`);
  }
  if (/^\s*\[/m.test(source)) {
    throw new Error("检测到 Touchstone 2.0 关键字；当前版本仅支持 Touchstone 1.x 完整 S 参数矩阵。");
  }

  let frequencyUnit: FrequencyUnit = "GHz";
  let format: TouchstoneFormat = "MA";
  let referenceResistance = 50;
  let optionSeen = false;
  const numbers: NumericToken[] = [];

  const lines = source.replace(/^\uFEFF/, "").split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const lineNumber = index + 1;
    const content = lines[index].split("!", 1)[0].trim();
    if (!content) continue;

    if (content.startsWith("#")) {
      if (numbers.length > 0) throw new Error(`第 ${lineNumber} 行：选项行必须位于数据之前。`);
      if (optionSeen) throw new Error(`第 ${lineNumber} 行：选项行只能出现一次。`);
      optionSeen = true;
      const tokens = content.slice(1).trim().split(/\s+/).filter(Boolean).map((token) => token.toUpperCase());
      for (let tokenIndex = 0; tokenIndex < tokens.length; tokenIndex++) {
        const token = tokens[tokenIndex];
        if (["HZ", "KHZ", "MHZ", "GHZ"].includes(token)) {
          frequencyUnit = (token === "HZ" ? "Hz" : token === "KHZ" ? "kHz" : token === "MHZ" ? "MHz" : "GHz");
        } else if (["MA", "DB", "RI"].includes(token)) {
          format = token as TouchstoneFormat;
        } else if (token === "S") {
          // 当前版本只读取 S 参数；S 也是默认参数类型。
        } else if (["Y", "Z", "G", "H"].includes(token)) {
          throw new Error(`第 ${lineNumber} 行：暂不支持 ${token} 参数，仅支持 S 参数。`);
        } else if (token === "R") {
          const value = Number(tokens[++tokenIndex]);
          if (!Number.isFinite(value) || value <= 0) {
            throw new Error(`第 ${lineNumber} 行：R 后必须是正数参考阻抗。`);
          }
          referenceResistance = value;
        } else {
          throw new Error(`第 ${lineNumber} 行：无法识别选项“${tokens[tokenIndex]}”。`);
        }
      }
      continue;
    }

    for (const token of content.split(/\s+/)) {
      if (!NUMBER.test(token)) {
        throw new Error(`第 ${lineNumber} 行：无法识别数据“${token}”。`);
      }
      const value = Number(token);
      if (!Number.isFinite(value)) {
        throw new Error(`第 ${lineNumber} 行：数据必须是有限数字。`);
      }
      numbers.push({ value, line: lineNumber });
    }
  }

  if (numbers.length === 0) throw new Error("文件中没有 S 参数频点数据。");
  const recordSize = 1 + 2 * portCount ** 2;
  if (numbers.length % recordSize !== 0) {
    throw new Error(`S 参数数据不完整：${portCount} 端口文件的每个频点应包含 ${recordSize} 个数字。`);
  }

  const traces: Trace[] = [];
  const pointLists: TracePoint[][] = [];
  for (let row = 1; row <= portCount; row++) {
    for (let column = 1; column <= portCount; column++) {
      const id = traceId(row, column);
      traces.push({ id, label: traceLabel(row, column), description: parameterDescription(row, column), points: [] });
      pointLists.push(traces.at(-1)?.points ?? []);
    }
  }

  const pointCount = numbers.length / recordSize;
  let previousFrequency = 0;
  for (let record = 0; record < pointCount; record++) {
    const offset = record * recordSize;
    const frequencyToken = numbers[offset];
    const frequency = frequencyToken.value * FREQUENCY_SCALE[frequencyUnit];
    if (!Number.isFinite(frequency) || frequency <= 0) {
      throw new Error(`第 ${frequencyToken.line} 行：频率必须是正数。`);
    }
    if (frequency <= previousFrequency) {
      throw new Error(`第 ${frequencyToken.line} 行：频率必须按升序排列，且不能重复。`);
    }
    previousFrequency = frequency;

    for (let index = 0; index < portCount ** 2; index++) {
      const first = numbers[offset + 1 + index * 2].value;
      const second = numbers[offset + 2 + index * 2].value;
      const value = complexValue(format, first, second);
      if (!Number.isFinite(value.real) || !Number.isFinite(value.imag)) {
        throw new Error(`第 ${numbers[offset + 1 + index * 2].line} 行：参数转换结果超出有效数字范围。`);
      }
      const traceIndex = portCount === 2
        ? [0, 2, 1, 3][index]
        : index;
      pointLists[traceIndex].push({ frequency, real: value.real, imag: value.imag });
    }
  }

  return {
    portCount,
    referenceResistance,
    frequencyUnit,
    format,
    pointCount,
    traces,
  };
}
