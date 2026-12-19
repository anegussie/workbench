# Engineering Workbench - AI Agent Guide (`AGENTS.md`)

This repository contains a local-first, single-file periodic table & multi-domain hardware engineering workbench (`periodic-table.html` + `workbench/` + `studio/`) with headless CLI and MCP tooling for AI agents.

## Verification Invariants

Always run before committing:

```sh
sh check.sh            # Builds dist/periodic-table-standalone.html (size budgets), runs test_gen_data.py and full Chrome regression suite (test-table.cjs)
bash verify-exports.sh # Extracts the external-tool artifacts (SPICE, Xschem, Magic, KiCad, Touchstone, SystemVerilog) and validates syntax/ngspice
```

- **CI**: `.github/workflows/ci.yml` runs the same checks as parallel jobs: `sh check.sh browser 1/4` to `4/4`, `sh check.sh ai 1/3` to `3/3`, `sh check.sh models` and `verify-exports.sh`, the last on Ubuntu's ngspice and on ngspice 47. Failed checks appear as annotations on the run page, with screenshots from the browser jobs as artifacts. To change the number of browser parts, change the matrix and the `/4` together; `scripts/test-ci.cjs` checks that they agree.
- **Standalone bundle budget**: `dist/periodic-table-standalone.html` must stay within `bundle-budget.json`: 2,500,000 bytes in total and a budget for each source file, with all executable JS uncompressed in plain `<script>` tags. `node scripts/bundle-size.cjs` shows each part against its budget. Raise a part's budget in the same change that grows it; a new workspace takes its budget from the unassigned room.
- **Layout sign-off**: with `magic`, `netgen`, `ngspice` and the SKY130 PDK (`PDK_ROOT` or a ciel/volare copy), `verify-exports.sh` runs `scripts/layout-flow.cjs` on the OTA input pair in both patterns: Magic DRC must be clean, Netgen LVS must match the exported schematic, and the OTA must simulate with the extracted pair at 5 PVT corners without missing a target its schematic meets; without them it prints `skip`. Build Magic against Tcl 8.6 without Tk (the SKY130 device generators do not run under Tcl 9).
- **No external runtime dependencies**: The browser app must remain 100% offline-capable; Local LLM features are strictly opt-in and dormant by default.

## Headless CLI (`scripts/ic-cli.cjs`)

Run verified physics & IC sizing calculations directly from Node (zero browser required):

```sh
node scripts/ic-cli.cjs evaluate --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW"
node scripts/ic-cli.cjs pvt --spec "SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 350 uW"
node scripts/ic-cli.cjs optimize --spec "GF180 Folded OTA 60 dB 35 MHz 60 deg 2 pF 900 uW"
node scripts/ic-cli.cjs explain --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 450 uW"   # why each limit misses, and checked fixes
node scripts/ic-cli.cjs spice --circuit stb --node sky130 --raw > ota_stb.cir
node scripts/ic-cli.cjs element --symbol Cu
node scripts/ic-cli.cjs silicon --node sky130
node scripts/ic-cli.cjs pcb-z0 --w 0.2 --h 0.1 --er 4.2
node scripts/ic-cli.cjs rf-patch --fGhz 2.45 --er 4.4 --hMm 1.6
node scripts/layout-flow.cjs --node sky130 --out /tmp/pair   # input pair layout: Magic DRC, Netgen LVS, then the OTA with the extracted pair at 5 PVT corners (--corners full: 45)
node scripts/gpu-calibrate.cjs --out /tmp/gpu-cal   # synthesize the GPU lane (FP32 FMA at 4 and 6 stages) on the SKY130/GF180 cells; --update saves what gpu.js uses
node scripts/power-calibrate.cjs --out /tmp/power-cal   # power of the CPU cores and GPU lanes on real gates, running programs in Icarus (--update saves what the power models are tested against; about 3 minutes)
node scripts/cpu-calibrate.cjs --out /tmp/cpu-cal --cells   # check the CPU estimate against Yosys + OpenSTA on the SKY130/GF180 cells (--update --only sky130-RV32IM-5-fwd-twocycle replaces just those saved cores)
```

## Closed-Loop `ngspice` Agents, Synthesis, Co-Design, Diagnostics & Eval

```sh
node scripts/ic-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/ic-signoff-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
node scripts/ic-review.cjs --spec "28 nm OTA 50 dB 100 MHz 60 deg 1 pF 250 uW"
node scripts/studio-ai.cjs --spec "2nd-order Sallen-Key low-pass filter at 10 kHz"
node scripts/sys-agent.cjs --spec "12-bit 48 kS/s sensor node, 6 kHz AAF, 50 ohm FR-4, 2.45 GHz patch"
node scripts/diagnose.cjs --kind ngspice --text "doAnalyses: TRAN: Timestep too small"
node scripts/ic-bench.cjs
node scripts/ic-dataset.cjs --count 20 --out /tmp/ic-dataset.jsonl
node scripts/llm-eval.cjs --dry-run
node scripts/llm-eval.cjs --url http://127.0.0.1:1235/v1/chat/completions --with-tools   # 68 cases; --only size,impossible,unclear,fact,fix,cpu,gpu,analog
node scripts/llm-eval.cjs --claude --per-kind 2 --parallel 3   # the same cases through headless Claude Code with only these tools: uses your Claude plan, sends the questions to Anthropic
node scripts/local-agent.cjs --prompt "Optimize a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 400 uW"
node scripts/pdf-to-ic.cjs --file datasheet.pdf --mode spec
node scripts/wb-bridge.cjs --port 8765   # Optional loopback bridge: one-click local ngspice, Yosys/OpenSTA, layout sign-off and the Assistant panel from the browser UI
```

## Local MCP Server (`scripts/ic-mcp.cjs`)

Register as a stdio MCP server in Antigravity, Claude Desktop, Cursor, or Codex:

```json
{
  "mcpServers": {
    "ic-design-workbench": {
      "command": "node",
      "args": ["scripts/ic-mcp.cjs"]
    }
  }
}
```

Exposed tools (25): `evaluate_ota`, `run_pvt_45`, `optimize_ota`, `explain_design`, `run_monte_carlo`, `export_spice`, `parse_simulator_output`, `closed_loop_simulate_and_size`, `run_ngspice_pvt_signoff`, `select_topology`, `lookup_element`, `silicon_and_interconnects`, `pcb_microstrip_z0`, `rf_patch_antenna`, `diagnose_hardware_log`, `synthesize_circuit`, `codesign_system`, `evaluate_cpu`, `simulate_cpu_program`, `synthesize_cpu`, `evaluate_gpu`, `simulate_gpu_kernel`, `optimize_gpu`, `evaluate_analog`, `compare_op_amps`.

Tool names, descriptions, argument schemas and handlers live in `scripts/tools.cjs`, shared by the MCP server, `scripts/local-agent.cjs` and the Pi extension (`.pi/extensions/ic-workbench.ts`, which adds an `ic_` prefix). Add or change a tool there only. Local models get only the groups of tools a question is about (`GROUPS` and `groupsFor` in the same file) and fetch others with `more_tools`; put a new tool with a long description in a group. MCP clients and Pi always see every tool.

opencode reads `opencode.json`, which starts this server for the project; Pi loads `.pi/extensions/ic-workbench.ts` and `.pi/skills/ic-workbench/SKILL.md`.

Tools refuse input they cannot use: unknown arguments, unknown processes, and any part of a `spec` they did not understand. Pass `allowUnread: true` (CLI: `--allow-unread`) to run anyway; the result then lists those parts in `notChecked`, which must be passed on to the user. A spec that gives two values for one thing (topology, process, gain, bandwidth, phase margin, power or load) is refused even then: ask the user which one they want.

Every tool result starts with `evidence`: whether its numbers are an estimate, a simplified simulation or a foundry-model simulation, and how many PVT corners they cover. The CPU tools say `synthesis before placement` (never post-layout or signed off), `estimate` or `cycle simulation`; the GPU tools say `synthesis before placement` (the clock of the synthesized lane on SKY130 and GF180; area and power stay estimates), `estimate` or `cycle simulation`. Pass it on with the numbers, and never call an estimate simulated. Values a spec left out and the tool took from defaults are listed in `assumed`. They are no reason to withhold the verdict: say whether the user's limits are met, then list them. Ask first only when the process or load is missing or the spec contradicts itself.

Amplifier results list `margins` as one object per limit: `limit`, `target`, `nominal`, `worst` (the worst-corner result), `margin` (the distance from `worst` to the target, negative when it misses), `meets` and `corner`. Offset is judged at the nominal corner only and says `nominal` there; noise is judged at its worst corner, usually a hot one. Quote `worst` as the result, never `margin`. Build these rows with `marginRows` in `scripts/ic-cli.cjs`.

The op-amp library is `workbench/opamps.js`: every value comes from the datasheet named beside it, with its revision. Add a part from its datasheet only, use limits for offset, drift, bias current, CMRR and supply current, name what is only typical in `typ`, and set `minGain` for a part that is not unity-gain stable. `scripts/test-ai.cjs` checks the list.

`scripts/test-dsp.cjs` (part of `sh check.sh models`) holds the DSP filters and their SystemVerilog to references the page does not share: closed-form responses, the alternation theorem, integer models and, for the analysis tools, a separate simulation. A new filter type, analysis tool or hardware export needs a case there; a check that only looks for a module name is not enough. What the page cannot measure is `null` and shown as `Not measured`, never the target.

Amplifiers count estimated layout capacitance by default (`ota.parasitics`), and `evidence.says` states whether they did. `icOtaWiring` in `periodic-table.html` is the only list of it: the estimate and every deck read it, and `verify-exports.sh` checks that both move by the same amount. Never call it an extracted layout.

PSRR and CMRR (`icOtaRejection` in `periodic-table.html`) are low-frequency values. `psrrDb` and `cmrrDb` include 3 sigma of mismatch and are what limits are judged on; `psrrNomDb` and `cmrrNomDb` leave it out and are what a simulation of matched transistors gives. The agents add the estimated mismatch to the simulated value. A limit at any other frequency stays unread: tell the user it was not checked.

`node scripts/llm-eval.cjs` scores a model on 68 cases: specs it can meet, specs nobody can meet, unclear requests, facts, broken designs it must explain and fix, CPU cores whose clock, target and measured CPI must match the tools without calling a before-placement clock post-layout, and GPUs whose clock, occupancy, power, area and measured throughput must match the tools without calling an estimate synthesized or a before-placement clock post-layout or silicon, and board analog circuits whose numbers must match the tool. It checks the sizes against the user's limits over 45 corners, and flags numbers from nowhere, a margin given as the result and claims stronger than the evidence. `--per-kind 2` runs a 16-case sample and `--replies` saves each answer (and, for a local model, its tool results): read the failed answers before trusting a score. `--dry-run` scores a scripted honest answerer and needs no model.
