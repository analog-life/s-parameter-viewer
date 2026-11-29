import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

for (const [portCount, name] of [[11, "eleven-port.s11p"], [16, "sixteen-port.s16p"]]) {
  const lines = ["! 非互易高端口测试矩阵：实部为 100 × 行号 + 列号。", "# Hz S RI R 50", "1000000"];
  for (let row = 1; row <= portCount; row += 1) {
    const values = [];
    for (let column = 1; column <= portCount; column += 1) values.push(`${100 * row + column} 0`);
    lines.push(values.join(" "));
  }
  await writeFile(path.join(projectRoot, "tests/fixtures", name), `${lines.join("\n")}\n`, "utf8");
}
