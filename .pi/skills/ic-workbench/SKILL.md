---
name: ic-workbench
description: Verified IC, Analog, PCB, RF, and Materials engineering calculations, 45-corner PVT sign-off, closed-loop ngspice optimization, Schematic Studio synthesis, and log diagnostics for this repository.
---

# IC & Hardware Engineering Workbench Skill

Use the repository's verified deterministic tools instead of hand-estimating circuit or physics equations.

## Native Tools (loaded by `.pi/extensions/ic-workbench.ts`)

- `ic_optimize_ota` — Optimize 8 continuous OTA variables across 45 PVT corners (`TT/FF/SS/FS/SF × 3 rails × 3 temps`) and return verified sizing + Power vs. GBW Pareto front.
- `ic_run_pvt` — Evaluate 45 PVT corners and return worst-case margins + ranked Sensitivity Fix Advisor suggestions.
- `ic_select_topology` — Compare Miller vs. Folded-Cascode (and check Telescopic headroom feasibility) across 45 PVT corners.
- `ic_synthesize_circuit` — Synthesize and ERC/MNA-verify Schematic Studio circuits (RC/Sallen-Key filter, LDO, mirror, 5T/Miller OTA) with SPICE and KiCad export.
- `ic_codesign_system` — Co-design coupled IC AFE OTA + ADC + Analog AAF + 50 Ω PCB microstrip + RF patch antenna chains.
- `ic_diagnose_log` — Diagnose `ngspice` convergence errors, OpenSTA timing violations, or Touchstone S11 impedance mismatches.
- `ic_physics_lookup` — Look up periodic-table element properties, temperature-dependent silicon/thin-film interconnects, PCB microstrip `Z0`, or RF patch dimensions.
- `ic_extract_document` — Extract validated IC target specs or `process.json` parameters from a datasheet PDF or schematic image via your local vision server (`http://127.0.0.1:1235`).

## CLI Workflows

```sh
node scripts/ic-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/ic-signoff-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/pdf-to-ic.cjs --file datasheet.pdf --mode spec
node scripts/llm-eval.cjs --url http://127.0.0.1:1235/v1/chat/completions --with-tools
```

## Repo Verification Invariants

Always run before committing edits to `periodic-table.html`, `workbench/`, `studio/`, or `scripts/`:

```sh
sh check.sh            # Standalone bundle (< 1.80 MB guard), test_gen_data.py, scripts/test-ai.cjs, full Chrome suite
bash verify-exports.sh # Extracts and validates 33 external-tool artifacts
```
