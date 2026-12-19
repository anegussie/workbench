# Engineering Workbench

Open `periodic-table.html` with `elements.js`, `studio/` and `workbench/`
beside it. The app works offline. For a portable copy, run
`npm ci && bash build_table.sh` and take `dist/periodic-table-standalone.html`.
The build uses Terser to minify plain scripts. The portable file runs offline
and uses the browser's gzip `DecompressionStream` support
to unpack the element data and stylesheet locally.

The periodic table opens by default. Use the **•••** menu to start on Home
or resume your last workspace. Use **⌘K** or **Ctrl+K** to find a tool,
project, topic or element. The table has its own filter for property queries.
Select a category in the legend to filter the table, then select it again
to clear that category. Press Enter to inspect a single search match.
On wide screens, hover over an element for a preview or use the buttons
above the transition metals to switch property maps.

**Home** collects pinned pages, favorite calculators and recent work.
The sidebar also lists pins and favorites under **Quick access**.
**Projects** lets you search local designs by name, revision or workbench
and open reports or the design sheet. In
**Calculators**, choose a discipline and a calculator, then optionally
select a second one alongside it. **Show all** opens every calculator.

## Named projects

Open **Projects**, enter a name and revision, and choose **Create from
current**. This copies the current PCB, IC, analog, DSP, RF, CPU and
schematic workspaces, calculator inputs, design sheet and custom grades.
The original **Local workspace** remains available from the project picker.
Each browser tab remembers its active project for that session.

- Use **Apply changes** to update a named project's requirements, revision
  or geometry. To keep an earlier revision as a separate working copy,
  change the revision and choose **Create from current**.
- Use **Verification scope** to choose which domains contribute checks.
  Add **Project requirements** with a metric, limit, and verification
  method. OTA gain, unity-gain frequency, phase margin and power can use
  imported PVT results when the log covers the saved sweep with one complete record per corner.
- **Review HTML** exports the design configuration, checks, evidence and
  diagrams as a self-contained report. **Compare with** shows parameter,
  performance, verification and recorded RTL synthesis changes.
- Shared geometry is optional. Length in millimetres feeds the wire
  calculator in metres and heat loss in millimetres. Cross section in
  square millimetres feeds heat loss in square metres. Both become the
  initial dimensions in material studies. Prior results with conflicting
  dimensions carry a **Review geometry** label.
- **Export JSON** downloads a WORKBENCH-2 project. **Import copy** validates
  that format and creates a new project. Use the Projects page for transfers.
  The archive includes saved CPU synthesis and formal verification history.
  The older command palette WORKBENCH-1 archive contains only design data.
  Browser storage has a quota. Keep a JSON backup before clearing it.
- Use the workspace tabs above the page to switch views. Closing a tab
  removes its shortcut and keeps the design. **Workspace** opens the right
  panel with project information, recent calculators and display settings.
  Drag either sidebar divider on a desktop, or focus it and use arrow keys.
  Undo and redo cover completed number edits in calculators, database
  conditions and material studies while their input controls remain mounted.
  Schematic Studio retains its own drawing history.

## Engineering workflows

- **Compare elements.** Select Thermal conductivity from the property map,
  filter for `Fe Ni Cu`, then choose **Compare**. Pick a baseline and set
  **First property** to **Maximize**. The bars compare magnitudes. Percentage
  changes use the absolute baseline as the denominator and kelvin for
  temperatures. Missing and zero baselines have no percentage. Copy view
  link preserves the preset, baseline, objective and comparison filters.
- **Screen candidates.** In **Element database**, choose a discipline or
  search the column list. Add conditions such as conductivity above a
  threshold and density below a limit. Conditions apply together with
  any periodic table filter. Select rows by atomic number and use **Export
  selected** for the visible columns. The table uses source units except
  for temperature. The header menu still exports all original data.
  Copy view link retains the selected columns, conditions, rows and sort.
- **Inspect a grade.** Open **Material database**. Select a grade by name
  or from the property map to calculate thermal resistance. Melting and
  continuous service temperatures have separate columns and rankings.
  Values with an unknown temperature basis are excluded from both rankings.
  Duplicate grades are rejected. Ties, incomplete comparisons and mixed
  strength bases are excluded from the win count. Confirm the
  property, test conditions and grade against a supplier datasheet.
- **Explore a conductor.** Select copper, open **Resistance & sweeps**,
  and select an electrical sweep. The default temperature coefficient
  is zero. Enter a coefficient for the selected material to model linear
  change around 20 °C. Coefficients are specific to the material and
  selected project. The interval reflects length tolerance alone.
  The wire calculator receives the conductor and length and uses its own
  AWG and reference resistivity. Heat loss receives the grade, thickness
  and area. The Academy heat conduction lesson transfers its example.
- **Save work.** Choose a project before saving an element, comparison or
  study. **Save revision** stores the material, sweep axis and inputs
  and records changes from the previous result for the same material and
  quantity. Open **Projects** to review saved references, or **Design sheet**
  to download a text report or CSV. The sheet keeps up to 200 entries.
  Custom grades, layout preferences and project records stay in browser
  storage. Copying the portable file does not transfer these records.

Phones default to List on first use. Choose Grid, Large, Compact or List
to change the layout. On desktops, drag the left edge of Properties or
focus the divider and use the arrow keys. The **•••** menu includes full screen.

## CPU design

Open **CPU Design → Program & Datapath**. Choose single-cycle or five-stage
RV32I or RV32IM, then step through **Load-Use & RAW Hazard Demo**. Select a stage to
inspect its instruction, operands and results. Toggle forwarding to compare
stalls. Editing the source invalidates the previous run. Run advances up to
4096 cycles per click. **Step instruction** runs until the next retirement
or trap. **Run** stops before a matching PC enters EX or after a matching
byte is read or written. Choose **Read**, **Write** or **Both**. Leave the
address fields empty to disable these stops.

### Debug a run

Program, Schematic and Waveforms share the same CPU session and retain up to
4096 cycles for replay. Select **Schematic → Studio** for a full-window view.
**Tools** folds the action bar. Drag the divider above the bottom panel to
resize it, or press **M** to maximize and restore it.

- **Pipeline** gives each fetch its own row, even on repeated loop iterations.
  Select a stage to seek the whole session. Hover over ST for a stall reason
  or the arrows for forwarding details. A cross marks a flushed instruction.
- **Registers** and **Memory** compare the current cycle with the previous
  one. Use **Set B** to fix the comparison cycle. Select a writer to jump
  to its writeback or store. Writers older than the retained history are
  unavailable. Memory shows bytes in increasing address order.
- **Breakpoints** evaluates conditions after each cycle of **Run**.
  Build a condition or type `PC == 0 && ALU.result == 10` to catch the
  first ADDI in **Sum 1..10**. PC here is the EX address. Comparisons use
  unsigned values and `memory[0x100]` reads a word at an aligned byte address.
  **Once** disables the rule after its first hit. Rules last for the session.
- **Waveforms** lets you expand a bus, choose its own radix, find a decimal,
  hexadecimal or binary value, and annotate a cycle with **★ Note**. Notes
  belong to the current capture. **Reference on** shows differing reference
  values for CPU and register signals. Imported VCDs keep their own timebase.
  One exported VCD tick represents one simulated cycle.

In Schematic use **F8** to run, **F9** to toggle the panel, **F10** to step,
**Shift+F10** to move back, **F11** to step an instruction and **Ctrl+G**
to seek a cycle. **B** toggles a PC breakpoint and **W** adds a selected
gate or wire to the waveform panel.

The assembler accepts the 40 RV32I base instructions, x0–x31, labels, signed
decimal or prefixed hexadecimal/binary integers and raw eight-digit hex words.
RV32IM adds MUL, MULH, MULHU, MULHSU, DIV, DIVU, REM and REMU. Choose
**RV32IM · Dot product** to enable the M extension and run a two-element
example. The result is 23 in x10. Use `.mem 512 fffffff9` to initialize the
aligned data word at byte address 512 to −7. The instruction HEX file omits
initial data. Save the assembly or testbench to preserve both memories.
Branch and JAL displacements are relative to the current byte PC. LUI and
AUIPC take unsigned 20-bit fields. Memory operands use offset(xN).
The two ports use combinational reads and synchronous writes with byte enables.
Instruction memory starts at PC 0. The testbench deasserts imem_valid at the
end of the program so the pipeline can drain. Data RAM starts at zero and
holds 4096 bytes. Both ports are little endian.

FENCE retires without extra cycles on this ordered memory interface.
Traps stop the core until reset. The trap output pulses with 1 for illegal
instruction, 2 for ECALL, 3 for EBREAK, 4 for a misaligned instruction
target, 5 for a misaligned data access and 6 for a data address outside RAM.
There is no privileged trap handler. Other ISAs and other pipeline depths
are analytical studies. Dashboard timing, power and benchmark numbers are estimates.

### CPU Schematic

Open **CPU Design → Schematic**. The CPU sheet follows the ISA, pipeline
configuration and program in the CPU workspace. Its simulation has a separate
cursor. The CPU wiring is a fixed template with a replaceable ADD, ADDI and
SUB datapath. **Program** returns to the reference editor.

1. In **Program & Datapath**, select **Load-Use & RAW Hazard Demo**. Choose
   the five-stage forwarded core. In **Schematic**, step through cycle 5
   to inspect the stall and cycle 7 to see x2 forwarded from WB to EX.
2. Double-click the ALU at cycle 7. Sheet 1 shows live operands 12 and 12, with
   result 24. **Test inputs** switches to the sheet's saved stimuli.
3. Click an occupied input pin to disconnect it. Click a right-side output
   pin and then a left-side input pin to connect. Try wiring the minus
   result to both MUX inputs. Return to **CPU** and **Run**.
   The first divergent arithmetic result identifies the PC and instruction.
   Undo both edits to restore the original connections.
4. **Waves** inspects up to 4096 recent cycles and **VCD** exports them.
   **SV** and **Golden TB** on the CPU sheet export the edited
   core and an independent expected trace generated by the reference model.
   Choose **Schematic RTL ↗** to inspect or verify the edited CPU in the RTL editor.

**New sheet** creates a blank circuit. Click or drag a library part onto
the canvas. Select it to change its name, width or initial value. Drag to
move, use **Arrange** for automatic placement, or **Undo** and **Redo**.
Each input has a single driver. A bus carries 1–32 bits. Slice selects bits
from a low index and Join concatenates high and low buses. Arithmetic wraps
to the output width. Less and right shift use unsigned operands.

The digital engine uses two-state values and a shared rising edge. **Clock ↑**
updates all registers and counters together and writes enabled RAM words.
RAM has 16 words, a four-bit address and asynchronous reads. Reset clears
stored state. Input edits preserve state. Structural changes restart simulation.
The sheet testbench replays input vectors recorded since reset.

Sheets with exactly one Output can be placed as reusable components inside
other sheets. **Accumulator** instantiates **AddSub**. A CPU arithmetic
replacement must keep sheet ID 1, combinational 32-bit inputs `a` and `b`,
one-bit `sub` and 32-bit output `sum`. The checker rejects floating inputs,
width errors, duplicate signal names, recursion and combinational loops.
It treats nested sheet inputs as dependencies, so keep feedback registers
in the containing sheet.

**Save sheets** stores the digital library in this browser. **Export JSON**
and **Import** transfer the library. The program and processor settings are
separate. To verify an exported library against a particular program, use
the matching ISA and pipeline flags with the CPU CLI.

```sh
node scripts/cpu-cli.cjs --schematic cpu-sheets.json --sample dot --out cpu-drawing --verify
iverilog -g2012 -o cpu.vvp rv32i_core.sv tb_rv32i.sv && vvp cpu.vvp
iverilog -g2012 -o accumulator.vvp sheet_2.sv tb_sheet.sv && vvp accumulator.vvp
```

### Design Explorer

Compare the same program on single-cycle, five-stage interlocked and four
forwarded designs. The latter use fall-through, backward-taken, two-bit BHT
or GShare prediction. The two dynamic predictors have 64 counters initialized
weakly not taken. GShare uses six history bits. Each candidate must match
the reference PC sequence, trap, registers and RAM. Comparison runs have a
32768-cycle core limit. CLI simulation and testbench generation allow 4096.

The explorer adds non-overlapping memory waits to each core's simulated
cycles. It replays committed instruction and data addresses through separate
cold L1 caches. Misses allocate a line. A dirty eviction writes back a line.
Each line transfer costs the first-word delay plus one cycle per remaining
bus beat. With zero cache capacity, each access costs the first-word delay.
The model excludes wrong-path fetches and final dirty-line draining.
Select LRU or FIFO and adjust line size, bus width, associativity and delay.
Time assumes a common target clock. The area and energy columns use the
dashboard's analytical model. **Save comparison** includes the program and
settings. The debugger and RTL use fall-through fetch and ideal memory ports.

### Local C and ELF programs

The browser stays offline. Compile locally with Zig on PATH (tested with
0.14.1), then select RV32IM in **PPA & Timing** and use **Load ELF** in
the debugger to open `cpu-c/program.elf`. The example returns 7 in x10.

```sh
node scripts/cpu-cli.cjs --c examples/cpu-dot.c --isa RV32IM --out cpu-c --compare
node scripts/cpu-cli.cjs --elf cpu-c/program.elf --isa RV32IM --out cpu-check --verify --unicorn
```

The supplied startup code sets sp to 4096, calls `int main(void)` and jumps
to the end of the image on return. The freestanding build has 2 KiB of code,
data beginning at 0x800, and at least 512 bytes reserved for the initial
stack. It links no C runtime. The loader accepts static little-endian RV32
ELF executables with entry 0 and flags 0. Executable LOAD segments go to
instruction memory (16 KiB), other LOAD segments to data memory (4 KiB).
The page accepts files up to 4 MiB. Select the ISA used to compile the file.

### Hardware and verification

Under **PPA & Timing**, choose a native, ripple or parallel-prefix adder,
native or staged shifter and, for RV32IM, native or array multiplier. All
operate combinationally, including division. Synthesis may optimize these
structures. The exported top-level module remains `rv32i_core` for both ISAs.

Open **CPU Design → RTL & Verification**. Choose **Reference core** for the
generated processor or **Schematic CPU** for the current edited execution
units. **Create working copy** makes the core editable. **Compare** shows
changed lines against the generator output at the time of the copy. Edits
stay in the working copy and leave the schematic and CPU simulator intact.
Use the file selector to inspect or download the active core, generated
testbench, assembly, hex image and constraints.

Editing, comparing and exporting work offline. For local simulation put
Icarus Verilog (`iverilog` and `vvp`) and Verilator on PATH and start
`node scripts/wb-bridge.cjs`. Simulate only trusted RTL. The bridge runs
local tools on the host and listens on loopback port 8765.

1. Choose **Verify SV** or press Ctrl/Command+Enter in the editor to run the
   current program. To reproduce a problem, use **Save current program as
   test**. Check the desired programs and choose **Run suite**. All cases
   use one snapshot of the selected RTL. Unavailable tools and incompatible
   test ISAs have separate skipped states.
2. Open **Problems** to jump to the reported line and column in the design
   or testbench. After edits, a diagnostic opens the recorded source read-only.
   **Back to active file** returns to your current work.
3. Select a test and choose **Replay** to compare actual Icarus outputs
   with expected register, store and trap values in hex. A dash marks an
   unchecked value. The bridge retains the final 16,000 characters of each
   stage log, so long runs show only the most recent samples. Compiler
   failures have no simulation trace. **Rerun snapshot** resubmits the
   original RTL and testbench pair.
4. **Coverage** counts instruction types in the golden traces of passing
   simulations. The testbench also checks x0, PC alignment and simultaneous
   retirement and trap. Code coverage and formal proof are separate analyses.
5. The project keeps the working copy, named programs and up to 30 run
   summaries. **Evidence** downloads the latest batch including the code,
   testbenches, expected values, tool logs, hashes and recorded bus samples.
   Download it before the next run or reload to retain full results.

### Headless verification

The headless commands use the same source files as the browser.
Use a new output directory per run.

```sh
node scripts/cpu-cli.cjs --sample hazard --stages 5 --no-forwarding
node scripts/cpu-cli.cjs --sample dot --adder prefix --shifter staged --multiplier array --compare
node scripts/cpu-cli.cjs --file program.s --out cpu-build --verify --formal --synth
node scripts/test-cpu.cjs
```

Node alone runs the simulator and compares architectural state against the
single-cycle model. Both models share the same decoder and execution rules.
With `--out`, inspect `report.json`, the assembly, word image, RTL, testbench,
SDC and, for SKY130 or GF180, LibreLane configuration.

- `--verify` requires Icarus Verilog and vvp. Compare `rtl.vcd` with
  `simulation.vcd` using cycle numbers. The RTL trace includes reset.
- `--unicorn` requires Python 3 with the Unicorn package. It checks the
  retired PC trace, all registers and non-code RAM using an independent
  emulator. Use trap-free workloads with disjoint code and data such as
  the dot product. The sum and hazard demos write data over address zero
  and require the workbench's separate address spaces.
- `--formal` uses Yosys SAT for six time steps including reset with arbitrary
  instruction and data inputs. Assertions check x0, PC alignment, mutually
  exclusive retirement and traps, and valid store addresses and opcodes.
  This bounded check does not establish ISA compliance.
- `--synth` uses Yosys to generate a generic netlist, cell count and longest
  combinational path in logic levels. No physical clock frequency is implied.
- `--liberty path/to/corner.lib` additionally requests technology mapping
  and pre-layout timing with Yosys and OpenSTA (`sta`). Provide the intended
  process corner and set `--node` and `--mhz`. Inspect `mapping.log` and
  `timing.log`. The temporary library copy is removed after the run.

## GPU design

Open **GPU Design**. Set the process, compute units, lanes per CU, target
clock, memory, channels and kernel in the bar at the top. **More** holds the
resident warps, register file, shared memory, L2 and matrix units. Start from
**Teaching GPU**, **Edge GPU**, **Mobile GPU** or **Server GPU**; a preset
keeps your limits.

- **PPA & Roofline** judges throughput, power and area against your limits,
  says why a limit misses and what to change, and plots every kernel on the
  roofline. Leave a limit empty to skip it.
- **Size buck converter** and **Create PCB load rail** on PPA & Roofline send
  the core voltage and current to Board Analog and PCB Design. DRAM transfers
  are left out, because they draw from the memory supply. The GPU and CPU keep
  separate PCB rails; the regulator is sized for the chip that sent last.
- **Design Search** looks for GPUs that meet the limits: the most throughput,
  the lowest power, the smallest die and the best efficiency. Choose what it
  may change, then **Use** a design or go back to the one before the search.
  If nothing meets every limit it shows the closest design and what it misses.
  Designs are judged on simulated throughput. The search is not exhaustive.
- **Kernels** compares the seven kernels on this GPU. **Use** switches the
  kernel the limits judge.
- **Occupancy** sets the launch (threads, registers and shared memory per
  block), names what limits blocks per CU and offers the change that adds one.
- **Warp Scheduler** runs one CU cycle by cycle with greedy-then-oldest or
  round-robin scheduling. It splits idle issue slots into waiting on a result,
  a global load or a barrier, and measures issue slots used against resident
  warps next to the estimate.
- **Memory** shows bandwidth, latency, energy and area of each level and the
  kernel's traffic.
- **Review** lists what is still open. The clock passes when the synthesized
  lane meets the target; on a process without a cell library it stays open
  until you accept it with the result of your own flow.

**Lane RTL (.sv)** on PPA & Roofline downloads one lane: the operand collector
and an FP32 fused multiply-add with 4 or 6 pipeline stages (**FMA stages**).
Six stages clock faster and take two more cycles per result. On SKY130 and
GF180 the clock is that lane synthesized with Yosys and timed with OpenSTA at
the typical corner, before placement. The schedulers, the crossbar between
lanes and the wiring are not synthesized. Other processes take the stage depth
measured on SKY130. Area and power are estimates from the process profile. The
power of a lane's gates is fitted to its netlist running random operands, with no
clock gating;
throughput labeled **Measured** is the warp scheduler's cycle simulation of
one CU scaled to all of them. It leaves out bank conflicts, the instruction
cache and caches other than the L2.

```sh
node scripts/test-gpu.cjs /tmp/gpu             # with a folder: also run the lane RTL in Icarus, bit for bit against an exact FMA
node scripts/gpu-calibrate.cjs --out /tmp/gpu-cal   # synthesize the lane again (--update saves the results)
```

## AI assistant and agents

The app never contacts a model by itself. To ask one about the open design:

1. Start a model server on this computer with an OpenAI-compatible address.
   The default is `http://127.0.0.1:1235/v1/chat/completions`.
2. Run `node scripts/wb-bridge.cjs`.
3. Select **Assistant** at the top of the app, open **Model on this computer**
   and choose **Check**. Then ask about the open amplifier,
   CPU, GPU or board analog design.

The panel shows each tool the model ran and whether its numbers are an
estimate or a simulation. A proposed design can be previewed, applied and
undone. Nothing changes until you apply it. The bridge accepts only pages and
model servers on this computer.

**Room for the answer.** A local model gets only the tools your question is about,
plus those for the open design, and can fetch the others itself. This leaves more
of its context for the conversation.

**When a request is unclear.** A request that gives two values for one thing,
such as Miller and folded, or 2 pF and 5 pF, is not sized. The assistant asks
which one you want. If you leave out a limit such as noise or swing, the tools
use a default and list it under `assumed`. Check those values before you use
the sizes. The description box in **IC Design** uses the first of two values
and says **Given twice, so check which you meant**.

**Other agents.** Claude Code, Codex, Cursor, opencode and Pi can use the same
tools through `scripts/ic-mcp.cjs`. See `AGENTS.md` for the setup, the tools and
the rules for reporting their numbers.

**Testing a model.** `scripts/llm-eval.cjs` asks 68 questions and checks the
answers against the tools. Add `--per-kind 2` for a 16-question sample and
`--replies` to save each answer. Read the failed answers before trusting a
score, because the scorer can misjudge wording.

```sh
node scripts/llm-eval.cjs --dry-run                              # no model needed
node scripts/llm-eval.cjs --with-tools --per-kind 2 --replies    # the local model on port 1235
node scripts/llm-eval.cjs --claude --per-kind 2 --replies        # Claude Code: sends the questions to Anthropic
```

## Engineering Academy

Choose **Academy** or append `#t=learn` to the page URL. The 80 lessons
cover semiconductors, IC design, DSP, analog, PCB, RF, power and materials.
Use the track selector or search across lessons, the 50 illustrated entries
in **Symbol Atlas**, and the 104 entries in **Notation & Units**.

For example, search for **propagation delay** in the Symbol Atlas and choose
**Try the example**. Vary the trace length to see its effect on flight time.
Open **Delay & matching** to work with the board model. Returning to Academy
in the same session restores the lesson and slider values. The last lesson
and successful quick checks are saved in local browser storage when available.

## Layout

| Path | Role |
|---|---|
| `periodic-table.html` | Main app, navigation, styles and engineering workspaces. |
| `workbench/` | Project storage, workspace layout, material studies and library, comparisons and column selection. |
| `studio/` | Circuit topology, shared solver, interactive drawing, scope and editor. |
| `elements.js` | Element data (generated - do not hand-edit). |
| `gen_data.py` | Data generator: `data/*.json` -> `elements.js`. |
| `data/` | Source JSON (Wikipedia infoboxes, Bowserinator table, curated notes). |
| `build_table.sh` | Bundles the element data, styles and all local scripts into the standalone HTML. |
| `test-table.cjs` | Regression suite (Playwright + Chrome). |
| `test_gen_data.py` | Offline tests for the data pipeline: redirect stubs, thermal rules. |
| `check.sh` | Build + test in one command, or one part of it (`ai`, `models`, `browser 2/4`). |
| `scripts/tools.cjs` | The tools every AI agent uses: names, arguments and handlers. |
| `scripts/llm-eval.cjs` | Scores a model's answers against the tools. |
| `scripts/assistant.cjs` | The agent behind the app's Assistant panel. |
| `scripts/ci-run.cjs` | Runs a command in CI and puts its failed checks on the run page. |
| `scripts/probe-calc.cjs` | Headless smoke probe for the calculators. |
| `archive/` | One-off audit/QA scripts and artifacts from earlier sessions. |

Other projects (GDT assembly, 8-bit adder, PLL design) share this directory
but are unrelated; their files are at the root and in `REVIEW.md` / `todo.md`.

## Commands

```sh
sh check.sh                    # build bundle + generator tests + full suite
sh check.sh browser 2/4        # one part, as the parallel CI jobs run it (also: ai, models)
node test-table.cjs            # regression suite only (source file)
TEST_SHOTS=tmp/shots node test-table.cjs   # ...and save a screenshot at each failed check
node test-table.cjs --bundle   # ...and re-check the built bundle in a browser
bash build_table.sh            # rebuild dist/periodic-table-standalone.html
python3 test_gen_data.py       # data pipeline tests (no network needed)
node scripts/probe-calc.cjs    # calculator smoke probe
```

## Data pipeline

`data/*.json` -> `python3 gen_data.py` -> `elements.js` -> `bash build_table.sh`
-> `dist/periodic-table-standalone.html`. Never hand-edit `elements.js`; the
frozen reference values in `test-table.cjs` (`data integrity` suite) catch
accidental changes.

Infobox pages are cached in `data/` and fetched with `redirects=1`, since the
API returns only `#REDIRECT` for an alias page - those stubs carry no fields at
all, so a cached stub is refetched rather than trusted. Where the 2013 seed
table in `archive/` disagrees with the infobox (arsenic's "melting point" is
CRC's 817 C typed as kelvin; caesium's boiling point is 1643 K against the
infobox's 944 K), `SEED_CORRECTIONS` in `gen_data.py` pins the checked value,
and every thermal number still inherited from the seed table is listed at the
end of a run so it can be audited. Those numbers carry an `est` flag in the
generated data so the UI says "estimate" instead of presenting them as measured
(only astatine and francium still need it - their infoboxes give no melting or
boiling point at all).

## Schematic Studio

Open **Schematic Studio** from the sidebar, or choose **Copy to Studio**
in Circuit Lab to preserve the edited component values in a new project.
Projects, probes and instrument settings save locally in the current browser.
Use **Duplicate** before changing a design you want to keep. Undo history
and the pinned plot last for the editing session. CSV exports measurements.

### Design to a target

1. Choose **Generate circuit** → **RC low-pass** → **Create project**.
   The starting values are 1 kΩ and 100 nF. **Targets** compares the
   solved cutoff of about 1.592 kHz with a 1.5–1.7 kHz range. Select a
   measurement to locate its component. Edit either bound or add checks
   for DC voltage, branch current, dissipation, AC magnitude or step droop.
2. In **Tolerances**, choose **Run study**. R1 at ±1% and C1 at ±10%
   pass nominally but miss the cutoff range at all four endpoints.
   Choose **Set C1 to ±5%** and rerun to check the narrower range.
   Modify individual percentages and ppm/°C under **Design variation**.
3. Set R1 to `1.2k` and press Enter. **Diagnostics** explains the low
   cutoff. In **Optimize**, lock any fixed parts and search nearby E24
   values. Review the predicted margins before applying a candidate.
   **Undo** restores all edited values together. Rerun the tolerance
   study after changing the design.

The ten templates provide starting values and show the assumptions used
to size them. The LED has a constant forward drop. The LDO and differential
termination templates use equivalent networks that exclude regulator loop
dynamics and transmission-line reflections.

The study varies each component's main value independently and uniformly.
One shared uniform temperature per trial scales those values using the
entered coefficients relative to 25 °C. Unsolved trials count as failures.
The same seed reproduces a run with unchanged inputs. Studio checks all
endpoint combinations for up to eight toleranced parts and samples 128
patterns for larger designs. Interior extremes can be missed. Estimated
yield describes this model only. Optimization compares nominal target
violations and DC ratings first, then target centering or resistor loss.
It searches single changes and selected pairs. Use the scope to review
transients and confirm behavior against device data and bench measurements.

### Try the diode limiter

1. Select V1 and compare its DC bias with its time-domain sine settings.
   The generator uses offset and peak amplitude. For an arbitrary waveform,
   enter a comma-separated period of normalized samples between −1 and 1.
2. Compare IN and OUT. Click CH3 and select a wire, or choose I(D1) to
   display diode current on the right axis. Choose **Rising** to align
   time zero to the first upward crossing on the selected channel.
3. Click the graph for cursor A and Shift-click for cursor B. The scope
   reports the difference, peak-to-peak range and time-weighted RMS.
4. Pin the baseline, change R1 and compare the trace with the dashed
   original. Change to **AC sweep** for small-signal magnitude and phase
   around the DC bias. **Parameter sweep** recomputes the DC operating
   point for each value of the selected component.

### Draw a circuit

Choose **New** and drag parts onto the grid. Click two terminal circles
to wire them. Click the empty grid between terminals for bends. For a
branch, start at a terminal and finish on an existing wire. Wire crossings
alone do not connect. Junctions with the same label share a net. Each
ground symbol connects to the same reference. Use **R** to rotate, **Esc**
to cancel, and **Delete** to remove the selected part or wire.

Shift-click parts or use **Select** and drag a rectangle. Drag the group
to move it. **Copy** and **Paste** preserve internal wires and give copied
net labels unique names. **Mirror** flips the selected symbols. With the
canvas focused, Ctrl or Cmd with A, C, V and D selects all, copies, pastes
and duplicates. Drag between pins to connect them directly.

Enter SI values or use engineering suffixes such as `4.7k`, `100n`,
`2.2u`, `10m` or `1M`. Lowercase m means milli and uppercase M means mega.
Set voltage, current and power limits under
**Ratings**. Zero disables that limit. Select an issue to inspect the part.
Device current and power refer to the main output branch. The diode and
NPN models assume room temperature. The NMOS model uses a square law and
the op amp has finite gain and a smooth output limit. These models exclude
device capacitances and self-heating. Transients compare a full backward
Euler step with two half steps to control voltage error. Try a tighter
tolerance and shorter window when evaluating fast transitions.

## Circuit lab

Open **Schematics → Circuit lab** from PCB Design, IC Design, Analog, DSP
Design or Antenna. Choose a circuit to copy its starting values from the
corresponding workspace. Lab edits apply to that session. Switching circuits,
leaving the lab or choosing **Reload values** discards those edits.

For a quick example, select **Reference · loaded divider** and choose **DC
operating point**. A 5 V source and two 1 kΩ resistors give 2.5 V at OUT.
Select R2 and change its value to 2 kΩ. OUT rises to 3.333 V. Set a 1 mA
current limit by entering 0.001 A to reveal an overcurrent. Try **Lift pin**
and **Reconnect pin** to see how an open connection affects the analysis.

- Select a wire or junction to probe voltage. Choose a second net as the
  reference. Select a component for its terminal voltage, branch current and
  absorbed power. Current is positive from pin A to B.
- **DC flow** animates the solved bias currents. **Trace lines** on the
  reference drawing is a visual aid with no electrical interpretation.
- **AC sweep** uses a unit source on a logarithmic frequency axis. For a
  driven load, the net response reports impedance as −ΔV/ΔI. Read phase
  at the cursor or export the samples as CSV.
- **Step response** starts at equilibrium and uses 800 backward Euler steps.
  Decrease the time window to resolve fast changes. Ratings are checked
  against DC and sampled transient values. A zero rating disables that check.
- **Test voltage source V2** applies an ideal supply to the chosen net.
  Disconnect it in the DC controls to remove it from all analyses.

The lab solves the displayed linear circuit. The eleven models include
individual stages and lumped equivalents. The model note identifies the
assumptions and omitted behavior. A circuit that solves can still exceed
device limits or require a more detailed transistor or transmission line model.

## PCB Design

Open **PCB Design** in the sidebar to size traces and vias, solve for impedance,
check skew, budget rail power and sweep a decoupling network. The six tools
share an editable board setup. See the [PCB guide](PCB.md) for a worked
example, model limits and instructions for saving a design.

## Engineering calculators and verdicts

The tools tab carries 91 cards: 89 calculator panels that compute an answer, plus the
design sheet and a constants reference. They take 293 numeric inputs and 114 selectors,
backed by 410 keys in the `tools` state object.

Twenty of the calculators do more than print a number: each grades the result against
a named limit (PASS / marginal / FAIL), says where that limit comes from, and runs the
algebra backwards where the design has a size to solve for. Fifteen are there at load -
beam bending, column buckling, pressure vessel wall, bolt preload, wire ampacity,
conductor voltage drop, fault current and interrupting rating, fuse sizing, PCB trace,
current sense shunt, MOSFET loss, transformer core, I2C pull-up, LED series resistor and
battery discharge rate - and smoothing capacitor ripple joins them once the panel is in
check mode, since sizing mode has no verdict to register.

Any verdict can be pushed into a design sheet (`ptDesignSheet` in localStorage, alongside
the saved filters) holding title, timestamp, verdict, inputs and reasoning, then exported
as CSV or cleared row by row. Captures are explicit rather than automatic, so typing in
a field does not pile up rows, and an identical re-capture is skipped.

Limits are always sourced: a code clause, a textbook rule, or a derived physical quantity.
The fuse melting I²t, for instance, comes from the adiabatic integral for a copper
element at 600 A/mm² rather than a datasheet figure, and the panel says so in as many
words. Where the app cannot know a limit it refuses rather than guesses.

## Conventions

- US customary display is dual-unit only when `state.units === 'US'`.
- Physical-dimension inputs go through `dim()` (range guard) and every
  computed result has an `isFinite` backstop before rendering.
- Hash state (`#t=...&q=...&sel=Z`) is the share/link mechanism; writes are
  batched, `commitHash()` flushes when the URL is needed immediately.

## Copyright

Copyright (c) 2026 12995573 Canada Inc. All Rights Reserved.
See [LICENSE](LICENSE), which also lists the third-party data this notice does not cover.
