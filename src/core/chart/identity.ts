import type { TraceId } from "./model";

/** 保留 1–9 端口的既有 ID；任一下标达到两位数时加入分隔符，避免 S(1,11) 与 S(11,1) 冲突。 */
export function traceId(row: number, column: number): TraceId {
  return row >= 10 || column >= 10 ? `S${row}_${column}` : `S${row}${column}`;
}

/** 用户可读标签在多位端口下显式带逗号，低端口仍显示为 S11、S21 等。 */
export function traceLabel(row: number, column: number): string {
  return row >= 10 || column >= 10 ? `S(${row},${column})` : traceId(row, column);
}
