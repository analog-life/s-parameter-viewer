import { describe, expect, it } from "vitest";
import { parseEngineeringValue } from "./engineering";

describe("parseEngineeringValue", () => {
  it("解析无单位数值和全部工程前缀", () => {
    expect(parseEngineeringValue("1")).toBe(1);
    expect(parseEngineeringValue("-40.5")).toBe(-40.5);
    expect(parseEngineeringValue("2 u")).toBe(2e-6);
    expect(parseEngineeringValue("3µ")).toBe(3e-6);
    expect(parseEngineeringValue("4 m")).toBe(4e-3);
    expect(parseEngineeringValue("5 k")).toBe(5e3);
    expect(parseEngineeringValue("6 M")).toBe(6e6);
    expect(parseEngineeringValue("7 G")).toBe(7e9);
  });

  it("接受频率、dB、角度单位和科学计数法", () => {
    expect(parseEngineeringValue("100 MHz")).toBe(100e6);
    expect(parseEngineeringValue("1.5GHz")).toBe(1.5e9);
    expect(parseEngineeringValue("-20 dB")).toBe(-20);
    expect(parseEngineeringValue("-45.0°")).toBe(-45);
    expect(parseEngineeringValue("1e3 Hz")).toBe(1000);
  });

  it("拒绝空值、无效后缀和非有限数值", () => {
    expect(() => parseEngineeringValue("")).toThrow(/有效数值/);
    expect(() => parseEngineeringValue("abc")).toThrow(/有效数值/);
    expect(() => parseEngineeringValue("1 T")).toThrow(/仅支持/);
    expect(() => parseEngineeringValue("1e999")).toThrow(/有效范围/);
  });
});
