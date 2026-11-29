import { describe, expect, it } from "vitest";
import { applyMarkerKey, createMarkerCollection, markerById, moveMarker, removeMarker, selectMarker } from "./markers";

const location = { frequency: 100, traceId: "S11", quantity: "db" as const };

describe("标点状态", () => {
  it("MDDD 依次连接前一个标点", () => {
    let state = createMarkerCollection();
    state = applyMarkerKey(state, "M", location);
    const m1 = state.selectedMarkerId;
    const d = [20, 30, 40].map((offset) => {
      state = applyMarkerKey(state, "D", { ...location, frequency: 100 + offset });
      return markerById(state, state.selectedMarkerId)!;
    });
    expect(d.map((marker) => marker.label)).toEqual(["D1", "D2", "D3"]);
    expect(d[0].pairId).toBe(m1);
    expect(d[1].pairId).toBe(d[0].id);
    expect(d[2].pairId).toBe(d[1].id);
  });

  it("选中已有标点后，D 从该标点重新建立差分链", () => {
    let state = applyMarkerKey(createMarkerCollection(), "M", location);
    const first = state.selectedMarkerId;
    state = applyMarkerKey(state, "D", { ...location, frequency: 120 });
    state = selectMarker(state, first);
    state = applyMarkerKey(state, "D", { ...location, frequency: 140 });
    expect(markerById(state, state.selectedMarkerId)?.pairId).toBe(first);
  });

  it("ABAAB 重定位已有 A/B 并保持配对", () => {
    let state = createMarkerCollection();
    state = applyMarkerKey(state, "A", location);
    const a = state.selectedMarkerId;
    state = applyMarkerKey(state, "B", { ...location, frequency: 200 });
    const b = state.selectedMarkerId;
    expect(markerById(state, b)?.pairId).toBe(a);
    state = applyMarkerKey(state, "A", { ...location, frequency: 110 });
    expect(state.markers).toHaveLength(2);
    expect(markerById(state, a)?.frequency).toBe(110);
    state = applyMarkerKey(state, "B", { ...location, frequency: 210 });
    state = applyMarkerKey(state, "A", { ...location, frequency: 120 });
    expect(state.markers).toHaveLength(2);
    expect(markerById(state, b)?.frequency).toBe(210);
    expect(markerById(state, b)?.pairId).toBe(a);
  });

  it("删除并重建 A 后仍保持 B − A 的差值方向", () => {
    let state = applyMarkerKey(createMarkerCollection(), "A", location);
    const firstA = state.selectedMarkerId!;
    state = applyMarkerKey(state, "B", { ...location, frequency: 200 });
    const b = state.selectedMarkerId!;
    state = removeMarker(state, firstA);
    expect(markerById(state, b)?.pairId).toBeNull();
    state = applyMarkerKey(state, "A", { ...location, frequency: 120 });
    const newA = state.selectedMarkerId!;
    expect(markerById(state, newA)?.pairId).toBeNull();
    expect(markerById(state, b)?.pairId).toBe(newA);
  });

  it("删除并重建 B 后仍由 B 指向 A", () => {
    let state = applyMarkerKey(createMarkerCollection(), "A", location);
    const a = state.selectedMarkerId!;
    state = applyMarkerKey(state, "B", { ...location, frequency: 200 });
    const firstB = state.selectedMarkerId!;
    state = removeMarker(state, firstB);
    state = applyMarkerKey(state, "B", { ...location, frequency: 220 });
    expect(markerById(state, state.selectedMarkerId)?.pairId).toBe(a);
    expect(markerById(state, a)?.pairId).toBeNull();
  });

  it("B 不能脱离 A 单独创建", () => {
    expect(() => applyMarkerKey(createMarkerCollection(), "B", location)).toThrow(/请先按 A/);
  });

  it("移动、选择和删除标点保持引用有效", () => {
    let state = applyMarkerKey(createMarkerCollection(), "M", location);
    const id = state.selectedMarkerId!;
    state = moveMarker(state, id, 150);
    expect(markerById(state, id)?.frequency).toBe(150);
    state = applyMarkerKey(state, "D", { ...location, frequency: 180 });
    const d = state.selectedMarkerId!;
    state = selectMarker(state, id);
    state = removeMarker(state, id);
    expect(markerById(state, d)?.pairId).toBeNull();
    expect(state.referenceMarkerId).toBeNull();
  });
});
