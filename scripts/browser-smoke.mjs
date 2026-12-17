import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workspaceRoot = path.resolve(projectRoot, "../..");
const screenshots = path.join(workspaceRoot, ".tmp-shots");
const appUrl = process.env.APP_URL ?? "http://127.0.0.1:7117/";
const browserCandidates = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
].filter(Boolean);
const executablePath = browserCandidates.find((candidate) => existsSync(candidate));
if (!executablePath) throw new Error("找不到 Chrome 或 Edge，可通过 CHROME_PATH 指定浏览器。 ");

await mkdir(screenshots, { recursive: true });
const browser = await chromium.launch({ executablePath, headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: "light",
  acceptDownloads: true,
  permissions: ["clipboard-read", "clipboard-write"],
});
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];
const badResponses = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => pageErrors.push(error.message));
page.on("requestfailed", (request) => failedRequests.push(`${request.method()} ${request.url()}`));
page.on("response", (response) => {
  if (response.status() >= 400) badResponses.push(`${response.status()} ${response.url()}`);
});

async function screenshot(name) {
  await page.screenshot({
    path: path.join(screenshots, `sp-viewer-${name}.png`),
    fullPage: true,
    animations: "disabled",
  });
}

async function assertChartsMatchContainers() {
  await page.waitForFunction(() => {
    const containers = Array.from(document.querySelectorAll(".chart-canvas"));
    return containers.length > 0 && containers.every((container) => {
      const svg = container.querySelector("svg");
      if (!svg) return false;
      const width = Number(svg.getAttribute("viewBox").split(" ")[2]);
      const height = Number(svg.getAttribute("viewBox").split(" ")[3]);
      return Math.abs(container.clientWidth - width) <= 1 && Math.abs(container.clientHeight - height) <= 1;
    });
  });
}

async function assertLayout(expected) {
  const actual = await page.locator(".subplot").evaluateAll((plots) => plots.map((plot) =>
    Array.from(plot.querySelectorAll("[data-trace]")).map((item) => item.dataset.trace),
  ));
  assert.deepEqual(actual, expected);
  await assertChartsMatchContainers();
}

async function selectMode(mode) {
  await page.locator("#display-mode").selectOption(mode);
  assert.equal(await page.locator("#display-mode").inputValue(), mode);
}

async function yAxisLabels(chartId) {
  return page.locator(`#chart-${chartId} svg [data-y-tick]`).allTextContents();
}

async function tracePointClient(traceId, fraction = 0.45) {
  const point = await page.locator(`#chart-0 path[data-trace-path="${traceId}"]`).evaluate((path, position) => {
    const svg = path.ownerSVGElement;
    const bounds = svg.getBoundingClientRect();
    const viewBox = svg.getAttribute("viewBox").split(" ").map(Number);
    const length = path.getTotalLength();
    const point = path.getPointAtLength(length * position);
    return {
      x: bounds.x + point.x * bounds.width / viewBox[2],
      y: bounds.y + point.y * bounds.height / viewBox[3],
    };
  }, fraction);
  assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y));
  return point;
}

async function markerFrequency(id) {
  return Number(await page.locator(`#chart-0 [data-marker-id="${id}"]`).getAttribute("data-frequency"));
}

async function verticalFrequency(id = 1) {
  return Number(await page.locator(`#chart-0 [data-vertical-line][data-ruler-id="${id}"]`).getAttribute("data-frequency"));
}

async function assertRulerLabelSpacing(chartId = 0) {
  const boxes = await page.locator(`#chart-${chartId}`).evaluate((chart) => {
    const ruler = chart.querySelector("[data-vertical-frequency]");
    const title = chart.querySelector('[data-axis-title="frequency"]');
    if (!ruler || !title) return null;
    const rulerBox = ruler.getBoundingClientRect();
    const titleBox = title.getBoundingClientRect();
    return {
      ruler: { left: rulerBox.left, right: rulerBox.right, top: rulerBox.top, bottom: rulerBox.bottom },
      title: { left: titleBox.left, right: titleBox.right, top: titleBox.top, bottom: titleBox.bottom },
    };
  });
  assert.ok(boxes, "子图应同时具有标尺频率标签和频率轴标题");
  const overlap = boxes.ruler.left < boxes.title.right && boxes.ruler.right > boxes.title.left
    && boxes.ruler.top < boxes.title.bottom && boxes.ruler.bottom > boxes.title.top;
  assert.equal(overlap, false, `标尺标签与频率轴标题重叠：${JSON.stringify(boxes)}`);
}

async function openFixture(name) {
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.locator('.tool-button[data-action="open"]').click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(path.join(projectRoot, "tests/fixtures", name));
  await page.waitForFunction((fileName) =>
    document.querySelector("#status-message")?.textContent?.startsWith(`已加载 ${fileName}`), name);
}

async function editAxis(axis, bound, value) {
  await page.locator(`#chart-0 .axis-endpoint[data-axis="${axis}"][data-bound="${bound}"]`).dblclick();
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  await page.locator("#axis-range-input").fill(value);
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
}

async function contrastMetrics() {
  return page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    const toRgb = (css) => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = css;
      context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
    };
    const luminance = (rgb) => {
      const values = rgb.map((value) => {
        const channel = value / 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      return values[0] * 0.2126 + values[1] * 0.7152 + values[2] * 0.0722;
    };
    const ratio = (foreground, background) => {
      const first = luminance(toRgb(foreground));
      const second = luminance(toRgb(background));
      return Number(((Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05)).toFixed(2));
    };
    // Custom properties may contain var()/light-dark(); resolve them through a probe element.
    const read = (name) => {
      const probe = document.createElement("span");
      probe.style.color = `var(${name})`;
      probe.style.position = "absolute";
      probe.style.visibility = "hidden";
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    const surface = read("--surface-raised");
    const chart = read("--chart-bg");
    return {
      text: ratio(read("--text-primary"), surface),
      secondary: ratio(read("--text-secondary"), surface),
      s11: ratio(read("--trace-s11"), chart),
      s12: ratio(read("--trace-s12"), chart),
      s21: ratio(read("--trace-s21"), chart),
      s22: ratio(read("--trace-s22"), chart),
    };
  });
}

function assertContrast(metrics) {
  assert.ok(metrics.text >= 4.5);
  assert.ok(metrics.secondary >= 4.5);
  for (const trace of ["s11", "s12", "s21", "s22"]) assert.ok(metrics[trace] >= 3);
}

try {
  await page.goto(appUrl, { waitUntil: "networkidle" });
  assert.equal(await page.title(), "S 参数文件阅读器");
  assert.equal(await page.locator("[data-menu]").count(), 5);
  assert.equal(await page.locator(".subplot").count(), 1);
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 4);
  await assertLayout([["S11", "S12", "S21", "S22"]]);
  await assertRulerLabelSpacing();
  const lightContrast = await contrastMetrics();
  assertContrast(lightContrast);
  await screenshot("single-light");

  await page.locator('[data-remove-trace="S11"]').click();
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 3);
  assert.equal(await page.locator('[data-trace="S11"]').count(), 0);
  await page.locator('[data-add-trace="0"]').click();
  assert.equal(await page.locator("#trace-dialog").isVisible(), true);
  assert.match(await page.locator("#trace-dialog-title").textContent(), /子图 1/);
  assert.equal(await page.locator('[data-add-trace-id="S11"]').count(), 1);
  assert.equal(await page.locator('[data-add-trace-id="S12"]').count(), 0);
  await screenshot("add-trace-dialog");
  await page.locator('[data-add-trace-id="S11"]').click();
  assert.equal(await page.locator("#trace-dialog").isVisible(), true);
  assert.equal(await page.locator('[data-add-trace-id="S11"]').count(), 0);
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator("#trace-dialog").isVisible(), false);
  await assertLayout([["S12", "S21", "S22", "S11"]]);
  await page.keyboard.press("u");
  await assertLayout([["S12", "S21", "S22"]]);
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 3);
  await page.keyboard.press("u");
  await assertLayout([["S11", "S12", "S21", "S22"]]);
  assert.equal(await page.locator('[data-trace="S11"]').getAttribute("aria-pressed"), "true");
  await page.locator('[data-trace="S11"]').click();
  assert.equal(await page.locator('[data-trace="S11"]').getAttribute("aria-pressed"), "false");
  await page.keyboard.press("u");
  assert.equal(await page.locator('[data-trace="S11"]').getAttribute("aria-pressed"), "true");
  await screenshot("curve-controls");

  await page.locator('[data-menu="file"]').click();
  assert.equal(await page.locator("#menu-file").isVisible(), true);
  await page.keyboard.press("Escape");

  await page.locator('.tool-button[data-action="layout-1x2"]').click();
  await assertLayout([["S11", "S21"], ["S12", "S22"]]);
  const horizontalPlots = await page.locator(".subplot").evaluateAll((plots) => plots.map((plot) => plot.getBoundingClientRect().x));
  assert.ok(horizontalPlots[1] > horizontalPlots[0]);
  assert.equal(await page.locator('.tool-button[data-action="layout-1x2"]').getAttribute("aria-pressed"), "true");
  await screenshot("layout-1x2");

  await page.locator('[data-menu="chart"]').click();
  await page.locator('#menu-chart [data-action="layout-2x1"]').click();
  await assertLayout([["S11", "S21"], ["S12", "S22"]]);
  const verticalPlots = await page.locator(".subplot").evaluateAll((plots) => plots.map((plot) => plot.getBoundingClientRect().y));
  assert.ok(verticalPlots[1] > verticalPlots[0]);

  await page.keyboard.press("Control+4");
  await assertLayout([["S11"], ["S12"], ["S21"], ["S22"]]);
  const gridPlots = await page.locator(".subplot").evaluateAll((plots) => plots.map((plot) => {
    const bounds = plot.getBoundingClientRect();
    return { x: bounds.x, y: bounds.y };
  }));
  assert.ok(gridPlots[1].x > gridPlots[0].x && Math.abs(gridPlots[1].y - gridPlots[0].y) < 2);
  assert.ok(gridPlots[2].y > gridPlots[0].y && Math.abs(gridPlots[2].x - gridPlots[0].x) < 2);
  await screenshot("layout-2x2");

  await page.locator('[data-add-trace="1"]').click();
  await page.locator('[data-add-trace-id="S11"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S11"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S11"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S12"]').count(), 1);
  await page.locator('.subplot[data-plot-index="1"] [data-remove-trace="S11"]').click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S11"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S11"]').count(), 0);

  await page.locator('[data-select-plot="1"]').click();
  assert.equal(await page.locator('[data-plot-index="1"].subplot').getAttribute("data-selected"), "true");
  assert.match(await page.locator("#active-plot-label").textContent(), /子图 2/);
  const linearDbPath = await page.locator('#chart-1 path[data-trace-path="S12"]').getAttribute("d");
  assert.deepEqual(await page.locator("#chart-1 [data-x-tick]").allTextContents(), ["500 MHz", "1.00 GHz", "1.50 GHz"]);
  await selectMode("xy-logdb");
  assert.equal(await page.locator('#chart-1 path[data-quantity="db"]').count(), 1);
  assert.match(await page.locator('[data-mode-label="1"]').textContent(), /LogdB/);
  assert.notEqual(await page.locator('#chart-1 path[data-trace-path="S12"]').getAttribute("d"), linearDbPath);
  assert.deepEqual(await page.locator("#chart-1 [data-x-tick]").allTextContents(), ["10M", "100M", "1G"]);
  assert.equal(await page.locator('#chart-1 .axis-endpoint[data-axis="frequency"][data-bound="min"]').textContent(), "1M");
  assert.equal(await page.locator('#chart-1 .axis-endpoint[data-axis="frequency"][data-bound="max"]').textContent(), "2G");
  const logDbRange = await page.locator("#range-label").textContent();
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  assert.notEqual(await page.locator("#range-label").textContent(), logDbRange);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), logDbRange);
  await screenshot("xy-logdb");

  await selectMode("xy-complex");
  assert.equal(await page.locator('#chart-1 path[data-quantity="real"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-quantity="imag"]').count(), 1);
  assert.match(await page.locator('[data-mode-label="0"]').textContent(), /dB/);
  assert.match(await page.locator('[data-mode-label="1"]').textContent(), /实部/);
  await screenshot("xy-complex");

  await selectMode("xy-magnitude-phase");
  assert.equal(await page.locator('#chart-1 path[data-quantity="magnitude"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-quantity="phase"]').count(), 1);
  assert.match(await page.locator("#chart-1 svg").getAttribute("aria-label"), /幅值/);
  await screenshot("xy-magnitude-phase");

  await selectMode("smith");
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S12"]').count(), 1);
  assert.match(await page.locator("#chart-1 svg").getAttribute("aria-label"), /史密斯圆/);
  assert.equal(await page.locator("#chart-1 [data-reflection-circle]").count(), 5);
  assert.deepEqual(await page.locator("#chart-1 [data-resistance-label]").allTextContents(), ["r=0", "r=0.2", "r=0.5", "r=1", "r=2", "r=5"]);
  assert.deepEqual(await page.locator("#chart-1 [data-reactance-label]").allTextContents(), [
    "−0.2j", "+0.2j", "−0.5j", "+0.5j", "−1j", "+1j", "−2j", "+2j", "−5j", "+5j",
  ]);
  assert.ok((await page.locator("#chart-1 [data-reflection-label]").allTextContents()).includes("|Γ|=0.6"));
  const smithPath = await page.locator('#chart-1 path[data-trace-path="S12"]').getAttribute("d");
  await page.locator("#chart-1 svg").hover({ position: { x: 160, y: 100 } });
  const smithRange = await page.locator("#range-label").textContent();
  await page.mouse.wheel(0, -100);
  assert.equal(await page.locator("#range-label").textContent(), smithRange, "史密斯圆滚轮不得修改隐藏 XY 视口");
  await page.keyboard.press("u");
  assert.equal(await page.locator("#display-mode").inputValue(), "xy-magnitude-phase", "史密斯圆滚轮不应写入撤销历史");
  await selectMode("smith");
  await page.locator("#chart-1 svg").hover({ position: { x: 160, y: 100 } });
  await screenshot("smith");

  await selectMode("polar");
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S12"]').count(), 1);
  assert.match(await page.locator("#chart-1 svg").getAttribute("aria-label"), /极坐标/);
  assert.equal(await page.locator("#chart-1 [data-reflection-circle]").count(), 4);
  assert.equal(await page.locator("#chart-1 [data-angle-label]").count(), 12);
  assert.equal(await page.locator("#chart-1 [data-resistance-circle]").count(), 0);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S12"]').getAttribute("d"), smithPath);
  const polarRange = await page.locator("#range-label").textContent();
  await page.locator("#chart-1 svg").hover({ position: { x: 160, y: 100 } });
  await page.mouse.wheel(0, -100);
  assert.equal(await page.locator("#range-label").textContent(), polarRange, "极坐标滚轮不得修改隐藏 XY 视口");
  await page.keyboard.press("u");
  assert.equal(await page.locator("#display-mode").inputValue(), "smith", "极坐标滚轮不应写入撤销历史");
  await selectMode("polar");
  await screenshot("polar");

  await page.locator('[data-menu="chart"]').click();
  await page.locator('#menu-chart [data-action="mode-xy-db"]').click();
  assert.equal(await page.locator("#display-mode").inputValue(), "xy-db");
  assert.match(await page.locator('[data-mode-label="0"]').textContent(), /dB/);

  const initialRange = await page.locator("#range-label").textContent();
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  assert.notEqual(await page.locator("#range-label").textContent(), initialRange);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), initialRange);

  await page.locator('.tool-button[data-action="layout-1"]').click();
  await page.locator('[data-trace="S11"]').click();
  assert.equal(await page.locator('[data-trace="S11"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 3);
  await page.locator('[data-trace="S11"]').click();
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 4);

  const fitShortcutRange = await page.locator("#range-label").textContent();
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  const zoomedShortcutRange = await page.locator("#range-label").textContent();
  assert.notEqual(zoomedShortcutRange, fitShortcutRange);
  await page.keyboard.press("Control+0");
  assert.equal(await page.locator("#range-label").textContent(), zoomedShortcutRange);
  await page.keyboard.press("f");
  assert.equal(await page.locator("#range-label").textContent(), fitShortcutRange);

  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 1);
  assert.equal(await page.locator('.tool-button[data-action="toggle-cursor"]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator('#chart-0 [data-vertical-reading][data-ruler-id="1"]').count(), 4);
  const rulerArea = await page.locator("#chart-0 svg").boundingBox();
  assert.ok(rulerArea);
  await page.mouse.move(rulerArea.x + rulerArea.width * 0.55, rulerArea.y + rulerArea.height * 0.5);
  await page.keyboard.press("v");
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 2);
  assert.equal(await page.locator('#chart-0 [data-ruler-id="2"][data-vertical-line]').getAttribute("data-selected"), "true");
  assert.equal(await page.locator('#chart-0 [data-vertical-reading][data-ruler-id="2"]').count(), 4);
  assert.match(await page.locator('#chart-0 [data-vertical-frequency][data-ruler-id="2"]').textContent(), /Hz/);
  const frequencyLabelPosition = await page.locator('#chart-0 [data-vertical-frequency][data-ruler-id="2"]').evaluate((label) => {
    const line = document.querySelector('#chart-0 [data-vertical-line][data-ruler-id="2"] .vertical-stroke');
    return { anchor: label.getAttribute("text-anchor"), offset: Number(label.getAttribute("x")) - Number(line.getAttribute("x1")) };
  });
  assert.deepEqual(frequencyLabelPosition, { anchor: "start", offset: 8 });
  const initialVerticalFrequency = await verticalFrequency(2);
  let verticalHit = await page.locator('#chart-0 [data-ruler-id="2"] .vertical-hit').boundingBox();
  assert.ok(verticalHit);
  await page.mouse.click(verticalHit.x + verticalHit.width / 2 + 5, verticalHit.y + verticalHit.height * 0.5);
  assert.equal(await verticalFrequency(2), initialVerticalFrequency, "单击标尺命中区边缘不应移动标尺");
  verticalHit = await page.locator('#chart-0 [data-ruler-id="2"] .vertical-hit').boundingBox();
  await page.mouse.move(verticalHit.x + verticalHit.width / 2, verticalHit.y + verticalHit.height * 0.5);
  await page.mouse.down();
  assert.equal(await page.locator("#chart-0").evaluate((element) => element.classList.contains("is-measurement-dragging")), true);
  await page.mouse.move(verticalHit.x + verticalHit.width / 2 + 70, verticalHit.y + verticalHit.height * 0.5, { steps: 5 });
  await page.mouse.up();
  const draggedVerticalFrequency = await verticalFrequency(2);
  assert.notEqual(draggedVerticalFrequency, initialVerticalFrequency);
  verticalHit = await page.locator('#chart-0 [data-ruler-id="2"] .vertical-hit').boundingBox();
  await page.mouse.move(verticalHit.x + verticalHit.width / 2, verticalHit.y + verticalHit.height * 0.5);
  await page.mouse.wheel(0, -100);
  assert.ok(await verticalFrequency(2) > draggedVerticalFrequency);
  await page.keyboard.press("q");
  assert.equal(await page.locator("#marker-dialog").isVisible(), true);
  assert.match(await page.locator("#marker-dialog-title").textContent(), /标尺 2/);
  assert.equal(await page.locator("#marker-value-field").isVisible(), false);
  await page.locator("#marker-frequency").fill("1.25 G");
  await page.locator("#marker-form .primary-button").click();
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  assert.equal(await verticalFrequency(2), 1.25e9);
  await screenshot("multiple-rulers");

  await page.keyboard.press("v");
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 3);
  await page.keyboard.press("Delete");
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 2);
  assert.equal(await page.locator('#chart-0 [data-vertical-line][data-ruler-id="3"]').count(), 0);
  const firstRulerHit = await page.locator('#chart-0 [data-vertical-line][data-ruler-id="1"] .vertical-hit').boundingBox();
  assert.ok(firstRulerHit);
  await page.mouse.click(firstRulerHit.x + firstRulerHit.width / 2, firstRulerHit.y + firstRulerHit.height / 2, { button: "right" });
  assert.equal(await page.locator('#chart-0 [data-vertical-line][data-ruler-id="1"]').count(), 0);
  assert.equal(await page.locator('#chart-0 [data-vertical-line][data-ruler-id="2"]').count(), 1);
  await page.keyboard.press("u");
  assert.equal(await page.locator('#chart-0 [data-vertical-line][data-ruler-id="1"]').count(), 1);
  await page.keyboard.press("q");
  await page.locator("#marker-frequency").fill("120 M");
  await page.locator("#marker-form .primary-button").click();
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  const identicalReadings = await page.locator('#chart-0 [data-vertical-reading][data-ruler-id="1"]').evaluateAll((labels) => {
    const pair = labels.filter((label) => ["S11", "S21"].includes(label.getAttribute("data-trace-id")));
    return pair.map((label) => ({ text: label.textContent, y: Number(label.getAttribute("y")) }));
  });
  assert.equal(identicalReadings.length, 2);
  assert.equal(identicalReadings[0].text.replace(/^S\d+/, ""), identicalReadings[1].text.replace(/^S\d+/, ""));
  assert.notEqual(identicalReadings[0].y, identicalReadings[1].y);
  await screenshot("ruler-overlap-readings");
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 0);
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 2);
  for (const id of [1, 2]) {
    const hit = await page.locator(`#chart-0 [data-vertical-line][data-ruler-id="${id}"] .vertical-hit`).boundingBox();
    await page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2, { button: "right" });
  }
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 0);
  assert.equal(await page.locator('.tool-button[data-action="toggle-cursor"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator('[role="menuitemcheckbox"][data-action="toggle-cursor"]').getAttribute("aria-checked"), "false");
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 1);
  assert.equal(await page.locator('.tool-button[data-action="toggle-cursor"]').getAttribute("aria-pressed"), "true");

  let curvePoint = await tracePointClient("S11", 0.30);
  await page.mouse.move(curvePoint.x, curvePoint.y);
  await page.keyboard.press("m");
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 1);
  assert.match(await page.locator('#chart-0 [data-marker-id="1"]').getAttribute("aria-label"), /M1/);
  for (const [index, fraction] of [0.43, 0.56, 0.69].entries()) {
    curvePoint = await tracePointClient("S11", fraction);
    await page.mouse.move(curvePoint.x, curvePoint.y);
    await page.keyboard.press("d");
    assert.equal(await page.locator(`#chart-0 [data-marker-id="${index + 2}"]`).getAttribute("data-pair-id"), String(index + 1));
  }
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 4);
  assert.equal(await page.locator("#chart-0 [data-marker-delta]").count(), 3);
  assert.match(await page.locator("#chart-0 [data-marker-delta]").last().textContent(), /Δf.*Δy/s);
  await screenshot("marker-chain");
  await page.keyboard.press("u");
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 3);
  assert.equal(await page.locator('#chart-0 [data-marker-id="4"]').count(), 0);

  curvePoint = await tracePointClient("S21", 0.24);
  await page.mouse.move(curvePoint.x, curvePoint.y);
  await page.keyboard.press("a");
  const aId = Number(await page.locator('#chart-0 .chart-marker[data-selected="true"]').getAttribute("data-marker-id"));
  assert.ok(Number.isFinite(aId), await page.locator("#toast").textContent());
  curvePoint = await tracePointClient("S21", 0.62);
  await page.mouse.move(curvePoint.x, curvePoint.y);
  await page.keyboard.press("b");
  const bId = Number(await page.locator('#chart-0 .chart-marker[data-selected="true"]').getAttribute("data-marker-id"));
  assert.ok(Number.isFinite(bId), await page.locator("#toast").textContent());
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${bId}"]`).getAttribute("data-pair-id"), String(aId));
  for (const [key, fraction, id] of [["a", 0.30, aId], ["b", 0.68, bId], ["a", 0.36, aId]]) {
    curvePoint = await tracePointClient("S21", fraction);
    await page.mouse.move(curvePoint.x, curvePoint.y);
    await page.keyboard.press(key);
    assert.equal(await page.locator(`#chart-0 [data-marker-id="${id}"]`).count(), 1);
  }
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 5);
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${bId}"]`).getAttribute("data-pair-id"), String(aId));
  await screenshot("marker-pair");

  await page.keyboard.press("q");
  assert.equal(await page.locator("#marker-dialog").isVisible(), true);
  assert.match(await page.locator("#marker-dialog-title").textContent(), /A/);
  await page.locator("#marker-frequency").fill("1.2 G");
  await screenshot("marker-editor");
  await page.locator("#marker-form .primary-button").click();
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  assert.ok(Math.abs(await markerFrequency(aId) - 1.2e9) < 1);

  await page.locator(`#chart-0 [data-marker-id="${aId}"] .marker-hit`).click({ button: "right" });
  assert.equal(await page.locator("#marker-dialog").isVisible(), true);
  await page.keyboard.press("Escape");
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  let markerHit = await page.locator(`#chart-0 [data-marker-id="${aId}"] .marker-hit`).boundingBox();
  await page.mouse.click(markerHit.x + markerHit.width / 2 + 9, markerHit.y + markerHit.height / 2);
  assert.ok(Math.abs(await markerFrequency(aId) - 1.2e9) < 1, "单击标点命中区边缘不应移动标点");
  markerHit = await page.locator(`#chart-0 [data-marker-id="${aId}"] .marker-hit`).boundingBox();
  await page.mouse.move(markerHit.x + markerHit.width / 2, markerHit.y + markerHit.height / 2);
  await page.mouse.wheel(0, -100);
  assert.ok(await markerFrequency(aId) > 1.2e9);
  const wheeledMarkerFrequency = await markerFrequency(aId);
  markerHit = await page.locator(`#chart-0 [data-marker-id="${aId}"] .marker-hit`).boundingBox();
  await page.mouse.move(markerHit.x + markerHit.width / 2, markerHit.y + markerHit.height / 2);
  await page.mouse.down();
  await page.mouse.move(markerHit.x + markerHit.width / 2 + 45, markerHit.y + markerHit.height / 2, { steps: 5 });
  await page.mouse.up();
  assert.notEqual(await markerFrequency(aId), wheeledMarkerFrequency);
  await page.keyboard.press("q");
  assert.equal(await page.locator("#marker-value-field").isVisible(), true);
  await page.locator("#marker-value").fill("-3.0103 dB");
  await screenshot("marker-value-editor");
  await page.locator("#marker-form .primary-button").click();
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  const valueMatchedFrequency = await markerFrequency(aId);
  assert.ok(Math.abs(valueMatchedFrequency - 120e6) < 20000, `按值定位频率：${valueMatchedFrequency}，提示：${await page.locator("#toast").textContent()}`);
  assert.match(await page.locator(`#chart-0 [data-marker-id="${aId}"] [data-marker-value]`).textContent(), /-3.01 dB/);

  await page.keyboard.press("q");
  await page.locator("#marker-value").fill("100 dB");
  await page.locator("#marker-form .primary-button").click();
  await page.locator("#marker-dialog").waitFor({ state: "hidden" });
  assert.equal(await markerFrequency(aId), 1e6);
  assert.match(await page.locator("#toast").textContent(), /没有该值.*左端/);
  await page.keyboard.press("u");
  assert.ok(Math.abs(await markerFrequency(aId) - 120e6) < 20000);

  await page.keyboard.press("Delete");
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${aId}"]`).count(), 0);
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${bId}"]`).getAttribute("data-pair-id"), "");
  await page.keyboard.press("u");
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${aId}"]`).count(), 1);
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${bId}"]`).getAttribute("data-pair-id"), String(aId));
  await page.keyboard.press("q");
  await page.locator('#marker-form [data-action="delete-marker"]').click();
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${aId}"]`).count(), 0);
  await page.keyboard.press("u");
  assert.equal(await page.locator(`#chart-0 [data-marker-id="${aId}"]`).count(), 1);

  for (const id of ["S11", "S12", "S21", "S22"]) {
    await page.locator(`[data-remove-trace="${id}"]`).click();
  }
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 0);
  assert.equal(await page.locator("#chart-0 [data-empty-state]").textContent(), "未添加曲线");
  assert.match(await page.locator("#cursor-status").textContent(), /未添加曲线/);
  assert.equal(await page.locator('[data-add-trace="0"]').isVisible(), true);
  assert.equal(await page.locator('[data-plot-title="0"]').textContent(), "空子图");
  await screenshot("empty-plot");

  await page.locator('[data-add-trace="0"]').click();
  assert.equal(await page.locator("[data-add-trace-id]").count(), 4);
  for (const id of ["S11", "S12", "S21", "S22"]) {
    await page.locator(`[data-add-trace-id="${id}"]`).click();
  }
  assert.equal(await page.locator(".trace-options-empty").isVisible(), true);
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 4);

  await page.locator('.tool-button[data-action="toggle-grid"]').click();
  assert.equal(await page.locator('.tool-button[data-action="toggle-grid"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="toggle-grid"]').click();
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 0);
  assert.match(await page.locator("#cursor-status").textContent(), /V 添加标尺/);
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 1);
  await page.locator('.tool-button[data-action="toggle-legend"]').click();
  assert.equal(await page.locator(".legend").first().isVisible(), false);
  await page.locator('.tool-button[data-action="toggle-legend"]').click();

  await page.locator('[data-menu="view"]').click();
  await page.locator('#menu-view [data-action="toggle-grid"]').click();
  assert.equal(await page.locator('.tool-button[data-action="toggle-grid"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="toggle-grid"]').click();

  await page.locator('.tool-button[data-action="layout-2x2"]').click();
  await page.locator('[data-select-plot="1"]').click();
  await selectMode("xy-complex");
  await page.locator('[data-select-plot="2"]').click();
  await selectMode("smith");
  await page.locator('[data-select-plot="3"]').click();
  await selectMode("polar");
  await page.locator("#theme-toggle").click();
  assert.equal(await page.locator("html").getAttribute("data-effective-theme"), "dark");
  const darkContrast = await contrastMetrics();
  assertContrast(darkContrast);
  await screenshot("mixed-dark");

  await page.locator('.toolbar [data-action="shortcuts"]').click();
  assert.equal(await page.locator("#info-dialog").isVisible(), true);
  assert.equal(await page.locator("#info-title").textContent(), "键盘快捷键");
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#info-dialog").isVisible(), false);

  await page.locator('[data-menu="help"]').click();
  await page.locator('#menu-help [data-action="about"]').click();
  assert.equal(await page.locator("#info-title").textContent(), "关于 S 参数阅读器");
  await page.locator('#info-dialog [data-action="close-info"]').last().click();

  await page.locator('[data-menu="file"]').click();
  await page.locator('#menu-file [data-action="preferences"]').click();
  await page.locator('input[name="theme"][value="light"]').check();
  assert.equal(await page.locator("html").getAttribute("data-effective-theme"), "light");
  await page.locator('#preferences-dialog .primary-button').click();

  await openFixture("two-port.s2p");
  assert.match(await page.locator("#status-message").textContent(), /2 端口 · 2 频点/);
  assert.equal(await page.locator("#point-count").textContent(), "2 频点");
  assert.equal(await page.locator("#range-label").textContent(), "1.00 GHz – 2.00 GHz");
  assert.match(await page.locator("#dataset-description").textContent(), /50 Ω/);

  await openFixture("three-port.s3p");
  assert.match(await page.locator("#dataset-description").textContent(), /3 物理端口/);
  await page.locator('.tool-button[data-action="layout-1x2"]').click();
  await assertLayout([["S11", "S21"], ["S12", "S22"]]);
  await page.locator('[data-add-trace="0"]').click();
  assert.equal(await page.locator("[data-add-trace-id]").count(), 7);
  await page.locator('[data-add-trace-id="S13"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  await page.locator('[data-add-trace="1"]').click();
  await page.locator('[data-add-trace-id="S13"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S13"]').count(), 1);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S13"]').count(), 1);
  assert.notEqual(await page.locator('#chart-0 path[data-trace-path="S13"]').getAttribute("stroke"), "undefined");
  await screenshot("three-port-curves");
  await page.locator('.subplot[data-plot-index="0"] [data-remove-trace="S13"]').click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S13"]').count(), 0);
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S13"]').count(), 1);
  assert.notDeepEqual(await yAxisLabels(0), await yAxisLabels(1));

  await page.locator('.tool-button[data-action="pair-ports"]').click();
  assert.equal(await page.locator("#pairing-dialog").isVisible(), true);
  assert.equal(await page.locator("[data-pairing-row]").count(), 2);
  assert.equal(await page.locator('[data-pairing-row="0"] [data-pairing-single]').inputValue(), "1");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-positive]').inputValue(), "2");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-negative]').inputValue(), "3");
  assert.equal(await page.locator('[data-pairing-add="pair"]').isDisabled(), true);
  assert.equal(await page.locator('[data-pairing-add="single"]').isDisabled(), true);
  assert.equal(await page.locator("[data-pairing-row]").count(), 2);
  await page.locator('[data-pairing-row="1"] [data-pairing-kind]').selectOption("single");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-single]').inputValue(), "2");
  assert.equal(await page.locator('[data-pairing-add="pair"]').isDisabled(), true, "只剩一个空闲端口时不能添加差分对");
  await page.locator('[data-pairing-row="0"] [data-pairing-kind]').selectOption("pair");
  assert.equal(await page.locator('[data-pairing-row="0"] [data-pairing-positive]').inputValue(), "1");
  assert.equal(await page.locator('[data-pairing-row="0"] [data-pairing-negative]').inputValue(), "3");
  await page.locator('[data-pairing-row="0"] [data-pairing-kind]').selectOption("single");
  assert.equal(await page.locator('[data-pairing-row="0"] [data-pairing-single]').inputValue(), "1");
  await page.locator('[data-pairing-row="1"] [data-pairing-kind]').selectOption("pair");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-positive]').inputValue(), "2");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-negative]').inputValue(), "3");
  await screenshot("balun-pairing");
  await page.locator('#pairing-form .primary-button').click();
  await page.locator("#pairing-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#parameter-mode").inputValue(), "mixed-mode");
  await assertLayout([
    ["S_SE1_SE1", "S_D1_SE1"],
    ["S_C1_SE1", "S_D1_D1"],
  ]);
  assert.match(await page.locator("#port-mapping").textContent(), /SE1=1 · D1=2\+\/3− · C1=2\+\/3−/);
  assert.match(await page.locator("#dataset-description").textContent(), /3 物理端口 → 3 逻辑端口 · Z0 = 50 Ω · Zdiff = 100 Ω · Zcm = 25 Ω/);
  await page.locator('[data-add-trace="0"]').click();
  await page.locator('[data-add-trace-id="S_C1_D1"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S_C1_D1"]').count(), 1);
  await screenshot("balun-mixed");
  await page.locator("#parameter-mode").selectOption("single-ended");
  await assertLayout([["S11", "S21"], ["S12", "S22"]]);
  await page.locator("#parameter-mode").selectOption("mixed-mode");
  await assertLayout([
    ["S_SE1_SE1", "S_D1_SE1"],
    ["S_C1_SE1", "S_D1_D1"],
  ]);

  await openFixture("four-port.s4p");
  assert.match(await page.locator("#dataset-description").textContent(), /4 物理端口 · 75 Ω/);
  await page.locator('.tool-button[data-action="layout-1"]').click();
  await page.locator("#parameter-mode").selectOption("mixed-mode");
  await assertLayout([["S_D1_D1", "S_D1_D2", "S_D2_D1", "S_D2_D2"]]);
  assert.match(await page.locator("#port-mapping").textContent(), /D1=1\+\/2− · D2=3\+\/4− · C1=1\+\/2− · C2=3\+\/4−/);
  assert.match(await page.locator("#dataset-description").textContent(), /4 物理端口 → 4 逻辑端口 · Z0 = 75 Ω · Zdiff = 150 Ω · Zcm = 37.5 Ω/);
  const adjacentDifferentialPath = await page.locator('#chart-0 path[data-trace-path="S_D1_D1"]').getAttribute("d");
  await screenshot("four-port-mixed");

  await page.locator('.tool-button[data-action="pair-ports"]').click();
  await page.locator('[data-pairing-row="0"] [data-pairing-negative]').selectOption("3");
  await page.locator('[data-pairing-row="1"] [data-pairing-positive]').selectOption("2");
  await page.locator('[data-pairing-row="1"] [data-pairing-negative]').selectOption("4");
  await screenshot("four-port-pairing");
  await page.locator('#pairing-form .primary-button').click();
  await page.locator("#pairing-dialog").waitFor({ state: "hidden" });
  assert.match(await page.locator("#port-mapping").textContent(), /D1=1\+\/3− · D2=2\+\/4−/);
  const crossedDifferentialPath = await page.locator('#chart-0 path[data-trace-path="S_D1_D1"]').getAttribute("d");
  assert.notEqual(crossedDifferentialPath, adjacentDifferentialPath);

  await page.locator('.tool-button[data-action="pair-ports"]').click();
  await page.locator('[data-pairing-row="1"] [data-pairing-positive]').selectOption("1");
  await page.locator('#pairing-form .primary-button').click();
  assert.equal(await page.locator("#pairing-dialog").isVisible(), true);
  assert.match(await page.locator("#pairing-error").textContent(), /端口 1 被重复配置/);
  await page.locator('[data-action="pairing-default"]').click();
  assert.equal(await page.locator('[data-pairing-row="0"] [data-pairing-negative]').inputValue(), "2");
  assert.equal(await page.locator('[data-pairing-row="1"] [data-pairing-positive]').inputValue(), "3");
  await page.locator('#pairing-dialog [data-action="close-pairing"]').first().click();
  await page.locator("#parameter-mode").selectOption("single-ended");
  await assertLayout([["S11", "S12", "S21", "S22"]]);

  const initialDbTicks = await yAxisLabels(0);
  await page.locator('[data-add-trace="0"]').click();
  assert.equal(await page.locator("[data-add-trace-id]").count(), 12);
  await page.locator("#trace-search").fill("s34");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 1);
  assert.equal(await page.locator("[data-add-trace-id]").getAttribute("data-add-trace-id"), "S34");
  await screenshot("trace-search");
  await page.locator("#trace-search").fill("不存在的曲线");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 0);
  assert.match(await page.locator(".trace-options-empty").textContent(), /没有匹配的曲线/);
  await page.locator("#trace-search").fill("");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 12);
  await page.locator('[data-add-trace-id="S34"]').click();
  const extendedDbTicks = await yAxisLabels(0);
  assert.notDeepEqual(extendedDbTicks, initialDbTicks);
  await page.locator('[data-add-trace-id="S14"]').click();
  const finalDbTicks = await yAxisLabels(0);
  assert.notDeepEqual(finalDbTicks, extendedDbTicks);
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 6);
  assert.equal(await page.locator('[data-trace="S34"]').count(), 1);
  assert.match(await page.locator('#chart-0 path[data-trace-path="S34"]').getAttribute("stroke"), /oklch/);
  await screenshot("four-port-curves");

  await selectMode("xy-complex");
  const complexTicks = await yAxisLabels(0);
  assert.notDeepEqual(complexTicks, finalDbTicks);
  assert.ok(Math.max(...complexTicks.map(Number)) < 1);
  await screenshot("adaptive-complex");
  await selectMode("xy-magnitude-phase");
  const magnitudeTicks = await yAxisLabels(0);
  assert.notDeepEqual(magnitudeTicks, complexTicks);
  assert.ok(magnitudeTicks.every((label) => Number(label) >= 0));
  await screenshot("adaptive-magnitude");
  await selectMode("xy-db");
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  const frequencyMin = page.locator('#chart-0 .axis-endpoint[data-axis="frequency"][data-bound="min"]');
  await frequencyMin.dblclick();
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  await page.locator("#axis-range-input").fill("-1");
  await page.locator('#axis-range-form .primary-button').click();
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  assert.match(await page.locator("#axis-range-error").textContent(), /频率不能小于 0/);
  assert.equal(await page.locator("#axis-range-input").getAttribute("aria-invalid"), "true");
  await page.locator("#axis-range-input").fill("500 M");
  await screenshot("axis-editor");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#range-label").textContent(), "500 MHz – 2.00 GHz");
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "true");

  const frequencyMax = page.locator('#chart-0 .axis-endpoint[data-axis="frequency"][data-bound="max"]');
  await frequencyMax.focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  await page.locator("#axis-range-input").fill("1.5 G");
  await page.locator('#axis-range-form .primary-button').click();
  try {
    await page.locator("#axis-range-dialog").waitFor({ state: "hidden", timeout: 1000 });
  } catch (error) {
    console.error("坐标提交诊断", {
      title: await page.locator("#axis-range-title").textContent(),
      input: await page.locator("#axis-range-input").inputValue(),
      validation: await page.locator("#axis-range-error").textContent(),
      range: await page.locator("#range-label").textContent(),
    });
    throw error;
  }
  const lockedFrequencyRange = "500 MHz – 1.50 GHz";
  assert.equal(await page.locator("#range-label").textContent(), lockedFrequencyRange);

  await editAxis("value", "min", "-50 dB");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "true");
  const lockedTicks = await yAxisLabels(0);
  assert.equal(await page.locator('#chart-0 .axis-endpoint[data-axis="value"][data-bound="min"]').textContent(), "-50");
  await screenshot("axis-locked");

  await page.locator('[data-remove-trace="S14"]').click();
  assert.deepEqual(await yAxisLabels(0), lockedTicks);
  await page.locator('[data-add-trace="0"]').click();
  await page.locator('[data-add-trace-id="S14"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.deepEqual(await yAxisLabels(0), lockedTicks);

  await page.locator('.tool-button[data-action="zoom-in"]').click();
  assert.equal(await page.locator("#range-label").textContent(), lockedFrequencyRange);
  assert.deepEqual(await yAxisLabels(0), lockedTicks);

  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  assert.notEqual(await page.locator("#range-label").textContent(), lockedFrequencyRange);
  assert.deepEqual(await yAxisLabels(0), lockedTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), "1.00 GHz – 2.00 GHz");
  assert.deepEqual(await yAxisLabels(0), lockedTicks);

  await page.locator('.tool-button[data-action="lock-value"]').click();
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  await selectMode("xy-complex");
  await editAxis("value", "min", "-100 m");
  assert.equal(Number(await page.locator('#chart-0 .axis-endpoint[data-axis="value"][data-bound="min"]').textContent()), -0.1);
  await selectMode("xy-db");
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-value"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();

  assert.deepEqual(await page.locator('.tool-button .axis-badge').allTextContents(), ["X", "Y"]);
  await page.locator('[data-menu="view"]').click();
  assert.equal(await page.locator('#menu-view [data-action="edit-frequency-range"]').isVisible(), true);
  assert.equal(await page.locator('#menu-view [data-action="edit-value-range"]').isVisible(), true);
  await screenshot("view-range-menu");
  await page.locator('#menu-view [data-action="edit-frequency-range"]').click();
  assert.equal(await page.locator("#axis-range-title").textContent(), "修改横轴范围");
  assert.equal(await page.locator("#axis-range-max-field").isVisible(), true);
  await page.locator("#axis-range-input").fill("2 G");
  await page.locator("#axis-range-max-input").fill("1 G");
  await page.locator('#axis-range-form .primary-button').click();
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  assert.match(await page.locator("#axis-range-error").textContent(), /最小值必须小于最大值/);
  assert.equal(await page.locator("#range-label").textContent(), "1.00 GHz – 2.00 GHz");
  await page.locator("#axis-range-input").fill("750 M");
  await page.locator("#axis-range-max-input").fill("1.75 G");
  await screenshot("menu-range-editor");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#range-label").textContent(), "750 MHz – 1.75 GHz");
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "true");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), "750 MHz – 1.75 GHz");
  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();

  await page.locator('[data-menu="view"]').click();
  await page.locator('#menu-view [data-action="edit-value-range"]').click();
  assert.equal(await page.locator("#axis-range-title").textContent(), "修改纵轴范围");
  assert.equal(await page.locator("#axis-range-max-field").isVisible(), true);
  await page.locator("#axis-range-input").fill("-60 dB");
  await page.locator("#axis-range-max-input").fill("0 dB");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  assert.equal(Number(await page.locator('#chart-0 .axis-endpoint[data-axis="value"][data-bound="min"]').textContent()), -60);
  assert.equal(Number(await page.locator('#chart-0 .axis-endpoint[data-axis="value"][data-bound="max"]').textContent()), 0);
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "true");
  const menuLockedTicks = await yAxisLabels(0);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), menuLockedTicks);
  await page.locator('.tool-button[data-action="lock-value"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  await page.locator('[data-menu="view"]').click();
  await page.locator('#menu-view [data-action="edit-value-range"]').click();
  await page.locator("#axis-range-input").fill("-10 dB");
  await page.locator("#axis-range-max-input").fill("0 dB");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  const quantityLockedTicks = await yAxisLabels(0);
  await selectMode("xy-logdb");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "true");
  assert.deepEqual(await yAxisLabels(0), quantityLockedTicks);
  await selectMode("smith");
  await selectMode("xy-db");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "true");
  assert.deepEqual(await yAxisLabels(0), quantityLockedTicks, "同一显示量经史密斯圆往返应保留纵轴范围和锁定");
  await selectMode("xy-magnitude-phase");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  assert.notDeepEqual(await yAxisLabels(0), quantityLockedTicks);
  await selectMode("xy-db");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  assert.deepEqual(await yAxisLabels(0), finalDbTicks, "不同显示量经史密斯圆往返应按 dB 自动适配");

  await page.locator('[data-menu="view"]').click();
  await page.locator('#menu-view [data-action="edit-frequency-range"]').click();
  await page.locator("#axis-range-input").fill("1 G");
  await page.locator("#axis-range-max-input").fill("1.001 G");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  const narrowRange = await page.locator("#range-label").textContent();
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  assert.equal(await page.locator("#range-label").textContent(), narrowRange, "窄于最小跨度的手动范围放大时不得反向扩大");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  const dragChart = async (deltaX, deltaY, capture = false) => {
    const bounds = await page.locator("#chart-0 svg").boundingBox();
    assert.ok(bounds);
    const startX = bounds.x + bounds.width * 0.52;
    const startY = bounds.y + bounds.height * 0.52;
    await page.mouse.move(startX, startY);
    await page.mouse.down();
    if (capture) {
      assert.equal(await page.locator("#chart-0").evaluate((element) => element.classList.contains("is-panning")), true);
      assert.equal(await page.locator("#chart-0").evaluate((element) => getComputedStyle(element).cursor), "grabbing");
    }
    await page.mouse.move(startX + deltaX, startY + deltaY, { steps: 6 });
    if (capture) await screenshot("panning");
    await page.mouse.up();
    assert.equal(await page.locator("#chart-0").evaluate((element) => element.classList.contains("is-panning")), false);
  };
  const fittedRange = "1.00 GHz – 2.00 GHz";
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  await page.locator('.tool-button[data-action="zoom-in"]').click();
  const pannableRange = await page.locator("#range-label").textContent();
  const pannableTicks = await yAxisLabels(0);
  await dragChart(120, 50, true);
  assert.notEqual(await page.locator("#range-label").textContent(), pannableRange);
  assert.notDeepEqual(await yAxisLabels(0), pannableTicks);
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  await page.locator('.tool-button[data-action="zoom-in"]').click();
  const frequencyLockedPanRange = await page.locator("#range-label").textContent();
  const beforeFrequencyLockedPanTicks = await yAxisLabels(0);
  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await dragChart(-90, -35);
  assert.equal(await page.locator("#range-label").textContent(), frequencyLockedPanRange);
  assert.notDeepEqual(await yAxisLabels(0), beforeFrequencyLockedPanTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);

  await page.locator('.tool-button[data-action="zoom-in"]').click();
  const valueLockedPanRange = await page.locator("#range-label").textContent();
  const valueLockedPanTicks = await yAxisLabels(0);
  await page.locator('.tool-button[data-action="lock-value"]').click();
  await dragChart(70, -45);
  assert.notEqual(await page.locator("#range-label").textContent(), valueLockedPanRange);
  assert.deepEqual(await yAxisLabels(0), valueLockedPanTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), valueLockedPanTicks);
  await page.locator('.tool-button[data-action="lock-value"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  const boxZoomChart = async (capture = false, tiny = false) => {
    const bounds = await page.locator("#chart-0 svg").boundingBox();
    assert.ok(bounds);
    const startX = bounds.x + bounds.width * 0.35;
    const startY = bounds.y + bounds.height * 0.30;
    const endX = tiny ? startX + 2 : bounds.x + bounds.width * 0.62;
    const endY = tiny ? startY + 2 : bounds.y + bounds.height * 0.62;
    await page.mouse.move(startX, startY);
    if (capture) {
      await page.locator("#chart-0").evaluate((element) => {
        element.addEventListener("contextmenu", (event) => {
          element.setAttribute("data-context-menu-prevented", String(event.defaultPrevented));
        }, { once: true });
      });
    }
    await page.mouse.down({ button: "right" });
    if (capture) {
      assert.equal(await page.locator("#chart-0").evaluate((element) => element.classList.contains("is-box-zooming")), true);
      assert.equal(await page.locator("#chart-0").evaluate((element) => getComputedStyle(element).cursor), "crosshair");
    }
    await page.mouse.move(endX, endY, { steps: 6 });
    if (capture) {
      assert.equal(await page.locator("#chart-0 [data-box-zoom]").isVisible(), true);
      await screenshot("box-zoom");
    }
    await page.mouse.up({ button: "right" });
    if (capture) {
      assert.equal(await page.locator("#chart-0").getAttribute("data-context-menu-prevented"), "true");
    }
    assert.equal(await page.locator("#chart-0").evaluate((element) => element.classList.contains("is-box-zooming")), false);
    assert.equal(await page.locator("#chart-0 [data-box-zoom]").count(), 0);
  };
  await boxZoomChart(false, true);
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await boxZoomChart(true);
  assert.notEqual(await page.locator("#range-label").textContent(), fittedRange);
  assert.notDeepEqual(await yAxisLabels(0), finalDbTicks);
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await boxZoomChart();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.notDeepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-frequency"]').click();

  await page.locator('.tool-button[data-action="lock-value"]').click();
  await boxZoomChart();
  assert.notEqual(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-value"]').click();

  await page.locator("#file-input").setInputFiles(path.join(projectRoot, "tests/fixtures/too-many.s17p"));
  await page.waitForFunction(() => document.querySelector("#status-message")?.textContent === "打开 too-many.s17p 失败");
  await page.locator("#info-dialog").waitFor();
  assert.match(await page.locator("#info-content").textContent(), /最多支持 16 端口/);
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 6);
  await page.getByRole("button", { name: "关闭", exact: true }).click();

  async function standaloneTraceStrokes(source) {
    assert.doesNotMatch(source, /var\(--trace-/, "独立 SVG 不应包含未解析的曲线颜色变量");
    const exportPage = await context.newPage();
    try {
      await exportPage.setContent(source);
      const strokes = await exportPage.locator("path[data-trace-path]").evaluateAll((paths) => Object.fromEntries(paths.map((path) => [
        path.getAttribute("data-trace-path"),
        { stroke: getComputedStyle(path).stroke, width: getComputedStyle(path).strokeWidth },
      ])));
      for (const id of ["S11", "S12", "S21", "S22"]) {
        assert.ok(strokes[id], `独立 SVG 缺少 ${id}`);
        assert.notEqual(strokes[id].stroke, "none", `${id} 在独立 SVG 中不可见`);
        assert.notEqual(strokes[id].stroke, "transparent");
        assert.ok(Number.parseFloat(strokes[id].width) > 0);
      }
      return strokes;
    } finally {
      await exportPage.close();
    }
  }

  const downloadPromise = page.waitForEvent("download");
  await page.locator('.tool-button[data-action="export"]').click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), "s-parameter-chart.svg");
  const downloadPath = await download.path();
  const lightSvg = await readFile(downloadPath, "utf8");
  assert.match(lightSvg, /<svg/);
  const lightStrokes = await standaloneTraceStrokes(lightSvg);
  await page.locator("#theme-toggle").click();
  const darkDownloadPromise = page.waitForEvent("download");
  await page.locator('.tool-button[data-action="export"]').click();
  const darkDownload = await darkDownloadPromise;
  const darkSvg = await readFile(await darkDownload.path(), "utf8");
  const darkStrokes = await standaloneTraceStrokes(darkSvg);
  assert.notEqual(lightStrokes.S11.stroke, darkStrokes.S11.stroke, "SVG 应使用当前主题的实际颜色");
  await page.locator("#theme-toggle").click();

  await page.locator('[data-menu="edit"]').click();
  await page.locator('#menu-edit [data-action="copy-reading"]').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /S22/);
  await page.locator("#toast").waitFor({ state: "hidden" });

  await page.setViewportSize({ width: 375, height: 812 });
  await assertChartsMatchContainers();
  await assertRulerLabelSpacing();
  const mobileLayout = await page.evaluate(() => ({
    viewport: innerWidth,
    pageWidth: document.documentElement.scrollWidth,
    menuButtonHeight: document.querySelector("[data-menu]").getBoundingClientRect().height,
    toolButtonHeight: document.querySelector(".tool-button").getBoundingClientRect().height,
    addButtonHeight: document.querySelector(".add-trace").getBoundingClientRect().height,
    removeButtonHeight: document.querySelector(".trace-remove").getBoundingClientRect().height,
    plotColumns: getComputedStyle(document.querySelector("#chart-grid")).gridTemplateColumns.split(" ").length,
  }));
  assert.equal(mobileLayout.viewport, 375);
  assert.equal(mobileLayout.pageWidth, 375);
  assert.ok(mobileLayout.menuButtonHeight >= 40);
  assert.ok(mobileLayout.toolButtonHeight >= 44);
  assert.ok(mobileLayout.addButtonHeight >= 44);
  assert.ok(mobileLayout.removeButtonHeight >= 44);
  assert.equal(mobileLayout.plotColumns, 1);
  await screenshot("mobile-light");

  await page.locator('[data-menu="chart"]').click();
  const menuBounds = await page.locator("#menu-chart").boundingBox();
  assert.ok(menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= 375);
  await screenshot("mobile-menu");
  await page.keyboard.press("Escape");

  await page.locator('[data-menu="view"]').click();
  const viewMenuBounds = await page.locator("#menu-view").boundingBox();
  assert.ok(viewMenuBounds.x >= 0 && viewMenuBounds.x + viewMenuBounds.width <= 375);
  assert.ok(viewMenuBounds.y >= 0 && viewMenuBounds.y + viewMenuBounds.height <= 812);
  await page.locator('#menu-view [data-action="edit-frequency-range"]').click();
  const mobileDialogBounds = await page.locator("#axis-range-dialog").boundingBox();
  assert.ok(mobileDialogBounds.x >= 0 && mobileDialogBounds.x + mobileDialogBounds.width <= 375);
  assert.ok(mobileDialogBounds.y >= 0 && mobileDialogBounds.y + mobileDialogBounds.height <= 812);
  assert.equal(await page.locator("#axis-range-max-field").isVisible(), true);
  await screenshot("mobile-range-editor");
  await page.locator('#axis-range-form [data-action="close-axis-range"]').first().click();

  curvePoint = await tracePointClient("S11", 0.40);
  await page.mouse.move(curvePoint.x, curvePoint.y);
  await page.keyboard.press("m");
  await page.keyboard.press("q");
  const mobileMarkerBounds = await page.locator("#marker-dialog").boundingBox();
  assert.ok(mobileMarkerBounds.x >= 0 && mobileMarkerBounds.x + mobileMarkerBounds.width <= 375);
  assert.ok(mobileMarkerBounds.y >= 0 && mobileMarkerBounds.y + mobileMarkerBounds.height <= 812);
  assert.ok(await page.locator('#marker-form [data-action="delete-marker"]').evaluate((element) => element.getBoundingClientRect().height >= 44));
  await screenshot("mobile-marker-editor");
  await page.locator('#marker-form [data-action="close-marker"]').first().click();

  await page.locator('[data-add-trace="0"]').click();
  await page.locator("#trace-search").fill("S44");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 1);
  assert.ok(await page.locator("#trace-search").evaluate((element) => element.getBoundingClientRect().height >= 44));
  const mobileTraceDialogBounds = await page.locator("#trace-dialog").boundingBox();
  assert.ok(mobileTraceDialogBounds.x >= 0 && mobileTraceDialogBounds.x + mobileTraceDialogBounds.width <= 375);
  assert.ok(mobileTraceDialogBounds.y >= 0 && mobileTraceDialogBounds.y + mobileTraceDialogBounds.height <= 812);
  await screenshot("mobile-trace-search");
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();

  await page.locator('.tool-button[data-action="pair-ports"]').click();
  const mobilePairingBounds = await page.locator("#pairing-dialog").boundingBox();
  assert.ok(mobilePairingBounds.x >= 0 && mobilePairingBounds.x + mobilePairingBounds.width <= 375);
  assert.ok(mobilePairingBounds.y >= 0 && mobilePairingBounds.y + mobilePairingBounds.height <= 812);
  assert.equal(await page.locator("[data-pairing-row]").count(), 2);
  assert.ok(await page.locator(".pairing-kind").first().evaluate((element) => element.getBoundingClientRect().height >= 44));
  await screenshot("mobile-pairing");
  await page.locator('#pairing-dialog [data-action="close-pairing"]').first().click();

  await page.setViewportSize({ width: 1440, height: 900 });
  await openFixture("single-port-high.s1p");
  await page.locator('.tool-button[data-action="layout-1x2"]').click();
  await page.locator('[data-select-plot="1"]').click();
  assert.equal(await page.locator('[data-plot-title="1"]').textContent(), "空子图");
  await page.locator('[data-add-trace="1"]').click();
  await page.locator('[data-add-trace-id="S11"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator("#range-label").textContent(), "10.0 GHz – 20.0 GHz");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), "10.0 GHz – 20.0 GHz", "空子图首次添加高频曲线后 F 应保持正确范围");

  await openFixture("eleven-port.s11p");
  await page.locator('.tool-button[data-action="layout-1"]').click();
  assert.equal(await page.locator("#chart-0 path[data-trace-path]").count(), 4);
  await page.locator('[data-add-trace="0"]').click();
  await page.locator("#trace-search").fill("S(1,11)");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 1);
  assert.equal(await page.locator("[data-add-trace-id]").getAttribute("data-add-trace-id"), "S1_11");
  await page.locator('[data-add-trace-id="S1_11"]').click();
  await page.locator("#trace-search").fill("S(11,1)");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 1);
  assert.equal(await page.locator("[data-add-trace-id]").getAttribute("data-add-trace-id"), "S11_1");
  await page.locator('[data-add-trace-id="S11_1"]').click();
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S1_11"]').count(), 1);
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S11_1"]').count(), 1);
  assert.deepEqual(await page.locator('[data-trace-item="S1_11"] strong, [data-trace-item="S11_1"] strong').allTextContents(), ["S(1,11)", "S(11,1)"]);
  await page.locator('[data-remove-trace="S1_11"]').click();
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S1_11"]').count(), 0);
  assert.equal(await page.locator('#chart-0 path[data-trace-path="S11_1"]').count(), 1);
  await page.locator("#parameter-mode").selectOption("mixed-mode");
  assert.match(await page.locator("#dataset-description").textContent(), /11 物理端口 → 11 逻辑端口/);
  assert.match(await page.locator("#port-mapping").textContent(), /C5=10\+\/11−/);

  await openFixture("sixteen-port.s16p");
  assert.match(await page.locator("#dataset-description").textContent(), /16 物理端口/);
  assert.equal(await page.locator("#chart-0 path[data-trace-path]").count(), 4);
  await page.locator("#parameter-mode").selectOption("mixed-mode");
  assert.match(await page.locator("#dataset-description").textContent(), /16 物理端口 → 16 逻辑端口/);
  assert.match(await page.locator("#port-mapping").textContent(), /C8=15\+\/16−/);

  await openFixture("two-port.s2p");
  curvePoint = await tracePointClient("S11", 0.5);
  await page.mouse.move(curvePoint.x, curvePoint.y);
  await page.keyboard.press("m");
  const outsideMarkerId = Number(await page.locator('#chart-0 .chart-marker[data-selected="true"]').getAttribute("data-marker-id"));
  const originalMarkerFrequency = await markerFrequency(outsideMarkerId);
  const originalRulerFrequency = await verticalFrequency(1);
  await page.locator('[data-menu="view"]').click();
  await page.locator('#menu-view [data-action="edit-frequency-range"]').click();
  await page.locator("#axis-range-input").fill("1.6 G");
  await page.locator("#axis-range-max-input").fill("2 G");
  await page.locator('#axis-range-form .primary-button').click();
  await page.locator("#axis-range-dialog").waitFor({ state: "hidden" });
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 0);
  assert.equal(await page.locator("#chart-0 [data-vertical-line]").count(), 0);
  assert.match(await page.locator("#cursor-status").textContent(), /2 个测量对象在视图外/);
  await page.keyboard.press("q");
  assert.equal(await page.locator("#marker-frequency").inputValue(), "1.50 GHz", "越界标点应保留真实频率");
  await page.locator('#marker-form [data-action="close-marker"]').first().click();
  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await markerFrequency(outsideMarkerId), originalMarkerFrequency);
  assert.equal(await verticalFrequency(1), originalRulerFrequency);
  assert.doesNotMatch(await page.locator("#cursor-status").textContent(), /视图外/);

  await page.locator("#file-input").setInputFiles({
    name: "complex-marker.s1p",
    mimeType: "text/plain",
    buffer: Buffer.from("# GHz S RI R 50\n1 0 0\n4 0.6 0.8\n"),
  });
  await page.waitForFunction(() => document.querySelector("#status-message").textContent.startsWith("已加载 complex-marker.s1p"));
  await selectMode("smith");
  await page.locator("#display-mode").focus();
  const smithPoint = await tracePointClient("S11", 0.5);
  await page.mouse.move(smithPoint.x, smithPoint.y);
  await page.keyboard.press("m");
  const circleMarker = page.locator('#chart-0 [data-marker-id="1"]');
  assert.ok(Math.abs(await markerFrequency(1) / 2e9 - 1) < 0.01, "圆图标点应沿线段插值得到频率");
  assert.match(await circleMarker.textContent(), /[12]\.\d{2} GHz/);
  const reading = (await circleMarker.locator("[data-marker-value]").textContent()).match(/^Re ([\d.]+) · Im ([\d.]+)$/);
  assert.ok(reading && Math.abs(Number(reading[1]) - 0.3) < 0.004 && Math.abs(Number(reading[2]) - 0.4) < 0.004);
  const circleFrequency = await markerFrequency(1);
  await page.locator("#language-toggle").click();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  assert.equal(await page.locator('[data-menu="file"]').textContent(), "File");
  assert.equal(await page.locator('#display-mode option[value="smith"]').textContent(), "Smith chart");
  assert.equal(await page.locator('[data-plot-title="0"]').evaluate(element => getComputedStyle(element, "::after").content), '"Active"');
  assert.match(await page.locator("#status-message").textContent(), /Loaded complex-marker\.s1p/);
  assert.match(await page.locator(".legend small").first().textContent(), /Port 1 reflection coefficient/);
  assert.equal(await markerFrequency(1), circleFrequency, "切换语言应保留文件、图表模式与标点");
  await selectMode("polar");
  assert.equal(await markerFrequency(1), circleFrequency);
  const polarPoint = await tracePointClient("S11", 0.75);
  await page.mouse.move(polarPoint.x, polarPoint.y);
  await page.keyboard.press("m");
  assert.equal(await page.locator("#chart-0 .chart-marker").count(), 2);
  await page.keyboard.press("q");
  assert.match(await page.locator("#marker-dialog-title").textContent(), /Edit marker M2/);
  assert.equal(await page.locator("#marker-value-field").isVisible(), false);
  await page.locator("#marker-frequency").fill("3 GHz");
  await page.locator('#marker-form .primary-button').click();
  assert.equal(await markerFrequency(2), 3e9);
  await page.keyboard.press("Delete");
  assert.equal(await page.locator("#chart-0 .chart-marker").count(), 1);
  await page.keyboard.press("u");
  assert.equal(await markerFrequency(2), 3e9);
  await selectMode("xy-db");
  assert.equal(await page.locator("#chart-0 .chart-marker").count(), 0);
  await selectMode("polar");
  assert.equal(await markerFrequency(1), circleFrequency);
  await page.setViewportSize({ width: 375, height: 812 });
  const languageBounds = await page.locator("#language-toggle").boundingBox();
  assert.ok(languageBounds.x >= 0 && languageBounds.x + languageBounds.width <= 375);
  await page.locator("#theme-toggle").click();
  assert.equal(await page.locator("html").getAttribute("data-effective-theme"), "dark");
  assertContrast(await contrastMetrics());
  await screenshot("mobile-polar-en-dark");
  await page.reload();
  await page.locator("#chart-0 svg").waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
  await page.locator('[data-menu="file"]').click();
  await page.locator('#menu-file [data-action="preferences"]').click();
  assert.equal(await page.locator("#preferences-title").textContent(), "Preferences");
  assert.equal(await page.locator('input[name="language"][value="en"]').isChecked(), true);
  await page.locator('input[name="language"][value="zh-CN"]').check();
  assert.equal(await page.locator("html").getAttribute("lang"), "zh-CN");
  assert.equal(await page.locator("#preferences-title").textContent(), "首选项");
  await page.locator('#preferences-dialog .primary-button').click();

  async function selectTouchstone(name, source) {
    await page.locator("#file-input").setInputFiles({ name, mimeType: "text/plain", buffer: Buffer.from(source) });
  }

  await selectTouchstone("inferred.snp", await readFile(path.join(projectRoot, "tests/fixtures/three-port.s3p")));
  await page.waitForFunction(() => document.querySelector("#status-message").textContent.startsWith("已加载 inferred.snp"));
  assert.match(await page.locator("#dataset-description").textContent(), /3 物理端口/);
  assert.ok((await page.locator("#chart-0 path[data-trace-path]").count()) > 0);

  await selectTouchstone("network.ts", `[Version] 2.1
# MHz S RI R 50
[Number of Ports] 2
[Two-Port Data Order] 12_21
[Number of Frequencies] 2
[Matrix Format] Lower
[Reference] 50 75
[Network Data]
0 0.1 0 0.4 0 0.2 0
100 0.2 0 0.5 0 0.3 0
[End]`);
  await page.waitForFunction(() => document.querySelector("#status-message").textContent.startsWith("已加载 network.ts"));
  assert.match(await page.locator("#dataset-description").textContent(), /2 物理端口.*\[50, 75\] Ω/);
  assert.match(await page.locator("#range-label").textContent(), /^0\.00 Hz/);
  assert.equal(await page.locator("#chart-0 path[data-trace-path]").count(), 4);
  await selectMode("xy-logdb");
  assert.doesNotMatch(await page.locator('#chart-0 path[data-trace-path="S11"]').getAttribute("d"), /NaN|Infinity/);
  await selectMode("xy-db");
  assert.match(await page.locator("#range-label").textContent(), /^0\.00 Hz/);

  await page.locator("#language-toggle").click();
  const retainedDataset = await page.locator("#dataset-description").textContent();
  const retainedChart = await page.locator("#chart-0").elementHandle();
  await selectTouchstone("not-s.ts", "# MHz Y RI R 50\n1 0.1 0");
  await page.locator("#info-dialog").waitFor();
  assert.equal(await page.locator("#info-title").textContent(), "Could not open file");
  assert.match(await page.locator("#info-content").textContent(), /not-s\.ts.*Y-parameters.*supports S-parameters/s);
  assert.equal(await retainedChart.evaluate(element => element.isConnected), true);
  assert.equal(await page.locator("#dataset-description").textContent(), retainedDataset);
  assert.equal(await page.locator("#chart-0 path[data-trace-path]").count(), 4);
  const errorBounds = await page.locator("#info-dialog").boundingBox();
  assert.ok(errorBounds.x >= 0 && errorBounds.x + errorBounds.width <= 375);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.locator("#language-toggle").click();
  await selectTouchstone("truncated.snp", "# MHz S RI\n1 0.2 0 0.3 0");
  await page.locator("#info-dialog").waitFor();
  assert.match(await page.locator("#info-content").textContent(), /无法确定端口数.*矩阵/);
  await page.keyboard.press("Escape");
  assert.equal(await page.locator("#info-dialog").isVisible(), false);

  // XY 标记必须落在实际绘制的折线上；相反相位的两个频点在复数插值下会得到错误读数。
  await page.setViewportSize({ width: 1440, height: 900 });
  await selectTouchstone("xy-alignment.s1p", "# GHz S RI R 50\n1 1 0\n2 -1 0\n");
  await page.waitForFunction(() => document.querySelector("#status-message").textContent.startsWith("已加载 xy-alignment.s1p"));
  await selectMode("xy-db");
  await page.locator("#display-mode").focus();
  const alignedPoint = await tracePointClient("S11", 0.5);
  await page.mouse.move(alignedPoint.x, alignedPoint.y);
  await page.keyboard.press("m");
  assert.equal(await page.locator("#chart-0 [data-marker-id]").count(), 1);
  assert.match(await page.locator('#chart-0 [data-marker-id="1"] [data-marker-value]').textContent(), /^0\.00 dB$/);
  const alignment = await page.evaluate(() => {
    const path = document.querySelector('#chart-0 path[data-trace-path="S11"]');
    const marker = document.querySelector('#chart-0 [data-marker-id="1"] .marker-point');
    const point = path.getPointAtLength(path.getTotalLength() * 0.5);
    return { pathY: point.y, markerY: Number(marker.getAttribute("cy")) };
  });
  assert.ok(Math.abs(alignment.markerY - alignment.pathY) < 0.5, "XY 标点应位于实际绘制的曲线上");

  const performance = await page.evaluate(() => ({
    resources: performance.getEntriesByType("resource").length,
    encodedBytes: performance.getEntriesByType("resource").reduce((sum, entry) => sum + entry.encodedBodySize, 0),
  }));
  assert.deepEqual(consoleErrors, []);
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(failedRequests, []);
  assert.deepEqual(badResponses, []);
  console.log(JSON.stringify({
    result: "passed",
    consoleErrors,
    pageErrors,
    failedRequests,
    badResponses,
    mobileLayout,
    lightContrast,
    darkContrast,
    performance,
    screenshots: ["single-light", "add-trace-dialog", "curve-controls", "layout-1x2", "layout-2x2", "xy-logdb", "xy-complex", "xy-magnitude-phase", "smith", "polar", "empty-plot", "mixed-dark", "three-port-curves", "balun-pairing", "balun-mixed", "four-port-mixed", "four-port-pairing", "four-port-curves", "adaptive-complex", "adaptive-magnitude", "axis-editor", "axis-locked", "view-range-menu", "menu-range-editor", "trace-search", "multiple-rulers", "ruler-overlap-readings", "marker-chain", "marker-pair", "marker-editor", "marker-value-editor", "panning", "box-zoom", "mobile-light", "mobile-menu", "mobile-range-editor", "mobile-marker-editor", "mobile-trace-search", "mobile-pairing", "mobile-polar-en-dark"],
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
