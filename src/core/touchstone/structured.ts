import { t } from "../../i18n";
import { lineError, readNumbers, type SourceLine } from "./syntax";

export type MatrixFormat = "full" | "lower" | "upper";
type TwoPortOrder = "21_12" | "12_21";

export interface StructuredTouchstone {
  option: SourceLine;
  portCount: number;
  pointCount: number;
  matrix: MatrixFormat;
  twoPortOrder?: TwoPortOrder;
  references?: number[];
  mixedModePorts?: string[];
  network: SourceLine[];
  noise: SourceLine[];
  noiseCount?: number;
}

function readKeyword(text: string): { name: string; argument: string } | null {
  const match = /^\[([^\]]+)\](?:\s+(.*))?$/.exec(text);
  return match ? { name: match[1].toLowerCase(), argument: match[2] ?? "" } : null;
}

function requiredKeyword(name: string): Error {
  return new Error(t(`Touchstone 文件缺少 [${name}]。`, `The Touchstone file is missing [${name}].`));
}

function positiveInteger(source: SourceLine, keyword: string): number {
  const count = Number(source.text);
  if (!/^\d+$/.test(source.text) || !Number.isSafeInteger(count) || count < 1) {
    throw lineError(source.line, `[${keyword}] 必须是正整数。`, `[${keyword}] must be a positive integer.`);
  }
  return count;
}

function readMixedModePorts(source: SourceLine, portCount: number, references?: readonly number[]): string[] {
  const order = source.text.toUpperCase().replace(/\s*,\s*/g, ",");
  const descriptors = order ? order.split(/\s+/) : [];
  const used = new Set<number>();
  const differential = new Set<string>();
  const common = new Set<string>();
  const invalid = () => lineError(source.line, "[Mixed-Mode Order] 与端口数、配对或参考阻抗不符。",
    "[Mixed-Mode Order] does not match the port count, port pairs or reference resistances.");
  if (descriptors.length !== portCount) throw invalid();
  for (const descriptor of descriptors) {
    const match = /^([SDC])(\d+)(?:,(\d+))?$/.exec(descriptor);
    if (!match) throw invalid();
    const [, kind, first, second] = match;
    const positive = Number(first);
    const negative = Number(second);
    if (positive < 1 || positive > portCount) throw invalid();
    if (kind === "S") {
      if (second || used.has(positive)) throw invalid();
      used.add(positive);
      continue;
    }
    if (!second || negative < 1 || negative > portCount || positive === negative) throw invalid();
    const pairs = kind === "D" ? differential : common;
    const pair = `${Math.min(positive, negative)},${Math.max(positive, negative)}`;
    if (pairs.has(pair)) throw invalid();
    if (references && references[positive - 1] !== references[negative - 1]) throw invalid();
    pairs.add(pair);
  }
  for (const pair of differential) {
    if (!common.has(pair)) throw invalid();
    for (const port of pair.split(",").map(Number)) {
      if (used.has(port)) throw invalid();
      used.add(port);
    }
  }
  if (used.size !== portCount || common.size !== differential.size) throw invalid();
  return descriptors;
}

/** Read the section boundaries and metadata before interpreting any matrix values. */
export function readStructuredTouchstone(lines: readonly SourceLine[]): StructuredTouchstone {
  const version = readKeyword(lines[0].text);
  if (version?.name !== "version") throw requiredKeyword("Version");
  if (version.argument !== "2.0" && version.argument !== "2.1") {
    throw lineError(lines[0].line, `不支持 Touchstone 版本“${version.argument}”。`, `Unsupported Touchstone version “${version.argument}”.`);
  }
  const option = lines[1];
  if (!option?.text.startsWith("#")) {
    throw new Error(t("Touchstone 2.x 文件需要在 [Version] 之后提供选项行（#）。",
      "Touchstone 2.x requires an option line (#) after [Version]."));
  }
  const ports = lines[2] && readKeyword(lines[2].text);
  if (ports?.name !== "number of ports") throw requiredKeyword("Number of Ports");
  const portCount = positiveInteger({ text: ports.argument, line: lines[2].line }, "Number of Ports");
  const headers = new Map<string, SourceLine>();
  const network: SourceLine[] = [];
  const noise: SourceLine[] = [];
  let section: "header" | "information" | "network" | "noise" | "end" = "header";
  let continuedHeader: SourceLine | undefined;
  let noiseSeen = false;
  for (const source of lines.slice(3)) {
    const keyword = readKeyword(source.text);
    if (section === "information") {
      if (keyword?.name === "end information" && !keyword.argument) section = "header";
      continue;
    }
    if (section !== "end" && source.text.startsWith("#")) continue;
    if (!keyword) {
      if (section === "network") network.push(source);
      else if (section === "noise") noise.push(source);
      else if (continuedHeader) continuedHeader.text += ` ${source.text}`;
      else throw lineError(source.line, "数据出现在无效位置。", "Data appears outside a valid section.");
      continue;
    }
    continuedHeader = undefined;
    const { name, argument } = keyword;
    if (section === "header" && !argument && name === "begin information" && !headers.has(name)) {
      headers.set(name, source);
      section = "information";
    } else if (section === "header" && !argument && name === "network data") {
      section = "network";
    } else if (section === "network" && !argument && name === "noise data") {
      section = "noise";
      noiseSeen = true;
    } else if ((section === "network" || section === "noise") && !argument && name === "end") {
      section = "end";
    } else if (section === "header" && !headers.has(name) && [
      "number of frequencies", "number of noise frequencies", "reference", "matrix format", "two-port data order", "mixed-mode order",
    ].includes(name)) {
      const header = { text: argument, line: source.line };
      headers.set(name, header);
      if (name === "reference" || name === "mixed-mode order") continuedHeader = header;
    } else {
      throw lineError(source.line, `关键字 [${name}] 无效、重复或位置错误。`, `Invalid, duplicate or misplaced keyword [${name}].`);
    }
  }
  if (section === "information") throw requiredKeyword("End Information");
  if (section === "header") throw requiredKeyword("Network Data");
  if (section !== "end") throw requiredKeyword("End");
  const frequencyHeader = headers.get("number of frequencies");
  if (!frequencyHeader) throw requiredKeyword("Number of Frequencies");
  const pointCount = positiveInteger(frequencyHeader, "Number of Frequencies");

  const orderHeader = headers.get("two-port data order");
  if (portCount === 2 && !orderHeader) throw requiredKeyword("Two-Port Data Order");
  const order = orderHeader?.text;
  const twoPortOrder = order === "21_12" || order === "12_21" ? order : undefined;
  if (orderHeader && (portCount !== 2 || !twoPortOrder)) {
    throw lineError(orderHeader.line, "[Two-Port Data Order] 仅用于两端口文件，值应为 21_12 或 12_21。",
      "[Two-Port Data Order] must be 21_12 or 12_21 and is valid only for two-port files.");
  }

  const matrixHeader = headers.get("matrix format");
  const matrix = matrixHeader?.text.toLowerCase() ?? "full";
  if (matrix !== "full" && matrix !== "lower" && matrix !== "upper") {
    throw lineError(matrixHeader!.line, "[Matrix Format] 应为 Full、Lower 或 Upper。", "[Matrix Format] must be Full, Lower or Upper.");
  }

  const referenceHeader = headers.get("reference");
  let references: number[] | undefined;
  if (referenceHeader) {
    const values = referenceHeader.text.trim();
    references = values ? readNumbers([{ ...referenceHeader, text: values }]).map(({ value }) => value) : [];
    if (references.length !== portCount || references.some((value) => value <= 0)) {
      throw lineError(referenceHeader.line, `[Reference] 需要 ${portCount} 个正数参考阻抗。`,
        `[Reference] requires ${portCount} positive reference resistances.`);
    }
  }
  const mixedModeHeader = headers.get("mixed-mode order");
  const mixedModePorts = mixedModeHeader && readMixedModePorts(mixedModeHeader, portCount, references);
  const noiseHeader = headers.get("number of noise frequencies");
  const noiseCount = noiseHeader && positiveInteger(noiseHeader, "Number of Noise Frequencies");
  if ((noiseHeader || noiseSeen) && (portCount !== 2 || !noiseCount || noise.length === 0)) {
    throw new Error(t("噪声数据需要两端口、[Number of Noise Frequencies] 和 [Noise Data]。",
      "Noise data requires two ports, [Number of Noise Frequencies] and [Noise Data]."));
  }
  return { option, portCount, pointCount, matrix, twoPortOrder, references, mixedModePorts, network, noise, noiseCount };
}
