const TOUCHSTONE_EXTENSION = /\.s(\d+)p$/i;

/** 从 .s1p、.s2p 等 Touchstone 文件扩展名推断端口数。 */
export function portCountFromFileName(fileName: string): number | null {
  const match = TOUCHSTONE_EXTENSION.exec(fileName.trim());
  if (!match) return null;

  const portCount = Number(match[1]);
  return Number.isSafeInteger(portCount) && portCount > 0 ? portCount : null;
}
