import { t } from "../../i18n";
import type { TraceId, TraceQuantity } from "./model";

export type MarkerKind = "M" | "D" | "A" | "B";

export interface MarkerLocation {
  frequency: number;
  traceId: TraceId;
  quantity: TraceQuantity | "complex";
}

export interface ChartMarker extends MarkerLocation {
  id: number;
  kind: MarkerKind;
  label: string;
  pairId: number | null;
}

export interface MarkerCollection {
  markers: ChartMarker[];
  selectedMarkerId: number | null;
  referenceMarkerId: number | null;
  nextId: number;
  nextSerial: { M: number; D: number };
}

export function createMarkerCollection(): MarkerCollection {
  return {
    markers: [],
    selectedMarkerId: null,
    referenceMarkerId: null,
    nextId: 1,
    nextSerial: { M: 1, D: 1 },
  };
}

export function markerById(collection: MarkerCollection, id: number | null): ChartMarker | undefined {
  return collection.markers.find((marker) => marker.id === id);
}

function copyCollection(collection: MarkerCollection): MarkerCollection {
  return {
    ...collection,
    markers: collection.markers.map((marker) => ({ ...marker })),
    nextSerial: { ...collection.nextSerial },
  };
}

export function selectMarker(collection: MarkerCollection, id: number | null): MarkerCollection {
  const next = copyCollection(collection);
  const selected = markerById(next, id);
  next.selectedMarkerId = selected?.id ?? null;
  next.referenceMarkerId = selected?.id ?? null;
  return next;
}

export function applyMarkerKey(
  collection: MarkerCollection,
  kind: MarkerKind,
  location: MarkerLocation,
): MarkerCollection {
  const next = copyCollection(collection);
  if (kind === "A" || kind === "B") {
    const existing = next.markers.find((marker) => marker.kind === kind);
    const other = next.markers.find((marker) => marker.kind === (kind === "A" ? "B" : "A"));
    if (kind === "B" && !other) throw new Error(t("请先按 A 创建起点，再按 B 创建配对终点。", "Press A to create the start marker before pressing B."));
    if (existing) {
      Object.assign(existing, location);
      next.selectedMarkerId = existing.id;
      next.referenceMarkerId = existing.id;
      return next;
    }
    const marker: ChartMarker = {
      ...location,
      id: next.nextId,
      kind,
      label: kind,
      // 差值方向固定为 B − A；重建 A 时由新 A 重新接管已有 B 的引用。
      pairId: kind === "B" ? other?.id ?? null : null,
    };
    next.nextId += 1;
    next.markers.push(marker);
    if (kind === "A" && other) other.pairId = marker.id;
    next.selectedMarkerId = marker.id;
    next.referenceMarkerId = marker.id;
    return next;
  }

  let pairId: number | null = null;
  if (kind === "D") {
    const reference = markerById(next, next.referenceMarkerId ?? next.selectedMarkerId);
    if (!reference) throw new Error(t("请先按 M 创建标点，或选中一个已有标点，再按 D。", "Create a marker with M or select an existing marker before pressing D."));
    pairId = reference.id;
  }
  const serial = next.nextSerial[kind];
  const marker: ChartMarker = {
    ...location,
    id: next.nextId,
    kind,
    label: `${kind}${serial}`,
    pairId,
  };
  next.nextId += 1;
  next.nextSerial[kind] += 1;
  next.markers.push(marker);
  next.selectedMarkerId = marker.id;
  next.referenceMarkerId = marker.id;
  return next;
}

export function moveMarker(collection: MarkerCollection, id: number, frequency: number): MarkerCollection {
  const next = copyCollection(collection);
  const marker = markerById(next, id);
  if (!marker) throw new Error(t("找不到要移动的标点。", "The marker to move could not be found."));
  marker.frequency = frequency;
  return next;
}

export function removeMarker(collection: MarkerCollection, id: number): MarkerCollection {
  const next = copyCollection(collection);
  next.markers = next.markers.filter((marker) => marker.id !== id);
  next.markers.forEach((marker) => {
    if (marker.pairId === id) marker.pairId = null;
  });
  if (next.selectedMarkerId === id) next.selectedMarkerId = null;
  if (next.referenceMarkerId === id) next.referenceMarkerId = null;
  return next;
}
