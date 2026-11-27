import { describe, expect, it } from "vitest";
import { createDemoTraces } from "./demo";
import {
  DEFAULT_VIEWPORT,
  createViewport,
  formatFrequency,
  valueAtFrequency,
  zoomViewport,
  type Trace,
} from "./model";

describe("chart model", () => {
  it("放大缩小视口，且不会缩出原始数据范围", () => {
    const zoomed = zoomViewport({ ...DEFAULT_VIEWPORT }, 0.8);
    expect(zoomed.maxFrequency).toBeLessThan(DEFAULT_VIEWPORT.maxFrequency);
    expect(zoomed.minFrequency).toBeGreaterThan(DEFAULT_VIEWPORT.minFrequency);
    expect(zoomed.maxDb - zoomed.minDb).toBeLessThan(
      DEFAULT_VIEWPORT.maxDb - DEFAULT_VIEWPORT.minDb,
    );

    const restored = zoomViewport(zoomed, 10);
    expect(restored.minFrequency).toBeCloseTo(DEFAULT_VIEWPORT.minFrequency);
    expect(restored.maxFrequency).toBeCloseTo(DEFAULT_VIEWPORT.maxFrequency);
    expect(restored.minDb).toBe(DEFAULT_VIEWPORT.minDb);
    expect(restored.maxDb).toBe(DEFAULT_VIEWPORT.maxDb);
  });

  it("按数量级格式化频率", () => {
    expect(formatFrequency(1e6)).toBe("1.00 MHz");
    expect(formatFrequency(120e6)).toBe("120 MHz");
    expect(formatFrequency(2e9)).toBe("2.00 GHz");
  });

  it("生成四参数的 241 个复数示例点，并在截止频率附近相交于 -3 dB", () => {
    const traces = createDemoTraces();
    expect(traces.map((trace) => trace.id)).toEqual(["S11", "S12", "S21", "S22"]);
    traces.forEach((trace) => expect(trace.points).toHaveLength(241));
    const s11 = traces[0];
    const s21 = traces[2];
    expect(valueAtFrequency(s21, 120e6)).toBeCloseTo(-3.0103, 3);
    expect(valueAtFrequency(s11, 120e6)).toBeCloseTo(-3.0103, 3);
    expect(valueAtFrequency(s21, 120e6, "real")).toBeCloseTo(0.5, 3);
    expect(valueAtFrequency(s21, 120e6, "imag")).toBeCloseTo(-0.5, 3);
    expect(valueAtFrequency(s21, 120e6, "magnitude")).toBeCloseTo(Math.SQRT1_2, 3);
    expect(valueAtFrequency(s21, 120e6, "phase")).toBeCloseTo(-45, 2);
  });

  it("在对数频率轴上插值，并钳制到端点", () => {
    const [s11] = createDemoTraces();
    expect(valueAtFrequency(s11, 0)).toBe(valueAtFrequency(s11, s11.points[0].frequency));
    expect(valueAtFrequency(s11, 3e9)).toBe(valueAtFrequency(s11, s11.points.at(-1)?.frequency ?? 0));
    expect(Number.isFinite(valueAtFrequency(s11, 75e6))).toBe(true);
  });

  it("按当前曲线分别计算 dB、实部虚部和幅值范围", () => {
    const trace: Trace = {
      id: "S21",
      label: "S21",
      description: "测试",
      points: [
        { frequency: 1e6, real: 0.2, imag: -0.1 },
        { frequency: 2e6, real: 0.4, imag: 0.3 },
      ],
    };
    const db = createViewport([trace]);
    const complex = createViewport([trace], "complex");
    const magnitude = createViewport([trace], "magnitude");
    expect(db.minDb).toBeLessThan(20 * Math.log10(Math.sqrt(0.05)));
    expect(db.maxDb).toBeGreaterThan(20 * Math.log10(0.5));
    expect(complex.minDb).toBeCloseTo(-0.14);
    expect(complex.maxDb).toBeCloseTo(0.44);
    expect(magnitude.minDb).toBeCloseTo(Math.sqrt(0.05) - (0.5 - Math.sqrt(0.05)) * 0.08);
    expect(magnitude.maxDb).toBeCloseTo(0.5 + (0.5 - Math.sqrt(0.05)) * 0.08);
  });

  it("为恒定值和单频点保留非零显示范围", () => {
    const trace: Trace = {
      id: "S11",
      label: "S11",
      description: "测试",
      points: [{ frequency: 1e6, real: 0.2, imag: 0.2 }],
    };
    const viewport = createViewport([trace], "complex");
    expect(viewport.minFrequency).toBeCloseTo(1e6 / Math.sqrt(10));
    expect(viewport.maxFrequency).toBeCloseTo(1e6 * Math.sqrt(10));
    expect(viewport.minDb).toBeCloseTo(0.18);
    expect(viewport.maxDb).toBeCloseTo(0.22);
  });
});
