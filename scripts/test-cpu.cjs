'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {cpu,simulate} = require('./cpu-cli.cjs');
const rtlDir = process.argv[2];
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
for(const [i,adder] of ['native','ripple','prefix'].entries()) {
  const s={...cpu.cpuDefaults(),isa:'RV32IM',stages:i===0?1:5,forwarding:i!==1,asm:mProgram,
    adder,shifter:i?'staged':'native',multiplier:i===2?'array':'native'};
  const waves=[];
  const result=simulate(s,waves);
  assert.equal(result.trap,null);
  assert.deepEqual(result.regs.slice(0,27),[0,-7,3,-21,-1,-1,2,-2,1431655763,-1,0,-1,-7,-1,-7,
    -2147483648,-1,-2147483648,0,-2147483648,0,-2,24,-268435456,268435456,2147483645,-2147483648]);
  assert.equal(result.memory[516],-2147483648);
  assert.equal(waves.length,result.cycles);
  assert.match(cpu.cpuVcd(waves),/\$enddefinitions \$end\n#1\n/);
  if (rtlDir) checkRtl(s,adder);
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
console.log('RV32IM · 8 M instructions, three arithmetic configurations, ELF, VCD, predictors and caches',rtlDir?'with RTL':'');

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

const gate=(id,t,w,name,i={},v=0)=>dig.item(id,t,0,0,w,name,i,v);
const parts=[gate(1,'Input',8,'data'),gate(2,'Input',8,'other'),gate(3,'Input',4,'addr'),gate(4,'Input',1,'enable'),
  gate(5,'RAM',8,'ram',{d:1,addr:3,we:4}),gate(6,'Output',8,'read',{a:5}),
  gate(7,'Counter',4,'counter',{en:4}),gate(8,'Output',4,'count',{a:7}),
  {...gate(9,'Slice',8,'upper',{a:1},4),q:4},gate(10,'Output',4,'high',{a:9})];
for(const op of ['And','Or','Xor','Nand','Nor','Xnor','Mul','Equal','Less','Shl','Shr','Not']){
  const id=parts.length+1;
  parts.push(gate(id,op,8,'gate'+id,op==='Not'?{a:1}:{a:1,b:2}),
    gate(id+1,'Output',['Equal','Less'].includes(op)?1:8,'port'+id,{a:id}));
}
drawings.push({id:4,name:'All',n:parts});
const ram=dig.compile(drawings,4);
const vec={data:0xf5,other:2,addr:5,enable:1};
const written=ram.evaluate(vec);
assert.equal(written.out.high,15);
assert.equal(ram.evaluate(vec,written.next).out.read,245);
assert.equal(ram.evaluate({...vec,addr:2},written.next).out.read,0);
assert.equal(ram.evaluate(vec,written.next).out.count,1);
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
  verify(cpu.cpuRtl(settings,wrongUnit)+cpu.cpuExportCode(settings,'sv_tb'),/Mismatch cycle/,true);
}
console.log('Digital schematics · gate and bus logic, nested accumulator, RAM, diagnostics and incorrect ALU detection',rtlDir?'with RTL':'');
