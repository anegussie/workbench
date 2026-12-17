// RV32I v2.1, little endian, byte-addressed PC. Fields are in funct3 order.
const cpuOps = [];
function cpuGroup(format, opcode, names, f7) {
  names.split(' ').forEach((op,i) => {
    if (!op) return;
    const mask = f7 != null ? 0xfe00707f : 'UJ'.includes(format) ? 127 : 0x707f;
    cpuOps.push({op,format,mask,code:opcode | i<<12 | f7<<25});
  });
}
cpuGroup('R',51,'ADD SLL SLT SLTU XOR SRL OR AND',0);
cpuGroup('R',51,'SUB     SRA',32);
cpuGroup('I',19,'ADDI  SLTI SLTIU XORI  ORI ANDI');
cpuGroup('H',19,' SLLI    SRLI',0);
cpuGroup('H',19,'     SRAI',32);
cpuGroup('L',3,'LB LH LW  LBU LHU');
cpuGroup('S',35,'SB SH SW');
cpuGroup('B',99,'BEQ BNE   BLT BGE BLTU BGEU');
cpuGroup('U',55,'LUI');
cpuGroup('U',23,'AUIPC');
cpuGroup('J',111,'JAL');
cpuGroup('L',103,'JALR');
cpuGroup('F',15,'FENCE');
cpuOps.push({op:'ECALL',format:'T',mask:-1,code:115},{op:'EBREAK',format:'T',mask:-1,code:0x100073});

const cpuMOps = 'MUL MULH MULHSU MULHU DIV DIVU REM REMU'.split(' ').map((op,i)=>
  ({op,format:'R',mask:0xfe00707f,code:0x02000033 | i<<12}));
function cpuInstructions(isa) { return isa==='RV32IM'?cpuOps.concat(cpuMOps):cpuOps; }

function cpuHex(n) { return (n>>>0).toString(16).padStart(8,'0'); }
function cpuDecode(word,pc=0,isa='RV32I') {
  const d = cpuInstructions(isa).find(o => (word & o.mask) === o.code);
  const {op,format:f} = d || {op:'ILLEGAL',format:'T'};
  const rd = 'RIHLUJ'.includes(f) ? word>>>7 & 31 : 0;
  const rs1 = 'RIHLSB'.includes(f) ? word>>>15 & 31 : 0;
  const rs2 = 'RSB'.includes(f) ? word>>>20 & 31 : 0;
  const imm = f==='J' ? (word>>31<<20 | word&0xff000 | word>>9&2048 | word>>20&2046)
    : f==='B' ? (word>>31<<12 | word<<4&2048 | word>>20&2016 | word>>7&30)
    : f==='S' ? (word>>25<<5 | word>>7&31) : f==='U' ? word&-4096
    : f==='H' ? word>>20&31 : word>>20;
  const mem = op!=='JALR' && (f==='L'||f==='S');
  const size = mem ? 1 << (word>>12&3) : 0;
  const fence=shift=>[...'iorw'].filter((_,i)=>word & 8<<(shift-i)).join('')||'0';
  const args = {R:`x${rd}, x${rs1}, x${rs2}`, B:`x${rs1}, x${rs2}, ${imm}`,
    L:`x${rd}, ${imm}(x${rs1})`, S:`x${rs2}, ${imm}(x${rs1})`,
    J:`x${rd}, ${imm}`, U:`x${rd}, ${imm>>>12}`, T:'', F:fence(24)+', '+fence(20)};
  return {word:word>>>0,pc,op,f,rs1,rs2,rd,imm,size,text:(op+' '+(args[f] ?? `x${rd}, x${rs1}, ${imm}`)).trim()};
}

function cpuAssemble(src,isa='RV32I') {
  const data=new Map();
  const labels = new Map(), lines = [];
  function fail(n,msg) { throw Error('Line '+n+' · '+msg); }
  src.split(/\r?\n/).forEach((line,i)=>{
    let text = line.split(/[;#]/)[0].trim();
    const m = text.match(/^([.a-z_]\w*):/i);
    if (m) {
      if (labels.has(m[1])) fail(i+1,'Duplicate label '+m[1]);
      labels.set(m[1],lines.length*4);
      text = text.slice(m[0].length).trim();
    }
    if (/^\.mem\b/i.test(text)) {
      const m=text.match(/^\.mem\s+(\d{1,4})\s+([a-f0-9]{8})$/i);
      if (!m || +m[1]>=4096 || (+m[1]&3) || data.has(+m[1])) fail(i+1,'Expected unique aligned .mem byteAddress hexWord');
      data.set(+m[1],parseInt(m[2],16));
      return;
    }
    if (text) lines.push({n:i+1,text});
  });
  if (!lines.length || lines.length>4096) throw Error('Enter 1–4096 instructions');
  const prog=lines.map(({n,text},i)=>{
    const pc=i*4;
    function number(t,bits,unsigned=false) {
      if (!/^[+-]?(?:0x[\da-f]+|0b[01]+|\d+)$/i.test(t)) fail(n,'Invalid integer '+t);
      const val=Number(t.replace(/^[+-]/,''))*(t[0]==='-'?-1:1);
      if (val < (unsigned?0:-(2**(bits-1))) || val >= 2**(bits-(unsigned?0:1))) fail(n,bits+'-bit operand out of range');
      return val;
    }
    function reg(t) {
      if (!/^x(?:[0-9]|[12]\d|3[01])$/i.test(t)) fail(n,'Invalid register '+t);
      return +t.slice(1);
    }
    if (/^[\da-f]{8}$/i.test(text)) return cpuDecode(parseInt(text,16),pc,isa);
    const [name,...a]=text.replace(/\s*,\s*/g,',').split(/[\s,]/);
    const op=name.toUpperCase();
    if (op==='.WORD' && a.length===1) return cpuDecode(number(a[0],32,true),pc,isa);
    const d=cpuInstructions(isa).find(o=>o.op===op);
    if (!d) fail(n,'Unsupported instruction '+name);
    const f=d.format;
    let w=d.code;
    if (f==='F' && a.length===2) {
      for (let j=0;j<2;j++) {
        if (a[j]==='0') continue;
        if (!/^[iorw]+$/i.test(a[j])) fail(n,'Invalid fence set');
        for(const c of a[j].toLowerCase()) w |= 1<<(24-4*j+'wroi'.indexOf(c));
      }
      return cpuDecode(w,pc,isa);
    }
    if (f==='L' && op==='JALR' && a.length===3) a.splice(1,2,a[2]+'('+a[1]+')');
    if(a.length!==('FT'.includes(f)?0:'LSUJ'.includes(f)?2:3)) fail(n,'Wrong operand count for '+op);
    if ('RIHLUJ'.includes(f)) w |= reg(a[0])<<7;
    if ('RIH'.includes(f)) w |= reg(a[1])<<15;
    if (f==='R') w |= reg(a[2])<<20;
    if (f==='I'||f==='H') w |= number(a[2],f==='H'?5:12,f==='H')<<20;
    if (f==='U') w |= number(a[1],20,true)<<12;
    if (f==='F') w |= 0xff00000;
    if (f==='S'||f==='L') {
      const m=a[1].match(/^([^()]*)\((x\d+)\)$/i);
      if (!m) fail(n,'Expected offset(xN)');
      const v=number(m[1]||'0',12);
      w |= reg(m[2])<<15;
      w |= f==='L' ? v<<20 : (v&31)<<7 | (v&4064)<<20 | reg(a[0])<<20;
    }
    if (f==='B'||f==='J') {
      const t=a[a.length-1], v=number(labels.has(t)?String(labels.get(t)-pc):t,f==='B'?13:21);
      if (v&1) fail(n,'Odd displacement');
      w |= f==='B' ? reg(a[0])<<15 | reg(a[1])<<20 | (v&4096)<<19 | (v&2048)>>4 | (v&2016)<<20 | (v&30)<<7
        : (v&1048576)<<11 | v&0xff000 | (v&2048)<<9 | (v&2046)<<20;
    }
    return cpuDecode(w,pc,isa);
  });
  prog.data=data;
  return prog;
}

// The generated RV32IM core divides one quotient bit per cycle: a divide loads the divider in its first execute cycle,
// takes 32 more to finish and leaves execute in the cycle after, so it holds execute for 33 extra cycles.
const cpuDivideHold=33;
// The two-cycle multiplier multiplies by the low half of the second operand in its first execute cycle and adds the
// high half's product in the next, so a multiply holds execute for one extra cycle. The others finish in one.
const cpuMultiplyHold={native:0,array:0,twocycle:1};
function cpuCreateSim(asm,forwarding=true,stages=5,isa='RV32I',options={}) {
  if (![1,5].includes(stages)) throw Error('Choose 1 or 5 stages');
  const prog=cpuAssemble(asm,isa), mem=new Int32Array(1024);
  prog.data.forEach((v,address)=>mem[address>>>2]=v);
  // stalls counts every cycle fetch waits; hazardStalls, divideCycles and multiplyCycles split it by cause.
  return {prog,isa,forwarding,stages,pc:0,cycle:0,retired:0,stalls:0,flushes:0,hazardStalls:0,divideCycles:0,multiplyCycles:0,
    multiplyHold:isa==='RV32IM'?cpuMultiplyHold[options.multiplier||'native']||0:0,
    regs:new Int32Array(32),mem,pipe:{},done:false,trap:'',event:'',holdLeft:0,holding:false};
}

function cpuExecute(ins,a,b) {
  const {op,pc,imm:k,f,size}=ins;
  const u=a>>>0, v=(f==='R'||f==='B')?b:k, z=v>>>0;
  const addr=(a+k)>>>0;
  const result={ADD:a+v,SUB:a-v,SLT:+(a<v),SLTU:+(u<z),AND:a&v,OR:a|v,XOR:a^v,
    SLL:a<<v,SRL:u>>>v,SRA:a>>v,LUI:k,AUIPC:pc+k,JAL:pc+4,JALR:pc+4};
  let val=result[f==='I'||f==='H'?op.replace(/I(U?)$/,'$1'):op]|0;
  if (op.startsWith('MUL')) {
    const product=BigInt(op==='MULHU'?u:a)*BigInt(op==='MULH'||op==='MUL'?b:z);
    val=Number(BigInt.asIntN(32,op==='MUL'?product:product>>32n));
  }
  if (op==='DIV'||op==='DIVU') val=b===0?-1:(op==='DIV'?a/b:u/z)|0;
  if (op==='REM'||op==='REMU') val=b===0?a:(op==='REM'?a%b:u%z)|0;
  const taken=op==='JAL'||op==='JALR'||!!({BEQ:a===b,BNE:a!==b,BLT:a<b,BGE:a>=b,BLTU:u<z,BGEU:u>=z})[op];
  const target=(op==='JALR'?addr&-2:pc+k)>>>0;
  const trap=f==='T'?op:taken&&(target&3)?'PC alignment':size&&(addr&(size-1))?'Data alignment':size&&addr>=4096?'Data range':'';
  return {...ins,a,b,val,addr,taken,target,trap};
}

function cpuMemory(sim,e) {
  if (!e || !e.size || e.trap) return e;
  const i=e.addr>>>2, shift=(e.addr&3)*8, pad=32-e.size*8;
  if (e.f==='S') {
    const mask=(-1>>>pad)<<shift;
    sim.mem[i]=(sim.mem[i]&~mask)|(e.b<<shift&mask);
  } else {
    const x=sim.mem[i]>>>shift<<pad;
    e={...e,val:e.op.endsWith('U')?x>>>pad:x>>pad};
  }
  return e;
}

const cpuAluCodes={ADD:0,ADDI:0,SUB:1,SLL:2,SLLI:2,SLT:3,SLTI:3,SLTU:4,SLTIU:4,XOR:5,XORI:5,SRL:6,SRLI:6,SRA:7,SRAI:7,OR:8,ORI:8,AND:9,ANDI:9};
// Each displayed row describes the work performed during one clock cycle.
function cpuStepSim(s) {
  if (s.done) return s;
  const p=s.pipe, single=s.stages===1;
  let fetch=s.pc===s.prog.length*4?null:s.prog[s.pc>>>2]||cpuDecode(0,s.pc);
  // A held fetch keeps its identity. A refetch of the same PC starts a new row.
  if (fetch) fetch={...fetch,seq:s.stall?s.active.IF.seq:s.cycle+1};
  if (s.predictor && fetch?.f==='B') fetch={...fetch,...s.predictor.predict(fetch)};
  const x=single?fetch:p.ID;
  const mem=single?null:cpuMemory(s,p.EX);
  const wb=single?null:p.MEM;
  const paths=[];
  s.bypass=[];
  function read(r,operand) {
    if (!r) return 0;
    if (s.forwarding && mem?.rd===r) { s.bypass.push(['MEM',operand,r]); paths.push('MEM → EX x'+r); return mem.val; }
    if (s.forwarding && wb?.rd===r) { s.bypass.push(['WB',operand,r]); paths.push('WB → EX x'+r); return wb.val; }
    return s.regs[r];
  }
  const xi=x&&s.immgen&&!'RFT'.includes(x.f)?{...x,imm:x.f==='H'?s.immgen(x.word)&31:s.immgen(x.word)}:x;
  s.regA=xi?s.regs[xi.rs1]||0:0; // EX register port before forwarding and WB
  const ex=xi?cpuExecute(xi,read(xi.rs1,'A'),read(xi.rs2,'B')):null;
  if (s.fullAlu && ex) {
    const code=cpuAluCodes[ex.op];
    if (code!=null) {
      const rhs=ex.f==='R'?ex.b:ex.imm;
      ex.val=s.fullAlu(ex.a,(code===2||code===6||code===7)?rhs&31:rhs,code);
    }
  } else if (s.arithmetic && ex && ['ADD','ADDI','SUB'].includes(ex.op))
    ex.val=s.arithmetic(ex.a,ex.op==='ADDI'?ex.imm:ex.b,ex.op==='SUB');
  if (s.branch && ex && ex.f==='B') {
    ex.taken=!!s.branch(ex.a,ex.b,(ex.word>>>12)&7);
    ex.trap=ex.taken&&(ex.target&3)?'PC alignment':'';
  }
  // A divide, or a multiply on the two-cycle multiplier, holds execute and the stages before it while older
  // instructions drain.
  let hold=false;
  const divide=ex && !ex.trap && /^(DIV|REM)/.test(ex.op), multiply=ex && !ex.trap && s.multiplyHold && /^MUL/.test(ex.op);
  if (divide || multiply) {
    if (!s.holding) { s.holding=true; s.holdLeft=divide?cpuDivideHold:s.multiplyHold; }
    if (s.holdLeft>0) { s.holdLeft--; hold=true; if (divide) s.divideCycles++; else s.multiplyCycles++; } else s.holding=false;
  }
  const commit=single?(hold?null:cpuMemory(s,ex)):wb;
  const redirect=ex&&(ex.trap||ex.taken!==!!ex.predicted);
  const next=ex?.taken?ex.target:ex?.pc+4;
  if (s.predictor && ex?.f==='B' && !ex.trap) s.predictor.resolve(ex);
  const dep=e=>e?.rd && (p.IF?.rs1===e.rd||p.IF?.rs2===e.rd);
  const stall=hold||!single&&!redirect&&(s.hazard&&p.IF
    ? !!s.hazard(p.IF.rs1,p.IF.rs2,ex?.rd||0,ex?.f==='L'&&ex?.size?1:0,mem?.rd||0,s.forwarding?1:0)
    : ((dep(ex)&&(!s.forwarding||ex.f==='L'&&ex.size))||(!s.forwarding&&dep(mem))));
  if (commit && !commit.trap) {
    if (commit.rd) s.regs[commit.rd]=commit.val;
    s.retired++;
  }
  s.stall=!!stall;
  s.redirect=!!redirect && !single;
  s.cycle++;
  s.commit=commit;
  if (stall) s.stalls++;
  if (stall && !hold) s.hazardStalls++;
  if (redirect && !single) s.flushes++;
  s.event=ex?.trap || (hold?(divide?'Divide':'Multiply')+' · '+(s.holdLeft+1)+(s.holdLeft?' cycles':' cycle')+' left':stall?'Stall · '+(s.forwarding?'load-use':'RAW dependency'):
    redirect?(single?'Jump':'Flush')+' → '+cpuHex(next):paths.join(' · '));
  s.active={IF:fetch,ID:single?fetch:p.IF,EX:ex,MEM:single?commit:mem,WB:commit};
  if (ex?.trap) s.pc=s.prog.length*4;
  else if (redirect) s.pc=next;
  else if (!stall && fetch) s.pc=(s.pc+(fetch.predicted?fetch.imm:4))>>>0;
  s.pipe=single?{}:hold?{IF:p.IF,ID:p.ID,EX:null,MEM:mem}:{IF:redirect?null:stall?p.IF:fetch,ID:redirect||stall?null:p.IF,EX:ex,MEM:mem};
  s.trap=commit?.trap||'';
  s.done=!!s.trap || s.pc===s.prog.length*4 && !Object.values(s.pipe).some(Boolean);
  return s;
}
