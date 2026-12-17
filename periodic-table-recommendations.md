# Periodic table and engineering workbench recommendations

Reviewed on December 15, 2026, against the working copy of [periodic-table.html](periodic-table.html). The review included focused Chrome checks at desktop and mobile sizes. The full regression suite was outside the review.

Start with the six confirmed issues below. The highest-value integration for IC engineers is transferring material properties directly from the periodic table into design calculations.

## 1. Confirmed problems

| Priority | Observed behavior | Recommended fix and verification |
|---|---|---|
| Critical | In Projects, `1 MW` becomes `1 mW` and `1 Mohm` becomes `0.001 Ω`. | Preserve SI prefix case and accept Ω. Verify that `1 MW` equals 1,000,000 W and `1 mW` equals 0.001 W. |
| Critical | At 1,500 K, the phase slider reports zero solids, liquids and gases. | Update the selector from `#pt .el[data-z]` to `#pt .cell[data-z]`. Refresh counts, indicators and accessible labels after temperature changes and table redraws. Check that reset restores 298 K. |
| High | Searching for `H C N O` returns all 118 elements. Searching for `Cu W` drops tungsten. | Recognize lists of element symbols before filtering out single-letter words. Verify the exact matches for both searches. |
| High | `mp>1000C` returns 61 elements while `mp>1000°C` returns 47. The filter also accepts `mp>1000 V`. | Normalize attached and spaced temperature units. Require equivalent queries to produce identical matches and flag incompatible units. |
| High | Saved experiments show literal HTML for Load, CSV and Delete in both OTA Designer and Projects. | Create real buttons while keeping experiment names escaped. Verify all three actions from both locations after a reload. |
| High | The saved OTA sweep configuration contains axis ranges but omits the selected metric and full design configuration. | Save metric, units, axes, grid size, design inputs, process, corner settings and model version. Verify that loading a saved run restores the original result and supports a reproducible rerun. |

Relevant code includes the [search parser](periodic-table.html#L2935), [phase slider](periodic-table.html#L22520), [unit parser and experiments](workbench/analysis.js), [IC table renderer](workbench/ic.js) and [Projects integration](workbench/projects.js).

## 2. Periodic table improvements for engineers

| Feature | Benefit |
|---|---|
| Material selection assistant | Rank elements against electrical, thermal, mechanical and cost constraints. |
| Semiconductor mode | Display bandgap, electron mobility, dielectric constant, work function and dopant properties with applicable material and measurement conditions. |
| Temperature-dependent properties | Show resistivity, conductivity and thermal expansion at the selected temperature where data is available. |
| Advanced comparison | Compare 8–12 elements, highlight preferred values and calculate percentage differences against a selected reference. |
| Property charts | Generate scatter plots, correlation plots and Pareto frontiers from filtered elements. |
| Data confidence | Label experimental, estimated, theoretical and missing values and link to sources. |
| Engineering presets | Add searches for interconnects, gate metals, dielectrics, heatsinks and battery materials. |

## 3. IC design workflow

1. **Material-to-device integration** — Transfer applicable properties of copper, tungsten or aluminum into interconnect RC, electromigration and thermal calculations. Show the source, units and temperature assumptions before applying values.
2. **Unified design verification dashboard** — Consolidate estimated, simulated and post-layout results with specification margins.
3. **Interactive optimization** — Allow users to select points on existing 2D sweep heatmaps, preview all affected specifications and apply a candidate.
4. **Design revision comparison** — Compare transistor dimensions, power, gain, bandwidth, phase margin and yield between revisions.
5. **PDK-aware validation** — Check device dimensions, operating voltages and model availability against the selected process.
6. **Reproducible simulation packages** — Export design inputs, model identifiers, SPICE decks, corner configurations and results together.

## 4. Interface improvements

- Add a full-screen engineering mode that collapses both navigation panels.
- Make comparison tables sortable, with selectable properties and pinned columns.
- Show interpreted search conditions such as `Melting point > 1273.15 K`.
- Make keyboard navigation skip filtered-out elements.
- Provide a visible undo history across design workspaces.
- Use expandable result sections for dense engineering calculations on mobile.

## 5. Maintainability

At review time, the main HTML source contained 22,569 lines and 1,695,166 bytes. Gradually extract calculation engines, the search parser and rendering logic into the existing `workbench/` modules. Preserve offline operation and keep the standalone distribution below 1,800,000 bytes.

## Recommended implementation order

| Phase | Scope | Priority |
|---|---|---|
| 1 | Fix the six confirmed problems and add regression coverage. | Critical |
| 2 | Add material selection, advanced comparison and property visualization. | High |
| 3 | Connect materials to IC calculations and enable interactive optimization. | High |
| 4 | Consolidate design verification and package reproducible experiments. | High |
| 5 | Refine the interface and modularize the remaining source. | Medium |
