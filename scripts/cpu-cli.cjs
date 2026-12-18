#!/usr/bin/env node
// Reuse the browser's ISA, pipeline and RTL generator without a DOM.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const {parseArgs} = require('node:util');
const assert = require('node:assert/strict');

function loadCpu() {
  const code = ['cpuisa','cpurtl','cpulab','digital','cpu'].map(name =>
    fs.readFileSync(path.join(__dirname,'..','workbench',name+'.js'),'utf8')).join('\n');
  return vm.runInNewContext(code + '\n({Digital,cpuRtl,cpuEvaluate,cpuEvidence,cpuSynthesized,cpuIsas,cpuCompare,cpuMeasure,cpuValidateState,cpuUnitChoices,cpuElf,cpuSnapshot,cpuVcd,cpuExecutable,cpuCacheTrace,cpuDefaults,cpuNodes,cpuOps,cpuSimPrograms,cpuCreateSim,cpuStepSim,cpuHex,cpuExportCode,cpuAssemble,cpuDecode,cpuRunConfig,cpuPinConfig,cpuApplyPinConfig})');
}
const cpu = loadCpu();

function simulate(s,waves=[],pcs=[]) {
  const model = cpu.cpuCreateSim(s.asm,s.forwarding,s.stages,s.isa,{multiplier:s.multiplier});
  if (s.unit) model.arithmetic=s.unit.exec;
  if (s.branch) model.branch=s.branch.exec;
  if (s.hazard) model.hazard=s.hazard.exec;
  if (s.immgen) model.immgen=s.immgen.exec;
  if (s.fullAlu) model.fullAlu=s.fullAlu.exec;
  const reference = cpu.cpuCreateSim(s.asm,false,1,s.isa);
  const coverage = new Set();
  while (!model.done && model.cycle < 4096) {
    cpu.cpuStepSim(model);
    waves.push(cpu.cpuSnapshot(model));
    if (!model.commit) continue;
    pcs.push(model.commit.pc);
    do cpu.cpuStepSim(reference); while (!reference.commit && !reference.done); // a divide holds for cycles
    const c = model.commit, r = reference.commit;
    for (const key of ['pc','word','rd','val','trap'])
      assert.equal(c[key],r[key],key+' mismatch on cycle '+model.cycle);
    coverage.add(c.op);
  }
  if (!model.done) throw Error('Program exceeds the 4096 cycle check limit');
  assert.ok(reference.done);
  assert.deepEqual(model.regs,reference.regs);
  assert.deepEqual(model.mem,reference.mem);
  return {stages:s.stages,forwarding:s.stages===5 && s.forwarding,cycles:model.cycle,
    retired:model.retired,stalls:model.stalls,flushes:model.flushes,trap:model.trap||null,
    instructions:[...coverage],regs:Array.from(model.regs),memory:Object.fromEntries(
      Array.from(model.mem,(v,i)=>[i*4,v]).filter(([,v])=>v)),sequentialComparison:'pass'};
}

function compile(s,file,cwd,run,write) {
  write('startup.S',`.section .text.start,"ax"
.globl _start
_start:
  lui sp, 1
  call main
  j __end
`);
  write('layout.ld',`ENTRY(_start)
PHDRS { code PT_LOAD FLAGS(5); ram PT_LOAD FLAGS(6); }
SECTIONS {
  .text 0 : { *(.text.start) *(.text .text.*) . = ALIGN(4); __end = .; } :code
  .data 0x800 : { *(.rodata*) *(.srodata*) *(.data*) *(.sdata*) } :ram
  .bss : { *(.bss*) *(.sbss*) *(COMMON) } :ram
  ASSERT(__end <= 2048, "text exceeds 2 KiB")
  ASSERT(. <= 3584, "data must leave 512 bytes for stack")
}`);
  const opts=['clang','--target=riscv32-unknown-elf','-march='+s.isa.toLowerCase(),'-mabi=ilp32','-ffreestanding','-O2','-c'];
  run('zig',[...opts,'startup.S','-o','startup.o'],'startup.log');
  run('zig',[...opts,'-x','c',path.resolve(file),'-o','main.o'],'compile-c.log');
  run('zig',['ld.lld','--script=layout.ld','startup.o','main.o','-o','program.elf'],'link.log');
  return fs.readFileSync(path.join(cwd,'program.elf'));
}

function main() {
  const str = {type:'string'}, flag = {type:'boolean'};
  const {values:a} = parseArgs({options:{file:str,sample:str,c:str,elf:str,stages:str,node:str,mhz:str,out:str,
    isa:str,adder:str,shifter:str,multiplier:str,compare:flag,unicorn:flag,icache:str,dcache:str,
    ways:str,line:str,penalty:str,bus:str,replacement:str,
    schematic:str,'no-forwarding':flag,verify:flag,synth:flag,formal:flag,liberty:str,help:flag}});
  if (a.help) return console.log(`node scripts/cpu-cli.cjs [--file program.s | --sample sum10|fib8|hazard|dot | --elf program.elf | --c main.c]
  [--schematic cpu-sheets.json] [--isa RV32I|RV32IM] [--stages 1|5] [--no-forwarding] [--node sky130|gf180|n65|n28] [--mhz 100]
  [--adder native|ripple|prefix] [--shifter native|staged] [--multiplier native|array|twocycle]
  [--compare] [--icache 4 --dcache 4 --ways 2 --line 32 --penalty 12 --bus 4 --replacement lru|fifo]
  [--out NEW_DIR [--verify] [--unicorn] [--formal] [--synth] [--liberty cells.lib]]
  C compilation requires Zig and --out. Independent checks require Python 3 with Unicorn.`);
  if ([a.file,a.sample,a.c,a.elf].filter(x=>x!=null).length>1) throw Error('Choose one input');
  const s = cpu.cpuDefaults();
  s.isa=(a.isa??(a.sample==='dot'?'RV32IM':'RV32I')).toUpperCase();
  s.stages=Number(a.stages??s.stages);
  s.forwarding=!a['no-forwarding'];
  s.node=a.node??s.node;
  s.targetMhz=Number(a.mhz??s.targetMhz);
  cpu.cpuExecutable(s);
  if (a.schematic) {
    s.sheets=JSON.parse(fs.readFileSync(a.schematic,'utf8'));
    s.unit=cpu.Digital.arithmetic(s.sheets);
    s.branch=cpu.Digital.branch(s.sheets);
    s.hazard=cpu.Digital.hazard(s.sheets);
    s.immgen=cpu.Digital.immgen(s.sheets);
    s.fullAlu=cpu.Digital.fullAlu(s.sheets);
  }
  for (const [key,values] of Object.entries({adder:['native','ripple','prefix'],shifter:['native','staged'],
    multiplier:['native','array','twocycle'],replacement:['lru','fifo']})) {
    s[key]=a[key]??values[0];
    if (!values.includes(s[key])) throw Error('Invalid '+key);
  }
  for (const [key,option] of Object.entries({icacheKb:'icache',dcacheKb:'dcache',ways:'ways',lineBytes:'line',missPenalty:'penalty',busBytes:'bus'}))
    if (a[option]!=null) s[key]=Number(a[option]);
  if (!Object.hasOwn(cpu.cpuNodes,s.node) || !(s.targetMhz>=1 && s.targetMhz<=4000)) throw Error('Invalid node or clock (1–4000 MHz)');
  if ((a.c||a.unicorn||a.verify||a.synth||a.formal||a.liberty)&&!a.out) throw Error('Specify --out NEW_DIR to retain verification artifacts');
  const cwd=a.out && path.resolve(a.out);
  if (cwd) fs.mkdirSync(cwd);
  const report={isa:s.isa,node:s.node,targetMHz:s.targetMhz,adder:s.adder,shifter:s.shifter,multiplier:s.multiplier};
  const write = (file,text)=>fs.writeFileSync(path.join(cwd,file),text);
  const save = ()=>{ if (cwd) write('report.json',JSON.stringify(report,null,2)+'\n'); };
  function run(cmd,args,log) {
    const result = spawnSync(cmd,args,{cwd,encoding:'utf8',timeout:120000,maxBuffer:32*1024*1024});
    const output = (result.stdout||'')+(result.stderr||'');
    write(log,output+(result.error?.message||''));
    if (result.status!==0) throw Error((result.error?.message||cmd+' failed')+' · see '+path.join(cwd,log));
    return output;
  }
  try {
    if (a.c) s.asm=cpu.cpuElf(compile(s,a.c,cwd,run,write));
    else if (a.elf) s.asm=cpu.cpuElf(fs.readFileSync(a.elf));
    else s.asm=a.file?fs.readFileSync(a.file,'utf8'):cpu.cpuSimPrograms[a.sample??s.simProg]?.asm;
    if (typeof s.asm!=='string') throw Error('Unknown sample');
    const waves=[],pcs=[];
    if (s.unit) {
      report.adder='schematic · '+s.unit.s.name;
      if(cwd) write('cpu-sheets.json',JSON.stringify(s.sheets,null,2));
    }
    Object.assign(report,simulate(s,waves,pcs));
    if (a.compare) report.comparison=cpu.cpuCompare(s);
    if (!cwd) return console.log(JSON.stringify(report,null,2));
    write('simulation.vcd',cpu.cpuVcd(waves));
    const exports = {sv_core:'rv32i_core.sv',sv_tb:'tb_rv32i.sv',hex:'program.hex',asm:'program.s',sdc:'rv32i_core.sdc'};
    if (!cpu.cpuNodes[s.node].pdk.startsWith('generic')) exports.librelane='config.json';
    for (const [fmt,file] of Object.entries(exports)) write(file,fmt==='sv_core' && s.unit?cpu.cpuRtl(s,{alu:s.unit,branch:s.branch,hazard:s.hazard,immgen:s.immgen,fullAlu:s.fullAlu}):cpu.cpuExportCode(s,fmt));
    if (a.unicorn) {
      if (report.trap) throw Error('Unicorn comparison requires a trap-free program');
      write('expected.json',JSON.stringify({pcs,regs:report.regs,memory:report.memory,
        initial:Object.fromEntries(cpu.cpuAssemble(s.asm,s.isa).data)}));
      run('python3',[path.join(__dirname,'cpu-unicorn.py')],'unicorn.log');
      report.unicorn='pass';
    }
    if (a.verify) {
      run('iverilog',['-g2012','-o','cpu.vvp','rv32i_core.sv','tb_rv32i.sv'],'compile.log');
      const output=run('vvp',['cpu.vvp','+vcd'],'simulation.log');
      assert.match(output,/PASS RV32I/);
      report.rtl='pass';
    }
    if (a.formal) {
      const script='read_verilog -formal -sv rv32i_core.sv; prep -top rv32i_core -flatten; memory_map; opt; chformal -lower; sat -verify -seq 6 -set-at 1 rst_n 0 -set rst_n 1 -prove-asserts';
      const proof=run('yosys',['-p',script],'formal.log');
      assert.match(proof,/SUCCESS/);
      report.boundedAssertions='pass (6 steps including reset)';
    }
    if (a.synth||a.liberty) {
      const script='read_verilog -sv rv32i_core.sv; synth -top rv32i_core -flatten -noabc; check -assert; stat; ltp -noff; write_verilog -noattr generic.v';
      const log=run('yosys',['-p',script],'synthesis.log');
      assert.ok(fs.statSync(path.join(cwd,'generic.v')).size>0);
      const cells=log.match(/^\s*(\d+)\s+cells\s*$/m);
      const levels=log.match(/Longest topological path .*length=(\d+)/);
      report.synthesis={mapping:'generic',cells:cells?Number(cells[1]):null,logicDepth:levels?Number(levels[1]):null};
    }
    if (a.liberty) {
      const lib=path.join(cwd,'cells.lib');
      fs.copyFileSync(a.liberty,lib);
      try {
        run('yosys',['-p','read_verilog -sv rv32i_core.sv; synth -top rv32i_core -flatten -noabc; dfflibmap -liberty cells.lib; abc -liberty cells.lib; clean; stat -liberty cells.lib; write_verilog -noattr -noexpr mapped.v'],'mapping.log');
        // Buffer high-fanout nets as placement would, so timing is not dominated by single weak drivers.
        const {libertyPins,bufferFanout}=require('./eda-flow.cjs');
        const fo=bufferFanout(fs.readFileSync(path.join(cwd,'mapped.v'),'utf8'),libertyPins(fs.readFileSync(lib,'utf8')));
        if (fo.buffers) { write('mapped.v',fo.netlist); report.fanoutBuffers={count:fo.buffers,nets:fo.nets,cell:fo.cell}; }
        write('timing.tcl',[
          'read_liberty cells.lib','read_verilog mapped.v','link_design rv32i_core','set_cmd_units -time ns',
          'read_sdc rv32i_core.sdc','check_setup','report_checks -path_delay min_max','report_worst_slack -max','exit'
        ].join('\n')+'\n');
        const sta=run('sta',['-exit','timing.tcl'],'timing.log');
        if (/^Error:|No paths found/m.test(sta)||!/slack \(/i.test(sta)) throw Error('Check timing.log for missing paths or errors');
        report.timing='pre-layout · see timing.log';
      } finally { fs.unlinkSync(lib); }
    }
  } catch (e) { report.error=e.message; throw e; }
  finally { save(); }
  console.log(path.join(cwd,'report.json'), report.cycles+' cycles',report.retired+' retired',report.trap||'complete');
}
module.exports={cpu,simulate};
if (require.main===module) {
  try { main(); } catch(e) { console.error(e.message); process.exitCode=1; }
}
