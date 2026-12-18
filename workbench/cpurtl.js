// One decode table feeds both the assembler and the generated hardware.
function cpuExecutable(s) {
  if (!['RV32I','RV32IM'].includes(s.isa)||![1,5].includes(s.stages))
    throw Error('Estimates only. Choose RV32I or RV32IM with 1 or 5 stages for execution and RTL.');
}
// Structural choices only affect RTL. The functional model is the arithmetic oracle.
function cpuUnits(s) {
  const add=s.adder==='ripple'?`
wire [32:0] carry;
wire [31:0] sum;
assign carry[0]=sub;
for (genvar k1=0;k1<32;k1=k1+1) begin: ripple
assign sum[k1]=a[k1]^rhs[k1]^carry[k1];
assign carry[k1+1]=(a[k1]&rhs[k1])|((a[k1]^rhs[k1])&carry[k1]);
end`:s.adder==='prefix'?`
wire [31:0] genp[0:5],prop[0:5];
assign genp[0]=a&rhs;
assign prop[0]=a^rhs;
for(genvar l=0;l<5;l=l+1) begin: prefix
localparam integer D=1<<l;
assign genp[l+1]=genp[l]|(prop[l]&(genp[l]<<D));
assign prop[l+1]=prop[l]&((prop[l]<<D)|(32'hffffffff>>(32-D)));
end
wire [31:0] cin=genp[5]|(prop[5]&{32{sub}});
wire [31:0] sum=prop[0]^{cin[30:0],sub};`:
    'wire [31:0] sum=a+rhs+{31\'b0,sub};';
  const shift=s.shifter==='staged'?`
wire [31:0] left[0:5],rightward[0:5];
assign left[0]=a;
assign rightward[0]=a;
for(genvar l=0;l<5;l=l+1) begin: shifter
assign left[l+1]=v[l]?(left[l]<<(1<<l)):left[l];
wire [31:0] shifted=signbit?~((~rightward[l])>>(1<<l)):rightward[l]>>(1<<l);
assign rightward[l+1]=v[l]?shifted:rightward[l];
end
wire [31:0] shl=left[5],shr=rightward[5];`:`
wire [31:0] shl=a<<v[4:0];
wire [31:0] shr=signbit?~((~a)>>v[4:0]):a>>v[4:0];`;
  const base=`wire sub=op==OP_SUB;
wire [31:0] rhs=v^{32{sub}};
wire signbit=(op==OP_SRA || op==OP_SRAI) && a[31];
${add}
${shift}`;
  if (s.isa!=='RV32IM') return base+'\nwire hold=0;';
  // Each multiplier gives the four results: the low word, and the high word for unsigned, signed by unsigned, and
  // signed operands.
  const product=s.multiplier==='twocycle'?`
// Two-cycle multiplier (cpuMultiplyHold): operands are sign- or zero-extended to 33 bits, so one signed product gives
// every high word with no correction. The first execute cycle latches a and the high half of b and multiplies a by
// the low half; the second adds a times the high half. Execute holds for the first, so each carries half the multiply.
wire mul_op=xv && (op==OP_MUL || op==OP_MULH || op==OP_MULHSU || op==OP_MULHU);
wire signed [32:0] mul_x={(op==OP_MULH || op==OP_MULHSU) && a[31],a};
wire signed [32:0] mul_y={op==OP_MULH && b[31],b};
reg mul_done;
reg signed [32:0] mul_a;
reg signed [16:0] mul_bh;
reg signed [49:0] mul_lo;
wire mul_hold=mul_op && !mul_done;
always @(posedge clk) begin
if (!rst_n) mul_done<=0;
else if (mul_done) mul_done<=0;
else if (mul_op) begin mul_done<=1; mul_a<=mul_x; mul_bh<=mul_y[32:16]; mul_lo<=mul_x*$signed({1'b0,mul_y[15:0]}); end
end
wire signed [65:0] product=mul_lo+((mul_a*mul_bh)<<<16);
wire [31:0] mul_lw=product[31:0],mul_hu=product[63:32],mul_hsu=product[63:32],mul_h=product[63:32];`:`
${s.multiplier==='array'?`wire [63:0] partial[0:32];
assign partial[0]=0;
for(genvar l=0;l<32;l=l+1) begin: multiply
assign partial[l+1]=partial[l]+(b[l]?({32'd0,a}<<l):64'd0);
end
wire [63:0] product=partial[32];`:'wire [63:0] product=a*b;'}
wire [31:0] hi=product[63:32]-(a[31]?b:0);
wire [31:0] mul_lw=product[31:0],mul_hu=product[63:32],mul_hsu=hi,mul_h=hi-(b[31]?a:0);
wire mul_hold=0;`;
  return base+'\n'+product+`
wire signed_op=op==OP_DIV || op==OP_REM;
wire [31:0] mag1=signed_op && a[31]?-a:a;
wire [31:0] mag2=signed_op && b[31]?-b:b;
// Restoring divider, one quotient bit per cycle (cpuDivideHold): load, 32 steps, then the result leaves execute.
wire div_op=xv && (op==OP_DIV || op==OP_DIVU || op==OP_REM || op==OP_REMU);
reg div_busy,div_done,div_negq,div_negr,div_zero;
reg [4:0] div_n;
reg [31:0] div_q,div_r,div_d,div_a;
wire [32:0] div_t={div_r,div_q[31]}-{1'b0,div_d};
wire hold=(div_op && !div_done) || mul_hold;
always @(posedge clk) begin
if (!rst_n) begin div_busy<=0; div_done<=0; end
else if (div_busy) begin
div_r<=div_t[32]?{div_r[30:0],div_q[31]}:div_t[31:0];
div_q<={div_q[30:0],!div_t[32]};
div_n<=div_n+1;
if (div_n==31) begin div_busy<=0; div_done<=1; end
end else if (div_done) div_done<=0;
else if (div_op) begin
div_busy<=1; div_n<=0; div_q<=mag1; div_r<=0; div_d<=mag2; div_a<=a;
div_negq<=signed_op && (a[31]^b[31]); div_negr<=signed_op && a[31]; div_zero<=b==0;
end
end
wire [31:0] quotient=div_zero?32'hffffffff:div_negq?-div_q:div_q;
wire [31:0] remainder=div_zero?div_a:div_negr?-div_r:div_r;`;
}

// Forwarding from MEM uses the ALU result, never load data: the hazard unit stalls a load's user until the load
// reaches WB, and forwarding load data would put the data-memory read in the execute stage's timing path.
// An edited hazard unit may not stall, so it keeps load data.
function cpuRtl(s,arithmetic=null) {
  const u=arithmetic&&(arithmetic.alu||arithmetic.branch||arithmetic.hazard||arithmetic.fullAlu||arithmetic.immgen)?arithmetic:{alu:arithmetic};
  const edited=u.fullAlu,adder=!edited&&u.alu;
  const pipe=s.stages===5;
  const instructions=cpuInstructions(s.isa);
  const cases=instructions.map(({op,code,mask,format:f})=>{
    const pattern=Array.from({length:32},(_,i)=>!(mask & 1<<(31-i))?'?':code>>>(31-i)&1).join('');
    const keys=['RIHLSB','RSB','RIHLUJ'].map(k=>+k.includes(f)).join('');
    return `32'b${pattern}: decode={3'b${keys},OP_${op}};`;
  }).join('\n');
  const names=instructions.map(({op},i)=>'OP_'+op+"=6'd"+(i+1)).join(', ');
  return `// ${s.isa} | ${s.stages} stage | separate combinational instruction and data reads
module rv32i_core(
input wire clk, rst_n, imem_valid,
input wire [31:0] imem_rdata, dmem_rdata,
output wire [31:0] imem_addr, dmem_addr, dmem_wdata, dbg_x3,
output wire [3:0] dmem_wstrb,
output wire dmem_we, commit_valid,
output wire [31:0] commit_pc, commit_data,
output wire [4:0] commit_rd,
output wire [2:0] trap);
localparam [5:0] ${names};
function automatic [8:0] decode(input [31:0] word);
begin
casez(word)
${cases}
default: decode=0;
endcase
end
endfunction
reg [31:0] pc,rf[0:31];
reg stopped;
assign imem_addr=pc;
assign dbg_x3=rf[3];
wire fv=imem_valid && !stopped && rst_n;
${pipe?`reg dv,xv,mv,wv;
reg [31:0] di,xi,dp,xp,mp,wp,ma,ms,my,wy;
reg [4:0] mr,wr;
reg [2:0] mt,wt;
reg [5:0] mo;`:`wire xv=fv;
wire [31:0] xi=imem_rdata,xp=pc;`}
wire [31:0] mdata;
wire [8:0] xd=decode(xi);
wire [5:0] op=xd[5:0];
wire [4:0] xr=xd[6]?xi[11:7]:0;
wire [4:0] ra=xi[19:15],rb=xi[24:20];
${['a','b'].map(c=>`wire [31:0] ${c}=r${c}==0?0:${pipe&&s.forwarding?`mv && mr==r${c}?${u.hazard?'mdata':'my'}:wv && wr==r${c}?wy:`:''}rf[r${c}];`).join('\n')}
${u.immgen?`wire [31:0] k;
sheet_${u.immgen.s.id} imm_sheet(.p_word(xi),.p_imm(k));
wire [31:0] v=xi[6:0]==51?b:k;
wire [31:0] u=k,j=k,br=k,addr=a+k;`:`wire [31:0] k={{20{xi[31]}},xi[31:20]};
wire [31:0] v=xi[6:0]==51?b:k;
wire [31:0] u={xi[31:12],12'b0};
wire [31:0] j={{12{xi[31]}},xi[19:12],xi[20],xi[30:21],1'b0};
wire [31:0] br={{20{xi[31]}},xi[7],xi[30:25],xi[11:8],1'b0};
wire [31:0] addr=a+(xi[6:0]==35?{{20{xi[31]}},xi[31:25],xi[11:7]}:k);`}
wire load=xi[6:0]==3, access=load || xi[6:0]==35;
wire [31:0] target=op==OP_JALR?(addr & 32'hfffffffe):xp+(op==OP_JAL?j:br);
${cpuUnits(s)}
${edited?`wire [3:0] fn=${Object.entries(cpuAluCodes).map(([op,num])=>`op==OP_${op}?4'd${num}:`).join('')}4'd15;
wire [31:0] edited_y;
wire [31:0] operand=(fn==2||fn==6||fn==7)?{27'd0,v[4:0]}:v;
sheet_${edited.s.id} full_alu(.p_a(a),.p_b(operand),.p_op(fn),.p_y(edited_y));`:''}
${adder?'wire [31:0] edited_sum; sheet_1 alu_sheet(.p_a(a), .p_b(v), .p_sub(sub), .p_sum(edited_sum));':''}
${u.branch?'wire edited_taken; sheet_4 br_sheet(.p_a(a), .p_b(b), .p_f3(xi[14:12]), .p_taken(edited_taken));':''}
reg taken;
reg [31:0] y;
always @* begin
taken=0;
y=0;
case(op)
OP_ADD,OP_ADDI,OP_SUB: y=${adder?'edited_sum':'sum'};
${s.isa==='RV32IM'?`OP_MUL: y=mul_lw;
OP_MULHU: y=mul_hu;
OP_MULHSU: y=mul_hsu;
OP_MULH: y=mul_h;
OP_DIV,OP_DIVU: y=quotient;
OP_REM,OP_REMU: y=remainder;`:''}
OP_SLL,OP_SLLI: y=shl;
OP_SRL,OP_SRLI,OP_SRA,OP_SRAI: y=shr;
OP_SLT,OP_SLTI: y={31'b0,$signed(a)<$signed(v)};
OP_SLTU,OP_SLTIU: y={31'b0,a<v};
OP_XOR,OP_XORI: y=a^v;
OP_AND,OP_ANDI: y=a&v;
OP_OR,OP_ORI: y=a|v;
OP_LUI: y=u;
OP_AUIPC: y=xp+u;
OP_JAL,OP_JALR: begin y=xp+4; taken=1; end
${u.branch?'OP_BEQ,OP_BNE,OP_BLT,OP_BGE,OP_BLTU,OP_BGEU: taken=edited_taken;':`OP_BEQ: taken=a==b;
OP_BNE: taken=a!=b;
OP_BLT: taken=$signed(a)<$signed(b);
OP_BGE: taken=$signed(a)>=$signed(b);
OP_BLTU: taken=a<b;
OP_BGEU: taken=a>=b;`}
default: y=0;
endcase
${edited?'if(fn!=15)y=edited_y;':''}
end
wire bad_align=(xi[13:12]==1 && addr[0]) || (xi[13:12]==2 && |addr[1:0]);
wire [2:0] fault=op==0?1:op==OP_ECALL?2:op==OP_EBREAK?3:
taken && |target[1:0]?4:access && bad_align?5:access && |addr[31:12]?6:0;
wire kill=xv && (taken || |fault);
${pipe?'':`wire mv=xv;
wire [31:0] ma=addr,ms=b,my=y;
wire [2:0] mt=fault;
wire [5:0] mo=op;`}
wire [4:0] shift={ma[1:0],3'b0};
wire [31:0] r=dmem_rdata>>shift;
assign mdata=mo==OP_LB?{{24{r[7]}},r[7:0]}:
mo==OP_LBU?{24'd0,r[7:0]}:mo==OP_LH?{{16{r[15]}},r[15:0]}:
mo==OP_LHU?{16'd0,r[15:0]}:mo==OP_LW?r:my;
assign dmem_addr=ma;
assign dmem_wdata=ms<<shift;
assign dmem_wstrb=(!rst_n || !mv || |mt)?0:
(mo==OP_SB?4'b0001:mo==OP_SH?4'b0011:mo==OP_SW?4'b1111:4'b0000)<<ma[1:0];
assign dmem_we=|dmem_wstrb;
${pipe?`wire [8:0] dd=decode(di);
wire [4:0] da=dd[8]?di[19:15]:0,db=dd[7]?di[24:20]:0;
${u.hazard?`wire edited_stall; sheet_5 hz_sheet(.p_rs1(da), .p_rs2(db), .p_ex_rd(xv?xr:5'd0), .p_ex_load(xv && load), .p_mem_rd(mv?mr:5'd0), .p_fwd(1'b${s.forwarding?1:0}), .p_stall(edited_stall));
wire stall=dv && !kill && edited_stall;`:`wire dx=xv && xr!=0 && (da==xr || db==xr);
wire dm=mv && mr!=0 && (da==mr || db==mr);
wire stall=dv && !kill && (${s.forwarding?'dx && load':'dx || dm'});`}
assign trap=wv?wt:0;
assign commit_valid=wv && wt==0;
assign commit_pc=wp;
assign commit_rd=wr;
assign commit_data=wy;`:`wire stall=0;
assign trap=xv?fault:0;
assign commit_valid=xv && fault==0 && !hold;
assign commit_pc=xp;
assign commit_rd=xr;
assign commit_data=mdata;`}
integer i;
always @(posedge clk) begin
if (!rst_n) begin
pc<=0; stopped<=0;
for (i=0;i<32;i=i+1) rf[i]<=0;
${pipe?'dv<=0; xv<=0; mv<=0; wv<=0;':''}
end else begin
if (commit_valid && commit_rd!=0) rf[commit_rd]<=commit_data;
if (kill) begin
if (|fault) stopped<=1;
else pc<=target;
end else if (!stall && !hold && fv) pc<=pc+4;
${pipe?`if (!stall && !hold) begin dv<=fv && !kill; di<=imem_rdata; dp<=pc; end
if (!hold) begin xv<=dv && !stall && !kill; xi<=di; xp<=dp; end
mv<=xv && !hold; mp<=xp; mr<=xr; ma<=addr; ms<=b; my<=y; mo<=op; mt<=fault;
wv<=mv; wp<=mp; wr<=mr; wy<=mdata; wt<=mt;`:''}
end
end
\x60ifdef FORMAL
always @* if (rst_n) begin
assert(rf[0]==0);
assert(pc[1:0]==0);
assert(!(commit_valid && |trap));
if (dmem_we) begin
assert(mv && mt==0 && ma<4096);
assert(mo==OP_SB || mo==OP_SH || mo==OP_SW);
end
end
\x60endif
endmodule
${(()=>{const seen=new Set();return [adder,edited,u.immgen,u.branch,pipe?u.hazard:null].filter(Boolean).flatMap(m=>m.rtl().split(/(?=^module sheet_)/m)).filter(b=>{const k=b.match(/^module (sheet_\d+)/)?.[1];if(!k||seen.has(k))return false;seen.add(k);return true;}).join('');})()}`;
}

// Record expected commit and store values alongside the optional Icarus trace.
function cpuBench(s,asm,audit) {
  const sim=cpuCreateSim(asm,s.forwarding,s.stages,s.isa,{multiplier:s.multiplier});
  const hex=n=>"32'h"+cpuHex(n);
  const checks=[];
  const traps=['','ILLEGAL','ECALL','EBREAK','PC alignment','Data alignment','Data range'];
  while (!sim.done && sim.cycle<4096) {
    const stalls0=sim.stalls,flushes0=sim.flushes;
    cpuStepSim(sim);
    const c=sim.commit;
    const test=c ? `dut.commit_pc!==${hex(c.pc)} || trap!==3'd${traps.indexOf(c.trap)} || valid!==1'b${+!c.trap}`+
      (c.trap?'':` || dut.commit_rd!==5'd${c.rd}`+(c.rd?` || dut.commit_data!==${hex(c.val)}`:''))
      : "valid!==0 || trap!==0";
    const m=sim.active.MEM;
    let store=' || we!==0';
    if (m?.f==='S'&&!m.trap) {
      const shift=m.addr&3, mask=((1<<m.size)-1)<<shift;
      store=` || we!==1 || strb!==4'd${mask} || da!==${hex(m.addr)} || wd!==${hex(m.b<<(shift*8))}`;
    }
    if(audit){
      const storeValid=m?.f==='S'&&!m.trap,shift=m?.addr&3;
      audit.push({op:c?.op,values:[+!!(c&&!c.trap),c?.pc,c&&!c.trap?c.rd:null,c&&!c.trap&&c.rd?c.val:null,
        c?traps.indexOf(c.trap):0,+storeValid,storeValid?m.addr:null,storeValid?m.b<<(shift*8):null,
        storeValid?((1<<m.size)-1)<<shift:null],stall:sim.stalls>stalls0,flush:sim.flushes>flushes0});
    }
    checks.push(`${sim.cycle}: if (${test}${store}) $fatal(1,"Mismatch cycle %0d PC %h",cycle,dut.commit_pc);`);
  }
  if (!sim.done) throw Error('Testbench limit of 4096 cycles reached. End the program or use EBREAK.');
  return `\x60timescale 1ns/1ps
module tb_rv32i;
reg clk=0,rst_n=0;
wire [31:0] ia,da,wd,x3;
wire [3:0] strb;
wire [2:0] trap;
wire valid,we;
reg [31:0] imem [0:${sim.prog.length-1}],dmem [0:1023];
wire [31:0] instruction=ia<${sim.prog.length*4}?imem[ia>>2]:0;
rv32i_core dut(.clk(clk),.rst_n(rst_n),.imem_valid(ia!=${sim.prog.length*4}),
.imem_addr(ia),.imem_rdata(instruction),.dmem_addr(da),.dmem_rdata(dmem[da[11:2]]),
.dmem_wdata(wd),.dmem_wstrb(strb),.dmem_we(we),.dbg_x3(x3),.trap(trap),.commit_valid(valid));
always #${(500/s.targetMhz).toFixed(3)} clk=~clk;
integer i,cycle;
always @(posedge clk) if(we)
for(i=0;i<4;i=i+1) if(strb[i]) dmem[da[11:2]][i*8+:8]<=wd[i*8+:8];
initial begin
if ($test$plusargs("vcd")) begin $dumpfile("rtl.vcd"); $dumpvars(0,dut); end
for(i=0;i<1024;i=i+1) dmem[i]=0;
${Array.from(sim.prog.data,([a,v])=>`dmem[${a/4}]=${hex(v)};`).join('\n')}
${sim.prog.map(e=>`imem[${e.pc/4}]=${hex(e.word)};`).join('\n')}
@(negedge clk); rst_n=1;
for(cycle=1;cycle<=${sim.cycle};cycle=cycle+1) begin
@(posedge clk);
${audit?'$display("WBTRACE %0d %h %h %h %h %h %h %h %h %h",cycle,valid,dut.commit_pc,dut.commit_rd,dut.commit_data,trap,we,da,wd,strb);\nif (dut.rf[0]!==0) $fatal(1,"Assertion x0 cycle %0d",cycle);\nif (ia[1:0]!==0) $fatal(1,"Assertion PC alignment cycle %0d",cycle);\nif (valid && |trap) $fatal(1,"Assertion retire on trap cycle %0d",cycle);':''}
case(cycle)
${checks.join('\n')}
endcase
end
@(negedge clk);
${Array.from(sim.regs,(v,i)=>`if(dut.rf[${i}]!==${hex(v)}) $fatal(1,"x${i}");`).join('\n')}
${Array.from(sim.mem,(v,i)=>v?`if(dmem[${i}]!==${hex(v)}) $fatal(1,"mem ${i}");`:'').filter(Boolean).join('\n')}
$display("PASS ${s.isa} x3=%0d dmem0=%0d cycles=${sim.cycle} trap=${sim.trap||'none'}",x3,dmem[0]);
$finish;
end
endmodule
`;
}
