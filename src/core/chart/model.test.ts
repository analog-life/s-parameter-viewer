import { describe, expect, it } from "vitest";
import { createDemoTraces } from "./demo";
import {
  DEFAULT_VIEWPORT,
  complexAtFrequency,
  createViewport,
  formatFrequency,
  formatLogFrequency,
  nearestComplexFrequency,
  nearestFrequencyForValue,
  valueAtFrequency,
  zoomViewport,
  type Trace,
} from "./model";

describe("chart model", () => {
  it("直流频点可插值、定位，并可从对数轴适配范围排除", () => {
    const trace: Trace = {
      id: "S11", label: "S11", description: "",
      points: [
        { frequency: 0, real: 0, imag: 0 },
        { frequency: 2e9, real: 0.6, imag: 0.8 },
      ],
    };
    expect(createViewport([trace]).minFrequency).toBe(0);
    expect(createViewport([trace], "db", true).minFrequency).toBeGreaterThan(0);
    expect(complexAtFrequency(trace, 1e9)).toEqual({ real: 0.3, imag: 0.4 });
    expect(nearestComplexFrequency(trace, { real: 0.3, imag: 0.4 }, 0.01)?.frequency).toBe(1e9);
    expect(nearestFrequencyForValue(trace, "real", 0.1, 0).frequency / 1e9).toBeCloseTo(1 / 3);
  });

  it("沿复数轨迹选取最近位置并用相同的对数频率插值还原读数", () => {
    const trace: Trace = {
      id: "S11", label: "S11", description: "",
      points: [
        { frequency: 1e9, real: 0, imag: 0 },
        { frequency: 4e9, real: 0.6, imag: 0.8 },
      ],
    };
    const marker = nearestComplexFrequency(trace, { real: 0.3, imag: 0.4 }, 0.01)!;
    expect(marker.frequency / 1e9).toBeCloseTo(2);
    const reading = complexAtFrequency(trace, marker.frequency);
    expect(reading.real).toBeCloseTo(0.3);
    expect(reading.imag).toBeCloseTo(0.4);
  });

  it("仅在单位圆内选点，包括两端均被裁剪的线段和单频点", () => {
    const trace: Trace = {
      id: "S11", label: "S11", description: "",
      points: [
        { frequency: 1e9, real: -2, imag: 0.2 },
        { frequency: 4e9, real: 2, imag: 0.2 },
      ],
    };
    const pointer = { real: 1.2, imag: 0.2 };
    expect(nearestComplexFrequency(trace, pointer, 0.1)).toBeNull();
    const marker = nearestComplexFrequency(trace, pointer, 0.5)!;
    const reading = complexAtFrequency(trace, marker.frequency);
    expect(reading.real).toBeCloseTo(Math.sqrt(0.96));
    expect(reading.imag).toBeCloseTo(0.2);
    trace.points = [{ frequency: 1e9, real: 0, imag: 0 }];
    expect(nearestComplexFrequency(trace, { real: 0, imag: 0 }, 0.01)?.frequency).toBe(1e9);
  });

  it("围绕当前视口中心连续放大和缩小", () => {
    const zoomed = zoomViewport({ ...DEFAULT_VIEWPORT }, 0.8);
    expect(zoomed.maxFrequency).toBeLessThan(DEFAULT_VIEWPORT.maxFrequency);
    expect(zoomed.minFrequency).toBeGreaterThan(DEFAULT_VIEWPORT.minFrequency);
    expect(zoomed.maxDb - zoomed.minDb).toBeLessThan(
      DEFAULT_VIEWPORT.maxDb - DEFAULT_VIEWPORT.minDb,
    );

    const restored = zoomViewport(zoomed, 1.25);
    expect(restored.minFrequency).toBeCloseTo(DEFAULT_VIEWPORT.minFrequency);
    expect(restored.maxFrequency).toBeCloseTo(DEFAULT_VIEWPORT.maxFrequency);
    expect(restored.minDb).toBeCloseTo(DEFAULT_VIEWPORT.minDb);
    expect(restored.maxDb).toBeCloseTo(DEFAULT_VIEWPORT.maxDb);
  });

  it("按数量级格式化频率", () => {
    expect(formatFrequency(1e6)).toBe("1.00 MHz");
    expect(formatFrequency(120e6)).toBe("120 MHz");
    expect(formatFrequency(2e9)).toBe("2.00 GHz");
  });

  it("普通 XY 模式按线性频率缩放", () => {
    const zoomed = zoomViewport({ ...DEFAULT_VIEWPORT }, 0.5, DEFAULT_VIEWPORT, false);
    const originalCenter = (DEFAULT_VIEWPORT.minFrequency + DEFAULT_VIEWPORT.maxFrequency) / 2;
    expect(zoomed.maxFrequency - zoomed.minFrequency).toBeCloseTo(
      (DEFAULT_VIEWPORT.maxFrequency - DEFAULT_VIEWPORT.minFrequency) / 2,
    );
    expect((zoomed.minFrequency + zoomed.maxFrequency) / 2).toBeCloseTo(originalCenter);
  });

  it("手动窄范围和最小跨度处放大不会反向扩大", () => {
    for (const logFrequency of [true, false]) {
      const narrow = {
        ...DEFAULT_VIEWPORT,
        minFrequency: 1e9,
        maxFrequency: 1.001e9,
      };
      const zoomed = zoomViewport(narrow, 0.8, DEFAULT_VIEWPORT, logFrequency);
      expect(zoomed.maxFrequency - zoomed.minFrequency).toBeLessThanOrEqual(narrow.maxFrequency - narrow.minFrequency);
      expect(zoomed.minFrequency).toBe(narrow.minFrequency);
      expect(zoomed.maxFrequency).toBe(narrow.maxFrequency);
    }
  });

  it("手动范围超出数据后缩放仍保持当前中心，不吸附回数据边界", () => {
    const viewport = { ...DEFAULT_VIEWPORT, minFrequency: 100e6, maxFrequency: 10e9 };
    const center = Math.sqrt(viewport.minFrequency * viewport.maxFrequency);
    const zoomed = zoomViewport(viewport, 0.9);
    expect(Math.sqrt(zoomed.minFrequency * zoomed.maxFrequency)).toBeCloseTo(center);
    expect(Math.log10(zoomed.maxFrequency / zoomed.minFrequency)).toBeLessThan(Math.log10(viewport.maxFrequency / viewport.minFrequency));
    const expanded = zoomViewport(viewport, 1.1);
    expect(Math.log10(expanded.maxFrequency / expanded.minFrequency)).toBeGreaterThan(Math.log10(viewport.maxFrequency / viewport.minFrequency));
  });

  it("使用十进位工程标号格式化 LogdB 横轴", () => {
    const frequencies = [1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12];
    expect(frequencies.map(formatLogFrequency)).toEqual([
      "1", "10", "100", "1k", "10k", "100k", "1M", "10M", "100M", "1G", "10G", "100G", "1T",
    ]);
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

  it("按值寻找插值交点，没有交点时返回左端点", () => {
    const trace: Trace = {
      id: "S21",
      label: "S21",
      description: "测试",
      points: [
        { frequency: 1e6, real: 0, imag: 0 },
        { frequency: 2e6, real: 1, imag: 0 },
        { frequency: 3e6, real: 0, imag: 0 },
      ],
    };
    const rising = nearestFrequencyForValue(trace, "real", 0.5, 1.2e6);
    expect(rising.matched).toBe(true);
    expect(rising.frequency).toBeCloseTo(Math.sqrt(2) * 1e6, 3);
    const nearest = nearestFrequencyForValue(trace, "real", 0.5, 2.8e6);
    expect(nearest.frequency).toBeCloseTo(Math.sqrt(6) * 1e6, 3);
    expect(nearestFrequencyForValue(trace, "real", 2, 2e6)).toEqual({ frequency: 1e6, matched: false });
    expect(nearestFrequencyForValue(trace, "real", 0, 3e6)).toEqual({ frequency: 3e6, matched: true });
  });
});
