# Next Steps Recommendations

Date: 2026-12-16. Branch: `schematic-first-workspaces` at `6e17796`, pushed to GitHub, not yet merged.

**Update, 2026-12-18:**
- **Step 1:** done. The branch was merged into `main` in pull request 3, and the checks on `main` pass.
- **Step 2:** done. New amplifiers count junction and wiring capacitance in the estimate, the simulation files and sign-off. The wiring figure comes from the extracted SKY130 pair in step 3.
- **Step 3:** partly done. The SKY130 input pair is drawn, checked with Magic and Netgen, and simulated after extraction. The rest of the amplifier is not laid out.
- **Step 4:** done at low frequency. PSRR and CMRR have limits, estimates with mismatch, and simulation checks. The spec row shows the limits that fail or are close, and one button opens the rest.
- The notes below are as written on 2026-12-16.

Merge this branch first, then make the amplifier results account for layout. The second step is the biggest gap between what the app says and what a real chip would do.

## 1. Merge the branch

- The automatic checks (`.github/workflows/ci.yml`) only run on `main` or on pull requests into it, so GitHub has not tested these 20 commits yet.
- Opening a pull request starts them: https://github.com/anegussie/workbench/pull/new/schematic-first-workspaces
- They also run Verilog checks that are skipped on this Mac because Verilator and Icarus Verilog are not installed.

## 2. Include layout effects by default

- "Include layout parasitics" is off by default, and turning it on only changes the estimate.
- The simulations and sign-off never include the extra wiring and drain capacitance.
- One design of each type was optimized with the switch off, then evaluated with it on. Values are estimates at the worst of 45 corners. The offset limit was 8 mV; other limits were the defaults.

| SKY130 | Bandwidth, off | Bandwidth, on | Phase margin, off | Phase margin, on |
|---|---|---|---|---|
| Limit | 50 MHz | 50 MHz | 60° | 60° |
| Miller | 51.0 MHz | 48.5 MHz | 60.3° | 58.1° |
| Folded | 50.8 MHz | 41.9 MHz | 62.9° | 53.7° |
| Telescopic | 52.8 MHz | 43.8 MHz | 62.0° | 56.7° |

All three go from passing to failing both limits. The app's layout figures are rough.

To do:
- Put the same capacitances in the simulation, corner sweep and sign-off decks.
- Size designs with them included.
- Turn them on by default for new designs, and leave saved designs as they are.

## 3. Check against a real layout

- Draw one SKY130 amplifier, extract its capacitances with Magic, and use them to correct step 2.
- This needs Magic installed and takes the most work, but it is the only real proof.

## 4. Add supply and common-mode rejection

- These are the main standard amplifier specs still missing.
- The spec row is full at nine cards. First group the cards, or show only failing and close-to-limit ones.

## 5. Return to the workflow notes

- See `design-workflow-recommendations.md`. Shared requirements and automatic dependency tracking, from its top five, would help most across chip, board and analog work.

## Hold off for now

- New amplifier types or processes, until steps 2 and 3 are done. They would have the same gap.
