# PCB Design Workbench

Open [PCB Design](periodic-table.html#t=pcb) in the offline engineering reference.
The workspace opens on the **Board Dashboard** and provides an integrated PCB design and verification workbench organized by engineering workflow. Replace example dimensions with your fabricator's stackup and capability sheet before making production decisions.

## 1. Projects, Board Dashboard & Schematics View

- **Project manager**: Save multiple boards and revisions locally (`New board`, `+ 8L FPGA`, `New rev`, `Delete`), or transfer setups via JSON (`Export setup` / `Import setup`). Cloning a revision automatically pins the previous revision as a baseline.
- **Board dashboard**: Continuously evaluates power path voltage drop, regulator load %, estimated regulator junction temperature, differential impedance, high-speed timing skew, PDN peak impedance, minimum trace width, and BGA escape layer requirements. Click any row to jump directly to its calculator.
- **Board-level Schematics view (`#t=pcb&pcb=schematics`)**: Interactive schematic viewer across 6 board-level reference blocks (**Power Delivery Tree**, **PDN Decoupling Network**, **High-Speed Diff Channel**, **RF Match & Butterworth LPF**, **HV Isolation & Creepage**, and **EMC / ESD I/O Filter**) with zoom (`80%–150%`), margin-badge toggle, live BOM/net-constraint table, `Edit Calculator →` jump, `Download SVG ↓`, and **KiCad 7/8 `.kicad_sch`** export.

## 2. Stackup & Materials

- **Interactive stackup designer**: Reorder layers via drag-and-drop handles (`⋮⋮`) or keyboard-accessible `↑`/`↓` buttons. Choose core/prepreg presets (`FR-4 Std`, `Isola 370HR`, `FR408HR`, `Megtron 6`, `RO4350B`, `RO4003C`, `Polyimide`) with frequency-dependent Dk and loss tangent (`Df`).
- **Electromagnetic options**: Model solder mask on outer microstrip layers, grounded coplanar waveguide (`CPWG`), copper roughness (`Rq`), and worst-case manufacturing tolerances (`±W`, `±H`, `±Dk`).
- **All-layer impedance table**: Displays live single-ended `Z₀` (with min–max tolerance range), differential `Zdiff`, 50 Ω / 100 Ω widths, insertion loss (dB/10 cm), and automatic reference-plane / return-path discontinuity warnings across centered and asymmetric striplines.

## 3. Fabrication Profiles & Design Rule Checker (DRC)

- Select or customize fabricator profiles (`Standard 4/6L`, `Advanced 4–8L`, `Fine-Pitch HDI`, `Low-Cost 2L Prototype`, or `Custom`) specifying minimum trace width, spacing, finished hole, annular ring, max via aspect ratio, solder mask web, copper-to-edge clearance, minimum BGA pad, and Via-in-Pad (VIPPO) support.
- Manufacturing DRC and Electrical DRC check all active board parameters and link directly to the relevant tool.

## 4. Routing: Trace Sizing, Vias & BGA Breakout

- **Trace sizing**: IPC-2221 and generic IPC-2152 Fig. 5-2 thermal fits alongside DC voltage drop and power loss. Transfer traces directly from the **Calculators** tab.
- **Vias**: Through-via array resistance, voltage drop, annular ring, aspect ratio, and axial thermal resistance.
- **BGA breakout planner**: Enter package rows/columns, pitch, ball pad, escape via geometry, breakout trace/space, and power/ground ball percentage. Compare **Dog-bone fanout** vs **Via-in-Pad (VIPPO)** with an interactive top-down quadrant SVG visualization, channel trace counts, estimated escape signal layers, and fabricator rule violations.

## 5. Signal Integrity: Impedance, High-Speed Interfaces & Delay

- **Controlled impedance**: Microstrip, centered stripline, asymmetric stripline (IPC-2141), optional solder mask, and CPWG with width/gap solvers and parameter sweeps.
- **High-speed interface designer**: Configurable templates for USB 2.0/3.2/USB4, PCIe Gen 3–6, DDR3/4/5/LPDDR5, 1000BASE-T Ethernet, RGMII, HDMI 2.0/2.1, DisplayPort 1.4/2.1, MIPI CSI/DSI, LVDS, SPI, I²C, and CAN-FD. Computes required stackup trace width, flight time, intra-pair skew margin, via stub quarter-wave resonance, and channel insertion loss, with one-click apply to Impedance & Delay.
- **Delay & matching**: Flight time, skew allowance, series/parallel termination, and load reflection coefficient.

## 6. Power Integrity: Connected Power Tree & Decoupling (PDN)

- **Connected power tree**: Link rails hierarchically (`Fed from` input bus or upstream regulator). Automatically cascades downstream current through shared parent regulators, computes cumulative trace/via/connector/plane voltage drop (`Pull Trace & Via R into this rail`), regulator load %, startup surge, heat dissipation, estimated junction temperature, and renders an interactive SVG power distribution diagram.
- **Decoupling (PDN)**: Parallel R–L feed and two series RLC capacitor banks with logarithmic frequency sweep, target impedance line, and peak detection.

In **Schematics → Power Delivery Tree**, select a regulator or its table row.
The probe shows voltage at the load, total current including downstream
supplies, path loss and remaining drop margin. **Edit U…** opens that rail.
The KiCad download is an unwired component sketch. Its power sketch includes
up to four regulators. The interactive tree includes all rails.

The DC model places each rail’s trace, via, connector and plane resistance
before its loads. Local loads draw fixed current. Downstream regulators draw
fixed input power at the voltage after that drop. Startup multipliers apply
simultaneously. If the circuit cannot sustain regulation, the dashboard flags
the failed case and the diagram shows demand estimates for troubleshooting.

Each rail retains its own decoupling network, load step and AC budget.
Select the rail in Decoupling before editing the capacitor banks. The PDN
schematic badge compares impedance with the target at the selected frequency.
Check the sweep separately for out-of-budget peaks.

## 7. Thermal & Advanced PDN Optimizer

- Compare natural convection, forced airflow, and heatsink + TIM cooling paths against $T_{j,\max}$.
- Scan PDN anti-resonance impedance peaks across 1 kHz – 1 GHz and apply optimized bulk/local capacitor counts directly to **Decoupling**.

## 8. KiCad Integration & Design Review Reports

- Parse local `.kicad_pcb` files offline to extract routed net lengths, minimum track widths, via drills, estimated copper resistance, and fabricator rule violations.
- Export KiCad 7/8 custom design rules (`.kicad_dru`) and complete Markdown design review reports.

## 9. RF Design, Assembly & BOM Optimization

- **RF Matching & Filters**: Synthesize L-network impedance matching (low-pass and high-pass $L/C$), 3rd/5th-order Butterworth LC low-pass filters, and $\lambda/4$ microstrip length on the active stackup.
- **Assembly & BOM**: Check IPC-7525 stencil aperture area ratio ($\ge 0.66$), fine-pitch solder mask web, component-to-edge clearance, and optimize BOM cost across alternates with CSV export.

## 10. High-Voltage Creepage & Clearance (`HV Creepage`)

- Calculates IPC-2221B Table 6-1 minimum conductor spacing (internal, external bare, solder-mask coated, and conformal coated) alongside IEC 60664-1 basic and reinforced clearance & creepage across Pollution Degrees 1–3, CTI Material Groups I/II/IIIa/IIIb, Overvoltage Categories I–IV, and altitude derating above 2,000 m.
- Recommends milled air-slot dimensions when surface creepage exceeds air clearance and checks the active board spacing against the governing requirement.

## 11. Coupled Crosstalk (NEXT/FEXT) & Via 3D Parasitics (`Crosstalk & Via`)

- Computes saturation length ($L_{\text{sat}}$), near-end (NEXT) and far-end (FEXT) crosstalk in % and mV, and a live `1W / 2W / 3W / 5W` spacing comparison table on the active signal layer.
- Evaluates through-via capacitance ($C_{\text{via}}$), inductance ($L_{\text{via}}$), impedance ($Z_{\text{via}}$), optimal 50 Ω anti-pad diameter, quarter-wave stub resonance notch frequency, and back-drill depth recommendations.

## 12. EMC / EMI Pre-Compliance & Plane Stitching (`EMC & Stitching`)

- Estimates differential-mode loop and common-mode cable radiated E-field (dBµV/m at 3 m or 10 m, including ground-plane reflection) against FCC Part 15 Class B limits.
- Computes signal knee frequency ($f_{\text{knee}} = 0.5/t_r$), $\lambda/20$ and $\lambda/10$ ground stitching via pitch, and rectangular power-ground plane cavity resonance modes ($TM_{10}, TM_{01}, TM_{11}, TM_{20}$).

## 13. Flex Bend Radius & Panelization / Fab Cost (`Flex & Panel`)

- Checks IPC-2223 minimum bend radius (static vs dynamic, 1L/2L/multilayer) and copper elongation strain ($\epsilon = t/(2R+t)$).
- Optimizes $0^\circ$ vs $90^\circ$ board packing on standard fabrication panels with rails and V-score or tab-route gaps, renders an inline SVG panel preview, and estimates panel utilization and per-PCB volume cost across 5–5,000 units.

## Model limits and references

- Trace sizing assumes equal current sharing and neglects mutual heating. The [generic IPC-2152 curve fit](https://www.smps.us/mobile/pcb-calculator.html) uses Figure 5-2 reference conditions.
- Via thermal resistance describes axial copper conduction only.
- [Microstrip](https://www.ti.com/lit/ug/snla187/snla187.pdf#page=39) and [stripline](https://download.ni.com/support/manuals/374488a.pdf#page=191) models use analytical approximations; confirm production impedance with a 2D field solver and fabricator data.
- The lumped decoupling network omits plane resonances, shared inductance, and regulator loop dynamics. See [Analog Devices EE-253](https://www.analog.com/media/en/technical-documentation/application-notes/ee-253.pdf).
