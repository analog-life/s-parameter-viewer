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

function twoPortVersion2(
  data: string,
  { version = "2.0", order = "12_21", headers = "", count = 1 } = {},
): string {
  return `[Version] ${version}\n# GHz S RI R 50\n[Number of Ports] 2\n[Two-Port Data Order] ${order}
[Number of Frequencies] ${count}
${headers}
[Network Data]
${data}
[End]`;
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

  it("拒绝超过 16 端口、空文件与不完整的 Touchstone 2.x 文件", () => {
    expect(() => parseTouchstone("too-many.s17p", fixture("too-many.s17p"))).toThrow(/最多支持 16 端口/);
    expect(() => parseTouchstone("network.snp", "# GHz S MA R 50\n")).toThrow(/没有 S 参数频点/);
    expect(() => parseTouchstone("network.ts", "[Version] 2.0\n")).toThrow(/选项行/);
  });

  it.each([".snp", ".TS"])("从 %s 的旧版完整矩阵识别端口数", (extension) => {
    for (const name of ["two-port.s2p", "three-port.s3p", "four-port.s4p", "sixteen-port.s16p"]) {
      expect(parseTouchstone(`network${extension}`, fixture(name))).toEqual(parseTouchstone(name, fixture(name)));
    }
    const single = parseTouchstone(`network${extension}`, "# Hz S RI\n0 1 0\n");
    expect(single.traces[0].points).toEqual([{ frequency: 0, real: 1, imag: 0 }]);
  });

  it("拒绝通用文件中的超限端口、非 S 参数和不完整矩阵", () => {
    expect(() => parseTouchstone("too-many.snp", `# GHz S RI\n1\n${("0 0 ".repeat(17) + "\n").repeat(17)}`))
      .toThrow(/17 端口.*最多支持 16 端口/);
    expect(() => parseTouchstone("other.ts", "# GHz Z RI\n1 50 0\n")).toThrow(/Z 参数.*仅支持 S 参数/);
    expect(() => parseTouchstone("random.ts", "const example = 1")).toThrow(/第 1 行.*无法识别数据/);
    expect(() => parseTouchstone("malformed.snp", "# GHz S RI\n1 0 0 0 0")).toThrow(/无法确定端口数/);
    expect(() => parseTouchstone("malformed.snp", "# GHz S RI\n1 1 0 2 0 3 0 4 0\n2 5 0\n3 6 0\n4 2 0"))
      .toThrow(/矩阵大小不一致/);
    expect(() => parseTouchstone("too-many.ts", `[Version] 2.1\n# GHz S RI
[Number of Ports] 17
[Number of Frequencies] 1
[Network Data]
1 ${"0 0 ".repeat(17 ** 2)}
[End]`)).toThrow(/17 端口.*最多支持 16 端口/);
  });

  it.each([
    { extension: ".ts", version: "2.0", order: "12_21", offDiagonal: [2, 3] },
    { extension: ".snp", version: "2.1", order: "21_12", offDiagonal: [3, 2] },
  ])("按 Touchstone $version 描述的两端口顺序读取 $extension", ({ extension, version, order, offDiagonal }) => {
    const data = parseTouchstone(`network${extension}`, twoPortVersion2("1 1 0 2\n0 3 0 4 0", {
      version, order, headers: "[Reference]\n50\n75",
    }));
    expect(data.referenceResistances).toEqual([50, 75]);
    expect(data.traces.map((trace) => trace.points[0].real)).toEqual([1, ...offDiagonal, 4]);
  });

  it.each(["Upper", "Lower"])("补齐 Touchstone 2.1 的 %s 三角矩阵和混合模端口", (matrix) => {
    const data = parseTouchstone("mixed.ts", twoPortVersion2("1 1 0 2 0.25 4 0", {
      version: "2.1", headers: `[Matrix Format] ${matrix}\n[Mixed-Mode Order] D1,2 C1,2`,
    }));
    expect(data.mixedModePorts).toEqual(["D1,2", "C1,2"]);
    expect(data.traces[2].label).toBe("S(C1,2←D1,2)");
    expect(data.traces[1].points).toEqual([{ frequency: 1e9, real: 2, imag: 0.25 }]);
    expect(data.traces[2].points).toEqual(data.traces[1].points);
  });

  it("独立识别旧版和新版两端口噪声段", () => {
    const network = "1 1 0 2 0 3 0 4 0\n2 1 0 2 0 3 0 4 0";
    const noise = "1 0.7 0.64 69 0.38";
    const legacy = parseTouchstone("noise.snp", `# GHz S RI\n${network}\n${noise}`);
    const modern = parseTouchstone("noise.ts", twoPortVersion2(`${network}\n[Noise Data]\n${noise}`, {
      count: 2, order: "21_12", headers: "[Number of Noise Frequencies] 1",
    }));
    expect(legacy.pointCount).toBe(2);
    expect(modern.traces).toEqual(legacy.traces);
  });

  it("拒绝 Touchstone 2.x 中错误的端口数、频点数、数据顺序和参考阻抗", () => {
    const network = "1 1 0 2 0 3 0 4 0";
    expect(() => parseTouchstone("wrong.s3p", twoPortVersion2(network))).toThrow(/标明 3 端口/);
    expect(() => parseTouchstone("wrong.ts", twoPortVersion2(network, { count: 2 }))).toThrow(/实际有 1 个/);
    expect(() => parseTouchstone("wrong.ts", twoPortVersion2(network, { order: "invalid" }))).toThrow(/21_12 或 12_21/);
    expect(() => parseTouchstone("wrong.ts", twoPortVersion2(network, { headers: "[Reference] 50" }))).toThrow(/需要 2 个正数/);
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
