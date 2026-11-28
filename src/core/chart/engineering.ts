const INPUT = /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?)\s*(.*?)\s*$/i;

/** 解析 u、m、k、M、G 工程前缀，并允许附加 Hz 或 dB 单位。 */
export function parseEngineeringValue(input: string): number {
  const match = INPUT.exec(input);
  if (!match) throw new Error("请输入有效数值，例如 100 k、2 G 或 -40 dB。");

  let suffix = match[2];
  let scale = 1;
  const prefix = suffix[0];
  const scales: Record<string, number> = {
    u: 1e-6,
    "µ": 1e-6,
    "μ": 1e-6,
    m: 1e-3,
    k: 1e3,
    M: 1e6,
    G: 1e9,
  };
  if (prefix && scales[prefix] !== undefined) {
    scale = scales[prefix];
    suffix = suffix.slice(1).trim();
  }
  if (suffix && !["hz", "db", "°"].includes(suffix.toLowerCase())) {
    throw new Error("仅支持 u、m、k、M、G 前缀，以及可选的 Hz、dB 或 ° 单位。");
  }

  const value = Number(match[1]) * scale;
  if (!Number.isFinite(value)) throw new Error("输入数值超出有效范围。");
  return value;
}
