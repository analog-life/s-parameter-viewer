import { describe, expect, it } from "vitest";
import { DISPLAY_MODE_ORDER, LAYOUT_DEFINITIONS } from "./layout";

describe("子图布局", () => {
  it("单图默认显示四根 S 参数曲线", () => {
    expect(LAYOUT_DEFINITIONS["1"].plots).toEqual([["S11", "S12", "S21", "S22"]]);
  });

  it("左右和上下布局使用相同的默认参数分组", () => {
    const expected = [["S11", "S21"], ["S12", "S22"]];
    expect(LAYOUT_DEFINITIONS["1x2"].plots).toEqual(expected);
    expect(LAYOUT_DEFINITIONS["2x1"].plots).toEqual(expected);
  });

  it("四宫格按 S11、S12、S21、S22 排列", () => {
    expect(LAYOUT_DEFINITIONS["2x2"].plots).toEqual([["S11"], ["S12"], ["S21"], ["S22"]]);
  });

  it("提供六种显示形式，且 XY LogdB 紧随默认的 XY dB", () => {
    expect(DISPLAY_MODE_ORDER).toEqual([
      "xy-db",
      "xy-logdb",
      "xy-complex",
      "xy-magnitude-phase",
      "smith",
      "polar",
    ]);
  });
});
