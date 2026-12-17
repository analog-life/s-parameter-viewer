import { describe, expect, it } from "vitest";
import {
  complexAtFrequency,
  nearestXyFrequencyForValue,
  valueAtFrequency,
  xyCurveSamples,
  xyValueAtFrequency,
  type Trace,
} from "./model";

const oppositePhaseTrace: Trace = {
  id: "S21",
  label: "S21",
  description: "",
  points: [
    { frequency: 1e9, real: -1, imag: 0 },
    { frequency: 2e9, real: 1, imag: 0 },
  ],
};

describe("XY visible curve interpolation", () => {
  it("沿绘图折线插值显示量，不把相反相位的复数线性插值成零点", () => {
    // 绘图连接的是两端恒为 0 dB 的直线。
    const geometricMean = Math.sqrt(2) * 1e9;
    expect(xyValueAtFrequency(oppositePhaseTrace, geometricMean, "db")).toBeCloseTo(0, 10);
    // 复数按对数频率插值，在几何中点恰好穿过原点，这是旧的测量路径。
    expect(complexAtFrequency(oppositePhaseTrace, geometricMean)).toEqual({ real: 0, imag: 0 });
    expect(valueAtFrequency(oppositePhaseTrace, geometricMean, "db")).toBeCloseTo(-240, 6);
  });

  it("实部和虚部分别在线性频率轴上按可见线段插值", () => {
    const trace: Trace = {
      id: "S11",
      label: "S11",
      description: "",
      points: [
        { frequency: 1e9, real: 0, imag: 0 },
        { frequency: 2e9, real: 1, imag: -1 },
      ],
    };
    expect(xyValueAtFrequency(trace, 1.25e9, "real")).toBeCloseTo(0.25);
    expect(xyValueAtFrequency(trace, 1.25e9, "imag")).toBeCloseTo(-0.25);
  });

  it("按当前频率轴选择显示量插值位置", () => {
    const trace: Trace = {
      id: "S21",
      label: "S21",
      description: "",
      points: [
        { frequency: 1e9, real: 0, imag: 0 },
        { frequency: 4e9, real: 1, imag: 0 },
      ],
    };
    expect(xyValueAtFrequency(trace, 2e9, "real", false)).toBeCloseTo(1 / 3);
    expect(xyValueAtFrequency(trace, 2e9, "real", true)).toBeCloseTo(0.5);
  });

  it("对数轴与绘图一样跳过 0 Hz，并在可见采样端点钳制", () => {
    const trace: Trace = {
      id: "S11",
      label: "S11",
      description: "",
      points: [
        { frequency: 0, real: 0, imag: 0 },
        { frequency: 1e9, real: 1, imag: 0 },
      ],
    };
    expect(xyCurveSamples(trace, "real", true).map((sample) => sample.frequency)).toEqual([1e9]);
    expect(xyValueAtFrequency(trace, 0, "real", true)).toBe(1);
    expect(xyValueAtFrequency(trace, 1.5e9, "real", true)).toBe(1);
    expect(xyValueAtFrequency(trace, 0, "real", false)).toBe(0);
  });

  it("按值定位交点跟随线性或对数频率轴，并返回最近的可见交点", () => {
    const trace: Trace = {
      id: "S21",
      label: "S21",
      description: "",
      points: [
        { frequency: 1e9, real: 0, imag: 0 },
        { frequency: 2e9, real: 1, imag: 0 },
        { frequency: 3e9, real: 0, imag: 0 },
      ],
    };
    const linear = nearestXyFrequencyForValue(trace, "real", 0.5, 1.1e9, 1e9, 3e9, false);
    expect(linear).toEqual({ frequency: 1.5e9, matched: true });
    const logarithmic = nearestXyFrequencyForValue(trace, "real", 0.5, 1.1e9, 1e9, 3e9, true);
    expect(logarithmic.matched).toBe(true);
    expect(logarithmic.frequency).toBeCloseTo(Math.sqrt(2) * 1e9, 4);
    const nearestRight = nearestXyFrequencyForValue(trace, "real", 0.5, 2.9e9, 1e9, 3e9, false);
    expect(nearestRight).toEqual({ frequency: 2.5e9, matched: true });
    expect(nearestXyFrequencyForValue(trace, "real", 2, 2e9, 1e9, 3e9, false))
      .toEqual({ frequency: 1e9, matched: false });
  });
});
