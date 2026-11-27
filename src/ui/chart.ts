import {
  complexAtFrequency,
  createViewport,
  formatFrequency,
  quantityValue,
  valueAtFrequency,
  zoomViewport,
  type ChartViewport,
  type Trace,
  type TraceId,
  type TraceQuantity,
} from "../core/chart/model";
import { traceColor } from "../core/chart/palette";
import { DISPLAY_MODE_LABELS, type DisplayMode } from "../core/chart/layout";

export type AxisKind = "frequency" | "value";
export type AxisBound = "min" | "max";

export interface ChartState {
  viewport: ChartViewport;
  visibleTraces: Set<TraceId>;
  showGrid: boolean;
  showCursor: boolean;
  cursorFrequency: number;
  frequencyLocked: boolean;
  valueLocked: boolean;
}

interface ChartCallbacks {
  traceIds: TraceId[];
  mode?: DisplayMode;
  onChange: () => void;
  onSelect: () => void;
  onEditAxis: (axis: AxisKind, bound: AxisBound) => void;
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

interface ScreenPoint {
  frequency: number;
  x: number;
  y: number;
}

const X_TICK_MULTIPLIERS = [1, 2, 5];
let chartInstance = 0;

function numberLabel(value: number, range: number): string {
  const decimals = Math.max(0, Math.min(10, Math.ceil(-Math.log10(range / 6))));
  return Number.isInteger(value) && decimals === 0 ? String(value) : value.toFixed(decimals);
}

function frequencyTicks(min: number, max: number): number[] {
  const ticks: number[] = [];
  for (let exponent = Math.floor(Math.log10(min)) - 1; exponent <= Math.ceil(Math.log10(max)); exponent += 1) {
    for (const multiplier of X_TICK_MULTIPLIERS) {
      const value = multiplier * 10 ** exponent;
      if (value >= min && value <= max) ticks.push(value);
    }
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

function axisEndpoint(
  axis: AxisKind,
  bound: AxisBound,
  label: string,
  x: number,
  y: number,
  anchor: "start" | "end",
  color: string,
): string {
  const axisLabel = axis === "frequency" ? "横轴" : "纵轴";
  const boundLabel = bound === "min" ? "最小值" : "最大值";
  const tickAttribute = axis === "value" ? "data-y-tick" : "";
  return `<text ${tickAttribute} class="axis-endpoint" data-axis="${axis}" data-bound="${bound}" x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="11" tabindex="0" role="button" aria-label="编辑${axisLabel}${boundLabel} ${label}">${label}</text>`;
}

export class ChartView {
  readonly state: ChartState;
  mode: DisplayMode;

  private width = 0;
  private height = 0;
  private frame = 0;
  private resizeFrame = 0;
  private pan: {
    pointerId: number;
    startClientX: number;
    startClientY: number;
    clientX: number;
    clientY: number;
    viewport: ChartViewport;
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
  private screenPoints: ScreenPoint[] = [];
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
    const initialTraces = traces.filter((trace) => this.assignedTraces.includes(trace.id));
    this.fitViewport = createViewport(initialTraces, this.xyQuantity());
    this.state = {
      viewport: { ...this.fitViewport },
      visibleTraces: new Set<TraceId>(callbacks.traceIds),
      showGrid: true,
      showCursor: true,
      cursorFrequency: Math.sqrt(this.fitViewport.minFrequency * this.fitViewport.maxFrequency),
      frequencyLocked: false,
      valueLocked: false,
    };
    this.container.addEventListener("pointerdown", this.handlePointerDown);
    this.container.addEventListener("pointermove", this.handlePointerMove);
    this.container.addEventListener("pointerup", this.handlePointerEnd);
    this.container.addEventListener("pointercancel", this.handlePointerEnd);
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

  zoom(factor: number): void {
    if (this.state.frequencyLocked && this.state.valueLocked) return;
    const current = this.state.viewport;
    const zoomed = zoomViewport(current, factor, this.fitViewport);
    this.state.viewport = {
      minFrequency: this.state.frequencyLocked ? current.minFrequency : zoomed.minFrequency,
      maxFrequency: this.state.frequencyLocked ? current.maxFrequency : zoomed.maxFrequency,
      minDb: this.state.valueLocked ? current.minDb : zoomed.minDb,
      maxDb: this.state.valueLocked ? current.maxDb : zoomed.maxDb,
    };
    this.render();
    this.callbacks.onChange();
  }

  fit(): void {
    this.resetVerticalRange();
    const current = this.state.viewport;
    this.state.viewport = {
      minFrequency: this.state.frequencyLocked ? current.minFrequency : this.fitViewport.minFrequency,
      maxFrequency: this.state.frequencyLocked ? current.maxFrequency : this.fitViewport.maxFrequency,
      minDb: this.state.valueLocked ? current.minDb : this.fitViewport.minDb,
      maxDb: this.state.valueLocked ? current.maxDb : this.fitViewport.maxDb,
    };
    this.state.cursorFrequency = Math.min(
      this.state.viewport.maxFrequency,
      Math.max(this.state.viewport.minFrequency, this.state.cursorFrequency),
    );
    this.render();
    this.callbacks.onChange();
  }

  setMode(mode: DisplayMode): void {
    const previousQuantity = this.xyQuantity();
    this.mode = mode;
    this.resetVerticalRange(previousQuantity !== this.xyQuantity());
    this.render();
    this.callbacks.onChange();
  }

  setAxisLocked(axis: AxisKind, locked: boolean): void {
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
      throw new Error("坐标范围必须是有限数值。");
    }
    if (axis === "frequency" && (minimum <= 0 || maximum <= 0)) throw new Error("频率必须大于 0。");
    if (minimum >= maximum) throw new Error("坐标最小值必须小于最大值。");
    const minKey = axis === "frequency" ? "minFrequency" : "minDb";
    const maxKey = axis === "frequency" ? "maxFrequency" : "maxDb";
    this.state.viewport[minKey] = minimum;
    this.state.viewport[maxKey] = maximum;
    this.setAxisLocked(axis, true);
    if (axis === "frequency") {
      this.state.cursorFrequency = Math.min(maximum, Math.max(minimum, this.state.cursorFrequency));
    }
    this.render();
    this.callbacks.onChange();
  }

  setGrid(visible: boolean): void {
    this.state.showGrid = visible;
    this.render();
  }

  setCursorVisible(visible: boolean): void {
    this.state.showCursor = visible;
    this.render();
  }

  addTrace(id: TraceId): boolean {
    if (this.assignedTraces.includes(id) || !this.traces.some((trace) => trace.id === id)) return false;
    this.assignedTraces.push(id);
    this.state.visibleTraces.add(id);
    this.resetVerticalRange();
    this.render();
    this.callbacks.onChange();
    return true;
  }

  removeTrace(id: TraceId): boolean {
    const index = this.assignedTraces.indexOf(id);
    if (index < 0) return false;
    this.assignedTraces.splice(index, 1);
    this.state.visibleTraces.delete(id);
    this.resetVerticalRange();
    this.render();
    this.callbacks.onChange();
    return true;
  }

  toggleTrace(id: TraceId): boolean {
    if (!this.assignedTraces.includes(id)) return false;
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

  private resetVerticalRange(force = false): void {
    if (this.mode === "smith" || this.mode === "polar") return;
    if (this.state.valueLocked && !force) return;
    const visible = this.visibleTraces();
    if (visible.length === 0) return;
    const fitted = createViewport(visible, this.xyQuantity());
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
    this.container.classList.remove("is-panning", "is-box-zooming");
    this.resizeObserver.disconnect();
    window.removeEventListener("resize", this.handleWindowResize);
    this.container.removeEventListener("pointerdown", this.handlePointerDown);
    this.container.removeEventListener("pointermove", this.handlePointerMove);
    this.container.removeEventListener("pointerup", this.handlePointerEnd);
    this.container.removeEventListener("pointercancel", this.handlePointerEnd);
    this.container.removeEventListener("contextmenu", this.handleContextMenu);
    this.container.removeEventListener("wheel", this.handleWheel);
    this.container.removeEventListener("dblclick", this.handleDoubleClick);
    this.container.removeEventListener("keydown", this.handleKeyDown);
  }

  render(): void {
    this.width = Math.max(180, this.container.clientWidth);
    this.height = Math.max(120, this.container.clientHeight);
    this.screenPoints = [];
    if (this.mode === "smith" || this.mode === "polar") this.renderPolarLike();
    else this.renderXY();
  }

  cursorText(): string {
    const { minFrequency, maxFrequency } = this.state.viewport;
    const frequency = Math.min(maxFrequency, Math.max(minFrequency, this.state.cursorFrequency));
    const visible = this.visibleTraces();
    if (visible.length === 0) return this.assignedTraces.length === 0 ? "当前子图未添加曲线" : "当前子图没有可见曲线";
    const readings = visible.map((trace) => `${trace.label} ${this.reading(trace, frequency)}`);
    return `${formatFrequency(frequency)}  ${readings.join("  ")}`;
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
      bottom: 46,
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
    const logMin = Math.log10(minFrequency);
    const logMax = Math.log10(maxFrequency);
    const x = (frequency: number): number =>
      margin.left + ((Math.log10(frequency) - logMin) / (logMax - logMin)) * plotWidth;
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

    let previousTickX = -Infinity;
    for (const tick of frequencyTicks(minFrequency, maxFrequency)) {
      const px = x(tick);
      if (px - previousTickX < (compact ? 68 : 78)) continue;
      previousTickX = px;
      if (this.state.showGrid) {
        parts.push(`<line x1="${px}" y1="${margin.top}" x2="${px}" y2="${margin.top + plotHeight}" stroke="${colors.grid}" stroke-width="1"/>`);
      }
      parts.push(`<line x1="${px}" y1="${margin.top + plotHeight}" x2="${px}" y2="${margin.top + plotHeight + 5}" stroke="${colors.axis}"/>`);
      if (px > margin.left + 40 && px < margin.left + plotWidth - 40) {
        parts.push(`<text x="${px}" y="${margin.top + plotHeight + 21}" text-anchor="middle" fill="${colors.muted}" font-size="11">${formatFrequency(tick)}</text>`);
      }
    }
    parts.push(axisEndpoint("frequency", "min", formatFrequency(minFrequency), margin.left, margin.top + plotHeight + 21, "start", colors.muted));
    parts.push(axisEndpoint("frequency", "max", formatFrequency(maxFrequency), margin.left + plotWidth, margin.top + plotHeight + 21, "end", colors.muted));

    if (dualAxis) {
      const axisX = margin.left + plotWidth;
      for (const tick of [-180, -90, 0, 90, 180]) {
        const py = phaseY(tick);
        parts.push(`<line x1="${axisX}" y1="${py}" x2="${axisX + 5}" y2="${py}" stroke="${colors.axis}"/>`);
        parts.push(`<text x="${axisX + 9}" y="${py + 4}" fill="${colors.muted}" font-size="11">${tick}°</text>`);
      }
      parts.push(`<text transform="translate(${this.width - 10} ${margin.top + plotHeight / 2}) rotate(90)" text-anchor="middle" fill="${colors.muted}" font-size="11">相位（°）</text>`);
    }

    parts.push(`<rect x="${margin.left}" y="${margin.top}" width="${plotWidth}" height="${plotHeight}" fill="none" stroke="${colors.axis}" stroke-width="1"/>`);
    parts.push(`<text x="${margin.left + plotWidth / 2}" y="${this.height - 7}" text-anchor="middle" fill="${colors.muted}" font-size="11">频率</text>`);
    const yLabel = this.mode === "xy-db" ? "幅度（dB）" : this.mode === "xy-complex" ? "实部 / 虚部" : "幅值";
    parts.push(`<text transform="translate(14 ${margin.top + plotHeight / 2}) rotate(-90)" text-anchor="middle" fill="${colors.muted}" font-size="11">${yLabel}</text>`);
    if (this.mode !== "xy-db") {
      const hint = this.mode === "xy-complex" ? "实线：实部　虚线：虚部" : "实线：幅值　虚线：相位";
      parts.push(`<text x="${margin.left}" y="${margin.top - 5}" text-anchor="start" fill="${colors.muted}" font-size="10">${hint}</text>`);
    }

    parts.push(`<g clip-path="url(#${this.clipId})">`);
    for (const trace of this.visibleTraces()) {
      const series: Array<{ quantity: TraceQuantity; dashed: boolean; phaseAxis: boolean }> =
        this.mode === "xy-db"
          ? [{ quantity: "db", dashed: false, phaseAxis: false }]
          : this.mode === "xy-complex"
            ? [{ quantity: "real", dashed: false, phaseAxis: false }, { quantity: "imag", dashed: true, phaseAxis: false }]
            : [{ quantity: "magnitude", dashed: false, phaseAxis: false }, { quantity: "phase", dashed: true, phaseAxis: true }];
      for (const item of series) {
        const points = trace.points.map((point) => ({
          x: x(point.frequency),
          y: item.phaseAxis ? phaseY(quantityValue(point, item.quantity)) : y(quantityValue(point, item.quantity)),
        }));
        parts.push(`<path data-trace-path="${trace.id}" data-quantity="${item.quantity}" d="${pathFromPoints(points)}" fill="none" stroke="${colors.trace(trace.id)}" stroke-width="1.9" ${item.dashed ? 'stroke-dasharray="6 4"' : ""} stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
      }
    }
    parts.push("</g>");

    if (this.state.showCursor) {
      const cursorFrequency = Math.min(maxFrequency, Math.max(minFrequency, this.state.cursorFrequency));
      const cursorX = x(cursorFrequency);
      parts.push(`<line x1="${cursorX}" y1="${margin.top}" x2="${cursorX}" y2="${margin.top + plotHeight}" stroke="${colors.muted}" stroke-width="1" stroke-dasharray="4 4"/>`);
      for (const trace of this.visibleTraces()) {
        const value = complexAtFrequency(trace, cursorFrequency);
        const quantities: TraceQuantity[] = this.mode === "xy-db"
          ? ["db"]
          : this.mode === "xy-complex"
            ? ["real", "imag"]
            : ["magnitude", "phase"];
        for (const quantity of quantities) {
          const cursorY = quantity === "phase" ? phaseY(quantityValue(value, quantity)) : y(quantityValue(value, quantity));
          parts.push(`<circle cx="${cursorX}" cy="${cursorY}" r="3.5" fill="${colors.background}" stroke="${colors.trace(trace.id)}" stroke-width="1.8"/>`);
        }
      }
      parts.push(this.cursorReadout(cursorX, this.geometry, cursorFrequency, colors));
    }

    if (this.boxZoom) {
      const left = Math.max(margin.left, Math.min(this.boxZoom.startX, this.boxZoom.currentX));
      const right = Math.min(margin.left + plotWidth, Math.max(this.boxZoom.startX, this.boxZoom.currentX));
      const top = Math.max(margin.top, Math.min(this.boxZoom.startY, this.boxZoom.currentY));
      const bottom = Math.min(margin.top + plotHeight, Math.max(this.boxZoom.startY, this.boxZoom.currentY));
      parts.push(`<rect class="box-zoom-rect" data-box-zoom x="${left}" y="${top}" width="${Math.max(0, right - left)}" height="${Math.max(0, bottom - top)}" pointer-events="none"/>`);
    }

    this.mount(parts, `${this.assignedTraces.join("、")} ${DISPLAY_MODE_LABELS[this.mode]}曲线，横轴为对数频率`);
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

    if (this.mode === "smith") {
      if (this.state.showGrid) {
        for (const resistance of [0, 0.2, 0.5, 1, 2, 5]) {
          const r = radius / (1 + resistance);
          const cx = centerX + radius * resistance / (1 + resistance);
          parts.push(`<circle cx="${cx}" cy="${centerY}" r="${r}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
          if (resistance > 0) {
            const labelX = x((resistance - 1) / (resistance + 1));
            parts.push(`<text x="${labelX}" y="${centerY + 14}" text-anchor="middle" fill="${colors.muted}" font-size="10">${resistance}</text>`);
          }
        }
        parts.push(`<g clip-path="url(#${this.clipId})">`);
        for (const reactance of [0.2, 0.5, 1, 2, 5]) {
          for (const sign of [-1, 1]) {
            const r = radius / reactance;
            const cy = centerY - sign * r;
            parts.push(`<circle cx="${centerX + radius}" cy="${cy}" r="${r}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
          }
        }
        parts.push("</g>");
      }
      parts.push(`<line x1="${centerX - radius}" y1="${centerY}" x2="${centerX + radius}" y2="${centerY}" stroke="${colors.axis}" stroke-width="1"/>`);
    } else {
      if (this.state.showGrid) {
        for (const ring of [0.25, 0.5, 0.75]) {
          parts.push(`<circle cx="${centerX}" cy="${centerY}" r="${radius * ring}" fill="none" stroke="${colors.grid}" stroke-width="1"/>`);
        }
        for (let angle = 0; angle < 360; angle += 30) {
          const radians = angle * Math.PI / 180;
          const px = centerX + Math.cos(radians) * radius;
          const py = centerY - Math.sin(radians) * radius;
          parts.push(`<line x1="${centerX}" y1="${centerY}" x2="${px}" y2="${py}" stroke="${colors.grid}" stroke-width="1"/>`);
          const labelX = centerX + Math.cos(radians) * (radius + 15);
          const labelY = centerY - Math.sin(radians) * (radius + 15) + 3;
          parts.push(`<text x="${labelX}" y="${labelY}" text-anchor="middle" fill="${colors.muted}" font-size="10">${angle}°</text>`);
        }
      }
      parts.push(`<line x1="${centerX - radius}" y1="${centerY}" x2="${centerX + radius}" y2="${centerY}" stroke="${colors.axis}" stroke-width="1"/>`);
      parts.push(`<line x1="${centerX}" y1="${centerY - radius}" x2="${centerX}" y2="${centerY + radius}" stroke="${colors.axis}" stroke-width="1"/>`);
    }

    parts.push(`<circle cx="${centerX}" cy="${centerY}" r="${radius}" fill="none" stroke="${colors.axis}" stroke-width="1.2"/>`);
    parts.push(`<g clip-path="url(#${this.clipId})">`);
    for (const trace of this.visibleTraces()) {
      const points = trace.points.map((point) => ({ x: x(point.real), y: y(point.imag) }));
      this.screenPoints.push(...trace.points.map((point) => ({ frequency: point.frequency, x: x(point.real), y: y(point.imag) })));
      parts.push(`<path data-trace-path="${trace.id}" d="${pathFromPoints(points)}" fill="none" stroke="${colors.trace(trace.id)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`);
    }
    parts.push("</g>");

    if (this.state.showCursor) {
      const frequency = Math.min(
        this.state.viewport.maxFrequency,
        Math.max(this.state.viewport.minFrequency, this.state.cursorFrequency),
      );
      for (const trace of this.visibleTraces()) {
        const point = complexAtFrequency(trace, frequency);
        parts.push(`<circle cx="${x(point.real)}" cy="${y(point.imag)}" r="4" fill="${colors.background}" stroke="${colors.trace(trace.id)}" stroke-width="2"/>`);
      }
      parts.push(this.cursorReadout(this.geometry.right, this.geometry, frequency, colors));
    }

    const description = this.mode === "smith" ? "史密斯圆阻抗轨迹" : "复数极坐标轨迹";
    this.mount(parts, `${this.assignedTraces.join("、")} ${description}`);
  }

  private mount(parts: string[], ariaLabel: string): void {
    const visible = this.visibleTraces();
    if (visible.length === 0) {
      const empty = this.assignedTraces.length === 0;
      const title = empty ? "未添加曲线" : "所有曲线均已隐藏";
      const hint = empty ? "单击标题栏右侧的 + 添加曲线" : "单击曲线标签可重新显示";
      parts.push(`<text data-empty-state x="${this.width / 2}" y="${this.height / 2 - 6}" text-anchor="middle" fill="${this.colors().text}" font-size="14">${title}</text>`);
      parts.push(`<text x="${this.width / 2}" y="${this.height / 2 + 18}" text-anchor="middle" fill="${this.colors().muted}" font-size="11">${hint}</text>`);
    }
    const accessibleLabel = visible.length === 0 ? "空子图，未显示曲线" : ariaLabel;
    this.container.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${this.height}" viewBox="0 0 ${this.width} ${this.height}" role="img" aria-label="${accessibleLabel}" font-family="Segoe UI, Microsoft YaHei UI, PingFang SC, sans-serif">${parts.join("")}</svg>`;
  }

  private reading(trace: Trace, frequency: number): string {
    const point = complexAtFrequency(trace, frequency);
    const complex = `${point.real.toFixed(3)} ${point.imag >= 0 ? "+" : "−"} ${Math.abs(point.imag).toFixed(3)}j`;
    if (this.mode === "xy-db") return `${valueAtFrequency(trace, frequency).toFixed(2)} dB`;
    if (this.mode === "xy-complex" || this.mode === "smith") return complex;
    return `${quantityValue(point, "magnitude").toFixed(3)}  ∠ ${quantityValue(point, "phase").toFixed(1)}°`;
  }

  private cursorReadout(
    cursorX: number,
    geometry: PlotGeometry,
    frequency: number,
    colors: ChartColors,
  ): string {
    const visible = this.visibleTraces();
    if (visible.length === 0) return "";
    const boxWidth = Math.max(116, Math.min(204, geometry.width - 12));
    const boxHeight = 36 + visible.length * 20;
    const preferredX = cursorX + 12 + boxWidth > geometry.right ? cursorX - boxWidth - 12 : cursorX + 12;
    const boxX = Math.max(geometry.left + 6, Math.min(preferredX, geometry.right - boxWidth - 6));
    const boxY = Math.max(6, Math.min(geometry.top + 8, this.height - boxHeight - 6));
    const rows = visible
      .map((trace, index) => {
        return `<text x="${boxX + 10}" y="${boxY + 43 + index * 20}" fill="${colors.trace(trace.id)}" font-size="11" font-weight="600">${trace.label}</text><text x="${boxX + boxWidth - 10}" y="${boxY + 43 + index * 20}" text-anchor="end" fill="${colors.text}" font-size="11">${this.reading(trace, frequency)}</text>`;
      })
      .join("");
    return `<g><rect x="${boxX}" y="${boxY}" width="${boxWidth}" height="${boxHeight}" rx="6" fill="${colors.panel}" stroke="${colors.axis}"/><text x="${boxX + 10}" y="${boxY + 21}" fill="${colors.muted}" font-size="11">${formatFrequency(frequency)}</text>${rows}</g>`;
  }

  private colors(): ChartColors {
    const style = getComputedStyle(document.documentElement);
    const read = (name: string): string => style.getPropertyValue(name).trim();
    return {
      background: read("--chart-bg"),
      panel: read("--surface-raised"),
      grid: read("--chart-grid"),
      axis: read("--chart-axis"),
      text: read("--text-primary"),
      muted: read("--text-secondary"),
      trace: (id) => traceColor(id, document.documentElement.dataset.effectiveTheme === "dark"),
    };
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
      const shift = deltaX / this.geometry.width * Math.log10(source.maxFrequency / source.minFrequency);
      next.minFrequency = 10 ** (Math.log10(source.minFrequency) - shift);
      next.maxFrequency = 10 ** (Math.log10(source.maxFrequency) - shift);
    }
    if (!this.state.valueLocked) {
      const shift = deltaY / this.geometry.height * (source.maxDb - source.minDb);
      next.minDb = source.minDb + shift;
      next.maxDb = source.maxDb + shift;
    }
    this.state.viewport = next;
    this.render();
    this.callbacks.onChange();
  };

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
    if (!event.isPrimary || (event.button !== 0 && event.button !== 2) || this.pan || this.boxZoom || this.mode === "smith" || this.mode === "polar") return;
    if (this.state.frequencyLocked && this.state.valueLocked) return;
    if (event.target instanceof Element && event.target.closest(".axis-endpoint")) return;
    const svg = this.svg;
    if (!svg) return;
    const bounds = svg.getBoundingClientRect();
    const localX = (event.clientX - bounds.left) * this.width / bounds.width;
    const localY = (event.clientY - bounds.top) * this.height / bounds.height;
    if (
      localX < this.geometry.left || localX > this.geometry.right
      || localY < this.geometry.top || localY > this.geometry.bottom
    ) return;
    if (event.button === 2) {
      this.boxZoom = {
        pointerId: event.pointerId,
        startX: localX,
        startY: localY,
        currentX: localX,
        currentY: localY,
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
      };
      this.container.classList.add("is-panning");
    }
    this.container.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  private handlePointerMove = (event: PointerEvent): void => {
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
      return;
    }
    if (!this.state.showCursor || (event.target instanceof Element && event.target.closest(".axis-endpoint"))) return;
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => {
      const svg = this.svg;
      if (!svg) return;
      const bounds = svg.getBoundingClientRect();
      if (bounds.width === 0 || bounds.height === 0) return;
      const localX = (event.clientX - bounds.left) * this.width / bounds.width;
      const localY = (event.clientY - bounds.top) * this.height / bounds.height;
      if (this.mode === "smith" || this.mode === "polar") {
        let nearest: ScreenPoint | undefined;
        let distance = Infinity;
        for (const point of this.screenPoints) {
          const candidate = (point.x - localX) ** 2 + (point.y - localY) ** 2;
          if (candidate < distance) {
            distance = candidate;
            nearest = point;
          }
        }
        if (nearest) this.state.cursorFrequency = nearest.frequency;
      } else {
        const ratio = Math.min(1, Math.max(0, (localX - this.geometry.left) / this.geometry.width));
        const { minFrequency, maxFrequency } = this.state.viewport;
        this.state.cursorFrequency = 10 ** (Math.log10(minFrequency) + ratio * Math.log10(maxFrequency / minFrequency));
      }
      this.render();
      this.callbacks.onChange();
    });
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
          const logMin = Math.log10(box.viewport.minFrequency);
          const logRange = Math.log10(box.viewport.maxFrequency / box.viewport.minFrequency);
          next.minFrequency = 10 ** (logMin + (left - this.geometry.left) / this.geometry.width * logRange);
          next.maxFrequency = 10 ** (logMin + (right - this.geometry.left) / this.geometry.width * logRange);
        }
        if (!this.state.valueLocked) {
          const valueRange = box.viewport.maxDb - box.viewport.minDb;
          next.minDb = box.viewport.maxDb - (bottom - this.geometry.top) / this.geometry.height * valueRange;
          next.maxDb = box.viewport.maxDb - (top - this.geometry.top) / this.geometry.height * valueRange;
        }
      }
    }
    this.boxZoom = null;
    this.container.classList.remove("is-box-zooming");
    if (this.container.hasPointerCapture(event.pointerId)) this.container.releasePointerCapture(event.pointerId);
    if (next) {
      this.state.viewport = next;
      this.state.cursorFrequency = Math.min(next.maxFrequency, Math.max(next.minFrequency, this.state.cursorFrequency));
    }
    this.render();
    if (next) this.callbacks.onChange();
  }

  private handlePointerEnd = (event: PointerEvent): void => {
    if (this.boxZoom?.pointerId === event.pointerId) {
      this.finishBoxZoom(event);
      return;
    }
    if (this.pan?.pointerId !== event.pointerId) return;
    this.updatePan();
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
    if (!target) return;
    event.preventDefault();
    event.stopPropagation();
    this.callbacks.onSelect();
    this.callbacks.onEditAxis(target.axis, target.bound);
  };

  private handleWheel = (event: WheelEvent): void => {
    event.preventDefault();
    this.callbacks.onSelect();
    this.zoom(event.deltaY > 0 ? 1.12 : 0.88);
  };
}
