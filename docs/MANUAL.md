# Copperleaf PCB — User Manual

Copperleaf PCB is a free, simple program for drawing electronic circuits (schematics) and designing the printed circuit boards (PCBs) that carry them. When you finish, it makes the files a PCB factory needs to manufacture your board.

This manual is also built into the program: choose **Help → User Manual** (or press **F1** and click *User manual*).

---

## 1. Installing

### Windows
1. Download `Copperleaf-PCB-Setup-x.y.z.exe` from the project's **Releases** page.
2. Double-click it. The installer puts Copperleaf in your Start menu and on your desktop.
3. If Windows SmartScreen says *"Windows protected your PC"*, click **More info → Run anyway**. The warning appears because the free build is not code-signed. The program is safe, and you can check its source code.

There is also a **portable** version (`Copperleaf-PCB-x.y.z-portable.exe`) that runs without installing, for example from a USB stick.

### macOS
1. Download `Copperleaf-PCB-x.y.z-mac-arm64.dmg` for Apple Silicon Macs (M1, M2, M3, M4 — choose  → About This Mac to check), or `…-mac-x64.dmg` for older Intel Macs. The Apple Silicon version runs natively and is noticeably faster than running the Intel version through Rosetta.
2. Open the DMG and drag **Copperleaf PCB** into **Applications**.
3. The first time, **right-click** the app and choose **Open**, then **Open** again. On newer macOS versions, if there is no Open button, go to **System Settings → Privacy & Security** and click **Open Anyway**. macOS asks once because the free build is not notarised by Apple.

### Linux
- **AppImage** (any distribution): download `Copperleaf-PCB-x.y.z.AppImage`, make it executable (`chmod +x Copperleaf-PCB-*.AppImage`) and double-click it.
- **Debian / Ubuntu / Mint**: download the `.deb` and install it with `sudo apt install ./copperleaf-pcb_x.y.z_amd64.deb`.

### Web version
The same program also runs in a web browser (Chrome, Edge, Firefox or Safari), with nothing to install. Files are saved to your Downloads folder, or straight back to the original file in Chrome and Edge.

### Building it yourself
See the **README** for step-by-step instructions to build Copperleaf from its source code on Windows, macOS and Linux.

---

## 2. Your first board in 10 minutes

This walkthrough builds an LED that flashes, using a 555 timer chip. Two finished examples are included: `examples/555-blinker-schematic.clpcb` (the schematic, with its parts already linked to the PCB) and `examples/555-blinker.clpcb` (a routed board).

**Draw the schematic**
1. Click the **Schematic** tab at the top.
2. In the **Symbols** list on the left, type `555` and click **NE555 timer**. Click on the sheet to place it, then press **Esc**.
3. Place three **Resistors**, two **Capacitors**, an **LED** and a **Connector 1x2** in the same way. Press **R** to rotate a symbol before you click.
4. Press **G** and click to place ground (GND) symbols. Press **V** to place power (VCC) symbols.
5. Press **W** for the wire tool. Click on a pin's end, click to add corners, then click on another pin to finish the wire. Connect everything up.
6. Click a part and set its **Value** (for example `47k`) in the panel on the right.
7. Click **Check**. Fix anything it lists, such as an unconnected pin.

**Design the board**
1. Click the **PCB** tab (or **Go to PCB →**). Every part you drew is already there, beside the board, joined by thin yellow lines (the *ratsnest*). These show the connections you still need to route.
2. In the **Board** panel, set the board's **Width** and **Height**.
3. Drag each part onto the board. Press **R** to rotate a part, or **F** to move it to the bottom side.
4. Press **T** for the trace tool. Click on a pad and follow its yellow line to the other pad. Each yellow line disappears as you connect it.
5. Optional: click **Fill Bottom** to add a ground plane. It joins the GND net automatically.
6. Click **Check** until it says *No design rule problems found*.

**Make it**
1. Click **Export → Preview manufacturing files** to see what the factory will make.
2. Click **Export → Gerber + drill files (.zip)**.
3. Upload the zip to a PCB maker (JLCPCB, PCBWay, OSH Park, Aisler, Eurocircuits and many more).

---

## 3. The screen

| Area | What it does |
| --- | --- |
| **Tabs** (top left) | Switch between **Schematic** and **PCB**. Both are saved in the same file. |
| **Top bar** | New, open and save · undo and redo · rotate, flip and delete · layer, trace width, grid and units (PCB) · **Check** · **Help** · **Export** |
| **Tool bar** (left edge) | Drawing tools. Hover over a tool to see its keyboard shortcut. |
| **Library** (left) | Parts (PCB) or symbols (schematic). Search, pick and place. |
| **Canvas** (middle) | Your drawing. Scroll to zoom. Drag with the middle mouse button, or hold **Space** and drag, to pan. |
| **Properties** (right) | Settings for whatever is selected. With nothing selected, it shows board or sheet settings. |
| **Status bar** (bottom) | Cursor position, active layer, zoom level and a hint for the current tool. |

Right-click anything for a menu of the common actions.

---

## 4. The schematic editor

### Placing symbols
Click **Symbol** in the toolbar (or press **A**): the symbol list lights up and its search box is ready. Click a symbol, then click on the sheet. Keep clicking to place more copies; press **Esc** when you're done. Before or after placing:
- **R** rotates by 90°, **Shift+R** rotates the other way.
- **F** mirrors left to right.
- Right-click while placing also rotates.

Every symbol has a **Reference** (R1, U2…), a **Value** (10k, NE555…) and a **PCB footprint**, the physical part it becomes on the board. Change these in the properties panel. The footprint box suggests names from the parts library as you type.

### Wires
Press **W**. Click a pin end (wires snap to pins), click to add corners, then click another pin or wire to finish. Wires are drawn horizontal-then-vertical automatically; hold **Shift** for a straight diagonal line. You can also finish with a double-click, right-click or **Enter**. **Backspace** removes the last corner.

A wire ending on the middle of another wire joins it, and a junction dot appears. Wires that only cross are **not** connected.

To reshape a wire, select it and drag its square handles. When you move a symbol, the wires attached to it follow.

### Power and ground
Press **G** for ground or **V** for power (VCC). Change a power symbol's net name (for example `+5V` or `+3V3`) in the properties panel. Every power symbol with the same name is connected, so you don't need to draw wires between them.

### Net labels
Press **N** and click on a wire to give its net a name (for example `SDA`). Wires with the same label are connected even without a wire between them, which keeps busy schematics tidy. Net names also show up on the PCB and in the design check.

### Numbering, checking and sending to the PCB
- **Number parts** gives every `R?`, `U?`… a unique number. New symbols are numbered automatically.
- **Check** lists unconnected pins, parts without a footprint and duplicate references. Click an entry to jump to it.
- **The PCB follows automatically.** As you work, new symbols appear as parts beside the board. Changed values and footprints, new or changed wires, and deleted symbols are copied to the PCB straight away. Parts you've already placed keep their position, even if you renumber them.
- It works the other way too: changing a part's reference or value on the PCB updates the schematic, and deleting a part on the PCB removes its symbol. **Undo** reverses a change in both views at once.
- **Started on the PCB?** If you placed parts straight onto the board (as you would in ExpressPCB), open the **Schematic** tab and click **Create schematic from PCB**. Every part gets a matching symbol, and each copper connection becomes a net label (N1, N2…), so the schematic matches your board. Labels with the same name are connected; you can replace them with wires and nicer names whenever you like. Later, parts you add on the PCB get a symbol automatically. After drawing new traces on the PCB, click **Add PCB connections** in the sheet panel to copy them into the schematic.
- Untick **Keep the PCB in sync automatically** (in the sheet panel) if you prefer to update by hand, then use **Update PCB from schematic →**, which also shows a report of what changed. Parts placed straight onto the PCB without a symbol (for example mounting holes) are never touched by the sync.

### Notes
Press **T** to add text notes to the sheet.

---

## 5. The PCB editor

### Board setup
With nothing selected, the **Board** panel on the right controls:
- **Width / Height**: a rectangular board. **Round corners…** rounds it.
- **Draw custom shape**: click the corners of any outline, then click the first point again to close it. Right-click the outline and choose **Round this corner…** or **Round all corners…** to curve it.
- **Add cut-out**: draw a hole or slot through the board, for example for a connector or a screw boss. Right-click a cut-out to round or delete it.
- **Layers**: 2 (top + bottom) or 4 (adds two inner layers, usually used for ground and power planes).
- **Design rules**: the minimum sizes your factory can make (see §9).

### Parts
Click **Part** in the toolbar (or press **L**): the parts list lights up and its search box is ready. Pick a part and click on the board to place it. Afterwards, clicking **Part** again re-arms the last part you used. Drag to move. **R** rotates, **F** moves the part to the bottom of the board. Arrow keys nudge by one grid step (hold **Alt** for finer steps). **Ctrl+D** duplicates and **Ctrl+C / Ctrl+V** copy and paste.

When you move a part, the traces attached to it follow. In the Properties panel you can type exact positions and rotations, show or hide labels, and edit the part's footprint.

### Traces (copper connections)
1. Choose the layer: **1** = top, **2** = bottom (also in the *Layer* box). On 4-layer boards **3** and **4** are the inner layers, and the two silkscreen layers come after the copper layers.
2. Press **T**, click a pad, click to add corners, and click the destination pad. The trace finishes when you reach a pad or via.
3. **Shift** keeps corners at 45° or 90°.
4. **Tab** while routing drops a **via** (a plated hole) and carries on on the other side of the board.
5. **W** cycles through common trace widths. Wider traces carry more current; see §9.

To edit a trace, select it and drag its square corner handles. Drag a round handle to add a corner. Right-click a corner and choose **Round this corner…** to curve it.

On a silkscreen layer, the same tool draws printed lines instead of copper.

### Ratsnest and nets
Because the PCB is linked to the schematic, every pad knows its net. Yellow ratsnest lines show the shortest way to finish each connection, and they update as you route. Hover over a pad to see its net in the status bar. Right-click any copper and choose **Highlight connected copper** to see everything joined to it.

### Vias, pads and text
- **V**: via tool. Click to place a via between layers.
- **P**: single pad (through-hole, or SMD if the drill is 0). Pads can have slots (oval holes) for parts such as DC jacks.
- **X**: text on the active layer. Text on a bottom layer is mirrored automatically, so it reads correctly when the board is flipped over.

### Copper fills (ground planes)
**Fill Top / Fill Bottom** in the Board panel fills the whole board with copper. **G** draws a fill of any shape. A fill keeps a gap around copper that isn't connected to it, and joins:
- every pad on its **Net** (chosen in the fill's properties; a GND net is picked automatically), and
- any pad or via you right-click and mark **Connect to copper fill**.

Connected through-hole pads get *thermal reliefs* (four small spokes) so they're easy to solder.

### Keep-out areas
In the copper fill tool's settings, tick **Draw keep-out areas** and draw an area where no copper may go, for example under an antenna or near a mounting screw. Fills stay out of it, and **Check** reports any traces, pads or vias inside it.

### Teardrops
Tick **Teardrops** under *Design rules* to add small tapered joints wherever a trace meets a through-hole pad or via. They make thin traces less likely to crack off during drilling and soldering.

### Design rule check
**Check** (or **Ctrl+Shift+C**) finds:
- copper closer than the clearance rule,
- **short circuits** between different nets,
- **unrouted** connections,
- traces, drills and annular rings below the minimums,
- copper too close to the board edge or a cut-out.

Click a problem in the list to zoom to it.

### Measure
Press **M** and drag to measure a distance. It snaps to pads.

---

## 6. Parts and symbols

### The built-in library
Hundreds of common footprints are included: resistors, capacitors, inductors, diodes, LEDs, transistors, regulators, DIP/SOIC/TSSOP/QFP/QFN chips, headers, JST/Molex connectors, terminal blocks, USB, DC jacks, switches, relays, crystals, buzzers, mounting holes, and modules such as Arduino Nano, ESP32 and Raspberry Pi Pico. The matching schematic symbols already know their default footprint and pin numbers.

Always check the footprint against the part's datasheet before ordering, especially for connectors and modules, whose pinouts vary between makers.

### Making your own footprint
**Parts → New part…** (or **Edit part…** to start from a copy of the selected part) opens the footprint editor:
- **+ Through-hole pad** or **+ SMD pad**, then click to place pads. Pads number themselves.
- **Add row of pads…** builds a single row, a DIP/SOIC-style double row, or a zig-zag header in one step.
- Click a pad to edit its number, size, shape, drill, slot length and rotation.
- **Silk line / box / circle** draw the outline printed on the board, or use **Silk box around pads**.
- **Save to My parts**. Your parts are kept on your computer and appear under *My parts*.

From a placed part on the PCB, **Edit footprint…** opens a copy of its footprint and can replace it on the board afterwards.

You can also turn loose pads and silkscreen lines drawn on the board into a part: select them and click **Save as part…**.

### Making your own symbol
**Symbols → New symbol…** opens the symbol editor:
- **Box symbol from pin list…**: type the pins for each side as `1:VCC, 2:GND, 3:SDA…`, and a complete IC-style symbol is drawn for you. If you set the PCB footprint first, the pins are filled in from its pads.
- **+ Pin** adds pins one at a time. The pin **number** must match the footprint's pad number.
- **Line / Box / Circle** draw the body.
- Set the default **PCB footprint**, value and reference prefix, then **Save to My symbols**.

### Importing parts from other programs
**Import…** in the Parts and Symbols panels reads:

| Format | Footprints | Symbols |
| --- | --- | --- |
| KiCad footprint `.kicad_mod` (select a whole `.pretty` folder's files at once) | ✅ | |
| KiCad symbol library `.kicad_sym` | | ✅ |
| Eagle / Fusion library `.lbr` | ✅ | ✅ |
| EasyEDA / LCSC / JLCPCB part (`.json`) | ✅ | ✅ |
| Copperleaf parts file `.clparts` | ✅ | ✅ |

Most manufacturer websites and part search sites (SnapEDA, Ultra Librarian, Component Search Engine, LCSC) offer downloads in KiCad or Eagle format.

### Sharing parts
**Share my parts** saves your parts to a `.clparts` file that anyone can import.

### Importing schematics and netlists
In the Schematic tab, **Import schematic…** opens:
- **KiCad** schematics (`.kicad_sch`, KiCad 6 or newer),
- **Eagle** schematics (`.sch`), including the parts' packages,
- **KiCad netlists** (`.net`), which load parts and connections straight onto the PCB.

Footprints are matched to the built-in library where possible. Anything that can't be matched is listed so you can choose a footprint by hand.

**Export netlist** writes a KiCad-compatible netlist for use in other tools.

---

## 7. Manufacturing

### Preview
**Export → Preview manufacturing files** draws a realistic picture of the top or bottom of the board, read back from the Gerber and drill files themselves. You can try different solder-mask colours and finishes. **Open other Gerbers…** views a zip made by any other program.

### Gerber files
**Export → Gerber + drill files (.zip)** runs a final design check, then saves one zip containing:

| File | Contents |
| --- | --- |
| `.GTL` / `.GBL` | top / bottom copper |
| `.G2` / `.G3` | inner copper (4-layer boards) |
| `.GTS` / `.GBS` | top / bottom solder mask |
| `.GTO` / `.GBO` | top / bottom silkscreen |
| `.GTP` / `.GBP` | top / bottom solder paste (for stencils) |
| `.GKO` | board outline and cut-outs |
| `.DRL` / `-NPTH.DRL` | plated / non-plated holes and slots (Excellon) |

The files use the modern Gerber X2 format, in millimetres. Upload the zip as it is: manufacturers detect the layers automatically.

### Ordering tips
- The default rules (0.2 mm clearance and traces, 0.3 mm drills) suit every common budget manufacturer.
- Choose 1.6 mm thickness unless you need something else.
- Slots are exported as routed slots. Most fabs make them at no extra cost.

### Assembly files
- **Bill of materials (.csv)**: parts grouped by value and footprint.
- **Pick & place (.csv)**: position, rotation and side of every part, for machine assembly.

---

## 8. Printing and toner transfer

**Export → Print…** (**Ctrl+P**) prints:
- the **schematic**, scaled to fit the page, or
- the **PCB at exact 1:1 scale**. Tick the layers you want, and **Mirror** for toner-transfer etching of the top layer.

To print to a PDF file, choose *Save as PDF* (or *Microsoft Print to PDF* on Windows) in the print dialog.

Set the printer's scale to **100% / Actual size**. **Export → PCB drawing (SVG)** saves the same 1:1 drawing as a file.

---

## 9. Design rules reference

| Rule | Default | What it means |
| --- | --- | --- |
| Clearance | 0.2 mm | minimum gap between copper on different nets |
| Min. trace | 0.2 mm | thinnest trace allowed |
| Min. drill | 0.3 mm | smallest hole |
| Min. annular ring | 0.15 mm | copper left around a hole |
| Edge clearance | 0.3 mm | copper keeps this far from the board edge and cut-outs |
| Mask expansion | 0.05 mm | solder-mask opening around pads |

**Trace width and current** (1 oz copper, outer layer, about 10 °C temperature rise): 0.25 mm ≈ 0.7 A · 0.5 mm ≈ 1.2 A · 1.0 mm ≈ 2 A · 2.0 mm ≈ 3.5 A. Use wider traces, or a copper fill, for power.

---

## 10. Files and saving

- Designs are saved as `.clpcb` files. They hold both the schematic and the PCB, in readable JSON text, so they work well with Git and nothing is locked in.
- **Save** (Ctrl+S) and **Save As** (Ctrl+Shift+S). The title shows a dot when there are unsaved changes.
- **File → Open Recent…** (Ctrl+Shift+O) lists the designs you used last (desktop app).
- **Autosave**: your work is kept in the background. If the program closes unexpectedly, it offers to restore your work next time.
- Your own parts and symbols are stored on your computer. Use **Share my parts** to back them up or move them to another computer.

---

## 11. Keyboard shortcuts

**Everywhere**

| Key | Action |
| --- | --- |
| Ctrl+N / O / S | New / open / save |
| Ctrl+Z / Ctrl+Y | Undo / redo |
| Ctrl+C / X / V / D | Copy / cut / paste / duplicate |
| Ctrl+A | Select all |
| Ctrl+P | Print |
| Ctrl+E | Export Gerbers |
| Ctrl+1 / Ctrl+2 | Schematic / PCB (desktop app) |
| Del | Delete selection |
| R / Shift+R | Rotate |
| F | Flip to the other side (PCB) / mirror (schematic) |
| Esc | Cancel / back to Select |
| Home, + / − | Zoom to fit, zoom in / out |
| Arrows | Nudge the selection |
| Space + drag | Pan |
| F1 | Help |

**Schematic**: **A** add symbol · **W** wire · **N** net label · **G** ground · **V** power · **T** text · **S** select

**PCB**: **L** find part · **T** trace · **V** via · **P** pad · **X** text · **G** copper fill · **O** board outline · **K** cut-out · **M** measure · **W** trace width · **Tab** via + change layer · **1–6** choose layer

---

## 12. Troubleshooting

**The ratsnest line won't go away.** The trace has to end exactly on the pad or via. Start and finish the trace with a click on the pad (it snaps), and run **Check** to see which net is unfinished.

**"Short circuit between nets…"** Two different nets touch. Click the message to jump there, then move or delete the offending trace. A copper fill with the wrong **Net** can also cause this.

**My pads are not joined to the ground plane.** Set the fill's **Net** to the pads' net, or right-click each pad and choose **Connect to copper fill**.

**A footprint's pins don't match the symbol.** In the symbol's properties, choose a different **PCB footprint**, or edit the symbol so its pin numbers match the footprint's pad numbers. **Check** in the schematic and the sync report (**Sync now & show report**) both list mismatches.

**Printed board is the wrong size.** Set the printer to 100% / Actual size, not "Fit to page".

**macOS says the app is damaged or from an unidentified developer.** Right-click the app, choose **Open**, then **Open** again. If macOS still refuses, run `xattr -cr "/Applications/Copperleaf PCB.app"` in Terminal.

**Where do I report a bug or ask for a feature?** Open an issue on the project's GitHub page. Contributions are very welcome.
