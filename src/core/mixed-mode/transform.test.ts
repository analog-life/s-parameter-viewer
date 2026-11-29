import { describe, expect, it } from "vitest";
import threePort from "../../../tests/fixtures/three-port.s3p?raw";
import fourPort from "../../../tests/fixtures/four-port.s4p?raw";
import elevenPort from "../../../tests/fixtures/eleven-port.s11p?raw";
import sixteenPort from "../../../tests/fixtures/sixteen-port.s16p?raw";
import type { ComplexValue, TracePoint } from "../chart/model";
import { parseTouchstone, type TouchstoneData } from "../touchstone/parser";
import { transformToMixedMode, type MixedModeConfig, type MixedModeData } from "./transform";

const threePortData = () => parseTouchstone("three-port.s3p", threePort);
const fourPortData = () => parseTouchstone("four-port.s4p", fourPort);

const adjacentPairs: MixedModeConfig = {
  ports: [
    { kind: "pair", positive: 1, negative: 2 },
    { kind: "pair", positive: 3, negative: 4 },
  ],
};

function tracePoint(data: MixedModeData, output: string, input: string, point = 0): TracePoint {
  const trace = data.traces.find((item) => item.id === `S_${output}_${input}`);
  if (!trace) throw new Error(`测试找不到 S_${output}_${input}`);
  return trace.points[point];
}

function expectPoint(actual: TracePoint, expected: ComplexValue, frequency: number): void {
  expect(actual.frequency).toBe(frequency);
  expect(actual.real).toBeCloseTo(expected.real, 12);
  expect(actual.imag).toBeCloseTo(expected.imag, 12);
}

function combination(data: TouchstoneData, terms: ReadonlyArray<readonly [string, number]>, point = 0): ComplexValue {
  const result = { real: 0, imag: 0 };
  for (const [id, scale] of terms) {
    const trace = data.traces.find((item) => item.id === id);
    if (!trace) throw new Error(`测试数据缺少 ${id}`);
    result.real += trace.points[point].real * scale;
    result.imag += trace.points[point].imag * scale;
  }
  return result;
}

describe("混合模 S 参数变换", () => {
  it("将三端口 balun 转换为单端、差模和共模完整矩阵", () => {
    const source = threePortData();
    const original = structuredClone(source.traces);
    const result = transformToMixedMode(source, {
      ports: [
        { kind: "single", port: 1 },
        { kind: "pair", positive: 2, negative: 3 },
      ],
    });

    expect(result.portCount).toBe(3);
    expect(result.pointCount).toBe(2);
    expect(result.ports).toEqual([
      { id: "SE1", kind: "single", physicalPorts: [1], referenceResistance: 50 },
      { id: "D1", kind: "differential", physicalPorts: [2, 3], referenceResistance: 100 },
      { id: "C1", kind: "common", physicalPorts: [2, 3], referenceResistance: 25 },
    ]);
    expect(result.traces).toHaveLength(9);

    // 对测试矩阵直接应用 SE=1、D=(2−3)/√2、C=(2+3)/√2 的手工计算结果。
    const rootTwo = Math.sqrt(2);
    const expected = [
      [0.1, -0.1 / rootTwo, 0.5 / rootTwo],
      [-0.3 / rootTwo, 0, -0.3],
      [1.1 / rootTwo, -0.1, 1.4],
    ];
    const ids = ["SE1", "D1", "C1"];
    ids.forEach((output, row) => ids.forEach((input, column) => {
      const real = expected[row][column];
      expectPoint(tracePoint(result, output, input), { real, imag: real / 10 }, 100e6);
    }));
    expectPoint(tracePoint(result, "SE1", "SE1", 1), { real: 0.11, imag: 0.011 }, 200e6);
    expect(source.traces).toEqual(original);
  });

  it("将四端口全差分配置转换为完整混合模矩阵并保留参考阻抗", () => {
    const source = fourPortData();
    const result = transformToMixedMode(source, adjacentPairs);

    expect(result.ports).toEqual([
      { id: "D1", kind: "differential", physicalPorts: [1, 2], referenceResistance: 150 },
      { id: "D2", kind: "differential", physicalPorts: [3, 4], referenceResistance: 150 },
      { id: "C1", kind: "common", physicalPorts: [1, 2], referenceResistance: 37.5 },
      { id: "C2", kind: "common", physicalPorts: [3, 4], referenceResistance: 37.5 },
    ]);
    expect(result.singleEndedReferenceResistance).toBe(75);
    expect(result.traces).toHaveLength(16);
    expect(result.traces.every((trace) => trace.points.length === 2)).toBe(true);

    expectPoint(tracePoint(result, "D1", "D1"), combination(source, [
      ["S11", 0.5], ["S12", -0.5], ["S21", -0.5], ["S22", 0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "D2", "D1"), combination(source, [
      ["S31", 0.5], ["S32", -0.5], ["S41", -0.5], ["S42", 0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "D1", "D2"), combination(source, [
      ["S13", 0.5], ["S14", -0.5], ["S23", -0.5], ["S24", 0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "D2", "D2"), combination(source, [
      ["S33", 0.5], ["S34", -0.5], ["S43", -0.5], ["S44", 0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "D1", "C1"), combination(source, [
      ["S11", 0.5], ["S12", 0.5], ["S21", -0.5], ["S22", -0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "C1", "D1"), combination(source, [
      ["S11", 0.5], ["S12", -0.5], ["S21", 0.5], ["S22", -0.5],
    ]), 1e9);
    expectPoint(tracePoint(result, "C1", "C1", 1), combination(source, [
      ["S11", 0.5], ["S12", 0.5], ["S21", 0.5], ["S22", 0.5],
    ], 1), 2e9);
  });

  it("根据端口对改变四端口结果，并正确处理正负端交换", () => {
    const source = fourPortData();
    const adjacent = transformToMixedMode(source, adjacentPairs);
    const crossed = transformToMixedMode(source, {
      ports: [
        { kind: "pair", positive: 1, negative: 3 },
        { kind: "pair", positive: 2, negative: 4 },
      ],
    });
    expectPoint(tracePoint(crossed, "D1", "D1"), combination(source, [
      ["S11", 0.5], ["S13", -0.5], ["S31", -0.5], ["S33", 0.5],
    ]), 1e9);
    expect(tracePoint(crossed, "D1", "D1")).not.toEqual(tracePoint(adjacent, "D1", "D1"));

    const reversed = transformToMixedMode(source, {
      ports: [
        { kind: "pair", positive: 2, negative: 1 },
        { kind: "pair", positive: 3, negative: 4 },
      ],
    });
    expectPoint(tracePoint(reversed, "D1", "D1"), tracePoint(adjacent, "D1", "D1"), 1e9);
    expectPoint(tracePoint(reversed, "C1", "D1"), {
      real: -tracePoint(adjacent, "C1", "D1").real,
      imag: -tracePoint(adjacent, "C1", "D1").imag,
    }, 1e9);
  });

  it.each([
    { portCount: 11, source: elevenPort, name: "eleven-port.s11p" },
    { portCount: 16, source: sixteenPort, name: "sixteen-port.s16p" },
  ])("支持 $portCount 端口完整混合模变换", ({ portCount, source, name }) => {
    const data = parseTouchstone(name, source);
    const result = transformToMixedMode(data, {
      ports: Array.from({ length: portCount }, (_, index) => ({ kind: "single", port: index + 1 })),
    });
    expect(result.portCount).toBe(portCount);
    expect(result.pointCount).toBe(1);
    expect(result.traces).toHaveLength(portCount ** 2);
    expect(result.ports.every((port) => port.referenceResistance === 50)).toBe(true);
    expect(tracePoint(result, "SE11", "SE1").real).toBe(1101);
  });

  it("拒绝重复、遗漏、越界及无效差分对配置", () => {
    const source = fourPortData();
    expect(() => transformToMixedMode(source, {
      ports: [{ kind: "pair", positive: 1, negative: 1 }, { kind: "single", port: 2 }, { kind: "single", port: 3 }, { kind: "single", port: 4 }],
    })).toThrow(/正端与负端不能相同/);
    expect(() => transformToMixedMode(source, {
      ports: [{ kind: "pair", positive: 1, negative: 2 }, { kind: "pair", positive: 1, negative: 3 }, { kind: "single", port: 4 }],
    })).toThrow(/端口 1 被重复配置/);
    expect(() => transformToMixedMode(source, {
      ports: [{ kind: "single", port: 1 }, { kind: "pair", positive: 2, negative: 3 }],
    })).toThrow(/端口 4 尚未配置/);
    expect(() => transformToMixedMode(source, {
      ports: [{ kind: "pair", positive: 1, negative: 5 }, { kind: "single", port: 2 }, { kind: "single", port: 3 }, { kind: "single", port: 4 }],
    })).toThrow(/超出 1–4/);
    expect(() => transformToMixedMode({ ...source, referenceResistance: 0 }, adjacentPairs)).toThrow(/参考阻抗必须是正数/);
  });
});
