import type { TraceId } from "./model";

export type PlotLayout = "1" | "1x2" | "2x1" | "2x2";
export type DisplayMode = "xy-db" | "xy-logdb" | "xy-complex" | "xy-magnitude-phase" | "smith" | "polar";

export interface LayoutDefinition {
  label: string;
  plots: TraceId[][];
}

export const LAYOUT_DEFINITIONS: Record<PlotLayout, LayoutDefinition> = {
  "1": {
    label: "单图（1）",
    plots: [["S11", "S12", "S21", "S22"]],
  },
  "1x2": {
    label: "左右分栏（1 × 2）",
    plots: [["S11", "S21"], ["S12", "S22"]],
  },
  "2x1": {
    label: "上下分栏（2 × 1）",
    plots: [["S11", "S21"], ["S12", "S22"]],
  },
  "2x2": {
    label: "四宫格（2 × 2）",
    plots: [["S11"], ["S12"], ["S21"], ["S22"]],
  },
};

export const DISPLAY_MODE_LABELS: Record<DisplayMode, string> = {
  "xy-db": "XY · dB",
  "xy-logdb": "XY · LogdB",
  "xy-complex": "XY · 实部 / 虚部",
  "xy-magnitude-phase": "XY · 幅值 / 相位",
  smith: "史密斯圆",
  polar: "极坐标",
};

export const DISPLAY_MODE_ORDER: DisplayMode[] = [
  "xy-db",
  "xy-logdb",
  "xy-complex",
  "xy-magnitude-phase",
  "smith",
  "polar",
];

export const LAYOUT_ORDER: PlotLayout[] = ["1", "1x2", "2x1", "2x2"];
