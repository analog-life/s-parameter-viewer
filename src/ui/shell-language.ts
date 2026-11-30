import { t } from "../i18n";

const english: ReadonlyMap<string, string> = new Map([
  ["S 参数文件阅读器", "S-Parameter File Viewer"],
  ["S 参数阅读器", "S-Parameter Viewer"],
  ["应用菜单", "Application menu"],
  ["文件", "File"],
  ["编辑", "Edit"],
  ["图表", "Chart"],
  ["视图", "View"],
  ["帮助", "Help"],
  ["打开 Touchstone 文件…", "Open Touchstone file…"],
  ["导出当前子图为 SVG…", "Export current plot as SVG…"],
  ["首选项…", "Preferences…"],
  ["撤销当前子图上一步操作", "Undo last action in current plot"],
  ["复制当前读数", "Copy current readings"],
  ["重置视图", "Reset view"],
  ["单端 S 参数", "Single-ended S-parameters"],
  ["混合模 S 参数", "Mixed-mode S-parameters"],
  ["端口配对…", "Port pairing…"],
  ["单图（1）", "Single plot (1)"],
  ["左右分栏（1 × 2）", "Side by side (1 × 2)"],
  ["上下分栏（2 × 1）", "Stacked (2 × 1)"],
  ["四宫格（2 × 2）", "Grid (2 × 2)"],
  ["XY · 实部 / 虚部", "XY · Real / Imaginary"],
  ["XY · 幅值 / 相位", "XY · Magnitude / Phase"],
  ["史密斯圆", "Smith chart"],
  ["极坐标", "Polar plot"],
  ["放大", "Zoom in"],
  ["缩小", "Zoom out"],
  ["适应窗口", "Fit to view"],
  ["修改横坐标范围…", "Edit X-axis range…"],
  ["修改纵坐标范围…", "Edit Y-axis range…"],
  ["锁定横轴范围", "Lock X-axis range"],
  ["锁定纵轴范围", "Lock Y-axis range"],
  ["显示网格", "Show grid"],
  ["添加标尺", "Add ruler"],
  ["显示所有标尺", "Show all rulers"],
  ["显示图例", "Show legend"],
  ["切换浅色／深色", "Toggle light/dark theme"],
  ["键盘快捷键", "Keyboard shortcuts"],
  ["关于 S 参数阅读器", "About S-Parameter Viewer"],
  ["本地工作区", "Local workspace"],
  ["图表工具", "Chart tools"],
  ["打开 Touchstone 文件（Ctrl+O）", "Open Touchstone file (Ctrl+O)"],
  ["导出当前子图为 SVG（Ctrl+S）", "Export current plot as SVG (Ctrl+S)"],
  ["子图布局", "Plot layout"],
  ["单图（Ctrl+1）", "Single plot (Ctrl+1)"],
  ["左右分栏（Ctrl+2）", "Side by side (Ctrl+2)"],
  ["上下分栏（Ctrl+3）", "Stacked (Ctrl+3)"],
  ["四宫格（Ctrl+4）", "Grid (Ctrl+4)"],
  ["S 参数模式", "S-parameter mode"],
  ["切换单端与混合模 S 参数", "Switch between single-ended and mixed-mode S-parameters"],
  ["单端", "Single-ended"],
  ["混合模", "Mixed mode"],
  ["文件混合模", "Mixed-mode file"],
  ["配置单端端口与差分对", "Configure single-ended ports and differential pairs"],
  ["切换当前子图的显示形式", "Change the current plot type"],
  ["当前子图显示形式", "Current plot type"],
  ["适应窗口（F）", "Fit to view (F)"],
  ["坐标范围锁定", "Axis range locks"],
  ["锁定当前子图横轴范围", "Lock the current X-axis range"],
  ["锁定当前子图纵轴范围", "Lock the current Y-axis range"],
  ["显示或隐藏网格（G）", "Show or hide grid (G)"],
  ["显示或隐藏当前子图的所有标尺", "Show or hide all rulers in the current plot"],
  ["显示或隐藏图例（L）", "Show or hide legend (L)"],
  ["切换浅色／深色（T）", "Toggle light/dark theme (T)"],
  ["S 参数", "S-Parameters"],
  ["单击子图将其选中，再切换显示形式", "Select a plot to change its type"],
  ["首选项", "Preferences"],
  ["关闭首选项", "Close preferences"],
  ["语言", "Language"],
  ["外观", "Appearance"],
  ["跟随系统", "System"],
  ["自动匹配设备的浅色或深色外观", "Match the device theme"],
  ["浅色", "Light"],
  ["明亮的工作区与高对比度曲线", "Bright workspace with high-contrast traces"],
  ["深色", "Dark"],
  ["适合长时间查看测量数据", "Dim workspace for viewing measurements"],
  ["语言和主题偏好仅保存在当前浏览器中。", "Language and theme preferences are stored in this browser."],
  ["完成", "Done"],
  ["关闭对话框", "Close dialog"],
  ["关闭", "Close"],
  ["添加曲线", "Add trace"],
  ["关闭添加曲线", "Close trace picker"],
  ["选择要加入当前子图的参数。同一参数也可以添加到其他子图。", "Choose a trace for the current plot. You can use the same trace in other plots."],
  ["搜索曲线", "Search traces"],
  ["输入 S 参数或端口描述", "Enter an S-parameter or port description"],
  ["端口配对", "Port pairing"],
  ["关闭端口配对", "Close port pairing"],
  ["单端端口", "Single-ended port"],
  ["差分对", "Differential pair"],
  ["恢复默认", "Restore defaults"],
  ["每个物理端口只能使用一次。差模参考阻抗为 2Z0，共模为 Z0/2；应用后切换为混合模视图。", "Use each physical port once. The differential reference impedance is 2Z0 and the common-mode reference impedance is Z0/2. Applying switches to mixed mode."],
  ["取消", "Cancel"],
  ["应用并查看混合模", "Apply and view mixed mode"],
  ["编辑坐标范围", "Edit axis range"],
  ["关闭坐标编辑", "Close axis editor"],
  ["坐标数值", "Axis value"],
  ["最大值", "Maximum"],
  ["支持 u、m、k、M、G 前缀，例如 100 k、2 G、250 m、-40 dB。应用后锁定此轴。", "Use u, m, k, M or G prefixes (100 k, 2 G, 250 m, −40 dB). Applying locks this axis."],
  ["应用并锁定", "Apply and lock"],
  ["编辑标点", "Edit marker"],
  ["关闭标点编辑", "Close marker editor"],
  ["频率", "Frequency"],
  ["值", "Value"],
  ["删除标点", "Delete marker"],
  ["应用", "Apply"],
]);

export function shellLabel(label: string): string {
  return t(label, english.get(label) ?? label);
}

/** Bind the static shell once so changing language preserves controls and their listeners. */
export function bindShellLanguage(root: HTMLElement): () => void {
  const bindings: Array<{ node: Text | Attr; original: string; translated: string }> = [];
  function bind(node: Text | Attr): void {
    const original = node.nodeValue ?? "";
    const label = original.trim();
    const translated = english.get(label);
    if (translated) bindings.push({ node, original, translated: original.replace(label, translated) });
  }
  const text = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = text.nextNode(); node; node = text.nextNode()) bind(node as Text);
  for (const element of root.querySelectorAll("[aria-label], [title], [placeholder]")) {
    for (const attribute of ["aria-label", "title", "placeholder"]) {
      const node = element.getAttributeNode(attribute);
      if (node) bind(node);
    }
  }
  return () => {
    for (const { node, original, translated } of bindings) node.nodeValue = t(original, translated);
  };
}
