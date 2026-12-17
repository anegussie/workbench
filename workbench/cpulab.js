// Optional front-end prediction is active only during design exploration.
function cpuPredictor(kind) {
  const counters=new Uint8Array(64).fill(1);
  let history=0;
  return {
    branches:0,misses:0,
    predict(e) {
      const index=((e.pc>>>2)^(kind==='gshare'?history:0))&63;
      const predicted=kind==='static'?e.imm<0:kind!=='none'&&counters[index]>=2;
      return {index,predicted};
    },
    resolve(e) {
      this.branches++;
      if (e.predicted!==e.taken) this.misses++;
      counters[e.index]=Math.max(0,Math.min(3,counters[e.index]+(e.taken?1:-1)));
      history=(history<<1|+e.taken)&63;
    }
  };
}

// Replay committed addresses only. Cache misses and dirty evictions serialize.
function cpuCacheTrace(kb,s) {
  const {ways,lineBytes,missPenalty,busBytes=4,replacement='lru'}=s;
  const count=kb*1024/(ways*lineBytes),sets=new Map();
  if (!Number.isInteger(kb)||kb>256||!Number.isInteger(count)||count<0 || ![1,2,4,8].includes(ways) ||
      ![16,32,64].includes(lineBytes)||![4,8,16].includes(busBytes)||
      !Number.isInteger(missPenalty)||missPenalty<0||missPenalty>1000) throw Error('Invalid cache geometry or memory delay');
  const cost=missPenalty+lineBytes/busBytes-1;
  return {
    hits:0,misses:0,evictions:0,writebacks:0,wait:0,
    touch(addr,write=false) {
      if (!count) { this.misses++; this.wait+=missPenalty; return; }
      const tag=Math.floor(addr/lineBytes),index=tag%count;
      if (!sets.has(index)) sets.set(index,[]);
      const set=sets.get(index);
      const i=set.findIndex(t=>t.tag===tag);
      if (i>=0) {
        this.hits++;
        set[i].dirty ||= write;
        if (replacement==='lru') set.push(set.splice(i,1)[0]);
      } else {
        this.misses++;
        this.wait+=cost;
        if (set.length===ways) {
          this.evictions++;
          if (set.shift().dirty) { this.writebacks++; this.wait+=cost; }
        }
        set.push({tag,dirty:write});
      }
    }
  };
}

function cpuCompare(s) {
  cpuExecutable(s);
  const asm=cpuSource(s), ic=cpuCacheTrace(s.icacheKb,s), dc=cpuCacheTrace(s.dcacheKb,s);
  const trace=[],rows=[];
  let reference;
  for (const [stages,forwarding,bpred] of [[1,false,'none'],[5,false,'none'],...['none','static','bht2','gshare'].map(k=>[5,true,k])]) {
    const sim=cpuCreateSim(asm,forwarding,stages,s.isa,{multiplier:s.multiplier});
    if (stages===5) sim.predictor=cpuPredictor(bpred);
    let idx=0;
    while (!sim.done && sim.cycle<32768) {
      cpuStepSim(sim);
      const e=sim.commit;
      if (!e) continue;
      if (stages===1) {
        trace.push(e.pc);
        if (!e.trap) ic.touch(e.pc);
        if (e.size&&!e.trap) dc.touch(e.addr,e.f==='S');
      } else if (e.pc!==trace[idx++]) throw Error('Commit PC mismatch');
    }
    if (!sim.done) throw Error('Comparison stopped at 32768 cycles. Shorten the program.');
    if (reference && (idx!==trace.length || sim.trap!==reference.trap ||
        sim.regs.some((v,i)=>v!==reference.regs[i]) || sim.mem.some((v,i)=>v!==reference.mem[i])))
      throw Error('Architecture comparison failed');
    reference=sim;
    const cycles=sim.cycle+ic.wait+dc.wait;
    const ev=cpuEvaluate({...s,stages,forwarding,bpred:bpred==='gshare'?'bht2':bpred});
    const us=cycles/s.targetMhz;
    rows.push({stages,forwarding,bpred,base:sim.cycle,cycles,retired:sim.retired,stalls:sim.stalls,
      branches:sim.predictor?.branches||0,misses:sim.predictor?.misses||0,flushes:sim.flushes,
      ipc:sim.retired/cycles,us,energyNj:ev.totalMw*us,area:ev.totalAreaMm2,trap:sim.trap});
  }
  const {icacheKb,dcacheKb,lineBytes,ways,missPenalty,busBytes,replacement}=s;
  return {ic,dc,rows,memory:{icacheKb,dcacheKb,lineBytes,ways,missPenalty,busBytes,replacement}};
}

// Run one program on the chosen core and caches and split its cycles by cause. Cache misses stall the pipeline
// in full (no overlap), so the cache share is an upper bound. Short programs are dominated by cold misses.
function cpuMeasure(s,asm=cpuSource(s)) {
  cpuExecutable(s);
  const ic=cpuCacheTrace(s.icacheKb,s), dc=cpuCacheTrace(s.dcacheKb,s);
  const sim=cpuCreateSim(asm,s.stages===5&&s.forwarding,s.stages,s.isa,{multiplier:s.multiplier});
  if (s.stages===5 && s.bpred && s.bpred!=='none') sim.predictor=cpuPredictor(s.bpred);
  while (!sim.done && sim.cycle<32768) {
    cpuStepSim(sim);
    const e=sim.commit;
    if (!e || e.trap) continue;
    ic.touch(e.pc);
    if (e.size) dc.touch(e.addr,e.f==='S');
  }
  if (!sim.done) throw Error('The program ran past 32768 cycles. Shorten it to measure CPI.');
  const cycles=sim.cycle+ic.wait+dc.wait, per=n=>sim.retired?n/sim.retired:0;
  // What is left after one cycle per instruction and the counted stalls: pipeline fill and drain, and branch flushes.
  const other=sim.cycle-sim.retired-sim.hazardStalls-sim.divideCycles-sim.multiplyCycles;
  return {retired:sim.retired,cycles,coreCycles:sim.cycle,cpi:per(cycles),coreCpi:per(sim.cycle),trap:sim.trap||null,flushes:sim.flushes,
    branches:sim.predictor?.branches||0,mispredicts:sim.predictor?.misses||0,
    breakdown:{instructions:1,hazard:per(sim.hazardStalls),divide:per(sim.divideCycles),multiply:per(sim.multiplyCycles),
      fillAndFlush:per(other),icache:per(ic.wait),dcache:per(dc.wait)},
    cache:{icacheMisses:ic.misses,icacheHits:ic.hits,dcacheMisses:dc.misses,dcacheHits:dc.hits}};
}

// Cycle snapshots for the inspector and standard VCD tools. Times are logical ticks.
const cpuSignals={fetch_pc:32,ex_pc:32,stall:1,flush:1,store:1,address:32,retire:1,rd:5,value:32,trap:1};
function cpuSnapshot(sim) {
  const {IF,EX,MEM,WB}=sim.active;
  return [IF?.pc,EX?.pc,+sim.stall,+sim.redirect,+(MEM?.f==='S'&&!MEM.trap),MEM?.size?MEM.addr:null,
    +(!!WB&&!WB.trap),WB&&!WB.trap?WB.rd:null,WB?.rd&&!WB.trap?WB.val:null,+!!sim.trap];
}
function cpuVcd(waves,start=1) {
  const fields=Object.entries(cpuSignals);
  const header=fields.map(([k,n],i)=>'$var wire '+n+' s'+i+' '+k+' $end');
  const lines=['$timescale 1 ns $end','$scope module cpu $end',...header,'$upscope $end','$enddefinitions $end'];
  waves.forEach((wave,i)=>{
    lines.push('#'+(start+i));
    wave.forEach((v,j)=>{
      const n=fields[j][1],str=v==null?'x':(v>>>0).toString(2).padStart(n,'0');
      lines.push((n===1?str:'b'+str+' ')+'s'+j);
    });
  });
  return lines.join('\n')+'\n';
}

// Bare-metal ELF32 with separate instruction and data address spaces.
function cpuElf(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const u=i=>view.getUint32(i,true),h=i=>view.getUint16(i,true);
  if (bytes.length<52||u(0)!==0x464c457f||bytes[4]!==1||bytes[5]!==1||bytes[6]!==1||
      h(16)!==2||h(18)!==243||u(24)!==0||u(36)!==0||h(42)!==32||u(28)+32*h(44)>bytes.length)
    throw Error('Expected static RV32 ELF, soft float, no compressed instructions, entry PC 0');
  const code=new Uint8Array(16384),ram=new Uint8Array(4096),used=[new Uint8Array(4096),new Uint8Array(16384)];
  let end=0;
  for(let i=0;i<h(44);i++) {
    const p=u(28)+32*i;
    if ([2,3].includes(u(p))) throw Error('Dynamic ELF is unsupported');
    if (u(p)!==1) continue;
    const off=u(p+4),addr=u(p+8),size=u(p+16),length=u(p+20),exec=u(p+24)&1;
    const dst=exec?code:ram;
    if (size>length||off+size>bytes.length||addr+length>dst.length||
        exec&&((addr|length)&3)||used[exec].subarray(addr,addr+length).some(Boolean))
      throw Error('Invalid or overlapping ELF load segment. Use 16 KiB code and 4 KiB data.');
    used[exec].fill(1,addr,addr+length);
    dst.set(bytes.subarray(off,off+size),addr);
    if (exec) end=Math.max(end,addr+length);
  }
  if (!used[1][0]) throw Error('Missing executable code at PC 0');
  const lines=[];
  const words=new DataView(code.buffer),data=new DataView(ram.buffer);
  for(let i=0;i<end;i+=4) lines.push(cpuHex(words.getUint32(i,true)));
  for(let i=0;i<4096;i+=4) if(data.getUint32(i,true)) lines.push('.mem '+i+' '+cpuHex(data.getUint32(i,true)));
  return lines.join('\n');
}

// Pinned architecture alternatives for Design Explorer. A pin records the
// full configuration identity; execution is unsupported (explicitly) when
// the simulator cannot run it: ISA mismatch with the workload, or a stage
// count other than the simulatable 1/5.
const cpuPinsKey='pt.cpu.pins.v1';
function cpuPinsLoad(){
  try{ const v=JSON.parse(localStorage.getItem(cpuPinsKey)); if(Array.isArray(v)) return v.filter(x=>x&&typeof x.id==='string'&&x.config); }catch{}
  return [];
}
function cpuPinsSave(list){
  try{ localStorage.setItem(cpuPinsKey,JSON.stringify(list.slice(-8))); }catch{}
}
function cpuPinConfig(s){
  return {isa:s.isa,stages:s.stages,forwarding:s.forwarding,node:s.node,targetMhz:s.targetMhz,bpred:s.bpred,
    icacheKb:s.icacheKb,dcacheKb:s.dcacheKb,ways:s.ways,lineBytes:s.lineBytes,missPenalty:s.missPenalty,
    busBytes:s.busBytes,replacement:s.replacement,adder:s.adder,shifter:s.shifter,multiplier:s.multiplier};
}
function cpuPinAdd(s){
  const list=cpuPinsLoad(), cfg=cpuPinConfig(s);
  const pin={id:'pin-'+Date.now().toString(36),name:s.isa+' · '+s.stages+'-stage · '+s.node,time:new Date().toISOString(),config:cfg,results:null};
  list.push(pin); cpuPinsSave(list); return pin;
}
function cpuPinRemove(id){ cpuPinsSave(cpuPinsLoad().filter(p=>p.id!==id)); }
function cpuApplyPinConfig(state,cfg){
  // Synchronized debugging: load a pinned configuration onto the live state
  // while preserving the workload (custom asm or selected sample program).
  return cpuValidateState({...state,...cfg,asm:state.asm,simProg:state.simProg});
}
function cpuOpenPinInSimulator(cfg){
  cpuState=cpuApplyPinConfig(cpuState,cfg);
  cpuSimObj=null;
  cpuSaveState();
  cpuGo('sim');
}
function cpuRunConfig(cfg,workload){
  // workload: {isa, asm, programName}
  const ev=cpuEvaluate({...cpuDefaults(),...cfg,asm:workload.asm});
  const base={config:cfg,unsupported:null,estimates:{fmaxMhz:ev.fmaxMhz,powerMw:ev.totalMw,areaMm2:ev.totalAreaMm2}};
  if(cfg.isa!==workload.isa) return {...base,unsupported:'ISA mismatch with workload ('+workload.isa+')'};
  if(![1,5].includes(cfg.stages)) return {...base,unsupported:'Simulator executes 1/5 stages only'};
  try{
    const ic=cpuCacheTrace(cfg.icacheKb,cfg), dc=cpuCacheTrace(cfg.dcacheKb,cfg);
    const sim=cpuCreateSim(workload.asm,cfg.forwarding,cfg.stages,cfg.isa,{multiplier:cfg.multiplier});
    if(cfg.stages===5&&cfg.bpred&&cfg.bpred!=='none') sim.predictor=cpuPredictor(cfg.bpred);
    while(!sim.done&&sim.cycle<32768){
      cpuStepSim(sim); const e=sim.commit; if(!e)continue;
      if(!e.trap) ic.touch(e.pc);
      if(e.size&&!e.trap) dc.touch(e.addr,e.f==='S');
    }
    if(!sim.done) return {...base,unsupported:'Did not finish within 32768 cycles'};
    const cycles=sim.cycle+ic.wait+dc.wait, retired=Math.max(1,sim.retired);
    const missRate=c=>{const n=c.hits+c.misses;return n?100*c.misses/n:0;};
    return {...base,unsupported:null,run:{coreCycles:sim.cycle,cycles,retired,cpi:cycles/retired,
      stalls:sim.stalls,flushes:sim.flushes,
      branchMisses:sim.predictor?sim.predictor.misses:null,branches:sim.predictor?sim.predictor.branches:null,
      icacheMissPct:missRate(ic),dcacheMissPct:missRate(dc),
      energyPerInstrNj:ev.totalMw*(cycles/cfg.targetMhz)/retired,trap:sim.trap||null}};
  }catch(e){ return {...base,unsupported:e.message}; }
}
function cpuPinnedSection(body,s){
  const host=document.createElement('div'); host.id='cpuPins';
  body.append(host);
  const workload=()=>({isa:s.isa,asm:cpuSource(s),programName:s.asm==null?cpuSimPrograms[s.simProg].name:'Custom program'});
  function rtlStatus(cfg){
    let runs=null; try{runs=JSON.parse(projectFiles.getItem('pt.cpu.rtl.1.runs')||'null')}catch{}
    const latest=Array.isArray(runs)?runs.at(-1):null;
    const cur=cpuPinConfig(s);
    const same=JSON.stringify(cfg)===JSON.stringify(cur)||JSON.stringify(cpuPinConfig({...s,...cfg}))===JSON.stringify(cfg);
    if(!latest) return '⚪ Unverified';
    return same&&latest.status==='pass'?'🟢 '+latest.status:same?'🔴 '+latest.status:'⚪ Unverified (no RTL run for this config)';
  }
  let baselineResults=null;
  function draw(){
    const pins=cpuPinsLoad(), wl=workload();
    const cols=[{name:'Baseline (current)',config:cpuPinConfig(s),results:baselineResults}];
    for(const pin of pins) cols.push({name:pin.name,config:pin.config,results:pin.results,id:pin.id,time:pin.time});
    const rows=[
      ['ISA',c=>c.isa],['Pipeline',c=>c.stages+(c.stages===1?' stage':' stages')],
      ['Forwarding',c=>c.stages===5?(c.forwarding?'On':'Off'):'n/a'],
      ['Branch prediction',c=>c.bpred||'none'],['Node',c=>c.node],
      ['Target clock',c=>c.targetMhz+' MHz'],
      ['Est. fmax',null,'fmaxMhz',v=>v.toFixed(0)+' MHz'],
      ['Workload cycles',null,null,null,'cycles'],
      ['CPI (total)',null,null,null,'cpi'],
      ['Cache miss I$ / D$',null,null,null,'cacheMiss'],
      ['Est. power',null,'powerMw',v=>v.toFixed(2)+' mW'],
      ['Est. area',null,'areaMm2',v=>v.toFixed(3)+' mm²'],
      ['Energy / instr (est.)',null,null,null,'energyPerInstrNj'],
      ['RTL verification',null,null,null,'rtl']
    ];
    const cell=(row,col)=>{
      const [label,cfgFn,estKey,fmt,kind]=row;
      if(label==='RTL verification') return esc(rtlStatus(col.config));
      if(kind==='rtl') return esc(rtlStatus(col.config));
      if(cfgFn) return esc(cfgFn(col.config));
      const res=col.results;
      if(estKey){ const src=res?res.estimates:cpuRunConfigPreview(col.config,wl); return src&&src[estKey]!=null?esc(fmt(src[estKey])):'-'; }
      if(!res) return '<span class="u-mut">awaiting run</span>';
      if(res.unsupported) return '<span class="u-mut">Unsupported: '+esc(res.unsupported)+'</span>';
      const r=res.run; if(!r) return '-';
      if(kind==='cycles') return icFmt(r.cycles)+' (core '+r.coreCycles+')';
      if(kind==='cpi') return r.cpi.toFixed(3);
      if(kind==='cacheMiss') return r.icacheMissPct.toFixed(1)+'% / '+r.dcacheMissPct.toFixed(1)+'%';
      if(kind==='energyPerInstrNj') return r.energyPerInstrNj.toFixed(2)+' nJ';
      return '-';
    };
    function cpuRunConfigPreview(cfg,w){ try{const e=cpuEvaluate({...cpuDefaults(),...cfg,asm:w.asm});return{fmaxMhz:e.fmaxMhz,powerMw:e.totalMw,areaMm2:e.totalAreaMm2}}catch{return null} }
    host.innerHTML='<section class="ic-box" style="margin-top:12px"><div class="ic-title"><h3>Pinned architecture comparison</h3>'+
      '<span>'+esc(wl.programName)+' · workload ISA '+esc(wl.isa)+'</span>'+
      '<button id="cpuPinNow">Pin current design</button><button id="cpuPinRun">Run pinned comparison</button></div>'+
      (pins.length?'<div class="scroll-x"><table class="pb-table"><thead><tr><th>Metric</th>'+cols.map(c=>'<th>'+esc(c.name)+(c.id?' <button type="button" data-pin-del="'+c.id+'" aria-label="Remove pin">×</button>':'')+(c.results?.unsupported?' <button type="button" disabled title="Unsupported: '+esc(c.results.unsupported)+'">Open in Simulator</button>':' <button type="button" data-pin-open="'+esc(JSON.stringify(c.config))+'">Open in Simulator</button>')+(c.time?'<br><small>'+esc(c.time.slice(0,19).replace('T',' '))+'</small>':'')+'</th>').join('')+'</tr></thead><tbody>'+
        rows.map(r=>'<tr><th scope="row">'+esc(r[0])+'</th>'+cols.map(c=>'<td>'+cell(r,c)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'+
        '<p>Unsupported rows are marked explicitly (ISA mismatch or non-simulatable stage count); estimates still come from the dashboard model. Empty run cells await a Run.</p>'
        :'<p>No pinned alternatives yet. Pin the current design, change the architecture settings, pin again, then run the pinned comparison on the same workload.</p>')+
      '</section>';
    host.querySelector('#cpuPinNow').onclick=()=>{ cpuPinAdd(s); draw(); };
    host.querySelector('#cpuPinRun').onclick=()=>{
      baselineResults=cpuRunConfig(cpuPinConfig(s),wl);
      const pinList=cpuPinsLoad();
      const updated=pinList.map(pin=>({...pin,results:cpuRunConfig(pin.config,wl)}));
      cpuPinsSave(updated); draw();
    };
    host.querySelectorAll('[data-pin-del]').forEach(b=>b.onclick=()=>{ cpuPinRemove(b.dataset.pinDel); draw(); });
    host.querySelectorAll('[data-pin-open]').forEach(b=>b.onclick=()=>{
      try{ cpuOpenPinInSimulator(JSON.parse(b.dataset.pinOpen)); }
      catch(e){ const r=host.querySelector('#cpuPinRun'); if(r) r.textContent='Open failed: '+e.message; }
    });
  }
  draw();
  return draw;
}

const cpuUnitLabels={native:'Native',ripple:'Ripple carry',prefix:'Prefix',staged:'Staged',array:'Array',twocycle:'Two-cycle'};
function cpuFields(s,fields) {
  return fields.map(([key,label,options])=>
    '<label>'+label+'<select data-field="'+key+'">'+(options.includes(s[key])?options:[s[key],...options]).map(v=>icOption(v,cpuUnitLabels[v]||v,s[key])).join('')+'</select></label>').join('');
}
function cpuBindFields(body,s,update) {
  body.querySelectorAll('[data-field]').forEach(input=>input.onchange=()=>{
    const key=input.dataset.field;
    s[key]=typeof s[key]==='number'?+input.value:input.value;
    update();
  });
}

function cpuExplorer(body,s) {
  const title=r=>r.stages===1?'Single cycle':!r.forwarding?'5 · Interlocked':
    '5 · '+({none:'Fall-through',static:'Backward',bht2:'2-bit BHT',gshare:'GShare'})[r.bpred];
  body.innerHTML='<section class="ic-box"><div class="ic-title"><h3>Design explorer</h3><span id="cpuWork"></span><button id="cpuToCode">Edit program</button></div>'+
    '<div class="cpu-controls">'+cpuFields(s,[
      ['icacheKb','Instruction KiB',[0,1,2,4,8,16,32,64,128,256]],['dcacheKb','Data KiB',[0,1,2,4,8,16,32,64,128,256]],
      ['ways','Ways',[1,2,4,8]],['lineBytes','Line bytes',[16,32,64]],['busBytes','Bus bytes',[4,8,16]],
      ['replacement','Replacement',['lru','fifo']]])+
    '<label>First word delay<input id="cpuDelay" type="number" min="0" max="1000" step="1" value="'+s.missPenalty+'"></label></div>'+
    '<p>Cold caches · write-back, write-allocate · one extra cycle per subsequent bus beat. A zero-size cache sends each access to memory. The model replays architectural accesses and excludes speculative fetches. Pipeline and memory delays add without overlap.</p></section>'+
    '<div id="cpuResult"></div>';
  ui('cpuWork').textContent=(s.asm==null?cpuSimPrograms[s.simProg].name:'Custom program')+' · '+s.targetMhz+' MHz target';
  ui('cpuToCode').onclick=()=>cpuGo('sim');
  function compare() {
    const result=ui('cpuResult');
    try {
      const {ic,dc,rows}=cpuCompare(s);
      const max=Math.max(...rows.map(r=>r.cycles));
      const wait=ic.wait+dc.wait,first=rows[0];
      const bars=rows.map((r,i)=>{
        const y=i*28+6,x=150+405*r.base/max;
        return '<text x="0" y="'+(y+13)+'">'+title(r)+'</text><rect x="150" y="'+y+'" height="16" width="'+(x-150)+'" fill="var(--cyan)"/><rect x="'+x+'" y="'+y+'" height="16" width="'+(405*wait/max)+'" fill="#e5ad50"/><text x="'+(x+405*wait/max+7)+'" y="'+(y+13)+'">'+r.cycles+'</text>';
      }).join('');
      result.innerHTML='<div class="pb-split" style="margin:12px 0"><section class="ic-box"><h3>Cycles by design</h3>'+
        '<p><strong style="color:var(--cyan)">Core</strong> + <strong style="color:#e5ad50">memory wait</strong> · '+first.retired+' retired · '+(first.trap?'stopped on '+first.trap:'matching final state')+'</p>'+
        '<svg viewBox="0 0 620 176" width="100%" fill="var(--text)" font-size="13" role="img" aria-label="Core and memory cycles">'+bars+'</svg></section>'+
        '<section class="ic-box"><h3>Memory trace</h3>'+
        icTable(['L1','Hits','Misses','Evicted','Dirty writes','Wait'],[ic,dc].map((c,i)=>[i?'D':'I',c.hits,c.misses,c.evictions,c.writebacks,c.wait]))+
        '<p>Memory adds <strong>'+wait+' cycles</strong> per design. The 5-stage variants use the same load-use interlock with forwarding, except the interlocked row which disables forwarding. Backward predicts backward branches taken. BHT and GShare use 64 two-bit counters, initially weakly not taken. GShare uses six history bits.</p></section></div>'+
        '<section class="ic-box"><div class="ic-title"><h3>Same program · six designs</h3><button id="cpuResults">Save comparison</button></div>'+
        icTable(['Design','Core cycles','RAW stalls','Flushes','Branch misses','Total','IPC','Time (µs)','nJ est.','mm² est.'],rows.map(r=>[
          title(r),r.base,r.stalls,r.flushes,r.branches?r.misses+' / '+r.branches+' ('+(100*(1-r.misses/r.branches)).toFixed(1)+'% correct)':'—',
          r.cycles,r.ipc.toFixed(3),r.us.toFixed(3),r.energyNj.toFixed(2),r.area.toFixed(3)]))+
        '<p>Time assumes every design reaches the target clock. Area and energy use preliminary dashboard models. Predictions and cache delays apply only in this comparison. The exported RTL uses fall-through fetch and ideal ports.</p></section>';
      ui('cpuResults').onclick=()=>downloadText('comparison.json',JSON.stringify({settings:s,program:cpuSource(s),ic,dc,rows},null,2),'application/json');
    } catch(e) { result.innerHTML='<p role="alert">'+esc(e.message)+'</p>'; }
  }
  cpuBindFields(body,s,compare);
  ui('cpuDelay').onchange=e=>{
    if (!e.target.value||!e.target.checkValidity()) { e.target.value=s.missPenalty; return; }
    s.missPenalty=e.target.valueAsNumber;
    compare();
  };
  compare();
  cpuPinnedSection(body,s);
}

function cpuWaveView(body,sim) {
  const waves=sim?.waves||[],n=waves.length;
  if (!n) {
    body.innerHTML='<section class="ic-box"><h3>Waveforms</h3><p>Step or run a program to capture signals.</p><button id="cpuBegin">Open debugger</button></section>';
    ui('cpuBegin').onclick=()=>cpuGo('sim');
    return;
  }
  const offset=sim.cycle-n+1;
  body.innerHTML='<section class="ic-box"><div class="ic-title"><h3>Cycle inspector</h3><button id="cpuBack">Back to program</button><button id="cpuVcd">Export VCD</button></div>'+
    '<div class="ic-actions"><button id="cpuPrev" aria-label="Earlier cycle">‹</button><input type="range" id="cpuCursor" aria-label="Cycle" style="width:55%" min="0" max="'+(n-1)+'" value="'+(n-1)+'"><button id="cpuNext" aria-label="Later cycle">›</button><output id="cpuAt"></output></div>'+
    '<div class="scroll-x" id="cpuTiming"></div><p>Choose a column to inspect that cycle. Addresses and data use hexadecimal. Gray cells are inactive. The last 4096 cycles are retained. VCD time is one logical tick per cycle.</p></section>';
  const cursor=ui('cpuCursor');
  function draw(idx) {
    idx=Math.max(0,Math.min(n-1,idx));
    cursor.value=idx;
    ui('cpuAt').textContent='Cycle '+(idx+offset)+' of '+sim.cycle;
    const start=Math.max(0,Math.min(n-12,idx-6)),window=waves.slice(start,start+12);
    const label=(x,y,t,c='var(--text)')=>'<text x="'+x+'" y="'+y+'" fill="'+c+'">'+t+'</text>';
    const chart=Object.entries(cpuSignals).map(([k,b],j)=>{
      const y=46+30*j;
      return label(12,y,k)+window.map((row,i)=>{
        const x=134+77*i,v=row[j];
        if(b>1) return label(x+6,y,v==null?'–':b===5?'x'+v:cpuHex(v),v==null?'var(--muted)':'var(--text)');
        const level=y+(v?-12:4),prev=i?window[i-1][j]:v;
        return '<path d="M'+x+' '+(y+(prev?-12:4))+'V'+level+'h77" stroke="'+(v?'var(--cyan)':'var(--muted)')+'" stroke-width="2" fill="none"/>';
      }).join('');
    }).join('');
    const cols=window.map((_,i)=>label(140+77*i,17,start+i+offset)+
      '<rect data-index="'+(start+i)+'" x="'+(134+i*77)+'" y="0" width="77" height="330" fill="var(--cyan)" fill-opacity="'+(idx===start+i?0.16:0)+'" stroke="var(--muted)" stroke-opacity=".14" style="cursor:pointer"/>').join('');
    const box=ui('cpuTiming');
    box.innerHTML='<svg style="display:block;min-width:850px;width:100%;font:12px monospace" viewBox="0 0 1060 330" aria-label="Cycle signal waveforms">'+chart+cols+'</svg>';
    box.querySelectorAll('rect').forEach(r=>r.onclick=()=>draw(+r.dataset.index));
  }
  cursor.oninput=()=>draw(+cursor.value);
  ui('cpuPrev').onclick=()=>draw(+cursor.value-1);
  ui('cpuNext').onclick=()=>draw(+cursor.value+1);
  ui('cpuVcd').onclick=()=>downloadText('simulation.vcd',cpuVcd(waves,offset),'text/plain');
  ui('cpuBack').onclick=()=>cpuGo('sim');
  draw(n-1);
}
