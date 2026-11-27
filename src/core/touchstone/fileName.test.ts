import { describe, expect, it } from "vitest";
import { portCountFromFileName } from "./fileName";

describe("portCountFromFileName", () => {
  it("读取标准 Touchstone 扩展名中的端口数", () => {
    expect(portCountFromFileName("one-port.s1p")).toBe(1);
    expect(portCountFromFileName("tests/fixtures/two-port.s2p")).toBe(2);
    expect(portCountFromFileName("amplifier.S4P")).toBe(4);
    expect(portCountFromFileName("  switch.s12p  ")).toBe(12);
  });

  it("拒绝非 Touchstone 或无效的扩展名", () => {
    expect(portCountFromFileName("network.txt")).toBeNull();
    expect(portCountFromFileName("network.s0p")).toBeNull();
    expect(portCountFromFileName("network.s2p.zip")).toBeNull();
    expect(portCountFromFileName("")).toBeNull();
  });
});
