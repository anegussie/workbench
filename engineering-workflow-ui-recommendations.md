# IC, CPU, analog and PCB design workflows and UI recommendations

Reviewed December 15, 2026, using the working copy of [periodic-table.html](periodic-table.html), its supporting modules and focused Chrome interactions at 1366 × 768. The numerical examples come from the default designs in that session. They include analytical estimates and browser simulation results. The review did not include the full regression suite or external tool verification.

Start by correcting simulation routing and making the basis of each verification result visible. Then connect failed checks to the affected design objects, let engineers preview changes and show which results need to be rerun.

See also the [periodic table and engineering workbench recommendations](periodic-table-recommendations.md) for the original unit conversion and experiment storage findings.

## 1. Common engineering workflow

~~~mermaid
flowchart LR
    A[Requirements] --> B[Architecture]
    B --> C[Design]
    C --> D[Simulate]
    D --> E[Verify]
    E --> F{Requirements met?}
    F -->|No| G[Optimize]
    G --> C
    F -->|Yes| H[Export and review]
~~~

Allow engineers to enter any stage directly. Keep the active revision, selected object, operating conditions and unresolved requirements visible as they move between stages. Returning from a simulation should restore the previous design view and selection.

## 2. Common UI redesign

### Desktop layout

~~~text
┌────────────────────────────────────────────────────────────────────────────┐
│ Project ▾   Rev B ▾   IC Design ▾   Search    Undo  Redo    Save   Export │
├────────────────────────────────────────────────────────────────────────────┤
│ Requirements │ Design │ Simulation │ Verification │ Optimize │ Reports    │
├──────────────┬──────────────────────────────────────────┬──────────────────┤
│ DESIGN TREE  │                                          │ INSPECTOR        │
│              │                                          │                  │
│ ▼ Front End  │                                          │ Selected device  │
│   ├ Input    │          SCHEMATIC / LAYOUT               │                  │
│   ├ Bias     │                                          │ Parameters       │
│   └ Output   │          OR INTERACTIVE PLOT             │ Constraints      │
│              │                                          │ Operating point  │
│ ▼ Models     │                                          │ Sensitivity      │
│ ▼ Corners    │                                          │                  │
│ ▼ Runs       │                                          │ Apply / Restore  │
├──────────────┴──────────────────────────────────────────┴──────────────────┤
│ Problems (3) │ Results │ Waveforms │ Console │ History │ Comparisons      │
├────────────────────────────────────────────────────────────────────────────┤
│ SKY130 · TT · 1.8 V · 25°C     12 Pass   2 Marginal   1 Fail   Saved    │
└────────────────────────────────────────────────────────────────────────────┘
~~~

At 1366 × 768, the PCB dashboard link for a failed differential impedance check opened the right page, but the two relevant solver buttons started below the viewport. When a user follows a failed check, scroll to the corrective controls, focus them and keep the failed target in view.

| Feature | Recommendation | Priority |
|---|---|---|
| Navigation | Use a collapsible design tree and a compact workspace switcher to reclaim canvas space. | High |
| Inspector | Edit parameters and constraints for the selected object in place. | High |
| Problems | Bring errors, warnings and unmet specifications into a shared, filterable panel. | Critical |
| Workspace | Remember panel sizes, collapsed state and selected tabs. | High |
| Design history | Extend undo and redo to design operations and add named checkpoints. | High |
| Command palette | Extend existing search to engineering actions and editable parameters. | Medium |
| Tables | Freeze headers, sort and filter rows, and label units consistently. | High |
| Charts | Synchronize cursors and support zoom, measurement markers and overlays. | High |
| Full screen | Let the engineer expand individual schematics, timing diagrams and plots. | High |
| Status bar | Show process, operating conditions, verification and save status. | High |
| Keyboard | Use consistent shortcuts and keyboard-accessible links from checks to controls. | Medium |
| Layout presets | Save layouts for design, simulation, debugging and review. | Medium |

## 3. IC design engineers

**Workflow** — Specifications → PDK → Topology → Sizing → Operating point → Simulation → PVT → Monte Carlo → Layout estimates → Verification

### Specification-driven design

Keep specifications editable beside the schematic. The default OTA dashboard evaluated 45 estimated process, voltage and temperature cases.

| Specification | Target | Nominal | Worst case | Margin | Status |
|---|---:|---:|---:|---:|---|
| Gain | ≥60 dB | 77.68 dB | 72.50 dB | +12.50 dB | Pass |
| GBW | ≥50 MHz | 177.94 MHz | 132.06 MHz | +82.06 MHz | Pass |
| Phase margin | ≥60° | 51.90° | 34.51° | −25.49° | Fail |
| Power | ≤500 µW | 396 µW | 435.6 µW | +64.4 µW | Marginal |
| Headroom | ≥0.15 V | 0.938 V | 0.659 V | +0.509 V | Pass |

Selecting a failed specification should take the engineer to the limiting corner, highlight contributing devices, display sensitivity and show the impact of proposed changes. Offer a direct simulation action for the selected candidate.

### Interactive transistor inspector

| Category | Parameters |
|---|---|
| Geometry | W, L, fingers, multiplicity |
| Operating point | ID, VGS, VDS, VTH, VDSAT |
| Small signal | gm, gds, ro, gm/ID |
| Capacitance | Cgs, Cgd, Cdb |
| Performance | fT, intrinsic gain, noise |
| Constraints | Saturation margin, voltage limits, matching |

Allow engineers to lock parameters during optimization. Identify the source of each parameter and indicate which measurements are unavailable for the selected model.

### PVT, Monte Carlo and candidate comparison

Add interactive corner heatmaps, worst-case filters, correlated parameter scatter plots, yield versus specification curves and failure contribution analysis. Support overlays of estimates, SPICE results and extracted results for matched conditions.

The existing optimizer supported applying and undoing the following change during the review.

| Metric | Original | Candidate |
|---|---:|---:|
| L2 | 0.5 µm | 0.2 µm |
| Worst gain | 72.50 dB | 68.52 dB |
| Worst phase margin | 34.51° | 61.70° |
| Worst power | 435.6 µW | 435.6 µW |

The candidate summary reported **5/5 targets met**. The applied design still marked phase margin and power as marginal. Show both facts in the preview. Track minimum compliance and engineering guardbands separately from simulator and post-layout verification.

### Physical design integration

- Group matched devices and define symmetry constraints.
- Preview common-centroid arrangements and guard-ring or substrate-contact placement.
- Allocate parasitic capacitance budgets and estimate area by circuit block.
- Compare pre-layout and post-layout measurements against the same requirements.

**First priority** — Connect the schematic, device inspector, specification margins and simulation evidence. [IC studies and candidate controls](workbench/ic.js)

## 4. CPU design engineers

**Workflow** — Architecture → Microarchitecture → Workload → Simulation → Debug → RTL → Verification → Synthesis → Timing → PPA comparison

### Architecture comparison

Extend Design Explorer with persistent, pinned alternatives. Run each against a common compatible workload, memory configuration and measurement interval. Record build and configuration identity. Mark unsupported comparisons explicitly.

| Metric | Baseline | Candidate A | Candidate B |
|---|---|---|---|
| ISA | RV32I | RV32IM | RV32IM |
| Pipeline | 5 stages | 5 stages | 7 stages |
| Forwarding | On | On | On |
| Frequency | — | — | — |
| Workload CPI | — | — | — |
| Cache miss rate | — | — | — |
| Area | — | — | — |
| Power | — | — | — |
| Energy per instruction | — | — | — |
| RTL verification | — | — | — |

The configurations illustrate the proposed UI. Empty cells represent results awaiting a run.

### Integrated debugging

~~~text
 Assembly       Pipeline          Datapath
     │              │                 │
     └──────────────┼─────────────────┘
                    │
             Selected cycle
                    │
     ┌──────────────┼─────────────────┐
     │              │                 │
 Registers       Waveforms         Memory
~~~

Selecting an instruction should highlight its pipeline history, source and destination registers, forwarding paths, stalls, flushes, memory transactions, waveform signals and corresponding RTL location where available. Preserve the selected cycle while switching views.

### Performance bottlenecks

The default sum program completed in the browser simulator with **52 cycles, 32 retired instructions, 0 stalls, 8 flushes and 1.63 CPI**. The waveform view opened at cycle 52. Add a breakdown that links each loss to the relevant events.

| Performance loss | Investigation action |
|---|---|
| Load-use stalls | Jump to dependent instructions. |
| Branch mispredictions | Open branch history. |
| Instruction cache misses | Inspect instruction addresses. |
| Data cache misses | Inspect memory access patterns. |
| Structural hazards | Highlight conflicting resources. |
| Pipeline flushes | Jump to the triggering cycle. |

Distinguish events recorded by the core simulator from cache and prediction estimates in Design Explorer.

### RTL and verification

- Preserve detailed regression evidence across reloads and compare source revisions.
- Link the first failing instruction to its recorded waveform, expected value, observed value and RTL.
- Provide a formal property browser and coverage heatmaps that identify the coverage method.
- Highlight critical timing paths on the datapath and compare synthesized results with architecture estimates.

### CPU layout presets

| Layout | Primary views |
|---|---|
| Architect | Pipeline, cache and power, performance and area |
| Debugger | Program, datapath, registers and waveforms |
| RTL engineer | Source, diagnostics and testbench |
| Verification engineer | Regressions, coverage and formal results |
| Implementation engineer | Synthesis, timing, area and power |

**First priority** — Synchronize execution, waveforms, schematics and RTL, then add workload-matched comparisons. [CPU workspace](workbench/cpu.js) · [Datapath and waveforms](workbench/cpudraw.js) · [RTL verification](workbench/cpurtl.js)

## 5. Analog design engineers

**Workflow** — Signal requirements → Topology → Component selection → Operating point → AC/DC/transient → Noise → Tolerance → Stability → Export

### Signal-chain builder

~~~mermaid
flowchart LR
    A[Sensor] --> B[Protection]
    B --> C[Instrumentation amplifier]
    C --> D[Active filter]
    D --> E[ADC driver]
    E --> F[ADC]
    G[Reference] --> F
    H[Power supply] --> C
    H --> D
    H --> E
~~~

Show each block's contribution to gain, bandwidth, noise, offset, distortion, power, dynamic range and settling time. Recalculate the chain budget when a component changes and identify the limiting stage.

### Simulation workspace

| Analysis | Recommended visualization |
|---|---|
| DC | Operating-point overlay |
| AC | Gain and phase plots |
| Transient | Interactive oscilloscope |
| Noise | Spectral density and integrated noise |
| Stability | Loop gain, crossover and margins |
| Monte Carlo | Distribution and yield |
| Distortion | FFT, THD and harmonics |
| Tolerance | Worst-case component combinations |

Synchronize the schematic and analysis panes. Support multiple pinned traces and difference plots.

### Component selection

Rank local library parts against circuit requirements. Include GBW, slew rate, voltage and current noise, offset, temperature drift, common-mode range, output swing and drive, supply requirements, package, footprint and SPICE model availability.

### Simulation routing defect

With the photodiode TIA selected in Analog → Schematics, the two identically named actions opened different circuits in Chrome.

| Selected topology | Simulate in Studio action | Observed destination |
|---|---|---|
| Photodiode TIA | Main header | Analog Filter (10000 Hz) |
| Photodiode TIA | Schematic toolbar | Analog TIA (100k) |

Use the same selected topology and parameters for both actions. Display the destination circuit and model scope before transfer. Identify full circuits, individual stages and simplified equivalents. When a topology is unavailable in Studio, provide the applicable export action.

### Verification dashboard

The default design passed five of seven checks. DC offset and drift reached 70.1 µV against a 62.5 µV target. Estimated SMPS phase margin was −4.1° against a 45° minimum. Link each problem to the contributing components and show before-and-after results as the engineer edits the design.

**First priority** — Correct schematic-to-simulation routing, then connect the complete signal chain. [Analog workspace](periodic-table.html#L20572) · [Studio transfer models](studio/export.js#L339)

## 6. PCB design engineers

**Workflow** — Board requirements → Stackup → Placement constraints → Routing → Signal integrity → Power integrity → Thermal → DRC → Manufacturing → KiCad

### Interactive board explorer

Provide layer visibility, component and net selection, stackup cross-sections, differential pair highlighting, plane visibility, current paths, via inspection, constraint violations and thermal or voltage-drop overlays. Selecting a net should open its electrical and routing requirements in the inspector.

### Constraint manager

| Net class | Impedance | Max skew | Max drop | Routing rule |
|---|---|---|---|---|
| USB differential | Project target | Project target | — | Matched pair |
| DDR data | Project target | Project target | — | Length matching |
| CPU core rail | — | — | Project target | Power integrity |
| RF | 50 Ω example | — | — | Controlled impedance |
| Analog input | — | — | — | Isolation and return path |

Generate calculator inputs and KiCad design rules from the same constraints.

### Multi-constraint optimization

The existing pair-width solver produced the following result on the default board.

| Metric | Before | After solving pair width |
|---|---:|---:|
| Single-ended impedance | 52.326 Ω | 59.894 Ω |
| Differential impedance | 87.364 Ω | 100 Ω |

Show the effect on both metrics before applying geometry changes. Identify the applicable constraints for that net class. Include width, spacing, fabrication tolerance, resulting impedance range, new violations and alternative width or gap solutions. Offer Apply and Undo.

### Power integrity

~~~mermaid
flowchart TD
    A[Power source] --> B[Regulator]
    B --> C[Power plane and vias]
    C --> D[Load]
    D --> E[Voltage drop]
    D --> F[PDN impedance]
    D --> G[Thermal analysis]
    E --> H[Rail verification]
    F --> H
    G --> H
~~~

Connect the power tree, trace sizing, decoupling and thermal tools. Provide a rail inspector with voltage, current, load transients, conductor losses, decoupling, target impedance and temperatures.

### Manufacturing readiness

Collect stackup approval, fabrication and assembly constraints, trace and via violations, copper and drill requirements, BOM completeness, footprint consistency, KiCad rule synchronization and outstanding exceptions on one review page.

**First priority** — Preview corrective actions against every applicable rule and take the engineer directly to the controls for failed checks. [Board checks](periodic-table.html#L13527) · [Impedance solver](periodic-table.html#L13673)

## 7. Cross-domain engineering workflow

~~~mermaid
flowchart LR
    CPU[CPU architecture] -->|Power and clock| IC[IC design]
    CPU -->|Voltage and current| ANA[Analog power]
    IC -->|Package and IO| PCB[PCB design]
    ANA -->|Rails and noise| PCB
    PCB -->|Parasitics| IC
    PCB -->|Supply impedance| ANA
    PCB -->|Thermal limits| CPU
    CPU --> V[System verification]
    IC --> V
    ANA --> V
    PCB --> V
~~~

| Source | Destination | Shared information |
|---|---|---|
| CPU | Analog | Voltage, average current, peak current, load steps |
| CPU | PCB | Power rails, clock, interfaces, thermal budget |
| IC | PCB | Package parasitics, pin capacitance, drive strength |
| PCB | IC | Load capacitance, trace resistance, supply drop |
| Analog | PCB | Noise requirements, sensitive nets, decoupling |
| PCB | Analog | Ground impedance, parasitics, coupling |
| Materials | IC and PCB | Conductivity, thermal properties, temperature coefficients |

### Transfer preview

In the default workspace, selecting **Size buck converter** transferred the CPU estimate into the existing analog regulator configuration. The analog model flagged the operating mode at light load as unverified.

| Parameter | Current | Proposed |
|---|---:|---:|
| Output voltage | 3.3 V | 1.8 V |
| Load current | 2 A | 2.31 mA |
| Operating mode | Existing | Requires verification |

Show the source revision, destination and expected changes before writing values. Provide **Update existing design**, **Create alternative** and **Cancel**. Extend existing transfer tracking to show affected calculations and flag stale results at the point of use. [Workspace transfers](workbench/hub.js)

## 8. Unified verification center

Use Projects as the shared review workspace. At review time the built-in CPU check compared estimated clock capability with the target. Analog contributed the SMPS efficiency and phase margin check. Bring the remaining discipline checks into the selected project scope and identify missing evidence. [Project verification](workbench/projects.js#L329)

| Domain | Proposed verification coverage |
|---|---|
| IC | Gain, bandwidth, phase margin, noise, PVT, yield, device limits |
| CPU | Functional correctness, RTL regression, formal properties, timing, power, area |
| Analog | ENOB, noise, drift, stability, settling, distortion, tolerance |
| PCB | Impedance, skew, voltage drop, PDN, thermal, DRC, manufacturing |
| System | Power budget, interface compatibility, timing, thermal and noise budgets |

Record the design revision, calculation method, model, operating conditions, timestamp and evidence for each result. Preserve existing invalid and out-of-scope states. Use text and icons alongside color.

| Status | Meaning |
|---|---|
| Pass | Meets the requirement and applicable guardband. |
| Marginal | Meets the minimum but falls inside the guardband. |
| Fail | Violates the requirement. |
| Unverified | Required evidence is missing or incomplete. |
| Stale | A relevant input changed after the recorded result. |
| Running | An analysis is in progress. |

## 9. Recommended implementation order

| Phase | Deliverable | Impact | Effort |
|---|---|---|---|
| 1 | Correct simulation routing, engineering units, saved experiments and misleading verification states. | Critical | Low–medium |
| 2 | Add a shared problems panel, contextual inspector and collapsible navigation. | Very high | Medium |
| 3 | Unify requirements, verification coverage and change previews. | Very high | Medium–high |
| 4 | Connect IC schematic inspection, sensitivity and corner visualization. | High | Medium |
| 5 | Synchronize CPU debugging and architecture comparisons. | High | High |
| 6 | Build analog signal-chain analysis and integrate simulations. | High | High |
| 7 | Add the PCB graphical explorer and constraint-driven optimization. | Very high | High |
| 8 | Expand cross-domain dependency tracking and system verification. | Very high | High |
| 9 | Refine visualization, persistent layouts and productivity shortcuts. | Medium | Medium |

### Five priorities across all four disciplines

1. Bring engineering problems and verification evidence into one panel.
2. Pair interactive schematics with contextual parameter inspectors.
3. Preview, compare, apply and undo optimizations and cross-domain transfers.
4. Synchronize simulation, waveform and design views.
5. Share project requirements and track downstream dependencies automatically.

Retain the existing dark theme, offline operation, local project storage and single-file distribution.
