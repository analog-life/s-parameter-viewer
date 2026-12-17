import { t } from "../i18n";
import {
  complexAtFrequency,
  createViewport,
  formatFrequency,
  formatLogFrequency,
  nearestComplexFrequency,
  nearestXyFrequencyForValue,
  xyCurveSamples,
  xyValueAtFrequency,
  zoomViewport,
  type ChartViewport,
  type ComplexValue,
  type Trace,
  type TraceId,
  type TraceQuantity,
  type ValueSearchResult,
} from "../core/chart/model";
import {
  applyMarkerKey,
  createMarkerCollection,
  markerById,
  moveMarker,
  removeMarker,
  selectMarker,
  type ChartMarker,
  type MarkerCollection,
  type MarkerKind,
  type MarkerLocation,
} from "../core/chart/markers";
import {
  addRuler,
  createRulerCollection,
  moveRuler,
  removeRuler,
  rulerById,
  selectRuler,
  type RulerCollection,
} from "../core/chart/rulers";
import { traceColor } from "../core/chart/palette";
import { DISPLAY_MODE_LABELS, type DisplayMode } from "../core/chart/layout";
import { shellLabel } from "./shell-language";

export type AxisKind = "frequency" | "value";
export type AxisBound = "min" | "max";

interface XYSeries {
  quantity: TraceQuantity;
  dashed: boolean;
  phaseAxis: boolean;
}

interface ChartSnapshot {
  state: ChartState;
  mode: DisplayMode;
  lastXyQuantity: "db" | "complex" | "magnitude";
  assignedTraces: TraceId[];
  fitViewport: ChartViewport;
}

export interface ChartState {
  viewport: ChartViewport;
  visibleTraces: Set<TraceId>;
  showGrid: boolean;
  showRulers: boolean;
  rulers: RulerCollection;
  markers: MarkerCollection;
  frequencyLocked: boolean;
  valueLocked: boolean;
}

interface ChartCallbacks {
  traceIds: TraceId[];
  mode?: DisplayMode;
  onChange: () => void;
  onSelect: () => void;
  onEditAxis: (axis: AxisKind, bound: AxisBound) => void;
  onEditMarker: (id: number) => void;
  onEditRuler: (id: number) => void;
}

interface ChartColors {
  background: string;
  panel: string;
  grid: string;
  axis: string;
  text: string;
  muted: string;
  trace: (id: TraceId) => string;
}

interface PlotGeometry {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

let chartInstance = 0;

function numberLabel(value: number, range: number): string {
  const decimals = Math.max(0, Math.min(10, Math.ceil(-Math.log10(range / 6))));
  return Number.isInteger(value) && decimals === 0 ? String(value) : value.toFixed(decimals);
}

function decadeFrequencyTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  for (let exponent = Math.ceil(Math.log10(min)); exponent <= Math.floor(Math.log10(max)); exponent += 1) {
    ticks.push(10 ** exponent);
  }
  return ticks;
}

function linearTicks(min: number, max: number): number[] {
  const roughStep = (max - min) / 6;
  const power = 10 ** Math.floor(Math.log10(roughStep));
  const multiple = [1, 2, 5, 10].find((candidate) => roughStep <= candidate * power) ?? 10;
  const step = multiple * power;
  const ticks: number[] = [];
  for (let value = Math.ceil(min / step) * step; value <= max; value += step) {
    ticks.push(Number(value.toPrecision(12)));
  }
  return ticks;
}

function pathFromPoints(points: Array<{ x: number; y: number }>): string {
  return points
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x.toFixed(2)},${point.y.toFixed(2)}`)
    .join(" ");
}

function clampLinearRangeToFit(min: number, max: number, fitMin: number, fitMax: number): [number, number] {
  const span = max - min;
  const fitSpan = fitMax - fitMin;
  if (span >= fitSpan) return [fitMin, fitMax];
  const nextMin = Math.min(fitMax - span, Math.max(fitMin, min));
  return [nextMin, nextMin + span];
}

function clampLogRangeToFit(min: number, max: number, fitMin: number, fitMax: number): [number, number] {
  const span = Math.log10(max / min);
  const fitSpan = Math.log10(fitMax / fitMin);
  if (span >= fitSpan) return [fitMin, fitMax];
  const logMin = Math.min(Math.log10(fitMax) - span, Math.max(Math.log10(fitMin), Math.log10(min)));
  return [10 ** logMin, 10 ** (logMin + span)];
}

function axisEndpoint(
  axis: AxisKind,
  bound: AxisBound,
  label: string,
  x: number,
  y: number,
  anchor: "start" | "end",
  color: string,
): string {
  const axisLabel = axis === "frequency" ? t("横轴", "X-axis") : t("纵轴", "Y-axis");
  const boundLabel = bound === "min" ? t("最小值", "minimum") : t("最大值", "maximum");
  const editLabel = t(`编辑${axisLabel}${boundLabel}`, `Edit ${axisLabel} ${boundLabel}`);
  const tickAttribute = axis === "value" ? "data-y-tick" : "";
  return `<text ${tickAttribute} class="axis-endpoint" data-axis="${axis}" data-bound="${bound}" x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="11" tabindex="0" role="button" aria-label="${editLabel} ${label}">${label}</text>`;
}

export interface MarkerDetails {
  id: number;
  label: string;
  frequency: number;
  traceId: TraceId;
  traceLabel: string;
  quantity: MarkerLocation["quantity"];
  valueLabel: string;
}

export class ChartView {
  state: ChartState;
  mode: DisplayMode;

  private width = 0;
  private height = 0;
  private frame = 0;
  private resizeFrame = 0;
  private readonly history: ChartSnapshot[] = [];
  private lastXyQuantity: "db" | "complex" | "magnitude";
  private pointer = { x: 0, y: 0, inside: false };
  private measurementDrag: {
    pointerId: number;
    kind: "ruler" | "marker";
    rulerId?: number;
    markerId?: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null = null;
  private pan: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    clientX: number;
    clientY: number;
    viewport: ChartViewport;
    moved: boolean;
  } | null = null;
  private boxZoom: {
    pointerId: number;
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
    viewport: ChartViewport;
  } | null = null;
  private geometry: PlotGeometry = { left: 0, top: 0, right: 0, bottom: 0, width: 1, height: 1 };
  private readonly clipId = `plot-clip-${chartInstance++}`;
  private readonly resizeObserver: ResizeObserver;
  private readonly assignedTraces: TraceId[];
  private readonly fitViewport: ChartViewport;

  constructor(
    private readonly container: HTMLElement,
    private readonly traces: Trace[],
    private readonly callbacks: ChartCallbacks,
  ) {
    this.assignedTraces = [...callbacks.traceIds];
    this.mode = callbacks.mode ?? "xy-db";
    this.lastXyQuantity = this.xyQuantity();
    const initialTraces = traces.filter((trace) => this.assignedTraces.includes(trace.id));
    this.fitViewport = createViewport(initialTraces.length > 0 ? initialTraces : traces, this.lastXyQuantity, this.mode === "xy-logdb");
    this.state = {
      viewport: { ...this.fitViewport },
      visibleTraces: new Set<TraceId>(callbacks.traceIds),
      showGrid: true,
      showRulers: true,
      rulers: createRulerCollection(this.fitViewport.minFrequency === 0 ? this.fitViewport.maxFrequency / 2
        : Math.sqrt(this.fitViewport.minFrequency * this.fitViewport.maxFrequency)),
      markers: createMarkerCollection(),
      frequencyLocked: false,
      valueLocked: false,
    };
    this.container.addEventListener("pointerdown", this.handlePointerDown);
    this.container.addEventListener("pointermove", this.handlePointerMove);
    this.container.addEventListener("pointerup", this.handlePointerEnd);
    this.container.addEventListener("pointercancel", this.handlePointerEnd);
    this.container.addEventListener("pointerleave", this.handlePointerLeave);
    this.container.addEventListener("contextmenu", this.handleContextMenu);
    this.container.addEventListener("wheel", this.handleWheel, { passive: false });
    this.container.addEventListener("dblclick", this.handleDoubleClick);
    this.container.addEventListener("keydown", this.handleKeyDown);
    this.resizeObserver = new ResizeObserver(() => {
      cancelAnimationFrame(this.resizeFrame);
      this.resizeFrame = requestAnimationFrame(() => this.render());
    });
    this.resizeObserver.observe(this.container);
    window.addEventListener("resize", this.handleWindowResize);
    this.render();
  }

  get svg(): SVGSVGElement | null {
    return this.container.querySelector("svg");
  }

  get traceIds(): TraceId[] {
    return [...this.assignedTraces];
  }

  get isCircular(): boolean {
    return this.mode === "smith" || this.mode === "polar";
  }

  private remember(): void {
    this.history.push({
      state: structuredClone(this.state),
      mode: this.mode,
      lastXyQuantity: this.lastXyQuantity,
      assignedTraces: [...this.assignedTraces],
      fitViewport: { ...this.fitViewport },
    });
    if (this.history.length > 60) this.history.shift();
  }

  undo(): boolean {
    const snapshot = this.history.pop();
    if (!snapshot) return false;
    this.state = structuredClone(snapshot.state);
    this.mode = snapshot.mode;
    this.lastXyQuantity = snapshot.lastXyQuantity;
    this.assignedTraces.splice(0, this.assignedTraces.length, ...snapshot.assignedTraces);
    Object.assign(this.fitViewport, snapshot.fitViewport);
    this.measurementDrag = null;
    this.pan = null;
    this.boxZoom = null;
    this.container.classList.remove("is-panning", "is-box-zooming", "is-measurement-dragging");
    this.render();
    this.callbacks.onChange();
    return true;
  }

  private formatQuantity(value: number, quantity: TraceQuantity): string {
    if (!Number.isFinite(value)) return "—";
    if (quantity === "db") return `${value.toFixed(2)} dB`;
    if (quantity === "phase") return `${value.toFixed(1)}°`;
    return value.toFixed(3);
  }

  markerDetails(id: number): MarkerDetails | null {
    const marker = markerById(this.state.markers, id);
    if (!marker) return null;
    const trace = this.traces.find((item) => item.id === marker.traceId);
    let valueLabel = "—";
    if (trace) {
      valueLabel = marker.quantity === "complex"
        ? this.complexMarkerReading(complexAtFrequency(trace, marker.frequency))
        : this.formatQuantity(
          xyValueAtFrequency(trace, marker.frequency, marker.quantity, this.mode === "xy-logdb"),
          marker.quantity,
        );
    }
    return {
      id: marker.id,
      label: marker.label,
      frequency: marker.frequency,
      traceId: marker.traceId,
      traceLabel: trace?.label ?? marker.traceId,
      quantity: marker.quantity,
      valueLabel,
    };
  }

  private validateFrequency(frequency: number, subject: "marker" | "ruler", trace?: Trace): void {
    const label = subject === "marker" ? t("标点", "Marker") : t("标尺", "Ruler");
    if (!Number.isFinite(frequency) || frequency < 0) {
      throw new Error(t(`${label}频率必须是非负有限数值。`, `${label} frequency must be finite and non-negative.`));
    }
    const minFrequency = trace?.points[0]?.frequency ?? this.state.viewport.minFrequency;
    const maxFrequency = trace?.points.at(-1)?.frequency ?? this.state.viewport.maxFrequency;
    if (frequency < minFrequency || frequency > maxFrequency) {
      const minimum = formatFrequency(minFrequency);
      const maximum = formatFrequency(maxFrequency);
      throw new Error(t(`${label}频率必须在 ${minimum} 至 ${maximum} 之间。`,
        `${label} frequency must be between ${minimum} and ${maximum}.`));
    }
  }

  setMarkerFrequency(id: number, frequency: number): void {
    const marker = markerById(this.state.markers, id);
    if (!marker) throw new Error(t("找不到要编辑的标点。", "The marker to edit could not be found."));
    const trace = marker.quantity === "complex" ? this.traces.find((item) => item.id === marker.traceId) : undefined;
    this.validateFrequency(frequency, "marker", trace);
    if (marker.frequency === frequency) return;
    this.remember();
    this.state.markers = moveMarker(this.state.markers, id, frequency);
    this.render();
    this.callbacks.onChange();
  }

  setMarkerValue(id: number, target: number): ValueSearchResult & { value: number } {
    const marker = markerById(this.state.markers, id);
    const trace = marker ? this.traces.find((item) => item.id === marker.traceId) : undefined;
    if (!marker || !trace) throw new Error(t("找不到标点所属曲线。", "The marker's trace could not be found."));
    if (marker.quantity === "complex") throw new Error(t("圆图标点只能按频率定位。", "Enter a frequency to position a Smith or polar marker."));
    if (!Number.isFinite(target)) throw new Error(t("标点的值必须是有限数值。", "The marker value must be a finite number."));
    const { minFrequency, maxFrequency } = this.state.viewport;
    const result = nearestXyFrequencyForValue(
      trace,
      marker.quantity,
      target,
      marker.frequency,
      minFrequency,
      maxFrequency,
      this.mode === "xy-logdb",
    );
    if (result.frequency !== marker.frequency) {
      this.remember();
      this.state.markers = moveMarker(this.state.markers, id, result.frequency);
      this.render();
      this.callbacks.onChange();
    }
    return {
      ...result,
      value: xyValueAtFrequency(trace, result.frequency, marker.quantity, this.mode === "xy-logdb"),
    };
  }

  rulerFrequency(id: number): number | null {
    return rulerById(this.state.rulers, id)?.frequency ?? null;
  }

  setRulerFrequency(id: number, frequency: number): void {
    this.validateFrequency(frequency, "ruler");
    const ruler = rulerById(this.state.rulers, id);
    if (!ruler) throw new Error(t("找不到要编辑的标尺。", "The ruler to edit could not be found."));
    if (ruler.frequency === frequency) return;
    this.remember();
    this.state.rulers = moveRuler(this.state.rulers, id, frequency);
    this.render();
    this.callbacks.onChange();
  }

  removeMarker(id: number): boolean {
    if (!markerById(this.state.markers, id)) return false;
    this.remember();
    this.state.markers = removeMarker(this.state.markers, id);
    this.render();
    this.callbacks.onChange();
    return true;
  }

  removeRuler(id: number): boolean {
    if (!rulerById(this.state.rulers, id)) return false;
    this.remember();
    this.state.rulers = removeRuler(this.state.rulers, id);
    if (this.state.rulers.rulers.length === 0) this.state.showRulers = false;
    this.render();
    this.callbacks.onChange();
    return true;
  }

  deleteSelectedMeasurement(): "marker" | "ruler" | null {
    const markerId = this.state.markers.selectedMarkerId;
    if (markerId !== null && this.removeMarker(markerId)) return "marker";
    const rulerId = this.state.rulers.selectedRulerId;
    if (rulerId !== null && this.removeRuler(rulerId)) return "ruler";
    return null;
  }

  requestMeasurementEdit(): boolean {
    const markerId = this.state.markers.selectedMarkerId;
    if (markerId !== null && markerById(this.state.markers, markerId)) {
      this.callbacks.onEditMarker(markerId);
      return true;
    }
    const rulerId = this.state.rulers.selectedRulerId;
    if (rulerId !== null && rulerById(this.state.rulers, rulerId)) {
      this.callbacks.onEditRuler(rulerId);
      return true;
    }
    return false;
  }

  addVerticalRuler(): string {
    if (this.isCircular) return t("标尺仅支持 XY 显示形式。", "Rulers are available on XY plots.");
    const { minFrequency, maxFrequency } = this.state.viewport;
    const frequency = this.pointer.inside
      ? this.frequencyAtX(this.pointer.x)
      : this.mode === "xy-logdb"
        ? Math.sqrt(minFrequency * maxFrequency)
        : (minFrequency + maxFrequency) / 2;
    this.remember();
    this.state.rulers = addRuler(this.state.rulers, frequency);
    this.state.markers = selectMarker(this.state.markers, null);
    this.state.showRulers = true;
    this.render();
    this.callbacks.onChange();
    return `${t("标尺", "Ruler")} ${this.state.rulers.selectedRulerId} · ${formatFrequency(frequency)}`;
  }

  private frequencyAtX(localX: number): number {
    const ratio = Math.min(1, Math.max(0, (localX - this.geometry.left) / this.geometry.width));
    const { minFrequency, maxFrequency } = this.state.viewport;
    return this.mode === "xy-logdb"
      ? 10 ** (Math.log10(minFrequency) + ratio * Math.log10(maxFrequency / minFrequency))
      : minFrequency + ratio * (maxFrequency - minFrequency);
  }

  private xForFrequency(frequency: number): number {
    const { minFrequency, maxFrequency } = this.state.viewport;
    const ratio = this.mode === "xy-logdb"
      ? (Math.log10(frequency) - Math.log10(minFrequency)) / Math.log10(maxFrequency / minFrequency)
      : (frequency - minFrequency) / (maxFrequency - minFrequency);
    return this.geometry.left + ratio * this.geometry.width;
  }

  private yForQuantity(value: number, quantity: TraceQuantity): number {
    if (quantity === "phase") return this.geometry.top + ((180 - value) / 360) * this.geometry.height;
    const { minDb, maxDb } = this.state.viewport;
    return this.geometry.top + ((maxDb - value) / (maxDb - minDb)) * this.geometry.height;
  }

  private pointFor(trace: Trace, frequency: number, quantity: TraceQuantity): { x: number; y: number; value: number } {
    const value = xyValueAtFrequency(trace, frequency, quantity, this.mode === "xy-logdb");
    return { x: this.xForFrequency(frequency), y: this.yForQuantity(value, quantity), value };
  }

  private nearestLocation(maximumDistance = 72): MarkerLocation | null {
    if (!this.pointer.inside) return null;
    if (this.isCircular) return this.nearestCircularLocation(this.visibleTraces(), maximumDistance);
    const frequency = this.frequencyAtX(this.pointer.x);
    let nearest: MarkerLocation | null = null;
    let distance = maximumDistance;
    for (const trace of this.visibleTraces()) {
      for (const series of this.xySeries()) {
        const point = this.pointFor(trace, frequency, series.quantity);
        const candidate = Math.abs(point.y - this.pointer.y);
        if (candidate <= distance) {
          distance = candidate;
          nearest = { frequency, traceId: trace.id, quantity: series.quantity };
        }
      }
    }
    return nearest;
  }

  private nearestCircularLocation(traces: readonly Trace[], maximumDistance: number): MarkerLocation | null {
    const { left, top, width } = this.geometry;
    const radius = width / 2;
    const target = { real: (this.pointer.x - left) / radius - 1, imag: 1 - (this.pointer.y - top) / radius };
    let distance = maximumDistance / radius;
    let nearest: MarkerLocation | null = null;
    for (const trace of traces) {
      const point = nearestComplexFrequency(trace, target, distance);
      if (point && (!nearest || point.distance < distance)) {
        distance = point.distance;
        nearest = { frequency: point.frequency, traceId: trace.id, quantity: "complex" };
      }
    }
    return nearest;
  }

  handleMarkerKey(kind: MarkerKind): string {
    if (this.isCircular && kind !== "M") return t("史密斯圆和极坐标图使用 M 创建标点。", "Press M to add a marker on Smith and polar plots.");
    if (!this.pointer.inside) return t("请先将鼠标移到当前子图的绘图区。", "Move the pointer into the current plot.");
    let location: MarkerLocation | null = null;
    if (kind === "D") {
      const reference = markerById(
        this.state.markers,
        this.state.markers.referenceMarkerId ?? this.state.markers.selectedMarkerId,
      );
      if (!reference) return t("请先按 M 创建标点，或选中一个已有标点，再按 D。", "Create a marker with M or select an existing marker before pressing D.");
      if (!this.visibleTraces().some((trace) => trace.id === reference.traceId)
        || !this.xySeries().some((series) => series.quantity === reference.quantity)) {
        return t("参考标点所属曲线或显示量当前不可见。", "The reference marker's trace or measurement quantity is hidden.");
      }
      location = { frequency: this.frequencyAtX(this.pointer.x), traceId: reference.traceId, quantity: reference.quantity };
    } else if (kind === "A" || kind === "B") {
      const existing = this.state.markers.markers.find((marker) => marker.kind === kind);
      if (kind === "B" && !this.state.markers.markers.some((marker) => marker.kind === "A")) {
        return t("请先按 A 创建起点，再按 B 创建配对终点。", "Press A to create the start marker before pressing B.");
      }
      if (existing) {
        if (!this.visibleTraces().some((trace) => trace.id === existing.traceId)
          || !this.xySeries().some((series) => series.quantity === existing.quantity)) {
          return t(`${kind} 标点所属曲线或显示量当前不可见。`, `The trace or measurement quantity for marker ${kind} is hidden.`);
        }
        location = { frequency: this.frequencyAtX(this.pointer.x), traceId: existing.traceId, quantity: existing.quantity };
      }
    }
    if (!location) location = this.nearestLocation();
    if (!location) return t("请将鼠标靠近一条可见曲线，再创建标点。", "Move the pointer near a visible trace and try again.");
    try {
      const next = applyMarkerKey(this.state.markers, kind, location);
      this.remember();
      this.state.markers = next;
      this.state.rulers = selectRuler(this.state.rulers, null);
      this.render();
      this.callbacks.onChange();
      const marker = markerById(next, next.selectedMarkerId);
      return marker ? `${marker.label} · ${formatFrequency(marker.frequency)}` : t("标点已更新。", "Marker updated.");
    } catch (error) {
      return error instanceof Error ? error.message : t("无法创建标点。", "Could not add the marker.");
    }
  }

  zoom(factor: number): void {
    if (this.mode === "smith" || this.mode === "polar") return;
    if (this.state.frequencyLocked && this.state.valueLocked) return;
    const current = this.state.viewport;
    const zoomed = zoomViewport(current, factor, this.fitViewport, this.mode === "xy-logdb");
    const next = {
      minFrequency: this.state.frequencyLocked ? current.minFrequency : zoomed.minFrequency,
      maxFrequency: this.state.frequencyLocked ? current.maxFrequency : zoomed.maxFrequency,
      minDb: this.state.valueLocked ? current.minDb : zoomed.minDb,
      maxDb: this.state.valueLocked ? current.maxDb : zoomed.maxDb,
    };
    if (Object.keys(next).every((key) => next[key as keyof ChartViewport] === current[key as keyof ChartViewport])) return;
    this.remember();
    this.state.viewport = next;
    this.render();
    this.callbacks.onChange();
  }

  fit(): void {
    if (this.mode === "smith" || this.mode === "polar") return;
    const current = this.state.viewport;
    let minDb = this.fitViewport.minDb;
    let maxDb = this.fitViewport.maxDb;
    if (!this.state.valueLocked) {
      const visible = this.visibleTraces();
      if (visible.length > 0) {
        const fitted = createViewport(visible, this.xyQuantity(), this.mode === "xy-logdb");
        minDb = fitted.minDb;
        maxDb = fitted.maxDb;
      }
    }
    const next = {
      minFrequency: this.state.frequencyLocked ? current.minFrequency : this.fitViewport.minFrequency,
      maxFrequency: this.state.frequencyLocked ? current.maxFrequency : this.fitViewport.maxFrequency,
      minDb: this.state.valueLocked ? current.minDb : minDb,
      maxDb: this.state.valueLocked ? current.maxDb : maxDb,
    };
    const unchanged = Object.keys(next).every((key) => next[key as keyof ChartViewport] === current[key as keyof ChartViewport])
      && minDb === this.fitViewport.minDb && maxDb === this.fitViewport.maxDb;
    if (unchanged) return;
    this.remember();
    this.fitViewport.minDb = minDb;
    this.fitViewport.maxDb = maxDb;
    this.state.viewport = next;
    this.render();
    this.callbacks.onChange();
  }

  setMode(mode: DisplayMode): void {
    if (mode === this.mode) return;
    this.remember();
    const wasCircular = this.isCircular;
    this.mode = mode;
    if (wasCircular !== this.isCircular) this.state.markers = selectMarker(this.state.markers, null);
    if (mode === "smith" || mode === "polar") {
      this.state.rulers = selectRuler(this.state.rulers, null);
      this.render();
      this.callbacks.onChange();
      return;
    }
    const quantity = this.xyQuantity();
    if (this.traces[0]?.points[0]?.frequency === 0 && (mode === "xy-logdb") !== (this.fitViewport.minFrequency > 0)) {
      const fitted = createViewport(this.traces, quantity, mode === "xy-logdb");
      this.fitViewport.minFrequency = this.state.viewport.minFrequency = fitted.minFrequency;
      this.fitViewport.maxFrequency = this.state.viewport.maxFrequency = fitted.maxFrequency;
      this.state.frequencyLocked = false;
      this.resetVerticalRange();
    }
    if (quantity !== this.lastXyQuantity) {
      this.state.valueLocked = false;
      this.resetVerticalRange(true);
    }
    this.lastXyQuantity = quantity;
    this.render();
    this.callbacks.onChange();
  }

  setAxisLocked(axis: AxisKind, locked: boolean): void {
    if ((axis === "frequency" ? this.state.frequencyLocked : this.state.valueLocked) === locked) return;
    this.remember();
    if (axis === "frequency") this.state.frequencyLocked = locked;
    else this.state.valueLocked = locked;
    this.callbacks.onChange();
  }

  setAxisBound(axis: AxisKind, bound: AxisBound, value: number): void {
    const minimum = axis === "frequency" ? this.state.viewport.minFrequency : this.state.viewport.minDb;
    const maximum = axis === "frequency" ? this.state.viewport.maxFrequency : this.state.viewport.maxDb;
    this.setAxisRange(axis, bound === "min" ? value : minimum, bound === "max" ? value : maximum);
  }

  setAxisRange(axis: AxisKind, minimum: number, maximum: number): void {
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) {
      throw new Error(t("坐标范围必须是有限数值。", "Axis limits must be finite numbers."));
    }
    if (axis === "frequency" && (minimum < 0 || (this.mode === "xy-logdb" && minimum === 0))) {
      throw new Error(this.mode === "xy-logdb" ? t("对数频率必须大于 0。", "Logarithmic frequencies must be positive.")
        : t("频率不能小于 0。", "Frequencies must be non-negative."));
    }
    if (minimum >= maximum) throw new Error(t("坐标最小值必须小于最大值。", "The axis minimum must be below the maximum."));
    const minKey = axis === "frequency" ? "minFrequency" : "minDb";
    const maxKey = axis === "frequency" ? "maxFrequency" : "maxDb";
    const locked = axis === "frequency" ? this.state.frequencyLocked : this.state.valueLocked;
    if (this.state.viewport[minKey] === minimum && this.state.viewport[maxKey] === maximum && locked) return;
    this.remember();
    this.state.viewport[minKey] = minimum;
    this.state.viewport[maxKey] = maximum;
    if (axis === "frequency") this.state.frequencyLocked = true;
    else this.state.valueLocked = true;
    this.render();
    this.callbacks.onChange();
  }

  setGrid(visible: boolean): void {
    if (visible === this.state.showGrid) return;
    this.remember();
    this.state.showGrid = visible;
    this.render();
  }

  setRulersVisible(visible: boolean): void {
    if (this.mode === "smith" || this.mode === "polar") return;
    if (visible && this.state.rulers.rulers.length === 0) {
      this.addVerticalRuler();
      return;
    }
    if (visible !== this.state.showRulers) this.remember();
    this.state.showRulers = visible;
    if (!visible) this.state.rulers = selectRuler(this.state.rulers, null);
    this.render();
    this.callbacks.onChange();
  }

  addTrace(id: TraceId): boolean {
    if (this.assignedTraces.includes(id) || !this.traces.some((trace) => trace.id === id)) return false;
    const wasEmpty = this.assignedTraces.length === 0;
    this.remember();
    this.assignedTraces.push(id);
    this.state.visibleTraces.add(id);
    if (wasEmpty) {
      const fitted = createViewport(this.traces, this.xyQuantity(), this.mode === "xy-logdb");
      this.fitViewport.minFrequency = fitted.minFrequency;
      this.fitViewport.maxFrequency = fitted.maxFrequency;
      if (!this.state.frequencyLocked) {
        this.state.viewport.minFrequency = fitted.minFrequency;
        this.state.viewport.maxFrequency = fitted.maxFrequency;
      }
    }
    this.resetVerticalRange();
    this.render();
    this.callbacks.onChange();
    return true;
  }

  removeTrace(id: TraceId): boolean {
    const index = this.assignedTraces.indexOf(id);
    if (index < 0) return false;
    this.remember();
    this.assignedTraces.splice(index, 1);
    this.state.visibleTraces.delete(id);
    for (const marker of [...this.state.markers.markers]) {
      if (marker.traceId === id) this.state.markers = removeMarker(this.state.markers, marker.id);
    }
    this.resetVerticalRange();
    this.render();
    this.callbacks.onChange();
    return true;
  }

  toggleTrace(id: TraceId): boolean {
    if (!this.assignedTraces.includes(id)) return false;
    this.remember();
    if (this.state.visibleTraces.has(id)) this.state.visibleTraces.delete(id);
    else this.state.visibleTraces.add(id);
    this.resetVerticalRange();
    this.render();
    this.callbacks.onChange();
    return true;
  }

  private xyQuantity(): "db" | "complex" | "magnitude" {
    if (this.mode === "xy-complex") return "complex";
    if (this.mode === "xy-magnitude-phase") return "magnitude";
    return "db";
  }

  private xySeries(): XYSeries[] {
    if (this.mode === "xy-db" || this.mode === "xy-logdb") {
      return [{ quantity: "db", dashed: false, phaseAxis: false }];
    }
    if (this.mode === "xy-complex") {
      return [
        { quantity: "real", dashed: false, phaseAxis: false },
        { quantity: "imag", dashed: true, phaseAxis: false },
      ];
    }
    return [
      { quantity: "magnitude", dashed: false, phaseAxis: false },
      { quantity: "phase", dashed: true, phaseAxis: true },
    ];
  }

  private resetVerticalRange(force = false): void {
    if (this.mode === "smith" || this.mode === "polar") return;
    if (this.state.valueLocked && !force) return;
    const visible = this.visibleTraces();
    if (visible.length === 0) return;
    const fitted = createViewport(visible, this.xyQuantity(), this.mode === "xy-logdb");
    this.fitViewport.minDb = fitted.minDb;
    this.fitViewport.maxDb = fitted.maxDb;
    this.state.viewport.minDb = fitted.minDb;
    this.state.viewport.maxDb = fitted.maxDb;
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.resizeFrame);
    this.pan = null;
    this.boxZoom = null;
    this.measurementDrag = null;
    this.container.classList.remove("is-panning", "is-box-zooming", "is-measurement-dragging");
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.handleWindowResize);
    this.container.removeEventListener("pointerdown", this.handlePointerDown);
    this.container.removeEventListener("pointermove", this.handlePointerMove);
    this.container.removeEventListener("pointerup", this.handlePointerEnd);
    this.container.removeEventListener("pointercancel", this.handlePointerEnd);
    this.container.removeEventListener("pointerleave", this.handlePointerLeave);
    this.container.removeEventListener("contextmenu", this.handleContextMenu);
    this.container.removeEventListener("wheel", this.handleWheel);
    this.container.removeEventListener("dblclick", this.handleDoubleClick);
    this.container.removeEventListener("keydown", this.handleKeyDown);
  }

  render(): void {
    this.width = Math.max(180, this.container.clientWidth);
    this.height = Math.max(120, this.container.clientHeight);
    if (this.mode === "smith" || this.mode === "polar") this.renderPolarLike();
    else this.renderXY();
  }

  cursorText(): string {
    if (this.isCircular) {
      const marker = markerById(this.state.markers, this.state.markers.selectedMarkerId);
      const details = marker && this.visibleMarkerTrace(marker) ? this.markerDetails(marker.id) : null;
      return details
        ? `${details.label} · ${details.traceLabel} · ${formatFrequency(details.frequency)} · ${details.valueLabel}`
        : t("将鼠标靠近曲线，按 M 添加标点", "Move near a trace and press M to add a marker");
    }
    const { minFrequency, maxFrequency } = this.state.viewport;
    const selected = rulerById(this.state.rulers, this.state.rulers.selectedRulerId);
    const ruler = selected ?? this.state.rulers.rulers[0];
    if (!ruler) return t("当前子图没有标尺", "This plot has no rulers");
    const frequency = ruler.frequency;
    const outside = frequency < minFrequency || frequency > maxFrequency ? t(" · 当前视图外", " · Outside view") : "";
    const visible = this.visibleTraces();
    if (visible.length === 0) return this.assignedTraces.length === 0 ? t("当前子图未添加曲线", "No traces added to this plot") : t("当前子图没有可见曲线", "No visible traces in this plot");
    const readings = visible.map((trace) => `${trace.label} ${this.reading(trace, frequency)}`);
    return `${t("标尺", "Ruler")} ${ruler.id}  ${formatFrequency(frequency)}${outside}  ${readings.join("  ")}`;
  }

  /** 越界对象保留原始频率但不绘制；状态栏据此提示数量。 */
  get outOfRangeMeasurementCount(): number {
    if (this.isCircular) {
      return this.state.markers.markers.filter((marker) => {
        const trace = this.visibleMarkerTrace(marker);
        if (!trace) return false;
        const point = complexAtFrequency(trace, marker.frequency);
        return Math.hypot(point.real, point.imag) > 1 + 1e-12;
      }).length;
    }
    const { minFrequency, maxFrequency } = this.state.viewport;
    const outsideFrequency = (frequency: number): boolean => frequency < minFrequency || frequency > maxFrequency;
    let count = this.state.showRulers
      ? this.state.rulers.rulers.filter((ruler) => outsideFrequency(ruler.frequency)).length
      : 0;
    for (const marker of this.state.markers.markers) {
      const trace = this.visibleMarkerTrace(marker);
      if (!trace || marker.quantity === "complex") continue;
      if (outsideFrequency(marker.frequency)) {
        count += 1;
        continue;
      }
      const point = this.pointFor(trace, marker.frequency, marker.quantity);
      if (!Number.isFinite(point.y) || point.y < this.geometry.top || point.y > this.geometry.bottom) count += 1;
    }
    return count;
  }

  private visibleTraces(): Trace[] {
    return this.traces.filter(
      (trace) => this.assignedTraces.includes(trace.id) && this.state.visibleTraces.has(trace.id),
    );
  }

  private renderXY(): void {
    const compact = this.width < 520;
    const dualAxis = this.mode === "xy-magnitude-phase";
    const margin = {
      top: 18,
      right: dualAxis ? 58 : compact ? 16 : 26,
      bottom: 64,
      left: compact ? 50 : 58,
    };
    const plotWidth = Math.max(1, this.width - margin.left - margin.right);
    const plotHeight = Math.max(1, this.height - margin.top - margin.bottom);
    this.geometry = {
      left: margin.left,
      top: margin.top,
      right: margin.left + plotWidth,
      bottom: margin.top + plotHeight,
      width: plotWidth,
      height: plotHeight,
    };
    const { minFrequency, maxFrequency, minDb, maxDb } = this.state.viewport;
    const minY = minDb;
    const maxY = maxDb;
    const logLog = this.mode === "xy-logdb";
    const logMin = Math.log10(minFrequency);
    const logMax = Math.log10(maxFrequency);
    const x = (frequency: number): number => margin.left + (logLog
      ? ((Math.log10(frequency) - logMin) / (logMax - logMin)) * plotWidth
      : ((frequency - minFrequency) / (maxFrequency - minFrequency)) * plotWidth);
    const y = (value: number): number => margin.top + ((maxY - value) / (maxY - minY)) * plotHeight;
    const phaseY = (value: number): number => margin.top + ((180 - value) / 360) * plotHeight;
    const colors = this.colors();
    const parts: string[] = [];

    parts.push(`<rect width="${this.width}" height="${this.height}" fill="${colors.background}"/>`);
    parts.push(`<defs><clipPath id="${this.clipId}"><rect x="${margin.left}" y="${margin.top}" width="${plotWidth}" height="${plotHeight}"/></clipPath></defs>`);

    for (const tick of linearTicks(minY, maxY)) {
      const py = y(tick);
      if (this.state.showGrid) {
        parts.push(`<line x1="${margin.left}" y1="${py}" x2="${margin.left + plotWidth}" y2="${py}" stroke="${colors.grid}" stroke-width="1"/>`);
      }
      parts.push(`<line x1="${margin.left - 5}" y1="${py}" x2="${margin.left}" y2="${py}" stroke="${colors.axis}"/>`);
      if (py > margin.top + 12 && py < margin.top + plotHeight - 12) {
        parts.push(`<text data-y-tick x="${margin.left - 9}" y="${py + 4}" text-anchor="end" fill="${colors.muted}" font-size="11">${numberLabel(tick, maxY - minY)}</text>`);
      }
    }
    parts.push(axisEndpoint("value", "max", numberLabel(maxY, maxY - minY), margin.left - 9, margin.top + 4, "end", colors.muted));
    parts.push(axisEndpoint("value", "min", numberLabel(minY, maxY - minY), margin.left - 9, margin.top + plotHeight + 4, "end", colors.muted));

    const ticks = logLog ? decadeFrequencyTicks(minFrequency, maxFrequency) : linearTicks(minFrequency, maxFrequency);
    const tickLabel = logLog ? formatLogFrequency : formatFrequency;
    let previousTickX = -Infinity;
    for (const tick of ticks) {
      const px = x(tick);
      if (px - previousTickX < (compact ? 68 : 78)) continue;
      previousTickX = px;
      if (this.state.showGrid) {
        parts.push(`<line x1="${px}" y1="${margin.top}" x2="${px}" y2="${margin.top + plotHeight}" stroke="${colors.grid}" stroke-width="1"/>`);
      }
      parts.push(`<line x1="${px}" y1="${margin.top + plotHeight}" x2="${px}" y2="${margin.top + plotHeight + 5}" stroke="${colors.axis}"/>`);
      if (px > margin.left + 40 && px < margin.left + plotWidth - 40) {
        parts.push(`<text data-x-tick x="${px}" y="${margin.top + plotHeight + 21}" text-anchor="middle" fill="${colors.muted}" font-size="11">${tickLabel(tick)}</text>`);
      }
    }
    parts.push(axisEndpoint("frequency", "min", tickLabel(minFrequency), margin.left, margin.top + plotHeight + 21, "start", colors.muted));
    parts.push(axisEndpoint("frequency", "max", tickLabel(maxFrequency), margin.left + plotWidth, margin.top + plotHeight + 21, "end", colors.muted));

    if (dualAxis) {
      const axisX = margin.left + plotWidth;
      for (const tick of [-180, -90, 0, 90, 180]) {
        const py = phaseY(tick);
        parts.push(`<line x1="${axisX}" y1="${py}" x2="${axisX + 5}" y2="${py}" stroke="${colors.axis}"/>`);
        parts.push(`<text x="${axisX + 9}" y="${py + 4}" fill="${colors.muted}" font-size="11">${tick}°</text>`);
      }
      parts.push(`<text transform="translate(${this.width - 10} ${margin.top + plotHeight / 2}) rotate(90)" text-anchor="middle" fill="${colors.muted}" font-size="11">${t("相位（°）", "Phase (°)")}</text>`);
    }

    parts.push(`<rect x="${margin.left}" y="${margin.top}" width="${plotWidth}" height="${plotHeight}" fill="none" stroke="${colors.axis}" stroke-width="1"/>`);
    parts.push(`<text data-axis-title="frequency" x="${margin.left + plotWidth / 2}" y="${this.height - 7}" text-anchor="middle" fill="${colors.muted}" font-size="11">${t("频率", "Frequency")}</text>`);
    const yLabel = (this.mode === "xy-db" || this.mode === "xy-logdb") ? t("幅度（dB）", "Magnitude (dB)") : this.mode === "xy-complex" ? t("实部 / 虚部", "Real / Imaginary") : t("幅值", "Magnitude");
    parts.push(`<text transform="translate(14 ${margin.top + plotHeight / 2}) rotate(-90)" text-anchor="middle" fill="${colors.muted}" font-size="11">${yLabel}</text>`);
    if (this.mode !== "xy-db" && !logLog) {
      const hint = this.mode === "xy-complex" ? t("实线：实部　虚线：虚部", "Solid · Real    Dashed · Imaginary") : t("实线：幅值　虚线：相位", "Solid · Magnitude    Dashed · Phase");
      parts.push(`<text x="${margin.left}" y="${margin.top - 5}" text-anchor="start" fill="${colors.muted}" font-size="10">${hint}</text>`);
    }

    parts.push(`<g clip-path="url(#${this.clipId})">`);
    const visibleTraces = this.visibleTraces();
    for (const trace of visibleTraces) {
      for (const item of this.xySeries()) {
        const samples = xyCurveSamples(trace, item.quantity, logLog);
        if (samples.length === 0) continue;
        const points = samples.map((sample) => ({
          x: x(sample.frequency),
          y: item.phaseAxis ? phaseY(sample.value) : y(sample.value),
        }));
        parts.push(`<path data-trace-path="${trace.id}" data-quantity="${item.quantity}" d="${pathFromPoints(points)}" fill="none" stroke="${colors.trace(trace.id)}" stroke-width="1.9" ${item.dashed ? 'stroke-dasharray="6 4"' : ""} stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
        if (points.length === 1) {
          parts.push(`<circle cx="${points[0].x}" cy="${points[0].y}" r="2.5" fill="${colors.trace(trace.id)}"/>`);
        }
      }
    }
    parts.push("</g>");
    if (logLog && visibleTraces.length > 0 && !visibleTraces[0].points.some((point) => point.frequency > 0)) {
      parts.push(`<text x="${margin.left + plotWidth / 2}" y="${margin.top + plotHeight / 2}" text-anchor="middle" fill="${colors.text}" font-size="12">${t("0 Hz 仅在线性频率轴上显示", "0 Hz is shown on linear frequency axes")}</text>`);
    }
    parts.push(this.renderMeasurements(colors));

    if (this.boxZoom) {
      const left = Math.max(margin.left, Math.min(this.boxZoom.startX, this.boxZoom.currentX));
      const right = Math.min(margin.left + plotWidth, Math.max(this.boxZoom.startX, this.boxZoom.currentX));
      const top = Math.max(margin.top, Math.min(this.boxZoom.startY, this.boxZoom.currentY));
      const bottom = Math.min(margin.top + plotHeight, Math.max(this.boxZoom.startY, this.boxZoom.currentY));
      parts.push(`<rect class="box-zoom-rect" data-box-zoom x="${left}" y="${top}" width="${Math.max(0, right - left)}" height="${Math.max(0, bottom - top)}" pointer-events="none"/>`);
    }

    const modeLabel = shellLabel(DISPLAY_MODE_LABELS[this.mode]);
    this.mount(parts, t(`${this.assignedTraces.join("、")} ${modeLabel}曲线，横轴为${logLog ? "对数" : "线性"}频率`,
      `${this.assignedTraces.join(", ")} ${modeLabel} traces with a ${logLog ? "logarithmic" : "linear"} frequency axis`));
  }

  private renderPolarLike(): void {
    const colors = this.colors();
    const radius = Math.max(40, Math.min((this.width - 92) / 2, (this.height - 48) / 2));
    const centerX = this.width / 2;
    const centerY = this.height / 2 + 3;
    const x = (real: number): number => centerX + real * radius;
    const y = (imag: number): number => centerY - imag * radius;
    this.geometry = {
      left: centerX - radius,
      top: centerY - radius,
      right: centerX + radius,
      bottom: centerY + radius,
      width: radius * 2,
      height: radius * 2,
    };
    const parts: string[] = [
      `<rect width="${this.width}" height="${this.height}" fill="${colors.background}"/>`,
      `<defs><clipPath id="${this.clipId}"><circle cx="${centerX}" cy="${centerY}" r="${radius}"/></clipPath></defs>`,
    ];
    const labelHalo = `paint-order="stroke" stroke="${colors.background}" stroke-width="3" stroke-linejoin="round"`;

    if (this.mode === "smith") {
      parts.push(`<text x="12" y="14" fill="${colors.muted}" font-size="10">${t(
        "虚线圆：|Γ|　阻抗：z = r + jx（归一化）", "Dashed circles · |Γ|    Normalized impedance · z = r + jx",
      )}</text>`);
      if (this.state.showGrid) {
        for (const reflection of [0.2, 0.4, 0.6, 0.8, 1]) {
          parts.push(`<circle data-reflection-circle="${reflection}" cx="${centerX}" cy="${centerY}" r="${radius * reflection}" fill="none" stroke="${colors.grid}" stroke-width="1" stroke-dasharray="3 3"/>`);
          parts.push(`<text data-reflection-label x="${centerX + 5}" y="${centerY - radius * reflection - 4}" fill="${colors.muted}" font-size="9" ${labelHalo}>|Γ|=${reflection}</text>`);
        }
        for (const resistance of [0, 0.2, 0.5, 1, 2, 5]) {
          const r = radius / (1 + resistance);
          const cx = centerX + radius * resistance / (1 + resistance);
          parts.push(`<circle data-resistance-circle="${resistance}" cx="${cx}" cy="${centerY}" r="${r}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
          const labelX = x((resistance - 1) / (resistance + 1)) + (resistance === 0 ? 4 : 0);
          parts.push(`<text data-resistance-label x="${labelX}" y="${centerY + 14}" text-anchor="${resistance === 0 ? "start" : "middle"}" fill="${colors.muted}" font-size="9" ${labelHalo}>r=${resistance}</text>`);
        }
        parts.push(`<g clip-path="url(#${this.clipId})">`);
        for (const reactance of [0.2, 0.5, 1, 2, 5]) {
          for (const sign of [-1, 1]) {
            const signedReactance = sign * reactance;
            const r = radius / reactance;
            const cy = centerY - sign * r;
            parts.push(`<circle data-reactance-circle="${signedReactance}" cx="${centerX + radius}" cy="${cy}" r="${r}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
            const real = (reactance ** 2 - 1) / (reactance ** 2 + 1);
            const imag = 2 * signedReactance / (reactance ** 2 + 1);
            const labelX = centerX + real * (radius - 10);
            const labelY = centerY - imag * (radius - 10);
            const anchor = real < -0.35 ? "start" : real > 0.35 ? "end" : "middle";
            parts.push(`<text data-reactance-label x="${labelX}" y="${labelY}" text-anchor="${anchor}" fill="${colors.muted}" font-size="9" ${labelHalo}>${sign > 0 ? "+" : "−"}${reactance}j</text>`);
          }
        }
        parts.push("</g>");
      }
      parts.push(`<line x1="${centerX - radius}" y1="${centerY}" x2="${centerX + radius}" y2="${centerY}" stroke="${colors.axis}" stroke-width="1"/>`);
    } else {
      parts.push(`<text x="12" y="14" fill="${colors.muted}" font-size="10">${t("半径：|Γ|　角度：∠Γ", "Radius · |Γ|    Angle · ∠Γ")}</text>`);
      if (this.state.showGrid) {
        for (const ring of [0.25, 0.5, 0.75, 1]) {
          parts.push(`<circle data-reflection-circle="${ring}" cx="${centerX}" cy="${centerY}" r="${radius * ring}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
          parts.push(`<text data-reflection-label x="${centerX + 5}" y="${centerY - radius * ring - 4}" fill="${colors.muted}" font-size="9" ${labelHalo}>|Γ|=${ring}</text>`);
        }
        for (let angle = 0; angle < 360; angle += 30) {
          const radians = angle * Math.PI / 180;
          const px = centerX + Math.cos(radians) * radius;
          const py = centerY - Math.sin(radians) * radius;
          parts.push(`<line x1="${centerX}" y1="${centerY}" x2="${px}" y2="${py}" stroke="${colors.grid}" stroke-width="1"/>`);
          const labelX = centerX + Math.cos(radians) * (radius + 15);
          const labelY = centerY - Math.sin(radians) * (radius + 15) + 3;
          parts.push(`<text data-angle-label x="${labelX}" y="${labelY}" text-anchor="middle" fill="${colors.muted}" font-size="10">${angle}°</text>`);
        }
      }
      parts.push(`<line x1="${centerX - radius}" y1="${centerY}" x2="${centerX + radius}" y2="${centerY}" stroke="${colors.axis}" stroke-width="1"/>`);
      parts.push(`<line x1="${centerX}" y1="${centerY - radius}" x2="${centerX}" y2="${centerY + radius}" stroke="${colors.axis}" stroke-width="1"/>`);
    }

    parts.push(`<circle cx="${centerX}" cy="${centerY}" r="${radius}" fill="none" stroke="${colors.axis}" stroke-width="1.2"/>`);
    parts.push(`<g clip-path="url(#${this.clipId})">`);
    for (const trace of this.visibleTraces()) {
      const points = trace.points.map((point) => ({ x: x(point.real), y: y(point.imag) }));
      parts.push(`<path data-trace-path="${trace.id}" d="${pathFromPoints(points)}" fill="none" stroke="${colors.trace(trace.id)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
      if (points.length === 1) {
        parts.push(`<circle cx="${points[0].x}" cy="${points[0].y}" r="2.5" fill="${colors.trace(trace.id)}"/>`);
      }
    }
    parts.push("</g>");
    for (const marker of this.state.markers.markers) {
      const trace = this.visibleMarkerTrace(marker);
      if (!trace) continue;
      const point = complexAtFrequency(trace, marker.frequency);
      if (Math.hypot(point.real, point.imag) > 1 + 1e-12) continue;
      parts.push(this.renderMarker(marker, trace, { x: x(point.real), y: y(point.imag) }, this.complexMarkerReading(point), colors));
    }

    const description = this.mode === "smith" ? t("史密斯圆阻抗轨迹", "Smith chart impedance traces") : t("复数极坐标轨迹", "Complex polar traces");
    this.mount(parts, `${this.assignedTraces.join(t("、", ", "))} ${description}`);
  }

  private mount(parts: string[], ariaLabel: string): void {
    const visible = this.visibleTraces();
    if (visible.length === 0) {
      const empty = this.assignedTraces.length === 0;
      const title = empty ? t("未添加曲线", "No traces added") : t("所有曲线均已隐藏", "All traces are hidden");
      const hint = empty ? t("单击标题栏右侧的 + 添加曲线", "Select + in the plot header to add a trace") : t("单击曲线标签可重新显示", "Select a trace in the legend to show it");
      parts.push(`<text data-empty-state x="${this.width / 2}" y="${this.height / 2 - 6}" text-anchor="middle" fill="${this.colors().text}" font-size="14">${title}</text>`);
      parts.push(`<text x="${this.width / 2}" y="${this.height / 2 + 18}" text-anchor="middle" fill="${this.colors().muted}" font-size="11">${hint}</text>`);
    }
    const accessibleLabel = visible.length === 0 ? t("空子图，未显示曲线", "Empty plot with no visible traces") : ariaLabel;
    this.container.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}" role="img" aria-label="${accessibleLabel}" font-family="Segoe UI, Microsoft YaHei UI, PingFang SC, sans-serif">${parts.join("")}</svg>`;
  }

  private reading(trace: Trace, frequency: number): string {
    const logFrequency = this.mode === "xy-logdb";
    if (this.mode === "xy-db" || this.mode === "xy-logdb") {
      return `${xyValueAtFrequency(trace, frequency, "db", logFrequency).toFixed(2)} dB`;
    }
    if (this.mode === "xy-complex" || this.mode === "smith") {
      const real = xyValueAtFrequency(trace, frequency, "real", logFrequency);
      const imag = xyValueAtFrequency(trace, frequency, "imag", logFrequency);
      return `${real.toFixed(3)} ${imag >= 0 ? "+" : "−"} ${Math.abs(imag).toFixed(3)}j`;
    }
    const magnitude = xyValueAtFrequency(trace, frequency, "magnitude", logFrequency);
    const phase = xyValueAtFrequency(trace, frequency, "phase", logFrequency);
    return `${magnitude.toFixed(3)}  ∠ ${phase.toFixed(1)}°`;
  }

  private visibleMarkerTrace(marker: ChartMarker): Trace | undefined {
    if (this.isCircular ? marker.quantity !== "complex"
      : !this.xySeries().some((series) => series.quantity === marker.quantity)) return undefined;
    return this.visibleTraces().find((trace) => trace.id === marker.traceId);
  }

  private complexMarkerReading(point: ComplexValue): string {
    return `Re ${point.real.toFixed(3)} · Im ${point.imag.toFixed(3)}`;
  }

  private deltaLabel(value: number, quantity: TraceQuantity): string {
    const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
    const absolute = Math.abs(value);
    const unit = quantity === "db" ? " dB" : quantity === "phase" ? "°" : "";
    const digits = quantity === "db" ? 2 : quantity === "phase" ? 1 : 3;
    return `${sign}${absolute.toFixed(digits)}${unit}`;
  }

  private deltaFrequencyLabel(value: number): string {
    const sign = value > 0 ? "+" : value < 0 ? "−" : "±";
    return `${sign}${formatFrequency(Math.abs(value))}`;
  }

  private renderMeasurements(colors: ChartColors): string {
    const parts: string[] = [];
    const halo = `class="measurement-text" paint-order="stroke" stroke="${colors.background}" stroke-width="4" stroke-linejoin="round"`;
    const { minFrequency, maxFrequency } = this.state.viewport;
    const frequencyVisible = (frequency: number): boolean => frequency >= minFrequency && frequency <= maxFrequency;
    const pointVisible = (point: { x: number; y: number }): boolean =>
      point.x >= this.geometry.left && point.x <= this.geometry.right
      && point.y >= this.geometry.top && point.y <= this.geometry.bottom;
    if (this.state.showRulers) {
      for (const ruler of this.state.rulers.rulers) {
        // 视口变化不改写测量频率；越界标尺暂时隐藏，恢复范围后重新出现。
        if (!frequencyVisible(ruler.frequency)) continue;
        const frequency = ruler.frequency;
        const rulerX = this.xForFrequency(frequency);
        const selected = this.state.rulers.selectedRulerId === ruler.id;
        parts.push(`<g data-vertical-line data-ruler-id="${ruler.id}" data-frequency="${frequency}" data-selected="${selected}" tabindex="0" role="button" aria-label="${t("标尺", "Ruler")} ${ruler.id} ${formatFrequency(frequency)}">
          <line class="vertical-hit" x1="${rulerX}" y1="${this.geometry.top}" x2="${rulerX}" y2="${this.geometry.bottom}" stroke="transparent" stroke-width="16"/>
          <line class="vertical-stroke" x1="${rulerX}" y1="${this.geometry.top}" x2="${rulerX}" y2="${this.geometry.bottom}" stroke="${selected ? colors.text : colors.muted}" stroke-width="1.2" stroke-dasharray="4 4"/>
          <rect class="vertical-handle" x="${rulerX - 5}" y="${this.geometry.top - 4}" width="10" height="8" rx="2" fill="${selected ? colors.text : colors.muted}"/>
        </g>`);
        const readings = this.visibleTraces().flatMap((trace) => this.xySeries().map((series) => ({
          trace,
          series,
          point: this.pointFor(trace, frequency, series.quantity),
          labelY: 0,
        }))).filter((reading) => pointVisible(reading.point)).sort((a, b) => a.point.y - b.point.y);
        const spacing = 15;
        const minimumY = this.geometry.top + 12;
        const maximumY = this.geometry.bottom - 5;
        readings.forEach((reading, index) => {
          reading.labelY = Math.max(
            reading.point.y - 8,
            index === 0 ? minimumY : readings[index - 1].labelY + spacing,
          );
        });
        const overflow = readings.length > 0 ? readings[readings.length - 1].labelY - maximumY : 0;
        if (overflow > 0) readings.forEach((reading) => { reading.labelY -= overflow; });
        const underflow = readings.length > 0 ? minimumY - readings[0].labelY : 0;
        if (underflow > 0) readings.forEach((reading) => { reading.labelY += underflow; });
        const anchor = rulerX > this.geometry.right - 145 ? "end" : "start";
        const labelX = rulerX + (anchor === "end" ? -8 : 8);
        for (const { trace, series, point, labelY } of readings) {
          const suffix = series.quantity === "real" ? " Re" : series.quantity === "imag" ? " Im" : series.quantity === "phase" ? " ∠" : "";
          parts.push(`<circle cx="${rulerX}" cy="${point.y}" r="3.5" fill="${colors.background}" stroke="${colors.trace(trace.id)}" stroke-width="1.8" pointer-events="none"/>`);
          parts.push(`<text data-vertical-reading data-ruler-id="${ruler.id}" data-trace-id="${trace.id}" x="${labelX}" y="${labelY}" text-anchor="${anchor}" fill="${colors.trace(trace.id)}" font-size="10" font-weight="600" ${halo} pointer-events="none">${trace.label}${suffix} ${this.formatQuantity(point.value, series.quantity)}</text>`);
        }
        const frequencyAnchor = rulerX > this.geometry.right - 90 ? "end" : "start";
        const frequencyX = rulerX + (frequencyAnchor === "end" ? -8 : 8);
        parts.push(`<text data-vertical-frequency data-ruler-id="${ruler.id}" x="${frequencyX}" y="${this.geometry.bottom + 37}" text-anchor="${frequencyAnchor}" fill="${colors.text}" font-size="11" font-weight="600" ${halo} pointer-events="none">R${ruler.id} · ${formatFrequency(frequency)}</text>`);
      }
    }

    for (const marker of this.state.markers.markers) {
      const trace = this.visibleMarkerTrace(marker);
      if (!trace || marker.quantity === "complex" || !frequencyVisible(marker.frequency)) continue;
      const point = this.pointFor(trace, marker.frequency, marker.quantity);
      if (!pointVisible(point)) continue;
      const reference = markerById(this.state.markers, marker.pairId);
      const referenceTrace = reference && frequencyVisible(reference.frequency)
        ? this.visibleMarkerTrace(reference)
        : undefined;
      if (reference && referenceTrace && reference.quantity === marker.quantity) {
        const referencePoint = this.pointFor(referenceTrace, reference.frequency, reference.quantity);
        if (pointVisible(referencePoint)) {
          const deltaY = referencePoint.y + 18 > this.geometry.bottom ? referencePoint.y - 32 : referencePoint.y + 14;
          parts.push(`<g data-marker-delta="${marker.id}" class="marker-delta" pointer-events="none">
            <path d="M${referencePoint.x},${referencePoint.y} L${point.x},${referencePoint.y} L${point.x},${point.y}" fill="none" stroke="${colors.muted}" stroke-width="1" stroke-dasharray="4 3"/>
            <text x="${(referencePoint.x + point.x) / 2}" y="${deltaY}" text-anchor="middle" fill="${colors.text}" font-size="10" ${halo}>Δf ${this.deltaFrequencyLabel(marker.frequency - reference.frequency)}</text>
            <text x="${(referencePoint.x + point.x) / 2}" y="${deltaY + 13}" text-anchor="middle" fill="${colors.text}" font-size="10" ${halo}>Δy ${this.deltaLabel(point.value - referencePoint.value, marker.quantity)}</text>
          </g>`);
        }
      }
      parts.push(this.renderMarker(marker, trace, point, this.formatQuantity(point.value, marker.quantity), colors));
    }
    return parts.join("");
  }

  private renderMarker(
    marker: ChartMarker, trace: Trace, point: { x: number; y: number }, value: string, colors: ChartColors,
  ): string {
    const halo = `class="measurement-text" paint-order="stroke" stroke="${colors.background}" stroke-width="4" stroke-linejoin="round"`;
    const selected = this.state.markers.selectedMarkerId === marker.id;
    const anchor = point.x > (this.isCircular ? this.width / 2 : this.geometry.right - 150) ? "end" : "start";
    const labelX = point.x + (anchor === "end" ? -10 : 10);
    const labelY = point.y < this.geometry.top + 48 ? point.y + 18 : point.y - 42;
    return `<g data-marker-id="${marker.id}" data-frequency="${marker.frequency}" data-pair-id="${marker.pairId ?? ""}" data-selected="${selected}" class="chart-marker" tabindex="0" role="button" aria-label="${t("标点", "Marker")} ${marker.label} ${trace.label} ${formatFrequency(marker.frequency)} ${value}">
        <circle class="marker-hit" cx="${point.x}" cy="${point.y}" r="14" fill="transparent"/>
        <circle class="marker-point" cx="${point.x}" cy="${point.y}" r="${selected ? 5 : 4}" fill="${colors.background}" stroke="${colors.trace(trace.id)}" stroke-width="${selected ? 2.5 : 2}"/>
        <g class="marker-label" pointer-events="none">
          <text x="${labelX}" y="${labelY}" text-anchor="${anchor}" fill="${colors.trace(trace.id)}" font-size="11" font-weight="700" ${halo}>${marker.label} · ${trace.label}</text>
          <text x="${labelX}" y="${labelY + 14}" text-anchor="${anchor}" fill="${colors.text}" font-size="10" ${halo}>${formatFrequency(marker.frequency)}</text>
          <text data-marker-value x="${labelX}" y="${labelY + 28}" text-anchor="${anchor}" fill="${colors.text}" font-size="10" ${halo}>${value}</text>
        </g>
      </g>`;
  }

  private colors(): ChartColors {
    // Resolve var()/light-dark() tokens in the current theme so exported SVGs keep literal colors.
    const probe = document.createElement("span");
    probe.style.display = "none";
    this.container.appendChild(probe);
    const resolve = (value: string): string => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    const read = (name: string): string => resolve(`var(${name})`);
    const colors: ChartColors = {
      background: read("--chart-bg"),
      panel: read("--surface-raised"),
      grid: read("--chart-grid"),
      axis: read("--chart-axis"),
      text: read("--text-primary"),
      muted: read("--text-secondary"),
      trace: (id) => {
        const value = traceColor(id, document.documentElement.dataset.effectiveTheme === "dark");
        return value.startsWith("var(") ? resolve(value) : value;
      },
    };
    return colors;
  }

  private handleWindowResize = (): void => {
    this.render();
  };

  private updatePan = (): void => {
    const pan = this.pan;
    const svg = this.svg;
    if (!pan || !svg) return;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    const deltaX = (pan.clientX - pan.startClientX) * this.width / bounds.width;
    const deltaY = (pan.clientY - pan.startClientY) * this.height / bounds.height;
    const source = pan.viewport;
    const next = { ...source };
    if (!this.state.frequencyLocked) {
      if (this.mode === "xy-logdb") {
        const shift = deltaX / this.geometry.width * Math.log10(source.maxFrequency / source.minFrequency);
        const min = 10 ** (Math.log10(source.minFrequency) - shift);
        const max = 10 ** (Math.log10(source.maxFrequency) - shift);
        [next.minFrequency, next.maxFrequency] = clampLogRangeToFit(
          min,
          max,
          this.fitViewport.minFrequency,
          this.fitViewport.maxFrequency,
        );
      } else {
        const range = source.maxFrequency - source.minFrequency;
        const shift = deltaX / this.geometry.width * range;
        [next.minFrequency, next.maxFrequency] = clampLinearRangeToFit(
          source.minFrequency - shift,
          source.maxFrequency - shift,
          this.fitViewport.minFrequency,
          this.fitViewport.maxFrequency,
        );
      }
    }
    if (!this.state.valueLocked) {
      const shift = deltaY / this.geometry.height * (source.maxDb - source.minDb);
      [next.minDb, next.maxDb] = clampLinearRangeToFit(
        source.minDb + shift,
        source.maxDb + shift,
        this.fitViewport.minDb,
        this.fitViewport.maxDb,
      );
    }
    const changed = Object.keys(next).some((key) => next[key as keyof ChartViewport] !== this.state.viewport[key as keyof ChartViewport]);
    if (!changed) return;
    if (!pan.moved) {
      this.remember();
      pan.moved = true;
    }
    this.state.viewport = next;
    this.render();
    this.callbacks.onChange();
  };

  private localPosition(event: MouseEvent): { x: number; y: number } | null {
    const svg = this.svg;
    if (!svg) return null;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return null;
    return {
      x: (event.clientX - bounds.left) * this.width / bounds.width,
      y: (event.clientY - bounds.top) * this.height / bounds.height,
    };
  }

  private updatePointer(event: MouseEvent): void {
    const position = this.localPosition(event);
    if (!position) return;
    this.pointer = {
      ...position,
      inside: position.x >= this.geometry.left && position.x <= this.geometry.right
        && position.y >= this.geometry.top && position.y <= this.geometry.bottom,
    };
  }

  private updateMeasurement(event: PointerEvent): void {
    const drag = this.measurementDrag;
    if (!drag) return;
    this.updatePointer(event);
    const distance = this.isCircular
      ? Math.hypot(this.pointer.x - drag.startX, this.pointer.y - drag.startY)
      : Math.abs(this.pointer.x - drag.startX);
    if (!drag.moved && distance < 4) return;
    const marker = markerById(this.state.markers, drag.markerId ?? null);
    const trace = marker?.quantity === "complex" ? this.visibleMarkerTrace(marker) : undefined;
    const frequency = trace ? this.nearestCircularLocation([trace], 72)?.frequency : this.frequencyAtX(this.pointer.x);
    const current = drag.kind === "ruler"
      ? rulerById(this.state.rulers, drag.rulerId ?? null)?.frequency
      : marker?.frequency;
    if (frequency === undefined || current === undefined || current === frequency) return;
    if (!drag.moved) {
      this.remember();
      drag.moved = true;
    }
    if (drag.kind === "ruler" && drag.rulerId !== undefined) {
      this.state.rulers = moveRuler(this.state.rulers, drag.rulerId, frequency);
    } else if (drag.markerId !== undefined) {
      this.state.markers = moveMarker(this.state.markers, drag.markerId, frequency);
    }
    this.render();
    this.callbacks.onChange();
  }

  private updateBoxPosition(event: PointerEvent): void {
    const box = this.boxZoom;
    const svg = this.svg;
    if (!box || !svg) return;
    const bounds = svg.getBoundingClientRect();
    if (bounds.width === 0 || bounds.height === 0) return;
    box.currentX = (event.clientX - bounds.left) * this.width / bounds.width;
    box.currentY = (event.clientY - bounds.top) * this.height / bounds.height;
  }

  private handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private handlePointerDown = (event: PointerEvent): void => {
    this.callbacks.onSelect();
    if (!event.isPrimary || (event.button !== 0 && event.button !== 2) || this.pan || this.boxZoom || this.measurementDrag) return;
    this.updatePointer(event);
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".axis-endpoint")) return;

    const markerElement = target?.closest<SVGElement>("[data-marker-id]");
    const markerId = Number(markerElement?.dataset.markerId);
    const marker = markerById(this.state.markers, Number.isFinite(markerId) ? markerId : null);
    if (marker) {
      this.state.markers = selectMarker(this.state.markers, marker.id);
      this.state.rulers = selectRuler(this.state.rulers, null);
      this.render();
      this.callbacks.onChange();
      if (event.button === 2) {
        this.callbacks.onEditMarker(marker.id);
      } else {
        this.measurementDrag = { pointerId: event.pointerId, kind: "marker", markerId: marker.id, startX: this.pointer.x, startY: this.pointer.y, moved: false };
        this.container.classList.add("is-measurement-dragging");
        this.container.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      return;
    }

    const rulerElement = target?.closest<SVGElement>("[data-vertical-line]");
    const rulerId = Number(rulerElement?.dataset.rulerId);
    const ruler = rulerById(this.state.rulers, Number.isFinite(rulerId) ? rulerId : null);
    if (ruler && this.state.showRulers) {
      this.state.rulers = selectRuler(this.state.rulers, ruler.id);
      this.state.markers = selectMarker(this.state.markers, null);
      if (event.button === 2) {
        this.removeRuler(ruler.id);
      } else {
        this.render();
        this.callbacks.onChange();
        this.measurementDrag = { pointerId: event.pointerId, kind: "ruler", rulerId: ruler.id, startX: this.pointer.x, startY: this.pointer.y, moved: false };
        this.container.classList.add("is-measurement-dragging");
        this.container.setPointerCapture(event.pointerId);
      }
      event.preventDefault();
      return;
    }

    if (this.state.rulers.selectedRulerId !== null || this.state.markers.selectedMarkerId !== null) {
      this.state.rulers = selectRuler(this.state.rulers, null);
      this.state.markers.selectedMarkerId = null;
      this.render();
      this.callbacks.onChange();
    }
    if (this.mode === "smith" || this.mode === "polar" || (this.state.frequencyLocked && this.state.valueLocked)) return;
    if (!this.pointer.inside) return;
    if (event.button === 2) {
      this.boxZoom = {
        pointerId: event.pointerId,
        startX: this.pointer.x,
        startY: this.pointer.y,
        currentX: this.pointer.x,
        currentY: this.pointer.y,
        viewport: { ...this.state.viewport },
      };
      this.container.classList.add("is-box-zooming");
    } else {
      this.pan = {
        pointerId: event.pointerId,
        startClientX: event.clientX,
        startClientY: event.clientY,
        clientX: event.clientX,
        clientY: event.clientY,
        viewport: { ...this.state.viewport },
        moved: false,
      };
      this.container.classList.add("is-panning");
    }
    this.container.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  private handlePointerMove = (event: PointerEvent): void => {
    this.updatePointer(event);
    if (this.measurementDrag?.pointerId === event.pointerId) {
      this.updateMeasurement(event);
      event.preventDefault();
      return;
    }
    if (this.boxZoom?.pointerId === event.pointerId) {
      this.updateBoxPosition(event);
      event.preventDefault();
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(() => {
        if (this.boxZoom) this.render();
      });
      return;
    }
    if (this.pan?.pointerId === event.pointerId) {
      this.pan.clientX = event.clientX;
      this.pan.clientY = event.clientY;
      event.preventDefault();
      cancelAnimationFrame(this.frame);
      this.frame = requestAnimationFrame(this.updatePan);
    }
  };

  private handlePointerLeave = (): void => {
    if (!this.measurementDrag) this.pointer.inside = false;
  };

  private finishBoxZoom(event: PointerEvent): void {
    const box = this.boxZoom;
    if (!box) return;
    this.updateBoxPosition(event);
    cancelAnimationFrame(this.frame);
    let next: ChartViewport | null = null;
    if (event.type === "pointerup") {
      const left = Math.max(this.geometry.left, Math.min(box.startX, box.currentX));
      const right = Math.min(this.geometry.right, Math.max(box.startX, box.currentX));
      const top = Math.max(this.geometry.top, Math.min(box.startY, box.currentY));
      const bottom = Math.min(this.geometry.bottom, Math.max(box.startY, box.currentY));
      const valid = (this.state.frequencyLocked || right - left >= 6)
        && (this.state.valueLocked || bottom - top >= 6);
      if (valid) {
        next = { ...box.viewport };
        if (!this.state.frequencyLocked) {
          const startRatio = (left - this.geometry.left) / this.geometry.width;
          const endRatio = (right - this.geometry.left) / this.geometry.width;
          if (this.mode === "xy-logdb") {
            const logMin = Math.log10(box.viewport.minFrequency);
            const logRange = Math.log10(box.viewport.maxFrequency / box.viewport.minFrequency);
            next.minFrequency = 10 ** (logMin + startRatio * logRange);
            next.maxFrequency = 10 ** (logMin + endRatio * logRange);
          } else {
            const range = box.viewport.maxFrequency - box.viewport.minFrequency;
            next.minFrequency = box.viewport.minFrequency + startRatio * range;
            next.maxFrequency = box.viewport.minFrequency + endRatio * range;
          }
        }
        if (!this.state.valueLocked) {
          const valueRange = box.viewport.maxDb - box.viewport.minDb;
          next.minDb = box.viewport.maxDb - (bottom - this.geometry.top) / this.geometry.height * valueRange;
          next.maxDb = box.viewport.maxDb - (top - this.geometry.top) / this.geometry.height * valueRange;
        }
        if (!this.state.frequencyLocked) {
          const clamp = this.mode === "xy-logdb" ? clampLogRangeToFit : clampLinearRangeToFit;
          [next.minFrequency, next.maxFrequency] = clamp(
            next.minFrequency,
            next.maxFrequency,
            this.fitViewport.minFrequency,
            this.fitViewport.maxFrequency,
          );
        }
        if (!this.state.valueLocked) {
          [next.minDb, next.maxDb] = clampLinearRangeToFit(
            next.minDb,
            next.maxDb,
            this.fitViewport.minDb,
            this.fitViewport.maxDb,
          );
        }
      }
    }
    this.boxZoom = null;
    this.container.classList.remove("is-box-zooming");
    if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
    if (next && Object.keys(next).every((key) =>
      next?.[key as keyof ChartViewport] === this.state.viewport[key as keyof ChartViewport]
    )) next = null;
    if (next) {
      this.remember();
      this.state.viewport = next;
    }
    this.render();
    if (next) this.callbacks.onChange();
  }

  private handlePointerEnd = (event: PointerEvent): void => {
    if (this.boxZoom?.pointerId === event.pointerId) {
      this.finishBoxZoom(event);
      return;
    }
    if (this.measurementDrag?.pointerId === event.pointerId) {
      if (event.type === "pointerup" && this.measurementDrag.moved) this.updateMeasurement(event);
      this.measurementDrag = null;
      if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
      this.container.classList.remove("is-measurement-dragging");
      return;
    }
    if (this.pan?.pointerId !== event.pointerId) return;
    if (event.type === "pointerup") this.updatePan();
    cancelAnimationFrame(this.frame);
    this.pan = null;
    if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
    this.container.classList.remove("is-panning");
  };

  private axisTarget(target: EventTarget | null): { axis: AxisKind; bound: AxisBound } | null {
    if (!(target instanceof Element)) return null;
    const element = target.closest<SVGElement>(".axis-endpoint[data-axis][data-bound]");
    const axis = element?.dataset.axis;
    const bound = element?.dataset.bound;
    if ((axis !== "frequency" && axis !== "value") || (bound !== "min" && bound !== "max")) return null;
    return { axis, bound };
  }

  private handleDoubleClick = (event: MouseEvent): void => {
    const target = this.axisTarget(event.target);
    if (!target) return;
    event.preventDefault();
    this.callbacks.onSelect();
    this.callbacks.onEditAxis(target.axis, target.bound);
  };

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = this.axisTarget(event.target);
    if (target) {
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onSelect();
      this.callbacks.onEditAxis(target.axis, target.bound);
      return;
    }
    const markerElement = event.target instanceof Element
      ? event.target.closest<SVGElement>("[data-marker-id]")
      : null;
    const markerId = Number(markerElement?.dataset.markerId);
    if (markerById(this.state.markers, Number.isFinite(markerId) ? markerId : null)) {
      event.preventDefault();
      event.stopPropagation();
      this.state.markers = selectMarker(this.state.markers, markerId);
      this.callbacks.onEditMarker(markerId);
      return;
    }
    const rulerElement = event.target instanceof Element
      ? event.target.closest<SVGElement>("[data-vertical-line]")
      : null;
    const rulerId = Number(rulerElement?.dataset.rulerId);
    if (rulerById(this.state.rulers, Number.isFinite(rulerId) ? rulerId : null)) {
      event.preventDefault();
      event.stopPropagation();
      this.state.rulers = selectRuler(this.state.rulers, rulerId);
      this.callbacks.onEditRuler(rulerId);
    }
  };

  private handleWheel = (event: WheelEvent): void => {
    if (this.mode === "smith" || this.mode === "polar") return;
    event.preventDefault();
    this.callbacks.onSelect();
    const xyMode = true;
    const selectedMarker = xyMode ? markerById(this.state.markers, this.state.markers.selectedMarkerId) : undefined;
    const selectedRuler = xyMode && this.state.showRulers
      ? rulerById(this.state.rulers, this.state.rulers.selectedRulerId)
      : undefined;
    if (selectedMarker || selectedRuler) {
      const current = selectedMarker?.frequency ?? selectedRuler?.frequency ?? 0;
      const direction = event.deltaY < 0 ? 1 : -1;
      const candidate = this.mode === "xy-logdb"
        ? current * (direction > 0 ? 1.03 : 1 / 1.03)
        : current + direction * (this.state.viewport.maxFrequency - this.state.viewport.minFrequency) / 100;
      const frequency = Math.min(
        this.state.viewport.maxFrequency,
        Math.max(this.state.viewport.minFrequency, candidate),
      );
      if (frequency !== current) {
        this.remember();
        if (selectedMarker) this.state.markers = moveMarker(this.state.markers, selectedMarker.id, frequency);
        else if (selectedRuler) this.state.rulers = moveRuler(this.state.rulers, selectedRuler.id, frequency);
        this.render();
        this.callbacks.onChange();
      }
      return;
    }
    this.zoom(event.deltaY > 0 ? 1.12 : 0.88);
  };
}
