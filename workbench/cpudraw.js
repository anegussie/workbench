// A CPU sheet binds the current program to editable combinational ALU, Branch & Hazard sheets.
// User sheets have independent clocks and input vectors for bench testing.
const CpuDraw=(()=>{
  const D=Digital, key='pt.cpu.sheets.1', cyan='var(--cyan)', gold='#eeb351', red='#f27b78', blue='#77adfc';
  const baseUnit=D.arithmetic(D.initial());
  let d=D.initial(),sheet=0,sel=0,selSet=new Set(),selWire=null,pending=null,undo=[],redo=[],memory={},cycle=0,run,settings,root;
  let layer='all',zoom=1,radix='hex',showCrit=true,brk='',message='',fault,probe,history=[],sheetWaves=[],live,keyBound=false;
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
  const text=(x,y,label,color='var(--text)',size=12)=>`<text x="${x}" y="${y}" font-size="${size}" fill="${color}">${esc(label)}</text>`;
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
    remember();
    fn();
    try{D.validate(d);}catch(e){({d,sheet,sel}=JSON.parse(undo.pop()));say(e.message);return;}
    syncPpa();
    if(!layout)clear();
    draw();
  }
  function restore(src,dst){
    if(!src.length)return;
    dst.push(JSON.stringify({d,sheet,sel}));
    ({d,sheet,sel}=JSON.parse(src.pop()));syncPpa();clear();zoom=1;draw();
  }
  function say(t){message=t;const el=ui('dgNote');if(el)el.textContent=t;}
  function select(id,multi=false){
    if(multi&&id){if(selSet.has(id))selSet.delete(id);else selSet.add(id);sel=id;}
    else{sel=id;selSet=id?new Set([id]):new Set();}
    selWire=null;pending=null;draw();
  }
  function go(id){
    const saved=run;
    sheet=id;sel=0;selWire=null;zoom=1;clear();run=saved;
    draw();
  }
  function openAlu(){
    const x=run?.sim.active?.EX;
    go(1);
    if(x&&['ADD','ADDI','SUB'].includes(x.op)){
      live={a:x.a,b:x.op==='ADDI'?x.imm:x.b,sub:+(x.op==='SUB')};
      draw();
    }
  }
  function openBranch(){
    if(!d.some(s=>s.id===4)) return;
    const x=run?.sim.active?.EX;
    go(4);
    if(x&&x.f==='B'){live={a:x.a>>>0,b:x.b>>>0,f3:(x.word>>>12)&7};draw();}
  }
  function openHazard(){
    if(!d.some(s=>s.id===5)) return;
    const s=run?.sim,i=s?.active?.ID,x=s?.active?.EX,m=s?.active?.MEM;
    go(5);
    if(i){live={rs1:i.rs1,rs2:i.rs2,ex_rd:x?.rd||0,ex_load:+(x?.f==='L'&&!!x?.size),mem_rd:m?.rd||0,fwd:+!!settings.forwarding};draw();}
  }
  function openImm(){
    let s=d.find(x=>x.name==='ImmGen');
    if(!s){const id=Math.max(...d.map(x=>x.id))+1;d.push(s=D.template('ImmGen',id));}
    const i=run?.sim.active?.ID;
    go(s.id);
    if(i){live={word:i.word>>>0};draw();}
  }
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
    return run={signature:config(),unit:alu,alu,branch,hazard,immgen,fullAlu,sim,ref,waves:[],error:''};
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
  function advance(count){
    try{
      const r=prepare(),s=r.sim;
      let stopped='';
      for(let i=0;i<count&&!s.done&&!r.error;i++){
        cpuStepSim(s);cpuStepSim(r.ref);
        r.waves.push(cpuSnapshot(s));
        const a=s.active.EX,b=r.ref.active.EX;
        if(a?.val!==b?.val) r.error='Mismatch at '+cpuHex(a.pc)+' · '+a.text+' produced '+fmt(a.val)+', expected '+fmt(b.val);
        else if(a?.taken!==b?.taken) r.error='Branch Mismatch at '+cpuHex(a.pc)+' · '+a.text+' taken='+!!a.taken+', expected '+!!b.taken;
        else if(s.stall!==r.ref.stall) r.error='Hazard Mismatch at cycle '+s.cycle+' · stall='+!!s.stall+', expected '+!!r.ref.stall;
        if(count>1&&!r.error&&hitBreak(s)){stopped='Breakpoint hit ('+brk+') at cycle '+s.cycle;break;}
      }
      r.waves=r.waves.slice(-4096);
      message=stopped||(count>1&&!s.done&&!r.error?'Paused after 4096 cycles. Run to continue.':'');
    }catch(e){message=e.message;}
    draw();
  }
  function cpuMap(){
    const s=run?.sim, a=s?.active||{IF:s?.prog[0]}, {IF:f,ID:i,EX:x,MEM:m,WB:w}=a;
    const stall=s?.stall,flush=s?.redirect,pipe=settings.stages===5;
    const op=x?.op,operand=x?.f==='R'||x?.f==='B'?x.b:x?.imm;
    const add=['ADD','ADDI','SUB'].includes(op);
    const control=x?.f==='B'||op==='JAL'||op==='JALR';
    const fromReg=pin=>!s?.bypass?.some(([,p])=>p===pin);
    const blocks=[],links=[];
    function block(id,X,Y,name,value,info,active,tone=cyan){
      blocks.push({id,X,Y,name,value,info,active:!!active,tone});
    }
    block(1,28,76,'Next PC',fmt(s?.pc),flush?'Redirect':stall?'Hold PC':'Sequential fetch',true,flush?red:stall?gold:cyan);
    block(2,28,202,'PC',fmt(f?.pc),'Instruction byte address',f);
    block(3,28,328,'Instruction ROM',fmt(f?.word),f?.text,f);
    block(4,246,76,'Control',i?.op,'Decode opcode and register fields',i);
    block(5,246,202,'Registers',i?'x'+i.rs1+'   x'+i.rs2:'',i?.text,i);
    block(6,246,328,'Immediate ↗',fmt(i?.imm),'Decoded immediate · '+(i?.imm??'—'),i&&!'RFT'.includes(i.f));
    block(7,246,454,'Interlock ↗',stall?'STALL':pipe?'Ready':'Bypassed',s?.event||'Click to edit HazardUnit',pipe,stall?gold:cyan);
    block(8,480,76,'Branch / jump ↗',x?.taken?fmt(x.target):'Fall through',x?.text||'Click to edit BranchCmp',control,flush?red:cyan);
    block(9,480,202,'Operand A',fmt(x?.a),'Forwarded register A',x);
    block(10,480,328,'Operand B',fmt(operand),'Register B or immediate',x);
    block(11,686,202,'ALU ↗',fmt(x?.size?x.addr:x?.val),x?.text,x&&!/^(MUL|DIV|REM)/.test(op),add?gold:cyan);
    block(12,686,454,'MUL / DIV',fmt(x?.val),op,x&&/^(MUL|DIV|REM)/.test(op));
    block(13,908,202,'Load / store',fmt(m?.addr),m?.text,m?.size);
    block(14,908,328,'Data RAM',fmt(m?.f==='S'?m.b:m?.val),m?.size+' bytes',m?.size);
    block(15,1134,202,'Writeback MUX',fmt(w?.val),w?.text,w?.rd&&!w.trap);
    block(16,1134,76,'Retire',w?.trap||w?.op,w?.text,w,w?.trap?red:cyan);
    const wire=(path,active,group='data',color=cyan)=>links.push({path,active,group,color});
    wire('M105 140V202',f);wire('M105 266V328',f);
    wire('M182 360H211V108H246',i);wire('M211 234H246',i);wire('M211 360H246',i);
    wire('M400 108H480',control,'control',blue);wire('M480 95H445V36H105V76',x?.taken,'control',red);
    wire('M400 234H480',x&&fromReg('A'));
    wire('M400 244H426V342H480',(x?.f==='R'||x?.f==='B')&&fromReg('B'));
    wire('M400 360H480',x&&x.f!=='R'&&x.f!=='B');wire('M634 234H686',x);
    wire('M634 360H658V250H686',x);
    wire('M840 234H908',m?.size);wire('M985 266V328',m?.size);
    wire('M1062 360H1098V250H1134',m?.size&&m.f==='L');wire('M840 212H865V168H1110V220H1134',w&&!w.size);
    wire('M1211 202V140',w);wire('M1288 234H1312V585H12V175H323V202',w?.rd&&!w.trap);
    wire('M246 486H194V253H182',stall,'control',gold);
    wire('M634 246H644V475H686',blocks[11].active);wire('M634 370H644V494H686',blocks[11].active);
    wire('M840 486H875V168',blocks[11].active);
    for(const [j,stage] of ['MEM','WB'].entries()) for(const [k,pin] of ['A','B'].entries()){
      if(pipe&&settings.forwarding) wire('M'+(j?1210:1050)+' 266V'+(555-j*16-k*7)+'H'+(448+j*10+k*5)+'V'+(216+126*k)+'H480',s?.bypass?.some(([s,p])=>s===stage&&p===pin&&(pin==='A'||x.f!=='S')),'bypass',gold);
      if(k===1 && pipe && settings.forwarding && x?.f==='S')
        wire('M'+(j?1210:1050)+' 266V515H895V243H908',s.bypass.some(([s,p])=>s===stage&&p==='B'),'bypass',gold);
    }
    const labels=['IF   Fetch','ID   Decode','EX   Execute','MEM   Memory','WB   Commit'];
    const stages=[24,242,476,904,1130].map((v,j)=>text(v,19,labels[j],blue,13)).join('');
    const regs=pipe?[214,440,876,1100].map((v,j)=>
      `<path d="M${v} 48V519" stroke="var(--muted)" stroke-dasharray="3 7" opacity=".5"/>`+text(v-18,60,['IF/ID','ID/EX','EX/MEM','MEM/WB'][j],'var(--muted)',10)).join(''):'';
    const lines=links.filter(l=>layer==='all'||layer===l.group).sort((a,b)=>+!!a.active- +!!b.active).map(l=>
      `<path d="${l.path}" stroke="${l.active?l.color:'var(--muted)'}" opacity="${l.active?1:.28}" stroke-width="${l.active?2.8:1.5}" marker-end="url(#dgArrow)" fill="none"/>`).join('');
    const txCnt=' 896T 512T 24kT 240T 8.2kT 380T 140T 420T 192T 192T 1.2kT 18kT 896T 196kT 192T 512T'.split(' ');
    const parts=blocks.map(b=>{
      const c=b.active?b.tone:'var(--muted)';
      return `<g data-id="${b.id}" tabindex="0" role="button" aria-label="${b.name}" transform="translate(${b.X} ${b.Y})"><rect width="154" height="64" rx="8" fill="var(--bg)" stroke="${sel===b.id?'var(--text)':c}" stroke-width="${sel===b.id?3:1.4}"/>`+
        text(12,23,b.name,c,14)+text(12,46,b.active?b.value||'—':'idle')+
        `<text x="146" y="57" text-anchor="end" font-size="9" fill="var(--muted)">${txCnt[b.id]||''} ↘</text></g>`;
    }).join('');
    const b=blocks.find(n=>n.id===sel);
    const info=b?'<h4>'+b.name+'</h4><p>'+esc(b.active?b.info||b.value:'Inactive this cycle')+'</p>'+button('CpuTx','Transistors ↗'):'<h4>Inspect a block</h4><p>Click any block to inspect or drill down to gate sheets and CMOS transistors.</p>';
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
    const fill=hi?'rgba(137,224,233,.13)':'var(--bg)',st=`fill="${fill}" stroke="${c}" stroke-width="${sw}"`,ls=`stroke="${c}" stroke-width="1.6" fill="none"`;
    const stubs=list.map((_,j)=>`<line x1="0" y1="${portY(j)}" x2="22" y2="${portY(j)}" ${ls}/>`).join('');
    const inv=(cx)=>`<circle cx="${cx}" cy="${mid}" r="6" fill="var(--bg)" stroke="${c}" stroke-width="${sw}"/>`;
    const r=mid-6,t=p.t;
    if(t==='And'||t==='Nand'){
      const rx=t==='Nand'?92:102,nx=rx+r;
      return stubs+`<line x1="${nx}" y1="${mid}" x2="166" y2="${mid}" ${ls}/><path d="M16 6H${rx}A${r} ${r} 0 0 1 ${rx} ${h-6}H16Z" ${st}/>`+(t==='Nand'?inv(nx+6):'');
    }
    if(t==='Or'||t==='Nor'||t==='Xor'||t==='Xnor'){
      const x0=t[0]==='X'?18:12,nx=t.endsWith('or')&&t!=='Or'&&t!=='Xor'?142:154;
      const xorArc=t[0]==='X'?`<path d="M8 6Q26 ${mid} 8 ${h-6}" stroke="${c}" stroke-width="${sw}" fill="none"/>`:'';
      return stubs+`<line x1="${nx}" y1="${mid}" x2="166" y2="${mid}" ${ls}/>`+xorArc+
        `<path d="M${x0} 6Q${x0+20} ${mid} ${x0} ${h-6}H78Q120 ${h-6} ${nx} ${mid}Q120 6 78 6Z" ${st}/>`+(nx===142?inv(148):'');
    }
    if(t==='Not') return stubs+`<line x1="148" y1="${mid}" x2="166" y2="${mid}" ${ls}/><path d="M18 8L134 ${mid}L18 ${h-8}Z" ${st}/>`+inv(141);
    if(t==='Mux'||t==='Mux4') return stubs+`<line x1="150" y1="${mid}" x2="166" y2="${mid}" ${ls}/><path d="M16 4L150 18V${h-18}L16 ${h-4}Z" ${st}/>`;
    if(t==='Input'||t==='Constant') return `<line x1="154" y1="${mid}" x2="166" y2="${mid}" ${ls}/><path d="M4 10H134L156 ${mid}L134 ${h-10}H4Z" ${st}/>`;
    if(t==='Output') return stubs+`<path d="M12 ${mid}L34 10H162V${h-10}H34Z" ${st}/>`;
    const clk=(t==='Register'||t==='Counter')?`<path d="M0 ${h-18}L11 ${h-12}L0 ${h-6}" stroke="${c}" stroke-width="1.6" fill="none"/>`:'';
    const mem=(t==='RAM'||t==='ROM'||t==='RegFile')?`<path d="M139 9h16v14h-16zM139 14h16M139 19h16" stroke="${c}" stroke-width="1.3" fill="none"/>`:'';
    const ast=t==='Assert'?`<path d="M147 9v7M147 19v2" stroke="${c}" stroke-width="1.8" fill="none"/>`:'';
    return `<rect width="166" height="${h}" rx="8" ${st}/>`+clk+mem+ast;
  }
  function sheetMap(unit){
    const s=get(),nodes=s.n,n=find(sel);
    const crit=showCrit&&unit?.critical;
    let width=1010,height=480,wires='',parts='',info='';
    for(const p of nodes){
      const {list,pins,width:w,outs,outList,h,mid}=geometry(p),{x,y,id}=p;
      width=Math.max(width,x+215);height=Math.max(height,y+h+50);
      const isCrit=crit?.has(id),isSel=sel===id||selSet.has(id),hi=!!probe?.v[id];
      const color=pending?.id===id?gold:isSel?cyan:isCrit?red:hi&&w===1?cyan:'var(--muted)';
      const name=D.child(d,p)?.name||p.t,sw=isSel?3:isCrit?2.2:1.6;
      const isGate=/^(And|Nand|Or|Nor|Xor|Xnor|Not|Mux|Mux4|Input|Constant|Output)$/.test(p.t);
      const pin=(k,X,Y,lit,title)=>`<circle data-pin="${k}" cx="${X}" cy="${Y}" r="7" fill="${lit?cyan:'var(--bg)'}" stroke="${lit?cyan:gold}" stroke-width="2"><title>${esc(title)}</title></circle>`;
      parts+=`<g data-id="${id}" transform="translate(${x} ${y})">`+gateBody(p,list,h,mid,color,sw,hi)+
        (isGate
          ? `<text x="82" y="${mid-6}" text-anchor="middle" font-size="13" font-weight="700" fill="${color}">${esc(p.t==='Input'||p.t==='Output'||p.t==='Constant'?p.name.slice(0,14):p.t.toUpperCase())}</text>`+
            `<text x="82" y="${mid+10}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(p.t==='Input'||p.t==='Output'||p.t==='Constant'?p.t+' · '+w+'b':p.name.slice(0,14)+' · '+w+'b')}</text>`+
            `<text x="82" y="${mid+25}" text-anchor="middle" font-size="12" font-weight="700" fill="${hi?cyan:'var(--muted)'}">${esc(fmt(probe?.v[id],w))}</text>`
          : text(10,18,p.name.slice(0,17),color,13)+text(10,35,name.slice(0,14)+' · '+w+'b','var(--muted)',11)+text(58,h-10,fmt(probe?.v[id],w),cyan,12));
      if(outList.length===1){
        parts+=pin('source-port',166,mid,pending?.id===id,p.name+' · '+w+' bit');
      } else {
        outList.forEach((ok,j)=>{
          const oy=portY(j),ow=outs[ok];
          parts+=pin('out:'+ok,166,oy,pending?.id===id&&pending?.out===ok,ok+' · '+ow+' bit')+
            `<text x="154" y="${oy+4}" text-anchor="end" font-size="11" fill="var(--muted)">${esc(ok.slice(0,7))}</text>`;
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
        const wKey=id+':'+k,isSelW=selWire===wKey,val=ref.out&&probe?.vo?.[a.id]?probe.vo[a.id][ref.out]:probe?.v[a.id];
        const wCrit=isCrit&&crit?.has(a.id),sa=p.f&&Object.hasOwn(p.f,k)?p.f[k]:null;
        const tone=sa!=null?red:aw!==pins[k]?red:isSelW?gold:sel===id||sel===a.id?gold:wCrit?red:val?cyan:'var(--muted)';
        wires+=`<path data-wire="${wKey}" d="M${sx} ${sy}${path}H${x}" stroke="${tone}" stroke-width="${isSelW?4:pins[k]>1?3:1.6}" ${sa!=null?'stroke-dasharray="6 3"':''} fill="none" style="cursor:pointer"><title>${esc(a.name+(ref.out?'.'+ref.out:'')+' → '+p.name+'.'+k+' · '+aw+'b · '+(sa!=null?'SA'+sa:fmt(val,aw)))}</title></path>`;
        const bx=Math.round(midX),by=Math.round((sy+ey)/2);
        if(sa!=null) wires+=`<rect x="${bx-13}" y="${by-8}" width="26" height="15" rx="3" fill="${red}"/><text x="${bx}" y="${by+3}" text-anchor="middle" font-size="9" fill="#000">SA${sa}</text>`;
        else if(pins[k]>1) wires+=`<line x1="${bx-4}" y1="${by+4}" x2="${bx+4}" y2="${by-4}" stroke="${tone}" stroke-width="1.3"/><text x="${bx+5}" y="${by-2}" font-size="9" fill="${tone}">${pins[k]}</text>`;
        if(isSelW) wires+=`<circle data-wp="${wKey}" cx="${bx}" cy="${by}" r="6" fill="${gold}" stroke="var(--bg)" stroke-width="2" style="cursor:ew-resize"><title>Drag horizontally to route wire</title></circle>`;
      });
      parts+='</g>';
    }
    if(selWire){
      const [wid,wk]=selWire.split(':'),wn=find(+wid),ref=wn&&D.parseRef(wn.i[wk]),wa=ref&&find(ref.id);
      const sa=wn?.f&&Object.hasOwn(wn.f,wk)?wn.f[wk]:null;
      info='<h4>Selected wire</h4><p>'+esc((wa?.name||'?')+(ref?.out?'.'+ref.out:'')+' → '+(wn?.name||'?')+'.'+wk)+(sa!=null?' · <strong>SA'+sa+'</strong>':'')+'</p>'+
        '<div class="ic-actions">'+button('Sa0','Force SA0')+button('Sa1','Force SA1')+button('SaClr','Clear fault',sa==null)+button('CutWire','Disconnect')+'</div>'+
        '<p><small>Drag the gold handle on the wire horizontally to adjust its routing channel.</small></p>';
    } else if(n){
      const {list,width:w,outList}=geometry(n);
      const field=(k,label,v)=>'<label>'+label+'<input id="dg'+k+'" value="'+esc(v)+'"></label>';
      info='<h4>'+n.t+' · '+w+' bit</h4>'+field('Name','Signal name',n.name);
      if(D.child(d,n)) info+=button('Inside','Open sheet');
      else info+=field('Bits','Width',n.w);
      if(['Input','Constant','Slice','Join','Register','Counter','ROM'].includes(n.t))
        info+=field('Value',n.t==='Slice'?'Low bit':n.t==='Join'?'Low width':['Register','Counter'].includes(n.t)?'Reset value':n.t==='ROM'?'Default word':'Value',n.v);
      if(['Slice','SignExt','RAM'].includes(n.t))
        info+=field('Count',n.t==='Slice'?'Slice width':n.t==='SignExt'?'Output width':'Addr bits (4-6)',n.q||(n.t==='SignExt'?32:n.t==='RAM'?4:1));
      if(n.t==='ROM')
        info+='<label>ROM words (0..15)<input id="dgRom" value="'+esc((n.m||[]).join(','))+'"></label>';
      if(outList.length>1) info+='<p>'+outList.map(k=>esc(k)+'='+fmt(probe?.vo?.[n.id]?.[k],D.driverWidth(d,n,k))).join(' · ')+'</p>';
      else info+='<p>Output '+fmt(probe?.v[n.id],w)+(unit?' · '+unit.depth[n.id]+' FO4':'')+'</p>';
      if(list.length) info+=icTable(['Pin','Driver'],list.map(k=>{const r=D.parseRef(n.i[k]),a=find(r.id);return [k,a?a.name+(r.out?'.'+r.out:''):'—'];}));
      const canTx=!D.child(d,n)&&!['Input','Output','Constant','Slice','Join','SignExt','Assert'].includes(n.t);
      info+='<div class="ic-actions">'+(canTx?button('Tx','Transistors ↗'):'')+button('Unwire','Clear inputs')+(w>=2&&w<=8&&n.t!=='Output'&&n.t!=='Assert'?button('Split','Split bits'):'')+button('Copy','Duplicate')+button('Delete','Delete')+'</div>';
    }else info='<h4>'+s.name+'</h4><p>Drag parts, click output → input to wire, click a wire to disconnect. Keys: Del, Esc, Ctrl+Z/Y.</p>';
    if(unit) info+='<p><small>Critical path: <strong>'+unit.fo4+' FO4</strong> · Area: <strong>'+unit.ge+' GE</strong></small></p>';
    const tt=unit&&D.truthTable(unit);
    if(tt) info+='<details><summary>Truth table ('+tt.rows.length+' rows)</summary>'+icTable(tt.head,tt.rows.slice(0,16))+'</details>';
    info+='<label>Sheet name<input id="dgTitle" value="'+esc(s.name)+'"></label>';
    if(sheet!==1)info+=button('Remove','Delete sheet');
    return {width,height,info,svg:wires+parts+'<path id="dgPreview" pointer-events="none" stroke="'+gold+'" stroke-width="2" stroke-dasharray="5 4" fill="none"/>'};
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
  function openCpuTx(id){
    if(typeof CmosTx==='undefined')return;
    const s=run?.sim,a=s?.active||{},f=a.IF,i=a.ID,x=a.EX,m=a.MEM,w=a.WB;
    const opB=x?.f==='R'||x?.f==='B'?x.b:x?.imm;
    const map=[,
      ['Add','Next_PC',32,s?.pc||0,4,0],['Register','PC',32,f?.pc||0,0,1],['ROM','Instr_ROM',32,f?.word||0,0,1],
      ['Nand','Control_PLA',7,i?.word||0,(i?.word||0)>>>1,0],['RegFile','Registers',32,x?.a||0,x?.b||0,1],
      ['Mux','ImmGen',32,i?.word||0,i?.imm||0,1],['And','Interlock',1,s?.stall?1:0,1,0],
      ['Xor','Branch_Cmp',32,x?.a||0,x?.b||0,x?.taken?1:0],['Mux','OpA_MUX',32,x?.a||0,m?.val||0,0],
      ['Mux','OpB_MUX',32,x?.b||0,x?.imm||0,x?.f==='R'||x?.f==='B'?0:1],['Add','ALU',32,x?.a||0,opB||0,x?.op==='SUB'?1:0],
      ['Mul','MUL_DIV',32,x?.a||0,x?.b||0,0],['Add','LSU_Adder',32,x?.a||0,x?.imm||0,0],
      ['RAM','Data_RAM',32,m?.val||0,m?.b||0,m?.size?1:0],['Mux','WB_MUX',32,w?.val||0,m?.val||0,w?.size?1:0],
      ['Register','Retire',32,w?.val||0,0,1]][id];
    if(map) CmosTx.open(root,{type:map[0],partName:map[1],sheetName:'CPU · '+settings.isa,node:settings.node,width:map[2],a:map[3],b:map[4],sel:map[5]},()=>draw());
  }
  function openTxPart(n){
    if(typeof CmosTx==='undefined'||!n)return;
    const rd=k=>{if(!probe||n.i[k]==null)return 0;const r=D.parseRef(n.i[k]);return (r.out&&probe.vo?.[r.id]?probe.vo[r.id][r.out]:probe.v[r.id])>>>0;};
    CmosTx.open(root,{type:n.t,partName:n.name,sheetName:get().name,node:settings.node,width:D.ports(d,n).width,
      a:rd('a')||rd('d'),b:rd('b'),sel:(rd('sel')||rd('we')||rd('en'))&1},toTop=>{if(toTop)go(0);else draw();});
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
    bind('Inside',()=>{
      const m=D.child(d,n),instLive={},instMem=memory[n.id]?{...memory[n.id]}:{};
      if(probe) for(const k of Object.keys(n.i)){
        const r=D.parseRef(n.i[k]);
        instLive[k]=r.out&&probe.vo?.[r.id]?probe.vo[r.id][r.out]:probe.v[r.id];
      }
      go(m.id);
      if(Object.keys(instLive).length){live=instLive;memory=instMem;draw();}
    });
    bind('Tx',()=>openTxPart(n));
    bind('Unwire',()=>change(()=>n.i={}));
    bind('Copy',()=>add(n.t,null,n));
    bind('Delete',deleteSel);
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
      if(e.target.dataset.wire){selWire=e.target.dataset.wire;sel=0;pending=null;draw();return;}
      const g=e.target.closest('g[data-id]'),id=+g?.dataset.id;
      if(!g){
        panning={x:e.clientX,y:e.clientY,sl:scroller.scrollLeft,st:scroller.scrollTop,moved:false};
        svg.setPointerCapture(e.pointerId);
        return;
      }
      if(!sheet){
        if(id===11)openAlu();else if(id===8)openBranch();else if(id===7)openHazard();else if(id===6)openImm();else select(id);
        return;
      }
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
    };
    svg.onpointercancel=()=>{moving=panning=wpDrag=null;draw();};
    svg.onpointerup=()=>{
      if(wpDrag){const {wn,wk,x}=wpDrag;wpDrag=null;if(x!=null)change(()=>{wn.wx=wn.wx||{};wn.wx[wk]=x;},true);return;}
      if(panning){const moved=panning.moved;panning=null;if(!moved)select(0);return;}
      if(!moving)return;
      const {grp,p,dx,dy,shift}=moving;moving=null;
      if(dx||dy)change(()=>{grp.forEach(o=>{o.x=Math.max(12,o.x+dx);o.y=Math.max(12,o.y+dy);});sel=p.id;},true);
      else select(p.id,shift);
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
      if(!sheet){openCpuTx(id);return;}
      const p=find(id);
      if(!p)return;
      if(D.child(d,p)) go(D.child(d,p).id);
      else if(!['Input','Output','Constant','Slice','Join','SignExt','Assert'].includes(p.t)) openTxPart(p);
    };
    svg.onkeydown=e=>{
      if(e.key==='Enter'&&e.target.dataset.id){
        const id=+e.target.dataset.id;
        if(!sheet&&id===11)openAlu();else if(!sheet&&id===8)openBranch();else if(!sheet&&id===7)openHazard();else select(id);
      }
    };
    root.querySelectorAll('[data-addpart]').forEach(b=>{
      b.onclick=()=>add(b.dataset.addpart);
      b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.addpart);
    });
    if(!keyBound){
      keyBound=true;
      document.addEventListener('keydown',e=>{
        if(!root?.isConnected||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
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
        body+=`<path d="${path}" stroke="${cyan}" stroke-width="1.8" fill="none"/>`;
      } else {
        sheetWaves.forEach((r,c)=>{
          const x=lw+c*cw;
          body+=`<rect x="${x+1}" y="${y+4}" width="${cw-2}" height="19" rx="3" fill="var(--bg2)" stroke="${blue}"/>`+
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
    root.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>go(+b.dataset.go));
    bind('Lvl0',()=>go(0));
    bind('Lvl1',()=>go(sheet||1));
    bind('Lvl2',()=>{
      if(!sheet) return openCpuTx(sel||11);
      const p=find(sel)||get().n.find(x=>!D.child(d,x)&&!['Input','Output','Constant','Slice','Join','SignExt','Assert'].includes(x.t));
      if(p) openTxPart(p);
    });
    bind('New',newSheet);
    bind('Tpl',e=>{
      const k=e.target.value;if(!k)return;
      const id=Math.max(...d.map(x=>x.id))+1;
      change(()=>{d.push(D.template(k,id));sheet=id;sel=0;});
    },'onchange');
    bind('Brk',e=>{brk=e.target.value;},'oninput');
    root.querySelectorAll('[data-stim]').forEach(el=>{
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
        change(()=>{d=loaded;sheet=1;sel=0;});
      }catch(err){say(err.message);}
    },'onchange');
    bind('Fit',()=>{zoom=1;draw();});
    bind('Plus',()=>{zoom=Math.min(4,zoom+.25);draw();});
    bind('Minus',()=>{zoom=Math.max(.5,zoom-.25);draw();});
    bind('Crit',()=>{showCrit=!showCrit;draw();});
    bind('Radix',e=>{radix=e.target.value;draw();},'onchange');
    bind('Svg',exportSvg);
    bind('Locate',()=>{sheet=fault.sheet;sel=fault.part;clear();draw();});
    bind('Reset',()=>{clear();draw();});
    bind('Step',()=>{
      if(!sheet)return advance(1);
      sheetWaves.push({cycle,v:{...probe.v}});
      if(sheetWaves.length>256) sheetWaves.shift();
      history.push(Object.fromEntries(D.inputs(s).map(n=>[n.name,n.v])));
      memory=probe.next;cycle++;message='';draw();
    });
    bind('Run',()=>advance(4096));
    bind('Program',()=>cpuGo('sim'));
    bind('Alu',openAlu);
    bind('Br',openBranch);
    bind('Hz',openHazard);
    bind('CpuTx',()=>openCpuTx(sel));
    bind('UseInputs',()=>{live=null;draw();});
    bind('Wave',()=>{
      if(sheet) return sheetWaveView(unit);
      const sim={...run.sim,waves:run.waves};
      cpuWaveView(root,sim);
      ui('cpuBack').textContent='Back to schematic';
      ui('cpuBack').onclick=draw;
    });
    bind('Top',()=>go(0));
    bind('Layer',e=>{layer=e.target.value;draw();},'onchange');
    bind('Rtl',()=>{
      const name=sheet?'sheet_'+sheet:'rv32i_core';
      const code=sheet?unit.rtl():cpuRtl(settings,{alu:run.alu,branch:run.branch,hazard:run.hazard});
      downloadText(name+'.sv',code,'text/plain');
    });
    bind('Tb',()=>{
      try{
        const code=sheet?D.bench(unit,history):cpuBench(settings,cpuSource(settings));
        downloadText(sheet?'tb_sheet.sv':'tb_rv32i.sv',code,'text/plain');
      }catch(e){say(e.message);}
    });
    bind('Vcd',()=>downloadText(sheet?s.name+'.vcd':'schematic.vcd',sheet?D.vcd(unit,sheetWaves):cpuVcd(run.waves,run.sim.cycle-run.waves.length+1),'text/plain'));
    bind('Bridge',async()=>{
      try{
        const sv=sheet?unit.rtl():cpuRtl(settings,{alu:run.alu,branch:run.branch,hazard:run.hazard});
        const tb=sheet?D.bench(unit,history):cpuBench(settings,cpuSource(settings));
        const r=await fetch('http://127.0.0.1:8765/verify-sv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv,tb,name:sheet?'sheet_'+sheet:'rv32i_core'})});
        const j=await r.json();
        say((j.ok?'RTL PASS':'RTL FAIL')+' ('+(j.tool||'bridge')+') · '+(j.summary||j.error||''));
      }catch{say('Local bridge offline · start with: node scripts/wb-bridge.cjs --port 8765');}
    });
    bind('JumpErr',()=>{
      if(!run?.waves?.length)return;
      const sim={...run.sim,waves:run.waves};
      cpuWaveView(root,sim);
      ui('cpuBack').textContent='Back to schematic';
      ui('cpuBack').onclick=draw;
    });
    if(sheet)inspector();
    board();
  }
  function draw(){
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
    const status=err||(live?'Live EX inputs · ':'')+(top?(sim.done?(sim.trap?'Trap · '+sim.trap:'Program complete · reference matched'):sim.event||'Reference check active'):
      pending?'Wiring '+find(pending.id).name+(pending.out?'.'+pending.out:'')+' · select an input':'Connected · '+Object.entries(probe.out).map(([k,v])=>k+' = '+v).join(' · '));
    const sheets=[icOption(0,'CPU · '+settings.isa,sheet),...d.map(s=>icOption(s.id,s.name,sheet))].join('');
    const lvlBar='<div class="ic-actions"><small>Level:</small>'+
      '<button id="dgLvl0" aria-pressed="'+top+'" class="'+(top?'dg-on':'')+'">1. Arch</button> › '+
      '<button id="dgLvl1" aria-pressed="'+!top+'" class="'+(!top?'dg-on':'')+'">2. Gates'+(top?'':' ('+esc(s.name)+')')+'</button> › '+
      '<button id="dgLvl2">3. CMOS ↘</button></div>';
    const pills='<div class="ic-actions"><small>Sheets:</small>'+
      [[0,'CPU'],...d.map(x=>[x.id,x.name])].map(([id,nm])=>'<button data-go="'+id+'" aria-pressed="'+(id===sheet)+'" class="'+(id===sheet?'dg-on':'')+'">'+esc(nm)+'</button>').join('')+'</div>';
    const stimBar=!top&&!live?D.inputs(s).slice(0,6).map(n=>n.w===1
      ?'<button data-stim="'+n.id+'">'+esc(n.name)+'='+n.v+'</button>'
      :'<label>'+esc(n.name)+'<input data-stim="'+n.id+'" style="width:68px" value="'+n.v+'"></label>').join(''):'';
    root.innerHTML=lvlBar+pills+'<div class="ic-actions dg-tools"><select aria-label="Schematic sheet" id="dgSelect">'+sheets+'</select>'+
      (top?'':button('Top','CPU'))+button('New','New sheet')+
      '<select aria-label="Starter template" id="dgTpl"><option value="">+ Template…</option><option value="Ripple4">4-bit Ripple Adder</option><option value="Bht2">2-bit Branch Predictor</option><option value="RegBench">32x32 RegFile ALU</option><option value="ImmGen">RV32I ImmGen</option><option value="FullAlu">Full RV32I ALU</option></select>'+
      button('Undo','Undo',!undo.length)+button('Redo','Redo',!redo.length)+
      button('Save','Save sheets')+button('Json','JSON')+button('Import','Import')+'<input hidden type="file" id="dgFile" accept=".json">'+
      button('Svg','SVG')+button('Rtl','SystemVerilog',!!fault)+button('Tb',top?'Golden TB':'Testbench',!!fault||!!live)+button('Bridge','Verify SV',!!fault)+'</div>'+
      '<div class="ic-bar">'+(live?button('UseInputs','Test inputs'):'')+button('Reset','Reset')+button('Step',top?'Step':'Clock ↑',!!err||sim?.done||!!live||cycle>=4096)+
      (top?button('Run','Run & compare',!!err||sim?.done)+'<input id="dgBrk" aria-label="Breakpoint" placeholder="Break: 0xPC|stall|branch" style="width:140px" value="'+esc(brk)+'">'+
        button('Program','Program')+button('Wave','Waves',!sim?.cycle)+button('Vcd','VCD',!sim?.cycle)+
        '<select aria-label="Wire layer" id="dgLayer">'+['all','data','control','bypass'].map(v=>icOption(v,v+' wires',layer)).join('')+'</select>'
        :button('Wave','Waves',!sheetWaves.length)+button('Vcd','VCD',!sheetWaves.length))+
      '<select aria-label="Number radix" id="dgRadix">'+[['hex','Hex'],['dec','Dec'],['signed','Signed'],['bin','Bin']].map(([v,l])=>icOption(v,l,radix)).join('')+'</select>'+
      '<strong>'+(top?'Cycle '+(sim?.cycle||0):'Clock '+cycle)+'</strong><output id="dgNote" '+(err?'role="alert"':'aria-live="polite"')+'>'+esc(message||status)+'</output>'+
      (top&&run?.error&&run?.waves?.length?button('JumpErr','Inspect mismatch'):'')+(fault?.part?button('Locate','Locate'):'')+'</div>'+
      (stimBar?'<div class="ic-actions" style="margin:0 0 8px"><small>Inputs:</small>'+stimBar+'</div>':'')+
      '<div class="dg-layout">'+(top?'':'<aside class="dg-parts">'+palette()+'</aside>')+
      '<section class="dg-grid"><div class="ic-actions">'+button('Minus','−')+button('Fit','Fit')+button('Plus','+')+(top?'':button('Arrange','Arrange')+button('Crit',showCrit?'Crit: On':'Crit: Off'))+
      '<small>'+(top?'Cyan · data &nbsp; Blue · control &nbsp; Gold · bypass/stall &nbsp; Red · redirect':'Drag parts · Ctrl+wheel zoom · drag background to pan · click wire to delete')+'</small></div>'+
      '<div id="dgScroll"><svg id="dgBoard" aria-label="Digital schematic" style="width:'+zoom*100+'%;min-width:'+Math.round((top?915:640)*zoom)+'px" viewBox="0 0 '+map.width+' '+map.height+'">'+
      '<defs><marker id="dgArrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="context-stroke"/></marker></defs>'+
      map.svg+'</svg></div></section><aside class="dg-info">'+map.info+'</aside></div>'+
      '<p>'+(top?'The CPU runs with editable AddSub (sheet 1), BranchCmp (sheet 4), and HazardUnit (sheet 5). Run compares EX, branch, and stall against the golden core.':
      'Reusable sheets support multiple outputs. Registers, counters, and 16–64 word RAM share the rising edge; ROM is combinational. Critical path FO4/GE updates live.')+'</p>';
    controls(unit);
    if(old){ui('dgScroll').scrollLeft=sx;ui('dgScroll').scrollTop=sy;}
  }
  return {open(body,s){
    root=body;settings=s;
    if(run&&run.signature!==config())clear();
    draw();
  }};
})();
