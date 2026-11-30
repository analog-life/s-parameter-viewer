import { t } from "../i18n";
import type { TraceId } from "../core/chart/model";
import type { PlotLayout } from "../core/chart/layout";
import {
  type MixedModeConfig,
  type MixedModeData,
  type MixedModePortConfig,
} from "../core/mixed-mode";

/** 奇数端口默认采用 balun 形式，偶数端口默认相邻全配对。 */
export function defaultMixedModeConfig(portCount: number): MixedModeConfig {
  const ports: MixedModePortConfig[] = [];
  let firstPairPort = 1;
  if (portCount % 2 === 1) {
    ports.push({ kind: "single", port: 1 });
    firstPairPort = 2;
  }
  for (let port = firstPairPort; port <= portCount; port += 2) {
    ports.push({ kind: "pair", positive: port, negative: port + 1 });
  }
  return { ports };
}

function traceId(output: string, input: string): TraceId {
  return `S_${output}_${input}`;
}

function arrangePlots(ids: TraceId[], layout: PlotLayout): TraceId[][] {
  const [a, b, c, d] = ids;
  const available = ids.filter(Boolean);
  if (layout === "1") return [available];
  if (layout === "1x2" || layout === "2x1") return [[a, c].filter(Boolean), [b, d].filter(Boolean)];
  return [[a].filter(Boolean), [b].filter(Boolean), [c].filter(Boolean), [d].filter(Boolean)];
}

/** 混合模默认优先显示差模二端口；balun 显示输入反射、差模传输、差模反射和共模泄漏。 */
export function defaultMixedModePlots(data: MixedModeData, layout: PlotLayout): TraceId[][] {
  const singles = data.ports.filter((port) => port.kind === "single");
  const differential = data.ports.filter((port) => port.kind === "differential");
  const common = data.ports.filter((port) => port.kind === "common");
  let ids: TraceId[];
  if (differential.length >= 2) {
    ids = [
      traceId(differential[0].id, differential[0].id),
      traceId(differential[0].id, differential[1].id),
      traceId(differential[1].id, differential[0].id),
      traceId(differential[1].id, differential[1].id),
    ];
  } else if (differential.length === 1 && singles.length > 0) {
    ids = [
      traceId(singles[0].id, singles[0].id),
      traceId(common[0].id, singles[0].id),
      traceId(differential[0].id, singles[0].id),
      traceId(differential[0].id, differential[0].id),
    ];
  } else if (differential.length === 1) {
    ids = [
      traceId(differential[0].id, differential[0].id),
      traceId(differential[0].id, common[0].id),
      traceId(common[0].id, differential[0].id),
      traceId(common[0].id, common[0].id),
    ];
  } else if (singles.length >= 2) {
    ids = [
      traceId(singles[0].id, singles[0].id),
      traceId(singles[0].id, singles[1].id),
      traceId(singles[1].id, singles[0].id),
      traceId(singles[1].id, singles[1].id),
    ];
  } else {
    ids = [traceId(singles[0].id, singles[0].id)];
  }
  return arrangePlots(ids, layout);
}

export function mixedModeMapping(data: MixedModeData): string {
  return data.ports.map((port) => {
    if (port.kind === "single") return `${port.id}=${port.physicalPorts[0]}`;
    return `${port.id}=${port.physicalPorts[0]}+/${port.physicalPorts[1]}−`;
  }).join(" · ");
}

function portOptions(portCount: number, selected: number): string {
  return Array.from({ length: portCount }, (_, index) => index + 1)
    .map((port) => `<option value="${port}" ${port === selected ? "selected" : ""}>${t("端口", "Port")} ${port}</option>`)
    .join("");
}

export function pairingRowsMarkup(config: MixedModeConfig, portCount: number): string {
  return config.ports.map((item, index) => {
    const pair = item.kind === "pair";
    const logicalLabel = pair
      ? `D${config.ports.slice(0, index + 1).filter((entry) => entry.kind === "pair").length}`
      : `SE${config.ports.slice(0, index + 1).filter((entry) => entry.kind === "single").length}`;
    return `<div class="pairing-row" data-pairing-row="${index}">
      <span class="pairing-logical-id">${logicalLabel}</span>
      <select class="pairing-kind" data-pairing-kind aria-label="${t(`第 ${index + 1} 行配置类型`, `Configuration type for row ${index + 1}`)}">
        <option value="single" ${pair ? "" : "selected"}>${t("单端", "Single-ended")}</option>
        <option value="pair" ${pair ? "selected" : ""}>${t("差分对", "Differential pair")}</option>
      </select>
      <div class="pairing-physical-ports">
        ${pair ? `
          <select data-pairing-positive aria-label="${t("差分对正端", "Positive side of differential pair")}">${portOptions(portCount, item.positive)}</select>
          <span aria-hidden="true">+ / −</span>
          <select data-pairing-negative aria-label="${t("差分对负端", "Negative side of differential pair")}">${portOptions(portCount, item.negative)}</select>
        ` : `<select data-pairing-single aria-label="${t("单端物理端口", "Single-ended physical port")}">${portOptions(portCount, item.port)}</select>`}
      </div>
      <button class="pairing-remove" type="button" data-remove-pairing-row="${index}" aria-label="${t(`删除第 ${index + 1} 行`, `Remove row ${index + 1}`)}" title="${t("删除配置行", "Remove configuration row")}" ${config.ports.length === 1 ? "disabled" : ""}><i data-lucide="x" aria-hidden="true"></i></button>
    </div>`;
  }).join("");
}

export function readPairingConfig(container: HTMLElement): MixedModeConfig {
  const ports = Array.from(container.querySelectorAll<HTMLElement>("[data-pairing-row]")).map<MixedModePortConfig>((row) => {
    const kind = row.querySelector<HTMLSelectElement>("[data-pairing-kind]")?.value;
    if (kind === "single") {
      const port = Number(row.querySelector<HTMLSelectElement>("[data-pairing-single]")?.value);
      return { kind, port };
    }
    if (kind === "pair") {
      return {
        kind,
        positive: Number(row.querySelector<HTMLSelectElement>("[data-pairing-positive]")?.value),
        negative: Number(row.querySelector<HTMLSelectElement>("[data-pairing-negative]")?.value),
      };
    }
    throw new Error(t("配对配置行缺少有效类型。", "The port configuration row has no valid type."));
  });
  return { ports };
}
