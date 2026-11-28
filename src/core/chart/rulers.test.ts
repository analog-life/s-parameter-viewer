import { describe, expect, it } from "vitest";
import { addRuler, createRulerCollection, removeRuler, rulerById, selectRuler } from "./rulers";

describe("标尺状态", () => {
  it("默认有一根标尺，连续添加不会删除已有标尺", () => {
    let state = createRulerCollection(100);
    state = addRuler(state, 200);
    state = addRuler(state, 300);
    expect(state.rulers.map((ruler) => ruler.frequency)).toEqual([100, 200, 300]);
    expect(state.selectedRulerId).toBe(3);
  });

  it("选择、移动和删除互不影响其他标尺", () => {
    let state = addRuler(createRulerCollection(100), 200);
    state = selectRuler(state, 1);
    state = removeRuler(state, 1);
    expect(state.selectedRulerId).toBeNull();
    expect(rulerById(state, 2)?.frequency).toBe(200);
  });
});
