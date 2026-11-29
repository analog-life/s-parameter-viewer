import { describe, expect, it } from "vitest";
import twoPort from "../../../tests/fixtures/two-port.s2p?raw";
import threePort from "../../../tests/fixtures/three-port.s3p?raw";
import fourPort from "../../../tests/fixtures/four-port.s4p?raw";
import elevenPort from "../../../tests/fixtures/eleven-port.s11p?raw";
import sixteenPort from "../../../tests/fixtures/sixteen-port.s16p?raw";
import nonreciprocal from "../../../tests/fixtures/nonreciprocal.s2p?raw";
import tooMany from "../../../tests/fixtures/too-many.s17p?raw";
import { parseTouchstone } from "./parser";

const fixtures: Record<string, string> = {
  "two-port.s2p": twoPort,
  "three-port.s3p": threePort,
  "four-port.s4p": fourPort,
  "eleven-port.s11p": elevenPort,
  "sixteen-port.s16p": sixteenPort,
  "nonreciprocal.s2p": nonreciprocal,
  "too-many.s17p": tooMany,
};

function fixture(name: string): string {
  return fixtures[name];
}

describe("parseTouchstone", () => {
  it("按 Touchstone 两端口顺序解析 MA 数据", () => {
    const data = parseTouchstone("two-port.s2p", fixture("two-port.s2p"));
    expect(data.portCount).toBe(2);
    expect(data.referenceResistance).toBe(50);
    expect(data.frequencyUnit).toBe("GHz");
    expect(data.format).toBe("MA");
    expect(data.pointCount).toBe(2);
    expect(data.traces.map((trace) => trace.id)).toEqual(["S11", "S12", "S21", "S22"]);
    expect(data.traces[0].points[0].frequency).toBe(1e9);
    expect(data.traces[1].points[0].real).toBeCloseTo(0.9 * Math.cos(-20 * Math.PI / 180));
    expect(data.traces[1].points[0].imag).toBeCloseTo(0.9 * Math.sin(-20 * Math.PI / 180));
    expect(data.traces[2].points[0]).toEqual(data.traces[1].points[0]);
  });

  it("按行主序解析三端口 RI 数据", () => {
    const data = parseTouchstone("THREE-PORT.S3P", fixture("three-port.s3p"));
    expect(data.traces).toHaveLength(9);
    expect(data.pointCount).toBe(2);
    expect(data.traces.map((trace) => trace.id)).toEqual([
      "S11", "S12", "S13", "S21", "S22", "S23", "S31", "S32", "S33",
    ]);
    expect(data.traces[2].points[0]).toEqual({ frequency: 100e6, real: 0.3, imag: 0.03 });
    expect(data.traces[5].points[1]).toEqual({ frequency: 200e6, real: 0.61, imag: 0.061 });
    expect(data.traces[8].points[0]).toEqual({ frequency: 100e6, real: 0.9, imag: 0.09 });
  });

  it("解析四端口 DB 数据并转换为复数", () => {
    const data = parseTouchstone("four-port.s4p", fixture("four-port.s4p"));
    expect(data.traces).toHaveLength(16);
    expect(data.referenceResistance).toBe(75);
    expect(data.pointCount).toBe(2);
    expect(data.traces[3].points[0].real).toBeCloseTo(0);
    expect(data.traces[3].points[0].imag).toBeCloseTo(-(10 ** (-40 / 20)));
    expect(data.traces[4].points[0].real).toBeCloseTo(10 ** (-6 / 20) * Math.cos(Math.PI / 6));
    expect(data.traces[11].id).toBe("S34");
    expect(data.traces[11].points[0].real).toBeCloseTo(0);
    expect(data.traces[11].points[0].imag).toBeCloseTo(-(10 ** (-36 / 20)));
    expect(data.traces[15].id).toBe("S44");
    expect(data.traces[15].points[0].imag).toBeCloseTo(10 ** (-42 / 20) * Math.sin(315 * Math.PI / 180));
  });

  it("使用默认选项并忽略整行与行尾注释", () => {
    const data = parseTouchstone("default.s1p", "! comment\n1 2 0 ! trailing comment\n");
    expect(data.frequencyUnit).toBe("GHz");
    expect(data.format).toBe("MA");
    expect(data.referenceResistance).toBe(50);
    expect(data.traces[0].points[0]).toEqual({ frequency: 1e9, real: 2, imag: 0 });
  });

  it("拒绝超过 16 端口、通用扩展名与 Touchstone 2.0", () => {
    expect(() => parseTouchstone("too-many.s17p", fixture("too-many.s17p"))).toThrow(/最多支持 16 端口/);
    expect(() => parseTouchstone("network.snp", "# GHz S MA R 50\n")).toThrow(/无法确定端口数/);
    expect(() => parseTouchstone("network.s2p", "[Version] 2.0\n")).toThrow(/仅支持 Touchstone 1\.x/);
  });

  it("拒绝非法数字、不完整记录和非递增频率", () => {
    expect(() => parseTouchstone("bad.s1p", "1 nope 0\n")).toThrow(/无法识别数据/);
    expect(() => parseTouchstone("bad.s2p", "1 1 0 1 0\n")).toThrow(/数据不完整/);
    expect(() => parseTouchstone("bad.s1p", "1 1 0\n1 1 0\n")).toThrow(/不能重复/);
    expect(() => parseTouchstone("bad.s1p", "# GHz Y MA R 50\n1 1 0\n")).toThrow(/仅支持 S 参数/);
  });

  it("保持非互易两端口 S12 与 S21 的文件顺序映射", () => {
    const data = parseTouchstone("nonreciprocal.s2p", fixture("nonreciprocal.s2p"));
    expect(data.traces.map((trace) => [trace.id, trace.points[0].real])).toEqual([
      ["S11", 1], ["S12", 3], ["S21", 2], ["S22", 4],
    ]);
  });

  it.each([
    { portCount: 11, name: "eleven-port.s11p" },
    { portCount: 16, name: "sixteen-port.s16p" },
  ])("为 $portCount 端口生成唯一且无歧义的曲线 ID", ({ portCount, name }) => {
    const data = parseTouchstone(name, fixture(name));
    expect(data.traces).toHaveLength(portCount ** 2);
    expect(new Set(data.traces.map((trace) => trace.id)).size).toBe(portCount ** 2);
    const forward = data.traces.find((trace) => trace.id === "S1_11");
    const reverse = data.traces.find((trace) => trace.id === "S11_1");
    expect(forward?.label).toBe("S(1,11)");
    expect(reverse?.label).toBe("S(11,1)");
    expect(forward?.points[0].real).toBe(111);
    expect(reverse?.points[0].real).toBe(1101);
  });

  it("拒绝出现在数据之后的选项行", () => {
    expect(() => parseTouchstone("late-option.s1p", "1 1 0\n# MHz S RI R 50\n")).toThrow(/选项行必须位于数据之前/);
  });
});
