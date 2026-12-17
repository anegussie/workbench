# First View Recommendations: CPU / IC / Analog / PCB Engineers

The app currently opens on the periodic table. That suits a materials reference, not an engineer continuing a design. The first view should be a **Project Home**.

## Principle
Engineers must answer three questions within five seconds:
1. Where did I leave off? (project, revision, workspace)
2. What is broken or unverified? (failed specs, stale results, open problems)
3. What should I do next? (one primary action)

## Common layout
```
┌──────────────────────────────────────────────────────────────────┐
│ Project ▾  Rev B ▾   [IC | CPU | Analog | PCB]   Search   Undo  │
├───────────────────────────────┬──────────────────────────────────┤
│ STATUS BANNER                 │ NEXT ACTION                      │
│ 12 Pass · 2 Marginal · 1 Fail │ [Resume: PM fix, Miller OTA]     │
│ 3 Stale · last run 14 min ago │                                  │
├───────────────────────────────┴──────────────────────────────────┤
│ SPEC / REQUIREMENTS TABLE  (target, nominal, worst, margin, ●)   │
├──────────────────────────────────┬───────────────────────────────┤
│ Key plot or diagram for domain   │ Problems / what changed       │
├──────────────────────────────────┴───────────────────────────────┤
│ Process · corner · supply · temp         Saved · Rev B · Verified│
└──────────────────────────────────────────────────────────────────┘
```
Status banner, spec table, problems list and next action are shared. Only the key plot changes per domain.

## IC
First question: do I meet spec, and at which corner does it fail?
- Spec margin table: gain, GBW, phase margin, power, headroom, noise; nominal, worst, margin, status; failures first.
- Corner heatmap (process × temperature) with the limiting corner outlined.
- Schematic thumbnail with the limiting device highlighted; click opens the inspector.
- Evidence badges: Estimated, Simulated, PVT, Monte Carlo, Post-layout (done or stale).
- Context strip: PDK, node, supply, temperature range.
- Primary action: "Fix phase margin" (candidate, tradeoffs, Apply).
- Default OTA example: PM 34.5° vs 60° target.

## CPU
First question: did my last run pass, and where is the time going?
- Run summary: cycles, retired instructions, CPI, flushes (default sum workload: 52 / 32 / 1.63 CPI / 8 flushes).
- CPI breakdown bar (stalls, flushes, cache misses), each segment jumps to the causing cycle.
- Pipeline view with hazards marked.
- Verification strip: RTL regression, first failing instruction, coverage, timing estimate.
- Architecture comparison: baseline vs pinned candidates (CPI, frequency, area, power).
- Primary action: "Re-run workload" if source changed, or "Debug first failure".

## Analog
First question: does the signal chain meet noise, accuracy and stability?
- Signal-chain strip (Sensor → Filter → Amp → ADC) with per-block gain, noise, offset, bandwidth.
- Check dashboard (default 5/7 passing: offset 70.1 vs 62.5 µV; SMPS PM −4.1° vs 45°); each failure opens its analysis.
- Key plot: Bode with crossover and margins, or noise density.
- Transfer state: what Simulate in Studio will send (full circuit, one stage, simplified).
- Primary action: "Open failing check".

## PCB
Net-class constraint table, stackup strip, worst impedance / voltage-drop / thermal results. Primary action: "Fix the worst constraint".

## Build order
| Step | Change | Effort |
|---|---|---|
| 1 | Remember last workspace and open there; Home link back to the periodic table | Low |
| 2 | Shared status banner and one next-action button per domain | Low–Medium |
| 3 | Spec/requirements table on home, fed by existing verification system | Medium |
| 4 | Domain key plot (corner heatmap, CPI breakdown, signal-chain strip) | Medium |
| 5 | Evidence and staleness badges driven by design revisions | Medium–High |

## Rules
- Show problems before successes.
- Show every number with its target and margin.
- Never show green for an estimate alone; label it "estimated".

## Open decision
Keep the periodic table as the default for first-time visitors and make Project Home the default once a design exists (recommended).
