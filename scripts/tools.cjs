// The AI tool list shared by the MCP server and the local agent: one name, description, argument schema and handler each.
// Arguments are checked before a tool runs, so a misspelled or missing one is an error and never a silent default.
'use strict';

const { runCommand } = require('./ic-cli.cjs');
const { closedLoopDesign } = require('./ic-agent.cjs');
const { runPvtSignoffAgent } = require('./ic-signoff-agent.cjs');
const { selectTopology } = require('./ic-review.cjs');
const { diagnoseHardwareLog } = require('./diagnose.cjs');
const { synthesizeCircuit } = require('./studio-ai.cjs');
const { codesignSystem } = require('./sys-agent.cjs');
const { withEvidence } = require('./evidence.cjs');
const { cpu } = require('./cpu-cli.cjs');
const cpuTools = require('./cpu-tools.cjs');
const gpuTools = require('./gpu-tools.cjs');
const analog = require('./analog-tools.cjs');

const str = (description, values) => ({ type: 'string', description, ...(values ? { enum: values } : {}) });
const num = (description, min = 0) => ({ type: 'number', description, minimum: min });
const bool = description => ({ type: 'boolean', description });
const obj = (properties, required = []) => ({ type: 'object', properties, ...(required.length ? { required } : {}), additionalProperties: false });

const OTA_UNITS = { itail: 'µA', i2: 'µA', w1: 'µm', l1: 'µm', w2: 'µm', l2: 'µm', cl: 'pF', cc: 'pF', rz: 'kΩ', targetGbw: 'MHz', targetPm: 'deg', targetGain: 'dB',
  targetPower: 'µW', targetOffset: 'mV, 3 sigma', targetNoise: 'µVrms', targetHead: 'V, saturation headroom', targetSwing: 'V, output swing', targetCm: 'V, input common-mode range', targetPsrr: 'dB, low-frequency supply rejection', targetCmrr: 'dB, low-frequency common-mode rejection' };
const ota = { ...obj({ topo: str('Topology', ['miller', 'folded', 'telescopic']),
  ...Object.fromEntries(Object.entries(OTA_UNITS).map(([k, unit]) => [k, num(unit)])), parasitics: bool('Include estimated layout parasitics') }), description: 'Sizes and limits that override the spec' };
const design = {
  node: str('Process: sky130, gf180, n65 or n28'),
  spec: str('Amplifier requirements in words: process, topology, gain dB, bandwidth MHz, phase margin deg, load pF, power uW, offset mV, noise uVrms, output swing V, input range V, PSRR dB and CMRR dB (both at low frequency only), temperature range. Example: "SKY130 Folded OTA 60 dB 40 MHz 60 deg 2 pF 500 uW 8 mV offset 1 V swing 0.7 V input range"'),
  allowUnread: bool('Run even though part of the spec was not understood. Set it only after telling the user which requirements will not be checked.')
};
const ngspice = str('Path to ngspice when it is not on PATH');
const maxIter = num('Most sizing rounds', 1);
const SPECS = 'gain, bandwidth, phase margin, power, saturation headroom, output swing, input common-mode range, PSRR and CMRR';

// The CPU core, as on the CPU dashboard. Values left out take the dashboard defaults (SKY130, RV32I, 5 stages, forwarding).
// The GPU, as on the GPU page. Values left out take the preset's (default: the Edge GPU, 28 nm, 8 CUs, LPDDR5).
const gpuArgs = {
  preset: str('Start from an example GPU: tiny is the Teaching GPU, edge the Edge GPU, mobile the Mobile GPU, server the Server GPU', Object.keys(gpuTools.gpu.gpuPresets)),
  node: str('Process', Object.keys(gpuTools.gpu.gpuNodes)),
  cus: num('Compute units', 1), lanes: { type: 'number', enum: [...gpuTools.gpu.gpuLaneChoices], description: 'SIMD lanes per compute unit' },
  maxWarps: num('Warps a compute unit keeps resident, 4 to 64', 4), regKb: num('Register file per CU, KB', 8), smemKb: num('Shared memory per CU, KB'),
  l2Kb: num('L2 cache, KB'), mem: str('DRAM type', Object.keys(gpuTools.gpu.gpuMems)), channels: num('DRAM channels, or HBM3 stacks', 1),
  targetMhz: num('Target clock, MHz', 1),
  fmaDepth: { type: 'number', enum: [...gpuTools.gpu.gpuFmaDepths], description: 'FMA pipeline stages: more stages clock faster and take more cycles per result. RTL and synthesis on SKY130 and GF180 exist for both' },
  matrix: bool('Add matrix units (4 x 64 FP16 FMAs per CU)'),
  kernel: str('Workload: ' + Object.entries(gpuTools.gpu.gpuKernels).map(([k, x]) => k + ' (' + x.name + ')').join(', '), Object.keys(gpuTools.gpu.gpuKernels)),
  launch: { ...obj({ threads: num('Threads per block, a multiple of 32 up to 1024', 32), regs: num('Registers per thread, 16 to 255', 16), smem: num('Shared memory per block, bytes') }), description: 'Launch of the kernel, overriding its default' },
  limits: { ...obj({ gflops: num('Least throughput, GFLOP/s'), powerW: num('Most power, W'), areaMm2: num('Most die area, mm²') }), description: 'Limits to check' },
  policy: str('Warp scheduler: greedy then oldest, or round robin', ['gto', 'lrr'])
};

// The board analog design, block by block, as on the Analog page. Values left out take the page's defaults.
const analogArgs = {
  block: str('Answer about this block only, with its settings and results: budget (op-amp error and noise), filter, tia (photodiode amplifier), inamp, smps (buck or boost converter), adc (SAR driver), chain. Left out: every check', analog.BLOCKS),
  preset: str('Start from an example: sensor (16-bit front end, the default) or photodiode (10 MHz receiver)', ['sensor', 'photodiode']),
  ...Object.fromEntries(Object.entries(analog.FIELDS).map(([b, fields]) => [b, obj(Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, analog.isChoice(f) ? str(f[0], f[1]) : num(analog.nameOf(f), f[2])])))])),
  stages: str('Signal chain in order, such as source,inamp,filter,adc. Stages: ' + analog.STAGES.join(', '))
};

const core = {
  node: str('Process', Object.keys(cpu.cpuNodes)),
  isa: str('Instruction set. RTL, simulation and synthesis exist for RV32I and RV32IM; the others are estimates only', Object.keys(cpu.cpuIsas)),
  stages: { type: 'number', enum: [1, 3, 5, 7], description: 'Pipeline stages. RTL, simulation and synthesis exist for 1 and 5' },
  forwarding: bool('Forward results between pipeline stages (5 stages)'),
  bpred: str('Branch predictor: fall-through, static backward-taken or a 2-bit table', ['none', 'static', 'bht2']),
  targetMhz: num('Target clock, MHz', 1),
  icacheKb: num('Instruction cache, KB (0 for none)'), dcacheKb: num('Data cache, KB (0 for none)'),
  ways: { type: 'number', enum: [1, 2, 4, 8], description: 'Cache ways' }, lineBytes: { type: 'number', enum: [16, 32, 64], description: 'Cache line, bytes' },
  missPenalty: num('Cycles to the first word of a missed line'),
  ...Object.fromEntries(Object.entries(cpu.cpuUnitChoices).map(([k, v]) => [k, str({ adder: 'Adder', shifter: 'Shifter',
    multiplier: 'RV32IM multiplier: native (one cycle, synthesis chooses), array (one cycle) or twocycle (holds execute one cycle per multiply)', replacement: 'Cache replacement' }[k], v)]))
};

const TOOLS = [
  ['evaluate_ota', 'Estimate OTA gain, bandwidth, phase margin, slew rate, power, offset, noise, output swing, input common-mode range, PSRR and CMRR at the nominal corner.',
    obj({ ...design, ota }), a => runCommand('evaluate', a)],
  ['run_pvt_45', `Estimate ${SPECS} over 45 PVT corners (5 processes x 3 supplies x 3 temperatures). Returns worst-case margins, with offset at the nominal corner, and suggested fixes.`,
    obj({ ...design, ota }), a => runCommand('pvt', a)],
  ['optimize_ota', `Size an OTA so the estimates meet ${SPECS} and noise over 45 PVT corners, plus nominal offset. Returns sizes, margins and a power against bandwidth front. gap is 0 only when every limit is met.`,
    obj({ ...design, ota }), a => runCommand('optimize', a)],
  ['explain_design', 'Explain why a sized OTA misses its limits: for each one, the worst corner and the cause (stage gains, the poles that cost phase margin, the transistor short of headroom, offset and noise sources). Then a chain of single changes, each checked over 45 corners, and what it still leaves missed. Pass the sizes in ota.',
    obj({ ...design, ota }), a => runCommand('explain', a)],
  ['run_monte_carlo', 'Estimate OTA yield with process spread and device mismatch.',
    obj({ ...design, ota, trials: num('Number of trials', 10) }), a => runCommand('mc', a)],
  ['export_spice', 'Export a runnable ngspice deck, an Xschem schematic or a Magic layout script.',
    obj({ ...design, ota, circuit: str('What to export. ota is the open-loop deck, stb measures stability, swing and input range, pvt sweeps 45 corners. magic is the SKY130 matched-pair layout script (DRC, extraction), pair-schematic its schematic, lvs the Netgen script comparing them, and post-layout the foundry stability deck with the extracted pair', ['ota', 'stb', 'step', 'pvt', 'pdk', 'xschem', 'magic', 'pair-schematic', 'lvs', 'post-layout', 'pair', 'mos', 'mirror', 'wire']), pdk: bool('Use foundry device names in an Xschem export') }),
    a => runCommand('spice', a)],
  ['parse_simulator_output', 'Read an ngspice trace, .op log or 45-corner PVT log, an OpenSTA timing report, Magic parasitics or a SPICE .model card.',
    obj({ kind: str('Kind of text', ['trace', 'op', 'pvt', 'sta', 'parasitics', 'model']), text: str('The full text') }, ['kind', 'text']), a => runCommand('parse-' + a.kind, a)],
  ['closed_loop_simulate_and_size', 'Size an OTA and check it with ngspice stability and step runs at the nominal corner, resizing after a miss. Falls back to estimates when ngspice is missing.',
    obj({ ...design, ota, ngspice, maxIter }), closedLoopDesign],
  ['run_ngspice_pvt_signoff', `Size an OTA and check ${SPECS} with ngspice over PVT corners, resizing after a miss. Runs 5 corners unless sweep is full, which runs all 45.`,
    obj({ ...design, ngspice, maxIter, sweep: str('full runs all 45 corners', ['fast', 'full']) }), runPvtSignoffAgent],
  ['select_topology', 'Compare Miller and folded-cascode OTAs over 45 PVT corners for one spec, with a telescopic headroom check. For a user who left the topology open or asked for a comparison. If they named two topologies for one amplifier, show both and ask which they want.',
    obj({ node: design.node, spec: design.spec, allowUnread: design.allowUnread }), selectTopology],
  ['lookup_element', 'Look up physical, thermal, electrical and mechanical properties of an element.',
    obj({ symbol: str('Symbol, name or atomic number') }, ['symbol']), a => runCommand('element', a)],
  ['silicon_and_interconnects', 'Compute silicon bandgap, mobility, junction and threshold values, and thin-film Cu, Al, Co and Ru interconnect resistance.',
    obj({ node: design.node, fab: { type: 'object', description: 'Fabrication values such as film thickness and liner, by field name' } }), a => runCommand('silicon', a)],
  ['pcb_microstrip_z0', 'Calculate microstrip characteristic impedance and effective permittivity.',
    obj({ w: num('Trace width, mm'), h: num('Dielectric height, mm'), t: num('Copper thickness, mm'), er: num('Relative permittivity', 1) }), a => runCommand('pcb-z0', a)],
  ['rf_patch_antenna', 'Calculate microstrip patch antenna width, length and effective permittivity.',
    obj({ fGhz: num('Frequency, GHz'), er: num('Relative permittivity', 1), hMm: num('Substrate height, mm') }), a => runCommand('rf-patch', a)],
  ['diagnose_hardware_log', 'Find the cause of an ngspice error, an OpenSTA timing violation or a Touchstone S11 mismatch, with fixes.',
    obj({ kind: str('Kind of log', ['ngspice', 'sta', 'touchstone']), text: str('The full text') }, ['kind', 'text']), diagnoseHardwareLog],
  ['synthesize_circuit', 'Build a Schematic Studio circuit (RC or Sallen-Key filter, LDO, mirror, 5T or Miller OTA), check and solve it, and export SPICE and KiCad. notChecked lists requirements it did not use.',
    obj({ spec: str('The circuit in words') }, ['spec']), a => synthesizeCircuit(a.spec)],
  ['codesign_system', 'Co-design an amplifier, ADC, anti-alias filter, PCB trace and patch antenna. assumed lists every value the spec left out.',
    obj({ spec: str('The system in words') }, ['spec']), a => codesignSystem(a.spec)],
  ['evaluate_cpu', 'RISC-V core clock (fmax, slack against the target, critical stage), CPI estimate, MIPS, CoreMark/MHz, area and power. Clock and area are Yosys + OpenSTA results before placement when this exact core was synthesized, otherwise estimates; CPI and power are always estimates.',
    obj(core), a => cpuTools.evaluateCpu(a)],
  ['simulate_cpu_program', 'Run a program on the RV32I or RV32IM pipeline simulator (1 or 5 stages) with its branch predictor and caches, and measure CPI split by cause: pipeline fill and branch flushes, data hazards, divides, multiplies and cache waits. Leave out every setting the user did not give, caches and clock included: the values of the workbench then apply, and any you fill in are yours, not defaults. Each commit is checked against a single-cycle reference.',
    obj({ ...core, program: str('A sample program: ' + Object.entries(cpu.cpuSimPrograms).map(([k, p]) => k + ' (' + p.name + ')').join(', ')), asm: str('Your own RISC-V assembly instead of a sample') }),
    a => cpuTools.simulateCpuProgram(a)],
  ['synthesize_cpu', 'Synthesize the RV32I or RV32IM core with Yosys and time it with OpenSTA on the SKY130 or GF180 cells at the target clock, before placement: whether it closes, the worst slack, critical path and area. Needs yosys, sta and the PDK. RV32I takes seconds and RV32IM with the twocycle multiplier about a minute; with the native or array multiplier RV32IM takes up to 20 minutes.',
    obj(core), a => cpuTools.synthesizeCpu(a)],
  ['evaluate_gpu', 'GPU architecture estimate: clock (fmax against the target), FP32/FP16 peaks, DRAM and L2 bandwidth, the roofline bound and occupancy of one kernel, area and power, with throughput also measured on the warp scheduler. On SKY130 and GF180 the clock is the synthesized lane before placement (clock.source); area and power are estimates.',
    obj(gpuArgs), a => gpuTools.evaluateGpu(a)],
  ['simulate_gpu_kernel', 'Run the warp scheduler cycle by cycle on one compute unit for a kernel: issue slots used, idle slots split into waiting on a result, a global load or a barrier, and throughput scaled to all CUs. sweep adds issue slots used against resident warps (latency hiding).',
    obj({ ...gpuArgs, warps: num('Resident warps per CU to simulate instead of the launch\'s occupancy', 1), cycles: num('Cycles to simulate, 1000 to 50000 (default 6000, a quarter of them warm-up)', 1000),
      sweep: bool('Also measure issue slots used from 1 warp to the most a CU holds') }),
    a => gpuTools.simulateGpuKernel(a)],
  ['optimize_gpu', 'Search for GPUs that meet throughput, power and area limits on one kernel: the design with the most throughput, the lowest power, the smallest die and the best efficiency, or the closest design and what it misses. Give at least one limit. Every setting you give stays fixed, so give only what the user fixed; compute units, lanes, FMA stages, clock, memory channels and SRAM sizes left out may change. It is a search, not a proof of the optimum. Takes a few seconds.',
    obj({ ...gpuArgs, anyMemory: bool('Also let the search change the DRAM type (default: keep it)') }), a => gpuTools.optimizeGpu(a)],
  ['evaluate_analog', 'Check a board-level analog design: op-amp DC error and ENOB, active filter, photodiode amplifier (phase margin, bandwidth, noise), instrumentation amplifier headroom, buck or boost converter, SAR ADC driver and the signal chain. Each check has its value, limit and whether it is met, with the cause of a miss. To try a change, pass the settings that change.',
    obj(analogArgs), a => analog.evaluateAnalog(a)],
  ['compare_op_amps', 'Choose a real op-amp: puts all ' + Object.keys(analog.ana.opAmps).length + ' op-amps of the library, with their datasheet values, in one circuit and lists those that meet its checks, lowest supply current first. Give the block and the circuit values; leave out the op-amp values. Use evaluate_analog with part to see one of them in detail.',
    obj({ block: str('The circuit: budget (op-amp stage, judged on DC error and noise), filter or tia (photodiode amplifier)', Object.keys(analog.ana.opAmpFields)), preset: analogArgs.preset, ...Object.fromEntries(Object.keys(analog.ana.opAmpFields).map(b => [b, analogArgs[b]])) }, ['block']), a => analog.compareOpAmps(a)]
].map(([name, description, parameters, run]) => ({ name, description, parameters, run }));

// A local model has little room, and the descriptions of the tools below fill a third of it. So it gets the groups its
// question is about, and more_tools for the rest. Tools in no group are short and always sent.
// words: what names the group in a question. Only words that belong to one group: "clock" or "cache" would not do.
const GROUPS = {
  amplifier: { says: 'size, check, compare and explain amplifiers (OTAs)', tools: ['evaluate_ota', 'run_pvt_45', 'optimize_ota', 'explain_design', 'select_topology'],
    words: /\b(?:otas?|op[- ]?amps?|opamps?|amplifiers?|miller|folded|telescopic|cascodes?|phase margin|gbw|ugf|unity[- ]gain|psrr|cmrr|slew rate|output swing|input[- ]referred|common[- ]mode|tail current|input pair|diff(?:erential)?[- ]pair)\b/i },
  simulation: { says: 'simulate an amplifier in ngspice, sign it off over corners, estimate its yield, export decks, schematics and layout scripts, read simulator output',
    tools: ['run_monte_carlo', 'export_spice', 'parse_simulator_output', 'closed_loop_simulate_and_size', 'run_ngspice_pvt_signoff'],
    words: /\b(?:(?:ng)?spice|monte[- ]carlo|yield|netlists?|decks?|testbench|xschem|magic|netgen|lvs|drc|layout|parasitics?|opensta|sign(?:ed)?[- ]?off|foundry|pdk|model card|simulator|log)\b/i },
  cpu: { says: 'evaluate, simulate and synthesize RISC-V CPU cores', tools: ['evaluate_cpu', 'simulate_cpu_program', 'synthesize_cpu'],
    words: /\b(?:cpus?|processors?|risc-?v|rv(?:32|64)\w*|cpi|ipc|mips|coremark|branch predict\w*|pipeline[sd]?|assembly)\b/i },
  gpu: { says: 'evaluate GPUs, simulate their kernels and search for designs', tools: ['evaluate_gpu', 'simulate_gpu_kernel', 'optimize_gpu'],
    words: /\b(?:gpus?|warps?|compute units?|shaders?|cuda|simd|sgemm|roofline|[gt]?flops?|[gt]flop\/s|occupancy|fma)\b/i },
  analog: { says: 'check a board-level analog design: op-amp error, filters, photodiode and instrumentation amplifiers, buck and boost converters, ADC drivers', tools: ['evaluate_analog', 'compare_op_amps'],
    words: /\b(?:analog|op[- ]?amps? (?:part|for|should)|which op[- ]?amp|(?:opa|lm|lmp|tlv)\d{3,4}[ab]?|photodiode|tia|transimpedance|in-?amp|instrumentation|wheatstone|signal[- ]chain|enob|sar|adc driver|buck|boost|smps|switching regulator|notch|twin-t|butterworth|bessel|mfb)\b/i }
};
const ALWAYS = TOOLS.map(t => t.name).filter(n => !Object.values(GROUPS).some(g => g.tools.includes(n)));
const ALWAYS_WORDS = /\b(?:element|melting|boiling|density|resistivity|atomic|bandgap|mobility|interconnects?|thin[- ]film|microstrip|impedance|trace|permittivity|antennas?|patch|filters?|sallen|rc|ldo|regulator|touchstone|s11|singular matrix|co-?design|sensor node)\b/i;

// The groups to send first. The open design's is always among them, since "it" means that design. A follow-up that
// names nothing continues the last question, and a question nothing here recognizes gets everything.
function groupsFor(prompt, { history = [], open } = {}) {
  const named = text => {
    const hit = Object.keys(GROUPS).filter(k => GROUPS[k].words.test(text));
    // A photodiode amplifier or a filter's op-amp is board design. It needs the OTA tools only when an OTA is named too.
    if (hit.includes('analog') && !/\b(?:otas?|miller|folded|telescopic|cascodes?|tail current|input pair|diff(?:erential)?[- ]pair)\b/i.test(text)) hit.splice(0, hit.length, ...hit.filter(k => k !== 'amplifier'));
    if (/\bsimulat/i.test(text) && (hit.join() === 'amplifier' || (!hit.length && open === 'amplifier'))) hit.push('simulation'); // cores and GPUs have simulators of their own
    return hit;
  };
  const asked = named(prompt), known = asked.length || ALWAYS_WORDS.test(prompt), last = history.filter(m => m.role === 'user').at(-1)?.content || '';
  const found = [...(GROUPS[open] ? [open] : []), ...asked, ...(known ? [] : named(last))];
  return found.length || known ? Object.keys(GROUPS).filter(k => found.includes(k)) : Object.keys(GROUPS);
}
const groupOf = name => Object.keys(GROUPS).find(k => GROUPS[k].tools.includes(name));

// Every problem at once, so a model can correct its call in one step.
function checkArgs(schema, value, at = '') {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return [(at || 'arguments') + ' must be an object'];
  const out = [], name = k => (at ? at + '.' : '') + k;
  // An argument given one level too high: name the group it belongs in, the asked block's first when several have it.
  const homes = k => { const all = Object.keys(schema.properties || {}).filter(g => schema.properties[g].type === 'object' && Object.hasOwn(schema.properties[g].properties || {}, k)); return all.includes(value.block) ? [value.block] : all; };
  for (const k of schema.required || []) if (value[k] === undefined) out.push(name(k) + ' is required');
  for (const [k, v] of Object.entries(value)) {
    const p = schema.properties && Object.hasOwn(schema.properties, k) ? schema.properties[k] : null;
    if (!p && homes(k).length) { out.push(`${name(k)} belongs inside ${homes(k).join(' or ')}, as in ${JSON.stringify({ [homes(k)[0]]: { [k]: v } })}`); continue; }
    if (!p) { if (schema.additionalProperties === false) out.push(`${name(k)} is not an argument (use ${Object.keys(schema.properties).join(', ')})`); continue; }
    if (p.type === 'object') out.push(...checkArgs(p, v, name(k)));
    else if (typeof v !== p.type || (p.type === 'number' && !Number.isFinite(v))) out.push(`${name(k)} must be a ${p.type}, not ${JSON.stringify(v)}`);
    else if (p.enum && !p.enum.includes(v)) out.push(`${name(k)} must be one of ${p.enum.join(', ')}`);
    else if (p.minimum !== undefined && v < p.minimum) out.push(`${name(k)} must be at least ${p.minimum}`);
  }
  return out;
}

function runTool(name, args = {}) {
  const tool = TOOLS.find(t => t.name === name);
  if (!tool) throw new Error(`Unknown tool: ${name}. Available: ${TOOLS.map(t => t.name).join(', ')}`);
  const problems = checkArgs(tool.parameters, args);
  if (problems.length) throw new Error(`${name} did not run: ${problems.join('; ')}`);
  return withEvidence(name, args, tool.run(args));
}

// A result too long for the model is shortened inside its longest texts and lists, so it stays valid JSON and says what is missing.
function fitResult(result, max = 12000) {
  const whole = JSON.stringify(result);
  if (whole.length <= max) return whole;
  for (const [text, rows] of [[4000, 40], [1500, 15], [500, 6], [200, 3]]) {
    const shortened = [];
    const cut = (v, at) => {
      if (typeof v === 'string' && v.length > text) { shortened.push(`${at}: first ${text} of ${v.length} characters`); return v.slice(0, text); }
      if (Array.isArray(v)) {
        if (v.length > rows) shortened.push(`${at}: first ${rows} of ${v.length} entries`);
        return v.slice(0, rows).map((x, i) => cut(x, at + '[' + i + ']'));
      }
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, cut(x, at ? at + '.' + k : k)]));
      return v;
    };
    const body = cut(result, '');
    const out = JSON.stringify({ shortened: shortened.slice(0, 20), result: body });
    if (out.length <= max) return out;
  }
  return JSON.stringify({ error: `The result has ${whole.length} characters, too many to return. Ask for a narrower result.` });
}

module.exports = { TOOLS, GROUPS, ALWAYS, groupsFor, groupOf, runTool, fitResult };
