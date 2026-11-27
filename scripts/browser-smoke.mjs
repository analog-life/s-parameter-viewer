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
    const style = getComputedStyle(document.documentElement);
    const read = (name) => style.getPropertyValue(name).trim();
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
  await page.locator("#chart-1 svg").hover({ position: { x: 160, y: 100 } });
  await screenshot("smith");

  await selectMode("polar");
  assert.equal(await page.locator('#chart-1 path[data-trace-path="S12"]').count(), 1);
  assert.match(await page.locator("#chart-1 svg").getAttribute("aria-label"), /极坐标/);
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
  assert.match(await page.locator("#cursor-status").textContent(), /已关闭/);
  await page.locator('.tool-button[data-action="toggle-cursor"]').click();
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
  assert.match(await page.locator("#dataset-description").textContent(), /3 端口/);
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

  await openFixture("four-port.s4p");
  assert.match(await page.locator("#dataset-description").textContent(), /4 端口 · 75 Ω/);
  await page.locator('.tool-button[data-action="layout-1"]').click();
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
  await page.locator("#axis-range-input").fill("0");
  await page.locator('#axis-range-form .primary-button').click();
  assert.equal(await page.locator("#axis-range-dialog").isVisible(), true);
  assert.match(await page.locator("#axis-range-error").textContent(), /频率必须大于 0/);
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
  await dragChart(120, 50, true);
  assert.notEqual(await page.locator("#range-label").textContent(), fittedRange);
  assert.notDeepEqual(await yAxisLabels(0), finalDbTicks);
  assert.equal(await page.locator('.tool-button[data-action="lock-frequency"]').getAttribute("aria-pressed"), "false");
  assert.equal(await page.locator('.tool-button[data-action="lock-value"]').getAttribute("aria-pressed"), "false");
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);

  await page.locator('.tool-button[data-action="lock-frequency"]').click();
  await dragChart(-90, -35);
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.notDeepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-frequency"]').click();

  await page.locator('.tool-button[data-action="lock-value"]').click();
  await dragChart(70, -45);
  assert.notEqual(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="fit"]').click();
  assert.equal(await page.locator("#range-label").textContent(), fittedRange);
  assert.deepEqual(await yAxisLabels(0), finalDbTicks);
  await page.locator('.tool-button[data-action="lock-value"]').click();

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
  assert.match(await page.locator("#toast").textContent(), /最多支持 16 端口/);
  assert.equal(await page.locator("#chart-0 svg path[data-trace-path]").count(), 6);

  const downloadPromise = page.waitForEvent("download");
  await page.locator('.tool-button[data-action="export"]').click();
  const download = await downloadPromise;
  assert.equal(download.suggestedFilename(), "s-parameter-chart.svg");
  const downloadPath = await download.path();
  assert.match(await readFile(downloadPath, "utf8"), /<svg/);

  await page.locator('[data-menu="edit"]').click();
  await page.locator('#menu-edit [data-action="copy-reading"]').click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /S22/);
  await page.locator("#toast").waitFor({ state: "hidden" });

  await page.setViewportSize({ width: 375, height: 812 });
  await assertChartsMatchContainers();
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

  await page.locator('[data-add-trace="0"]').click();
  await page.locator("#trace-search").fill("S44");
  assert.equal(await page.locator("[data-add-trace-id]").count(), 1);
  assert.ok(await page.locator("#trace-search").evaluate((element) => element.getBoundingClientRect().height >= 44));
  const mobileTraceDialogBounds = await page.locator("#trace-dialog").boundingBox();
  assert.ok(mobileTraceDialogBounds.x >= 0 && mobileTraceDialogBounds.x + mobileTraceDialogBounds.width <= 375);
  assert.ok(mobileTraceDialogBounds.y >= 0 && mobileTraceDialogBounds.y + mobileTraceDialogBounds.height <= 812);
  await screenshot("mobile-trace-search");
  await page.locator('#trace-dialog [data-action="close-trace-dialog"]').last().click();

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
    screenshots: ["single-light", "add-trace-dialog", "curve-controls", "layout-1x2", "layout-2x2", "xy-complex", "xy-magnitude-phase", "smith", "polar", "empty-plot", "mixed-dark", "three-port-curves", "four-port-curves", "adaptive-complex", "adaptive-magnitude", "axis-editor", "axis-locked", "view-range-menu", "menu-range-editor", "trace-search", "panning", "box-zoom", "mobile-light", "mobile-menu", "mobile-range-editor", "mobile-trace-search"],
  }, null, 2));
} finally {
  await context.close();
  await browser.close();
}
