// A CPU sheet binds the current program to editable combinational ALU, Branch & Hazard sheets.
// User sheets have independent clocks and input vectors for bench testing.
const CpuDraw=(()=>{
  const D=Digital, key='pt.cpu.sheets.1', cyan='var(--cyan)', gold='#eeb351', red='#f27b78', blue='#77adfc';
  const baseUnit=D.arithmetic(D.initial());
  let d=D.initial(),sheet=0,sel=0,selSet=new Set(),selWire=null,pending=null,undo=[],redo=[],memory={},cycle=0,run,settings,root;
  let layer='all',zoom=1,radix='hex',showCrit=true,splitTx=true,xray=false,activeBit=0,gateCpuId=0,navStack=[],brk='',message='',fault,probe,history=[],sheetWaves=[],live,keyBound=false;
  const store=()=>typeof projectFiles!=='undefined'?projectFiles:localStorage;
  try {
    const saved=store().getItem(key);
    if(saved){
      d=D.validate(JSON.parse(saved));
      for(const def of D.initial()) if(!d.some(s=>s.id===def.id)) d.push(def);
    }
  } catch { message='Saved sheets unavailable.'; }
  const get=()=>d.find(m=>m.id===sheet);
  const find=id=>get()?.n.find(p=>p.id===id);
  const bind=(id,fn,event='onclick')=>{const el=ui('dg'+id);if(el)el[event]=fn;};
  const button=(id,label,disabled=false)=>'<button id="dg'+id+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
  const text=(x,y,label,color='var(--text)',size=12)=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+color+'">'+esc(label)+'</text>';
  const valOf=(ref,pr)=>ref&&pr?(ref.out&&pr.vo?.[ref.id]?pr.vo[ref.id][ref.out]:pr.v[ref.id])>>>0:0;
  const pinSig=(n,k,pr=probe)=>pr?.pin(n,k)>>>0;
  function txIn(n,pr=probe){
    const pin=(...names)=>pinSig(n,names.find(k=>Object.hasOwn(n.i,k)),pr);
    return {type:n.t,width:n.w,a:pin('a','d'),b:pin('b'),c:pin('c'),d:pin('d'),sel:pin('sel','we','en'),value:pr?.v[n.id]||0,addr:pin('r1','addr')};
  }
  const supply=()=>cpuNodes[settings.node]?.vdd||1.8;
  let lastHit,hover;
  const isGateTx=n=>n&&!D.child(d,n)&&!['Input','Output','Constant','Slice','Join','SignExt','Assert'].includes(n.t);
  const qa=(s,f)=>root.querySelectorAll(s).forEach(f);
  const bitBtns=(attr,w,val,act)=>Array.from({length:Math.min(w,32)},(_,j)=>{const bi=Math.min(w,32)-1-j,v=(val>>>bi)&1;return '<button '+attr+'="'+bi+'" aria-pressed="'+(bi===act)+'" class="dg-bit'+(bi===act?' dg-on':'')+'" title="B'+bi+' · '+v+' · '+(v?supply():0)+' V" aria-label="Bit '+bi+', '+v+'">'+v+'</button>';}).join('');
  function fmt(v,w=32){
    if(v==null) return '—';
    const u=D.cut(v,w);
    if(w===1&&radix!=='bin') return String(u);
    if(radix==='dec') return String(u);
    if(radix==='signed') return String(D.sext(u,w));
    if(radix==='bin') return '0b'+u.toString(2).padStart(Math.min(w,16),'0');
    return '0x'+cpuHex(u).slice(-Math.ceil(w/4));
  }
  function clear(){live=null;run=null;memory={};cycle=0;pending=null;selWire=null;selSet.clear();history=[];sheetWaves=[];probe=null;message='';}
  function remember(){undo.push(JSON.stringify({d,sheet,sel}));if(undo.length>40)undo.shift();redo=[];}
  function syncPpa(){
    try{
      const a=D.arithmetic(d);
      if(settings){settings.sheetDeltaFo4=Math.round((a.fo4-baseUnit.fo4)*10)/10;settings.sheetDeltaGe=a.ge-baseUnit.ge;}
    }catch{}
  }
  function change(fn,layout=false){
    const prev=sheet;
    remember();
    fn();
    try{D.validate(d);}catch(e){({d,sheet,sel}=JSON.parse(undo.pop()));say(e.message);return;}
    syncPpa();
    if(!layout){
      const pins=live;
      clear();
      if(prev!==sheet){navStack=[];gateCpuId=0;}
      else if(navStack.length||gateCpuId)live=pins;
    }
    draw();
  }
  function restore(src,dst){
    if(!src.length)return;
    dst.push(JSON.stringify({d,sheet,sel}));
    ({d,sheet,sel}=JSON.parse(src.pop()));syncPpa();clear();navStack=[];gateCpuId=0;zoom=1;draw();
  }
  function say(t){message=t;const el=ui('dgNote');if(el)el.textContent=t;}
  function select(id,multi=false){
    if(multi&&id){if(selSet.has(id))selSet.delete(id);else selSet.add(id);sel=id;}
    else{sel=id;selSet=id?new Set([id]):new Set();}
    selWire=null;pending=null;draw();
  }
  function go(id,keepCpu=false){
    const saved=run;
    sheet=id;sel=0;selWire=null;lastHit=null;zoom=1;if(!keepCpu){gateCpuId=0;navStack=[];}clear();run=saved;
    if(keepCpu&&run)refreshBinding();
    draw();
  }
  function instance(frame,pr){
    const p=d.find(s=>s.id===frame.id).n.find(n=>n.id===frame.part);
    if(frame.bit!=null){
      const [a,b,cin]=CmosTx.slice({type:p.t,a:pr.pin(p,'a'),b:pr.pin(p,'b')},frame.bit,'Add');
      return {a,b,cin};
    }
    return Object.fromEntries(Object.keys(p.i).map(k=>[k,pr.pin(p,k)]));
  }
  function drillInto(p,bit){
    const m=bit==null?D.child(d,p):d.find(q=>q.name==='FullAdder');
    if(!m||!probe)return say('Connect the parent sheet first.');
    const frame={id:sheet,name:get().name,part:p.id,bit,live,mem:memory,cycle,history,sheetWaves,zoom};
    const pins=instance(frame,probe);
    navStack.push(frame);
    const saved=run;clear();run=saved;
    live=pins;memory=frame.mem[p.id]||{};sheet=m.id;sel=0;zoom=1;
    draw();
  }
  function popStack(idx){
    const st=navStack[idx];if(!st)return;
    navStack=navStack.slice(0,idx);
    const saved=run;clear();run=saved;
    ({id:sheet,part:sel,live,mem:memory,cycle,history,sheetWaves,zoom}=st);
    if(st.bit!=null)activeBit=st.bit;
    draw();
  }
  // Capture all ports from the same cycle. EX operands include bypasses,
  // whereas the register inputs of the forwarding mux precede WB writes.
  function signals(s){
    const {IF:f,ID:i,EX:x,MEM:m,WB:w}=s?.active||{IF:s?.prog[0]};
    const source=pin=>s?.bypass?.find(pair=>pair[1]===pin)?.[0]||'RF';
    const srcA=source('A'),srcB=source('B');
    const useImm=!!x&&x.f!=='R'&&x.f!=='B',operand=useImm?x.imm:x?.b;
    const pc=f?.pc??s?.pc??0,write=!!w?.rd&&!w.trap;
    const pins=[null,
      {pc,target:x?.target||0,taken:+!!x?.taken},
      {next_pc:s?.pc||0,en:+!s?.stall},
      {pc_idx:pc>>>2&15},{word:i?.word||0},
      {rs1:i?.rs1||0,rs2:i?.rs2||0,rd:w?.rd||0,wd:w?.val||0,we:+write},
      {word:i?.word||0},
      {rs1:i?.rs1||0,rs2:i?.rs2||0,ex_rd:x?.rd||0,ex_load:+(x?.f==='L'&&!!x.size),mem_rd:m?.rd||0,fwd:+!!s?.forwarding},
      {a:x?.a||0,b:x?.b||0,f3:(x?.word>>>12)&7},
      {reg_a:s?.regA||0,mem_v:m?.val||0,wb_v:w?.val||0,fwd:['RF','MEM','WB'].indexOf(srcA)},
      {reg_b:x?.b||0,imm:x?.imm||0,use_imm:+useImm},
      {a:x?.a||0,b:operand||0,sub:+(x?.op==='SUB')},
      {a:x?.a||0,b:x?.b||0},{base:x?.a||0,off:x?.imm||0},
      {addr:(m?.size?m.addr>>>2:0)&15,wdata:m?.b||0,we:+(m?.f==='S'&&!m.trap)},
      {alu_y:(w?.size?w.addr:w?.val)||0,mem_y:w?.f==='L'&&w.size?w.val:0,is_ld:+(w?.f==='L'&&!!w.size)},
      {val:w?.val||0,trap:+!!w?.trap}
    ];
    return {pins,srcA,srcB,operand,useImm,f,i,x,m,w};
  }
  function binding(id,sh){
    const sim=run?.sim,{pins,f,m,w}=signals(sim),input=pins[id],state={};
    for(const p of sh.n){
      if(p.t==='RegFile')state[p.id]=sim?.regs||{};
      if(p.t==='ROM'&&id===3)state[p.id]={[input.pc_idx]:f?.word||0};
      if(p.t==='RAM')state[p.id]=Object.fromEntries(Array.from({length:16},(_,j)=>[j,sim?.mem[((m?.size?m.addr>>>2:0)&~15)+j]||0]));
      if(p.t==='Register')state[p.id]=id===2?f?.pc||0:w?.val||0;
    }
    return {input,state};
  }
  function refreshBinding(){
    const top=d.find(s=>s.id===(navStack[0]?.id||sheet));
    ({input:live,state:memory}=binding(gateCpuId,top));
    for(const frame of navStack){
      frame.live=live;frame.mem=memory;
      live=instance(frame,D.compile(d,frame.id).evaluate(live,memory));
      memory=memory[frame.part]||{};
    }
  }
  function stageLabel(id){
    const {f,i,x,m,w,srcA,srcB,useImm,operand}=signals(run?.sim);
    const [stage,ins]=id>=15?['WB',w]:id===14?['MEM',m]:id>=8?['EX',x]:id>=4?['ID',i]:['IF',f];
    let label=stage+' · '+(ins?.text||'idle');
    if(x&&stage==='EX'){
      label+=' · A ← '+srcA+' · B ← '+(useImm?'imm':srcB);
      if(id===11){
        label+=' · A 0x'+cpuHex(x.a)+' · B 0x'+cpuHex(operand)+' · EX 0x'+cpuHex(x.size?x.addr:x.val);
        if(!['ADD','ADDI','SUB'].includes(x.op))label+=' · AddSub preview';
      }
      if(id===13&&x.f==='S')label+=' · store ← '+srcB;
      if(id===8&&x.f!=='B')label+=' · comparator idle';
    }
    return label;
  }
  const openBound=(cid,sid)=>{navStack=[];gateCpuId=cid;go(sid,true);};
  const openAlu=()=>openBound(11,1);
  const openBranch=()=>{if(d.some(s=>s.id===4))openBound(8,4);};
  const openHazard=()=>{if(d.some(s=>s.id===5))openBound(7,5);};
  function config(){
    return JSON.stringify([settings.isa,settings.stages,settings.forwarding,cpuSource(settings)]);
  }
  function prepare(){
    if (run && run.signature===config()) return run;
    const alu=D.arithmetic(d),branch=D.branch(d),hazard=D.hazard(d),immgen=D.immgen(d),fullAlu=D.fullAlu(d);
    syncPpa();
    const make=()=>cpuCreateSim(cpuSource(settings),settings.forwarding,settings.stages,settings.isa);
    const sim=make(),ref=make();
    sim.arithmetic=alu.exec;
    if(branch) sim.branch=branch.exec;
    if(hazard) sim.hazard=hazard.exec;
    if(immgen) sim.immgen=immgen.exec;
    if(fullAlu) sim.fullAlu=fullAlu.exec;
    run={signature:config(),unit:alu,alu,branch,hazard,immgen,fullAlu,sim,ref,frames:[],error:'',
      get waves(){
        return this.frames.filter(f=>f.wave&&f.sim.cycle<=this.sim.cycle).slice(-4096).map(f=>f.wave);
      }};
    record(run);
    return run;
  }
  // The simulator replaces its pipeline records each tick. Arrays are
  // mutable: copy the registers and trace, and share RAM until a store.
  function capture(s,prev){
    return {...s,trace:s.trace.slice(),regs:s.regs.slice(),
      mem:prev&&s.active?.MEM?.f!=='S'?prev.mem:s.mem.slice()};
  }
  function record(r){
    const prev=r.frames.at(-1);
    r.frames.push({sim:capture(r.sim,prev?.sim),ref:capture(r.ref,prev?.ref),
      error:r.error,wave:r.sim.cycle?cpuSnapshot(r.sim):null});
    if(r.frames.length>4097)r.frames.shift();
  }
  function restoreCycle(r,at){
    const frame=r.frames[at-r.frames[0].sim.cycle];
    if(!frame)return;
    for(const k of ['sim','ref'])r[k]=capture(frame[k]);
    r.error=frame.error;
  }
  function moveCpu(at){
    if(at==null)return advance(1,false);
    restoreCycle(run,at);
    if(sheet&&gateCpuId)refreshBinding();
    message='';
  }
  function timeline(seek){
    if(!run)return;
    const first=run.frames[0].sim.cycle,last=run.frames.at(-1).sim.cycle,now=run.sim.cycle;
    const bar=document.createElement('div');
    bar.className='dg-time';
    bar.innerHTML=button('PrevCycle','◀ Back',now===first)+
      button('Replay','▶ Replay',last===first)+
      '<input type="range" id="dgCycle" aria-label="CPU cycle" min="'+first+'" max="'+last+'" value="'+now+'"'+(first===last?' disabled':'')+'>'+
      '<output id="dgPosition">C'+now+' / '+last+'</output>'+button('Latest','Latest',now===last)+
      '<small>'+(first?'Last 4096 cycles · ':'')+(now<last?'History':run.error?'Mismatch':run.sim.done?'Complete':'Live')+'</small>';
    root.firstElementChild.after(bar);
    const slider=ui('dgCycle'),play=ui('dgReplay');
    const step=ui('txStep')||ui('dgCpuStep');
    if(step)step.disabled=!!(run.sim.done||run.error);
    slider.oninput=()=>ui('dgPosition').textContent='C'+slider.value+' / '+last;
    slider.onchange=()=>{seek(+slider.value);ui('dgCycle')?.focus({preventScroll:true});};
    bind('PrevCycle',()=>seek(now-1));
    bind('Latest',()=>seek(last));
    // Each render replaces the controls. An old timer cannot advance
    // another sheet or a different program.
    play.onclick=()=>{
      let pos=now===last?first:now;
      const tick=()=>{
        seek(pos);
        const btn=ui('dgReplay');
        if(!btn||pos===last)return;
        btn.textContent='Ⅱ Pause';
        const timer=setTimeout(()=>{
          if(btn.isConnected&&btn.getClientRects().length){pos++;tick();}
        },350);
        btn.onclick=()=>{clearTimeout(timer);seek(pos);};
      };
      tick();
    };
  }
  function hitBreak(s){
    const b=brk.trim().toLowerCase();
    if(!b) return false;
    if(b==='stall') return !!s.stall;
    if(b==='branch') return !!s.active.EX?.taken;
    if(b==='trap') return !!s.active.EX?.trap;
    const pc=parseInt(b,16);
    return Number.isFinite(pc)&&((s.active.EX?.pc>>>0)===(pc>>>0)||(s.pc>>>0)===(pc>>>0));
  }
  function advance(count,paint=true){
    try{
      const r=prepare();
      let s=r.sim,stopped='';
      for(let i=0;i<count&&!s.done&&!r.error;i++){
        if(s.cycle<r.frames.at(-1).sim.cycle){restoreCycle(r,s.cycle+1);s=r.sim;}
        else{
          cpuStepSim(s);cpuStepSim(r.ref);
          const a=s.active.EX,b=r.ref.active.EX;
          if(a?.val!==b?.val) r.error='Mismatch at '+cpuHex(a.pc)+' · '+a.text+' produced '+fmt(a.val)+', expected '+fmt(b.val);
          else if(a?.taken!==b?.taken) r.error='Branch Mismatch at '+cpuHex(a.pc)+' · '+a.text+' taken='+!!a.taken+', expected '+!!b.taken;
          else if(s.stall!==r.ref.stall) r.error='Hazard Mismatch at cycle '+s.cycle+' · stall='+!!s.stall+', expected '+!!r.ref.stall;
          record(r);
        }
        if(count>1&&!r.error&&hitBreak(s)){stopped='Breakpoint hit ('+brk+') at cycle '+s.cycle;break;}
      }
      if(sheet&&gateCpuId)refreshBinding();
      message=stopped||(count>1&&!s.done&&!r.error?'Paused after 4096 cycles. Run to continue.':'');
    }catch(e){message=e.message;}
    if(paint)draw();
  }
  function topology(s){
    if(!s?.n.length)return '';
    const column=n=>n.t==='Input'||n.t==='Constant'?0:n.x;
    const cols=[...new Set(s.n.map(column))].sort((a,b)=>a-b),pos=new Map(),rows={};
    for(const n of [...s.n].sort((a,b)=>a.y-b.y)){
      const col=cols.indexOf(column(n));
      pos.set(n.id,[col*78+3,(rows[col]||0)*30+4]);rows[col]=(rows[col]||0)+1;
    }
    let links='',nodes='';
    const height=Math.max(...Object.values(rows))*30+4;
    for(const n of s.n){
      const [x,y]=pos.get(n.id);
      for(const k of Object.values(n.i)){
        const from=pos.get(D.parseRef(k).id);if(!from)continue;
        const [a,b]=from;
        links+='<path d="M'+(a+58)+' '+(b+10)+'H'+(a+68)+'V'+(y+10)+'H'+x+'" fill="none" stroke="currentColor" stroke-width="2"/>';
      }
      const c=isGateTx(n)?cyan:'var(--muted)';
      nodes+='<rect x="'+x+'" y="'+y+'" width="58" height="20" rx="4" stroke="'+c+'" fill="var(--bg)"/>'+text(x+4,y+14,(/Input|Output|Constant/.test(n.t)?n.name:n.t).slice(0,7),c,12);
    }
    return '<svg class="dg-topology" viewBox="0 0 '+(cols.length*78-13)+' '+height+'" aria-label="'+esc(s.name)+' gates">'+links+nodes+'</svg>';
  }
  function blockPreview(id){
    const s=blockSheet(id),pins=signals(run?.sim).pins[id];
    if(!s)return '';
    return topology(s)+'<small>'+esc(stageLabel(id))+'</small>'+(pins?icTable(['Input','Live'],D.inputs(s).filter(n=>Object.hasOwn(pins,n.name)).map(n=>[n.name,fmt(pins[n.name],n.w)])):'<small>Idle · sheet test inputs</small>');
  }
  function cpuMap(){
    const s=run?.sim,{f,i,x,m,w,operand,srcA,srcB}=signals(s);
    const stall=s?.stall,flush=s?.redirect,pipe=settings.stages===5;
    const op=x?.op;
    const add=['ADD','ADDI','SUB'].includes(op);
    const control=x?.f==='B'||op==='JAL'||op==='JALR';
    const fromReg=pin=>(pin==='A'?srcA:srcB)==='RF';
    const blocks=[],links=[];
    const bxy='|28,76,Next PC|28,202,PC|28,328,Instruction ROM|246,76,Control|246,202,Registers|246,328,Immediate ↗|246,454,Interlock ↗|480,76,Branch / jump ↗|480,202,Operand A|480,328,Operand B|686,202,ALU ↗|686,454,MUL / DIV|908,202,Load / store|908,328,Data RAM|1134,202,Writeback MUX|1134,76,Retire'.split('|');
    const b=(id,v,inf,act,tone=cyan)=>{const [X,Y,nm]=bxy[id].split(',');blocks.push({id,X:+X,Y:+Y,name:nm,value:v,info:inf,active:!!act,tone});};
    b(1,fmt(s?.pc),flush?'Redirect':stall?'Hold PC':'Sequential fetch',1,flush?red:stall?gold:cyan);
    b(2,fmt(f?.pc),'Instruction byte address',f);
    b(3,fmt(f?.word),f?.text,f);
    b(4,i?.op,'Decode opcode and register fields',i);
    b(5,i?'x'+i.rs1+'   x'+i.rs2:'',i?.text,i);
    b(6,fmt(i?.imm),'Decoded immediate · '+(i?.imm??'—'),i&&!'RFT'.includes(i.f));
    b(7,stall?'STALL':pipe?'Ready':'Bypassed',s?.event||'Click to edit HazardUnit',pipe,stall?gold:cyan);
    b(8,x?.taken?fmt(x.target):'Fall through',x?.text||'Click to edit BranchCmp',control,flush?red:cyan);
    b(9,fmt(x?.a),'Forwarded register A',x);
    b(10,fmt(operand),'Register B or immediate',x);
    b(11,fmt(x?.size?x.addr:x?.val),x?.text,x&&!/^(MUL|DIV|REM)/.test(op),add?gold:cyan);
    b(12,fmt(x?.val),op,x&&/^(MUL|DIV|REM)/.test(op));
    b(13,fmt(x?.addr),x?.text,x?.size);
    b(14,fmt(m?.f==='S'?m.b:m?.val),m?.size+' bytes',m?.size);
    b(15,fmt(w?.val),w?.text,w?.rd&&!w.trap);
    b(16,w?.trap||w?.op,w?.text,w,w?.trap?red:cyan);
    const wire=(path,active,group='data',color=cyan)=>links.push({path,active,group,color});
    const wp='M105 140V202|M105 266V328|M182 360H211V108H246|M211 234H246|M211 360H246|M400 108H480|M480 95H445V36H105V76|M400 234H480|M400 244H426V342H480|M400 360H480|M634 234H686|M634 360H658V250H686|M840 234H908|M985 266V328|M1062 360H1098V250H1134|M840 212H865V168H1110V220H1134|M1211 202V140|M1288 234H1312V585H12V175H323V202|M246 486H194V253H182|M634 246H644V475H686|M634 370H644V494H686|M840 486H875V168'.split('|');
    const wa=[f,f,i,i,i,control,x?.taken,x&&fromReg('A'),(x?.f==='R'||x?.f==='B')&&fromReg('B'),x&&x.f!=='R'&&x.f!=='B',x,x,x?.size,m?.size,m?.size&&m.f==='L',w&&!w.size,w,w?.rd&&!w.trap,stall,blocks[11].active,blocks[11].active,blocks[11].active];
    wp.forEach((p,k)=>wire(p,wa[k],k===5||k===6||k===18?'control':'data',k===5?blue:k===6?red:k===18?gold:cyan));
    for(const [j,stage] of ['MEM','WB'].entries()) for(const [k,pin] of ['A','B'].entries()){
      if(pipe&&settings.forwarding) wire('M'+(j?1210:1050)+' 266V'+(555-j*16-k*7)+'H'+(448+j*10+k*5)+'V'+(216+126*k)+'H480',s?.bypass?.some(([s,p])=>s===stage&&p===pin&&(pin==='A'||x.f!=='S')),'bypass',gold);
      if(k===1 && pipe && settings.forwarding && x?.f==='S')
        wire('M'+(j?1210:1050)+' 266V515H895V243H908',s.bypass.some(([s,p])=>s===stage&&p==='B'),'bypass',gold);
    }
    const labels=['IF   Fetch','ID   Decode','EX   Execute','MEM   Memory','WB   Commit'],xs=[24,242,476,904,1130];
    const stages=xs.map((v,j)=>text(v,19,labels[j],blue,13)).join('');
    const regs=pipe?[214,440,876,1100].map((v,j)=>'<path d="M'+v+' 48V519" stroke="var(--muted)" stroke-dasharray="3 7" opacity=".5"/>'+text(v-18,60,['IF/ID','ID/EX','EX/MEM','MEM/WB'][j],'var(--muted)',10)).join(''):'';
    const lines=links.filter(l=>layer==='all'||layer===l.group).sort((a,b)=>+!!a.active- +!!b.active).map(l=>
      '<path d="'+l.path+'" stroke="'+(l.active?l.color:'var(--muted)')+'" opacity="'+(l.active?1:.28)+'" stroke-width="'+(l.active?2.8:1.5)+'" marker-end="url(#dgArrow)" fill="none"/>').join('');
    const txCnt=' 896T 512T 24kT 240T 8.2kT 380T 140T 420T 192T 192T 1.2kT 18kT 896T 196kT 192T 512T'.split(' ');
    const parts=blocks.map(b=>{const c=b.active?b.tone:'var(--muted)';return '<g data-id="'+b.id+'" tabindex="0" role="button" aria-label="'+b.name+'" transform="translate('+b.X+' '+b.Y+')"><rect width="154" height="64" rx="8" fill="var(--bg)" stroke="'+(sel===b.id?'var(--text)':c)+'" stroke-width="'+(sel===b.id?3:1.4)+'"/>'+
      text(12,23,b.name,c,14)+text(12,46,b.active?b.value||'—':'idle')+'<text x="146" y="57" text-anchor="end" font-size="9" fill="var(--muted)">'+(txCnt[b.id]||'')+' ↘</text></g>';}).join('');
    const cur=blocks.find(n=>n.id===sel);
    const info=cur?'<h4>'+cur.name+' ('+(txCnt[cur.id]||'')+')</h4><p>'+esc(cur.active?cur.info||cur.value:'Inactive this cycle')+'</p><div class="ic-actions">'+button('CpuGate','Gate View ↗')+button('CpuTx','Transistors ↗')+button('CpuStk','Stick ↗')+'</div>'+blockPreview(sel):'<h4>Inspect a block</h4><p>Click to inspect; double-click for Gate View.</p>';
    const boundInfo=run?'<p><small>Active sheets · ALU '+run.alu.fo4+' FO4 / '+run.alu.ge+' GE'+(run.branch?' · Branch '+run.branch.fo4+' FO4':'')+(run.hazard?' · Hazard '+run.hazard.fo4+' FO4':'')+'</small></p>':'';
    return {svg:stages+regs+lines+parts,width:1330,height:606,info:info+
      '<div class="ic-actions">'+button('Alu','ALU')+button('Br','Branch',!d.some(s=>s.id===4))+button('Hz','Hazard',!d.some(s=>s.id===5))+'</div>'+boundInfo+
      '<label>ISA<select id="dgISA">'+['RV32I','RV32IM'].map(v=>icOption(v,v,settings.isa)).join('')+'</select></label>'+
      '<label>Core<select id="dgCore">'+['Single cycle','5 · interlocked','5 · forwarding'].map((v,j)=>icOption(j,v,pipe?settings.forwarding?2:1:0)).join('')+'</select></label>'+
      '<h4>Live signals</h4>'+icTable(['Signal','Value'],[['PC',fmt(s?.pc)],['Stall',+!!stall],['Flush',+!!flush],['Write',w?.rd&&!w.trap?'x'+w.rd:'—'],['Data',w?.rd?fmt(w.val):'—'],['Retired',s?.retired||0]])};
  }
  const pitch=22;
  const portY=j=>54+pitch*j;
  function geometry(n){
    const {pins,width,outs}=D.ports(d,n);
    const list=Object.keys(pins),outList=Object.keys(outs);
    const h=Math.max(80,48+pitch*Math.max(list.length,outList.length));
    return {list,pins,width,outs,outList,h,mid:h/2};
  }
  function gateBody(p,list,h,mid,c,sw,hi){
    const fill=hi?'rgba(137,224,233,.13)':'var(--bg)',st='fill="'+fill+'" stroke="'+c+'" stroke-width="'+sw+'"',ls='stroke="'+c+'" stroke-width="1.6" fill="none"';
    const stubs=list.map((_,j)=>'<line x1="0" y1="'+portY(j)+'" x2="22" y2="'+portY(j)+'" '+ls+'/>').join('');
    const inv=cx=>'<circle cx="'+cx+'" cy="'+mid+'" r="6" fill="var(--bg)" stroke="'+c+'" stroke-width="'+sw+'"/>';
    const r=mid-6,t=p.t;
    if(t==='And'||t==='Nand'){
      const rx=t==='Nand'?92:102,nx=rx+r;
      return stubs+'<line x1="'+nx+'" y1="'+mid+'" x2="166" y2="'+mid+'" '+ls+'/><path d="M16 6H'+rx+'A'+r+' '+r+' 0 0 1 '+rx+' '+(h-6)+'H16Z" '+st+'/>'+(t==='Nand'?inv(nx+6):'');
    }
    if(t==='Or'||t==='Nor'||t==='Xor'||t==='Xnor'){
      const x0=t[0]==='X'?18:12,nx=t.endsWith('or')&&t!=='Or'&&t!=='Xor'?142:154;
      const xorArc=t[0]==='X'?'<path d="M8 6Q26 '+mid+' 8 '+(h-6)+'" stroke="'+c+'" stroke-width="'+sw+'" fill="none"/>':'';
      return stubs+'<line x1="'+nx+'" y1="'+mid+'" x2="166" y2="'+mid+'" '+ls+'/>'+xorArc+
        '<path d="M'+x0+' 6Q'+(x0+20)+' '+mid+' '+x0+' '+(h-6)+'H78Q120 '+(h-6)+' '+nx+' '+mid+'Q120 6 78 6Z" '+st+'/>'+(nx===142?inv(148):'');
    }
    if(t==='Not') return stubs+'<line x1="148" y1="'+mid+'" x2="166" y2="'+mid+'" '+ls+'/><path d="M18 8L134 '+mid+'L18 '+(h-8)+'Z" '+st+'/>'+inv(141);
    if(t==='Mux'||t==='Mux4') return stubs+'<line x1="150" y1="'+mid+'" x2="166" y2="'+mid+'" '+ls+'/><path d="M16 4L150 18V'+(h-18)+'L16 '+(h-4)+'Z" '+st+'/>';
    if(t==='Input'||t==='Constant') return '<line x1="154" y1="'+mid+'" x2="166" y2="'+mid+'" '+ls+'/><path d="M4 10H134L156 '+mid+'L134 '+(h-10)+'H4Z" '+st+'/>';
    if(t==='Output') return stubs+'<path d="M12 '+mid+'L34 10H162V'+(h-10)+'H34Z" '+st+'/>';
    const clk=(t==='Register'||t==='Counter')?'<path d="M0 '+(h-18)+'L11 '+(h-12)+'L0 '+(h-6)+'" stroke="'+c+'" stroke-width="1.6" fill="none"/>':'';
    const mem=(t==='RAM'||t==='ROM'||t==='RegFile')?'<path d="M139 9h16v14h-16zM139 14h16M139 19h16" stroke="'+c+'" stroke-width="1.3" fill="none"/>':'';
    const ast=t==='Assert'?'<path d="M147 9v7M147 19v2" stroke="'+c+'" stroke-width="1.8" fill="none"/>':'';
    return '<rect width="166" height="'+h+'" rx="8" '+st+'/>'+clk+mem+ast;
  }
  function sheetMap(unit){
    const s=get(),nodes=s.n,n=find(sel);
    const crit=showCrit&&unit?.critical;
    let width=1010,height=480,wires='',parts='',info='',bitBar='';
    for(const p of nodes){
      const {list,pins,width:w,outs,outList,h,mid}=geometry(p),{x,y,id}=p;
      width=Math.max(width,x+215);height=Math.max(height,y+h+50);
      const isCrit=crit?.has(id),isSel=sel===id||selSet.has(id),hi=!!probe?.v[id];
      const color=pending?.id===id?gold:isSel?cyan:isCrit?red:hi&&w===1?cyan:'var(--muted)';
      const name=D.child(d,p)?.name||p.t,sw=isSel?3:isCrit?2.2:1.6;
      const isGate=/^(And|Nand|Or|Nor|Xor|Xnor|Not|Mux|Mux4|Input|Constant|Output)$/.test(p.t);
      const pin=(k,X,Y,lit,title)=>'<circle data-pin="'+k+'" cx="'+X+'" cy="'+Y+'" r="7" fill="'+(lit?cyan:'var(--bg)')+'" stroke="'+(lit?cyan:gold)+'" stroke-width="2"><title>'+esc(title)+'</title></circle>';
      const txN={Not:2,Nand:4,Nor:4,And:6,Or:6,Xor:8,Xnor:10,Mux:6,Mux4:18,Register:16,RegFile:8,RAM:6,ROM:6,Add:28}[p.t]||0;
      const txB=txN?'<text x="154" y="16" text-anchor="end" font-size="9" fill="var(--muted)">'+(txN*(w>1?w:1))+'T ↘</text>':'';
      const io=/^(Input|Output|Constant)$/.test(p.t),ct=(yy,sz,cl,t0,b='')=>'<text x="82" y="'+yy+'" text-anchor="middle" font-size="'+sz+'" '+b+'fill="'+cl+'">'+esc(t0)+'</text>';
      parts+='<g data-id="'+id+'" tabindex="0" role="button" aria-label="'+esc(p.name)+'" transform="translate('+x+' '+y+')">'+gateBody(p,list,h,mid,color,sw,hi)+txB+
        (isGate ? ct(mid-6,13,color,io?p.name.slice(0,14):p.t.toUpperCase(),'font-weight="700" ')+ct(mid+10,11,'var(--muted)',(io?p.t:p.name.slice(0,14))+' · '+w+'b')+ct(mid+25,12,hi?cyan:'var(--muted)',fmt(probe?.v[id],w),'font-weight="700" ')
          : text(10,18,p.name.slice(0,17),color,13)+text(10,35,name.slice(0,14)+' · '+w+'b','var(--muted)',11)+text(58,h-10,fmt(probe?.v[id],w),cyan,12));
      if(outList.length===1){
        parts+=pin('source-port',166,mid,pending?.id===id,p.name+' · '+w+' bit');
      } else {
        outList.forEach((ok,j)=>{
          const oy=portY(j),ow=outs[ok];
          parts+=pin('out:'+ok,166,oy,pending?.id===id&&pending?.out===ok,ok+' · '+ow+' bit')+
            '<text x="154" y="'+(oy+4)+'" text-anchor="end" font-size="11" fill="var(--muted)">'+esc(ok.slice(0,7))+'</text>';
        });
      }
      list.forEach((k,j)=>{
        const ref=D.parseRef(p.i[k]),a=find(ref.id),py=portY(j);
        parts+=pin(k,0,py,!!a,k+' · '+(pins[k]||w)+' bit')+text(12,py+4,k.slice(0,7));
        if(!a)return;
        const q=geometry(a),sx=a.x+166;
        const outIdx=ref.out&&q.outList.length>1?Math.max(0,q.outList.indexOf(ref.out)):0;
        const sy=a.y+(q.outList.length>1?portY(outIdx):q.mid),ey=y+py;
        const midX=p.wx?.[k]??(x-sx>34?sx+(x-sx)/2+(a.id%3-1)*9+j*5:sx+18);
        const path=(p.wx?.[k]!=null||x-sx>34)?'H'+midX+'V'+ey:'H'+(sx+18)+'V'+(Math.max(a.y+q.h,y+h)+20+j*6)+'H'+(x-20)+'V'+ey;
        const aw=D.driverWidth(d,a,ref.out);
        const wKey=id+':'+k,isSelW=selWire===wKey,val=pinSig(p,k);
        const wCrit=isCrit&&crit?.has(a.id),sa=p.f&&Object.hasOwn(p.f,k)?p.f[k]:null;
        const tone=sa!=null?red:aw!==pins[k]?red:isSelW?gold:sel===id||sel===a.id?gold:wCrit?red:val?cyan:'var(--muted)';
        wires+='<path data-wire="'+wKey+'" d="M'+sx+' '+sy+path+'H'+x+'" stroke="'+tone+'" stroke-width="'+(isSelW?4:pins[k]>1?3:1.6)+'" '+(sa!=null?'stroke-dasharray="6 3"':'')+' fill="none" style="cursor:pointer"><title>'+esc(a.name+(ref.out?'.'+ref.out:'')+' → '+p.name+'.'+k+' · '+aw+'b · '+(sa!=null?'SA'+sa:fmt(val,aw)))+'</title></path>';
        const bx=Math.round(midX),by=Math.round((sy+ey)/2);
        if(sa!=null) wires+='<rect x="'+(bx-13)+'" y="'+(by-8)+'" width="26" height="15" rx="3" fill="'+red+'"/><text x="'+bx+'" y="'+(by+3)+'" text-anchor="middle" font-size="9" fill="#000">SA'+sa+'</text>';
        else if(pins[k]>1) wires+='<line x1="'+(bx-4)+'" y1="'+(by+4)+'" x2="'+(bx+4)+'" y2="'+(by-4)+'" stroke="'+tone+'" stroke-width="1.3"/><text x="'+(bx+5)+'" y="'+(by-2)+'" font-size="9" fill="'+tone+'">'+pins[k]+'</text>';
        if(isSelW) wires+='<circle data-wp="'+wKey+'" cx="'+bx+'" cy="'+by+'" r="6" fill="'+gold+'" stroke="var(--bg)" stroke-width="2" style="cursor:ew-resize"><title>Drag horizontally to route wire</title></circle>';
      });
      parts+='</g>';
    }
    if(selWire){
      const [wid,wk]=selWire.split(':'),wn=find(+wid),ref=wn&&D.parseRef(wn.i[wk]),wa=ref&&find(ref.id);
      const sa=wn?.f&&Object.hasOwn(wn.f,wk)?wn.f[wk]:null,aw=wa?D.driverWidth(d,wa,ref.out):1;
      const val=pinSig(wn,wk),driver=valOf(ref,probe);
      if(activeBit>=aw)activeBit=0;
      const v=val>>>activeBit&1;
      bitBar=probe?'<div class="dg-word"><small>B'+(aw-1)+'</small>'+bitBtns('data-wbit',aw,val,activeBit)+'<small>B0</small>'+'</div>':'';
      info='<h4>Selected wire</h4><p>'+esc((wa?.name||'?')+(ref?.out?'.'+ref.out:'')+' → '+(wn?.name||'?')+'.'+wk)+' · '+aw+'b</p>'+
        (probe?'<p class="dg-probe">0x'+cpuHex(D.cut(val,aw)).slice(-Math.ceil(aw/4))+'<br>0b'+D.cut(val,aw).toString(2).padStart(aw,'0')+'</p>'+
        '<strong>B'+activeBit+' · '+(v?'HIGH':'LOW')+' · '+(v?supply():0)+' V</strong>'+(sa!=null?'<p>SA'+sa+' · driver '+fmt(driver,aw)+'</p>':''):'<p>Signal unavailable</p>')+
        '<div class="ic-actions">'+button('GoDrv','← Driver')+button('GoSnk','Sink →')+button('Sa0','SA0')+button('Sa1','SA1')+button('SaClr','Clear',sa==null)+button('CutWire','Cut')+'</div>'+
        '<p><small>Drag handle to route; click a bit for CMOS.</small></p>';
    } else if(n){
      const {list,width:w,outList}=geometry(n);
      const field=(k,label,v)=>'<label>'+label+'<input id="dg'+k+'" value="'+esc(v)+'"></label>';
      info='<h4>'+n.t+' · '+w+' bit</h4><div class="dg-fields">'+field('Name','Signal name',n.name);
      if(D.child(d,n)) info+=button('Inside','Open sheet');
      else info+=field('Bits','Width',n.w);
      info+='</div>';
      if(['Input','Constant','Slice','Join','Register','Counter','ROM'].includes(n.t))
        info+=field('Value',n.t==='Slice'?'Low bit':n.t==='Join'?'Low width':['Register','Counter'].includes(n.t)?'Reset value':n.t==='ROM'?'Default word':'Value',n.v);
      if(['Slice','SignExt','RAM'].includes(n.t))
        info+=field('Count',n.t==='Slice'?'Slice width':n.t==='SignExt'?'Output width':'Addr bits (4-6)',n.q||(n.t==='SignExt'?32:n.t==='RAM'?4:1));
      if(n.t==='ROM')
        info+='<label>ROM words (0..15)<input id="dgRom" value="'+esc((n.m||[]).join(','))+'"></label>';
      if(outList.length>1) info+='<p>'+outList.map(k=>esc(k)+'='+fmt(probe?.vo?.[n.id]?.[k],D.driverWidth(d,n,k))).join(' · ')+'</p>';
      else info+='<p>Output '+fmt(probe?.v[n.id],w)+(unit?' · '+unit.depth[n.id]+' FO4':'')+'</p>';
      const drivers=list.length?icTable(['Pin','Driver'],list.map(k=>{const r=D.parseRef(n.i[k]),a=find(r.id);return [k,a?a.name+(r.out?'.'+r.out:''):'—'];})):'';
      const canTx=isGateTx(n);
      if(canTx){
        const {a:av,b:bv}=txIn(n);
        const bits=n.w;
        if(activeBit>=bits) activeBit=0;
        if(bits>1)bitBar='<div class="dg-word"><small>A · B'+activeBit+'</small>'+bitBtns('data-gbit',bits,av,activeBit)+'</div>';
        if(['Add','Sub'].includes(n.t)&&d.some(q=>q.name==='FullAdder'))info+=button('Full','FullAdder · B'+activeBit+' ↘',!probe);
        const ba=(av>>>activeBit)&1,bb=(bv>>>activeBit)&1;
        if(['Not','And','Nand','Or','Nor','Xor','Xnor'].includes(n.t)){
          const fn={Not:a=>a^1,And:(a,b)=>a&b,Nand:(a,b)=>(a&b)^1,Or:(a,b)=>a|b,Nor:(a,b)=>(a|b)^1,Xor:(a,b)=>a^b,Xnor:(a,b)=>(a^b)^1}[n.t],n1=n.t==='Not';
          const rows=n1?[[0,1],[1,0]]:[[0,0],[0,1],[1,0],[1,1]].map(([p,q])=>[p,q,fn(p,q)]);
          info+='<h4>Gate Truth Table</h4><table class="dg-truth"><tr>'+(n1?'<th>A</th><th>Y</th>':'<th>A</th><th>B</th><th>Y</th>')+'</tr>'+
            rows.map(r=>'<tr'+((n1?r[0]===ba:r[0]===ba&&r[1]===bb)?' class="dg-match"':'')+'>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</table>';
        }
        if(splitTx&&typeof CmosTx!=='undefined'&&CmosTx.mini){
          const vdd=supply();
          info+='<h4>Live CMOS'+(bits>1?' (B'+activeBit+')':'')+'</h4>'+CmosTx.mini(txIn(n),activeBit,vdd);
        }
      }
      info+=drivers+'<div class="ic-actions">'+(canTx?button('Tx','Transistors ↗'):'')+button('Unwire','Clear inputs')+(w>=2&&w<=8&&n.t!=='Output'&&n.t!=='Assert'?button('Split','Split bits'):'')+button('Copy','Duplicate')+button('Delete','Delete')+'</div>';
    }else info='<h4>'+s.name+'</h4><p>Click a gate for CMOS preview & truth table, click a wire to probe bits or inject faults.</p>';
    if(unit) info+='<p><small>Critical path: <strong>'+unit.fo4+' FO4</strong> · Area: <strong>'+unit.ge+' GE</strong></small></p>';
    const tt=unit&&D.truthTable(unit);
    if(tt) info+='<details><summary>Truth table ('+tt.rows.length+' rows)</summary>'+icTable(tt.head,tt.rows.slice(0,16))+'</details>';
    info+='<label>Sheet name<input id="dgTitle" value="'+esc(s.name)+'"></label>';
    if(sheet!==1)info+=button('Remove','Delete sheet');
    return {width,height,info,bitBar,svg:wires+parts+'<path id="dgPreview" pointer-events="none" stroke="'+gold+'" stroke-width="2" stroke-dasharray="5 4" fill="none"/>'};
  }
  function connect(id,k){
    if(k==='source-port'||k.startsWith('out:')){
      const out=k==='source-port'?null:k.slice(4)||null;
      pending=pending&&pending.id===id&&pending.out===out?null:{id,out};
      selWire=null;message='';draw();return;
    }
    const n=find(id);
    if(!pending){
      if(n.i[k]) change(()=>delete n.i[k]);
      else say('Select an output pin first.');
      return;
    }
    const a=find(pending.id);
    if(!a||n.i[k])return say('Disconnect the existing driver first.');
    const aw=D.driverWidth(d,a,pending.out);
    if(aw!==geometry(n).pins[k])return say('Width mismatch ('+aw+'b vs '+geometry(n).pins[k]+'b) · use Slice, Join or SignExt.');
    const ref=pending.out?pending.id+'.'+pending.out:pending.id;
    change(()=>{n.i[k]=ref;sel=id;});
  }
  function add(t,point,copy){
    const s=get(),id=Math.max(0,...s.n.map(p=>p.id))+1;
    let x=point?.x??(copy?copy.x+32:30+s.n.length%4*236);
    let y=point?.y??(copy?copy.y+42:32+Math.floor(s.n.length/4)*146);
    const w=t==='Join'?2:t==='SignExt'?12:t==='RegFile'?32:1;
    const q=t==='SignExt'?32:t==='RAM'?4:null;
    const part=D.item(id,t,Math.max(12,Math.round(x)),Math.max(12,Math.round(y)),w,'net'+id,{},t==='Join'?1:0,q);
    if(copy) Object.assign(part,{w:copy.w,v:copy.v,q:copy.q,m:copy.m?[...copy.m]:undefined,i:{...copy.i}});
    change(()=>{s.n.push(part);sel=id;});
  }
  function newSheet(){
    const id=Math.max(...d.map(s=>s.id))+1;
    change(()=>{d.push({id,name:'Sheet'+id,n:[]});sheet=id;sel=0;});
  }
  function deleteSel(){
    if(selWire){
      const [wid,wk]=selWire.split(':'),wn=find(+wid);
      if(wn&&wn.i[wk]) change(()=>{delete wn.i[wk];selWire=null;});
      return;
    }
    const n=find(sel);
    if(!n)return;
    change(()=>{
      get().n=get().n.filter(p=>p!==n);
      for(const p of get().n)for(const k in p.i)if(D.parseRef(p.i[k]).id===n.id)delete p.i[k];
      sel=0;pending=null;
    });
  }
  function exportSvg(){
    const svg=ui('dgBoard');
    if(!svg)return;
    const cs=getComputedStyle(document.documentElement);
    const vars=['--bg','--bg2','--text','--muted','--cyan'].map(k=>k+':'+cs.getPropertyValue(k).trim()).join(';');
    const out='<svg xmlns="http://www.w3.org/2000/svg" viewBox="'+svg.getAttribute('viewBox')+'" style="'+vars+';background:'+cs.getPropertyValue('--bg2').trim()+';font-family:system-ui,sans-serif">'+svg.innerHTML+'</svg>';
    downloadText((sheet?'sheet_'+sheet:'cpu_datapath')+'.svg',out,'image/svg+xml');
  }
  function blockSheet(id){
    const sid={11:1,8:4,7:5}[id];
    if(sid)return d.find(s=>s.id===sid);
    if(id===6)return d.find(s=>s.name==='ImmGen')||D.template('ImmGen',Math.max(...d.map(q=>q.id))+1);
    const raw='1=NextPC|I,24,50,32,pc|C,24,180,32,four,,4|I,24,300,32,target|I,24,420,1,taken|Add,260,80,32,pc4,a:1;b:2|Mux,500,190,32,mux_pc,a:5;b:3;sel:4|O,740,198,32,next_pc,a:6#2=PCReg|I,24,60,32,next_pc|I,24,200,1,en|Register,280,100,32,pc_reg,d:1;en:2|O,540,108,32,pc,a:3#3=InstrROM|I,24,100,4,pc_idx|ROM,270,100,32,irom,addr:1|O,520,108,32,word,a:2#4=ControlPLA|I,24,80,32,word|Slice,230,80,32,op,a:1,0,7|C,230,210,7,op_br,,99|C,230,320,7,op_ld,,3|Equal,460,110,7,is_br,a:2;b:3|Equal,460,250,7,is_ld,a:2;b:4|Or,690,170,1,ctrl,a:5;b:6|O,910,178,1,br_ld,a:7#5=RegFileUnit|I,24,24,5,rs1|I,24,114,5,rs2|I,24,204,5,rd|I,24,294,32,wd|I,24,384,1,we|RegFile,270,130,32,rf,r1:1;r2:2;wd:3;d:4;we:5|O,540,120,32,a,a:6.a|O,540,220,32,b,a:6.b#9=FwdMuxA|I,24,40,32,reg_a|I,24,150,32,mem_v|I,24,260,32,wb_v|C,24,370,32,zero,,0|I,24,470,2,fwd|Mux4,290,170,32,mux_a,a:1;b:2;c:3;d:4;sel:5|O,540,178,32,op_a,a:6#10=FwdMuxB|I,24,40,32,reg_b|I,24,160,32,imm|I,24,290,1,use_imm|Mux,280,130,32,mux_b,a:1;b:2;sel:3|O,530,138,32,op_b,a:4#12=MulUnit|I,24,60,32,a|I,24,200,32,b|Mul,280,120,32,mul32,a:1;b:2|O,530,128,32,prod,a:3#13=LsuAddr|I,24,60,32,base|I,24,200,32,off|Add,280,120,32,ea,a:1;b:2|O,530,128,32,addr,a:3#14=DataRamUnit|I,24,40,4,addr|I,24,150,32,wdata|I,24,260,1,we|RAM,280,110,32,dmem,addr:1;d:2;we:3|O,530,118,32,rdata,a:4#15=WbMux|I,24,50,32,alu_y|I,24,170,32,mem_y|I,24,290,1,is_ld|Mux,280,130,32,wb_sel,a:1;b:2;sel:3|O,530,138,32,rd_val,a:4#16=RetireUnit|I,24,50,32,val|I,24,170,1,trap|Not,250,170,1,ok,a:2|Register,470,100,32,commit_r,d:1;en:3|O,720,108,32,retired,a:4';
    const hit=raw.split('#').find(e=>e.startsWith(id+'='));
    if(!hit)return;
    const [nm,...rows]=hit.slice(hit.indexOf('=')+1).split('|'),tm={I:'Input',O:'Output',C:'Constant'};
    let sh=d.find(q=>q.name===nm);
    if(!sh){
      const ns=rows.map((r,idx)=>{
        const [t,x,y,w,n,ins,v,q]=r.split(','),inp={};
        if(ins) for(const p of ins.split(';')){const [k,rv]=p.split(':');inp[k]=rv.includes('.')?rv:+rv;}
        return D.item(idx+1,tm[t]||t,+x,+y,+w,n,inp,t==='ROM'?run?.sim?.active?.IF?.word||0:+(v||0),q?+q:null);
      });
      sh={id:Math.max(...d.map(q=>q.id))+1,name:nm,n:ns};
    }
    return sh;
  }
  function openCpuGate(id){
    const sh=blockSheet(id);
    if(!sh)return say('Sheet unavailable.');
    if(!d.includes(sh))d.push(sh);
    openBound(id,sh.id);
  }
  function cpuTxData(id){
    const partName='|Next_PC|PC|Instr_ROM|Control_PLA|Registers|ImmGen|Interlock|Branch_Cmp|OpA_MUX|OpB_MUX|ALU|MUL_DIV|LSU_Adder|Data_RAM|WB_MUX|Retire'.split('|')[id];
    if(!partName)return;
    const sh=blockSheet(id);
    if(!sh)return;
    const {input,state}=binding(id,sh);
    const base={partName,sheetName:sh.name,node:settings.node,block:id,bit:activeBit,cycle:run?.sim?.cycle||0,instr:stageLabel(id)};
    // Composite tabs use the block's input bus. Other blocks start on
    // their output stage, with exactly the pins a gate double-click sees.
    if(id===11)return {...base,type:'Add',width:32,a:input.a,b:input.b,sel:input.sub};
    if(id===4)return {...base,type:'And',width:7,a:input.word};
    try{
      const pr=D.compile(d.includes(sh)?d:[...d,sh],sh.id).evaluate(input,state);
      const p=sh.n.filter(isGateTx).at(-1);
      if(p)return {...base,...txIn(p,pr)};
    }catch(e){say(e.message);}
  }
  function gatePicker(s,selected,cpu){
    return {
      gates:s?.n.filter(isGateTx).map(n=>[n.id,n.name+' · '+n.t])||[],
      selected,
      pickGate(key,layout){
        if(!key)return openCpuTx(cpu,layout);
        if(!sheet)openCpuGate(cpu);
        const p=find(key);
        if(p){sel=key;selSet=new Set([key]);selWire=null;openTxPart(p,layout);}
      },
      timeline,blockCells:!!cpu
    };
  }
  function openCpuTx(id,layout=false){
    if(typeof CmosTx==='undefined')return;
    const data=cpuTxData(id);
    if(data){
      data.layout=layout;data.onBit=b=>{activeBit=b;};
      CmosTx.open(root,{...data,...gatePicker(blockSheet(id),0,id)},toTop=>{if(toTop)go(0);else openCpuGate(id);},at=>{moveCpu(at);return cpuTxData(id);});
    }
  }
  function openTxPart(n,layout=false,wire){
    const data=()=>wire?{type:'Buffer',a:pinSig(n,wire),partName:n.name+'.'+wire+' · probe buffer',width:D.ports(d,n).pins[wire]}:txIn(n);
    if(typeof CmosTx==='undefined'||!n)return;
    const stepFn=gateCpuId?at=>{
      moveCpu(at);
      if(!run)return;
      probe=D.compile(d,sheet).evaluate(live||{},memory);
      return {...data(),cycle:run.sim.cycle,instr:stageLabel(gateCpuId)};
    }:null;
    const back=res=>{if(res===true)go(0);else if(typeof res==='number')popStack(res);else draw();};
    CmosTx.open(root,{type:n.t,partName:n.name,sheetName:get().name,path:navStack.map(x=>x.name+(x.bit==null?'':' · B'+x.bit)),node:settings.node,width:n.w,
      ...data(),...gatePicker(get(),wire?-1:n.id,navStack.length?0:gateCpuId),bit:activeBit,layout,onBit:b=>{activeBit=b;},cycle:run?.sim?.cycle||0,instr:stageLabel(gateCpuId)},back,stepFn);
  }
  function inspector(){
    const n=find(sel);
    function rename(obj,k){
      bind(k,e=>{
        const name=e.target.value.trim();
        if(!D.validName(name)) return say('Use a letter first, then letters, digits or underscores. Maximum 24 characters.');
        change(()=>{
          if(obj.t==='Input')for(const s of d)for(const a of s.n){
            if(a.t==='@'+sheet&&a.i[obj.name]){const old=a.i[obj.name];delete a.i[obj.name];a.i[name]=old;}
          }
          if(obj.t==='Output')for(const s of d)for(const a of s.n)for(const pk in a.i){
            const r=D.parseRef(a.i[pk]);
            if(r.out===obj.name&&s.n.find(x=>x.id===r.id)?.t==='@'+sheet) a.i[pk]=r.id+'.'+name;
          }
          obj.name=name;
        });
      },'onchange');
    }
    rename(get(),'Title');
    bind('CutWire',deleteSel);
    const setFault=val=>{
      if(!selWire)return;
      const keep=selWire,[wid,wk]=selWire.split(':'),wn=find(+wid);
      if(!wn)return;
      change(()=>{
        if(val==null){if(wn.f){delete wn.f[wk];if(!Object.keys(wn.f).length)delete wn.f;}}
        else{wn.f=wn.f||{};wn.f[wk]=val;}
      });
      selWire=keep;draw();
    };
    bind('Sa0',()=>setFault(0));
    bind('Sa1',()=>setFault(1));
    bind('SaClr',()=>setFault(null));
    if(selWire){
      const [wid,wk]=selWire.split(':'),sink=find(+wid),ref=D.parseRef(sink.i[wk]),src=find(ref.id);
      const jump=p=>{
        select(p.id);
        ui('dgBoard').querySelector('[data-id="'+p.id+'"]').scrollIntoView({block:'nearest',inline:'nearest'});
      };
      bind('GoDrv',()=>jump(src));
      bind('GoSnk',()=>jump(sink));
      qa('[data-wbit]',el=>el.onclick=()=>{
        activeBit=+el.dataset.wbit;
        if(isGateTx(src)&&sink.f?.[wk]==null&&src.t!=='RegFile')openTxPart(src);
        else openTxPart(sink,false,wk);
      });
    }
    bind('Split',()=>{
      if(!n)return;
      const s=get(),w=D.ports(d,n).width;
      change(()=>{
        let nextId=Math.max(0,...s.n.map(p=>p.id))+1;
        for(let b=0;b<w;b++) s.n.push(D.item(nextId++,'Slice',n.x+220,n.y+b*92,w,n.name+'_b'+b,{a:n.id},b,1));
      });
    });
    bind('Remove',()=>{
      if(d.some(s=>s.n.some(p=>p.t==='@'+sheet)))return say('Remove instances of this sheet first.');
      change(()=>{d=d.filter(s=>s.id!==sheet);sheet=1;sel=0;});
    });
    if(!n)return;
    rename(n,'Name');
    for(const [id,k] of [['Bits','w'],['Value','v'],['Count','q']])bind(id,e=>{
      let v=Number(e.target.value);
      if(!e.target.value.trim()||!Number.isInteger(v)||v< -2147483648||v>4294967295)return say('Enter an integer in range.');
      const stimulus=n.t==='Input'&&k==='v';
      if(stimulus)live=null;
      if(stimulus||['Constant','Register','Counter','ROM'].includes(n.t)&&k==='v')v=D.cut(v,n.w);
      change(()=>n[k]=v,stimulus);
    },'onchange');
    bind('Rom',e=>{
      const vals=e.target.value.split(',').map(x=>x.trim()).filter(Boolean).map(x=>D.cut(Number(x)||0,n.w)).slice(0,16);
      change(()=>{n.m=vals;});
    },'onchange');
    bind('Full',()=>drillInto(n,activeBit));
    bind('Inside',()=>drillInto(n));
    bind('Tx',()=>openTxPart(n));
    bind('Unwire',()=>change(()=>n.i={}));
    bind('Copy',()=>add(n.t,null,n));
    bind('Delete',deleteSel);
  }
  function showPreview(alt){
    const tip=ui('dgXray');
    if(!tip)return;
    if(!hover||(!xray&&!alt)){tip.hidden=true;return;}
    const {id,x,y}=hover,p=find(id);
    if(tip.dataset.part!==String(id)){
      tip.dataset.part=id;
      tip.innerHTML=sheet?'<strong>'+esc(p.name)+' · '+esc(p.t)+'</strong>'+
        (isGateTx(p)?CmosTx.mini(txIn(p),activeBit<p.w?activeBit:0,supply()):topology(D.child(d,p))||'<p>'+fmt(probe?.v[id],geometry(p).width)+'</p>'):
        '<strong>'+esc(blockSheet(id)?.name||'Block')+'</strong>'+blockPreview(id);
    }
    tip.hidden=false;
    tip.style.left=Math.max(4,Math.min(innerWidth-tip.offsetWidth-6,x+14))+'px';
    tip.style.top=Math.max(4,y+tip.offsetHeight+18<innerHeight?y+14:y-tip.offsetHeight-12)+'px';
  }
  function enterPart(id){
    lastHit=null;
    if(!sheet)return openCpuGate(id);
    const p=find(id);
    if(p&&D.child(d,p))drillInto(p);
    else if(isGateTx(p))openTxPart(p);
  }
  // Selection rebuilds the SVG, so a native dblclick can lose its target.
  function hit(id,e,shift=false){
    const now=performance.now();
    if(!shift&&lastHit?.id===id&&lastHit.sheet===sheet&&now-lastHit.at<480&&Math.hypot(lastHit.x-e.clientX,lastHit.y-e.clientY)<9)return enterPart(id);
    lastHit={id,sheet,x:e.clientX,y:e.clientY,at:now};
    select(id,shift);
    ui('dgBoard')?.querySelector('[data-id="'+id+'"]')?.focus({preventScroll:true});
  }
  function board(){
    const svg=ui('dgBoard'),scroller=ui('dgScroll');
    const local=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    let moving,panning,wpDrag;
    svg.onpointerdown=e=>{
      if(e.target.dataset.wp){
        const [wid,wk]=e.target.dataset.wp.split(':'),wn=find(+wid);
        if(wn){wpDrag={wn,wk};svg.setPointerCapture(e.pointerId);}
        return;
      }
      if(e.target.dataset.wire){selSet.clear();selWire=e.target.dataset.wire;sel=0;pending=null;draw();return;}
      const g=e.target.closest('g[data-id]'),id=+g?.dataset.id;
      if(!g){
        panning={x:e.clientX,y:e.clientY,sl:scroller.scrollLeft,st:scroller.scrollTop,moved:false};
        svg.setPointerCapture(e.pointerId);
        return;
      }
      if(!sheet){e.preventDefault();hit(id,e);return;}
      if(e.target.dataset.pin){connect(id,e.target.dataset.pin);return;}
      const p=find(id);
      const grp=selSet.has(id)?[...selSet].map(find).filter(Boolean):[p];
      moving={grp,els:grp.map(o=>svg.querySelector('g[data-id="'+o.id+'"]')),p,start:local(e),dx:0,dy:0,shift:e.shiftKey};
      svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      if(wpDrag){
        const vx=Math.max(24,Math.min(4900,Math.round(local(e).x/8)*8));
        wpDrag.x=vx;
        const h=svg.querySelector('[data-wp="'+wpDrag.wn.id+':'+wpDrag.wk+'"]');
        if(h) h.setAttribute('cx',vx);
        return;
      }
      if(panning){
        const dx=e.clientX-panning.x,dy=e.clientY-panning.y;
        if(Math.abs(dx)+Math.abs(dy)>4) panning.moved=true;
        scroller.scrollLeft=panning.sl-dx;scroller.scrollTop=panning.st-dy;
        return;
      }
      if(moving){
        const v=local(e),m=moving;
        m.dx=Math.round((v.x-m.start.x)/8)*8;
        m.dy=Math.round((v.y-m.start.y)/8)*8;
        m.grp.forEach((o,j)=>m.els[j]?.setAttribute('transform','translate('+Math.max(12,o.x+m.dx)+' '+Math.max(12,o.y+m.dy)+')'));
        return;
      }
      if(sheet&&pending){
        const a=find(pending.id),prev=ui('dgPreview');
        if(a&&prev){
          const q=geometry(a),oi=pending.out&&q.outList.length>1?Math.max(0,q.outList.indexOf(pending.out)):0;
          const sx=a.x+166,sy=a.y+(q.outList.length>1?portY(oi):q.mid),v=local(e);
          prev.setAttribute('d',`M${sx} ${sy}H${Math.round((sx+v.x)/2)}V${Math.round(v.y)}H${Math.round(v.x)}`);
        }
      }
      const id=+e.target.closest('g[data-id]')?.dataset.id;
      hover=id?{id,x:e.clientX,y:e.clientY}:null;
      showPreview(e.altKey);
    };
    svg.onpointerleave=()=>{hover=null;showPreview(false);};
    svg.onpointercancel=()=>{moving=panning=wpDrag=null;draw();};
    svg.onpointerup=e=>{
      if(wpDrag){const {wn,wk,x}=wpDrag;wpDrag=null;if(x!=null)change(()=>{wn.wx=wn.wx||{};wn.wx[wk]=x;},true);return;}
      if(panning){const moved=panning.moved;panning=null;if(!moved)select(0);return;}
      if(!moving)return;
      const {grp,p,dx,dy,shift}=moving;moving=null;
      if(dx||dy)change(()=>{grp.forEach(o=>{o.x=Math.max(12,o.x+dx);o.y=Math.max(12,o.y+dy);});sel=p.id;},true);
      else hit(p.id,e,shift);
    };
    svg.onwheel=e=>{
      if(!e.ctrlKey&&!e.metaKey)return;
      e.preventDefault();
      zoom=Math.max(.5,Math.min(4,Math.round((zoom+(e.deltaY<0?.2:-.2))*10)/10));
      draw();
    };
    svg.ondragover=e=>e.preventDefault();
    svg.ondrop=e=>{
      e.preventDefault();
      const t=e.dataTransfer.getData('text/plain');
      if(sheet&&(Object.values(D.library).join(' ').split(' ').includes(t)||d.some(m=>t==='@'+m.id))) add(t,local(e));
    };
    svg.ondblclick=e=>{
      const g=e.target.closest('g[data-id]'),id=+g?.dataset.id;
      if(!id)return;
      enterPart(id);
    };
    svg.onkeydown=e=>{
      if(e.key==='Enter'&&e.target.dataset.id){
        e.preventDefault();enterPart(+e.target.dataset.id);
      }
    };
    qa('[data-addpart]',b=>{b.onclick=()=>add(b.dataset.addpart);b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.addpart);});
    if(!keyBound){
      keyBound=true;
      document.addEventListener('keyup',e=>{if(e.key==='Alt')showPreview(false);});
      window.addEventListener('blur',()=>{hover=null;showPreview(false);});
      document.addEventListener('keydown',e=>{
        if(!ui('dgBoard')?.getClientRects().length||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
        if(e.key==='Alt')showPreview(true);
        if(e.key==='Escape'&&(pending||sel||selWire)){pending=null;sel=0;selWire=null;draw();}
        else if(sheet&&(e.key==='Delete'||e.key==='Backspace')&&(sel||selWire)){e.preventDefault();deleteSel();}
        else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();restore(e.shiftKey?redo:undo,e.shiftKey?undo:redo);}
        else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();restore(redo,undo);}
      });
    }
  }
  function palette(){
    const group=(title,parts)=>'<h4>'+title+'</h4>'+parts.map(([v,name])=>'<button draggable="true" data-addpart="'+v+'">'+name+'</button>').join('');
    return Object.entries(D.library).map(([k,v])=>group(k,v.split(' ').map(t=>[t,t]))).join('')+
      group('Sheets',d.filter(s=>s.id!==sheet&&D.outputs(s).length>=1).map(s=>['@'+s.id,s.name]));
  }
  function sheetWaveView(unit){
    const sigs=unit.s.n.filter(n=>n.t!=='Constant').slice(0,16);
    const cols=Math.max(1,sheetWaves.length),cw=48,rh=28,lw=110,w=lw+cols*cw+20,h=32+sigs.length*rh;
    let body='<rect width="'+w+'" height="'+h+'" fill="var(--bg)"/>';
    for(let c=0;c<cols;c++) body+=text(lw+c*cw+14,18,'C'+sheetWaves[c].cycle,'var(--muted)',11);
    sigs.forEach((n,row)=>{
      const y=30+row*rh,bw=D.ports(d,n).width;
      body+=text(8,y+17,n.name.slice(0,13),'var(--text)',11);
      if(bw===1){
        let path='';
        sheetWaves.forEach((r,c)=>{
          const x=lw+c*cw,vy=r.v[n.id]?y+5:y+21;
          path+=(c?'H'+x+'V'+vy:'M'+x+' '+vy)+'H'+(x+cw);
        });
        body+='<path d="'+path+'" stroke="'+cyan+'" stroke-width="1.8" fill="none"/>';
      } else {
        sheetWaves.forEach((r,c)=>{
          const x=lw+c*cw;
          body+='<rect x="'+(x+1)+'" y="'+(y+4)+'" width="'+(cw-2)+'" height="19" rx="3" fill="var(--bg2)" stroke="'+blue+'"/>'+
            text(x+4,y+17,fmt(r.v[n.id],bw).slice(0,7),cyan,10);
        });
      }
    });
    root.innerHTML='<div class="ic-actions"><button id="dgBack">Back to schematic</button>'+button('Vcd','Export VCD')+'</div>'+
      '<div style="overflow:auto"><svg viewBox="0 0 '+w+' '+h+'" style="width:100%;min-width:'+w+'px">'+body+'</svg></div>';
    bind('Back',draw);
    bind('Vcd',()=>downloadText(unit.s.name+'.vcd',D.vcd(unit,sheetWaves),'text/plain'));
  }
  function controls(unit){
    const s=get();
    bind('Select',e=>go(+e.target.value),'onchange');
    qa('[data-go]',b=>b.onclick=()=>go(+b.dataset.go));
    bind('Lvl0',()=>go(0));
    qa('[data-stack]',el=>el.onclick=()=>popStack(+el.dataset.stack));
    qa('[data-gbit]',el=>el.onclick=()=>{activeBit=+el.dataset.gbit;draw();});
    bind('Lvl1',()=>sheet?draw():openCpuGate(sel||11));
    const openLvlTx=ly=>{
      if(!sheet)return openCpuTx(sel||11,ly);
      if(!sel&&!navStack.length&&gateCpuId&&!selWire)return openCpuTx(gateCpuId,ly);
      const p=find(sel);
      if(p&&D.child(d,p))return drillInto(p);
      const gate=isGateTx(p)?p:get().n.find(isGateTx);
      if(gate)openTxPart(gate,ly);
    };
    bind('Lvl2',()=>openLvlTx(false));
    bind('Lvl3',()=>openLvlTx(true));
    bind('CpuStep',()=>advance(1));
    bind('New',newSheet);
    bind('Tpl',e=>{
      const k=e.target.value;if(!k)return;
      const id=Math.max(...d.map(x=>x.id))+1;
      change(()=>{d.push(D.template(k,id));sheet=id;sel=0;});
    },'onchange');
    bind('Brk',e=>{brk=e.target.value;},'oninput');
    qa('[data-stim]',el=>{
      const n=find(+el.dataset.stim);
      if(!n)return;
      if(el.tagName==='BUTTON') el.onclick=()=>{live=null;change(()=>{n.v=n.v?0:1;},true);};
      else el.onchange=e=>{const v=Number(e.target.value);if(Number.isInteger(v)){live=null;change(()=>{n.v=D.cut(v,n.w);},true);}};
    });
    function reconfigure(){
      settings.isa=ui('dgISA').value;
      const mode=+ui('dgCore').value;
      settings.stages=mode?5:1;
      settings.forwarding=mode===2;
      cpuSimObj=null;clear();renderCpu();
    }
    bind('ISA',reconfigure,'onchange');
    bind('Core',reconfigure,'onchange');
    bind('Arrange',()=>change(()=>{
      const columns=new Map(),rows={};
      function depth(n){
        if(columns.has(n))return columns.get(n);
        columns.set(n,0);
        const prev=Object.values(n.i).map(r=>find(D.parseRef(r).id)).filter(Boolean);
        const level=prev.length?1+Math.max(...prev.map(depth)):0;
        columns.set(n,level);
        return level;
      }
      for(const n of s.n){
        const col=depth(n);
        n.x=24+col*236;n.y=rows[col]||28;
        rows[col]=n.y+geometry(n).h+58;
      }
    },true));
    bind('Undo',()=>restore(undo,redo));
    bind('Redo',()=>restore(redo,undo));
    bind('Save',()=>{
      try{store().setItem(key,JSON.stringify(d));say('Saved all digital sheets on this device.');}
      catch{say('Local storage unavailable. Export JSON to keep your work.');}
    });
    bind('Json',()=>downloadText('cpu-sheets.json',JSON.stringify(d,null,2),'application/json'));
    bind('Import',()=>ui('dgFile').click());
    bind('File',async e=>{
      try{
        const f=e.target.files[0];
        if(!f)return;
        if(f.size>1048576)throw Error('File exceeds 1 MiB');
        const loaded=D.validate(JSON.parse(await f.text()));
        change(()=>{d=loaded;sheet=1;sel=0;navStack=[];gateCpuId=0;});
      }catch(err){say(err.message);}
    },'onchange');
    for(const [k,z] of [['Fit',0],['Plus',.25],['Minus',-.25]]) bind(k,()=>{zoom=z?Math.max(.5,Math.min(4,zoom+z)):1;draw();});
    for(const [k,v] of [['Crit',()=>showCrit=!showCrit],['Reset',clear],['UseInputs',()=>live=null],['XrayBtn',()=>xray=!xray]]) bind(k,()=>{v();draw();});
    for(const [k,f] of [['Top',()=>go(0)],['Alu',openAlu],['Br',openBranch],['Hz',openHazard],['CpuGate',()=>openCpuGate(sel)],['CpuTx',()=>openCpuTx(sel)],['CpuStk',()=>openCpuTx(sel,true)]]) bind(k,f);
    const openCpuW=()=>{cpuWaveView(root,{...run.sim,waves:run.waves});ui('cpuBack').textContent='Back to schematic';ui('cpuBack').onclick=draw;};
    bind('Wave',()=>sheet?sheetWaveView(unit):openCpuW());
    bind('Radix',e=>{radix=e.target.value;draw();},'onchange');
    bind('Svg',exportSvg);
    bind('Locate',()=>{sheet=fault.sheet;sel=fault.part;clear();draw();});
    bind('Step',()=>{
      if(!sheet)return advance(1);
      sheetWaves.push({cycle,v:{...probe.v}});
      if(sheetWaves.length>256) sheetWaves.shift();
      history.push(Object.fromEntries(D.inputs(s).map(n=>[n.name,n.v])));
      memory=probe.next;cycle++;message='';draw();
    });
    bind('Run',()=>advance(4096));
    bind('Program',()=>cpuGo('sim'));
    bind('Layer',e=>{layer=e.target.value;draw();},'onchange');
    const svCode=()=>sheet?unit.rtl():cpuRtl(settings,{alu:run.alu,branch:run.branch,hazard:run.hazard});
    const tbCode=()=>sheet?D.bench(unit,history):cpuBench(settings,cpuSource(settings));
    bind('Rtl',()=>downloadText((sheet?'sheet_'+sheet:'rv32i_core')+'.sv',svCode(),'text/plain'));
    bind('Tb',()=>{try{downloadText(sheet?'tb_sheet.sv':'tb_rv32i.sv',tbCode(),'text/plain');}catch(e){say(e.message);}});
    bind('Vcd',()=>downloadText(sheet?s.name+'.vcd':'schematic.vcd',sheet?D.vcd(unit,sheetWaves):cpuVcd(run.waves,run.sim.cycle-run.waves.length+1),'text/plain'));
    bind('Bridge',async()=>{
      try{
        const r=await fetch('http://127.0.0.1:8765/verify-sv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv:svCode(),tb:tbCode(),name:sheet?'sheet_'+sheet:'rv32i_core'})});
        const j=await r.json();
        say((j.ok?'RTL PASS':'RTL FAIL')+' ('+(j.tool||'bridge')+') · '+(j.summary||j.error||''));
      }catch{say('Local bridge offline · start with: node scripts/wb-bridge.cjs --port 8765');}
    });
    bind('JumpErr',()=>{if(run?.waves?.length)openCpuW();});
    if(sheet)inspector();
    board();
  }
  function draw(){
    hover=null;
    const word=root.querySelector('.dg-word'),wx=word?.scrollLeft||0;
    const old=ui('dgScroll'),sx=old?.scrollLeft||0,sy=old?.scrollTop||0;
    const top=!sheet,s=get();
    fault=null;probe=null;
    let unit;
    try{
      if(top)prepare();
      else{unit=D.compile(d,sheet);probe=unit.evaluate(live||{},memory);}
    }catch(e){fault=e;if(top)run=null;}
    const map=top?cpuMap():sheetMap(unit);
    const sim=top?run?.sim:null,assertErr=!top&&probe?.failed?.length?'Assert failed: '+probe.failed.join(', '):'',err=fault?.message||(top&&run?.error)||assertErr;
    const status=err||(live?(navStack.length?'Instance · ':gateCpuId===11?'Live EX inputs · ':'Live inputs · '):'')+(top?(sim.done?(sim.trap?'Trap · '+sim.trap:'Program complete · reference matched'):sim.event||'Reference check active'):
      pending?'Wiring '+find(pending.id).name+(pending.out?'.'+pending.out:'')+' · select an input':'Connected · '+Object.entries(probe.out).map(([k,v])=>k+' = '+v).join(' · '));
    const sheets=[icOption(0,'CPU · '+settings.isa,sheet),...d.map(s=>icOption(s.id,s.name,sheet))].join('');
    const onCls=(f,c='')=>'aria-pressed="'+f+'" class="'+(c?c+' ':'')+(f?'dg-on':'')+'"';
    const stackHtml=navStack.map((st,i)=>'<button data-stack="'+i+'">'+esc(st.name)+(st.bit==null?'':' · B'+st.bit)+'</button> › ').join('');
    const lvlBar='<div class="ic-actions"><small>Level:</small><button id="dgLvl0" '+onCls(top)+'>1. Arch</button> › '+stackHtml+
      '<button id="dgLvl1" '+onCls(!top)+'>2. Gates'+(top?'':' ('+esc(s.name)+')')+'</button> › <button id="dgLvl2">3. CMOS ↘</button> › <button id="dgLvl3">4. Stick</button>'+
      '<button id="dgXrayBtn" '+onCls(xray)+'>X-Ray</button>'+
      (!top&&gateCpuId?'<button id="dgCpuStep">Step CPU ⏭</button><small class="u-mut">C'+(run?.sim?.cycle||0)+' · '+esc(stageLabel(gateCpuId))+'</small>':'')+'</div>';
    const pills='<div class="ic-actions"><small>Sheets:</small>'+[[0,'CPU'],...d.map(x=>[x.id,x.name])].map(([id,nm])=>'<button data-go="'+id+'" '+onCls(id===sheet)+'>'+esc(nm)+'</button>').join('')+'</div>';
    const stimBar=!top&&!live?D.inputs(s).slice(0,6).map(n=>n.w===1?'<button data-stim="'+n.id+'">'+esc(n.name)+'='+n.v+'</button>':'<label>'+esc(n.name)+'<input data-stim="'+n.id+'" style="width:68px" value="'+n.v+'"></label>').join(''):'';
    const tpls=[['','+ Template…'],['Ripple4','4-bit Ripple Adder'],['Bht2','2-bit Branch Predictor'],['RegBench','32x32 RegFile ALU'],['ImmGen','RV32I ImmGen'],['FullAlu','Full RV32I ALU']].map(([v,l])=>'<option value="'+v+'">'+l+'</option>').join('');
    root.innerHTML=lvlBar+pills+'<div class="ic-actions dg-tools"><select aria-label="Schematic sheet" id="dgSelect">'+sheets+'</select>'+(top?'':button('Top','CPU'))+button('New','New sheet')+
      '<select aria-label="Starter template" id="dgTpl">'+tpls+'</select>'+
      button('Undo','Undo',!undo.length)+button('Redo','Redo',!redo.length)+button('Save','Save sheets')+button('Json','JSON')+button('Import','Import')+'<input hidden type="file" id="dgFile" accept=".json">'+
      button('Svg','SVG')+button('Rtl','SystemVerilog',!!fault)+button('Tb',top?'Golden TB':'Testbench',!!fault||!!live)+button('Bridge','Verify SV',!!fault)+'</div>'+
      '<div class="ic-bar">'+(live?button('UseInputs','Test inputs'):'')+button('Reset','Reset')+button('Step',top?'Step':'Clock ↑',!!err||sim?.done||!!live||cycle>=4096)+
      (top?button('Run','Run & compare',!!err||sim?.done)+'<input id="dgBrk" aria-label="Breakpoint" placeholder="Break: 0xPC|stall|branch" style="width:140px" value="'+esc(brk)+'">'+
        button('Program','Program')+button('Wave','Waves',!sim?.cycle)+button('Vcd','VCD',!sim?.cycle)+'<select aria-label="Wire layer" id="dgLayer">'+['all','data','control','bypass'].map(v=>icOption(v,v+' wires',layer)).join('')+'</select>'
        :button('Wave','Waves',!sheetWaves.length)+button('Vcd','VCD',!sheetWaves.length))+
      '<select aria-label="Number radix" id="dgRadix">'+[['hex','Hex'],['dec','Dec'],['signed','Signed'],['bin','Bin']].map(([v,l])=>icOption(v,l,radix)).join('')+'</select>'+
      '<strong>'+(top?'Cycle '+(sim?.cycle||0):'Clock '+cycle)+'</strong><output id="dgNote" '+(err?'role="alert"':'aria-live="polite"')+'>'+esc(message||status)+'</output>'+
      (top&&run?.error&&run?.waves?.length?button('JumpErr','Inspect mismatch'):'')+(fault?.part?button('Locate','Locate'):'')+'</div>'+
      (stimBar?'<div class="ic-actions" style="margin:0 0 8px"><small>Inputs:</small>'+stimBar+'</div>':'')+
      '<div class="dg-layout">'+(top?'':'<aside class="dg-parts">'+palette()+'</aside>')+
      '<section class="dg-grid"><div class="ic-actions">'+button('Minus','−')+button('Fit','Fit')+button('Plus','+')+(top?'':button('Arrange','Arrange')+button('Crit',showCrit?'Crit: On':'Crit: Off'))+
      '<small>'+(top?'Click to inspect · Double-click or Enter for gates · Alt X-Ray':'Drag · Ctrl+wheel zoom · Alt X-Ray · click wire to probe')+'</small></div>'+(map.bitBar||'')+
      '<div id="dgScroll"><svg id="dgBoard" aria-label="Digital schematic" style="width:'+zoom*100+'%;min-width:'+Math.round((top?915:640)*zoom)+'px" viewBox="0 0 '+map.width+' '+map.height+'">'+
      '<defs><marker id="dgArrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="context-stroke"/></marker></defs>'+
      map.svg+'</svg></div><div id="dgXray" class="dg-xray" hidden></div></section><aside class="dg-info">'+map.info+'</aside></div>'+
      '<p>'+(top?'Editable AddSub (1), BranchCmp (4), HazardUnit (5). Run compares EX, branch and stall against the golden core.':
      'Registers, counters and RAM share the rising edge; ROM is combinational. Critical path FO4/GE updates live.')+'</p>';
    controls(unit);
    if(top||gateCpuId)timeline(at=>{moveCpu(at);draw();});
    const bar=root.querySelector('.dg-word');
    if(bar){
      const active=bar.querySelector('.dg-on');
      bar.scrollLeft=word?wx:active?active.offsetLeft-bar.offsetLeft-bar.clientWidth/2:0;
    }
    if(old){ui('dgScroll').scrollLeft=sx;ui('dgScroll').scrollTop=sy;}
  }
  return {open(body,s){
    root=body;settings=s;
    if(run&&run.signature!==config())clear();
    draw();
  }};
})();
