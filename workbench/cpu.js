// CPU Architecture, Pipeline, Cache & RV32I RTL Design Workbench
// 100% offline analytical PPA, FO4 timing, cycle-accurate RV32I pipeline stepper,
// and synthesizable SystemVerilog + SDC + LibreLane exporters.

const cpuNodes = {
  sky130: { name: 'SKY130 (130 nm)', pdk: 'sky130A', vdd: 1.8, fo4Ps: 65, flopPs: 220, skewPs: 120, kgePerMm2: 140, sramMbPerMm2: 1.6, cGateFf: 1.8, leakNwPerGe: 0.12 },
  gf180:  { name: 'GF180MCU (180 nm)', pdk: 'gf180mcuD', vdd: 3.3, fo4Ps: 110, flopPs: 340, skewPs: 160, kgePerMm2: 70, sramMbPerMm2: 0.75, cGateFf: 3.2, leakNwPerGe: 0.08 },
  n65:    { name: '65 nm LP', pdk: 'generic65', vdd: 1.2, fo4Ps: 28, flopPs: 110, skewPs: 65, kgePerMm2: 520, sramMbPerMm2: 6.0, cGateFf: 0.75, leakNwPerGe: 0.65 },
  n28:    { name: '28 nm HPC', pdk: 'generic28', vdd: 0.9, fo4Ps: 13, flopPs: 58, skewPs: 35, kgePerMm2: 2400, sramMbPerMm2: 26.0, cGateFf: 0.34, leakNwPerGe: 2.8 }
};

const cpuIsas = {
  RV32I:   { bits: 32, baseKge: 14, mulKge: 0,  fpKge: 0,  aluFo4: 18, decFo4: 10, cmPerIpc: 2.35 },
  RV32IM:  { bits: 32, baseKge: 15, mulKge: 7,  fpKge: 0,  aluFo4: 20, decFo4: 11, cmPerIpc: 2.95 },
  RV32IMC: { bits: 32, baseKge: 17, mulKge: 7,  fpKge: 0,  aluFo4: 20, decFo4: 13, cmPerIpc: 3.05 },
  RV64GC:  { bits: 64, baseKge: 42, mulKge: 16, fpKge: 38, aluFo4: 24, decFo4: 15, cmPerIpc: 3.45 }
};

function cpuDefaults() {
  return {
    meta: { name: 'SKY130 RV32IM Core', rev: 'Rev A' },
    node: 'sky130',
    isa: 'RV32IM',
    stages: 5,
    forwarding: true,
    bpred: 'bht2',      // none | static | bht2
    targetMhz: 100,
    alpha: 0.18,
    icacheKb: 4,
    dcacheKb: 4,
    ways: 2,
    lineBytes: 32,
    missPenalty: 12,
    simProg: 'sum10'
  };
}

const cpuPresets = {
  tiny: () => ({ ...cpuDefaults(), meta: { name: 'Tiny RV32I MCU', rev: 'Rev A' }, node: 'sky130', isa: 'RV32I', stages: 3, forwarding: true, bpred: 'static', targetMhz: 50, icacheKb: 0, dcacheKb: 0 }),
  bal:  () => cpuDefaults(),
  n65:  () => ({ ...cpuDefaults(), meta: { name: '65 nm Embedded Core', rev: 'Rev A' }, node: 'n65', isa: 'RV32IMC', stages: 5, forwarding: true, bpred: 'bht2', targetMhz: 250, icacheKb: 16, dcacheKb: 16, ways: 4 }),
  n28:  () => ({ ...cpuDefaults(), meta: { name: '28 nm App Core', rev: 'Rev A' }, node: 'n28', isa: 'RV64GC', stages: 7, forwarding: true, bpred: 'bht2', targetMhz: 900, icacheKb: 32, dcacheKb: 32, ways: 4, lineBytes: 64 })
};

let cpuState = cpuDefaults();
let cpuTask = 'dashboard';
const cpuTasks = {
  dashboard: { label: 'PPA & Timing' },
  cache:     { label: 'Cache & SRAM' },
  sim:       { label: 'RV32I Stepper' },
  rtl:       { label: 'RTL & LibreLane' }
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

function cpuEvaluate(s) {
  const nd = cpuNodes[s.node] || cpuNodes.sky130;
  const isa = cpuIsas[s.isa] || cpuIsas.RV32IM;
  const st = Math.max(1, Math.min(7, +s.stages || 5));

  // Stage FO4 depths (scaled by pipeline depth)
  const scale = st === 1 ? 2.6 : st === 3 ? 1.45 : st === 5 ? 1.0 : 0.74;
  const fwdFo4 = s.forwarding ? 3 : 0;
  const stageMap = st === 1
    ? [{ name: 'Single-Cycle (IF+ID+EX+MEM+WB)', fo4: Math.round((isa.decFo4 + isa.aluFo4 + 16) * 1.05) }]
    : st === 3
      ? [
          { name: 'IF / ID', fo4: Math.round((12 + isa.decFo4) * 0.92) },
          { name: 'EX / ALU', fo4: Math.round((isa.aluFo4 + fwdFo4 + 4) * 1.05) },
          { name: 'MEM / WB', fo4: Math.round((16 + (s.dcacheKb > 0 ? 4 : 0)) * 0.95) }
        ]
      : st === 5
        ? [
            { name: 'IF (Fetch)', fo4: 14 + (s.icacheKb > 0 ? 4 : 0) },
            { name: 'ID (Decode/RF)', fo4: isa.decFo4 + 5 },
            { name: 'EX (ALU/Fwd)', fo4: isa.aluFo4 + fwdFo4 },
            { name: 'MEM (D$/LSU)', fo4: 15 + (s.dcacheKb > 0 ? 5 : 0) },
            { name: 'WB (Commit)', fo4: 9 }
          ]
        : [
            { name: 'IF1 (PC/BP)', fo4: 11 },
            { name: 'IF2 (I$ Tag)', fo4: 13 + (s.icacheKb > 16 ? 2 : 0) },
            { name: 'ID (Decode)', fo4: Math.round(isa.decFo4 * 0.85) },
            { name: 'RR (RegRead)', fo4: 11 },
            { name: 'EX (ALU/Fwd)', fo4: Math.round((isa.aluFo4 + fwdFo4) * 0.78) },
            { name: 'MEM (D$)', fo4: 14 + (s.dcacheKb > 16 ? 2 : 0) },
            { name: 'WB (Commit)', fo4: 8 }
          ];

  const critStage = stageMap.reduce((a, b) => b.fo4 > a.fo4 ? b : a, stageMap[0]);
  const critPs = critStage.fo4 * nd.fo4Ps + nd.flopPs + nd.skewPs;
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
  const pipeKge = st * (isa.bits === 64 ? 2.8 : 1.4) + (s.bpred === 'bht2' ? 2.5 : 0) + (s.forwarding ? 1.8 : 0);
  const rfKge = isa.bits === 64 ? 11.5 : 5.8;
  const logicKge = isa.baseKge + isa.mulKge + isa.fpKge + pipeKge + rfKge;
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
    nd, isa, stageMap, critStage, critNs, targetNs, slackNs, fmaxMhz,
    timingPass: slackNs >= 0,
    ic, dc, cpi, ipc, mips, coremarkPerMhz, coremark,
    loadUseStall, branchStall, memStall,
    logicKge, logicAreaMm2, sramAreaMm2, totalAreaMm2,
    dynLogicMw, clkMw, sramDynMw, leakMw, totalMw, mipsPerMw, pjPerInstr
  };
}

// ---------- Mini RV32I Assembler & 5-Stage Pipeline Simulator ----------
const cpuSimPrograms = {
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

function cpuRegNum(tok) {
  const m = String(tok || '').trim().match(/^x(\d+)$/i);
  if (!m) throw Error('Invalid register: ' + tok);
  const n = +m[1];
  if (n < 0 || n > 31) throw Error('Register out of range: ' + tok);
  return n;
}

function cpuAssemble(src) {
  const raw = src.split(/\r?\n/).map(l => l.replace(/[#;].*$/, '').trim()).filter(Boolean);
  const labels = {}, lines = [];
  for (const l of raw) {
    const m = l.match(/^([A-Za-z_]\w*):(.*)$/);
    if (m) {
      labels[m[1]] = lines.length;
      if (m[2].trim()) lines.push(m[2].trim());
    } else lines.push(l);
  }
  return lines.map((line, pc) => {
    const parts = line.replace(/,/g, ' ').trim().split(/\s+/);
    const op = parts[0].toUpperCase();
    if (['ADD', 'SUB', 'AND', 'OR', 'XOR'].includes(op)) {
      return { pc, op, rd: cpuRegNum(parts[1]), rs1: cpuRegNum(parts[2]), rs2: cpuRegNum(parts[3]), imm: 0, text: line };
    }
    if (['ADDI', 'SLLI', 'SRLI'].includes(op)) {
      return { pc, op, rd: cpuRegNum(parts[1]), rs1: cpuRegNum(parts[2]), rs2: 0, imm: parseInt(parts[3], 10) || 0, text: line };
    }
    if (op === 'LW' || op === 'SW') {
      const mo = (parts[2] || '').match(/^([+-]?\d+)\((x\d+)\)$/i);
      if (!mo) throw Error('Expected imm(xN) in: ' + line);
      const r1 = cpuRegNum(parts[1]), base = cpuRegNum(mo[2]), imm = parseInt(mo[1], 10);
      return op === 'LW'
        ? { pc, op, rd: r1, rs1: base, rs2: 0, imm, text: line }
        : { pc, op, rd: 0, rs1: base, rs2: r1, imm, text: line };
    }
    if (['BEQ', 'BNE', 'BLT'].includes(op)) {
      const target = labels[parts[3]] != null ? labels[parts[3]] : parseInt(parts[3], 10);
      if (!Number.isFinite(target)) throw Error('Unknown branch label: ' + parts[3]);
      return { pc, op, rd: 0, rs1: cpuRegNum(parts[1]), rs2: cpuRegNum(parts[2]), imm: target, text: line };
    }
    throw Error('Unsupported RV32I op: ' + op);
  });
}

function cpuCreateSim(asm, forwarding = true) {
  const prog = cpuAssemble(asm);
  return {
    prog, forwarding, pc: 0, cycle: 0, retired: 0, stalls: 0, flushes: 0, done: false,
    regs: new Int32Array(32), mem: new Int32Array(64),
    pipe: { IF: null, ID: null, EX: null, MEM: null, WB: null },
    trace: []
  };
}

function cpuStepSim(sim) {
  if (sim.done || sim.cycle > 250) { sim.done = true; return sim; }
  sim.cycle++;
  const p = sim.pipe;

  // 1. WB commits previous MEM
  if (p.MEM) {
    if (p.MEM.rd) sim.regs[p.MEM.rd] = p.MEM.val | 0;
    sim.regs[0] = 0;
    sim.retired++;
  }
  const nextWB = p.MEM;

  // 2. MEM executes previous EX memory access
  let nextMEM = null;
  if (p.EX) {
    const e = { ...p.EX };
    if (e.op === 'LW') e.val = sim.mem[(e.addr >> 2) & 63] | 0;
    else if (e.op === 'SW') sim.mem[(e.addr >> 2) & 63] = e.storeVal | 0;
    nextMEM = e;
  }

  // 3. Hazard detection on ID
  let stall = false;
  if (p.ID) {
    const usesRs1 = p.ID.rs1 !== 0;
    const usesRs2 = ['ADD', 'SUB', 'AND', 'OR', 'XOR', 'SW', 'BEQ', 'BNE', 'BLT'].includes(p.ID.op) && p.ID.rs2 !== 0;
    const conflict = stage => stage && stage.rd && ((usesRs1 && stage.rd === p.ID.rs1) || (usesRs2 && stage.rd === p.ID.rs2));
    if (sim.forwarding) {
      if (p.EX && p.EX.op === 'LW' && conflict(p.EX)) stall = true; // 1-cycle load-use bubble
    } else {
      if (conflict(p.EX) || conflict(p.MEM)) stall = true;         // no forwarding: wait for WB
    }
  }

  // 4. EX executes ID (if not stalled)
  let nextEX = null, flush = false;
  if (p.ID && !stall) {
    const ins = p.ID;
    const readReg = r => {
      if (!r) return 0;
      if (sim.forwarding) {
        if (nextMEM && nextMEM.rd === r) return nextMEM.val | 0;
        if (nextWB && nextWB.rd === r) return nextWB.val | 0;
      }
      return sim.regs[r] | 0;
    };
    const v1 = readReg(ins.rs1), v2 = readReg(ins.rs2);
    let val = 0, addr = 0, taken = false;
    if (ins.op === 'ADDI') val = (v1 + ins.imm) | 0;
    else if (ins.op === 'ADD') val = (v1 + v2) | 0;
    else if (ins.op === 'SUB') val = (v1 - v2) | 0;
    else if (ins.op === 'AND') val = v1 & v2;
    else if (ins.op === 'OR') val = v1 | v2;
    else if (ins.op === 'XOR') val = v1 ^ v2;
    else if (ins.op === 'SLLI') val = v1 << (ins.imm & 31);
    else if (ins.op === 'SRLI') val = v1 >>> (ins.imm & 31);
    else if (ins.op === 'LW' || ins.op === 'SW') addr = (v1 + ins.imm) | 0;
    else if (ins.op === 'BEQ') taken = v1 === v2;
    else if (ins.op === 'BNE') taken = v1 !== v2;
    else if (ins.op === 'BLT') taken = v1 < v2;
    nextEX = { ...ins, val, addr, storeVal: v2 };
    if (taken) {
      sim.pc = ins.imm;
      flush = true;
      sim.flushes++;
    }
  }

  // 5. ID & IF advance
  let nextID = stall ? p.ID : (flush ? null : p.IF);
  let nextIF = stall ? p.IF : (sim.pc < sim.prog.length ? sim.prog[sim.pc++] : null);
  if (stall) sim.stalls++;

  sim.pipe = { IF: nextIF, ID: nextID, EX: nextEX, MEM: nextMEM, WB: nextWB };
  sim.trace.push({
    cycle: sim.cycle,
    IF: nextIF ? nextIF.op : '·',
    ID: nextID ? (stall ? 'STALL' : nextID.op) : '·',
    EX: nextEX ? nextEX.op : (flush ? 'FLUSH' : '·'),
    MEM: nextMEM ? nextMEM.op : '·',
    WB: nextWB ? nextWB.op : '·'
  });
  if (sim.trace.length > 24) sim.trace.shift();
  if (!nextIF && !nextID && !nextEX && !nextMEM && !nextWB) sim.done = true;
  return sim;
}

// ---------- Synthesizable RV32I Core, Testbench, SDC & LibreLane Exporters ----------
function cpuExportCode(s, fmt) {
  const nd = cpuNodes[s.node] || cpuNodes.sky130;
  const periodNs = (1000 / Math.max(1, s.targetMhz)).toFixed(2);
  if (fmt === 'sdc') {
    const ioNs = (periodNs * 0.2).toFixed(2);
    return `# OpenSTA / LibreLane SDC Timing Constraints — ${s.meta.name} (${nd.name})\n` +
      `create_clock -name clk -period ${periodNs} [get_ports clk]\n` +
      `set_clock_uncertainty ${(nd.skewPs / 1000).toFixed(3)} [get_clocks clk]\n` +
      `set_input_delay  -clock clk -max ${ioNs} [remove_from_collection [all_inputs] [get_ports clk]]\n` +
      `set_output_delay -clock clk -max ${ioNs} [all_outputs]\n`;
  }
  if (fmt === 'librelane') {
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
  if (fmt === 'sv_tb') {
    return `// Self-checking RV32I Testbench — runs sum(1..10) = 55 into x3 & DMEM[0]
module tb_rv32i;
  reg clk = 0, rst_n = 0;
  wire [31:0] imem_addr, dmem_addr, dmem_wdata, dbg_x3;
  wire dmem_we;
  reg  [31:0] imem [0:15];
  reg  [31:0] dmem [0:15];
  wire [31:0] imem_rdata = imem[imem_addr[5:2]];
  wire [31:0] dmem_rdata = dmem[dmem_addr[5:2]];

  rv32i_core dut (
    .clk(clk), .rst_n(rst_n),
    .imem_addr(imem_addr), .imem_rdata(imem_rdata),
    .dmem_addr(dmem_addr), .dmem_wdata(dmem_wdata), .dmem_we(dmem_we), .dmem_rdata(dmem_rdata),
    .dbg_x3(dbg_x3)
  );

  always #5 clk = ~clk;
  always @(posedge clk) if (dmem_we) dmem[dmem_addr[5:2]] <= dmem_wdata;

  integer k;
  initial begin
    for (k = 0; k < 16; k = k + 1) begin imem[k] = 32'h00000013; dmem[k] = 32'd0; end
    // RV32I machine code: sum 1..10 -> x3 = 55, SW x3, 0(x0)
    imem[0] = 32'h00a00093; // ADDI x1, x0, 10
    imem[1] = 32'h00100113; // ADDI x2, x0, 1
    imem[2] = 32'h00000193; // ADDI x3, x0, 0
    imem[3] = 32'h002181b3; // ADD  x3, x3, x2
    imem[4] = 32'h00110113; // ADDI x2, x2, 1
    imem[5] = 32'hfe114ce3; // BLT  x2, x1, -8 (to imem[3])
    imem[6] = 32'h001181b3; // ADD  x3, x3, x1
    imem[7] = 32'h00302023; // SW   x3, 0(x0)
    imem[8] = 32'h0000006f; // JAL  x0, 0 (halt)

    #12 rst_n = 1;
    repeat (60) @(posedge clk);
    #1;
    if (dbg_x3 !== 32'd55 || dmem[0] !== 32'd55) begin
      $display("FAIL RV32I x3=%0d dmem0=%0d", dbg_x3, dmem[0]);
      $fatal(1);
    end
    $display("PASS RV32I x3=%0d dmem0=%0d", dbg_x3, dmem[0]);
    $finish;
  end
endmodule
`;
  }
  // Synthesizable RV32I core (Verilator & iverilog -g2012 clean)
  return `// Synthesizable RV32I Processor Core — ${s.meta.name} (${nd.name})
// Target: ${s.targetMhz} MHz | ISA: ${s.isa}
module rv32i_core (
  input  logic        clk,
  input  logic        rst_n,
  output logic [31:0] imem_addr,
  input  logic [31:0] imem_rdata,
  output logic [31:0] dmem_addr,
  output logic [31:0] dmem_wdata,
  output logic        dmem_we,
  input  logic [31:0] dmem_rdata,
  output logic [31:0] dbg_x3
);
  logic [31:0] pc, next_pc;
  logic [31:0] rf [0:31];

  wire [31:0] ins  = imem_rdata;
  wire [6:0]  op   = ins[6:0];
  wire [4:0]  rd   = ins[11:7];
  wire [2:0]  f3   = ins[14:12];
  wire [4:0]  rs1  = ins[19:15];
  wire [4:0]  rs2  = ins[24:20];
  wire [6:0]  f7   = ins[31:25];

  wire [31:0] imm_i = {{20{ins[31]}}, ins[31:20]};
  wire [31:0] imm_s = {{20{ins[31]}}, ins[31:25], ins[11:7]};
  wire [31:0] imm_b = {{19{ins[31]}}, ins[31], ins[7], ins[30:25], ins[11:8], 1'b0};
  wire [31:0] imm_u = {ins[31:12], 12'b0};
  wire [31:0] imm_j = {{11{ins[31]}}, ins[31], ins[19:12], ins[20], ins[30:21], 1'b0};

  wire [31:0] r1 = (rs1 == 5'd0) ? 32'd0 : rf[rs1];
  wire [31:0] r2 = (rs2 == 5'd0) ? 32'd0 : rf[rs2];
  wire [31:0] alu_b = (op == 7'b0110011) ? r2 : (op == 7'b0100011) ? imm_s : imm_i;

  logic [31:0] alu_y, wb_data;
  logic        br_taken, rf_we;

  always_comb begin
    alu_y = r1 + alu_b;
    if (op == 7'b0110011 || op == 7'b0010011) begin
      case (f3)
        3'b000: alu_y = (op == 7'b0110011 && f7[5]) ? (r1 - alu_b) : (r1 + alu_b);
        3'b001: alu_y = r1 << alu_b[4:0];
        3'b010: alu_y = ($signed(r1) < $signed(alu_b)) ? 32'd1 : 32'd0;
        3'b100: alu_y = r1 ^ alu_b;
        3'b101: alu_y = f7[5] ? ($signed(r1) >>> alu_b[4:0]) : (r1 >> alu_b[4:0]);
        3'b110: alu_y = r1 | alu_b;
        3'b111: alu_y = r1 & alu_b;
        default: alu_y = r1 + alu_b;
      endcase
    end
  end

  always_comb begin
    br_taken = 1'b0;
    if (op == 7'b1100011) begin
      case (f3)
        3'b000: br_taken = (r1 == r2);
        3'b001: br_taken = (r1 != r2);
        3'b100: br_taken = ($signed(r1) < $signed(r2));
        3'b101: br_taken = ($signed(r1) >= $signed(r2));
        default: br_taken = 1'b0;
      endcase
    end
  end

  always_comb begin
    next_pc = pc + 32'd4;
    if (op == 7'b1101111) next_pc = pc + imm_j;
    else if (op == 7'b1100111) next_pc = (r1 + imm_i) & ~32'd1;
    else if (br_taken) next_pc = pc + imm_b;
  end

  always_comb begin
    rf_we = 1'b0;
    wb_data = alu_y;
    case (op)
      7'b0110011, 7'b0010011: rf_we = 1'b1;
      7'b0000011: begin rf_we = 1'b1; wb_data = dmem_rdata; end
      7'b0110111: begin rf_we = 1'b1; wb_data = imm_u; end
      7'b0010111: begin rf_we = 1'b1; wb_data = pc + imm_u; end
      7'b1101111, 7'b1100111: begin rf_we = 1'b1; wb_data = pc + 32'd4; end
      default: rf_we = 1'b0;
    endcase
  end

  assign imem_addr  = pc;
  assign dmem_addr  = alu_y;
  assign dmem_wdata = r2;
  assign dmem_we    = (op == 7'b0100011);
  assign dbg_x3     = rf[3];

  integer i;
  always_ff @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      pc <= 32'd0;
      for (i = 0; i < 32; i = i + 1) rf[i] <= 32'd0;
    end else begin
      pc <= next_pc;
      if (rf_we && rd != 5'd0) rf[rd] <= wb_data;
    end
  end
endmodule
`;
}

// ---------- Browser UI ----------
let cpuSimObj = null;

function cpuGo(task) {
  cpuTask = cpuTasks[task] ? task : 'dashboard';
  if (state.tab !== 'cpu') switchTab('cpu');
  else { renderCpu(); updateHash(); }
}

function cpuStageSvg(ev) {
  const W = 560, H = 36 + ev.stageMap.length * 34;
  const maxNs = Math.max(ev.targetNs * 1.15, ev.critNs * 1.15, 1);
  const tx = 175 + 340 * (ev.targetNs / maxNs);
  const bars = ev.stageMap.map((st, i) => {
    const ns = (st.fo4 * ev.nd.fo4Ps + ev.nd.flopPs + ev.nd.skewPs) / 1000;
    const w = Math.max(4, 340 * (ns / maxNs));
    const y = 18 + i * 34;
    const col = ns > ev.targetNs ? '#ef4444' : ns > ev.targetNs * 0.85 ? '#f59e0b' : 'var(--cyan)';
    return `<text x="168" y="${y + 16}" text-anchor="end" fill="var(--text)" font-size="12">${esc(st.name)}</text>` +
      `<rect x="175" y="${y + 3}" width="${w.toFixed(1)}" height="18" rx="4" fill="${col}" opacity="0.85"/>` +
      `<text x="${(181 + w).toFixed(1)}" y="${y + 16}" fill="var(--muted)" font-size="11">${st.fo4} FO4 · ${ns.toFixed(2)} ns</text>`;
  }).join('');
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Pipeline stage timing" style="width:100%;max-width:640px">` +
    bars +
    `<line x1="${tx.toFixed(1)}" y1="10" x2="${tx.toFixed(1)}" y2="${H - 12}" stroke="#f59e0b" stroke-width="1.8" stroke-dasharray="4 3"/>` +
    `<text x="${(tx + 4).toFixed(1)}" y="${H - 2}" fill="#f59e0b" font-size="11">Target ${ev.targetNs.toFixed(2)} ns (${ev.fmaxMhz >= 1000 ? (ev.fmaxMhz / 1000).toFixed(2) + ' GHz' : ev.fmaxMhz.toFixed(0) + ' MHz max'})</text></svg>`;
}

function renderCpu() {
  const v = ui('cpu-view'), s = cpuState, ev = cpuEvaluate(s);
  v.innerHTML = '<div class="ic-title"><h2>CPU &amp; Digital Processor Workbench</h2><span>RISC-V microarchitecture, FO4 timing, cache &amp; RTL</span>' +
    '<button id="cpuPreTiny">Tiny RV32I</button><button id="cpuPreBal">SKY130 RV32IM</button><button id="cpuPre65">65nm Core</button><button id="cpuPre28">28nm RV64GC</button></div>' +
    '<nav class="ic-tabs" aria-label="CPU design views">' +
    Object.entries(cpuTasks).map(([k, t]) => `<button data-cputask="${k}" aria-pressed="${cpuTask === k}">${t.label}</button>`).join('') +
    '</nav><div id="cpuBody"></div>' +
    '<p class="ic-source">FO4 delay, CPI, cache AMAT and power are analytical estimates for architectural exploration. Verify final timing and area with Yosys, OpenROAD/LibreLane and OpenSTA.</p>';

  ui('cpuPreTiny').onclick = () => { cpuState = cpuPresets.tiny(); renderCpu(); };
  ui('cpuPreBal').onclick  = () => { cpuState = cpuPresets.bal(); renderCpu(); };
  ui('cpuPre65').onclick   = () => { cpuState = cpuPresets.n65(); renderCpu(); };
  ui('cpuPre28').onclick   = () => { cpuState = cpuPresets.n28(); renderCpu(); };
  v.querySelectorAll('[data-cputask]').forEach(b => b.onclick = () => cpuGo(b.dataset.cputask));

  const body = ui('cpuBody');
  if (cpuTask === 'dashboard') {
    body.innerHTML = '<div class="pb-split">' +
      '<section class="ic-box"><h3>Architecture &amp; Process Parameters</h3><div class="ic-grid">' +
        `<label>Process Node<select id="cpuNode">${Object.entries(cpuNodes).map(([k, n]) => icOption(k, n.name, s.node)).join('')}</select></label>` +
        `<label>ISA<select id="cpuIsa">${Object.keys(cpuIsas).map(k => icOption(k, k, s.isa)).join('')}</select></label>` +
        `<label>Pipeline Stages<select id="cpuStages">${[1, 3, 5, 7].map(n => icOption(n, n + (n === 1 ? ' (Single-cycle)' : ' stages'), s.stages)).join('')}</select></label>` +
        `<label>Branch Predictor<select id="cpuBpred">${icOption('none', 'None (stall)', s.bpred)}${icOption('static', 'Static (BTFN)', s.bpred)}${icOption('bht2', '2-bit BHT', s.bpred)}</select></label>` +
        `<label>Target Clock (MHz)<input id="cpuMhz" type="number" min="1" max="4000" step="10" value="${s.targetMhz}"></label>` +
        `<label>Activity Factor (α)<input id="cpuAlpha" type="number" min="0.02" max="0.6" step="0.02" value="${s.alpha}"></label>` +
        `<label>L1 I-Cache (KB)<input id="cpuIkb" type="number" min="0" max="256" step="4" value="${s.icacheKb}"></label>` +
        `<label>L1 D-Cache (KB)<input id="cpuDkb" type="number" min="0" max="256" step="4" value="${s.dcacheKb}"></label>` +
      '</div><label style="display:inline-flex;align-items:center;gap:6px;margin-top:10px"><input id="cpuFwd" type="checkbox"' + (s.forwarding ? ' checked' : '') + '>Data Forwarding / Bypass Network</label>' +
      '<h4 style="margin-top:14px">Pipeline Stage Critical-Path Breakdown</h4>' + cpuStageSvg(ev) + '</section>' +
      '<section class="ic-box"><h3>PPA, Timing &amp; Performance Signoff</h3>' +
        icTable(['Metric', 'Estimate', 'Status / Notes'], [
          ['Critical Path / fmax', `${ev.critNs.toFixed(2)} ns · ${ev.fmaxMhz.toFixed(0)} MHz`, ev.timingPass ? `PASS (+${ev.slackNs.toFixed(2)} ns slack)` : `FAIL (${ev.slackNs.toFixed(2)} ns slack) — ${ev.critStage.name}`],
          ['Effective CPI / IPC', `${ev.cpi.toFixed(2)} CPI · ${ev.ipc.toFixed(2)} IPC`, `Load-use +${ev.loadUseStall.toFixed(2)}, Br +${ev.branchStall.toFixed(2)}, Mem +${ev.memStall.toFixed(2)}`],
          ['Throughput & CoreMark', `${ev.mips.toFixed(1)} MIPS · ${ev.coremark.toFixed(0)} CM`, `${ev.coremarkPerMhz.toFixed(2)} CoreMark/MHz`],
          ['Core Logic Area', `${ev.logicKge.toFixed(1)} kGE · ${ev.logicAreaMm2.toFixed(3)} mm²`, `68% util @ ${ev.nd.kgePerMm2} kGE/mm²`],
          ['L1 SRAM + Total Die', `${ev.sramAreaMm2.toFixed(3)} mm² SRAM · ${ev.totalAreaMm2.toFixed(3)} mm²`, `${(ev.ic.totalKb + ev.dc.totalKb).toFixed(1)} KB total SRAM`],
          ['Total Power', `${ev.totalMw.toFixed(2)} mW`, `Dyn ${ev.dynLogicMw.toFixed(2)} + Clk ${ev.clkMw.toFixed(2)} + SRAM ${ev.sramDynMw.toFixed(2)} + Leak ${ev.leakMw.toFixed(3)} mW`],
          ['Energy Efficiency', `${ev.mipsPerMw.toFixed(1)} MIPS/mW`, `${ev.pjPerInstr.toFixed(1)} pJ / instruction`]
        ]) +
      '</section></div>';
    ui('cpuNode').onchange = e => { s.node = e.target.value; renderCpu(); };
    ui('cpuIsa').onchange = e => { s.isa = e.target.value; renderCpu(); };
    ui('cpuStages').onchange = e => { s.stages = +e.target.value; renderCpu(); };
    ui('cpuBpred').onchange = e => { s.bpred = e.target.value; renderCpu(); };
    ui('cpuFwd').onchange = e => { s.forwarding = e.target.checked; renderCpu(); };
    ui('cpuMhz').onchange = e => { if (e.target.valueAsNumber > 0) { s.targetMhz = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuAlpha').onchange = e => { if (e.target.valueAsNumber > 0) { s.alpha = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuIkb').onchange = e => { if (e.target.valueAsNumber >= 0) { s.icacheKb = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuDkb').onchange = e => { if (e.target.valueAsNumber >= 0) { s.dcacheKb = e.target.valueAsNumber; renderCpu(); } };
  } else if (cpuTask === 'cache') {
    body.innerHTML = '<div class="pb-split">' +
      '<section class="ic-box"><h3>L1 Cache &amp; SRAM Geometry</h3><div class="ic-grid">' +
        `<label>I-Cache Size (KB)<input id="cpuCI" type="number" min="0" max="256" step="4" value="${s.icacheKb}"></label>` +
        `<label>D-Cache Size (KB)<input id="cpuCD" type="number" min="0" max="256" step="4" value="${s.dcacheKb}"></label>` +
        `<label>Associativity<select id="cpuWays">${[1, 2, 4, 8].map(w => icOption(w, w + '-way', s.ways)).join('')}</select></label>` +
        `<label>Line Size (Bytes)<select id="cpuLine">${[16, 32, 64].map(b => icOption(b, b + ' B', s.lineBytes)).join('')}</select></label>` +
        `<label>Miss Penalty (cycles)<input id="cpuMissP" type="number" min="2" max="100" value="${s.missPenalty}"></label>` +
      '</div></section>' +
      '<section class="ic-box"><h3>Address Split, AMAT &amp; OpenRAM Macros</h3>' +
        icTable(['Cache', 'Sets', 'Tag / Idx / Off', 'Miss %', 'AMAT (cyc)', 'Total KB', 'Area (mm²)'], [
          ['L1 I$', ev.ic.sets, `${ev.ic.tagBits} / ${ev.ic.indexBits} / ${ev.ic.offsetBits}`, ev.ic.missRatePct.toFixed(2) + '%', ev.ic.amat.toFixed(3), ev.ic.totalKb.toFixed(2), ev.ic.areaMm2.toFixed(3)],
          ['L1 D$', ev.dc.sets, `${ev.dc.tagBits} / ${ev.dc.indexBits} / ${ev.dc.offsetBits}`, ev.dc.missRatePct.toFixed(2) + '%', ev.dc.amat.toFixed(3), ev.dc.totalKb.toFixed(2), ev.dc.areaMm2.toFixed(3)]
        ]) +
        `<p>OpenRAM 4 KB macro estimate: <strong>${ev.ic.macros + ev.dc.macros}</strong> macros (${ev.ic.macros} I$ + ${ev.dc.macros} D$) on ${ev.nd.name}.</p>` +
      '</section></div>';
    ui('cpuCI').onchange = e => { if (e.target.valueAsNumber >= 0) { s.icacheKb = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuCD').onchange = e => { if (e.target.valueAsNumber >= 0) { s.dcacheKb = e.target.valueAsNumber; renderCpu(); } };
    ui('cpuWays').onchange = e => { s.ways = +e.target.value; renderCpu(); };
    ui('cpuLine').onchange = e => { s.lineBytes = +e.target.value; renderCpu(); };
    ui('cpuMissP').onchange = e => { if (e.target.valueAsNumber > 0) { s.missPenalty = e.target.valueAsNumber; renderCpu(); } };
  } else if (cpuTask === 'sim') {
    const progObj = cpuSimPrograms[s.simProg] || cpuSimPrograms.sum10;
    if (!cpuSimObj) cpuSimObj = cpuCreateSim(progObj.asm, s.forwarding);
    const sim = cpuSimObj;
    const cpiSim = sim.retired > 0 ? (sim.cycle / sim.retired).toFixed(2) : '—';
    const regRows = Array.from({ length: 8 }, (_, i) => [
      `x${i}`, String(sim.regs[i]), `x${i + 8}`, String(sim.regs[i + 8])
    ]);
    body.innerHTML = '<div class="pb-split">' +
      '<section class="ic-box"><h3>RV32I Assembly &amp; Controls</h3>' +
        '<div class="ic-actions">' +
          `<select id="cpuSimSel" aria-label="RV32I sample program" style="width:auto">${Object.entries(cpuSimPrograms).map(([k, p]) => icOption(k, p.name, s.simProg)).join('')}</select>` +
          '<button id="cpuStep">Step</button><button id="cpuRun">Run to End</button><button id="cpuReset">Reset</button>' +
          '<label style="display:inline-flex;align-items:center;gap:5px"><input id="cpuSimFwd" type="checkbox"' + (sim.forwarding ? ' checked' : '') + '>Forwarding</label>' +
        '</div>' +
        `<textarea id="cpuAsm" aria-label="RV32I assembly program" rows="10" style="width:100%;margin-top:8px;font-family:ui-monospace,Menlo,monospace;font-size:12px;background:var(--bg);color:var(--cyan);padding:8px;border:var(--edge);border-radius:8px">${esc(progObj.asm)}</textarea>` +
        `<p>Cycle <strong>${sim.cycle}</strong> · Retired <strong>${sim.retired}</strong> · Stalls <strong>${sim.stalls}</strong> · Flushes <strong>${sim.flushes}</strong> · CPI <strong>${cpiSim}</strong> · DMEM[0]=<strong>${sim.mem[0]}</strong></p>` +
      '</section>' +
      '<section class="ic-box"><h3>5-Stage Pipeline Trace &amp; Registers (x0–x15)</h3>' +
        icTable(['Cyc', 'IF', 'ID', 'EX', 'MEM', 'WB'], sim.trace.slice(-10).map(t => [t.cycle, t.IF, t.ID, t.EX, t.MEM, t.WB])) +
        '<h4 style="margin-top:10px">Register File</h4>' +
        icTable(['Reg', 'Val', 'Reg', 'Val'], regRows) +
      '</section></div>';
    ui('cpuSimSel').onchange = e => { s.simProg = e.target.value; cpuSimObj = cpuCreateSim(cpuSimPrograms[s.simProg].asm, s.forwarding); renderCpu(); };
    ui('cpuSimFwd').onchange = e => { s.forwarding = e.target.checked; cpuSimObj = cpuCreateSim(ui('cpuAsm').value, s.forwarding); renderCpu(); };
    ui('cpuReset').onclick = () => { try { cpuSimObj = cpuCreateSim(ui('cpuAsm').value, s.forwarding); renderCpu(); } catch (err) { alert(err.message); } };
    ui('cpuStep').onclick = () => { cpuStepSim(cpuSimObj); renderCpu(); };
    ui('cpuRun').onclick = () => { for (let k = 0; k < 200 && !cpuSimObj.done; k++) cpuStepSim(cpuSimObj); renderCpu(); };
  } else {
    const fmt = body.dataset.fmt || 'sv_core';
    const code = cpuExportCode(s, fmt);
    const fname = { sv_core: 'rv32i_core.sv', sv_tb: 'tb_rv32i.sv', sdc: 'rv32i_core.sdc', librelane: 'config.json' }[fmt] || 'rv32i_core.sv';
    body.innerHTML = '<div class="ic-box"><h3>Synthesizable RV32I RTL, Testbench, SDC &amp; LibreLane Config</h3>' +
      '<div class="ic-actions">' +
        `<select id="cpuExpFmt" aria-label="CPU export format" style="width:auto">${icOption('sv_core', 'RV32I Core RTL (rv32i_core.sv)', fmt)}${icOption('sv_tb', 'Self-Checking Testbench (tb_rv32i.sv)', fmt)}${icOption('sdc', 'OpenSTA Constraints (rv32i_core.sdc)', fmt)}${icOption('librelane', 'LibreLane / OpenROAD (config.json)', fmt)}</select>` +
        '<button id="cpuExpCopy">Copy</button><button id="cpuExpDl">Download ' + fname + '</button>' +
      '</div>' +
      `<textarea id="cpuExpOut" aria-label="Generated CPU RTL or EDA file" readonly rows="18" style="width:100%;margin-top:10px;font-family:ui-monospace,Menlo,monospace;font-size:12px;background:var(--bg);color:var(--cyan);padding:10px;border:var(--edge);border-radius:8px">${esc(code)}</textarea></div>`;
    ui('cpuExpFmt').onchange = e => { body.dataset.fmt = e.target.value; renderCpu(); };
    ui('cpuExpCopy').onclick = () => { navigator.clipboard?.writeText(code); ui('cpuExpCopy').textContent = 'Copied'; setTimeout(() => { if (ui('cpuExpCopy')) ui('cpuExpCopy').textContent = 'Copy'; }, 1200); };
    ui('cpuExpDl').onclick = () => downloadText(fname, code, 'text/plain');
  }
}
