// CPU Architecture, Pipeline, Cache & RV32I RTL Design Workbench
// 100% offline analytical PPA, FO4 timing, cycle-accurate RV32I pipeline stepper,
// and synthesizable SystemVerilog + SDC + LibreLane exporters.

// SKY130 and GF180 are fitted to Yosys + OpenSTA runs of the RTL this app generates, on the foundry standard cells at
// the typical corner, before placement (scripts/cpu-calibrate.cjs): flopPs is the library's flop clock-to-Q plus
// setup, kgePerMm2 its NAND2 area, and fo4Ps the delay per unit of logic depth that matches the synthesized pipeline
// stages. singleFo4 is depth the single-cycle path adds in that library: it maps deeper on the GF180 7-track cells
// than the pipeline stages predict. The 65 nm and 28 nm entries are generic and not checked against any library.
const cpuNodes = {
  sky130: { name: 'SKY130 (130 nm)', pdk: 'sky130A', vdd: 1.8, fo4Ps: 73.5, singleFo4: 0, flopPs: 413, skewPs: 120, kgePerMm2: 266, sramMbPerMm2: 1.6, cGateFf: 1.8, leakNwPerGe: 0.12,
    synthesized: 'sky130_fd_sc_hd, typical corner, 1.8 V, 25 °C' },
  gf180:  { name: 'GF180MCU (180 nm)', pdk: 'gf180mcuD', vdd: 3.3, fo4Ps: 147.5, singleFo4: 27, flopPs: 1620, skewPs: 160, kgePerMm2: 91, sramMbPerMm2: 0.75, cGateFf: 3.2, leakNwPerGe: 0.08,
    synthesized: 'gf180mcu_fd_sc_mcu7t5v0, typical corner, 3.3 V, 25 °C' },
  n65:    { name: '65 nm LP (generic)', pdk: 'generic65', vdd: 1.2, fo4Ps: 28, flopPs: 110, skewPs: 65, kgePerMm2: 520, sramMbPerMm2: 6.0, cGateFf: 0.75, leakNwPerGe: 0.65 },
  n28:    { name: '28 nm HPC (generic)', pdk: 'generic28', vdd: 0.9, fo4Ps: 13, flopPs: 58, skewPs: 35, kgePerMm2: 2400, sramMbPerMm2: 26.0, cGateFf: 0.34, leakNwPerGe: 2.8 }
};
// Logic depth the generated RTL adds to the execute stage beyond the ALU: register-file read, forwarding select,
// branch decision, and the redirect and stall control that fans out to every pipeline register. And the depth of a
// single-cycle core beyond decode and ALU (fetch-to-writeback through both memory interfaces).
const cpuExecuteExtraFo4 = 119, cpuSingleExtraFo4 = 91;
// A pipeline stage runs flop to flop. A single-cycle core runs from the instruction memory to the data memory and
// register file, and the SDC gives each memory interface 20% of the period: its logic has 60% of the clock.
function cpuStagePs(nd, fo4, single) {
  return single ? (fo4 * nd.fo4Ps + nd.skewPs) / 0.6 : fo4 * nd.fo4Ps + nd.flopPs + nd.skewPs;
}

// Logic depth and area fitted to the synthesized cores, for designs that were not synthesized themselves. The fit is
// within 2% for RV32I; the RV32IM multiplier maps differently in the two libraries, so its depth is a compromise
// (within 11%). RV32IMC and RV64GC have no RTL and keep their old proportions to RV32I.
// The generated RV32IM multiplies in one cycle and divides one bit per cycle.
const cpuIsas = {
  RV32I:   { bits: 32, baseKge: 10.7, mulKge: 0,  fpKge: 0,  aluFo4: 18, decFo4: 10, cmPerIpc: 2.35 },
  RV32IM:  { bits: 32, baseKge: 11.5, mulKge: 12.7, fpKge: 0, aluFo4: 131, decFo4: 11, cmPerIpc: 2.95 },
  RV32IMC: { bits: 32, baseKge: 13.0, mulKge: 7,  fpKge: 0,  aluFo4: 20, decFo4: 13, cmPerIpc: 3.05 },
  RV64GC:  { bits: 64, baseKge: 32.1, mulKge: 16, fpKge: 38, aluFo4: 24, decFo4: 15, cmPerIpc: 3.45 }
};

// Yosys + OpenSTA results for the generated RTL with its default arithmetic: the shortest clock period that closes and
// the logic area in NAND2 equivalents. Copied from scripts/cpu-calibration.json, which test-cpu checks this against.
const cpuSynthesized = {
  'sky130-RV32I-1-fwd': { periodNs: 14.775, kge: 17.5 },
  'sky130-RV32I-5-fwd': { periodNs: 10.656, kge: 21.8 },
  'sky130-RV32I-5-nofwd': { periodNs: 10.756, kge: 21.6 },
  'sky130-RV32IM-1-fwd': { periodNs: 29.303, kge: 30 },
  'sky130-RV32IM-5-fwd': { periodNs: 17.369, kge: 34.3 },
  'sky130-RV32IM-5-nofwd': { periodNs: 17.349, kge: 34 },
  'gf180-RV32I-1-fwd': { periodNs: 36.196, kge: 17.7 },
  'gf180-RV32I-5-fwd': { periodNs: 22.259, kge: 21.8 },
  'gf180-RV32I-5-nofwd': { periodNs: 22.144, kge: 21.5 },
  'gf180-RV32IM-1-fwd': { periodNs: 68.583, kge: 32 },
  'gf180-RV32IM-5-fwd': { periodNs: 43.175, kge: 35.9 },
  'gf180-RV32IM-5-nofwd': { periodNs: 43.164, kge: 35.2 },
  'sky130-RV32IM-1-fwd-twocycle': { periodNs: 17.016, kge: 31.2 },
  'sky130-RV32IM-5-fwd-twocycle': { periodNs: 15.542, kge: 35.5 },
  'sky130-RV32IM-5-nofwd-twocycle': { periodNs: 13.992, kge: 35.1 },
  'gf180-RV32IM-1-fwd-twocycle': { periodNs: 46.212, kge: 33 },
  'gf180-RV32IM-5-fwd-twocycle': { periodNs: 31.278, kge: 36.8 },
  'gf180-RV32IM-5-nofwd-twocycle': { periodNs: 30.151, kge: 36.6 }
};
// The synthesized result for exactly this design, or null: same library, ISA, pipeline, forwarding and arithmetic
// units, with no edited schematic sheets.
function cpuSynthesisOf(s) {
  const mul = s.isa === 'RV32IM' ? s.multiplier || 'native' : 'native';
  if (s.adder !== 'native' || s.shifter !== 'native' || mul === 'array' || s.sheetDeltaFo4 || s.sheetDeltaGe) return null;
  const st = +s.stages;
  return cpuSynthesized[[s.node, s.isa, st, st === 1 || s.forwarding ? 'fwd' : 'nofwd', ...(mul === 'native' ? [] : [mul])].join('-')] || null;
}
// Execute depth with the two-cycle multiplier, fitted to its six synthesized cores (within 14%): each cycle carries
// half the product, so the ALU stage is shorter than with a one-cycle multiplier.
const cpuTwoCycleAluFo4 = 54;

function cpuDefaults() {
  return {
    meta: { name: 'SKY130 RV32I Core', rev: 'Rev A' },
    node: 'sky130',
    isa: 'RV32I',
    stages: 5,
    forwarding: true,
    bpred: 'bht2',      // none | static | bht2
    targetMhz: 50,
    alpha: 0.18,
    icacheKb: 4,
    dcacheKb: 4,
    ways: 2,
    lineBytes: 32,
    missPenalty: 12, busBytes:4, replacement:'lru',
    adder:'native', shifter:'native', multiplier:'native',
    simProg: 'sum10'
  };
}

const cpuPresets = {
  tiny: () => ({ ...cpuDefaults(), meta: { name: 'Single-cycle RV32I MCU', rev: 'Rev A' }, node: 'sky130', isa: 'RV32I', stages: 1, forwarding: true, bpred: 'static', targetMhz: 50, icacheKb: 0, dcacheKb: 0 }),
  bal:  () => cpuDefaults(),
  n65:  () => ({ ...cpuDefaults(), meta: { name: '65 nm Embedded Core', rev: 'Rev A' }, node: 'n65', isa: 'RV32IMC', stages: 5, forwarding: true, bpred: 'bht2', targetMhz: 200, icacheKb: 16, dcacheKb: 16, ways: 4 }),
  n28:  () => ({ ...cpuDefaults(), meta: { name: '28 nm App Core', rev: 'Rev A' }, node: 'n28', isa: 'RV64GC', stages: 7, forwarding: true, bpred: 'bht2', targetMhz: 600, icacheKb: 32, dcacheKb: 32, ways: 4, lineBytes: 64 })
};

// Execution units the RTL generator can build, and the cache replacement policies.
const cpuUnitChoices={adder:['native','ripple','prefix'],shifter:['native','staged'],multiplier:['native','array','twocycle'],replacement:['lru','fifo']};
const cpuStateKey = 'pt.cpu.state.v1';
function cpuValidateState(raw){
  const fallback=cpuDefaults();
  if(!raw||typeof raw!=='object'||Array.isArray(raw)) throw Error('Invalid CPU configuration.');
  const s={...fallback,...raw};
  if(!Object.hasOwn(cpuNodes,s.node)||!Object.hasOwn(cpuIsas,s.isa)||
    ![1,3,5,7].includes(s.stages)||!['none','static','bht2'].includes(s.bpred)||
    typeof s.forwarding!=='boolean'||!Object.hasOwn(cpuSimPrograms,s.simProg)||
    (s.asm!=null&&typeof s.asm!=='string')) throw Error('Invalid CPU architecture or program.');
  for(const [field,values] of Object.entries(cpuUnitChoices))
    if(!values.includes(s[field])) throw Error('Invalid CPU '+field+': use '+values.join(', ')+'.');
  for(const field of ['targetMhz','alpha','icacheKb','dcacheKb','ways','lineBytes','missPenalty','busBytes']){
    if(!Number.isFinite(s[field])||s[field]<0||(['targetMhz','ways','lineBytes','busBytes'].includes(field)&&s[field]<1))
      throw Error('Invalid CPU parameter '+field+'.');
  }
  const fields=[...Object.keys(fallback),'asm','exportFmt'];
  return Object.fromEntries(fields.filter(field=>s[field]!==undefined).map(field=>[field,s[field]]));
}
function cpuLoadState(){
  try{
    const saved=projectFiles.getItem(cpuStateKey);
    if(saved) cpuState=cpuValidateState(JSON.parse(saved));
  }catch{}
}
function cpuSaveState(){
  try{
    const settings=JSON.stringify(cpuValidateState(cpuState));
    if(projectFiles.getItem(cpuStateKey)!==settings) projectFiles.setItem(cpuStateKey,settings);
  }catch{}
}

let cpuState = cpuDefaults();
let cpuTask = 'dashboard';
const cpuTasks = {
  dashboard: { label: 'PPA & Timing' },
  cache:     { label: 'Cache & SRAM' },
  sim:       { label: 'Program & Datapath' },
  schematic: { label: 'Schematic' },
  waves:     { label: 'Waveforms' },
  compare:   { label: 'Design Explorer' },
  rtl:       { label: 'RTL & Verification' }
};

function cpuEvaluateCache(kb, ways, lineBytes, missPenalty, bits, node) {
  if (!kb || kb <= 0) {
    return { kb: 0, sets: 0, offsetBits: 0, indexBits: 0, tagBits: 0, dataKb: 0, tagKb: 0, totalKb: 0, missRatePct: 0, amat: 1.0, areaMm2: 0, macros: 0 };
  }
  const bytes = kb * 1024;
  const sets = Math.max(1, Math.floor(bytes / (ways * lineBytes)));
  const offsetBits = Math.round(Math.log2(lineBytes));
  const indexBits = Math.round(Math.log2(Math.max(1, sets)));
  const tagBits = Math.max(4, bits - indexBits - offsetBits) + 2; // + valid + dirty
  const tagKb = (sets * ways * tagBits) / 8192;
  const totalKb = kb + tagKb;
  // Empirical power-law miss rate model (scaled by associativity)
  const assocFactor = ways >= 4 ? 0.78 : ways === 2 ? 0.86 : 1.0;
  const missRatePct = Math.min(28, Math.max(0.4, 9.5 * Math.pow(kb, -0.46) * assocFactor));
  const amat = 1 + (missRatePct / 100) * missPenalty;
  const areaMm2 = (totalKb * 8 / 1024) / node.sramMbPerMm2 * 1.25; // 25% periphery overhead
  const macros = Math.max(1, Math.ceil(kb / 4));
  return { kb, sets, offsetBits, indexBits, tagBits, dataKb: kb, tagKb, totalKb, missRatePct, amat, areaMm2, macros };
}

// What the dashboard numbers rest on, in the same terms as the IC tools' evidence labels.
function cpuEvidence(s) {
  const nd = cpuNodes[s.node] || cpuNodes.sky130, rtl = ['RV32I','RV32IM'].includes(s.isa) && [1,5].includes(+s.stages);
  const divide = s.isa==='RV32IM'?' A divide holds the pipeline for '+cpuDivideHold+' extra cycles'+(cpuMultiplyHold[s.multiplier]?' and a multiply for '+cpuMultiplyHold[s.multiplier]:'')+
    ', which the CPI estimate leaves out.':'';
  if (nd.synthesized && rtl && cpuSynthesisOf(s)) return { source: 'synthesized', checked: true,
    says: 'Clock period and logic area are Yosys + OpenSTA results for this RTL on '+nd.synthesized+', before placement. Placement and wiring slow a real layout further.'+
      (s.bpred==='bht2'&&+s.stages>1?' The branch predictor is not in the RTL: its area is estimated.':'')+divide+' CPI, caches and power are estimates, not checked.' };
  if (nd.synthesized && rtl) return { source: 'estimate', checked: true,
    says: 'Timing and logic area are estimates fitted to Yosys + OpenSTA runs of this RTL on '+nd.synthesized+', before placement (within '+(s.isa!=='RV32IM'?'2':s.multiplier==='twocycle'?'14':'11')+
      '% on the cores synthesized with default arithmetic and no edited sheets). Placement and wiring slow a real layout further.'+divide+' CPI, caches and power are estimates, not checked.' };
  const why = !nd.synthesized ? nd.name+' is a generic process with no cell library' : 'there is no RTL for '+s.isa+' with '+s.stages+' stage'+(+s.stages===1?'':'s');
  return { source: 'estimate', checked: false, says: 'Estimate only, not checked against synthesis: '+why+'. Its logic depth and area per stage come from the SKY130 and GF180 fit.' };
}

function cpuEvaluate(s) {
  const nd = cpuNodes[s.node] || cpuNodes.sky130;
  const isa = cpuIsas[s.isa] || cpuIsas.RV32IM;
  const st = Math.max(1, Math.min(7, +s.stages || 5));

  // Stage FO4 depths (scaled by pipeline depth)
  const aluFo4 = Math.max(8, (s.isa === 'RV32IM' && s.multiplier === 'twocycle' ? cpuTwoCycleAluFo4 : isa.aluFo4) + (s.sheetDeltaFo4 || 0));
  const fwdFo4 = st>1 && s.forwarding ? 3 : 0;
  // 3 and 7 stages have no RTL; their stages keep the same proportions to the 5-stage core.
  const exFo4 = aluFo4 + fwdFo4 + cpuExecuteExtraFo4;
  const stageMap = st === 1
    ? [{ name: 'Single-Cycle (IF+ID+EX+MEM+WB)', fo4: isa.decFo4 + aluFo4 + cpuSingleExtraFo4 + (nd.singleFo4 || 0) }]
    : st === 3
      ? [
          { name: 'IF / ID', fo4: Math.round((12 + isa.decFo4) * 0.92) },
          { name: 'EX / ALU', fo4: Math.round((exFo4 + 4) * 1.05) },
          { name: 'MEM / WB', fo4: Math.round((16 + (s.dcacheKb > 0 ? 4 : 0)) * 0.95) }
        ]
      : st === 5
        ? [
            { name: 'IF (Fetch)', fo4: 14 + (s.icacheKb > 0 ? 4 : 0) },
            { name: 'ID (Decode/RF)', fo4: isa.decFo4 + 5 },
            { name: 'EX (ALU/Fwd)', fo4: exFo4 },
            { name: 'MEM (D$/LSU)', fo4: 15 + (s.dcacheKb > 0 ? 5 : 0) },
            { name: 'WB (Commit)', fo4: 9 }
          ]
        : [
            { name: 'IF1 (PC/BP)', fo4: 11 },
            { name: 'IF2 (I$ Tag)', fo4: 13 + (s.icacheKb > 16 ? 2 : 0) },
            { name: 'ID (Decode)', fo4: Math.round(isa.decFo4 * 0.85) },
            { name: 'RR (RegRead)', fo4: 11 },
            { name: 'EX (ALU/Fwd)', fo4: Math.round(exFo4 * 0.78) },
            { name: 'MEM (D$)', fo4: 14 + (s.dcacheKb > 16 ? 2 : 0) },
            { name: 'WB (Commit)', fo4: 8 }
          ];

  const critStage = stageMap.reduce((a, b) => b.fo4 > a.fo4 ? b : a, stageMap[0]);
  // A synthesized design takes its period from synthesis; the other stages keep their proportion to the critical one.
  const synthesis = s.estimateOnly ? null : cpuSynthesisOf(s);
  const modelPs = cpuStagePs(nd, critStage.fo4, st === 1);
  const stageScale = synthesis ? synthesis.periodNs * 1000 / modelPs : 1;
  const critPs = modelPs * stageScale;
  const fmaxMhz = 1e6 / critPs;
  const targetNs = 1000 / Math.max(1, s.targetMhz);
  const critNs = critPs / 1000;
  const slackNs = targetNs - critNs;

  // Cache & memory
  const ic = cpuEvaluateCache(s.icacheKb, s.ways, s.lineBytes, s.missPenalty, isa.bits, nd);
  const dc = cpuEvaluateCache(s.dcacheKb, s.ways, s.lineBytes, s.missPenalty, isa.bits, nd);

  // CPI model (typical embedded mix: 45% ALU, 22% load, 12% store, 16% branch, 5% mul/div)
  const loadUseStall = st <= 1 ? 0 : (s.forwarding ? 0.22 * 0.25 : 0.22 * 1.35 + 0.45 * 0.55);
  const mispredRate = s.bpred === 'bht2' ? 0.12 : s.bpred === 'static' ? 0.35 : 0.65;
  const branchPenalty = st === 1 ? 0 : st === 3 ? 1 : st === 5 ? 2 : 3;
  const branchStall = 0.16 * mispredRate * branchPenalty;
  const memStall = (ic.amat - 1) + 0.34 * (dc.amat - 1);
  const cpi = 1 + loadUseStall + branchStall + memStall;
  const ipc = 1 / cpi;
  const mips = s.targetMhz * ipc;
  const coremarkPerMhz = isa.cmPerIpc * ipc;
  const coremark = coremarkPerMhz * s.targetMhz;

  // Area & Power
  // A single-cycle core resolves branches in the same cycle: it has no predictor.
  const bhtKge = s.bpred === 'bht2' && st > 1 ? 2.5 : 0;
  const pipeKge = st * (isa.bits === 64 ? 2.0 : 0.99) + bhtKge + (st>1 && s.forwarding ? 0.4 : 0);
  const rfKge = isa.bits === 64 ? 11.5 : 5.8;
  const logicKge = synthesis ? synthesis.kge + bhtKge
    : Math.max(1, isa.baseKge + isa.mulKge + isa.fpKge + pipeKge + rfKge + (s.sheetDeltaGe || 0) / 1000);
  const logicAreaMm2 = (logicKge / nd.kgePerMm2) / 0.68; // 68% target utilization
  const sramAreaMm2 = ic.areaMm2 + dc.areaMm2;
  const totalAreaMm2 = logicAreaMm2 + sramAreaMm2;

  const dynLogicMw = s.alpha * (logicKge * 1000) * (nd.cGateFf * 1e-15) * nd.vdd * nd.vdd * (s.targetMhz * 1e6) * 1e3;
  const clkMw = 0.24 * dynLogicMw * (st / 5);
  const sramDynMw = ((ic.totalKb + dc.totalKb) * 0.012) * (nd.vdd / 1.8) * (nd.vdd / 1.8) * (s.targetMhz / 100);
  const leakMw = ((logicKge * 1000 * nd.leakNwPerGe) + ((ic.totalKb + dc.totalKb) * 8192 * nd.leakNwPerGe * 0.06)) * 1e-6;
  const totalMw = dynLogicMw + clkMw + sramDynMw + leakMw;
  const mipsPerMw = mips / Math.max(1e-6, totalMw);
  const pjPerInstr = (totalMw * 1e-3) / Math.max(1, mips * 1e6) * 1e12;

  return {
    nd, isa, stageMap, critStage, critNs, targetNs, slackNs, fmaxMhz, synthesis, stageScale,
    timingPass: slackNs >= 0,
    ic, dc, cpi, ipc, mips, coremarkPerMhz, coremark,
    loadUseStall, branchStall, memStall,
    logicKge, logicAreaMm2, sramAreaMm2, totalAreaMm2,
    dynLogicMw, clkMw, sramDynMw, leakMw, totalMw, mipsPerMw, pjPerInstr
  };
}

// ---------- Mini RV32I Assembler & 5-Stage Pipeline Simulator ----------
const cpuSimPrograms = {
  dot: {
    name:'RV32IM · Dot product (x10 = 23)',
    asm:['.mem 512 00000002','.mem 516 00000003','.mem 520 00000004','.mem 524 00000005',
      'ADDI x1,x0,512','ADDI x2,x0,520','loop: LW x3,0(x1)','LW x4,8(x1)','MUL x5,x3,x4',
      'ADD x10,x10,x5','ADDI x1,x1,4','BLT x1,x2,loop'].join('\n')
  },
  sum10: {
    name: 'Sum 1..10 (x3 = 55)',
    asm: [
      'ADDI x1, x0, 10',
      'ADDI x2, x0, 1',
      'ADDI x3, x0, 0',
      'loop:',
      'ADD x3, x3, x2',
      'ADDI x2, x2, 1',
      'BLT x2, x1, loop',
      'ADD x3, x3, x1',
      'SW x3, 0(x0)'
    ].join('\n')
  },
  fib8: {
    name: 'Fibonacci fib(8) (x3 = 21)',
    asm: [
      'ADDI x1, x0, 0',
      'ADDI x2, x0, 1',
      'ADDI x4, x0, 7',
      'loop:',
      'ADD x3, x1, x2',
      'ADDI x1, x2, 0',
      'ADDI x2, x3, 0',
      'ADDI x4, x4, -1',
      'BNE x4, x0, loop'
    ].join('\n')
  },
  hazard: {
    name: 'Load-Use & RAW Hazard Demo',
    asm: [
      'ADDI x1, x0, 12',
      'SW x1, 0(x0)',
      'LW x2, 0(x0)',
      'ADD x3, x2, x1',
      'ADD x4, x3, x2',
      'SUB x5, x4, x1'
    ].join('\n')
  }
};

function cpuExportCode(s, fmt) {
  cpuExecutable(s);
  const nd = cpuNodes[s.node] || cpuNodes.sky130;
  const periodNs = (1000 / Math.max(1, s.targetMhz)).toFixed(2);
  if (fmt === 'sdc') {
    const ioNs = (periodNs * 0.2).toFixed(2);
    return '# OpenSTA / LibreLane SDC Timing Constraints - '+s.isa+' ('+nd.name+')\n' +
      'create_clock -name clk -period '+periodNs+' [get_ports clk]\n' +
      'set_clock_uncertainty '+(nd.skewPs / 1000).toFixed(3)+' [get_clocks clk]\n' +
      'set_input_delay  -clock clk -max '+ioNs+' [get_ports {rst_n imem_valid imem_rdata* dmem_rdata*}]\n' +
      'set_output_delay -clock clk -max '+ioNs+' [all_outputs]\n';
  }
  if (fmt === 'librelane') {
    if (nd.pdk.startsWith('generic')) throw Error('Select SKY130 or GF180 for LibreLane.');
    return JSON.stringify({
      DESIGN_NAME: 'rv32i_core',
      VERILOG_FILES: ['dir::rv32i_core.sv'],
      CLOCK_PORT: 'clk',
      CLOCK_PERIOD: +periodNs,
      PDK: nd.pdk,
      FP_CORE_UTIL: 55,
      PL_TARGET_DENSITY_PCT: 62,
      GRT_ALLOW_CONGESTION: false
    }, null, 2) + '\n';
  }
  const asm=cpuSource(s);
  if (fmt==='sv_tb') return cpuBench(s,asm);
  if (fmt==='hex') return cpuAssemble(asm,s.isa).map(e=>cpuHex(e.word)).join('\n')+'\n';
  if (fmt==='asm') return asm;
  return cpuRtl(s);
}

function cpuSource(s) { return s.asm ?? cpuSimPrograms[s.simProg].asm; }
// The core every CPU page works on, set in one place above the views. Caches have their own page and are summarised.
function cpuConfigBar(s) {
  const fld=(label,html,title)=>'<label'+(title?' title="'+esc(title)+'"':'')+'>'+label+html+'</label>';
  const prog=cpuTask!=='sim'?fld('Program','<select id="cpuCfgProg">'+(s.asm!=null?'<option value="" selected>Custom program</option>':'')+
    Object.entries(cpuSimPrograms).map(([k,p])=>icOption(k,p.name,s.asm==null?s.simProg:'')).join('')+'</select>','The program the measured CPI, waveforms and comparisons run'):'';
  return '<section class="cpu-config" aria-label="Core configuration">'+
    fld('Process','<select id="cpuNode">'+Object.entries(cpuNodes).map(([k,n])=>icOption(k,n.name,s.node)).join('')+'</select>')+
    fld('ISA','<select id="cpuIsa">'+Object.keys(cpuIsas).map(k=>icOption(k,k,s.isa)).join('')+'</select>')+
    fld('Pipeline','<select id="cpuStages">'+[1,3,5,7].map(n=>icOption(n,n===1?'Single cycle':n+' stages',s.stages)).join('')+'</select>')+
    '<label class="cpu-check"><input id="cpuFwd" type="checkbox"'+(s.forwarding?' checked':'')+(s.stages===1?' disabled':'')+'>Forwarding</label>'+
    fld('Branch predictor','<select id="cpuBpred"'+(s.stages===1?' disabled title="A single-cycle core resolves branches in the same cycle"':'')+'>'+icOption('none','Fall-through',s.bpred)+icOption('static','Static (BTFN)',s.bpred)+icOption('bht2','2-bit BHT',s.bpred)+'</select>')+
    fld('Target clock (MHz)','<input id="cpuMhz" type="number" min="1" max="4000" step="10" value="'+s.targetMhz+'">')+
    (s.isa==='RV32IM'?fld('Multiplier','<select data-field="multiplier">'+cpuUnitChoices.multiplier.map(v=>icOption(v,cpuUnitLabels[v]||v,s.multiplier)).join('')+'</select>',
      'Native and array finish in one cycle; two-cycle holds execute for one more cycle per multiply'):'')+
    prog+
    (cpuTask==='cache'?'':'<div class="cpu-cfg-field"><span>Caches</span><button type="button" class="cpu-cache-link" id="cpuCfgCache" title="Edit caches in Cache &amp; SRAM">I$ '+s.icacheKb+' KB · D$ '+s.dcacheKb+' KB</button></div>')+'</section>';
}
function cpuBindConfig(s) {
  const bar=document.querySelector('#cpu-view .cpu-config');
  ui('cpuNode').onchange=e=>{ s.node=e.target.value; renderCpu(); };
  ui('cpuIsa').onchange=e=>{ s.isa=e.target.value; cpuSimObj=null; renderCpu(); };
  ui('cpuStages').onchange=e=>{ s.stages=+e.target.value; cpuSimObj=null; renderCpu(); };
  ui('cpuBpred').onchange=e=>{ s.bpred=e.target.value; cpuSimObj=null; renderCpu(); };
  ui('cpuFwd').onchange=e=>{ s.forwarding=e.target.checked; cpuSimObj=null; renderCpu(); };
  ui('cpuMhz').onchange=e=>{ if (e.target.valueAsNumber>0) { s.targetMhz=e.target.valueAsNumber; renderCpu(); } };
  if (ui('cpuCfgProg')) ui('cpuCfgProg').onchange=e=>{
    if (!e.target.value) return;
    s.simProg=e.target.value; if (s.simProg==='dot') s.isa='RV32IM'; delete s.asm; cpuSimObj=null; renderCpu();
  };
  if (ui('cpuCfgCache')) ui('cpuCfgCache').onclick=()=>cpuGo('cache');
  cpuBindFields(bar,s,()=>{ cpuSimObj=null; renderCpu(); });
}
// The program in the simulator, run on this core and its caches: what the CPI estimate is checked against.
function cpuMeasuredRow(s) {
  if (!['RV32I','RV32IM'].includes(s.isa) || ![1,5].includes(s.stages)) return [];
  const name=s.asm==null?cpuSimPrograms[s.simProg].name:'your program';
  let m;
  try { m=cpuMeasure(s); } catch (e) { return [['Measured CPI · '+name,'-',cpuBasis('Measured',e.message)]]; }
  const b=m.breakdown, parts=[['fill/flush',b.fillAndFlush],['hazards',b.hazard],['divide',b.divide],['multiply',b.multiply],['I$',b.icache],['D$',b.dcache]]
    .filter(([,x])=>x>0.005).map(([k,x])=>k+' +'+x.toFixed(2));
  return [['Measured CPI · '+name, m.cpi.toFixed(2)+' CPI · '+m.coreCpi.toFixed(2)+' without cache waits', cpuBasis('Measured',
    m.retired+' instructions simulated'+(m.trap?', stopped by '+m.trap:'')+(parts.length?' · '+parts.join(', '):'')+(m.retired<200?' · cold misses dominate a short program':''))]];
}
// What a number rests on, as a tag in front of its notes: Synthesized (Yosys + OpenSTA, before placement), Measured
// (the cycle simulator) or Estimate.
function cpuBasis(kind,notes) {
  return {html:'<span class="cpu-basis" data-basis="'+kind.toLowerCase()+'">'+kind+'</span> '+esc(notes)};
}
// The answer first: does the core reach the clock it was asked for, and on what evidence.
function cpuVerdict(s,ev) {
  const canSynth=['sky130','gf180'].includes(s.node)&&['RV32I','RV32IM'].includes(s.isa)&&[1,5].includes(+s.stages);
  return '<div class="cpu-verdict" data-pass="'+ev.timingPass+'"><strong>'+ev.fmaxMhz.toFixed(0)+' MHz</strong> fmax for a '+s.targetMhz+' MHz target '+
    boardBadge(ev.timingPass?'pass':'fail',ev.timingPass?'Meets target':'Misses target')+' '+cpuBasis(ev.synthesis?'Synthesized':'Estimate','').html+
    (ev.timingPass?'':'<span class="u-mut">Slowest stage: '+esc(ev.critStage.name)+'</span>')+
    (canSynth?'<button type="button" id="cpuSynthRun" title="Yosys + OpenSTA on the foundry cells at the target clock, through the local bridge">Synthesize at '+s.targetMhz+' MHz</button>':'')+
    '</div><div id="cpuSynthOut" role="status">'+cpuSynthHtml(s)+'</div>';
}
// Runs from the bridge, kept for this session by the exact configuration they synthesized.
const cpuSynthRuns=new Map();
const cpuSynthKey=s=>JSON.stringify(['node','isa','stages','forwarding','targetMhz','adder','shifter','multiplier'].map(k=>s[k]));
function cpuSynthHtml(s) {
  const r=cpuSynthRuns.get(cpuSynthKey(s));
  if (!r) return '';
  if (r.error) return '<p class="cpu-synth-msg">'+esc(r.error)+'</p>';
  return '<p class="cpu-synth-msg"><span>Your run:</span>'+boardBadge(r.closes?'pass':'fail',r.closes?'Closes at '+s.targetMhz+' MHz':'Does not close at '+s.targetMhz+' MHz')+' '+
    cpuBasis('Synthesized','worst slack '+(r.worstSlackNs>=0?'+':'')+r.worstSlackNs+' ns · critical path '+r.criticalPathNs+' ns from '+r.criticalPath.from+' to '+r.criticalPath.to+
      ' · '+r.logicKge+' kGE · '+r.library+', before placement').html+
    (cpuSynthesisOf(s)?'<span class="u-mut">The table keeps the saved calibration run; the synthesizer works to each target, so its slack differs slightly.</span>':'')+'</p>';
}
function cpuBindSynth(s) {
  const b=ui('cpuSynthRun'); if (!b) return;
  b.onclick=async()=>{
    const key=cpuSynthKey(s), out=ui('cpuSynthOut');
    b.disabled=true;
    out.innerHTML='<p class="cpu-synth-msg">Synthesizing with Yosys and timing with OpenSTA'+(s.isa==='RV32IM'&&s.multiplier!=='twocycle'?' (RV32IM with a one-cycle multiplier takes up to 20 minutes)':'')+'…</p>';
    try {
      const res=await fetch('http://127.0.0.1:8765/cpu-synth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:s})});
      const r=await res.json();
      cpuSynthRuns.set(key,res.ok?r:{error:r.error||'Synthesis failed'});
    } catch { cpuSynthRuns.set(key,{error:'Local bridge unreachable · start node scripts/wb-bridge.cjs'}); }
    if (ui('cpuSynthOut')) { ui('cpuSynthOut').innerHTML=cpuSynthHtml(s); if (ui('cpuSynthRun')) ui('cpuSynthRun').disabled=false; }
  };
}

// ---------- Browser UI ----------
let cpuSimObj = null;

function cpuPreset(key) {
  cpuState={...cpuPresets[key](),asm:cpuState.asm,simProg:cpuState.simProg};
  cpuSimObj=null;
  cpuSaveState();
  renderCpu();
}

function cpuGo(task) {
  if(task==='waves'&&cpuTask!=='waves')CpuDraw.back=cpuTask;
  cpuTask = cpuTasks[task] ? task : 'dashboard';
  if (state.tab !== 'cpu') switchTab('cpu');
  else { renderCpu(); updateHash(); }
}

// A bar chart in HTML, so its text stays the size of the tables at any width. Each row has a name, stacked
// segments on one scale and its value; the axis ticks are round numbers in the chart's unit, and an optional target
// line crosses every row.
function cpuNiceStep(span) {
  // The smallest 1, 2 or 5 step that keeps the axis to six intervals, so its labels never crowd.
  const raw=span/6, p=10**Math.floor(Math.log10(raw)), m=raw/p;
  return p*(m<=1?1:m<=2?2:m<=5?5:10);
}
function cpuBarChart({rows,unit,label,target,top}) {
  const step=cpuNiceStep(top), max=Math.ceil(top/step-1e-9)*step, pct=v=>(100*v/max).toFixed(2)+'%';
  const ticks=[]; for (let v=0;v<=max+1e-9;v+=step) ticks.push(+v.toPrecision(6));
  const line=target?'<b class="cpu-bar-target" style="left:'+pct(target.value)+'"></b>':'';
  return '<div class="cpu-bars" role="img" aria-label="'+esc(label)+'">'+
    rows.map(r=>'<span class="cpu-bar-name">'+esc(r.name)+'</span><span class="cpu-bar-track">'+
      r.segs.map(g=>'<i style="width:'+pct(g.value)+';background:'+g.color+'"'+(g.title?' title="'+esc(g.title)+'"':'')+'></i>').join('')+line+
      '</span><span class="cpu-bar-val">'+esc(r.text)+'</span>').join('')+
    '<span></span><span class="cpu-bar-axis">'+ticks.map(v=>'<small style="left:'+pct(v)+'">'+v+'</small>').join('')+'</span><span class="cpu-bar-unit">'+esc(unit)+'</span>'+
    (target?'<span></span><span class="cpu-bar-note">'+esc(target.text)+'</span><span></span>':'')+'</div>';
}
function cpuStageSvg(ev) {
  const rows=ev.stageMap.map(st=>{
    const ns=cpuStagePs(ev.nd,st.fo4,ev.stageMap.length===1)*ev.stageScale/1000;
    const col=ns>ev.targetNs?'#ef4444':ns>ev.targetNs*0.85?'#f59e0b':'var(--cyan)';
    return {name:st.name,segs:[{value:ns,color:col}],text:st.fo4+' FO4 · '+ns.toFixed(2)+' ns'};
  });
  return cpuBarChart({rows,unit:'ns',label:'Pipeline stage timing',top:Math.max(ev.targetNs,ev.critNs)*1.08,
    target:{value:ev.targetNs,text:'Target '+ev.targetNs.toFixed(2)+' ns · fmax '+(ev.fmaxMhz>=1000?(ev.fmaxMhz/1000).toFixed(2)+' GHz':ev.fmaxMhz.toFixed(0)+' MHz')}});
}

function renderCpu() {
  const v = ui('cpu-view'), s = cpuState, ev = cpuEvaluate(s);
  rememberTask('cpu',cpuTask);
  v.innerHTML = '<div class="ic-title"><h2>CPU &amp; Digital Processor Workbench</h2>' +
    '<button id="cpuPreTiny">Single-cycle RV32I</button><button id="cpuPreBal">5-stage RV32I</button><button id="cpuPre65">65 nm RV32IMC</button><button id="cpuPre28">28 nm RV64GC</button></div>' +
    '<nav class="ic-tabs" aria-label="CPU design views">' +
    Object.entries(cpuTasks).map(([k, t]) => '<button data-cputask="'+k+'" aria-pressed="'+(cpuTask === k)+'">'+t.label+'</button>').join('') +
    '</nav>' + cpuConfigBar(s) + '<div id="cpuBody"></div>' +
    '<p class="ic-source">FO4 delay, CPI, cache AMAT and power are analytical estimates for architectural exploration. Verify final timing and area with Yosys, OpenROAD/LibreLane and OpenSTA.</p>';

  ui('cpuPreTiny').onclick = () => { cpuPreset('tiny'); };
  ui('cpuPreBal').onclick  = () => { cpuPreset('bal'); };
  ui('cpuPre65').onclick   = () => { cpuPreset('n65'); };
  ui('cpuPre28').onclick   = () => { cpuPreset('n28'); };
  v.querySelectorAll('[data-cputask]').forEach(b => b.onclick = () => cpuGo(b.dataset.cputask));
  cpuBindConfig(s);

  const body = ui('cpuBody');
  const available=['RV32I','RV32IM'].includes(s.isa) && [1,5].includes(s.stages);
  // The bar above already says which core this is; the banner is only for one the simulator and RTL cannot build.
  if (!available) {
    const banner=document.createElement('div');
    banner.className='cpu-status';
    banner.innerHTML='<strong>Estimates only</strong> · Choose single-cycle or five-stage RV32I or RV32IM to run and export. <button id="cpuUse">Use 5-stage RV32I</button>';
    body.before(banner);
    ui('cpuUse').onclick=()=>{ s.isa='RV32I'; s.stages=5; cpuSimObj=null; renderCpu(); };
  }
  if (cpuTask === 'dashboard') {
    body.innerHTML = '<div class="pb-split">' +
      '<section class="ic-box"><h3>Pipeline Stage Critical-Path Breakdown</h3>' + cpuStageSvg(ev) +
        '<div class="cpu-controls"><label>Activity factor (α) for power<input id="cpuAlpha" type="number" min="0.02" max="0.6" step="0.02" value="'+s.alpha+'"></label></div></section>' +
      '<section class="ic-box"><h3>Preliminary PPA</h3>' +
        cpuVerdict(s, ev) +
        '<p class="cpu-evidence'+(cpuEvidence(s).checked?'':' cpu-unchecked')+'">'+esc(cpuEvidence(s).says)+'</p>' +
        icTable(['Metric', 'Value', 'Basis · notes'], [
          ['Critical Path / fmax', ev.critNs.toFixed(2)+' ns · '+ev.fmaxMhz.toFixed(0)+' MHz', cpuBasis(ev.synthesis?'Synthesized':'Estimate', ev.timingPass ? '+'+ev.slackNs.toFixed(2)+' ns slack' : ev.slackNs.toFixed(2)+' ns slack in '+ev.critStage.name)],
          ['Effective CPI / IPC', ev.cpi.toFixed(2)+' CPI · '+ev.ipc.toFixed(2)+' IPC', cpuBasis('Estimate', 'Load-use +'+ev.loadUseStall.toFixed(2)+', Br +'+ev.branchStall.toFixed(2)+', Mem +'+ev.memStall.toFixed(2))],
          ...cpuMeasuredRow(s),
          ['Throughput & CoreMark projection', ev.mips.toFixed(1)+' MIPS · '+ev.coremark.toFixed(0)+' CM', cpuBasis('Estimate', ev.coremarkPerMhz.toFixed(2)+' CoreMark/MHz')],
          ['Core Logic Area', ev.logicKge.toFixed(1)+' kGE · '+ev.logicAreaMm2.toFixed(3)+' mm²', cpuBasis(ev.synthesis?'Synthesized':'Estimate', '68% util @ '+ev.nd.kgePerMm2+' kGE/mm²')],
          ['L1 SRAM + Total Die', ev.sramAreaMm2.toFixed(3)+' mm² SRAM · '+ev.totalAreaMm2.toFixed(3)+' mm²', cpuBasis('Estimate', (ev.ic.totalKb + ev.dc.totalKb).toFixed(1)+' KB total SRAM')],
          ['Total Power', ev.totalMw.toFixed(2)+' mW', cpuBasis('Estimate', 'Dyn '+ev.dynLogicMw.toFixed(2)+' + Clk '+ev.clkMw.toFixed(2)+' + SRAM '+ev.sramDynMw.toFixed(2)+' + Leak '+ev.leakMw.toFixed(3)+' mW')],
          ['Energy Efficiency', ev.mipsPerMw.toFixed(1)+' MIPS/mW', cpuBasis('Estimate', ev.pjPerInstr.toFixed(1)+' pJ / instruction')]
        ]) +
        '<p class="wb-note">Transfer estimate · '+icFmt(ev.nd.vdd)+' V · '+icFmt(+(ev.totalMw/ev.nd.vdd).toPrecision(3))+' mA. The buck action updates the Analog SMPS configuration.</p>'+
        '<div class="ic-actions" style="margin-top:8px"><button id="cpuToPwr">Size buck converter →</button><button id="cpuToPcb">Create PCB load rail →</button><button id="cpuUndoTransfer">Undo last transfer</button><button id="cpuLogSheet">Log to Design Sheet</button><span id="cpuTransferStatus" role="status"></span></div><div id="cpuTransferPreview"></div>' +
      '</section></div>';
    if (available) {
      const units=[['adder','ADD / SUB',cpuUnitChoices.adder],['shifter','Shifter',cpuUnitChoices.shifter]];
      body.querySelector('section').insertAdjacentHTML('beforeend','<h4>RTL execution units</h4><div class="cpu-controls">'+cpuFields(s,units)+'</div><p>These choices change the generated hardware; both finish in one cycle. The clock period and area above come from synthesis with native units: other choices use the estimate, which leaves out unit-specific delays. The multiplier is set in the core bar above.</p>');
      cpuBindFields(body,s,renderCpu);
    }
    ui('cpuAlpha').onchange = e => { if (e.target.valueAsNumber > 0) { s.alpha = e.target.valueAsNumber; renderCpu(); } };
    cpuBindSynth(s);
    if (ui('cpuToPwr')) ui('cpuToPwr').onclick = () => WorkbenchHub.previewTransfer('smps',ui('cpuTransferPreview'));
    if (ui('cpuToPcb')) ui('cpuToPcb').onclick = () => WorkbenchHub.previewTransfer('rail',ui('cpuTransferPreview'));
    if (ui('cpuUndoTransfer')) ui('cpuUndoTransfer').onclick = () => { ui('cpuTransferStatus').textContent=WorkbenchHub.undoTransfer(); };
    if (ui('cpuLogSheet')) ui('cpuLogSheet').onclick = () => {
      if (typeof logDesign === 'function') {
        logDesign({ title: 'CPU · ' + s.isa + ' (' + s.stages + '-stage)', verdict: ev.timingPass ? 'PASS' : 'FAIL', cls: ev.timingPass ? 'ok' : 'bad',
          inputs: ev.nd.name+' · '+s.targetMhz+' MHz · L1 '+s.icacheKb+'/'+s.dcacheKb+' KB',
          notes: 'fmax '+ev.fmaxMhz.toFixed(0)+' MHz · '+ev.totalMw.toFixed(2)+' mW · '+ev.totalAreaMm2.toFixed(3)+' mm² · '+ev.coremark.toFixed(0)+' CM' });
        ui('cpuLogSheet').textContent = 'Logged ✓';
      }
    };
  } else if (cpuTask === 'cache') {
    body.innerHTML = '<div class="pb-split">' +
      '<section class="ic-box"><h3>L1 Cache &amp; SRAM Geometry</h3><div class="ic-grid">' +
        '<label>I-Cache Size (KB)<input id="cpuCI" type="number" min="0" max="256" step="1" value="'+s.icacheKb+'"></label>' +
        '<label>D-Cache Size (KB)<input id="cpuCD" type="number" min="0" max="256" step="1" value="'+s.dcacheKb+'"></label>' +
        '<label>Associativity<select id="cpuWays">'+[1, 2, 4, 8].map(w => icOption(w, w + '-way', s.ways)).join('')+'</select></label>' +
        '<label>Line Size (Bytes)<select id="cpuLine">'+[16, 32, 64].map(b => icOption(b, b + ' B', s.lineBytes)).join('')+'</select></label>' +
        '<label>Miss Penalty (cycles)<input id="cpuMissP" type="number" min="0" max="1000" value="'+s.missPenalty+'"></label>' +
      '</div></section>' +
      '<section class="ic-box"><h3>Address Split, AMAT &amp; OpenRAM Macros</h3>' +
        icTable(['Cache', 'Sets', 'Tag / Idx / Off', 'Miss %', 'AMAT (cyc)', 'Total KB', 'Area (mm²)'], [
          ['L1 I$', ev.ic.sets, ev.ic.tagBits+' / '+ev.ic.indexBits+' / '+ev.ic.offsetBits, ev.ic.missRatePct.toFixed(2) + '%', ev.ic.amat.toFixed(3), ev.ic.totalKb.toFixed(2), ev.ic.areaMm2.toFixed(3)],
          ['L1 D$', ev.dc.sets, ev.dc.tagBits+' / '+ev.dc.indexBits+' / '+ev.dc.offsetBits, ev.dc.missRatePct.toFixed(2) + '%', ev.dc.amat.toFixed(3), ev.dc.totalKb.toFixed(2), ev.dc.areaMm2.toFixed(3)]
        ]) +
        '<p>OpenRAM 4 KB macro estimate: <strong>'+(ev.ic.macros + ev.dc.macros)+'</strong> macros ('+ev.ic.macros+' I$ + '+ev.dc.macros+' D$) on '+ev.nd.name+'.</p>' +
      '</section></div>';
    ui('cpuCI').onchange = e => { if (e.target.value && e.target.checkValidity()) { s.icacheKb = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuCD').onchange = e => { if (e.target.value && e.target.checkValidity()) { s.dcacheKb = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuWays').onchange = e => { s.ways = +e.target.value; renderCpu(); };
    ui('cpuLine').onchange = e => { s.lineBytes = +e.target.value; renderCpu(); };
    ui('cpuMissP').onchange = e => { if (e.target.value && e.target.checkValidity()) { s.missPenalty = e.target.valueAsNumber; renderCpu(); } };
  } else if (available) {
    if (cpuTask==='sim') cpuEditor(body,s);
    else if (cpuTask==='schematic'||cpuTask==='waves') {
      CpuDraw.open(body,s);
      const tab=v.querySelector('[data-cputask][aria-pressed=true]');
      tab.parentNode.scrollLeft=tab.offsetLeft-tab.parentNode.offsetLeft-24;
    }
    else if (cpuTask==='compare') cpuExplorer(body,s);
    else cpuExports(body,s);
  }
}

function cpuEditor(body,s) {
  body.innerHTML='<div class="pb-split"><section class="ic-box"><h3>Program</h3>'+
    '<div class="ic-actions"><select aria-label="Load sample" id="cpuSimSel">'+
    (s.asm!=null?'<option value="">Custom program</option>':'')+
    Object.entries(cpuSimPrograms).map(([k,p])=>icOption(k,p.name,s.asm==null?s.simProg:'')).join('')+
    '</select><input id="cpuElf" type="file" accept=".elf" hidden><button id="cpuLoad">Load ELF</button></div>'+
    '<details><summary>Compile C locally</summary><p>Save a freestanding C file with int main(void). From the repository with Zig on PATH, run</p><pre class="scroll-x">node scripts/cpu-cli.cjs --c main.c --isa '+s.isa+' --out cpu-c</pre><p>Load cpu-c/program.elf here and inspect the return value in x10. Use a new directory on each run.</p></details>'+
    '<textarea id="cpuAsm" aria-label="RISC-V program" spellcheck="false" rows="11">'+esc(cpuSource(s))+'</textarea>'+
    '<div class="ic-actions"><button id="cpuReset">Assemble &amp; reset</button><button id="cpuStep">Step cycle</button><button id="cpuRetire">Step instruction</button><button id="cpuRun">Run</button></div>'+
    '<div class="cpu-controls"><label>Break at PC or event<input id="cpuBreak" placeholder="0x0c or stall" title="A PC such as 0x0c, or an event: stall, branch or trap" value="'+esc(s.breakPc||'')+'"></label><label>Watch access'+CpuDraw.watchSelect(s)+'</label><label>Watch byte<input id="cpuWatch" placeholder="e.g. 512" value="'+esc(s.watch||'')+'"></label></div>'+
    '<div class="ic-actions"><button id="cpuSeeWaves">Waveforms</button><button id="cpuSeeCompare">Compare designs</button></div>'+
    '<p id="cpuNotice" role="alert"></p><p>Use x0–x31, labels, decimal, 0x, 0b or eight-digit machine words. Branch offsets are in bytes. Data RAM is 4 KiB, little endian. EBREAK and ECALL stop on a trap.</p>'+
    '<details><summary>Machine code &amp; disassembly</summary><div id="cpuWords"></div></details></section>'+
    '<section class="ic-box"><h3>Datapath</h3><div id="cpuDiagram"></div></section></div>'+
    '<div class="pb-split" style="margin-top:12px"><section class="ic-box"><h3>Registers &amp; memory</h3><div id="cpuValues"></div></section>'+
    '<section class="ic-box"><h3>Pipeline history</h3><div id="cpuHistory"></div></section></div>';
  const edit=ui('cpuAsm');
  ui('cpuSeeWaves').onclick=()=>cpuGo('waves');
  ui('cpuSeeCompare').onclick=()=>cpuGo('compare');
  ui('cpuBreak').oninput=e=>s.breakPc=e.target.value.trim();
  ui('dgAccess').onchange=e=>s.access=e.target.value;
  ui('cpuWatch').oninput=e=>s.watch=e.target.value.trim();
  const file=ui('cpuElf');
  ui('cpuLoad').onclick=()=>file.click();
  file.onchange=async()=>{
    const elf=file.files[0];
    if (!elf) return;
    try {
      if (elf.size>4194304) throw Error('ELF file limit is 4 MiB');
      const asm=cpuElf(new Uint8Array(await elf.arrayBuffer()));
      if (!edit.isConnected) return;
      edit.value=asm; edit.oninput(); run(0);
      if (cpuSimObj) ui('cpuNotice').textContent='Loaded '+elf.name+' · select the matching ISA in the core bar above.';
    } catch(e) { if (edit.isConnected) ui('cpuNotice').textContent=e.message; }
    file.value='';
  };
  let shownRegs=null;
  function clear() {
    cpuSimObj=null; shownRegs=null;
    for(const id of ['Words','Diagram','Values','History']) ui('cpu'+id).textContent='';
  }
  edit.oninput=()=>{
    s.asm=edit.value;
    clear();
    ui('cpuNotice').textContent='Edited · Step or Run assembles from the beginning.';
    if (ui('cpuSimSel').value) ui('cpuSimSel').add(new Option('Custom program','',false,true),0);
  };
  ui('cpuSimSel').onchange=e=>{
    if (!e.target.value) return;
    s.simProg=e.target.value; if (s.simProg==='dot') s.isa='RV32IM'; delete s.asm; cpuSimObj=null; renderCpu();
  };
  function run(count,instruction=false) {
    try {
      const {sim,notice}=CpuDraw.program(s,count,instruction);
      if (!ui('cpuWords').firstChild)
        ui('cpuWords').innerHTML=icTable(['PC','Word','Instruction'],sim.prog.map(i=>[cpuHex(i.pc),cpuHex(i.word),i.text]));
      ui('cpuNotice').textContent=notice;
      cpuDiagram(sim,s);
      const val=n=>cpuHex(n);
      // Registers that changed since the values last shown are marked, so a step shows what it wrote.
      const changed=shownRegs?Array.from(sim.regs,(v,i)=>v!==shownRegs[i]):[];
      shownRegs=Array.from(sim.regs);
      const words=Array.from(sim.mem,(v,i)=>v?[val(i*4),val(v),v|0]:null).filter(Boolean);
      ui('cpuValues').innerHTML='<div class="cpu-regs">'+Array.from({length:32},(_,i)=>'<div class="cpu-reg'+(changed[i]?' cpu-reg-new':'')+(sim.regs[i]?'':' cpu-reg-zero')+
          '" title="x'+i+' ('+cpuAbiNames[i]+') = '+(sim.regs[i]|0)+'"><small>x'+i+' <span>'+cpuAbiNames[i]+'</span></small><b>'+val(sim.regs[i])+'</b></div>').join('')+'</div>'+
        '<p class="cpu-reg-key"><span class="cpu-reg-key-new">Changed by the last step</span> · zero values are dimmed · hover a register for its signed value</p>'+
        '<h4>Data memory</h4>'+(words.length?icTable(['Byte address','Word','Signed'],words):'<p class="u-mut">Every word is zero.</p>');
      if (sim.cycle) CpuDraw.trace(ui('cpuHistory'),run);
      else ui('cpuHistory').innerHTML='<p class="cpu-empty">Step or Run to fill the pipeline. Each row is an instruction and each column a cycle; held, flushed and forwarded stages are marked.</p>';
    } catch(e) { clear(); ui('cpuNotice').textContent=e.message; }
  }
  ui('cpuStep').onclick=()=>run(1);
  ui('cpuRetire').onclick=()=>run(4096,true);
  ui('cpuRun').onclick=()=>run(4096);
  ui('cpuReset').onclick=()=>{ clear(); run(0); };
  run(0);
}

const cpuAbiNames=['zero','ra','sp','gp','tp','t0','t1','t2','s0','s1','a0','a1','a2','a3','a4','a5','a6','a7','s2','s3','s4','s5','s6','s7','s8','s9','s10','s11','t3','t4','t5','t6'];
// The whole program run to completion on this core and its caches, once per program and configuration.
const cpuMeasureCache=new Map();
function cpuMeasuredLine(s) {
  const key=JSON.stringify([cpuSource(s),s.isa,s.stages,s.forwarding,s.bpred,s.multiplier,s.icacheKb,s.dcacheKb,s.ways,s.lineBytes,s.busBytes,s.replacement,s.missPenalty]);
  if (!cpuMeasureCache.has(key)) { let m=null; try { m=cpuMeasure(s); } catch {} cpuMeasureCache.clear(); cpuMeasureCache.set(key,m); }
  const m=cpuMeasureCache.get(key);
  return m?'<p class="cpu-measured">'+cpuBasis('Measured','').html+'<strong>'+m.cpi.toFixed(2)+' CPI</strong> for the whole program with cache waits · '+
    m.coreCpi.toFixed(2)+' without · '+m.retired+' instructions'+(m.trap?' · stops on '+esc(m.trap):'')+'</p>':'';
}
function cpuDiagram(sim,s) {
  const box=ui('cpuDiagram'), ev=cpuEvaluate(s);
  const keys=['IF','ID','EX','MEM','WB'], names=['Fetch','Decode','ALU','Data RAM','Writeback'];
  const active=sim.active||{IF:sim.prog[0]};
  const selected=box.dataset.stage||(active.EX?'EX':active.WB?'WB':active.MEM?'MEM':active.ID?'ID':'IF');
  const arrow=(d,on)=>'<path d="'+d+'" fill="none" stroke="'+(on?'var(--cyan)':'var(--muted)')+'" opacity="'+(on?1:.35)+'" stroke-width="2"/>';
  const map=keys.map((k,i)=>{
    const x=6+i*130, e=active[k], c=e?'var(--cyan)':'var(--muted)';
    return (i?arrow('M'+(x-20)+' 82h18l-5 -4m5 4l-5 4',!!e):'')+
      '<g role="button" tabindex="0" aria-label="Inspect '+names[i]+'" data-stage="'+k+'" transform="translate('+x+' 38)">'+
      '<rect width="110" height="88" rx="9" stroke="'+c+'" stroke-width="'+(selected===k?3:1)+'" fill="'+(selected===k?'#143834':'var(--bg)')+'"/>'+
      '<text x="55" y="22" fill="'+c+'">'+k+' · '+names[i]+'</text><text x="55" y="47" fill="var(--text)" font-size="15">'+(e?.op||'—')+'</text>'+
      '<text x="55" y="70" fill="var(--muted)">'+(e?cpuHex(e.pc):'idle')+'</text></g>';
  }).join('');
  const e=active[selected], stage=ev.stageMap[s.stages===1?0:keys.indexOf(selected)];
  const signals=e?[['PC',e.pc],['Word',e.word]]:[];
  if (e && selected!=='IF') {
    if ('RIHLSB'.includes(e.f)) signals.push(['x'+e.rs1,e.a??sim.regs[e.rs1]]);
    if ('RSB'.includes(e.f)) signals.push(['x'+e.rs2,e.b??sim.regs[e.rs2]]);
    if ('IHLSBJU'.includes(e.f)) signals.push(['Immediate',e.imm]);
    if (e.size && e.addr!=null) signals.push(['Address',e.addr]);
    if (e.taken) signals.push(['Target',e.target]);
    if (e.rd && e.val!=null && !e.trap && !(e.size&&selected==='EX')) signals.push(['→ x'+e.rd,e.val]);
  }
  box.innerHTML='<p aria-live="polite"><strong>'+(sim.done?sim.trap?'Trapped':'Complete':sim.cycle?'Paused':'Ready')+'</strong> · Cycle '+sim.cycle+' · Retired '+sim.retired+' · Stalls '+sim.stalls+' · Flushes '+sim.flushes+' · CPI so far '+(sim.retired?(sim.cycle/sim.retired).toFixed(2):'-')+'</p>'+cpuMeasuredLine(s)+
    '<div class="scroll-x"><svg class="cpu-map" viewBox="0 0 642 174" font-size="12" text-anchor="middle" aria-label="RV32I datapath">'+
    arrow('M321 38V12H61V36l-4 -5m4 5l4 -5',active.EX?.taken)+
    map+arrow('M581 126V154H191V128l-4 5m4 -5l4 5',active.WB?.rd && !active.WB.trap)+
    (s.stages===5&&s.forwarding?arrow('M451 126V140H321V128l-4 5m4 -5l4 5',sim.event.includes('MEM →')):'')+
    (s.stages===5&&s.forwarding?arrow('M598 126V165H306V128l-4 5m4 -5l4 5',sim.event.includes('WB →')):'')+
    '</svg></div><output>'+esc(sim.event||'Select a stage to inspect its signals.')+'</output>'+
    '<h4>'+selected+' · '+esc(e?.text||'Idle')+'</h4>'+
    icTable(['Signal','Hex','Signed','Binary'],signals.map(([k,v])=>[k,cpuHex(v),v|0,(v>>>0).toString(2).padStart(32,'0')]))+
    '<p>'+(s.stages===1?'Whole cycle':stage.name)+' · '+stage.fo4+' FO4 · '+(cpuStagePs(ev.nd,stage.fo4,s.stages===1)*ev.stageScale/1000).toFixed(2)+' ns '+(ev.synthesis&&stage===ev.critStage?'synthesized':'estimated')+(stage===ev.critStage?' · critical path':'')+'</p>';
  box.querySelectorAll('g[data-stage]').forEach(g=>{
    g.onclick=()=>{ box.dataset.stage=g.dataset.stage; cpuDiagram(sim,s); };
    g.onkeydown=event=>{ if(['Enter',' '].includes(event.key)){ event.preventDefault(); g.onclick(); box.querySelector('[data-stage="'+box.dataset.stage+'"]').focus(); } };
  });
}

function cpuExports(body,s) {
  const files={sv_core:'rv32i_core.sv',sv_tb:'tb_rv32i.sv',hex:'program.hex',asm:'program.s',sdc:'rv32i_core.sdc',librelane:'config.json'};
  RtlStudio.open(body,s,files);
  ui('cpuCmd').textContent='node scripts/cpu-cli.cjs --file program.s --stages '+s.stages+(s.stages===5&&!s.forwarding?' --no-forwarding':'')+' --isa '+s.isa+' --adder '+s.adder+' --multiplier '+s.multiplier+' --shifter '+s.shifter+
    ' --compare --icache '+s.icacheKb+' --dcache '+s.dcacheKb+' --ways '+s.ways+' --line '+s.lineBytes+
    ' --penalty '+s.missPenalty+' --bus '+s.busBytes+' --replacement '+s.replacement+' --mhz '+s.targetMhz+' --node '+s.node+' --out cpu-build --verify --synth --formal';
}
