import type { TraceId } from "./model";

const NAMED_COLORS: Record<string, string> = {
  S11: "var(--trace-s11)",
  S12: "var(--trace-s12)",
  S21: "var(--trace-s21)",
  S22: "var(--trace-s22)",
};

/** 为任意 S 参数提供稳定配色；常用四参数沿用设计变量。 */
export function traceColor(id: TraceId, dark: boolean): string {
  const named = NAMED_COLORS[id];
  if (named) return named;
  const hash = Array.from(id).reduce((value, character) =>
    (value * 31 + character.charCodeAt(0)) >>> 0, 7);
  const hue = (hash * 137.508) % 360;
  return `oklch(${dark ? 0.74 : 0.53} 0.13 ${hue.toFixed(2)})`;
}
