import { t } from "../../i18n";

export interface SourceLine {
  text: string;
  line: number;
}

export interface NumericToken {
  value: number;
  line: number;
}

export const NUMBER = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

export function readSourceLines(source: string): SourceLine[] {
  return source.replace(/^\uFEFF/, "").split(/\r\n|[\r\n]/)
    .map((text, index) => ({ text: text.split("!", 1)[0].trim(), line: index + 1 }))
    .filter(({ text }) => text !== "");
}

export function lineError(line: number, chinese: string, english: string): Error {
  return new Error(t(`第 ${line} 行：${chinese}`, `Line ${line} · ${english}`));
}

export function readNumbers(lines: readonly SourceLine[]): NumericToken[] {
  const numbers: NumericToken[] = [];
  for (const { text, line } of lines) {
    for (const token of text.split(/\s+/)) {
      if (!NUMBER.test(token)) throw lineError(line, `无法识别数据“${token}”。`, `Invalid data token “${token}”.`);
      const value = Number(token);
      if (!Number.isFinite(value)) throw lineError(line, "数据必须是有限数字。", "Data values must be finite numbers.");
      numbers.push({ value, line });
    }
  }
  return numbers;
}
