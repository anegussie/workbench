// A CPU sheet binds the current program to an editable combinational ALU.
// User sheets have independent clocks and input vectors for bench testing.
const CpuDraw=(()=>{
  const D=Digital, key='pt.cpu.sheets.1', cyan='var(--cyan)', gold='#eeb351', red='#f27b78',blue='#77adfc';
  let d=D.initial(),sheet=0,sel=0,pending=0,undo=[],redo=[],memory={},cycle=0,run,settings,root,layer='all',zoom=1;
  let message='',fault,probe,history=[],live;
  try { const saved=localStorage.getItem(key); if(saved) d=D.validate(JSON.parse(saved)); } catch { message='Saved sheets unavailable.'; }
  const get=()=>d.find(m=>m.id===sheet);
  const find=id=>get()?.n.find(p=>p.id===id);
  const bind=(id,fn,event='onclick')=>{const el=ui('dg'+id);if(el)el[event]=fn;};
  const button=(id,label,disabled=false)=>'<button id="dg'+id+'"'+(disabled?' disabled':'')+'>'+label+'</button>';
  const text=(x,y,label,color='var(--text)',size=12)=>`<text x="${x}" y="${y}" font-size="${size}" fill="${color}">${esc(label)}</text>`;
  const fmt=(v,w=32)=>v==null?'—':w===1?String(+v):'0x'+cpuHex(v).slice(-Math.ceil(w/4));
  function clear(){live=null;run=null;memory={};cycle=0;pending=0;history=[];probe=null;message='';}
  function remember(){undo.push(JSON.stringify({d,sheet,sel}));if(undo.length>40)undo.shift();redo=[];}
  function change(fn,layout=false){
    remember();
    fn();
    try{D.validate(d);}catch(e){({d,sheet,sel}=JSON.parse(undo.pop()));say(e.message);return;}
    if(!layout)clear();
    draw();
  }
  function restore(src,dst){
    if(!src.length)return;
    dst.push(JSON.stringify({d,sheet,sel}));
    ({d,sheet,sel}=JSON.parse(src.pop()));clear();zoom=1;draw();
  }
  function say(t){message=t;ui('dgNote').textContent=t;}
  function select(id){sel=id;pending=0;draw();}
  function go(id){
    const saved=run;
    sheet=id;sel=0;zoom=1;clear();run=saved;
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
  function config(){
    return JSON.stringify([settings.isa,settings.stages,settings.forwarding,cpuSource(settings)]);
  }
  function prepare(){
    if (run && run.signature===config()) return run;
    const unit=D.arithmetic(d);
    const make=()=>cpuCreateSim(cpuSource(settings),settings.forwarding,settings.stages,settings.isa);
    const sim=make(),ref=make();
    sim.arithmetic=unit.exec;
    return run={signature:config(),unit,sim,ref,waves:[],error:''};
  }
  function advance(count){
    try{
      const r=prepare(),s=r.sim;
      for(let i=0;i<count&&!s.done&&!r.error;i++){
        cpuStepSim(s);cpuStepSim(r.ref);
        r.waves.push(cpuSnapshot(s));
        const a=s.active.EX,b=r.ref.active.EX;
        if(a?.val!==b?.val) r.error='Mismatch at '+cpuHex(a.pc)+' · '+a.text+' produced '+fmt(a.val)+', expected '+fmt(b.val);
      }
      r.waves=r.waves.slice(-4096);
      message=count>1&&!s.done&&!r.error?'Paused after 4096 cycles. Run to continue.':'';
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
    block(6,246,328,'Immediate',fmt(i?.imm),'Decoded immediate · '+(i?.imm??'—'),i&&!'RFT'.includes(i.f));
    block(7,246,454,'Interlock',stall?'STALL':pipe?'Ready':'Bypassed',s?.event,pipe,stall?gold:cyan);
    block(8,480,76,'Branch / jump',x?.taken?fmt(x.target):'Fall through',x?.text,control,flush?red:cyan);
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
    const parts=blocks.map(b=>{
      const c=b.active?b.tone:'var(--muted)';
      return `<g data-id="${b.id}" tabindex="0" role="button" aria-label="${b.name}" transform="translate(${b.X} ${b.Y})"><rect width="154" height="64" rx="8" fill="var(--bg)" stroke="${sel===b.id?'var(--text)':c}" stroke-width="${sel===b.id?3:1.4}"/>`+
        text(12,23,b.name,c,14)+text(12,46,b.active?b.value||'—':'idle')+'</g>';
    }).join('');
    const b=blocks.find(n=>n.id===sel);
    const info=b?'<h4>'+b.name+'</h4><p>'+esc(b.active?b.info||b.value:'Inactive this cycle')+'</p>':'<h4>Inspect a block</h4><p>Click a block to inspect it. Open the ALU to edit ADD, ADDI and SUB.</p>';
    return {svg:stages+regs+lines+parts,width:1330,height:606,info:info+
      button('Alu','Open ADD / SUB')+
      '<label>ISA<select id="dgISA">'+['RV32I','RV32IM'].map(v=>icOption(v,v,settings.isa)).join('')+'</select></label>'+
      '<label>Core<select id="dgCore">'+['Single cycle','5 · interlocked','5 · forwarding'].map((v,j)=>icOption(j,v,pipe?settings.forwarding?2:1:0)).join('')+'</select></label>'+'<p>Only the arithmetic sheet replaces core logic. Other blocks follow the processor configuration.</p>'+
      '<h4>Live signals</h4>'+icTable(['Signal','Value'],[['PC',fmt(s?.pc)],['Stall',+!!stall],['Flush',+!!flush],['Write',w?.rd&&!w.trap?'x'+w.rd:'—'],['Data',w?.rd?fmt(w.val):'—'],['Retired',s?.retired||0]])};
  }
  const pitch=22;
  const portY=j=>54+pitch*j;
  function geometry(n){
    const {pins,width}=D.ports(d,n);
    const list=Object.keys(pins);
    const h=Math.max(80,48+pitch*list.length);
    return {list,pins,width,h,mid:h/2};
  }
  function sheetMap(){
    const s=get(),nodes=s.n,n=find(sel);
    let width=1010,height=480,wires='',parts='',info='';
    for(const p of nodes){
      const {list,pins,width:w,h,mid}=geometry(p),{x,y,id}=p;
      width=Math.max(width,x+205);height=Math.max(height,y+h+50);
      const color=id===pending?gold:id===sel?cyan:'var(--muted)';
      const name=D.child(d,p)?.name||p.t;
      const pin=(k,X,Y,lit)=>`<circle data-pin="${k}" cx="${X}" cy="${Y}" r="7" fill="${lit?cyan:'var(--bg)'}" stroke="${lit?cyan:gold}" stroke-width="2"><title>${k} · ${pins[k]||w} bit</title></circle>`;
      parts+=`<g data-id="${id}" transform="translate(${x} ${y})"><rect width="166" height="${h}" fill="var(--bg)" rx="8" stroke="${color}" stroke-width="${sel===id?3:1.4}"/>`+
        text(10,18,p.name.slice(0,20),color,13)+text(10,35,name.slice(0,14)+' · '+w+'b','var(--muted)',11)+
        text(68,h-10,fmt(probe?.v[id],w),cyan,12);
      if(p.t!=='Output')parts+=pin('source-port',166,mid,id===pending);
      list.forEach((k,j)=>{
        const a=find(p.i[k]),py=portY(j);
        parts+=pin(k,0,py,!!a)+text(12,py+4,k.slice(0,7));
        if(!a)return;
        const q=geometry(a),sx=a.x+166,sy=a.y+q.mid,ey=y+py;
        const path=x-sx>34?'H'+(sx+(x-sx)/2+(a.id%3-1)*9+j*5)+'V'+ey:
          'H'+(sx+18)+'V'+(Math.max(a.y+q.h,y+h)+20+j*6)+'H'+(x-20)+'V'+ey;
        const tone=q.width!==pins[k]?red:sel===id||sel===a.id?gold:probe?.v[a.id]?cyan:'var(--muted)';
        wires+=`<path d="M${sx} ${sy}${path}H${x}" stroke="${tone}" stroke-width="${pins[k]>1?3:1.6}" fill="none"><title>${a.name} · ${q.width} bits · ${fmt(probe?.v[a.id],q.width)}</title></path>`;
      });
      parts+='</g>';
    }
    if(n){
      const {list,width:w}=geometry(n);
      const field=(k,label,v)=>'<label>'+label+'<input id="dg'+k+'" value="'+esc(v)+'"></label>';
      info='<h4>'+n.t+' · '+w+' bit</h4>'+field('Name','Signal name',n.name);
      if(D.child(d,n)) info+=button('Inside','Open sheet');
      else info+=field('Bits','Width',n.w);
      if(['Input','Constant','Slice','Join'].includes(n.t))
        info+=field('Value',n.t==='Slice'?'Low bit':n.t==='Join'?'Low width':'Value',n.v);
      if(n.t==='Slice') info+=field('Count','Slice width',n.q||1);
      info+='<p>Output '+fmt(probe?.v[n.id],w)+'</p>';
      if(list.length) info+=icTable(['Pin','Driver'],list.map(k=>[k,find(n.i[k])?.name||'—']));
      info+='<div class="ic-actions">'+button('Unwire','Clear inputs')+button('Copy','Duplicate')+button('Delete','Delete')+'</div>';
    }else info='<h4>'+s.name+'</h4><p>Drag blocks to move them. Click a right pin, then a left pin to wire. Click a wired input to disconnect. Choose a part to inspect or edit it.</p>';
    info+='<label>Sheet name<input id="dgTitle" value="'+s.name+'"></label>';
    if(sheet!==1)info+=button('Remove','Delete sheet');
    return {width,height,info,svg:wires+parts};
  }
  function connect(id,k){
    if(k==='source-port'){ pending=pending===id?0:id;message='';draw();return; }
    const n=find(id);
    if(!pending){
      if(n.i[k]) change(()=>delete n.i[k]);
      else say('Select an output first.');
      return;
    }
    const a=find(pending);
    if(!a||n.i[k])return say('Disconnect the existing driver first.');
    if(geometry(a).width!==geometry(n).pins[k])return say('Width mismatch · use Slice or Join to resize a bus.');
    change(()=>{n.i[k]=pending;sel=id;});
  }
  function add(t,point,copy){
    const s=get(),id=Math.max(0,...s.n.map(p=>p.id))+1;
    let x=point?.x??(copy?copy.x+32:30+s.n.length%4*236);
    let y=point?.y??(copy?copy.y+42:32+Math.floor(s.n.length/4)*146);
    const part=D.item(id,t,Math.max(12,Math.round(x)),Math.max(12,Math.round(y)),t==='Join'?2:1,'net'+id,{},t==='Join'?1:0);
    if(copy) Object.assign(part,{w:copy.w,v:copy.v,q:copy.q,i:{...copy.i}});
    change(()=>{s.n.push(part);sel=id;});
  }
  function newSheet(){
    const id=Math.max(...d.map(s=>s.id))+1;
    change(()=>{d.push({id,name:'Sheet'+id,n:[]});sheet=id;sel=0;});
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
          obj.name=name;
        });
      },'onchange');
    }
    rename(get(),'Title');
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
      if(stimulus||n.t==='Constant'&&k==='v')v=D.cut(v,n.w);
      change(()=>n[k]=v,stimulus);
    },'onchange');
    bind('Inside',()=>go(D.child(d,n).id));
    bind('Unwire',()=>change(()=>n.i={}));
    bind('Copy',()=>add(n.t,null,n));
    bind('Delete',()=>change(()=>{
      get().n=get().n.filter(p=>p!==n);
      for(const p of get().n)for(const k in p.i)if(p.i[k]===n.id)delete p.i[k];
      sel=pending=0;
    }));
  }
  function board(){
    const svg=ui('dgBoard');
    const local=e=>new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    let moving;
    svg.onpointerdown=e=>{
      const g=e.target.closest('g[data-id]'),id=+g?.dataset.id;
      if(!g){select(0);return;}
      if(!sheet){
        if(id===11)openAlu();else select(id);
        return;
      }
      if(e.target.dataset.pin){connect(id,e.target.dataset.pin);return;}
      const p=find(id);
      moving={g,p,start:local(e),x:p.x,y:p.y};
      svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      if(!moving)return;
      const v=local(e),m=moving;
      m.x=Math.max(12,Math.round((m.p.x+v.x-m.start.x)/8)*8);
      m.y=Math.max(12,Math.round((m.p.y+v.y-m.start.y)/8)*8);
      m.g.setAttribute('transform','translate('+m.x+' '+m.y+')');
    };
    svg.onpointercancel=()=>{moving=null;draw();};
    svg.onpointerup=()=>{
      if(!moving)return;
      const {p,x,y}=moving;moving=null;
      if(p.x!==x||p.y!==y)change(()=>{p.x=x;p.y=y;sel=p.id;},true);
      else select(p.id);
    };
    svg.ondragover=e=>e.preventDefault();
    svg.ondrop=e=>{
      e.preventDefault();
      const t=e.dataTransfer.getData('text/plain');
      if(sheet&&(Object.values(D.library).join(' ').split(' ').includes(t)||d.some(m=>t==='@'+m.id))) add(t,local(e));
    };
    svg.onkeydown=e=>{
      if(e.key==='Enter'&&e.target.dataset.id){
        const id=+e.target.dataset.id;
        if(!sheet&&id===11)openAlu();else select(id);
      }
    };
    root.querySelectorAll('[data-addpart]').forEach(b=>{
      b.onclick=()=>add(b.dataset.addpart);
      b.ondragstart=e=>e.dataTransfer.setData('text/plain',b.dataset.addpart);
    });
  }
  function palette(){
    const group=(title,parts)=>'<h4>'+title+'</h4>'+parts.map(([v,name])=>'<button draggable="true" data-addpart="'+v+'">'+name+'</button>').join('');
    return Object.entries(D.library).map(([k,v])=>group(k,v.split(' ').map(t=>[t,t]))).join('')+
      group('Sheets',d.filter(s=>s.id!==sheet&&D.outputs(s).length===1).map(s=>['@'+s.id,s.name]));
  }
  function controls(unit){
    const s=get();
    bind('Select',e=>go(+e.target.value),'onchange');
    bind('New',newSheet);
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
        const prev=Object.values(n.i).map(find).filter(Boolean);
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
      try{localStorage.setItem(key,JSON.stringify(d));say('Saved all digital sheets on this device.');}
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
    bind('Locate',()=>{sheet=fault.sheet;sel=fault.part;clear();draw();});
    bind('Reset',()=>{clear();draw();});
    bind('Step',()=>{
      if(!sheet)return advance(1);
      history.push(Object.fromEntries(D.inputs(s).map(n=>[n.name,n.v])));
      memory=probe.next;cycle++;message='';draw();
    });
    bind('Run',()=>advance(4096));
    bind('Program',()=>cpuGo('sim'));
    bind('Alu',openAlu);
    bind('UseInputs',()=>{live=null;draw();});
    bind('Wave',()=>{
      const sim={...run.sim,waves:run.waves};
      cpuWaveView(root,sim);
      ui('cpuBack').textContent='Back to schematic';
      ui('cpuBack').onclick=draw;
    });
    bind('Top',()=>go(0));
    bind('Layer',e=>{layer=e.target.value;draw();},'onchange');
    bind('Rtl',()=>{
      const name=sheet?'sheet_'+sheet:'rv32i_core';
      const code=sheet?unit.rtl():cpuRtl(settings,run.unit);
      downloadText(name+'.sv',code,'text/plain');
    });
    bind('Tb',()=>{
      try{
        const code=sheet?D.bench(unit,history):cpuBench(settings,cpuSource(settings));
        downloadText(sheet?'tb_sheet.sv':'tb_rv32i.sv',code,'text/plain');
      }catch(e){say(e.message);}
    });
    bind('Vcd',()=>downloadText('schematic.vcd',cpuVcd(run.waves,run.sim.cycle-run.waves.length+1),'text/plain'));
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
    const map=top?cpuMap():sheetMap();
    const sim=top?run?.sim:null,err=fault?.message||(top&&run?.error);
    const status=err||(live?'Live EX inputs · ': '')+(top?(sim.done?(sim.trap?'Trap · '+sim.trap:'Program complete · reference matched'):sim.event||'Reference check active'):
      pending?'Wiring '+find(pending).name+' · select an input':'Connected · '+Object.entries(probe.out).map(([k,v])=>k+' = '+v).join(' · '));
    const sheets=[icOption(0,'CPU · '+settings.isa,sheet),...d.map(s=>icOption(s.id,s.name,sheet))].join('');
    root.innerHTML='<div class="ic-actions dg-tools"><select aria-label="Schematic sheet" id="dgSelect">'+sheets+'</select>'+
      (top?'':button('Top','CPU'))+button('New','New sheet')+button('Undo','Undo',!undo.length)+button('Redo','Redo',!redo.length)+
      button('Save','Save sheets')+button('Json','Export JSON')+button('Import','Import')+'<input hidden type="file" id="dgFile" accept=".json">'+
      button('Rtl','SystemVerilog',!!fault)+button('Tb','Testbench',!!fault||!!live)+'</div>'+
      '<div class="ic-bar">'+(live?button('UseInputs','Test inputs'):'')+button('Reset','Reset')+button('Step',top?'Step':'Clock ↑',!!err||sim?.done||!!live||cycle>=4096)+
      (top?button('Run','Run & compare',!!err||sim?.done)+button('Program','Program')+button('Wave','Waves',!sim?.cycle)+button('Vcd','VCD',!sim?.cycle)+
        '<select aria-label="Wire layer" id="dgLayer">'+['all','data','control','bypass'].map(v=>icOption(v,v+' wires',layer)).join('')+'</select>':'')+
      '<strong>'+(top?'Cycle '+(sim?.cycle||0):'Clock '+cycle)+'</strong><output id="dgNote" '+(err?'role="alert"':'aria-live="polite"')+'>'+esc(message||status)+'</output>'+
      (fault?.part?button('Locate','Locate'):'')+'</div>'+
      '<div class="dg-layout">'+(top?'':'<aside class="dg-parts">'+palette()+'</aside>')+
      '<section class="dg-grid"><div class="ic-actions">'+button('Minus','−')+button('Fit','Fit')+button('Plus','+')+(top?'':button('Arrange','Arrange'))+
      '<small>'+(top?'Cyan · data &nbsp; Blue · control &nbsp; Gold · bypass or stall &nbsp; Red · redirect':'Click or drag parts · solid buses · select a driver to trace its connections')+'</small></div>'+
      '<div id="dgScroll"><svg id="dgBoard" aria-label="Digital schematic" style="width:'+zoom*100+'%;min-width:'+Math.round((top?915:640)*zoom)+'px" viewBox="0 0 '+map.width+' '+map.height+'">'+
      '<defs><marker id="dgArrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="4" markerHeight="4" orient="auto"><path d="M0 0L10 5L0 10Z" fill="context-stroke"/></marker></defs>'+
      map.svg+'</svg></div></section><aside class="dg-info">'+map.info+'</aside></div>'+
      '<p>'+(top?'The CPU runs the current program with sheet 1 in the ALU. Run compares EX results against the original core. Export both files here for RTL verification.':
      'Sheet ports are Input and Output blocks. Reusable sheets need one output. Registers, counters and 16-word RAM share the rising edge. Testbench replays the input history since reset.')+'</p>';
    controls(unit);
    if(old){ui('dgScroll').scrollLeft=sx;ui('dgScroll').scrollTop=sy;}
  }
  return {open(body,s){
    root=body;settings=s;
    if(run&&run.signature!==config())clear();
    draw();
  }};
})();
