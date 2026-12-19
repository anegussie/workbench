'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {cpu,simulate} = require('./cpu-cli.cjs');
const rtlDir = process.argv[2];

// The dashboard uses the Yosys + OpenSTA results saved by
// `node scripts/cpu-calibrate.cjs --out NEW_DIR --cells --update` (sky130_fd_sc_hd and gf180mcu 7-track, typical corner)
// for the designs that were synthesized, and the depth model fitted to them for everything else.
{
  const saved = JSON.parse(fs.readFileSync(path.join(__dirname, 'cpu-calibration.json'), 'utf8'));
  // Power against the same cores' gates running programs: within 10% for every core.
  for (const c of JSON.parse(fs.readFileSync(path.join(__dirname, 'power-calibration.json'), 'utf8')).cores) {
    const ev = cpu.cpuEvaluate({...cpu.cpuDefaults(), node: c.node, isa: c.isa, stages: c.stages, forwarding: true, bpred: 'none', icacheKb: 0, dcacheKb: 0, targetMhz: 1000 / c.periodNs, ...(c.multiplier ? {multiplier: c.multiplier} : {})});
    const runs = Object.values(c.runs), gates = runs.reduce((a, r) => a + r.registersPj + r.logicPj, 0) / runs.length, model = (ev.dynLogicMw + ev.clkMw) * c.periodNs;
    assert.ok(Math.abs(model / gates - 1) < 0.1, [c.node, c.isa, c.stages].join(' ') + ' power ' + model.toFixed(1) + ' pJ per cycle, gates ' + gates.toFixed(1));
  }
  assert.equal(saved.cores.length, 18, 'every node, ISA, pipeline and RV32IM multiplier with RTL is synthesized, except the array multiplier');
  assert.equal(Object.keys(cpu.cpuSynthesized).length, 18, 'the dashboard table has every synthesized core');
  for (const node of ['sky130', 'gf180']) {
    const n = cpu.cpuNodes[node], c = saved.cells[node];
    assert.equal(n.flopPs, c.flopPs, node + ' flop clock-to-Q plus setup is the measured one');
    assert.equal(n.kgePerMm2, Math.round(1000 / c.nand2Um2), node + ' gate density is one NAND2 per measured area');
  }
  const worst = {RV32I: [0, 0], RV32IM: [0, 0], twocycle: [0, 0]};
  for (const c of saved.cores) {
    const name = [c.node, c.isa, c.stages, c.forwarding ? 'fwd' : 'nofwd', ...(c.multiplier ? [c.multiplier] : [])].join('-');
    assert.equal(JSON.stringify(cpu.cpuSynthesized[name]), JSON.stringify({periodNs: c.periodNs, kge: c.synthKge}), name + ' in the dashboard table is the saved result');
    const s = {...cpu.cpuDefaults(), bpred: 'none', node: c.node, isa: c.isa, stages: c.stages, forwarding: c.forwarding, multiplier: c.multiplier || 'native'};
    const used = cpu.cpuEvaluate(s), model = cpu.cpuEvaluate({...s, estimateOnly: true});
    assert.ok(Math.abs(used.critNs - c.periodNs) < 1e-9 && used.logicKge === c.synthKge, name + ' dashboard shows the synthesized result');
    assert.equal(cpu.cpuEvidence(s).source, 'synthesized');
    const w = worst[c.multiplier || c.isa];
    w[0] = Math.max(w[0], Math.abs(model.critNs / c.periodNs - 1));
    w[1] = Math.max(w[1], Math.abs(model.logicKge / c.synthKge - 1));
  }
  // The depth model, used for designs that were not synthesized, as the code comments and evidence line state it.
  assert.ok(worst.RV32I[0] < 0.02 && worst.RV32I[1] < 0.02, 'RV32I model within 2%: ' + worst.RV32I);
  assert.ok(worst.RV32IM[0] < 0.11 && worst.RV32IM[1] < 0.04, 'RV32IM model within 11% timing, 4% area: ' + worst.RV32IM);
  assert.ok(worst.twocycle[0] < 0.14 && worst.twocycle[1] < 0.07, 'two-cycle multiplier model within 14% timing, 7% area: ' + worst.twocycle);
  assert.equal(cpu.cpuEvaluate({...cpu.cpuDefaults(), isa: 'RV32IM', multiplier: 'array'}).synthesis, null, 'the array multiplier was not synthesized');
  assert.equal(cpu.cpuEvaluate({...cpu.cpuDefaults(), stages: 1, bpred: 'bht2'}).logicKge, cpu.cpuEvaluate({...cpu.cpuDefaults(), stages: 1, bpred: 'none'}).logicKge,
    'a single-cycle core has no branch predictor area');
  const ripple = {...cpu.cpuDefaults(), adder: 'ripple'};
  assert.equal(cpu.cpuEvaluate(ripple).synthesis, null, 'a different adder was not synthesized');
  assert.equal(cpu.cpuEvidence(ripple).source, 'estimate');
  console.log('Synthesis · 18 cores shown as synthesized; model within ' + (100 * worst.RV32I[0]).toFixed(1) + '% (RV32I), ' +
    (100 * worst.RV32IM[0]).toFixed(1) + '% (RV32IM) and ' + (100 * worst.twocycle[0]).toFixed(1) + '% (two-cycle multiplier) on timing');
}
function checkRtl(s,index) {
  const cwd=path.resolve(rtlDir);
  fs.writeFileSync(path.join(cwd,'case.sv'),cpu.cpuExportCode(s,'sv_core')+cpu.cpuExportCode(s,'sv_tb'));
  execFileSync('iverilog',['-g2012','-o','case.vvp','case.sv'],{cwd});
  const run=execFileSync('vvp',['case.vvp'],{cwd,encoding:'utf8'});
  assert.match(run,new RegExp('PASS '+s.isa+' '),'case '+index);
}
const asm = `ADDI x1,x0,-16
ADDI x2,x0,3
ADD x3,x1,x2
SUB x4,x2,x1
SLL x5,x1,x2
SLT x6,x1,x2
SLTU x7,x1,x2
XOR x8,x1,x2
SRL x9,x1,x2
SRA x10,x1,x2
OR x11,x1,x2
AND x12,x1,x2
SLTI x13,x1,-15
SLTIU x14,x2,-1
XORI x15,x1,-1
ORI x16,x1,4
ANDI x17,x1,0xff
SLLI x18,x2,31
SRLI x19,x18,31
SRAI x20,x18,31
LUI x21,0x12345
AUIPC x22,1
SW x1,512(x0)
SB x2,513(x0)
SH x1,514(x0)
LB x23,512(x0)
LBU x24,512(x0)
LH x25,514(x0)
LHU x26,514(x0)
LW x27,512(x0)
ADD x28,x27,x2
FENCE rw,rw
BEQ x2,x2,8
SW x2,512(x0)
BNE x1,x2,8
EBREAK
BLT x1,x2,8
ECALL
BGE x2,x1,8
ECALL
BLTU x2,x1,8
ECALL
BGEU x1,x2,8
ECALL
JAL x29,sub
JAL x0,end
sub: ADDI x30,x29,1
JALR x31,0(x30)
end: ADDI x0,x0,42`;
const cases = [
  [asm,'',r=>{
    assert.deepEqual(r.regs,[0,-16,3,-13,19,-128,1,0,-13,536870910,-2,-13,0,1,1,15,-12,240,
      -2147483648,1,-1,0x12345000,4180,-16,240,-16,65520,(0xfff003f0|0),(0xfff003f3|0),180,181,192]);
    assert.equal(r.memory[512],(0xfff003f0|0));
  }],
  ['ECALL\nSW x0,0(x0)','ECALL'],
  ['ADDI x1,x0,1\nEBREAK\nADDI x1,x0,2','EBREAK',r=>assert.equal(r.regs[1],1)],
  ['.word 0xffffffff','ILLEGAL'],
  ['.word 0x02000033','ILLEGAL'],
  ['SH x0,3(x0)','Data alignment'],
  ['LW x1,2(x0)','Data alignment'],
  ['LB x1,-1(x0)','Data range'],
  ['JAL x1,2','PC alignment',r=>assert.equal(r.regs[1],0)],
  ['ADDI x1,x0,0x10\nSW x1,0(x1)\nLW x2,0(x1)\nBEQ x1,x2,8\nEBREAK\nADD x1,x1,x1','',r=>assert.equal(r.regs[1],32)],
  [cpu.cpuSimPrograms.sum10.asm,'',r=>assert.equal(r.memory[0],55)],
  [cpu.cpuSimPrograms.fib8.asm,'',r=>assert.equal(r.regs[3],21)],
  [cpu.cpuSimPrograms.hazard.asm,'',r=>assert.equal(r.regs[5],24)]
];
for (const bad of ['ADDI x1,x0,abc','ADDI x1,x0,2048','ADDI x1,x0,-2049','SRAI x1,x0,32',
  'ADD x32,x0,x1','JAL x1,3','BEQ x1,x0,missing','foo: ECALL\nfoo: EBREAK','LW x1,4','MUL x1,x2,x3'])
  assert.throws(()=>cpu.cpuAssemble(bad),/Line/);
const sample=cpu.cpuAssemble(cpu.cpuSimPrograms.sum10.asm);
assert.equal(sample[5].word,0xfe114ce3);
assert.equal(cpu.cpuAssemble('ADDI x31,x0,0b101')[0].word,0x00500f93);
assert.equal(cpu.cpuAssemble('00100073')[0].op,'EBREAK');
// J-type bits 10:1 include the top bit of the ten-bit field.
assert.equal(cpu.cpuDecode(0xff9ff06f).imm,-8);
for(const offset of [-1048576,-2048,-1024,-8,1024,2046,1048574])
  assert.equal(cpu.cpuAssemble('JAL x0,'+offset)[0].imm,offset);
assert.throws(()=>simulate({asm:'JAL x0,0',stages:1}),/4096/);
for (const [stages,forwarding] of [[1,false],[5,true],[5,false]]) {
  const coverage=new Set();
  for (const [index,[source,trap,check]] of cases.entries()) {
    const s={...cpu.cpuDefaults(),asm:source,stages,forwarding};
    const result=simulate(s);
    assert.equal(result.trap||'',trap);
    check?.(result);
    result.instructions.forEach(op=>coverage.add(op));
    if (rtlDir) checkRtl(s,index);
  }
  assert.equal(cpu.cpuOps.length,40);
  for(const {op} of cpu.cpuOps) assert.ok(coverage.has(op),op);
  console.log('RV32I',stages,'stage, forwarding',forwarding,'· 40 instructions ·',cases.length,'programs',rtlDir?'with RTL':'');
}

for (const [src,word] of [['FENCE rw,rw',0x0330000f],['FENCE r,w',0x0210000f],['FENCE 0,iorw',0x00f0000f]]) {
  const [d]=cpu.cpuAssemble(src);
  assert.equal(d.word,word);
  assert.equal(cpu.cpuAssemble(d.text)[0].word,word);
}
const mProgram=`.mem 512 fffffff9
LW x1,512(x0)
ADDI x2,x0,3
MUL x3,x1,x2
MULH x4,x1,x2
MULHSU x5,x1,x2
MULHU x6,x1,x2
DIV x7,x1,x2
DIVU x8,x1,x2
REM x9,x1,x2
REMU x10,x1,x2
DIV x11,x1,x0
REM x12,x1,x0
DIVU x13,x1,x0
REMU x14,x1,x0
LUI x15,0x80000
ADDI x16,x0,-1
DIV x17,x15,x16
REM x18,x15,x16
MULHSU x19,x15,x16
MULH x20,x15,x16
MULHU x21,x16,x16
SLL x22,x2,x2
SRA x23,x15,x2
SRL x24,x15,x2
SUB x25,x15,x2
ADD x26,x25,x2
SW x26,516(x0)`;
const mConfigs=[...['native','ripple','prefix'].map((adder,i)=>({stages:i===0?1:5,forwarding:i!==1,adder,shifter:i?'staged':'native',multiplier:i===2?'array':'native'})),
  // The two-cycle multiplier holds execute for one cycle per multiply, in every pipeline.
  ...[[1,true],[5,true],[5,false]].map(([stages,forwarding])=>({stages,forwarding,adder:'native',shifter:'native',multiplier:'twocycle'}))];
for(const [i,cfg] of mConfigs.entries()) {
  const adder=cfg.adder, s={...cpu.cpuDefaults(),isa:'RV32IM',asm:mProgram,...cfg};
  const waves=[];
  const result=simulate(s,waves);
  assert.equal(result.trap,null);
  assert.deepEqual(result.regs.slice(0,27),[0,-7,3,-21,-1,-1,2,-2,1431655763,-1,0,-1,-7,-1,-7,
    -2147483648,-1,-2147483648,0,-2147483648,0,-2,24,-268435456,268435456,2147483645,-2147483648]);
  assert.equal(result.memory[516],-2147483648);
  assert.equal(waves.length,result.cycles);
  assert.match(cpu.cpuVcd(waves),/\$enddefinitions \$end\n#1\n/);
  if (rtlDir) checkRtl(s,'RV32IM '+i);
}
// Back-to-back and dependent multiplies, a multiply fed by a load and by both forwarding paths, and a divide after it.
const mulHazards=`ADDI x1,x0,-3
LUI x2,0x12345
ADDI x2,x2,0x678
SW x2,512(x0)
LW x3,512(x0)
MUL x4,x3,x1
MULH x5,x4,x3
MULHU x6,x5,x4
MULHSU x7,x6,x1
ADD x8,x7,x4
MUL x9,x8,x8
DIV x10,x9,x1
MUL x11,x10,x10
SW x11,516(x0)`;
for(const [stages,forwarding] of [[1,true],[5,true],[5,false]]) for(const multiplier of ['native','twocycle']) {
  const s={...cpu.cpuDefaults(),isa:'RV32IM',stages,forwarding,multiplier,asm:mulHazards};
  const r=simulate(s), sim=cpu.cpuCreateSim(mulHazards,forwarding,stages,'RV32IM',{multiplier});
  while(!sim.done) cpu.cpuStepSim(sim);
  assert.equal(sim.multiplyCycles,multiplier==='twocycle'?6:0,'one hold cycle per multiply');
  assert.equal(sim.divideCycles,33);
  assert.equal(sim.stalls,sim.hazardStalls+sim.divideCycles+sim.multiplyCycles);
  assert.equal(r.cycles,sim.cycle);
  if (rtlDir) checkRtl(s,'multiply hazards '+stages+' '+multiplier);
}
// Measured CPI: the causes add up to the total, and the cycles are those of the comparison runner.
for(const [isa,simProg,stages,forwarding,bpred,multiplier] of [['RV32I','sum10',5,true,'bht2','native'],['RV32I','fib8',5,true,'static','native'],
  ['RV32I','hazard',1,false,'none','native'],['RV32IM','dot',5,true,'none','twocycle'],['RV32IM','dot',5,false,'none','native']]) {
  const s={...cpu.cpuDefaults(),isa,simProg,stages,forwarding,bpred,multiplier}, m=cpu.cpuMeasure(s);
  const row=cpu.cpuCompare(s).rows.find(r=>r.stages===stages&&r.forwarding===(stages===5&&forwarding)&&r.bpred===(stages===1?'none':bpred));
  assert.equal(m.cycles,row.cycles,simProg+' measured cycles match the comparison runner');
  assert.equal(m.retired,row.retired);
  assert.ok(Math.abs(Object.values(m.breakdown).reduce((x,y)=>x+y,0)-m.cpi)<1e-9,simProg+' CPI causes add up to the measured CPI');
  assert.ok(Object.values(m.breakdown).every(x=>x>=0),simProg+' no negative cause');
  assert.equal(m.coreCpi,m.coreCycles/m.retired);
}
{
  const s={...cpu.cpuDefaults(),isa:'RV32IM',asm:mulHazards,stages:5,forwarding:true};
  const one=cpu.cpuMeasure(s), two=cpu.cpuMeasure({...s,multiplier:'twocycle'});
  assert.equal(two.coreCycles-one.coreCycles,6,'the two-cycle multiplier costs one cycle for each of six multiplies');
  assert.equal(two.breakdown.multiply*two.retired,6);
  assert.equal(one.breakdown.divide*one.retired,33);
  assert.throws(()=>cpu.cpuMeasure({...s,asm:'loop: JAL x0,loop'}),/32768 cycles/);
}
const settings=cpu.cpuDefaults();
const compared=cpu.cpuCompare(settings);
assert.deepEqual(Array.from(compared.rows,r=>r.base),[32,74,52,38,40,52]);
assert.deepEqual(Array.from(compared.rows,r=>r.misses),[0,8,8,1,2,8]);
assert.equal(compared.ic.hits,31);
assert.equal(compared.ic.misses,1);
assert.equal(compared.dc.misses,1);
assert.equal(compared.rows[0].cycles,70);
assert.equal(cpu.cpuCompare({...settings,busBytes:16}).rows[0].cycles,58);
assert.equal(cpu.cpuCompare({...settings,icacheKb:0,dcacheKb:0}).rows[0].cycles,428);
for(const policy of ['lru','fifo']) {
  const c=cpu.cpuCacheTrace(1,{...settings,replacement:policy});
  c.touch(0,true); c.touch(512); c.touch(0); c.touch(1024);
  assert.equal(c.evictions,1);
  assert.equal(c.writebacks,policy==='fifo'?1:0);
  assert.equal(c.wait,policy==='fifo'?76:57);
}
assert.throws(()=>cpu.cpuCacheTrace(1,{...settings,ways:3}),/Invalid/);
{ // pinned comparison runner: supported, ISA-mismatch and stage-limit paths
  const wl={isa:settings.isa,asm,mProgram:undefined};
  const cfg=cpu.cpuDefaults();
  const ok=cpu.cpuRunConfig({...cfg,isa:'RV32IM',stages:5,forwarding:true}, {isa:'RV32IM',asm:cpu.cpuSimPrograms.dot.asm});
  assert.equal(ok.unsupported,null);
  assert.ok(ok.run.cycles>0 && ok.run.retired>0 && ok.run.cpi>0);
  const mismatch=cpu.cpuRunConfig({...cfg,isa:'RV32I'}, {isa:'RV32IM',asm:''});
  assert.match(mismatch.unsupported,/ISA mismatch/);
  assert.ok(mismatch.estimates.powerMw>0);
  const applied=cpu.cpuApplyPinConfig({...settings,asm:'ADDI x1,x0,1'}, {...cfg,isa:'RV32IM',stages:5,forwarding:false,targetMhz:250});
  assert.equal(applied.stages,5); assert.equal(applied.forwarding,false); assert.equal(applied.targetMhz,250);
  assert.equal(applied.asm,'ADDI x1,x0,1'); // workload preserved for synchronized debugging
  const staged=cpu.cpuRunConfig({...cfg,isa:'RV32IM',stages:7}, {isa:'RV32IM',asm:''});
  assert.match(staged.unsupported,/1\/5 stages/);
}
assert.throws(()=>cpu.cpuAssemble('.mem 7 00000000\nECALL'),/aligned/);
assert.throws(()=>cpu.cpuElf(new Uint8Array(20)),/ELF/);
const elf=Buffer.alloc(88);
elf.writeUInt32LE(0x464c457f); elf.set([1,1,1],4);
elf.writeUInt16LE(2,16); elf.writeUInt16LE(243,18); elf.writeUInt32LE(52,28);
elf.writeUInt16LE(32,42); elf.writeUInt16LE(1,44); elf.writeUInt32LE(1,52);
elf.writeUInt32LE(84,56); elf.writeUInt32LE(4,68); elf.writeUInt32LE(4,72);
elf.writeUInt32LE(5,76); elf.writeUInt32LE(0x02a00513,84);
assert.equal(simulate({...settings,asm:cpu.cpuElf(elf)}).regs[10],42);
elf.writeUInt32LE(88,56);
assert.throws(()=>cpu.cpuElf(elf),/Invalid/);
console.log('RV32IM · 8 M instructions, six arithmetic configurations including the two-cycle multiplier, multiply hazards, ELF, VCD, predictors and caches',rtlDir?'with RTL':'');

// Exercise the digital graph independently of the DOM and of the RV32 core.
const dig=cpu.Digital;
const drawings=dig.initial();
const unit=dig.arithmetic(drawings);
assert.equal(unit.exec(0x7fffffff,1,false),-2147483648);
assert.equal(unit.exec(-1,2,true),-3);
const accumulator=dig.compile(drawings,2);
let step=accumulator.evaluate({increment:10});
step=accumulator.evaluate({increment:3},step.next);
assert.equal(step.out.value,10);
step=accumulator.evaluate({enable:0},step.next);
assert.equal(step.out.value,13);
assert.equal(accumulator.evaluate({},step.next).out.value,13);
assert.equal(dig.compile(drawings,3).evaluate({a:1,b:1}).out.result,2);
const bad=(edit,re)=>{
  const draft=dig.initial();
  edit(draft[0].n);
  assert.throws(()=>dig.arithmetic(draft),re);
};
bad(n=>delete n[3].i.a,/Floating/);
bad(n=>n[3].i.b=3,/32 bits/);
bad(n=>n[3].i.a=6,/loop/);
bad(n=>n[3].t='@1',/Recursive/);
bad(n=>n[3].name=n[4].name,/Duplicate/);
bad(n=>n[3].t='X<Y',/Invalid/);
const wrong=dig.initial();
wrong[0].n[5].i.a=5;
const wrongUnit=dig.arithmetic(wrong);
assert.throws(()=>simulate({...settings,asm:cpu.cpuSimPrograms.sum10.asm,unit:wrongUnit}),/val mismatch/);

const gate=(id,t,w,name,i={},v=0,q=null,m=null)=>dig.item(id,t,0,0,w,name,i,v,q,m);
const parts=[gate(1,'Input',8,'data'),gate(2,'Input',8,'other'),gate(3,'Input',4,'addr'),gate(4,'Input',1,'enable'),
  gate(5,'RAM',8,'ram',{d:1,addr:3,we:4}),gate(6,'Output',8,'read',{a:5}),
  gate(7,'Counter',4,'counter',{en:4},3),gate(8,'Output',4,'count',{a:7}),
  gate(9,'Slice',8,'upper',{a:1},4,4),gate(10,'Output',4,'high',{a:9}),
  gate(11,'SignExt',8,'sext',{a:1},0,16),gate(12,'Output',16,'sext_o',{a:11}),
  gate(13,'ROM',8,'rom',{addr:3},0,null,[10,20,30,40,50,60]),gate(14,'Output',8,'rom_o',{a:13}),
  gate(15,'Input',2,'sel2',{},2),gate(16,'Mux4',8,'m4',{a:1,b:2,c:13,d:1,sel:15}),gate(17,'Output',8,'m4_o',{a:16}),
  gate(18,'Register',8,'reg_rst',{d:1,en:4},7),gate(19,'Output',8,'reg_o',{a:18})];
for(const op of ['And','Or','Xor','Nand','Nor','Xnor','Mul','Equal','Less','SLess','Shl','Shr','Sra','Not']){
  const id=parts.length+1;
  parts.push(gate(id,op,8,'gate'+id,op==='Not'?{a:1}:{a:1,b:2}),
    gate(id+1,'Output',['Equal','Less','SLess'].includes(op)?1:8,'port'+id,{a:id}));
}
drawings.push({id:10,name:'All',n:parts});
// Multi-output FullAdder instantiated twice into a 2-bit adder sheet
drawings.push({id:11,name:'Ripple2',n:[
  gate(1,'Input',1,'a0'),gate(2,'Input',1,'b0'),gate(3,'Input',1,'a1'),gate(4,'Input',1,'b1'),gate(5,'Constant',1,'c0'),
  gate(6,'@6',1,'fa0',{a:1,b:2,cin:5}),gate(7,'@6',1,'fa1',{a:3,b:4,cin:'6.cout'}),
  gate(8,'Output',1,'s0',{a:'6.sum'}),gate(9,'Output',1,'s1',{a:'7.sum'}),gate(10,'Output',1,'cout',{a:'7.cout'})
]});
const ram=dig.compile(drawings,10);
const vec={data:0xf5,other:2,addr:5,enable:1,sel2:2};
const written=ram.evaluate(vec);
assert.equal(written.out.high,15);
assert.equal(written.out.sext_o,0xfff5);
assert.equal(written.out.rom_o,60);
assert.equal(written.out.m4_o,60);
assert.equal(written.out.reg_o,7);
assert.equal(written.out.count,3);
assert.equal(ram.evaluate(vec,written.next).out.read,245);
assert.equal(ram.evaluate({...vec,addr:2},written.next).out.read,0);
assert.equal(ram.evaluate(vec,written.next).out.count,4);
assert.equal(ram.evaluate(vec,written.next).out.reg_o,245);
assert.ok(ram.fo4>0 && ram.ge>0 && ram.critical.size>0);
assert.match(ram.rtl(),/^integer j;$/m);

// Multi-output sub-sheet & truth table checks
const r2=dig.compile(drawings,11);
assert.deepEqual({...r2.evaluate({a0:1,b0:1,a1:1,b1:0}).out},{s0:0,s1:0,cout:1});
const faTt=dig.truthTable(dig.compile(drawings,6));
assert.equal(faTt.rows.length,8);

// Live BranchCmp & HazardUnit CPU core bindings + RTL generation
const brUnit=dig.branch(drawings), hzUnit=dig.hazard(drawings);
for(const [stages,forwarding] of [[1,false],[5,true],[5,false]]){
  const r=simulate({...settings,asm,stages,forwarding,unit,branch:brUnit,hazard:hzUnit});
  assert.equal(r.trap,null);
}
const fullRtl=cpu.cpuRtl(settings,{alu:unit,branch:brUnit,hazard:hzUnit});
assert.match(fullRtl,/sheet_1 alu_sheet/);
assert.match(fullRtl,/sheet_4 br_sheet/);
assert.match(fullRtl,/sheet_5 hz_sheet/);
assert.equal(fullRtl.match(/^module sheet_1\(/gm).length,1);

// Templates (Ripple4, Bht2, RegBench), RegFile x0 hardwiring, Assert, and sheet VCD
const td=dig.initial();
td.push(dig.template('Ripple4',20),dig.template('Bht2',21),dig.template('RegBench',22));
const rip4=dig.compile(td,20);
assert.deepEqual({...rip4.evaluate({a:9,b:10}).out},{sum:3,cout:1});
const bht2=dig.compile(td,21);
let bs=bht2.evaluate({taken:1,en:1});
assert.equal(bs.out.pred,0);
bs=bht2.evaluate({taken:1,en:1},bs.next);
assert.equal(bs.out.pred,1);
const rb=dig.compile(td,22);
let rs=rb.evaluate({rs1:0,rs2:1,rd:0,imm:99,we:1});
rs=rb.evaluate({rs1:0,rs2:1,rd:1,imm:42,we:1},rs.next);
assert.equal(rs.out.res,42);
rs=rb.evaluate({rs1:1,rs2:0,rd:2,imm:8,we:1},rs.next);
assert.equal(rs.out.res,50);
assert.equal(rs.out.rb,0);
assert.match(dig.vcd(rb,[{cycle:0,v:rs.v}]),/\$enddefinitions \$end/);
td.push({id:23,name:'Check',n:[gate(1,'Input',1,'ok',{},1),gate(2,'Assert',1,'inv',{a:1}),gate(3,'Output',1,'y',{a:1})]});
const chk=dig.compile(td,23);
assert.deepEqual([...chk.evaluate({ok:1}).failed],[]);
assert.deepEqual([...chk.evaluate({ok:0}).failed],['inv']);
assert.match(chk.rtl(),/assert\(n2\)/);

// Stuck-at fault injection (SA0/SA1), ImmGen & FullAlu live RV32I core bindings
const faulted=dig.initial();
faulted[0].n[5].f={sel:1}; // Force AddSub mux select SA1 (always subtract)
const fUnit=dig.arithmetic(faulted);
assert.equal(fUnit.exec(10,3,false),7);
assert.throws(()=>simulate({...settings,asm:cpu.cpuSimPrograms.sum10.asm,unit:fUnit}),/val mismatch/);
td.push(dig.template('ImmGen',24),dig.template('FullAlu',25));
const igUnit=dig.immgen(td), faUnit=dig.fullAlu(td);
assert.equal(simulate({...settings,asm,stages:5,forwarding:true,unit,branch:brUnit,hazard:hzUnit,immgen:igUnit,fullAlu:faUnit}).trap,null);
const withSheets={...settings,asm,stages:5,forwarding:true};
const modules={alu:unit,immgen:igUnit,fullAlu:faUnit,branch:brUnit,hazard:hzUnit};
const custom=cpu.cpuRtl(withSheets,modules);
assert.match(custom,/sheet_24 imm_sheet/);
assert.match(custom,/sheet_25 full_alu/);
assert.match(fUnit.rtl(),/stuck_6_sel/);
if(rtlDir){
  function verify(code,expected,negative=false){
    const cwd=path.resolve(rtlDir);
    fs.writeFileSync(path.join(cwd,'digital.sv'),code);
    execFileSync('iverilog',['-g2012','-o','digital.vvp','digital.sv'],{cwd});
    const run=require('node:child_process').spawnSync('vvp',['digital.vvp'],{cwd,encoding:'utf8'});
    assert.equal(run.status,negative?1:0,run.stdout+run.stderr);
    assert.match(run.stdout,expected);
  }
  for(const {id} of drawings){
    const m=dig.compile(drawings,id);
    verify(m.rtl()+dig.bench(m,[vec,{data:77,other:9,addr:5,enable:0,increment:4},{a:1,b:1,sub:1}]),/PASS sheet/);
  }
  for(const [stages,forwarding] of [[1,false],[5,true],[5,false]]){
    const cfg={...settings,isa:'RV32IM',stages,forwarding,asm:mProgram};
    verify(cpu.cpuRtl(cfg,unit)+cpu.cpuExportCode(cfg,'sv_tb'),/PASS RV32IM/);
  }
  verify(custom+cpu.cpuExportCode(withSheets,'sv_tb'),/PASS RV32I/);
  verify(cpu.cpuRtl(settings,fUnit)+cpu.cpuExportCode(settings,'sv_tb'),/Mismatch cycle/,true);
  verify(cpu.cpuRtl(settings,wrongUnit)+cpu.cpuExportCode(settings,'sv_tb'),/Mismatch cycle/,true);
}
console.log('Digital schematics · gate and bus logic, nested accumulator, RAM, diagnostics and incorrect ALU detection',rtlDir?'with RTL':'');
