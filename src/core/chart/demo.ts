import type { Trace, TraceId, TracePoint } from "./model";

const POINT_COUNT = 241;
const MIN_FREQUENCY = 1e6;
const MAX_FREQUENCY = 2e9;
const CUTOFF_FREQUENCY = 120e6;

function divide(numerator: { real: number; imag: number }, denominator: { real: number; imag: number }) {
  const scale = denominator.real ** 2 + denominator.imag ** 2;
  return {
    real: (numerator.real * denominator.real + numerator.imag * denominator.imag) / scale,
    imag: (numerator.imag * denominator.real - numerator.real * denominator.imag) / scale,
  };
}

function demoPoints(id: TraceId): TracePoint[] {
  return Array.from({ length: POINT_COUNT }, (_, index) => {
    const frequency =
      MIN_FREQUENCY * (MAX_FREQUENCY / MIN_FREQUENCY) ** (index / (POINT_COUNT - 1));
    const x = frequency / CUTOFF_FREQUENCY;
    let value: { real: number; imag: number };
    if (id === "S11") {
      value = divide({ real: 0, imag: x }, { real: 1, imag: x });
    } else if (id === "S22") {
      value = divide({ real: 0, imag: 0.8 * x }, { real: 0.8, imag: x });
    } else {
      // 互易示例网络中 S12 与 S21 相同。
      value = divide({ real: 1, imag: 0 }, { real: 1, imag: x });
    }
    return { frequency, real: value.real, imag: value.imag };
  });
}

/** 无损互易双端口网络的解析示例，仅用于界面预览，不来自用户文件。 */
export function createDemoTraces(): Trace[] {
  const metadata: Array<[TraceId, string, string]> = [
    ["S11", "输入反射系数", "Input reflection coefficient"],
    ["S12", "反向传输系数", "Reverse transmission coefficient"],
    ["S21", "正向传输系数", "Forward transmission coefficient"],
    ["S22", "输出反射系数", "Output reflection coefficient"],
  ];
  return metadata.map(([id, description, descriptionEn]) => ({
    id,
    label: id,
    description,
    descriptionEn,
    points: demoPoints(id),
  }));
}
