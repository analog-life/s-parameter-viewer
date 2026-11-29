import {
  Activity,
  ChartSpline,
  ChevronDown,
  CircleHelp,
  Columns2,
  Crosshair,
  Download,
  FolderOpen,
  Grid2X2,
  ListChecks,
  Lock,
  Maximize,
  Moon,
  Plus,
  Rows2,
  Settings,
  Square,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
  createIcons,
} from "lucide";
import { createDemoTraces } from "../core/chart/demo";
import { parseEngineeringValue } from "../core/chart/engineering";
import { formatFrequency, type TraceId } from "../core/chart/model";
import type { MarkerKind } from "../core/chart/markers";
import { traceColor } from "../core/chart/palette";
import {
  DISPLAY_MODE_LABELS,
  DISPLAY_MODE_ORDER,
  LAYOUT_DEFINITIONS,
  LAYOUT_ORDER,
  type DisplayMode,
  type PlotLayout,
} from "../core/chart/layout";
import {
  transformToMixedMode,
  type MixedModeConfig,
  type MixedModeData,
  type SingleEndedData,
} from "../core/mixed-mode";
import { parseTouchstone } from "../core/touchstone/parser";
import { ChartView, type AxisBound, type AxisKind } from "./chart";
import {
  defaultMixedModeConfig,
  defaultMixedModePlots,
  mixedModeMapping,
  pairingRowsMarkup,
  readPairingConfig,
} from "./mixed-mode";

type ThemeMode = "system" | "light" | "dark";
type ParameterMode = "single-ended" | "mixed-mode";
type MenuEntry =
  | { separator: true }
  | { label: string; action: string; shortcut?: string; checked?: boolean; radio?: boolean };

const icons = {
  Activity,
  ChartSpline,
  ChevronDown,
  CircleHelp,
  Columns2,
  Crosshair,
  Download,
  FolderOpen,
  Grid2X2,
  ListChecks,
  Lock,
  Maximize,
  Moon,
  Plus,
  Rows2,
  Settings,
  Square,
  Sun,
  X,
  ZoomIn,
  ZoomOut,
};

function menuEntry(entry: MenuEntry): string {
  if ("separator" in entry) return '<div class="menu-separator" role="separator"></div>';
  const checkable = entry.checked !== undefined;
  const role = entry.radio ? "menuitemradio" : checkable ? "menuitemcheckbox" : "menuitem";
  return `<button class="menu-item" type="button" role="${role}" data-action="${entry.action}" ${checkable ? `aria-checked="${entry.checked}"` : ""}>
    <span class="menu-check" aria-hidden="true">${entry.checked ? "✓" : ""}</span>
    <span>${entry.label}</span>
    ${entry.shortcut ? `<kbd>${entry.shortcut}</kbd>` : ""}
  </button>`;
}

function menu(id: string, label: string, entries: MenuEntry[]): string {
  return `<div class="menu" data-menu-root="${id}">
    <button class="menu-trigger" type="button" data-menu="${id}" aria-haspopup="menu" aria-expanded="false" aria-controls="menu-${id}">${label}</button>
    <div class="menu-popover" id="menu-${id}" role="menu" aria-label="${label}" hidden>
      ${entries.map(menuEntry).join("")}
    </div>
  </div>`;
}

function toolButton(action: string, icon: string, label: string, pressed?: boolean, badge?: string): string {
  return `<button class="tool-button" type="button" data-action="${action}" title="${label}" aria-label="${label}" ${pressed === undefined ? "" : `aria-pressed="${pressed}"`}>
    <span class="tool-icon"><i data-lucide="${icon}" aria-hidden="true"></i>${badge ? `<span class="axis-badge" aria-hidden="true">${badge}</span>` : ""}</span>
  </button>`;
}

const displayOptions = DISPLAY_MODE_ORDER.map(
  (mode) => `<option value="${mode}">${DISPLAY_MODE_LABELS[mode]}</option>`,
).join("");

const shell = `
  <div class="application-frame">
    <header class="menu-bar">
      <div class="app-identity" aria-label="S 参数文件阅读器">
        <span class="app-symbol"><i data-lucide="activity" aria-hidden="true"></i></span>
        <span class="app-name">S 参数阅读器</span>
      </div>
      <nav class="menus" aria-label="应用菜单">
        ${menu("file", "文件", [
          { label: "打开 Touchstone 文件…", action: "open", shortcut: "Ctrl+O" },
          { label: "导出当前子图为 SVG…", action: "export", shortcut: "Ctrl+S" },
          { separator: true },
          { label: "首选项…", action: "preferences", shortcut: "Ctrl+," },
        ])}
        ${menu("edit", "编辑", [
          { label: "撤销当前子图上一步操作", action: "undo", shortcut: "U" },
          { label: "复制当前读数", action: "copy-reading", shortcut: "Ctrl+Shift+C" },
          { label: "重置视图", action: "fit", shortcut: "Ctrl+R" },
        ])}
        ${menu("chart", "图表", [
          { label: "单端 S 参数", action: "parameter-single-ended", checked: true, radio: true },
          { label: "混合模 S 参数", action: "parameter-mixed-mode", checked: false, radio: true },
          { label: "端口配对…", action: "pair-ports" },
          { separator: true },
          { label: "单图（1）", action: "layout-1", shortcut: "Ctrl+1", checked: true, radio: true },
          { label: "左右分栏（1 × 2）", action: "layout-1x2", shortcut: "Ctrl+2", checked: false, radio: true },
          { label: "上下分栏（2 × 1）", action: "layout-2x1", shortcut: "Ctrl+3", checked: false, radio: true },
          { label: "四宫格（2 × 2）", action: "layout-2x2", shortcut: "Ctrl+4", checked: false, radio: true },
          { separator: true },
          ...DISPLAY_MODE_ORDER.map((mode) => ({
            label: DISPLAY_MODE_LABELS[mode],
            action: `mode-${mode}`,
            checked: mode === "xy-db",
            radio: true,
          })),
        ])}
        ${menu("view", "视图", [
          { label: "放大", action: "zoom-in", shortcut: "Ctrl++" },
          { label: "缩小", action: "zoom-out", shortcut: "Ctrl+−" },
          { label: "适应窗口", action: "fit", shortcut: "F" },
          { separator: true },
          { label: "修改横坐标范围…", action: "edit-frequency-range" },
          { label: "修改纵坐标范围…", action: "edit-value-range" },
          { label: "锁定横轴范围", action: "lock-frequency", checked: false },
          { label: "锁定纵轴范围", action: "lock-value", checked: false },
          { separator: true },
          { label: "显示网格", action: "toggle-grid", shortcut: "G", checked: true },
          { label: "添加标尺", action: "add-ruler", shortcut: "V" },
          { label: "显示所有标尺", action: "toggle-cursor", checked: true },
          { label: "显示图例", action: "toggle-legend", shortcut: "L", checked: true },
          { separator: true },
          { label: "切换浅色／深色", action: "theme", shortcut: "T" },
        ])}
        ${menu("help", "帮助", [
          { label: "键盘快捷键", action: "shortcuts", shortcut: "Ctrl+F1" },
          { label: "关于 S 参数阅读器", action: "about" },
        ])}
      </nav>
      <div class="local-badge"><span aria-hidden="true"></span>本地工作区</div>
    </header>

    <div class="toolbar" role="toolbar" aria-label="图表工具">
      <div class="tool-group">
        ${toolButton("open", "folder-open", "打开 Touchstone 文件（Ctrl+O）")}
        ${toolButton("export", "download", "导出当前子图为 SVG（Ctrl+S）")}
      </div>
      <span class="toolbar-separator" aria-hidden="true"></span>
      <div class="tool-group layout-tools" aria-label="子图布局">
        ${toolButton("layout-1", "square", "单图（Ctrl+1）", true)}
        ${toolButton("layout-1x2", "columns-2", "左右分栏（Ctrl+2）", false)}
        ${toolButton("layout-2x1", "rows-2", "上下分栏（Ctrl+3）", false)}
        ${toolButton("layout-2x2", "grid-2-x-2", "四宫格（Ctrl+4）", false)}
      </div>
      <span class="toolbar-separator" aria-hidden="true"></span>
      <div class="tool-group" aria-label="S 参数模式">
        <label class="display-control parameter-mode-control" title="切换单端与混合模 S 参数">
          <i data-lucide="activity" aria-hidden="true"></i>
          <select id="parameter-mode" aria-label="S 参数模式">
            <option value="single-ended">单端</option>
            <option value="mixed-mode">混合模</option>
          </select>
          <i class="select-chevron" data-lucide="chevron-down" aria-hidden="true"></i>
        </label>
        ${toolButton("pair-ports", "settings", "配置单端端口与差分对")}
      </div>
      <label class="display-control" title="切换当前子图的显示形式">
        <i data-lucide="chart-spline" aria-hidden="true"></i>
        <select id="display-mode" aria-label="当前子图显示形式">${displayOptions}</select>
        <i class="select-chevron" data-lucide="chevron-down" aria-hidden="true"></i>
      </label>
      <span class="toolbar-separator" aria-hidden="true"></span>
      <div class="tool-group">
        ${toolButton("zoom-out", "zoom-out", "缩小")}
        ${toolButton("zoom-in", "zoom-in", "放大")}
        ${toolButton("fit", "maximize", "适应窗口（F）")}
      </div>
      <span class="toolbar-separator" aria-hidden="true"></span>
      <div class="tool-group" aria-label="坐标范围锁定">
        ${toolButton("lock-frequency", "lock", "锁定当前子图横轴范围", false, "X")}
        ${toolButton("lock-value", "lock", "锁定当前子图纵轴范围", false, "Y")}
      </div>
      <span class="toolbar-separator" aria-hidden="true"></span>
      <div class="tool-group">
        ${toolButton("toggle-grid", "grid-2-x-2", "显示或隐藏网格（G）", true)}
        ${toolButton("toggle-cursor", "crosshair", "显示或隐藏当前子图的所有标尺", true)}
        ${toolButton("toggle-legend", "list-checks", "显示或隐藏图例（L）", true)}
      </div>
      <div class="toolbar-spacer"></div>
      <span id="data-mode" class="data-mode">界面预览 · 示例数据</span>
      <button id="theme-toggle" class="tool-button theme-toggle" type="button" data-action="theme" aria-label="切换深色模式" title="切换浅色／深色（T）">
        <i data-lucide="sun" class="icon-sun" aria-hidden="true"></i>
        <i data-lucide="moon" class="icon-moon" aria-hidden="true"></i>
      </button>
      ${toolButton("shortcuts", "circle-help", "键盘快捷键")}
    </div>

    <main class="workspace">
      <section class="plot-panel" aria-labelledby="plot-title">
        <div class="plot-heading">
          <div class="plot-title-group">
            <div class="plot-title-line">
              <h1 id="plot-title">S 参数</h1>
              <span id="active-plot-label" class="parameter-tag">子图 1 · XY · dB</span>
            </div>
            <p><span class="demo-dot" aria-hidden="true"></span><span id="dataset-description">演示网络 · 2 端口 · 50 Ω</span></p>
            <p id="port-mapping" class="port-mapping" hidden></p>
          </div>
          <p class="selection-hint">单击子图将其选中，再切换显示形式</p>
        </div>
        <div id="chart-grid" class="plot-grid" data-layout="1"></div>
      </section>
    </main>

    <footer class="status-bar">
      <span class="status-ready"><span aria-hidden="true"></span><span id="status-message">就绪</span></span>
      <span id="cursor-status" class="cursor-status"></span>
      <span id="range-label" class="range-label"></span>
      <span id="point-count" class="point-count">241 频点</span>
    </footer>
  </div>

  <input id="file-input" type="file" accept=".snp,.ts,.s1p,.s2p,.s3p,.s4p,.s5p,.s6p,.s7p,.s8p,.s9p,.s10p,.s11p,.s12p,.s13p,.s14p,.s15p,.s16p" hidden />

  <dialog id="preferences-dialog" aria-labelledby="preferences-title">
    <form method="dialog">
      <div class="dialog-heading">
        <div><span class="dialog-icon"><i data-lucide="settings" aria-hidden="true"></i></span><h2 id="preferences-title">首选项</h2></div>
        <button class="dialog-close" value="close" aria-label="关闭首选项"><i data-lucide="x" aria-hidden="true"></i></button>
      </div>
      <fieldset class="theme-options">
        <legend>外观</legend>
        <label><input type="radio" name="theme" value="system" checked /><span>跟随系统<small>自动匹配设备的浅色或深色外观</small></span></label>
        <label><input type="radio" name="theme" value="light" /><span>浅色<small>明亮的工作区与高对比度曲线</small></span></label>
        <label><input type="radio" name="theme" value="dark" /><span>深色<small>适合长时间查看测量数据</small></span></label>
      </fieldset>
      <p class="dialog-note">主题偏好仅保存在当前浏览器中，不会上传。</p>
      <div class="dialog-actions"><button class="primary-button" value="close">完成</button></div>
    </form>
  </dialog>

  <dialog id="info-dialog" aria-labelledby="info-title">
    <div class="dialog-heading">
      <div><span class="dialog-icon"><i data-lucide="circle-help" aria-hidden="true"></i></span><h2 id="info-title"></h2></div>
      <button class="dialog-close" type="button" data-action="close-info" aria-label="关闭对话框"><i data-lucide="x" aria-hidden="true"></i></button>
    </div>
    <div id="info-content"></div>
    <div class="dialog-actions"><button class="primary-button" type="button" data-action="close-info">关闭</button></div>
  </dialog>

  <dialog id="trace-dialog" aria-labelledby="trace-dialog-title">
    <div class="dialog-heading">
      <div><span class="dialog-icon"><i data-lucide="plus" aria-hidden="true"></i></span><h2 id="trace-dialog-title">添加曲线</h2></div>
      <button class="dialog-close" type="button" data-action="close-trace-dialog" aria-label="关闭添加曲线"><i data-lucide="x" aria-hidden="true"></i></button>
    </div>
    <p class="trace-dialog-intro">选择要加入当前子图的参数。同一参数也可以添加到其他子图。</p>
    <label class="trace-search-label" for="trace-search">搜索曲线
      <input id="trace-search" type="search" placeholder="输入 S 参数或端口描述" autocomplete="off" spellcheck="false" />
    </label>
    <div id="trace-options" class="trace-options"></div>
    <div class="dialog-actions"><button class="primary-button" type="button" data-action="close-trace-dialog">完成</button></div>
  </dialog>

  <dialog id="pairing-dialog" class="pairing-dialog" aria-labelledby="pairing-title">
    <form id="pairing-form" novalidate>
      <div class="dialog-heading">
        <div><span class="dialog-icon"><i data-lucide="settings" aria-hidden="true"></i></span><h2 id="pairing-title">端口配对</h2></div>
        <button class="dialog-close" type="button" data-action="close-pairing" aria-label="关闭端口配对"><i data-lucide="x" aria-hidden="true"></i></button>
      </div>
      <p id="pairing-description" class="trace-dialog-intro"></p>
      <div class="pairing-toolbar">
        <button type="button" data-pairing-add="single"><i data-lucide="plus" aria-hidden="true"></i>单端端口</button>
        <button type="button" data-pairing-add="pair"><i data-lucide="plus" aria-hidden="true"></i>差分对</button>
        <button type="button" data-action="pairing-default">恢复默认</button>
      </div>
      <div id="pairing-rows" class="pairing-rows"></div>
      <p class="dialog-note">每个物理端口只能使用一次。差模参考阻抗为 2Z0，共模为 Z0/2；应用后切换为混合模视图。</p>
      <p id="pairing-error" class="form-error" role="alert" hidden></p>
      <div class="dialog-actions"><button type="button" data-action="close-pairing">取消</button><button class="primary-button" type="submit">应用并查看混合模</button></div>
    </form>
  </dialog>

  <dialog id="axis-range-dialog" aria-labelledby="axis-range-title">
    <form id="axis-range-form" novalidate>
      <div class="dialog-heading">
        <div><span class="dialog-icon"><i data-lucide="lock" aria-hidden="true"></i></span><h2 id="axis-range-title">编辑坐标范围</h2></div>
        <button class="dialog-close" type="button" data-action="close-axis-range" aria-label="关闭坐标编辑"><i data-lucide="x" aria-hidden="true"></i></button>
      </div>
      <p id="axis-range-description" class="trace-dialog-intro"></p>
      <label class="axis-input-label" for="axis-range-input"><span id="axis-range-min-caption">坐标数值</span>
        <input id="axis-range-input" name="axis-value" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" required />
      </label>
      <label id="axis-range-max-field" class="axis-input-label" for="axis-range-max-input" hidden>最大值
        <input id="axis-range-max-input" name="axis-max-value" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" />
      </label>
      <p class="dialog-note">支持 u、m、k、M、G 前缀，例如 100 k、2 G、250 m、-40 dB。应用后锁定此轴。</p>
      <p id="axis-range-error" class="form-error" role="alert" hidden></p>
      <div class="dialog-actions"><button type="button" data-action="close-axis-range">取消</button><button class="primary-button" type="submit">应用并锁定</button></div>
    </form>
  </dialog>

  <dialog id="marker-dialog" aria-labelledby="marker-dialog-title">
    <form id="marker-form" novalidate>
      <div class="dialog-heading">
        <div><span class="dialog-icon"><i data-lucide="crosshair" aria-hidden="true"></i></span><h2 id="marker-dialog-title">编辑标点</h2></div>
        <button class="dialog-close" type="button" data-action="close-marker" aria-label="关闭标点编辑"><i data-lucide="x" aria-hidden="true"></i></button>
      </div>
      <p id="marker-description" class="trace-dialog-intro"></p>
      <label class="axis-input-label" for="marker-frequency">频率
        <input id="marker-frequency" name="marker-frequency" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" required />
      </label>
      <label id="marker-value-field" class="axis-input-label" for="marker-value"><span id="marker-value-caption">值</span>
        <input id="marker-value" name="marker-value" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" />
      </label>
      <p id="marker-reading" class="dialog-note marker-reading"></p>
      <p id="marker-input-note" class="dialog-note">频率和值支持 u、m、k、M、G 工程前缀。修改值时自动定位到最近的曲线等值点；无交点时移动到左端。</p>
      <p id="marker-error" class="form-error" role="alert" hidden></p>
      <div class="dialog-actions marker-actions"><button type="button" class="danger-button" data-action="delete-marker">删除标点</button><span></span><button type="button" data-action="close-marker">取消</button><button class="primary-button" type="submit">应用</button></div>
    </form>
  </dialog>

  <div id="toast" class="toast" role="status" aria-live="polite" hidden></div>
`;

export function renderApp(root: HTMLElement): void {
  root.innerHTML = shell;
  createIcons({ icons, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });

  function requiredElement<T extends Element>(selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`应用界面缺少 ${selector} 节点。`);
    return element;
  }

  const chartGrid = requiredElement<HTMLElement>("#chart-grid");
  const fileInput = requiredElement<HTMLInputElement>("#file-input");
  const displaySelect = requiredElement<HTMLSelectElement>("#display-mode");
  const parameterModeSelect = requiredElement<HTMLSelectElement>("#parameter-mode");
  const preferencesDialog = requiredElement<HTMLDialogElement>("#preferences-dialog");
  const infoDialog = requiredElement<HTMLDialogElement>("#info-dialog");
  const traceDialog = requiredElement<HTMLDialogElement>("#trace-dialog");
  const traceSearchInput = requiredElement<HTMLInputElement>("#trace-search");
  const traceOptions = requiredElement<HTMLElement>("#trace-options");
  const pairingDialog = requiredElement<HTMLDialogElement>("#pairing-dialog");
  const pairingForm = requiredElement<HTMLFormElement>("#pairing-form");
  const pairingRows = requiredElement<HTMLElement>("#pairing-rows");
  const pairingError = requiredElement<HTMLElement>("#pairing-error");
  const axisRangeDialog = requiredElement<HTMLDialogElement>("#axis-range-dialog");
  const axisRangeForm = requiredElement<HTMLFormElement>("#axis-range-form");
  const axisRangeInput = requiredElement<HTMLInputElement>("#axis-range-input");
  const axisRangeMaxField = requiredElement<HTMLLabelElement>("#axis-range-max-field");
  const axisRangeMaxInput = requiredElement<HTMLInputElement>("#axis-range-max-input");
  const axisRangeError = requiredElement<HTMLElement>("#axis-range-error");
  const markerDialog = requiredElement<HTMLDialogElement>("#marker-dialog");
  const markerForm = requiredElement<HTMLFormElement>("#marker-form");
  const markerFrequencyInput = requiredElement<HTMLInputElement>("#marker-frequency");
  const markerValueField = requiredElement<HTMLLabelElement>("#marker-value-field");
  const markerValueInput = requiredElement<HTMLInputElement>("#marker-value");
  const markerError = requiredElement<HTMLElement>("#marker-error");
  const demoTraces = createDemoTraces();
  let sourceData: SingleEndedData = { portCount: 2, referenceResistance: 50, traces: demoTraces };
  let mixedModeConfig = defaultMixedModeConfig(sourceData.portCount);
  let mixedModeData: MixedModeData | null = null;
  let pairingDraft: MixedModeConfig = { ports: [] };
  let parameterMode: ParameterMode = "single-ended";
  let currentFileName = "演示网络";
  let currentPointCount = demoTraces[0].points.length;
  let traces = demoTraces;
  let traceMetadata = new Map(traces.map((trace) => [trace.id, trace]));

  let charts: ChartView[] = [];
  let currentLayout: PlotLayout = "1";
  let activePlotIndex = 0;
  let traceDialogPlotIndex = 0;
  let axisEdit: { chart: ChartView; axis: AxisKind; bound: AxisBound | "both" } | null = null;
  let markerEdit: { chart: ChartView; id: number; kind: "marker" | "ruler" } | null = null;
  let showLegend = true;
  let openMenu: string | null = null;
  let toastTimer = 0;
  const media = window.matchMedia("(prefers-color-scheme: dark)");

  function activeChart(): ChartView | undefined {
    return charts[activePlotIndex];
  }

  function toast(message: string): void {
    const element = root.querySelector<HTMLElement>("#toast");
    if (!element) return;
    window.clearTimeout(toastTimer);
    element.textContent = message;
    element.hidden = false;
    toastTimer = window.setTimeout(() => {
      element.hidden = true;
    }, 3600);
  }

  function themeMode(): ThemeMode {
    const value = document.documentElement.dataset.theme;
    return value === "light" || value === "dark" ? value : "system";
  }

  function applyTheme(): void {
    const dark = themeMode() === "dark" || (themeMode() === "system" && media.matches);
    document.documentElement.dataset.effectiveTheme = dark ? "dark" : "light";
    const toggle = root.querySelector<HTMLButtonElement>("#theme-toggle");
    toggle?.setAttribute("aria-pressed", String(dark));
    toggle?.setAttribute("aria-label", dark ? "切换到浅色模式" : "切换到深色模式");
    root.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
      input.checked = input.value === themeMode();
    });
    root.querySelectorAll<HTMLElement>(".trace-swatch").forEach((swatch) => {
      const owner = swatch.closest("[data-trace], [data-add-trace-id]");
      const id = owner?.getAttribute("data-trace") ?? owner?.getAttribute("data-add-trace-id");
      if (id) swatch.style.setProperty("--trace-color", traceColor(id, dark));
    });
  }

  function setTheme(mode: ThemeMode): void {
    try {
      if (mode === "system") localStorage.removeItem("at-theme");
      else localStorage.setItem("at-theme", mode);
    } catch {
      // 浏览器禁用存储时，主题仍在当前会话生效。
    }
    if (mode === "system") delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = mode;
    applyTheme();
    charts.forEach((chart) => chart.render());
  }

  function closeMenus(returnFocus = false): void {
    if (!openMenu) return;
    const previous = openMenu;
    openMenu = null;
    root.querySelectorAll<HTMLElement>("[data-menu-root]").forEach((element) => {
      const trigger = element.querySelector("button");
      const popover = element.querySelector(".menu-popover");
      if (trigger) trigger.setAttribute("aria-expanded", "false");
      if (popover instanceof HTMLElement) popover.hidden = true;
    });
    if (returnFocus) root.querySelector<HTMLButtonElement>(`[data-menu="${previous}"]`)?.focus();
  }

  function showMenu(id: string, focusFirst = false): void {
    if (openMenu === id && !focusFirst) {
      closeMenus();
      return;
    }
    closeMenus();
    openMenu = id;
    const menuRoot = root.querySelector<HTMLElement>(`[data-menu-root="${id}"]`);
    const trigger = menuRoot?.querySelector("button");
    const popover = menuRoot?.querySelector<HTMLElement>(".menu-popover");
    trigger?.setAttribute("aria-expanded", "true");
    if (popover) popover.hidden = false;
    if (focusFirst) popover?.querySelector<HTMLButtonElement>(".menu-item")?.focus();
  }

  function syncChoice(action: string, active: boolean): void {
    root.querySelectorAll<HTMLButtonElement>(`[data-action="${action}"]`).forEach((button) => {
      const role = button.getAttribute("role");
      if (role === "menuitemcheckbox" || role === "menuitemradio") {
        button.setAttribute("aria-checked", String(active));
        const check = button.querySelector(".menu-check");
        if (check) check.textContent = active ? "✓" : "";
      } else {
        button.setAttribute("aria-pressed", String(active));
      }
    });
  }

  function syncChartUi(): void {
    const chart = activeChart();
    if (!chart) return;
    const states: Record<string, boolean> = {
      "toggle-grid": chart.state.showGrid,
      "toggle-cursor": chart.state.showRulers,
      "toggle-legend": showLegend,
      "lock-frequency": chart.state.frequencyLocked,
      "lock-value": chart.state.valueLocked,
    };
    for (const [action, active] of Object.entries(states)) syncChoice(action, active);
    for (const layout of LAYOUT_ORDER) syncChoice(`layout-${layout}`, layout === currentLayout);
    for (const mode of DISPLAY_MODE_ORDER) syncChoice(`mode-${mode}`, mode === chart.mode);
    syncChoice("parameter-single-ended", parameterMode === "single-ended");
    syncChoice("parameter-mixed-mode", parameterMode === "mixed-mode");
    parameterModeSelect.value = parameterMode;
    const mapping = requiredElement<HTMLElement>("#port-mapping");
    mapping.hidden = parameterMode !== "mixed-mode" || !mixedModeData;
    mapping.textContent = mixedModeData && parameterMode === "mixed-mode"
      ? `端口映射：${mixedModeMapping(mixedModeData)}`
      : "";

    root.querySelectorAll<HTMLElement>(".legend").forEach((legend) => {
      legend.toggleAttribute("hidden", !showLegend);
    });
    root.querySelectorAll<HTMLElement>(".subplot[data-plot-index]").forEach((panel) => {
      const selected = Number(panel.dataset.plotIndex) === activePlotIndex;
      panel.classList.toggle("is-selected", selected);
      panel.dataset.selected = String(selected);
    });
    root.querySelectorAll<HTMLButtonElement>("[data-select-plot]").forEach((button) => {
      button.setAttribute("aria-pressed", String(Number(button.dataset.selectPlot) === activePlotIndex));
    });
    root.querySelectorAll<HTMLButtonElement>("[data-trace]").forEach((button) => {
      const owner = charts[Number(button.dataset.plotIndex)];
      button.setAttribute("aria-pressed", String(owner?.state.visibleTraces.has(button.dataset.trace as TraceId) ?? false));
    });
    charts.forEach((item, index) => {
      const label = root.querySelector<HTMLElement>(`[data-mode-label="${index}"]`);
      if (label) label.textContent = DISPLAY_MODE_LABELS[item.mode];
      const labels = item.traceIds.map(traceLabel);
      const title = root.querySelector<HTMLElement>(`[data-plot-title="${index}"]`);
      if (title) title.textContent = labels.length > 0 ? labels.join(" · ") : "空子图";
      const panel = root.querySelector<HTMLElement>(`.subplot[data-plot-index="${index}"]`);
      panel?.setAttribute("aria-label", `子图 ${index + 1}：${labels.join("、") || "空"}`);
    });
    displaySelect.value = chart.mode;
    const activeLabel = root.querySelector<HTMLElement>("#active-plot-label");
    if (activeLabel) activeLabel.textContent = `子图 ${activePlotIndex + 1} · ${DISPLAY_MODE_LABELS[chart.mode]}`;
    const range = root.querySelector<HTMLElement>("#range-label");
    if (range) {
      range.textContent = `${formatFrequency(chart.state.viewport.minFrequency)} – ${formatFrequency(chart.state.viewport.maxFrequency)}`;
    }
    const cursor = root.querySelector<HTMLElement>("#cursor-status");
    const selectedMarker = chart.state.markers.selectedMarkerId === null
      ? null
      : chart.markerDetails(chart.state.markers.selectedMarkerId);
    const selectedRulerId = chart.state.rulers.selectedRulerId;
    const selectedRulerFrequency = selectedRulerId === null ? null : chart.rulerFrequency(selectedRulerId);
    if (cursor) {
      const reading = chart.traceIds.length === 0
        ? "当前子图未添加曲线"
        : selectedMarker
          ? `${selectedMarker.label} · ${selectedMarker.traceLabel} · ${formatFrequency(selectedMarker.frequency)} · ${selectedMarker.valueLabel} · Q 编辑 · Del 删除`
          : selectedRulerFrequency !== null
            ? `标尺 ${selectedRulerId} · ${formatFrequency(selectedRulerFrequency)} · Q 编辑 · Del／右键删除`
            : chart.state.showRulers && chart.state.rulers.rulers.length > 0
              ? chart.cursorText()
              : "V 添加标尺 · M／D 标点 · A／B 配对";
      const outsideCount = chart.outOfRangeMeasurementCount;
      cursor.textContent = `${reading}${outsideCount > 0 ? ` · ${outsideCount} 个测量对象在视图外` : ""}`;
    }
  }

  function selectPlot(index: number): void {
    if (!charts[index] || activePlotIndex === index) return;
    activePlotIndex = index;
    syncChartUi();
  }

  function traceLabel(id: TraceId): string {
    return traceMetadata.get(id)?.label ?? id;
  }

  function traceSwatch(id: TraceId): string {
    const dark = document.documentElement.dataset.effectiveTheme === "dark";
    return `<span class="trace-swatch" style="--trace-color: ${traceColor(id, dark)}" aria-hidden="true"></span>`;
  }

  function legendMarkup(plotIndex: number, traceIds: TraceId[]): string {
    return traceIds.map((id) => {
      const trace = traceMetadata.get(id);
      const label = traceLabel(id);
      return `<span class="legend-item" data-trace-item="${id}">
        <button type="button" class="trace-remove" data-plot-index="${plotIndex}" data-remove-trace="${id}" aria-label="从子图 ${plotIndex + 1} 删除 ${label}" title="从当前子图删除 ${label}"><i data-lucide="x" aria-hidden="true"></i></button>
        <button type="button" class="trace-toggle" data-plot-index="${plotIndex}" data-trace="${id}" aria-pressed="true" title="显示或隐藏 ${label}（${trace?.description ?? label}）">
          ${traceSwatch(id)}
          <span><strong>${label}</strong><small>${trace?.description ?? ""}</small></span>
        </button>
      </span>`;
    }).join("");
  }

  function rebuildLegend(plotIndex: number): void {
    const chart = charts[plotIndex];
    const legend = root.querySelector<HTMLElement>(`.subplot[data-plot-index="${plotIndex}"] .legend`);
    if (!chart || !legend) return;
    legend.innerHTML = legendMarkup(plotIndex, chart.traceIds);
    createIcons({ icons, root: legend, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });
  }

  function renderTraceOptions(): void {
    const chart = charts[traceDialogPlotIndex];
    if (!chart) return;
    const available = traces.filter((trace) => !chart.traceIds.includes(trace.id));
    const query = traceSearchInput.value.trim().toLocaleLowerCase();
    const filtered = query
      ? available.filter((trace) => `${trace.label} ${trace.description}`.toLocaleLowerCase().includes(query))
      : available;
    const title = root.querySelector<HTMLElement>("#trace-dialog-title");
    if (title) title.textContent = `添加曲线 · 子图 ${traceDialogPlotIndex + 1}`;
    traceOptions.innerHTML = filtered.length > 0 ? filtered.map((trace) => `
      <button type="button" class="trace-option" data-add-trace-id="${trace.id}">
        ${traceSwatch(trace.id)}
        <span><strong>${trace.label}</strong><small>${trace.description}</small></span>
        <i data-lucide="plus" aria-hidden="true"></i>
      </button>`).join("") : `<p class="trace-options-empty">${available.length === 0 ? "所有可用曲线均已添加到当前子图。" : "没有匹配的曲线，请尝试其他关键词。"}</p>`;
    createIcons({ icons, root: traceDialog, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });
  }

  function openTraceDialog(plotIndex: number): void {
    if (!charts[plotIndex]) return;
    selectPlot(plotIndex);
    traceDialogPlotIndex = plotIndex;
    traceSearchInput.value = "";
    renderTraceOptions();
    traceDialog.showModal();
    requestAnimationFrame(() => traceSearchInput.focus());
  }

  function openAxisEditor(chart: ChartView, axis: AxisKind, bound: AxisBound | "both"): void {
    if (chart.mode === "smith" || chart.mode === "polar") {
      toast("史密斯圆和极坐标使用固定单位圆，请切换到 XY 显示形式后编辑范围。");
      return;
    }
    axisEdit = { chart, axis, bound };
    const editingBoth = bound === "both";
    const axisLabel = axis === "frequency" ? "横轴" : "纵轴";
    const boundLabel = bound === "min" ? "最小值" : "最大值";
    requiredElement<HTMLElement>("#axis-range-title").textContent = editingBoth
      ? `修改${axisLabel}范围`
      : `编辑${axisLabel}${boundLabel}`;
    requiredElement<HTMLElement>("#axis-range-description").textContent = axis === "frequency"
      ? `输入${editingBoth ? "最小和最大" : ""}频率及可选单位，例如 100 k、20 MHz 或 2 G。`
      : `输入${DISPLAY_MODE_LABELS[chart.mode]}的${editingBoth ? "最小值和最大值" : "坐标边界"}，例如 250 m 或 -40 dB。`;
    const formatBound = (endpoint: AxisBound): string => {
      const value = axis === "frequency"
        ? endpoint === "min" ? chart.state.viewport.minFrequency : chart.state.viewport.maxFrequency
        : endpoint === "min" ? chart.state.viewport.minDb : chart.state.viewport.maxDb;
      return axis === "frequency"
        ? formatFrequency(value)
        : `${Number(value.toPrecision(10))}${chart.mode === "xy-db" || chart.mode === "xy-logdb" ? " dB" : ""}`;
    };
    requiredElement<HTMLElement>("#axis-range-min-caption").textContent = editingBoth ? "最小值" : "坐标数值";
    axisRangeInput.value = formatBound(bound === "max" ? "max" : "min");
    axisRangeMaxInput.value = formatBound("max");
    axisRangeMaxField.hidden = !editingBoth;
    axisRangeMaxInput.required = editingBoth;
    axisRangeError.hidden = true;
    axisRangeError.textContent = "";
    axisRangeInput.removeAttribute("aria-invalid");
    axisRangeMaxInput.removeAttribute("aria-invalid");
    axisRangeDialog.showModal();
    requestAnimationFrame(() => {
      axisRangeInput.focus();
      axisRangeInput.select();
    });
  }

  function openMarkerEditor(chart: ChartView, id: number): void {
    const details = chart.markerDetails(id);
    if (!details) {
      toast("找不到要编辑的标点。");
      return;
    }
    markerEdit = { chart, id, kind: "marker" };
    requiredElement<HTMLElement>("#marker-dialog-title").textContent = `编辑标点 ${details.label}`;
    requiredElement<HTMLElement>("#marker-description").textContent =
      `${details.traceLabel} · ${details.quantity} · 可修改频率，或输入值以寻找最近的曲线等值点。`;
    requiredElement<HTMLElement>("#marker-reading").textContent = `当前读数：${details.valueLabel}`;
    const unit = details.quantity === "db" ? "dB" : details.quantity === "phase" ? "°" : "";
    requiredElement<HTMLElement>("#marker-value-caption").textContent = `值${unit ? `（${unit}）` : ""}`;
    requiredElement<HTMLElement>("#marker-input-note").textContent =
      "频率和值支持 u、m、k、M、G 工程前缀。修改值时自动定位到最近的曲线等值点；无交点时移动到左端。";
    requiredElement<HTMLButtonElement>('[data-action="delete-marker"]').textContent = "删除标点";
    markerValueField.hidden = false;
    markerValueInput.required = true;
    markerFrequencyInput.value = formatFrequency(details.frequency);
    markerValueInput.value = details.valueLabel;
    markerValueInput.dataset.dirty = "false";
    markerError.hidden = true;
    markerError.textContent = "";
    markerFrequencyInput.removeAttribute("aria-invalid");
    markerValueInput.removeAttribute("aria-invalid");
    markerDialog.showModal();
    requestAnimationFrame(() => {
      markerFrequencyInput.focus();
      markerFrequencyInput.select();
    });
  }

  function openRulerEditor(chart: ChartView, id: number): void {
    const frequency = chart.rulerFrequency(id);
    if (frequency === null) {
      toast("找不到要编辑的标尺。");
      return;
    }
    markerEdit = { chart, id, kind: "ruler" };
    requiredElement<HTMLElement>("#marker-dialog-title").textContent = `编辑标尺 ${id}`;
    requiredElement<HTMLElement>("#marker-description").textContent = "调整标尺的频率位置；删除标尺不会影响其他标尺或标点。";
    requiredElement<HTMLElement>("#marker-reading").textContent = `当前频率：${formatFrequency(frequency)}`;
    requiredElement<HTMLElement>("#marker-input-note").textContent =
      "支持 u、m、k、M、G 工程前缀和 Hz 单位。频率须位于当前横轴范围内。";
    requiredElement<HTMLButtonElement>('[data-action="delete-marker"]').textContent = "删除标尺";
    markerValueField.hidden = true;
    markerValueInput.required = false;
    markerFrequencyInput.value = formatFrequency(frequency);
    markerError.hidden = true;
    markerError.textContent = "";
    markerFrequencyInput.removeAttribute("aria-invalid");
    markerDialog.showModal();
    requestAnimationFrame(() => {
      markerFrequencyInput.focus();
      markerFrequencyInput.select();
    });
  }

  function updateParameterDataset(): void {
    traces = parameterMode === "mixed-mode" && mixedModeData ? mixedModeData.traces : [...sourceData.traces];
    traceMetadata = new Map(traces.map((trace) => [trace.id, trace]));
    activePlotIndex = 0;
    buildCharts();
    const referenceResistance = sourceData.referenceResistance;
    requiredElement<HTMLElement>("#dataset-description").textContent = parameterMode === "mixed-mode" && mixedModeData
      ? `${currentFileName} · ${sourceData.portCount} 物理端口 → ${mixedModeData.portCount} 逻辑端口 · Z0 = ${referenceResistance} Ω · Zdiff = ${referenceResistance * 2} Ω · Zcm = ${referenceResistance / 2} Ω`
      : `${currentFileName} · ${sourceData.portCount} 物理端口 · ${referenceResistance} Ω`;
    requiredElement<HTMLElement>("#point-count").textContent = `${currentPointCount} 频点`;
    syncChartUi();
  }

  function setParameterMode(mode: ParameterMode): void {
    if (mode === "mixed-mode" && !mixedModeData) {
      try {
        mixedModeData = transformToMixedMode(sourceData, mixedModeConfig);
      } catch (error) {
        parameterModeSelect.value = parameterMode;
        toast(error instanceof Error ? error.message : "无法生成混合模数据。");
        return;
      }
    }
    parameterMode = mode;
    updateParameterDataset();
    requiredElement<HTMLElement>("#status-message").textContent = mode === "mixed-mode"
      ? `已切换为混合模视图 · ${mixedModeMapping(mixedModeData as MixedModeData)}`
      : "已切换为原始单端视图";
  }

  function availablePairingPorts(config = pairingDraft): number[] {
    const used = new Set(config.ports.flatMap((item) => item.kind === "single"
      ? [item.port]
      : [item.positive, item.negative]));
    return Array.from({ length: sourceData.portCount }, (_, index) => index + 1)
      .filter((port) => !used.has(port));
  }

  function syncPairingAvailability(): void {
    const available = availablePairingPorts().length;
    const single = pairingDialog.querySelector<HTMLButtonElement>('[data-pairing-add="single"]');
    const pair = pairingDialog.querySelector<HTMLButtonElement>('[data-pairing-add="pair"]');
    if (single) {
      single.disabled = available < 1;
      single.title = available < 1 ? "所有物理端口均已配置" : "添加一个单端端口";
    }
    if (pair) {
      pair.disabled = available < 2;
      pair.title = available < 2 ? "添加差分对至少需要两个空闲物理端口" : "添加一个差分对";
    }
  }

  function renderPairingEditor(): void {
    pairingRows.innerHTML = pairingRowsMarkup(pairingDraft, sourceData.portCount);
    pairingError.hidden = true;
    pairingError.textContent = "";
    syncPairingAvailability();
    createIcons({ icons, root: pairingDialog, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });
  }

  function openPairingDialog(): void {
    pairingDraft = structuredClone(mixedModeConfig);
    requiredElement<HTMLElement>("#pairing-description").textContent =
      `配置 ${sourceData.portCount} 个物理端口。未配对端口可保留为单端；差分对的顺序决定 D1、D2 等逻辑编号。`;
    renderPairingEditor();
    pairingDialog.showModal();
    requestAnimationFrame(() => pairingRows.querySelector<HTMLSelectElement>("select")?.focus());
  }

  function applyPairingConfig(config: MixedModeConfig): void {
    const transformed = transformToMixedMode(sourceData, config);
    mixedModeConfig = structuredClone(config);
    mixedModeData = transformed;
    parameterMode = "mixed-mode";
    updateParameterDataset();
    requiredElement<HTMLElement>("#status-message").textContent =
      `已应用端口配对 · ${mixedModeMapping(transformed)}`;
    toast("混合模曲线已更新，可通过子图“＋”添加共模和模式转换曲线。");
  }

  function buildCharts(): void {
    charts.forEach((chart) => chart.dispose());
    const definition = LAYOUT_DEFINITIONS[currentLayout];
    const initialPlots = parameterMode === "mixed-mode" && mixedModeData
      ? defaultMixedModePlots(mixedModeData, currentLayout)
      : definition.plots;
    const plotTraces = initialPlots.map((ids) => ids.filter((id) => traceMetadata.has(id)));
    activePlotIndex = Math.min(activePlotIndex, plotTraces.length - 1);
    chartGrid.dataset.layout = currentLayout;
    chartGrid.innerHTML = plotTraces.map((traceIds, plotIndex) => {
      const labels = traceIds.map(traceLabel);
      return `<section class="subplot${plotIndex === activePlotIndex ? " is-selected" : ""}" data-plot-index="${plotIndex}" data-selected="${plotIndex === activePlotIndex}" aria-label="子图 ${plotIndex + 1}：${labels.join("、")}">
        <div class="subplot-heading">
          <button type="button" class="subplot-select" data-select-plot="${plotIndex}" aria-pressed="${plotIndex === activePlotIndex}" title="选择子图 ${plotIndex + 1}">
            <strong data-plot-title="${plotIndex}">${labels.join(" · ") || "空子图"}</strong><small data-mode-label="${plotIndex}">${DISPLAY_MODE_LABELS["xy-db"]}</small>
          </button>
          <div class="legend" aria-label="子图 ${plotIndex + 1} 曲线管理">${legendMarkup(plotIndex, traceIds)}</div>
          <button type="button" class="add-trace" data-add-trace="${plotIndex}" aria-label="向子图 ${plotIndex + 1} 添加曲线" title="添加曲线"><i data-lucide="plus" aria-hidden="true"></i></button>
        </div>
        <div id="chart-${plotIndex}" class="chart-canvas" aria-label="子图 ${plotIndex + 1} 曲线显示区"></div>
      </section>`;
    }).join("");
    createIcons({ icons, root: chartGrid, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });
    charts = plotTraces.map((traceIds, plotIndex) => new ChartView(
      requiredElement<HTMLElement>(`#chart-${plotIndex}`),
      traces,
      {
        traceIds,
        onChange: () => syncChartUi(),
        onSelect: () => selectPlot(plotIndex),
        onEditAxis: (axis, bound) => {
          const chart = charts[plotIndex];
          if (chart) openAxisEditor(chart, axis, bound);
        },
        onEditMarker: (id) => {
          const chart = charts[plotIndex];
          if (chart) openMarkerEditor(chart, id);
        },
        onEditRuler: (id) => {
          const chart = charts[plotIndex];
          if (chart) openRulerEditor(chart, id);
        },
      },
    ));
  }

  function setLayout(layout: PlotLayout): void {
    currentLayout = layout;
    activePlotIndex = 0;
    buildCharts();
    syncChartUi();
    const status = root.querySelector<HTMLElement>("#status-message");
    if (status) status.textContent = `已切换为${LAYOUT_DEFINITIONS[layout].label}`;
  }

  function exportSvg(): void {
    const svg = activeChart()?.svg;
    if (!svg) return;
    const source = new XMLSerializer().serializeToString(svg);
    const blob = new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n', source], {
      type: "image/svg+xml;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "s-parameter-chart.svg";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("当前子图已导出为 SVG。 ");
  }

  function showInfo(kind: "shortcuts" | "about"): void {
    const title = root.querySelector<HTMLElement>("#info-title");
    const content = root.querySelector<HTMLElement>("#info-content");
    if (!title || !content) return;
    if (kind === "shortcuts") {
      title.textContent = "键盘快捷键";
      content.innerHTML = `<dl class="shortcut-list">
        <div><dt>打开文件</dt><dd>Ctrl + O</dd></div>
        <div><dt>导出当前子图 SVG</dt><dd>Ctrl + S</dd></div>
        <div><dt>单图 / 左右 / 上下 / 四宫格</dt><dd>Ctrl + 1…4</dd></div>
        <div><dt>放大 / 缩小</dt><dd>Ctrl + + / Ctrl + −</dd></div>
        <div><dt>适应窗口 / 撤销</dt><dd>F / U</dd></div>
        <div><dt>添加一根标尺</dt><dd>V</dd></div>
        <div><dt>曲线标点 / 链式差值</dt><dd>M / D</dd></div>
        <div><dt>固定配对起点 / 终点</dt><dd>A / B</dd></div>
        <div><dt>编辑选中标点或标尺</dt><dd>Q；标点也可右键</dd></div>
        <div><dt>删除选中标点或标尺</dt><dd>Del；标尺也可右键</dd></div>
        <div><dt>移动选中的标尺或标点</dt><dd>拖拽 / 滚轮</dd></div>
        <div><dt>平移</dt><dd>鼠标左键拖拽空白区</dd></div>
        <div><dt>框选缩放</dt><dd>鼠标右键拖拽空白区</dd></div>
        <div><dt>网格 / 图例</dt><dd>G / L</dd></div>
        <div><dt>切换主题</dt><dd>T</dd></div>
      </dl><p class="dialog-note">先将鼠标靠近 XY 曲线，再按 M、A 或 B；D 沿用上一个标点的曲线。滚轮向上提高频率；未选中测量对象时，滚轮用于缩放。</p>`;
    } else {
      title.textContent = "关于 S 参数阅读器";
      content.innerHTML = `<div class="about-product"><span class="app-symbol"><i data-lucide="activity" aria-hidden="true"></i></span><strong>S 参数阅读器</strong><span>1.0.0 · 本地解析</span></div>
        <p>独立、本地的 Touchstone 1.x 文件阅读工具，支持 1–16 端口完整 S 参数矩阵、可配置端口配对和混合模变换，以及 RI、MA、DB 数据格式。</p>
        <p class="dialog-note">文件只在当前浏览器中读取，不会上传。暂不支持 Touchstone 2.0、Y／Z／G／H 参数和矩阵省略格式。</p>`;
    }
    createIcons({ icons, root: infoDialog, attrs: { "stroke-width": 1.7, "aria-hidden": "true" } });
    infoDialog.showModal();
  }

  async function executeAction(action: string): Promise<void> {
    closeMenus();
    if (action.startsWith("layout-")) {
      const layout = action.slice("layout-".length) as PlotLayout;
      if (LAYOUT_ORDER.includes(layout)) setLayout(layout);
      return;
    }
    if (action.startsWith("mode-")) {
      const mode = action.slice("mode-".length) as DisplayMode;
      if (DISPLAY_MODE_ORDER.includes(mode)) activeChart()?.setMode(mode);
      return;
    }
    const chart = activeChart();
    switch (action) {
      case "open":
        fileInput.click();
        break;
      case "export":
        exportSvg();
        break;
      case "preferences":
        preferencesDialog.showModal();
        break;
      case "parameter-single-ended":
        setParameterMode("single-ended");
        break;
      case "parameter-mixed-mode":
        setParameterMode("mixed-mode");
        break;
      case "pair-ports":
        openPairingDialog();
        break;
      case "pairing-default":
        pairingDraft = defaultMixedModeConfig(sourceData.portCount);
        renderPairingEditor();
        break;
      case "zoom-in":
        charts.forEach((item) => item.zoom(0.8));
        break;
      case "zoom-out":
        charts.forEach((item) => item.zoom(1.25));
        break;
      case "fit":
        charts.forEach((item) => item.fit());
        break;
      case "edit-frequency-range":
        if (chart) openAxisEditor(chart, "frequency", "both");
        break;
      case "edit-value-range":
        if (chart) openAxisEditor(chart, "value", "both");
        break;
      case "lock-frequency":
        chart?.setAxisLocked("frequency", !chart.state.frequencyLocked);
        break;
      case "lock-value":
        chart?.setAxisLocked("value", !chart.state.valueLocked);
        break;
      case "toggle-grid":
        if (chart) {
          const visible = !chart.state.showGrid;
          charts.forEach((item) => item.setGrid(visible));
          syncChartUi();
        }
        break;
      case "add-ruler":
        if (chart) toast(chart.addVerticalRuler());
        break;
      case "toggle-cursor":
        if (chart) {
          if (chart.mode === "smith" || chart.mode === "polar") toast("标尺仅支持 XY 显示形式。");
          else chart.setRulersVisible(!chart.state.showRulers);
          syncChartUi();
        }
        break;
      case "undo":
        if (chart) {
          const undone = chart.undo();
          if (undone) {
            rebuildLegend(activePlotIndex);
            syncChartUi();
          }
          toast(undone ? "已撤销当前子图的上一步操作。" : "当前子图没有可撤销的操作。");
        }
        break;
      case "toggle-legend":
        showLegend = !showLegend;
        syncChartUi();
        break;
      case "theme":
        setTheme(document.documentElement.dataset.effectiveTheme === "dark" ? "light" : "dark");
        break;
      case "shortcuts":
        showInfo("shortcuts");
        break;
      case "about":
        showInfo("about");
        break;
      case "copy-reading":
        if (!chart) break;
        try {
          await navigator.clipboard.writeText(chart.cursorText());
          toast("当前测量读数已复制。 ");
        } catch {
          toast("无法访问剪贴板，请检查浏览器权限。 ");
        }
        break;
      case "close-info":
        infoDialog.close();
        break;
      case "close-trace-dialog":
        traceDialog.close();
        break;
      case "close-pairing":
        pairingDialog.close();
        break;
      case "close-axis-range":
        axisRangeDialog.close();
        break;
      case "close-marker":
        markerDialog.close();
        break;
      case "delete-marker":
        if (markerEdit) {
          const kind = markerEdit.kind;
          const removed = kind === "ruler"
            ? markerEdit.chart.removeRuler(markerEdit.id)
            : markerEdit.chart.removeMarker(markerEdit.id);
          if (removed) {
            markerDialog.close();
            toast(`${kind === "ruler" ? "标尺" : "标点"}已删除，可按 U 撤销。`);
          }
        }
        break;
    }
  }

  root.addEventListener("click", (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const menuButton = target?.closest<HTMLButtonElement>("[data-menu]");
    if (menuButton) {
      event.stopPropagation();
      showMenu(menuButton.dataset.menu ?? "");
      return;
    }
    const pairingAdd = target?.closest<HTMLButtonElement>("[data-pairing-add]");
    if (pairingAdd) {
      pairingDraft = readPairingConfig(pairingRows);
      const available = availablePairingPorts();
      const kind = pairingAdd.dataset.pairingAdd;
      const required = kind === "single" ? 1 : 2;
      if (pairingAdd.disabled || available.length < required) {
        pairingError.textContent = kind === "single"
          ? "所有物理端口均已配置，请先删除或合并现有配置行。"
          : "添加差分对至少需要两个空闲物理端口。";
        pairingError.hidden = false;
        return;
      }
      pairingDraft = {
        ports: [...pairingDraft.ports, kind === "single"
          ? { kind: "single", port: available[0] }
          : { kind: "pair", positive: available[0], negative: available[1] }],
      };
      renderPairingEditor();
      return;
    }
    const pairingRemove = target?.closest<HTMLButtonElement>("[data-remove-pairing-row]");
    if (pairingRemove) {
      pairingDraft = readPairingConfig(pairingRows);
      const removeIndex = Number(pairingRemove.dataset.removePairingRow);
      pairingDraft = { ports: pairingDraft.ports.filter((_, index) => index !== removeIndex) };
      renderPairingEditor();
      return;
    }
    const selectButton = target?.closest<HTMLButtonElement>("[data-select-plot]");
    if (selectButton) {
      selectPlot(Number(selectButton.dataset.selectPlot));
      return;
    }
    const addButton = target?.closest<HTMLButtonElement>("[data-add-trace]");
    if (addButton) {
      openTraceDialog(Number(addButton.dataset.addTrace));
      return;
    }
    const removeButton = target?.closest<HTMLButtonElement>("[data-remove-trace]");
    if (removeButton) {
      const index = Number(removeButton.dataset.plotIndex);
      selectPlot(index);
      charts[index]?.removeTrace(removeButton.dataset.removeTrace ?? "");
      rebuildLegend(index);
      syncChartUi();
      return;
    }
    const addOption = target?.closest<HTMLButtonElement>("[data-add-trace-id]");
    if (addOption) {
      const chart = charts[traceDialogPlotIndex];
      if (chart?.addTrace(addOption.dataset.addTraceId ?? "")) {
        rebuildLegend(traceDialogPlotIndex);
        renderTraceOptions();
        syncChartUi();
      }
      return;
    }
    const traceButton = target?.closest<HTMLButtonElement>("[data-trace]");
    if (traceButton) {
      const index = Number(traceButton.dataset.plotIndex);
      selectPlot(index);
      charts[index]?.toggleTrace(traceButton.dataset.trace as TraceId);
      syncChartUi();
      return;
    }
    const actionButton = target?.closest<HTMLButtonElement>("[data-action]");
    if (actionButton) void executeAction(actionButton.dataset.action ?? "");
  });

  root.querySelectorAll<HTMLElement>("[data-menu-root]").forEach((menuRoot) => {
    menuRoot.addEventListener("pointerenter", () => {
      if (openMenu && openMenu !== menuRoot.dataset.menuRoot) showMenu(menuRoot.dataset.menuRoot ?? "");
    });
    menuRoot.addEventListener("keydown", (event) => {
      const items = Array.from(menuRoot.querySelectorAll<HTMLButtonElement>(".menu-item"));
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        if (index < 0) showMenu(menuRoot.dataset.menuRoot ?? "", true);
        else items[(index + 1) % items.length]?.focus();
      } else if (event.key === "ArrowUp" && index >= 0) {
        event.preventDefault();
        items[(index - 1 + items.length) % items.length]?.focus();
      } else if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
        event.preventDefault();
        const triggers = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-menu]"));
        const current = triggers.findIndex((item) => item.dataset.menu === menuRoot.dataset.menuRoot);
        const next = (current + (event.key === "ArrowRight" ? 1 : -1) + triggers.length) % triggers.length;
        showMenu(triggers[next]?.dataset.menu ?? "", index >= 0);
      }
    });
  });

  document.addEventListener("click", (event) => {
    if (event.target instanceof Element && !event.target.closest("[data-menu-root]")) closeMenus();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeMenus(true);
    const editing = event.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(event.target.tagName);
    if (editing || infoDialog.open || preferencesDialog.open || traceDialog.open || pairingDialog.open
      || axisRangeDialog.open || markerDialog.open) return;
    const key = event.key.toLowerCase();
    if (event.ctrlKey && key === "o") {
      event.preventDefault();
      void executeAction("open");
    } else if (event.ctrlKey && key === "s") {
      event.preventDefault();
      void executeAction("export");
    } else if (event.ctrlKey && event.shiftKey && key === "c") {
      event.preventDefault();
      void executeAction("copy-reading");
    } else if (event.ctrlKey && ["1", "2", "3", "4"].includes(key)) {
      event.preventDefault();
      const layout = LAYOUT_ORDER[Number(key) - 1];
      if (layout) void executeAction(`layout-${layout}`);
    } else if (event.ctrlKey && key === "r") {
      event.preventDefault();
      void executeAction("fit");
    } else if (event.ctrlKey && ["+", "="].includes(event.key)) {
      event.preventDefault();
      void executeAction("zoom-in");
    } else if (event.ctrlKey && event.key === "-") {
      event.preventDefault();
      void executeAction("zoom-out");
    } else if (event.ctrlKey && event.key === "F1") {
      event.preventDefault();
      void executeAction("shortcuts");
    } else if (event.ctrlKey && event.key === ",") {
      event.preventDefault();
      void executeAction("preferences");
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey) {
      const actions: Record<string, string> = {
        f: "fit",
        v: "add-ruler",
        u: "undo",
        g: "toggle-grid",
        l: "toggle-legend",
        t: "theme",
      };
      if (actions[key]) {
        event.preventDefault();
        void executeAction(actions[key]);
      } else if (["m", "d", "a", "b"].includes(key)) {
        event.preventDefault();
        const chart = activeChart();
        if (chart) toast(chart.handleMarkerKey(key.toUpperCase() as MarkerKind));
      } else if (key === "q") {
        event.preventDefault();
        if (!activeChart()?.requestMeasurementEdit()) toast("请先选中一个标尺或标点，再按 Q 编辑。");
      } else if (key === "delete") {
        event.preventDefault();
        const removed = activeChart()?.deleteSelectedMeasurement();
        if (removed) toast(`${removed === "ruler" ? "标尺" : "标点"}已删除，可按 U 撤销。`);
        else toast("请先选中要删除的标尺或标点。");
      }
    }
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const status = requiredElement<HTMLElement>("#status-message");
    status.textContent = `正在本地读取 ${file.name}…`;
    try {
      const data = parseTouchstone(file.name, await file.text());
      sourceData = data;
      mixedModeConfig = defaultMixedModeConfig(data.portCount);
      mixedModeData = null;
      parameterMode = "single-ended";
      currentFileName = file.name;
      currentPointCount = data.pointCount;
      updateParameterDataset();
      requiredElement<HTMLElement>("#data-mode").textContent = `${file.name} · 本地文件`;
      status.textContent = `已加载 ${file.name} · ${data.portCount} 端口 · ${data.pointCount} 频点`;
      toast(`已在本地打开 ${file.name}，可配置端口配对并切换混合模视图。`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "无法读取文件。";
      status.textContent = `打开 ${file.name} 失败`;
      toast(message);
    } finally {
      fileInput.value = "";
    }
  });

  traceSearchInput.addEventListener("input", renderTraceOptions);

  pairingRows.addEventListener("change", (event) => {
    pairingError.hidden = true;
    if (!(event.target instanceof HTMLSelectElement)) return;
    if (!event.target.matches("[data-pairing-kind]")) {
      // 普通端口选择直接同步草稿，后续类型切换不依赖已变化的 DOM 结构。
      pairingDraft = readPairingConfig(pairingRows);
      syncPairingAvailability();
      return;
    }
    const index = Number(event.target.closest<HTMLElement>("[data-pairing-row]")?.dataset.pairingRow);
    const current = pairingDraft.ports[index];
    const nextKind = event.target.value;
    if (!current || (nextKind !== "single" && nextKind !== "pair") || nextKind === current.kind) return;
    if (nextKind === "single") {
      const port = current.kind === "pair" ? current.positive : current.port;
      pairingDraft = { ports: pairingDraft.ports.map((item, itemIndex) => itemIndex === index
        ? { kind: "single", port }
        : item) };
    } else {
      const positive = current.kind === "single" ? current.port : current.positive;
      const otherRows = { ports: pairingDraft.ports.filter((_, itemIndex) => itemIndex !== index) };
      const negative = availablePairingPorts(otherRows).find((port) => port !== positive);
      if (negative === undefined) {
        event.target.value = current.kind;
        pairingError.textContent = "切换为差分对还需要一个空闲物理端口。";
        pairingError.hidden = false;
        return;
      }
      pairingDraft = { ports: pairingDraft.ports.map((item, itemIndex) => itemIndex === index
        ? { kind: "pair", positive, negative }
        : item) };
    }
    renderPairingEditor();
  });

  pairingForm.addEventListener("submit", (event) => {
    event.preventDefault();
    try {
      applyPairingConfig(readPairingConfig(pairingRows));
      pairingDialog.close();
    } catch (error) {
      pairingError.textContent = error instanceof Error ? error.message : "无法应用端口配对。";
      pairingError.hidden = false;
    }
  });

  parameterModeSelect.addEventListener("change", () => {
    const mode = parameterModeSelect.value as ParameterMode;
    if (mode === "single-ended" || mode === "mixed-mode") setParameterMode(mode);
  });

  axisRangeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const edit = axisEdit;
    if (!edit) return;
    let invalidInput = axisRangeInput;
    try {
      const value = parseEngineeringValue(axisRangeInput.value);
      if (edit.bound === "both") {
        invalidInput = axisRangeMaxInput;
        const maximum = parseEngineeringValue(axisRangeMaxInput.value);
        edit.chart.setAxisRange(edit.axis, value, maximum);
      } else {
        edit.chart.setAxisBound(edit.axis, edit.bound, value);
      }
      const axisLabel = edit.axis === "frequency" ? "横轴" : "纵轴";
      axisRangeDialog.close();
      toast(`${axisLabel}范围已更新并锁定；解锁后可恢复自动适配。`);
    } catch (error) {
      axisRangeError.textContent = error instanceof Error ? error.message : "无法应用坐标范围。";
      axisRangeError.hidden = false;
      invalidInput.setAttribute("aria-invalid", "true");
      invalidInput.focus();
    }
  });
  for (const input of [axisRangeInput, axisRangeMaxInput]) {
    input.addEventListener("input", () => {
      axisRangeError.hidden = true;
      axisRangeInput.removeAttribute("aria-invalid");
      axisRangeMaxInput.removeAttribute("aria-invalid");
    });
  }
  axisRangeDialog.addEventListener("close", () => {
    // 旧对话框的 close 事件可能在新一轮编辑打开后才送达。
    if (!axisRangeDialog.open) axisEdit = null;
  });

  markerForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const edit = markerEdit;
    if (!edit) return;
    let invalidInput = markerFrequencyInput;
    try {
      const frequency = parseEngineeringValue(markerFrequencyInput.value);
      let message = "标尺频率已更新，可按 U 撤销。";
      if (edit.kind === "ruler") {
        edit.chart.setRulerFrequency(edit.id, frequency);
      } else {
        const details = edit.chart.markerDetails(edit.id);
        if (!details) throw new Error("找不到要编辑的标点。");
        invalidInput = markerValueInput;
        const targetValue = parseEngineeringValue(markerValueInput.value);
        if (markerValueInput.dataset.dirty === "true") {
          const result = edit.chart.setMarkerValue(edit.id, targetValue);
          const actualValue = edit.chart.markerDetails(edit.id)?.valueLabel ?? String(result.value);
          message = result.matched
            ? `已定位到最近的等值点，实际值 ${actualValue}。`
            : `当前范围内没有该值，已移动到左端，实际值 ${actualValue}。`;
        } else {
          invalidInput = markerFrequencyInput;
          edit.chart.setMarkerFrequency(edit.id, frequency);
          message = "标点频率已更新，可按 U 撤销。";
        }
      }
      markerDialog.close();
      toast(message);
    } catch (error) {
      markerError.textContent = error instanceof Error ? error.message : "无法更新标点或标尺。";
      markerError.hidden = false;
      invalidInput.setAttribute("aria-invalid", "true");
      invalidInput.focus();
    }
  });
  for (const input of [markerFrequencyInput, markerValueInput]) {
    input.addEventListener("input", () => {
      if (input === markerValueInput) markerValueInput.dataset.dirty = "true";
      markerError.hidden = true;
      markerFrequencyInput.removeAttribute("aria-invalid");
      markerValueInput.removeAttribute("aria-invalid");
    });
  }
  markerDialog.addEventListener("close", () => {
    if (!markerDialog.open) markerEdit = null;
  });

  displaySelect.addEventListener("change", () => {
    const mode = displaySelect.value as DisplayMode;
    if (DISPLAY_MODE_ORDER.includes(mode)) activeChart()?.setMode(mode);
  });
  root.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach((input) => {
    input.addEventListener("change", () => setTheme(input.value as ThemeMode));
  });
  root.querySelectorAll<HTMLDialogElement>("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
  });
  media.addEventListener("change", () => {
    if (themeMode() === "system") {
      applyTheme();
      charts.forEach((chart) => chart.render());
    }
  });

  buildCharts();
  applyTheme();
  syncChartUi();
}
