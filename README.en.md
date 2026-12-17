# S-Parameter File Viewer

**Version 1.0.2** · [简体中文](README.md)

An independent, browser-based Touchstone `.sNp` file viewer and analysis tool for RF, microwave and high-speed interconnect work. It supports 1–16-port S-parameters, configurable differential port pairs, mixed-mode transformation, multiple plots, local zooming, rulers and marker measurements.

The application does not load pages, stylesheets, scripts or backend services from the Analog Tools website. File parsing, mixed-mode calculations, plotting and exports all run in the browser without uploading files or measurements. Releases include the source for development and testing, plus a standalone Web ZIP published on GitHub Releases. A desktop installer is not part of this version.

## Contents

- [Download and Static Deployment](#download-and-static-deployment)
- [What's New in 1.0.2](#whats-new-in-102)
- [Quick Start](#quick-start)
- [Main Features](#main-features)
- [Usage Guide](#usage-guide)
- [Keyboard and Mouse Controls](#keyboard-and-mouse-controls)
- [Touchstone File Support](#touchstone-file-support)
- [Mixed-Mode S-Parameters](#mixed-mode-s-parameters)
- [Engineering Value Input](#engineering-value-input)
- [Checks, Builds, and Browser Verification](#checks-builds-and-browser-verification)
- [Project Structure and Technical Conventions](#project-structure-and-technical-conventions)
- [Web Visual Specification](#web-visual-specification)
- [License](#license)
- [Privacy, Deployment, and Current Limitations](#privacy-deployment-and-current-limitations)

## Download and Static Deployment

- **Download the release:** open [GitHub Releases](https://github.com/analog-life/s-parameter-viewer/releases) and download [s-parameter-viewer-v1.0.2-web.zip](https://github.com/analog-life/s-parameter-viewer/releases/download/v1.0.2/s-parameter-viewer-v1.0.2-web.zip).
- **Extract and serve:** the ZIP contains `index.html`, `assets/`, `favicon.svg`, `LICENSE` and `LICENSE-lucide.txt` at its root. Extract it into any directory served by a static web server, for example `https://example.com/viewer/`. All application paths are relative, so the same files work at the site root or under a subdirectory.
- **Use HTTP(S):** serve the extracted directory over HTTP(S). Browsers generally do not allow module scripts to run when a page is opened directly with `file://`.
- **Build from source:** install Node.js 22.13 or later and npm 10 or later, run `npm ci` and `npm run build` in the source directory, then upload everything in `dist/` to a static site.
- **Browser-local processing:** parsing, mixed-mode calculations, measurements, SVG export and all interactions run locally. The application does not upload files or measurement data and has no backend, database, account system or external CDN dependency.

## What's New in 1.0.2

- **V ruler and M marker alignment:** ruler intersections, M marker positions and readings, hit detection and value search on XY plots now follow the displayed polyline that is actually drawn. The linear and logarithmic frequency axes use their respective coordinate mapping. The previous approach interpolated complex values between samples and converted the result to a display quantity; that could diverge visibly from the curve in steep or phase-cancellation regions. The bug is fixed. Rulers, markers and the status bar now use the same path, and XY dB, LogdB, real/imaginary and magnitude/phase modes have been regression-tested. Smith and polar plots continue to use the existing complex trace interpolation semantics.
- **A light/C dark visual adjustments:** selected toolbar items use a light theme-tinted background with a weaker outline, dropdowns use fewer borders, the legend delete control is placed to the right of the trace name as a bare cross, and the central status reading uses the theme accent color. At 375 px width, the main toolbar scrolls independently while language, theme and help remain visible.
- **SVG export colors:** standalone exported SVG files resolve the current theme's background, grid, text and trace colors into literal values instead of relying on CSS variables from the original page. Light and dark exports retain their respective colors and can be opened independently.
- **Verification:** type checking, 62 unit tests, the production build and the complete browser smoke suite pass. The browser suite includes a constructed-data regression that covers XY curve alignment between samples with opposite phase.

## Quick Start

### Requirements

- Node.js 22.13 or later
- npm 10 or later
- Chrome or Edge for browser verification

### Install and Start

```bash
npm ci
npm run dev
```

The default development address is `http://127.0.0.1:7100/`. Change the host or port through Vite:

```bash
npm run dev -- --host 127.0.0.1 --port 8080
```

On first launch the viewer opens a clearly labeled two-port demo network so the plot, rulers and markers can be explored immediately. Click the Open button or press `Ctrl+O` to load a local Touchstone file.

## Main Features

### Files and Data

- Reads `.s1p`–`.s16p`, `.snp` and `.ts` files with up to 16 ports.
- Supports Touchstone 1.x and 2.x with Hz, kHz, MHz and GHz frequency units, and RI, MA and DB data formats.
- Parsing failures explain the file and error in a dialog while leaving the existing plot usable.
- Loading another file displays its original data and initializes the default port pairing for single-ended files.

### Plots and Display Modes

- Single plot, 1 × 2 side-by-side, 2 × 1 stacked and 2 × 2 grid layouts.
- Each plot independently selects XY dB, XY LogdB, XY Real / Imaginary, XY Magnitude / Phase, Smith chart or polar plot.
- Traces can be added, removed, hidden and assigned to multiple plots; empty plots are allowed.
- The Add Trace dialog filters by parameter name and port description.
- Every S-parameter has a stable light/dark color, and the legend shows both parameter name and physical meaning.
- Ports 1–9 use labels such as `S11`. When either index has two digits, labels use forms such as `S(1,11)` and `S(11,1)`, with internal IDs `S1_11` and `S11_1`, so 11–16-port traces remain unambiguous.

### View Controls

- Fits the vertical range to the currently visible traces for each display quantity.
- Locks the frequency and value axes independently; ranges can also be entered through the menu or by double-clicking axis endpoints.
- Left-drag empty plot space to pan; right-drag empty plot space to box zoom.
- Panning and zooming respect axis locks. Press `F` to fit unlocked axes.
- Panning and box zoom are clamped to the fitted data range. Manual ranges may extend beyond it; subsequent wheel and button zooming keeps the current center continuously instead of snapping back to the data bounds.
- Switching between dB, real/imaginary and magnitude/phase unlocks and refits the value axis. dB ↔ LogdB and round trips through Smith/polar using the same XY quantity preserve the range and lock state.
- The current plot can be exported as standalone SVG with trace colors resolved to literal values for the current light/dark theme. Ruler readings can be copied, and grid and legend visibility can be toggled independently.

### Rulers and Markers

- Each XY plot starts with one vertical ruler; additional rulers can be added.
- Rulers show their number, frequency and readings for all visible traces, with overlapping readings automatically staggered.
- Rulers can be dragged, moved with the mouse wheel, edited by frequency and deleted individually. The global visibility toggle keeps ruler data.
- Markers support M single points, M/D chained delta measurements and A/B fixed paired deltas.
- Markers can be positioned by frequency; XY markers also support target-value search for the nearest matching point in the current range.
- XY ruler intersections, M markers, hit detection and value search use the displayed polyline. The behavior is consistent across linear and logarithmic frequency axes and dB, Real/Imaginary and Magnitude/Phase modes. Smith and polar markers continue to use the complex trace.
- Changing the view does not rewrite ruler or marker frequencies. Measurements outside the current frequency or value range are not drawn and the status bar reports how many are hidden; they reappear when the range is restored.
- Clicking a measurement only selects it. Dragging more than 4 px moves it. Pointer cancellation does not update its position.
- Each plot supports up to 60 undo steps for view, trace and measurement operations.

### Mixed-Mode Analysis

- A mixed-mode configuration consists of single-ended ports plus optional differential pairs. Every physical port must appear exactly once.
- Supports three-port baluns, fully differential four-port devices and other valid configurations that retain single-ended ports.
- Automatically derives single-ended, differential and common-mode logical ports and produces the complete mixed-mode S-parameter matrix.
- Three-port balun and four-port fully differential data have default trace assignments; other derived traces can be added through search.

### Appearance and Responsive Layout

- Choose Simplified Chinese or English under File → Preferences → Language, or use the A文 button beside the theme control.
- Follow the system theme, or select light or dark explicitly.
- Language and theme preferences are stored only in the current browser under `localStorage` keys `at-sp-language` and `at-theme`.
- The layout is desktop-first. At 375 px width, plots stack in a single column and the workspace scrolls vertically.

## Usage Guide

### 1. Open a File

1. Click Open in the toolbar, or choose File → Open Touchstone File.
2. Select a local file with an extension from `.s1p` through `.s16p`, `.snp` or `.ts`.
3. On success the status bar shows the filename, port count and reference impedance; the plot uses the file's complete frequency range.
4. On a format error, unsupported port count or non-S data, a dialog explains the problem and the previous data remains available.

### 2. Choose a Plot Layout

Use the toolbar layout buttons, the Plot menu, or `Ctrl+1`–`Ctrl+4`. The default two-port assignments are shown below; parameters that do not exist are omitted automatically.

| Layout | Default traces |
| --- | --- |
| Single plot | S11, S12, S21, S22 |
| 1 × 2 | S11, S21 on the left; S12, S22 on the right |
| 2 × 1 | S11, S21 on top; S12, S22 below |
| 2 × 2 | S11, S12, S21, S22 from left to right, top to bottom |

Click a plot to make it active. Display mode, axis ranges, rulers, markers and undo history are maintained independently per plot.

### 3. Switch Display Mode

| Display mode | Horizontal and vertical axes |
| --- | --- |
| XY · dB | Linear frequency; vertical value `20 log₁₀|S|` |
| XY · LogdB | Logarithmic frequency; vertical dB with decade ticks and engineering labels |
| XY · Real / Imaginary | Plots the real and imaginary parts of the complex S-parameter |
| XY · Magnitude / Phase | Linear magnitude; phase axis retains −180°–180° |
| Smith chart | Plots the complex reflection trajectory with constant-|Γ| circles, constant normalized-resistance circles and constant normalized-reactance circles |
| Polar plot | Plots the reflection coefficient trajectory with magnitude as radius and phase as angle |

Smith and polar plots use a fixed unit circle. Move the pointer near the visible trace inside the unit circle and press `M` to mark the nearest point and read its frequency and real (`Re`) and imaginary (`Im`) components. Traces with `|Γ| > 1` are clipped; for example, a transmission trace with gain above 0 dB may only be visible inside the unit circle.

### 4. Manage Traces

- Click the `+` control at the far right of a plot heading to add a trace.
- Filter the trace list by parameter name or description.
- Click the `×` to the right of a trace name in the legend to remove that trace.
- Click a legend item to show or hide its trace without changing its assignment.
- A trace can be added to more than one plot, and a plot can remove all traces.
- Adding, removing or hiding traces refits unlocked vertical axes.

### 5. Adjust Axis Ranges

- **Auto-fit:** fits the value axis to the visible traces for the current quantity. The frequency axis initially covers the full file frequency range.
- **Lock:** use the X/Y lock buttons or the corresponding View menu items to lock frequency or value independently.
- **Full range:** choose View → Edit Frequency Range or Edit Value Range and enter both endpoints.
- **Endpoint editing:** double-click the minimum or maximum axis label, or focus it and press Enter or Space.
- **Manual input behavior:** applying a range locks that axis to prevent later trace or fit operations from overwriting it.
- **Quantity changes:** dB, real/imaginary and magnitude/phase use different value dimensions; switching to one of them unlocks and refits the value axis. dB ↔ LogdB keeps the same dimension, so the range and lock state are preserved.
- **Smith/polar round trips:** entering those modes preserves the previous XY quantity and view. Returning to the same quantity restores the view and lock state; returning to a different quantity refits the new dimension.
- **Validation:** a linear frequency minimum may be 0; a logarithmic frequency minimum must be greater than 0. Minimum must be below maximum, and all values must be finite.

### 6. Pan and Box Zoom

- Drag empty XY plot space with the left mouse button to pan; the cursor becomes a grab hand.
- Drag empty XY plot space with the right mouse button to box zoom; the selection is constrained to the plot area.
- Very small selections are ignored.
- Locked axes remain unchanged during panning and box zoom.
- Press `F` to restore unlocked axes. `Ctrl+0` is not the fit shortcut.

### 7. Use Rulers

- Each XY plot has one ruler by default.
- Press `V` to add a ruler at the pointer frequency. If the pointer is outside the plotting area, the new ruler is placed at the middle of the current frequency range.
- The bottom of a ruler shows `R1`, `R2` and the frequency. The label normally sits at the lower right of the ruler and switches to the lower left near the right edge.
- Each visible curve has an intersection marker and a nearby reading. Overlapping or nearly equal readings are staggered vertically instead of being hidden.
- Click a ruler to select it. Drag it horizontally or use the wheel to move it; scrolling up raises the frequency.
- Press `Q` to open the frequency editor. Press `Del` or right-click a ruler to remove it.
- The toolbar and View menu's Show All Rulers item toggle visibility without deleting ruler data.
- If all rulers are deleted, the toggle clears; clicking it again creates and shows a new ruler.

### 8. Use Markers and Delta Measurements

#### M: Single Marker

1. Move the pointer near the target XY trace.
2. Press `M` to create a marker showing frequency and the current display value.
3. Drag the marker, or select it and use the mouse wheel to move it.
4. Right-click the marker, or select it and press `Q`, to open the editor. Press `Del` to delete it.

The marker editor supports frequency editing. XY markers also support positioning by value. After changing the Value field, the application searches the current frequency range along the visible polyline for the nearest matching point, including interpolated crossings between adjacent samples. If there is no crossing, the marker moves to the left edge of the current range and displays the actual value there.

#### D: Chained Delta

1. First create a marker with `M`, or select an existing marker.
2. Press `D` on the same trace to create the next marker.
3. An L-shaped guide, frequency difference and value difference are drawn between the new marker and the previous marker.
4. Repeating `D` forms the chain `M → D1 → D2 → …`; each new point is compared with the preceding point.

#### A/B: Fixed Paired Delta

1. Move the pointer near a trace and press `A` to create the reference point.
2. Move the pointer and press `B` to create the endpoint and show the difference.
3. Subsequent `A` or `B` presses move the corresponding endpoint without adding markers.
4. Pressing `B` for the first time requires an existing `A` point.

### 9. Undo

Press `U` to undo the previous operation in the active plot. Undo covers view ranges, trace assignment and visibility, and adding, moving, editing, showing, hiding or deleting rulers and markers. Each plot keeps the most recent 60 steps; switching plots does not mix their histories.

## Keyboard and Mouse Controls

| Action | Shortcut or mouse gesture |
| --- | --- |
| Open a Touchstone file | `Ctrl+O` |
| Export the current plot as SVG | `Ctrl+S` |
| Single / side-by-side / stacked / grid layout | `Ctrl+1` / `Ctrl+2` / `Ctrl+3` / `Ctrl+4` |
| Zoom in / out | `Ctrl++` / `Ctrl+-` |
| Fit to view | `F` |
| Undo the last operation in the current plot | `U` |
| Add a ruler | `V` |
| Create a marker | `M` |
| Create a chained delta marker | `D` |
| Create or move a fixed pair endpoint | `A` / `B` |
| Edit the selected ruler or marker | `Q` |
| Delete the selected ruler or marker | `Del` |
| Delete a ruler | Right-click the ruler |
| Edit a marker | Right-click the marker |
| Move a selected ruler or marker | Drag / mouse wheel; scrolling up raises frequency |
| Pan the view | Left-drag empty XY plot space |
| Box zoom | Right-drag empty XY plot space |
| Zoom the view when no measurement is selected | Mouse wheel |
| Toggle grid / legend | `G` / `L` |
| Toggle theme | `T` |

Move the pointer near a trace before pressing `M`, `A` or `B`. Rulers, `D` chained deltas and `A`/`B` paired deltas are available on XY plots. `D` continues the previous marker's trace.

## Touchstone File Support

The file structure and matrix ordering follow the IBIS Open Forum specification: [Touchstone 2.1](https://www.ibis.org/touchstone_ver2.1/).

### Supported

- Touchstone 1.x numeric extensions identify the port count. Generic `.snp` and `.ts` files infer the port count from the complete matrix size at each frequency. The frequency must be the first value on each frequency row, followed by pairs of numbers on that row and continuation rows.
- Touchstone 2.0 and 2.1 `[Number of Ports]` declarations. Supports `Full`, `Lower` and `Upper` matrices, reads two-port data in the declared order, and fills triangular data according to symmetry.
- Option lines specify Hz, kHz, MHz or GHz and RI, MA or DB data formats.
- Parameter type S.
- Frequency units Hz, kHz, MHz and GHz; real reference impedance per port.
- Comments, line continuations and per-port real reference impedance.
- Noise-containing two-port data can be opened and plotted. Frequencies must strictly increase. 0 Hz can be viewed on a linear frequency axis.
- Touchstone 1.x two-port order is S11, S21, S12, S22. Three or more ports use row-major order.

### Not Supported

- Y, Z, G and H parameters.
- Noise parameter plotting.
- Different reference impedances on different ports, or complex reference impedances, for mixed-mode conversion.
- Segmented sweeps, frequency back-tracking or repeated frequencies. The current interpolation and measurement model requires strictly increasing frequencies and does not accept segmented sweeps that jump back at segment boundaries.
- Phase unwrapping. Value search uses linear interpolation around the phase wrap at ±180°, so it may not locate a wrapped-phase crossing exactly. Unwrap phase in an external tool when precise phase measurements are required.

Unsupported content produces an explicit error instead of a guessed value.

## Mixed-Mode S-Parameters

### Port Pairing Interface

Open Port Pairing from the toolbar, or from the Plot menu while in Mixed Mode. The dialog supports:

- Adding and removing single-ended ports and differential pairs. Add controls are disabled when all ports are assigned, and adding a differential pair is disabled when only one free port remains.
- Switching between single-ended and differential positions while retaining the positive terminal where possible and choosing a genuinely free negative terminal instead of falling back to a duplicate port 1.
- Selecting the positive terminal, negative terminal and physical port number of each pair.
- Restoring the default configuration.
- Checking port bounds, duplicate use and omissions. The mapping text lists single-ended, differential and common-mode logical ports; dataset information shows the logical port count and `Z0`, `2Z0`, `Z0/2`.

Odd port counts default to a balun configuration with one single-ended port and the remaining ports paired differentially. Even port counts default to adjacent fully differential pairs. Four-port fully differential data defaults to the SDD two-port view; a three-port balun shows single-ended input reflection, differential transmission, differential reflection and common-mode response.

### Core Configuration Model

`src/core/mixed-mode/` provides the DOM-independent `transformToMixedMode()`. Input data remains read-only, and the output contains the complete single-ended, differential and common-mode derived traces.

```ts
// Three-port balun: physical port 1 is single-ended; 2+/3− form D1.
const balun = transformToMixedMode(data, {
  ports: [
    { kind: "single", port: 1 },
    { kind: "pair", positive: 2, negative: 3 },
  ],
});

// Four-port fully differential: (1,2)(3,4) form D1 and D2.
const differential = transformToMixedMode(data, {
  ports: [
    { kind: "pair", positive: 1, negative: 2 },
    { kind: "pair", positive: 3, negative: 4 },
  ],
});
```

Logical ports are grouped as single-ended, differential and common-mode. For example, the three-port output is `[SE1, D1, C1]` and the four-port output is `[D1, D2, C1, C2]`. Output curves use labels such as `S(D1←SE1)` and retain each logical port's physical mapping and reference impedance.

The current algorithm applies to power-wave normalization with the same real reference impedance `Z0` on every physical port. The single-ended, differential and common-mode reference impedances are `Z0`, `2Z0` and `Z0/2` respectively.

## Engineering Value Input

Axis endpoints, range dialogs, ruler frequency fields and marker fields accept plain numbers, scientific notation, engineering prefixes and optional units.

| Prefix | Multiplier | Example |
| --- | --- | --- |
| `u`, `µ`, `μ` | 10⁻⁶ | `10 u` |
| `m` | 10⁻³ | `250 m` |
| `k` | 10³ | `100 k` |
| `M` | 10⁶ | `500 M` |
| `G` | 10⁹ | `1.25 G` |

`m` and `M` are case-sensitive. Optional suffixes include Hz, dB and °, for example `1.5 GHz`, `500 M`, `-40 dB` and `90°`. Scientific notation such as `1e9` is also valid.

The LogdB horizontal axis uses decade ticks and engineering labels such as `1`, `10`, `100`, `1k`, `10k`, `100k`, `1M`, … `1T`.

## Checks, Builds, and Browser Verification

### Type Checking and Unit Tests

```bash
npm run typecheck
npm test
```

Unit tests cover Touchstone filenames and parsing, layouts, engineering values, curve models, rulers, markers and mixed-mode transforms.

### Production Build

```bash
npm run build
```

This runs TypeScript checking first and then generates the Vite production assets in `dist/`. The build uses relative paths and can be hosted in a static subdirectory.

### Browser Smoke Verification

Build and start a temporary preview, then run the browser script in another terminal:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 7117
npm run test:browser
```

The browser script covers real 1-, 2-, 3-, 4-, 11- and 16-port files, high-port trace search and independent management, mixed-mode configuration and impedance information, standalone SVG opening in light and dark themes, locks and display-mode changes, continuous zooming, out-of-range measurements, click and drag behavior, undo, panning, box zoom, multiple rulers, markers, themes and narrow-screen layouts. It also checks for console errors, page exceptions, failed requests and error responses.

- `APP_URL` overrides the tested page address; the default is `http://127.0.0.1:7117/`.
- `CHROME_PATH` selects Chrome or Edge; when omitted, common installation paths are checked.

## Project Structure and Technical Conventions

```text
s-parameter-viewer/
├── index.html                  # Standalone application entry
├── package.json                # Version, scripts and dependencies
├── package-lock.json           # Reproducible dependency lock
├── README.md                   # Chinese documentation
├── README.en.md                # English documentation
├── tsconfig.json
├── vite.config.ts              # Relative base and development server
├── public/
│   └── LICENSE-lucide.txt      # Lucide icon license
├── scripts/
│   └── browser-smoke.mjs       # Complete browser regression
├── src/
│   ├── core/
│   │   ├── chart/              # Curve model, layout, viewport, rulers, markers and demo data
│   │   ├── mixed-mode/         # Single-ended/differential/common-mode config and matrix transform
│   │   └── touchstone/         # DOM-independent filename and Touchstone parsing core
│   ├── ui/
│   │   ├── app.ts              # Shell, menus, toolbar, shortcuts and dialogs
│   │   ├── chart.ts            # SVG drawing, measurements, panning, zooming and undo
│   │   └── mixed-mode.ts       # Pairing form and default mixed-mode plots
│   ├── main.ts
│   └── style.css
└── tests/fixtures/             # Two/three/four-port and over-limit Touchstone fixtures
```

Technical conventions:

- Vite + TypeScript, with no UI framework and no runtime backend dependency.
- Icons use Lucide 1.81.0 bundled locally; no CDN requests. The license is in `public/LICENSE-lucide.txt`.
- Touchstone, chart and mixed-mode cores live in `src/core/` and do not depend on the DOM. UI code lives in `src/ui/`.
- The build uses `base: "./"`, so generated assets can be hosted independently or wrapped in a desktop application.
- This source repository is maintained separately from the Analog Tools website repository and is not automatically synced into the site.

## Web Visual Specification

The design goals confirmed on 2026-12-13 apply to the standalone viewer, the site edition and the manual. Version 1.0.2 applies these visual adjustments to the viewer; later versions continue to use them as the maintenance reference. Theme variables are maintained locally in `src/style.css`; the standalone build does not load website resources.

| Purpose | A light | C dark |
| --- | --- | --- |
| Accent color and information-bar icons | `#205FEA` | `#55DFBD` |
| Page and website information bar | `#F4F7FB` | `#141A21` |
| Panels and tool status bar | `#FFFFFF` | `#191F28` |
| Plot area | `#FDFEFE` | `#10151C` |
| Separator | `#E0E6EF` | `#2C3845` |
| Primary text | `#1B283C` | `#E3EAF0` |
| XY grid | `#E7ECF3` | `#24303D` |
| Information-bar secondary text | `#566981` | `#A2B1C4` |
| Information-bar link | `#384E69` | `#CFDAE7` |
| Information-bar top rule | `#DCE4EF` | `#303B49` |

- Keep the menus, toolbar, bottom measurement status, sans-serif UI text, monospaced numeric readings, borderless tool buttons, fine separators and accent-selected controls. The single-plot layout combines the duplicate title row while keeping trace controls.
- Keep the four-parameter sample colors aligned with the site illustrations: S21 uses the primary accent, and S11 uses `#15828B` in light mode and `#82AAFF` in dark mode.
- Both themes use horizontal and vertical straight grid lines for XY plots, with grid toggles and the dedicated Smith/polar coordinate systems preserved. Curves and legend swatches share colors, and ruler, marker and axis text remain legible. Appearance changes do not alter Touchstone parsing, mixed-mode calculations, measurements or export semantics.
- The standalone edition keeps only its own tool status bar with file, ruler readings, frequency range and point count. The website edition reuses the site's two-tier status bar: real-time tool status on top, with the website information bar below. The website bar follows the site's shared copyright and registration links.
- The website information bar is 34 px high on desktop, uses 12 px text, 22 px left and right padding and a 1 px top rule. On narrow screens the copyright and registration links move first, and on phones the bar scrolls with the page without covering the plot or its readings.

## License

- The source code is licensed under the [MIT License](LICENSE), Copyright (c) 2026 干饭睡觉真君.
- Interface icons come from [Lucide](https://lucide.dev/) 1.81.0 under the ISC License. The license text is in [public/LICENSE-lucide.txt](public/LICENSE-lucide.txt) and appears as `LICENSE-lucide.txt` in the release ZIP.
- Release ZIPs include `LICENSE` and `LICENSE-lucide.txt` at the root. Keep both files when redistributing.

## Privacy, Deployment, and Current Limitations

- Files are read through the browser's local File API and are not uploaded to a server.
- Mixed-mode calculations, SVG export and measurement processing run locally.
- Language and theme preferences are stored only in the current browser's `localStorage`.
- `dist/` is a standalone static build without a server, database, account system or cloud synchronization.
- This version does not include a desktop installer and does not automatically publish to the author's personal website.
- File format and parsing rules are documented in [Touchstone File Support](#touchstone-file-support).

Version 1.0.0 combined the core local parsing, trace management, display modes, adaptive axes, view controls, multiple rulers, marker measurements and mixed-mode features into the first complete source release. Version 1.0.2 adds the V/M alignment fix, the A/C visual adjustments and standalone SVG color resolution.
