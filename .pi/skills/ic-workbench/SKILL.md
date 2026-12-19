---
name: ic-workbench
description: Checked chip design, analog, PCB, RF and materials numbers from this repository's workbench - OTA sizing and explanation over 45 PVT corners, ngspice sign-off, SPICE export, circuit synthesis, system co-design, RISC-V core clock, CPI and synthesis, GPU clock, roofline, occupancy, power and warp-scheduler throughput, element and interconnect data, and simulator log diagnosis.
---

# IC & Hardware Engineering Workbench

Use the workbench tools instead of working circuit or physics equations by hand. The tools are loaded by `.pi/extensions/ic-workbench.ts` from `scripts/tools.cjs`, the same list the MCP server (`scripts/ic-mcp.cjs`) and `scripts/local-agent.cjs` use. Each tool is the shared tool name with an `ic_` prefix.

## Tools

Amplifier (OTA) tools take `spec` (requirements in words, e.g. `SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW`), optional `node` (`sky130`, `gf180`, `n65`, `n28`), optional `ota` sizes, and `allowUnread`.

- `ic_evaluate_ota` - performance of one sizing at the nominal corner.
- `ic_run_pvt_45` - worst case over 45 PVT corners (TT/FF/SS/FS/SF x 3 supplies x 3 temperatures) and single changes that help.
- `ic_optimize_ota` - size all values together to meet the spec over 45 corners.
- `ic_explain_design` - why a sized design misses each limit (worst corner and cause), then a chain of checked single changes and what it still leaves missed.
- `ic_select_topology` - compare Miller, folded cascode and telescopic for a spec.
- `ic_run_monte_carlo` - mismatch and process spread yield.
- `ic_export_spice` - SPICE deck, optionally with foundry models.
- `ic_closed_loop_simulate_and_size`, `ic_run_ngspice_pvt_signoff` - check with ngspice and resize after a miss.
- `ic_parse_simulator_output`, `ic_diagnose_hardware_log` - read ngspice, OpenSTA or Touchstone output.
- `ic_synthesize_circuit` - build and check a Schematic Studio circuit (filters, LDO, mirror, OTA).
- `ic_codesign_system` - OTA + ADC + anti-alias filter + 50 ohm microstrip + patch antenna chain.
- `ic_lookup_element`, `ic_silicon_and_interconnects`, `ic_pcb_microstrip_z0`, `ic_rf_patch_antenna` - reference data and formulas.
- `ic_evaluate_cpu` - RISC-V core fmax against a target clock, CPI estimate, area and power. The clock is from Yosys + OpenSTA before placement when that exact core was synthesized, otherwise an estimate.
- `ic_simulate_cpu_program` - run a sample or your assembly on the RV32I/RV32IM pipeline simulator and measure CPI by cause (flushes, hazards, divides, multiplies, cache waits).
- `ic_synthesize_cpu` - one Yosys + OpenSTA run of the generated core at the target clock on SKY130 or GF180 cells (RV32IM with the native multiplier takes up to 20 minutes).
- `ic_evaluate_gpu` - GPU estimate: clock against a target, FP32/FP16 peaks, DRAM and L2 bandwidth, a kernel's roofline bound and occupancy, area, power and limits, with throughput also measured on the warp scheduler. Start from `preset` (`tiny`, `edge`, `mobile`, `server`) and override fields.
- `ic_simulate_gpu_kernel` - run one compute unit's warp scheduler cycle by cycle: issue slots used, idle slots by cause (a result, a global load, a barrier) and throughput scaled to all CUs; `sweep` adds the latency-hiding curve.
- `ic_optimize_gpu` - search for GPUs that meet throughput, power and area limits on one kernel. Settings you give stay fixed, so give only what the user fixed. When `meets` is false, report `closest` and what it misses; never present it as meeting the limits.
- `ic_evaluate_analog` - board-level analog checks: op-amp error and ENOB, active filter, photodiode amplifier, instrumentation amplifier, buck or boost converter, ADC driver and signal chain, each with its limit and the cause of a miss. Always an estimate with ideal parts. `assumed` lists settings the request left out.
- `ic_compare_op_amps` - every op-amp of the library in one circuit (op-amp stage, filter or photodiode amplifier), those that meet its checks first. Use it when asked which op-amp to use, and pass on what it lists in `notChecked`.
- `ic_extract_document` - specs or process parameters from a datasheet PDF or image via the local vision server (127.0.0.1:1235).

## Rules for answers

- Every result starts with `evidence`: an estimate, a simplified simulation or a foundry-model simulation, and how many PVT corners. Say which with the numbers, and never call an estimate simulated.
- A CPU clock is at most `synthesis before placement`: never call it post-layout, routed or signed off. A CPI is measured only when `ic_simulate_cpu_program` ran; otherwise it is an estimate.
- A GPU clock on SKY130 or GF180 is the synthesized lane `synthesis before placement`; on other processes, and for a 64-lane CU, it is an estimate. Read `clock.source`. GPU area and power are always estimates. Never call any of them post-layout, signed off or measured on silicon. GPU throughput is measured only as the warp scheduler's cycle simulation of one CU.
- Pass on every value listed in `assumed` (taken from defaults because the request left it out) and in `notChecked`. Defaults are no reason to withhold the verdict: say whether the limits the user gave are met, then list the defaults. Ask first only when the process or load is missing or the request contradicts itself.
- A spec with two values for one thing (two topologies, processes, gains, bandwidths, loads) is refused. Ask the user which they want; never pick one or drop one.
- Tools refuse arguments they do not know, unknown processes, and any part of a spec they did not understand. Tell the user what was not read. Pass `allowUnread: true` only when the user agrees, and then list those parts as not checked.
- Only state numbers that a tool returned or the user gave.
- In `margins`, `worst` is the result at the worst corner and `margin` is its distance from the target. Never quote `margin` as the result; `meets` says whether the limit is met.
- When a design misses a limit, call `ic_explain_design` and give its cause before proposing a change. If its single changes do not meet every limit, use `ic_optimize_ota`.

## CLI

```sh
node scripts/ic-cli.cjs explain --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 450 uW"
node scripts/ic-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/ic-signoff-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/pdf-to-ic.cjs --file datasheet.pdf --mode spec
node scripts/llm-eval.cjs --url http://127.0.0.1:1235/v1/chat/completions --with-tools
```

## Before committing

Run both after editing `periodic-table.html`, `workbench/`, `studio/`, `scripts/` or `.pi/`:

```sh
sh check.sh            # standalone bundle (size budgets in bundle-budget.json), test_gen_data.py, scripts/test-ai.cjs, full Chrome suite
bash verify-exports.sh # extracts and checks 33 external-tool files
```
