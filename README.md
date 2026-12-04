# Copperleaf PCB

**A free, open-source, deliberately simple schematic and PCB editor for Windows, macOS and Linux.**

Copperleaf is for people who want to go from idea to a manufactured circuit board without learning a huge EDA suite. If you have used ExpressPCB and ExpressSCH, it will feel familiar: draw the circuit, send it to the board, place parts, draw traces, export. No accounts, no paywall, no locked file format. It's MIT-licensed, so anyone can use it for any purpose, including commercial work.

| Schematic | PCB | Manufacturing preview |
| --- | --- | --- |
| ![Schematic editor](docs/schematic.png) | ![PCB editor](docs/screenshot.png) | ![Gerber preview](docs/preview.png) |

📖 **[User manual](docs/MANUAL.md)** (also built into the app under *Help → User Manual*)

## Features

**Schematic (like ExpressSCH)**
- A large symbol library (passives, semiconductors, regulators, logic, microcontrollers, connectors, modules, power ports). Every symbol already knows its PCB footprint.
- Wires that snap to pins, net labels, power/ground ports, automatic junctions and rubber-banding when you move parts.
- Automatic part numbering and an electrical check (unconnected pins, missing footprints, duplicate references).
- **Schematic and PCB stay in sync automatically.** New parts, value and footprint changes, wiring and deletions appear on the board as you work, without moving parts you've already placed. Reference and value edits on the PCB flow back to the schematic, and undo covers both. Started on the PCB? **Create schematic from PCB** draws the symbols and connections for you.

**PCB (like ExpressPCB)**
- 2- or 4-layer boards; rectangular, rounded or custom outlines; **cut-outs**; rounded (curved) corners on traces and outlines.
- A large footprint library: through-hole and SMD passives, DIP/SOIC/TSSOP/QFP/QFN, connectors (headers, JST, Molex, USB, DC jacks, terminal blocks), switches, relays, crystals, modules (Arduino, ESP32, Raspberry Pi Pico…) and mounting holes.
- Click-to-route traces with pad snapping, 45° mode and Tab-to-via. Traces follow when you move parts.
- **Ratsnest** lines show what's left to route. Hover over a pad to see its net, or highlight all connected copper.
- **Copper fills and ground planes** that connect by net, with automatic clearances and thermal reliefs.
- Pads with **slots** (oval holes), rounded-rectangle pads, and plated or non-plated holes.
- **Teardrops** and **keep-out areas**.
- **Design rule check**: clearances, short circuits between nets, unrouted nets, trace, drill and annular-ring minimums, and board-edge spacing.

**Parts**
- A **part editor** for footprints (pads, slots, silkscreen, quick row generator) and symbols (pins, body, *box symbol from pin list*).
- **Import** footprints and symbols from KiCad (`.kicad_mod`, `.kicad_sym`), Eagle/Fusion (`.lbr`) and EasyEDA/LCSC/JLCPCB (`.json`). Share your own parts as `.clparts` files.
- **Import schematics** from KiCad (`.kicad_sch`) and Eagle (`.sch`), and netlists from KiCad (`.net`).

**Manufacturing and output**
- Gerber RS-274X (X2) and Excellon drill files (with slots) in one zip, ready for JLCPCB, PCBWay, OSH Park, Aisler, Eurocircuits and others.
- A **realistic manufacturing preview** drawn from the exported Gerbers themselves. It can also open Gerber zips made by other programs.
- **Printing**: the PCB at exact 1:1 scale (with mirroring for toner transfer), or the schematic fitted to the page.
- Bill of materials, pick-and-place, KiCad netlist, and PCB and schematic SVG exports.
- Undo/redo, copy/paste, autosave with crash recovery, recent files, mm or inch units, and a built-in user manual.
- Runs as a desktop app or in the browser (the same code).

## Installing (prebuilt)

Download the latest version from the [Releases](../../releases) page:

| System | File | Notes |
| --- | --- | --- |
| Windows 10/11 | `Copperleaf-PCB-Setup-x.y.z.exe` | One-click installer. A `…-portable.exe` that needs no installing is also provided. |
| macOS — Apple Silicon (M1, M2, M3, M4) | `Copperleaf-PCB-x.y.z-mac-arm64.dmg` | Native Apple Silicon build. Open the DMG and drag the app to Applications. |
| macOS — Intel | `Copperleaf-PCB-x.y.z-mac-x64.dmg` | For older Intel Macs. |
| Linux (any) | `Copperleaf-PCB-x.y.z.AppImage` | `chmod +x` it, then run it. |
| Debian / Ubuntu | `copperleaf-pcb_x.y.z_amd64.deb` | `sudo apt install ./copperleaf-pcb_*.deb` |

The free builds are **not code-signed**, so the first launch shows a warning:
- **Windows SmartScreen**: click *More info → Run anyway*.
- **macOS**: right-click the app, choose *Open*, then *Open* again. On recent macOS versions you may instead need *System Settings → Privacy & Security → Open Anyway*. The app is ad-hoc signed, so it runs natively on Apple Silicon; removing the warning entirely needs an Apple Developer ID ($99/year) and notarisation.

## Building from source

If you'd rather not use the prebuilt installers, you can build Copperleaf yourself. It takes about five minutes.

### 1. Install the tools

You need **Git** and **Node.js 22 or newer** (Node includes `npm`).

**Windows**
1. Install Git from <https://git-scm.com/download/win> (the default options are fine).
2. Install Node.js "LTS" from <https://nodejs.org>, or run `winget install OpenJS.NodeJS.LTS` in PowerShell.
3. Open a new **PowerShell** or **Git Bash** window for the next steps.

**macOS**
1. Open **Terminal** and run `xcode-select --install` (this installs Git).
2. Install Node.js "LTS" from <https://nodejs.org>, or with [Homebrew](https://brew.sh): `brew install node`.

**Linux (Debian/Ubuntu)**
```bash
sudo apt update && sudo apt install -y git curl
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

On Fedora, use `sudo dnf install git nodejs`. On Arch, use `sudo pacman -S git nodejs npm`.

Check the versions with `node -v` (it should print v22 or newer) and `git --version`.

### 2. Get the code

```bash
git clone https://github.com/your-username/copperleaf-pcb.git
```

```bash
cd copperleaf-pcb
```

```bash
npm install
```

### 3. Run it

```bash
npm start
```

This builds the app and opens the desktop version. To use it in your browser instead (with live reload while you edit the code), run `npm run dev` and open <http://localhost:5173>.

### 4. Build your own installer (optional)

Run the command for the system you're on:

```bash
npm run dist:win
```

```bash
npm run dist:mac
```

```bash
npm run dist:linux
```

The installers appear in the `release/` folder. They're packaged in a temporary folder first, so building works even if your project is in iCloud Drive, OneDrive or Dropbox. A Mac can build all three: `npm run dist` builds Windows, macOS and Linux at once. Pushing a tag such as `v0.2.0` to GitHub builds all three automatically (see below).

Linux notes: building the `.deb` needs `sudo apt install -y rpm fakeroot`. If an AppImage won't start, install FUSE (`sudo apt install -y libfuse2`).

### Other useful commands

```bash
npm test           # unit tests: geometry, DRC, Gerber/drill output, schematic netlists, importers
npm run licenses   # audit every dependency's licence
npm run build      # type-check and build the web version into dist/
```

## Publishing releases (for maintainers)

Installers are **not stored in the Git repository**. Each one is around 100 MB, and GitHub refuses files over 100 MB in Git history. Instead they're attached to **GitHub Releases**, which appear on the repository's *Releases* page as download links.

1. Update `version` in `package.json` (for example `0.2.0`) and commit.
2. `git tag v0.2.0 && git push --tags`
3. The **Release** workflow builds Windows (installer + portable), macOS (Apple Silicon and Intel DMGs, ad-hoc signed) and Linux (AppImage + deb) on GitHub's machines and attaches them to a **draft release**.
4. Open the draft on GitHub, add release notes and click **Publish**.

The **Web version** workflow publishes the browser version to GitHub Pages on every push to `main`. Enable it under *Settings → Pages → Source: GitHub Actions*.

## File formats

| Format | Read | Write |
| --- | --- | --- |
| Copperleaf design (`.clpcb`: schematic + PCB, plain JSON) | ✅ | ✅ |
| Gerber RS-274X / X2 (copper, mask, silk, paste, outline) | ✅ preview | ✅ |
| Excellon drill (plated, non-plated, slots) | ✅ preview | ✅ |
| KiCad footprint `.kicad_mod`, symbol library `.kicad_sym` | ✅ | |
| KiCad schematic `.kicad_sch` | ✅ | |
| KiCad netlist `.net` | ✅ | ✅ |
| Eagle library `.lbr`, schematic `.sch` | ✅ | |
| EasyEDA / LCSC part `.json` | ✅ | |
| Copperleaf parts library `.clparts` | ✅ | ✅ |
| BOM / pick-and-place CSV, PCB SVG, schematic SVG | | ✅ |

**About ExpressPCB files:** ExpressPCB's `.pcb`/`.sch` formats are proprietary and undocumented, so Copperleaf can't open them. To bring a design across, redraw it (usually quick for the small boards these tools are made for), or open its exported Gerbers in Copperleaf's preview. Copperleaf's own format is open and readable, so your designs are never locked in.

## Project layout

```
src/model/       board data model, geometry, footprint library, stroke font, DRC
src/model/artwork.ts   turns a board into drawing primitives (shared by screen, Gerber and DRC)
src/sch/         schematic model, symbols, netlist/ERC, editor, PCB link
src/io/          Gerber/Excellon writer and reader, exports, importers (KiCad, Eagle, EasyEDA)
src/editor/      PCB canvas renderer and interaction
src/ui/          app shell, panels, dialogs, part editor, preview, printing, manual
electron/        desktop shell (menus, native file dialogs)
docs/MANUAL.md   the user manual (also shown inside the app)
```

## Licensing

Copperleaf PCB is released under the [MIT licence](LICENSE).

Every dependency uses a permissive licence: Electron (MIT), fflate (MIT), plus Vite and TypeScript (MIT / Apache-2.0) at build time. `npm run licenses` checks every package, and CI runs it on every push. The symbol and footprint libraries, stroke font and icons were written for this project and are MIT too.

Imported third-party libraries keep their own licences. For example, KiCad's official libraries are CC-BY-SA 4.0, with an exception that lets you use them freely in your own designs.

## Contributing

Contributions are very welcome; see [CONTRIBUTING.md](CONTRIBUTING.md). Some ideas:
multi-sheet schematics, push-and-shove routing, an auto-router, teardrops, keep-out areas, 3D view, KiCad `.kicad_pcb` export.

## Disclaimer

Footprints follow common datasheet and IPC nominal dimensions, but always check critical parts against their datasheets and review the manufacturing preview before ordering.
