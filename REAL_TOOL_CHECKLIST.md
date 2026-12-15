# Real-Tool Validation Checklist

Everything in the Digital Design Studio real-tool paths (Yosys synthesis,
OpenSTA timing, bounded formal, Icarus/Verilator verify, ngspice) is
fixture-tested in CI-style runs. This file lists what to confirm once, on a
machine that has the tools installed, and where to look if something fails.

## 0. Install

```sh
brew install yosys openroad iverilog verilator ngspice   # macOS; OpenSTA ships with OpenROAD, or build opensta separately and put `sta` on PATH
which yosys sta iverilog vvp verilator ngspice
```

`sta` must be the OpenSTA binary name on PATH (the bridge looks up `yosys`,
`sta`, `iverilog`, `vvp`, `verilator`, `ngspice` by name).

## 1. Automated real-tool tests

```sh
node scripts/test-eda.cjs
```

Expect the final section to run the *real* tools instead of printing
`skip real Yosys/OpenSTA (not on PATH)`:

- Yosys maps the demo Liberty: generic flops >= 8, inferred multipliers >= 1,
  mapped area > 0.
- OpenSTA returns at least one setup path with > 2 points for the counter.

If the real section fails, the printed detail is the bridge error string;
the same run through the bridge stores full logs under `reports` (below).

## 2. Bridge smoke test

```sh
node scripts/wb-bridge.cjs          # loopback on 8765
curl -s http://127.0.0.1:8765/health
```

Expect: `ngspice/iverilog/verilator/yosys/sta/formal` all `true`, plus
`store` counts and `storeDir` (default `$TMPDIR/wb-bridge-store`, override
with `WB_STORE_DIR` or `--storeDir`).

## 3. Studio end-to-end (CPU Design -> RTL & Verification)

1. **Verify SV** (reference core, current program):
   - Lint (Verilator) and Simulation (Icarus) stages pass.
   - Simulation stage shows captured VCD activity (transitions/signals > 0).
   - Replay scrubs the full trace (pages fetched via `/trace`).
2. **Synthesis tab**: select the demo library, keep SDC defaults, run.
   - Generic vs mapped utilization populated; mapped area > 0.
   - Timing summary present (pre-layout), critical path rows clickable.
   - **Activity check**: with "Use VCD activity" checked, the Power row basis
     must read *VCD toggle activity from Icarus simulation*. If it reads
     *OpenSTA default activity*, the VCD did not bind - open the
     `timing.log` report and look for `read_vcd` / `set_power_activity`
     errors. Likely cause: VCD signal names (`tb_rv32i.dut.*`) do not match
     mapped netlist instance names after Yosys flatten/ABC renaming.
3. **Formal tab**: run combined, then per-property.
   - Combined: all five `ifdef FORMAL` assertions PASS at depth 6, or a
     named failure with counterexample steps.
   - Per-property: every property has its own PASS/FAIL (no UNKNOWN unless
     the solver genuinely cannot decide within the bound).
4. **FSM tab**: Analyze FSM on the reference core shows the derived
   pipeline valid-flow fallback (no explicit state register in the core).
   For a graph check, paste a small hand-written FSM (case-driven state
   register) into a working copy and re-run: states, reset target, and
   unreachable detection should appear.
5. **Restart persistence**: restart the bridge (`Ctrl-C`, relaunch), then
   re-open Synthesis without re-verifying - the previous VCD activity id
   must still resolve (Power basis stays VCD), and an old trace id from a
   completed verify must still page via `/trace`.

## 4. Sign-off spot check (optional, ngspice)

```sh
node scripts/ic-signoff-agent.cjs --spec "SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW" --ngspice $(which ngspice)
```

## Known-risk areas to watch

- **Activity binding** (item 3.2): the only path whose names cross a
  tool boundary (Icarus VCD scope names vs ABC-mapped instance names).
  The STA script wraps `read_vcd`/`set_power_activity` in `catch`, so a
  mismatch degrades to default activity instead of failing timing - the
  Power basis label is the tell.
- **Per-property formal runtime**: N SAT runs at depth 6+; watch total
  bridge time on the 5-stage RV32IM core.
- **Demo Liberty mapping**: synthetic delays only - timing numbers from
  the demo library validate plumbing, not silicon.
