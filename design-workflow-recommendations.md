# IC, CPU, Analog and PCB Design Workflow Recommendations

Review of all four workspaces in `periodic-table.html`.

## 1. Common workflow
Requirements → Architecture → Design → Simulate → Verify → Requirements met? (No → Optimize → Design; Yes → Export and Review). Engineers can enter any stage directly, keep design context, and see unresolved requirements.

## 2. Common UI
Layout: top bar (project, revision, workspace, search, undo/redo, save, export); stage tabs (Requirements, Design, Simulation, Verification, Optimize, Reports); left design tree; center schematic/layout/plot; right inspector; bottom panel (Problems, Results, Waveforms, Console, History, Comparisons); status bar (process, corner, verification, save state).

| Feature | Recommendation | Priority |
|---|---|---|
| Navigation | Collapsible design tree replaces nested permanent panels | High |
| Inspector | Context-sensitive parameter editing | High |
| Problems panel | Central errors, warnings, unmet specs | Critical |
| Workspace | Resizable, collapsible panels with remembered sizes | High |
| History | Global undo/redo and named checkpoints | High |
| Command palette | Engineering actions and parameters | Medium |
| Tables | Frozen headers, sort, filter, unit-aware columns | High |
| Charts | Synced cursors, zoom, markers, overlays | High |
| Full screen | Expand schematics, timing, plots independently | High |
| Status bar | Process, conditions, verification, save status | High |
| Keyboard | Consistent shortcuts | Medium |
| Layout presets | Saved layouts per task | Medium |

At 1366×768 the navigation and headers use too much space; in PCB impedance, both differential solver buttons fell below the viewport.

## 3. IC design
Workflow: Specs → PDK → Topology → Sizing → Operating point → Simulation → PVT → Monte Carlo → Layout estimates → Verification.

- **Persistent spec table** with target, nominal, worst case, margin, status (default OTA: gain 77.68/72.50 dB pass; GBW 177.94/132.06 MHz pass; PM 51.9°/34.51° fail vs 60°; power 396/435.6 µW marginal). Selecting a failed spec highlights limiting devices, selects the worst corner, shows the sensitivity plot, proposes adjustments, and allows simulating the candidate.
- **Transistor inspector**: geometry, operating point, small signal, capacitances, fT/intrinsic gain/noise, constraints; lock parameters during optimization.
- **PVT/Monte Carlo visualization**: heatmaps, worst-corner filter, correlated scatter, yield curves, failure contribution, estimated vs SPICE vs extracted overlays.
- **Candidate comparison** (L2 0.5→0.2 µm: worst gain 72.50→68.52 dB, PM 34.51→61.70°, power 435.6 µW unchanged). Distinguish: meets minimum, meets guardband, simulator verified, post-layout verified.
- **Physical integration**: matching groups, common-centroid previews, guard rings, parasitic budgets, block area, pre- vs post-layout.

Top priority: connect schematic, inspector, spec margins and simulation evidence.

## 4. CPU design
Workflow: Architecture → Microarchitecture → Workload → Simulation → Debug → RTL → Verification → Synthesis → Timing → PPA.

- **Architecture comparison dashboard**: pin baseline and candidates (ISA, pipeline, forwarding, frequency, CPI, cache miss rate, area, power, energy/instruction, RTL verification) against identical workloads.
- **Synchronized debugging**: assembly, pipeline, datapath, registers, waveforms, memory tied to a selected cycle; selecting an instruction highlights pipeline history, registers, forwarding, stall/flush causes, memory transactions, waveforms, RTL source.
- **CPI bottleneck drill-down**: load-use stalls, branch mispredicts, I/D-cache misses, structural hazards, flushes (default sum workload: 52 cycles, 32 retired, 8 flushes, CPI 1.63).
- **RTL/verification**: persistent regressions, first failing instruction linked to waveform and RTL, revision diff, formal property browser, coverage heatmaps, critical paths on datapath, synthesis vs estimates.
- **Layouts**: Architect, Debugger, RTL engineer, Verification engineer, Implementation engineer.

Top priority: synchronized debugging, then workload-based architecture comparison.

## 5. Analog design
Workflow: Signal requirements → Topology → Components → Operating point → AC/DC/transient → Noise → Tolerance → Stability → Export.

- **Signal-chain builder**: Sensor → Protection → In-amp → Filter → ADC driver → ADC, with reference and supply; each block shows gain, bandwidth, noise, offset, distortion, power, dynamic range, settling; edits update the whole budget.
- **Simulation workspace**: DC overlay, AC gain/phase, interactive transient scope, noise spectra and integrated noise, loop gain and margins, Monte Carlo yield, FFT/THD, worst-case tolerance; pinned traces and difference plots.
- **Component library**: GBW, slew, noise, offset/drift, CM limits, swing, supply, package, SPICE availability; rank against requirements.
- **Confirmed bug**: for Photodiode TIA, the header Simulate in Studio opens Analog Filter 10 kHz, while the schematic toolbar opens Analog TIA 100 kΩ. Both must use the selected topology and parameters, and show whether the transfer is a full circuit, one stage, or a simplified equivalent.
- **Verification dashboard**: default shows 5/7 passing (DC offset/drift 70.1 vs 62.5 µV; SMPS PM −4.1° vs 45°). Clicking a failure should open the analysis, highlight components, and show before/after.

Top priority: accurate schematic-to-simulation transfer, then full signal-chain analysis.

## 6. PCB design
Workflow: Requirements → Stackup → Placement constraints → Routing → SI → PI → Thermal → DRC → Manufacturing → KiCad.

- **Board explorer**: layer visibility, component/net selection, stackup cross-section, diff pairs, planes, current paths, vias, violations, thermal and IR-drop overlays; net selection fills the inspector.
- **Constraint manager** by net class (USB, DDR, CPU core rail, RF 50 Ω, analog input) generating calculator inputs and KiCad design rules from one source.
- **Multi-constraint optimization**: differential solver changed Zse 52.326→59.894 Ω and Zdiff 87.364→100 Ω. Add preview of affected constraints, proposed width/spacing, tolerance, impedance range, new violations, alternatives, apply/undo.
- **Power integrity**: source → regulator → planes/vias → load, with voltage drop, PDN impedance, thermal, rail verification; single rail inspector.
- **Manufacturing readiness page**: stackup approval, fab/assembly limits, violations, copper/drill, BOM, footprints, KiCad sync, exceptions.

Top priority: constraint-driven design with corrective actions and simultaneous rule checks.

## 7. Cross-domain workflow
```mermaid
flowchart LR
    CPU[CPU Architecture] -->|Power and clock| IC[IC Design]
    CPU -->|Voltage and current| ANA[Analog Power]
    IC -->|Package and IO| PCB[PCB Design]
    ANA -->|Rails and noise| PCB
    PCB -->|Parasitics| IC
    PCB -->|Supply impedance| ANA
    PCB -->|Thermal limits| CPU
    CPU --> V[System Verification]
    IC --> V
    ANA --> V
    PCB --> V
```

| Source | Destination | Shared information |
|---|---|---|
| CPU | Analog | Voltage, average/peak current, load steps |
| CPU | PCB | Rails, clocks, interfaces, thermal budget |
| IC | PCB | Package parasitics, pin capacitance, drive strength |
| PCB | IC | Load capacitance, trace resistance, supply drop |
| Analog | PCB | Noise requirements, sensitive nets, decoupling |
| PCB | Analog | Ground impedance, parasitics, coupling |
| Materials | IC/PCB | Conductivity, thermal properties, temp coefficients |

**Transfer preview**: CPU→Analog changed the regulator from 3.3 V / 2 A to 1.8 V / 2.31 mA and correctly flagged it unverified. Show current vs proposed values with actions: Update existing, Create alternative, Cancel. Track dependencies and flag downstream calculations when sources change.

## 8. Unified verification center
Extend the Projects verification system (today CPU checks only estimated clock; Analog adds SMPS).

| Domain | Coverage |
|---|---|
| IC | Gain, BW, PM, noise, PVT, yield, device limits |
| CPU | Functional, RTL regression, formal, timing, power, area |
| Analog | ENOB, noise, drift, stability, settling, distortion, tolerance |
| PCB | Impedance, skew, drop, PDN, thermal, DRC, manufacturing |
| System | Power, interfaces, timing, thermal, noise budgets |

Each result records revision, method, model, conditions, timestamp, evidence. Statuses: Pass, Marginal, Fail, Unverified, Stale, Running.

## 9. Implementation order
| Phase | Deliverable | Impact | Effort |
|---|---|---|---|
| 1 | Fix simulation routing, engineering units, saved experiments, misleading verification states | Critical | Low–Medium |
| 2 | Shared problems panel, inspector, collapsible navigation | Very high | Medium |
| 3 | Unified requirements, verification coverage, change previews | Very high | Medium–High |
| 4 | IC schematic inspection, sensitivity, corner visualization | High | Medium |
| 5 | CPU synchronized debugging, architecture comparison | High | High |
| 6 | Analog signal-chain builder | High | High |
| 7 | PCB graphical explorer, constraint-driven optimization | Very high | High |
| 8 | Cross-domain dependency tracking | Very high | High |
| 9 | Advanced visualization, persistent layouts, shortcuts | Medium | Medium |

## Top five
1. Unified problems and verification panel.
2. Interactive schematics with contextual inspectors.
3. Preview, compare, apply, undo for every optimization and transfer.
4. Synchronized simulation, waveform and design views.
5. Shared requirements and automatic downstream dependency tracking.

Retain the dark theme, offline operation, local storage, single-file distribution.
