// The Assistant panel: asks a model server on this computer, through the optional bridge, with every workbench tool.
// Nothing is contacted until Ask or Check is pressed. The agent itself is scripts/assistant.cjs; this file sends the
// open design, shows each tool call with what its numbers rest on, and previews a design before it is applied.
const asst={log:[],busy:null,url:'http://127.0.0.1:1235/v1/chat/completions',key:'',effort:'low',model:'',note:'',last:null};
const asstSizes=['topo','w1','l1','w2','l2','itail','i2','cc','rz'];
const asstCpu=['node','isa','stages','forwarding','bpred','targetMhz','icacheKb','dcacheKb','ways','lineBytes','missPenalty','adder','shifter','multiplier','replacement'];
const asstGpu=['node','cus','lanes','maxWarps','regKb','smemKb','l2Kb','mem','channels','targetMhz','fmaDepth','matrix','kernel','policy'];
const asstPick=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!==undefined).map(k=>[k,o[k]]));
// The analog blocks a tool can check. Their settings are the ones the page starts with.
const asstAna=()=>Object.entries(anaDefaults()).filter(([b])=>['budget','filter','tia','inamp','smps','adc','chain'].includes(b)).map(([b,o])=>[b,Object.keys(o).filter(k=>k!=='stages')]);
// The settings a proposal may change, under the names it uses. An analog setting is named block.setting.
function asstLive(kind,s){
  if(kind!=='ana') return kind==='ic'?(s||icState).ota:s||(kind==='cpu'?cpuState:gpuState);
  s=s||anaState;
  return {...Object.fromEntries(asstAna().flatMap(([b,ks])=>ks.map(k=>[b+'.'+k,s[b][k]]))),'chain.stages':anaChainList(s).join(',')};
}
function asstSet(kind,fields,s){
  if(kind!=='ana') return Object.assign(asstLive(kind,s),fields);
  const live=asstLive(kind,s);
  for(const [id,v] of Object.entries(fields)){ if(!Object.hasOwn(live,id)) continue; const [b,k]=id.split('.'); (s||anaState)[b][k]=k==='stages'?v.split(','):v; if(!Object.hasOwn(fields,b+'.part')) opAmpEdited(s||anaState,b,k); }
}
// The open design as tool arguments, or null on a page without one.
function asstDesign(tab=state.tab){
  if(tab==='cpu') return {kind:'cpu',name:'CPU core',args:asstPick(cpuState,asstCpu)};
  if(tab==='gpu'){
    const s=gpuState, lim=Object.fromEntries(Object.entries(s.limits).filter(([,v])=>v!=null));
    return {kind:'gpu',name:'GPU',args:{...asstPick(s,asstGpu),...(s.launch[s.kernel]?{launch:s.launch[s.kernel]}:{}),...(Object.keys(lim).length?{limits:lim}:{})}};
  }
  if(tab==='ana') return {kind:'ana',name:'analog design',args:{...(asstAna().some(([b])=>b===anaTask)?{block:anaTask}:{}),...Object.fromEntries(asstAna().map(([b,ks])=>[b,asstPick(anaState[b],ks)])),stages:anaChainList(anaState).join(',')}};
  if(tab==='ic'&&icBlockKind(icState)==='ota') return {kind:'ic',name:'OTA',args:{...(icState.node?{node:icState.node}:{}),ota:structuredClone(icState.ota)}};
  return null;
}
const asstAsks={
  cpu:['What limits the clock and CPI of this core?','Measure its CPI on the dot product program'],
  gpu:['What limits this GPU on its kernel?','Find a GPU with the same throughput at lower power'],
  ana:['Which checks does this design miss, and why?','How could I lower its noise?'],
  ic:['Which limits does this OTA miss, and why?','Size it to meet every limit over 45 corners'],
  '':['Size a SKY130 Miller OTA for 60 dB, 40 MHz, 60 deg, 2 pF, under 450 uW','What is the impedance of a 0.3 mm trace 0.2 mm above its plane, er 4.4?']
};
// Enough Markdown for a chat answer. Everything is escaped first, and the machine-readable block is left out.
function asstText(md){
  const inline=s=>esc(s).replace(/`([^`]+)`/g,'<code>$1</code>').replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/(^|[\s(])\*([^\s*][^*]*)\*(?=$|[\s.,;:!?)])/g,'$1<i>$2</i>');
  const out=[]; let table=null, code=null;
  const flush=()=>{ if(table){ out.push('<div class="scroll-x"><table>'+table.map((r,i)=>'<tr>'+r.map(c=>(i?'<td>':'<th>')+inline(c)+(i?'</td>':'</th>')).join('')+'</tr>').join('')+'</table></div>'); table=null; } };
  for(const line of String(md).replace(/```json[\s\S]*?```/gi,'').replace(/[ \t]*\u2014[ \t]*/g,' - ').trim().split('\n')){
    if(/^\s*```/.test(line)){ flush(); if(code){ out.push('<pre>'+esc(code.join('\n'))+'</pre>'); code=null; } else code=[]; continue; }
    if(code){ code.push(line); continue; }
    if(/^\s*\|.*\|\s*$/.test(line)){ const cells=line.trim().slice(1,-1).split('|').map(c=>c.trim()); if(!cells.every(c=>/^:?-+:?$/.test(c))) (table??=[]).push(cells); continue; }
    flush();
    const t=line.trim(), head=/^#{1,6}\s+(.*)/.exec(t), item=/^([-*]|\d+\.)\s+(.*)/.exec(t);
    if(t&&!/^([-*_])\1\1+$/.test(t)) out.push(head?'<h5>'+inline(head[1])+'</h5>':item?'<p class="as-item" data-n="'+(/\d/.test(item[1])?item[1]:'•')+'">'+inline(item[2])+'</p>':'<p>'+inline(t)+'</p>');
  }
  flush(); if(code) out.push('<pre>'+esc(code.join('\n'))+'</pre>');
  return out.join('');
}
const asstShow=v=>v===''?'custom values':typeof v==='boolean'?(v?'on':'off'):typeof v==='number'?String(+v.toPrecision(5)):String(v);
const asstNames={node:'Process',isa:'ISA',stages:'Pipeline stages',forwarding:'Forwarding',bpred:'Branch predictor',targetMhz:'Target clock (MHz)',icacheKb:'I-cache (KB)',dcacheKb:'D-cache (KB)',ways:'Cache ways',lineBytes:'Cache line (bytes)',
  missPenalty:'Miss penalty (cycles)',adder:'Adder',shifter:'Shifter',multiplier:'Multiplier',replacement:'Replacement',cus:'Compute units',lanes:'Lanes per CU',maxWarps:'Warps per CU',regKb:'Registers per CU (KB)',smemKb:'Shared memory per CU (KB)',
  l2Kb:'L2 (KB)',mem:'Memory',channels:'Channels',fmaDepth:'FMA stages',matrix:'Matrix units',kernel:'Kernel',policy:'Scheduler',topo:'Topology',w1:'W1 (µm)',l1:'L1 (µm)',w2:'W2 (µm)',l2:'L2 (µm)',itail:'Itail (µA)',i2:'I2 (µA)',cc:'Cc (pF)',rz:'Rz (kΩ)'};
// A proposal against the design open now: the changed fields, the checked candidate, or why it cannot be used here.
function asstCandidate(p){
  const live=asstLive(p.kind);
  const changes=Object.keys(p.fields).filter(k=>p.fields[k]!==live[k]);
  if(!changes.length) return {changes};
  try{
    if(p.kind==='ana'){ const cand=structuredClone(anaState); asstSet('ana',p.fields,cand); return {changes,cand}; }
    if(p.kind==='ic'){
      if(icBlockKind(icState)!=='ota') return {changes,blocked:'Open an OTA on the IC page to use these sizes.'};
      if((p.node||'')!==(icState.node||'')) return {changes,blocked:'Sized for '+(p.node?icNodePresets[p.node]?.name||p.node:'the generic example process')+', and the open design uses '+(icNodePresets[icState.node]?.name||'the generic example process')+'.'};
      const cand=icValidate({...structuredClone(icState),ota:{...icState.ota,...p.fields}});
      return {changes,cand,note:p.load!==undefined&&p.load!==icState.ota.cl?'Sized for a '+p.load+' pF load. The open design drives '+icState.ota.cl+' pF.':''};
    }
    return {changes,cand:p.kind==='cpu'?cpuValidateState({...structuredClone(cpuState),...p.fields}):gpuValidateState({...structuredClone(gpuState),...p.fields})};
  }catch(e){ return {changes,blocked:e.message}; }
}
// Before and after, from the page's own models with the user's own limits and conditions.
function asstCompare(p,cand){
  if(p.kind==='ic'){
    const rows=s=>[...icMarginRows(s,icCheckAll(s)),...icOffsetNoiseRows(s).map(r=>[r.limit+(r.corner==='nominal'?' (nominal)':''),r.target,r.nominal,r.worst])], a=rows(icState), b=rows(cand);
    return [['Worst of 45 corners','Limit','Now','After'],...b.map((r,i)=>[r[0],r[1],a[i]?.[3]??'-',r[3]])];
  }
  if(p.kind==='ana'){
    const a=anaVerificationChecks(anaState), b=anaVerificationChecks(cand), say=c=>c.val+(c.st==='pass'?'':c.st==='unverified'?' (not verified)':' (misses)');
    const rows=b.map((c,i)=>[c.name,c.tgt,say(a[i]),say(c)]).filter((r,i)=>r[2]!==r[3]||a[i].tgt!==b[i].tgt);
    const ta=anaEvaluateTia(anaState).rmsOutUv, tb=anaEvaluateTia(cand).rmsOutUv;
    if(ta!==tb) rows.push(['TIA Output Noise','-',icFmt(ta)+' µVrms',icFmt(tb)+' µVrms']);
    return rows.length?[['Check','Limit','Now','After'],...rows]:[['No check on the dashboard changes.']];
  }
  if(p.kind==='cpu'){
    const f=s=>{ const e=cpuEvaluate(s); return [e.fmaxMhz.toFixed(1),e.cpi.toFixed(2),e.totalMw.toFixed(2),e.totalAreaMm2.toFixed(3)]; }, a=f(cpuState), b=f(cand);
    return [['','Now','After'],...['Highest clock (MHz)','CPI, estimate','Power (mW), estimate','Area (mm²)'].map((n,i)=>[n,a[i],b[i]])];
  }
  const f=s=>{ const e=gpuResult(s), m=gpuMeasure(s); return [e.fmaxMhz,m.warps?m.gflops:0,e.powerW,e.areaMm2].map(x=>Number.isFinite(x)?String(+x.toPrecision(3)):'-'); }, a=f(gpuState), b=f(cand);
  return [['','Now','After'],...['Highest clock (MHz)','Throughput (GFLOP/s), measured','Power (W), estimate','Area (mm²), estimate'].map((n,i)=>[n,a[i],b[i]])];
}
const asstTable=rows=>'<div class="scroll-x"><table>'+rows.map((r,i)=>'<tr>'+r.map(c=>(i?'<td>':'<th>')+esc(c)+(i?'</td>':'</th>')).join('')+'</tr>').join('')+'</table></div>';
function asstProposal(p,id){
  const live=asstLive(p.kind);
  if(p.applied){
    const undo=asst.last?.p===p&&Object.keys(p.fields).every(k=>live[k]===p.fields[k]);   // not over later edits
    return '<div class="as-card"><b>'+esc(p.label)+'</b><p class="as-ok">Applied to the open design.</p>'+(undo?'<button type="button" data-as-undo>Undo</button>':'')+'</div>';
  }
  const c=asstCandidate(p);
  if(!c.changes.length) return '';
  const body=!p.open?'':asstTable([['Setting','Now','Proposed'],...c.changes.map(k=>[p.names?.[k]||asstNames[k]||k,asstShow(live[k]),asstShow(p.fields[k])])])+
    (c.blocked?'<p class="as-warn">'+esc(c.blocked)+'</p>':asstTable(asstCompare(p,c.cand))+(c.note?'<p class="as-warn">'+esc(c.note)+'</p>':'')+
      '<div class="as-actions"><button type="button" class="as-main" data-as-apply="'+id+'">Apply to open '+{ic:'OTA',cpu:'core',gpu:'GPU',ana:'design'}[p.kind]+'</button></div>');
  return '<div class="as-card"><div class="as-card-head"><b>'+esc(p.label)+'</b><button type="button" data-as-preview="'+id+'" aria-expanded="'+!!p.open+'">'+(p.open?'Hide':'Preview '+c.changes.length+(c.changes.length===1?' change':' changes'))+'</button></div>'+body+'</div>';
}
function asstTurn(t,i){
  const steps=t.steps.map(x=>'<li data-ok="'+(x.ok??'')+'"><b>'+esc(x.tool.replace(/_/g,' '))+'</b> '+(x.ok===undefined?(t.done?'stopped':'running…'):x.ok?'<span>'+esc(x.evidence)+'</span>':'<span class="as-warn">'+esc(x.error)+'</span>')+'</li>').join('');
  return '<article><p class="as-q">'+esc(t.q)+'</p>'+(steps?'<ol class="as-steps">'+steps+'</ol>':'')+
    (t.reply?'<div class="as-a">'+asstText(t.reply)+'</div>':t.error?'<p class="as-warn" role="alert">'+esc(t.error)+'</p>':'<p class="as-wait">'+(steps?'Working on the answer…':'Waiting for the model…')+'</p>')+
    t.proposals.map((p,j)=>asstProposal(p,i+'.'+j)).join('')+'</article>';
}
function asstPaint(scroll){
  const box=ui('assistant');
  if(!box||box.hidden) return;
  const d=asstDesign(), log=box.querySelector('.as-log'), focus=document.activeElement?.closest?.('#assistant [data-as-preview]')?.dataset.asPreview;
  box.querySelector('.as-context').textContent=d?'Working on the open '+d.name+'. Nothing changes until you apply it.':'No design is open on this page, so questions stand on their own.';
  log.innerHTML=asst.log.length?asst.log.map(asstTurn).join(''):'<p class="u-mut">Ask in plain words. The model on this computer answers with the workbench tools, and each step says whether its numbers are estimated, simulated or synthesized.</p><div class="as-asks">'+
    asstAsks[d?.kind||''].map(q=>'<button type="button" data-as-ask>'+esc(q)+'</button>').join('')+'</div>';
  if(focus) log.querySelector('[data-as-preview="'+focus+'"]')?.focus();
  ui('asSend').textContent=asst.busy?'Stop':'Ask';
  ui('asClear').hidden=!asst.log.length||!!asst.busy;
  ui('asModel').textContent=asst.note;
  if(scroll) log.scrollTop=log.scrollHeight;
}
// Puts a part of the conversation at the top of the panel, so a long answer is read from its start.
function asstShowTop(sel){
  const log=document.querySelector('#assistant .as-log'), el=[...log.querySelectorAll(sel)].at(-1);
  if(el) log.scrollTop+=el.getBoundingClientRect().top-log.getBoundingClientRect().top;
}
async function asstCheck(){
  asst.note='Checking…'; asstPaint();
  try{
    const r=await (await fetch('http://127.0.0.1:8765/assistant-model',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url:asst.url,key:asst.key})})).json();
    asst.model=r.model||''; asst.note=r.model?'Ready: '+r.model:r.error==='Not found'?'This bridge is older than the assistant. Restart it.':r.error;
  }catch{ asst.model=''; asst.note='The bridge is not running. Start it with: '+wbStart; }
  asstPaint();
}
async function asstAsk(q){
  q=q.trim();
  if(!q||asst.busy) return;
  const history=asst.log.filter(t=>t.reply).flatMap(t=>[{role:'user',content:t.q},{role:'assistant',content:t.reply}]);
  const t={q,steps:[],proposals:[],reply:'',error:'',done:false}, ctl=new AbortController(), d=asstDesign();
  asst.log.push(t); asst.busy=ctl; ui('asInput').value=''; asstPaint(true);
  const take=e=>{
    if(e.type==='call') t.steps.push({tool:e.tool});
    else if(e.type==='result'){
      let s=t.steps.findLast(s=>s.tool===e.tool&&s.ok===undefined);
      if(!s) t.steps.push(s={tool:e.tool});
      Object.assign(s,{ok:e.ok,error:e.error,evidence:e.evidence});
      // A later evaluation replaces an earlier one, so trying five variants leaves one card.
      for(const p of e.proposals||[]){ const i=t.proposals.findIndex(x=>(x.slot||x.label)===(p.slot||p.label)); if(i<0) t.proposals.push(p); else t.proposals[i]=p; }
    }
    else if(e.type==='done'){ t.reply=e.reply; asst.note='Ready: '+e.model; }
    else if(e.type==='error') t.error=e.message;
  };
  try{
    const res=await fetch('http://127.0.0.1:8765/assistant',{method:'POST',signal:ctl.signal,headers:{'Content-Type':'application/json'},
      body:JSON.stringify({prompt:q,history,url:asst.url,key:asst.key,effort:asst.effort,...(d?{design:{kind:d.kind,args:d.args}}:{})})});
    if(!res.ok){ const e=(await res.json()).error; throw Error(e==='Not found'?'This bridge is older than the assistant. Restart it: '+wbStart:e); }
    const dec=new TextDecoder(); let rest='';
    for(const rd=res.body.getReader();;){
      const {done,value}=await rd.read();
      rest+=done?dec.decode():dec.decode(value,{stream:true});
      const lines=rest.split('\n'); rest=lines.pop();
      for(const l of lines) if(l.trim()) take(JSON.parse(l));
      if(done) break;
      asstPaint(true);
    }
    if(!t.reply&&!t.error) t.error='The assistant ended without an answer.';
  }catch(e){ t.error=e.name==='AbortError'?'Stopped.':e instanceof TypeError?'The bridge is not running. Start it with: '+wbStart:e.message; }
  t.done=true; asst.busy=null; asstPaint(true); asstShowTop('article');
}
function asstRedraw(kind){
  if(kind==='ic'){ icSaveStorage(); renderIC(); }
  else if(kind==='cpu'){ cpuSimObj=null; cpuSaveState(); renderCpu(); }
  else if(kind==='ana'){ anaSaveStorage(); renderAna(); }
  else { gpuSaveState(); renderGpu(); }
}
function asstApply(p){
  const c=asstCandidate(p);
  if(!c.cand){ asstPaint(); return; }
  asst.last={p,was:asstPick(asstLive(p.kind),Object.keys(p.fields))};
  asstSet(p.kind,p.fields); p.applied=true; p.open=false;
  asstRedraw(p.kind); asstPaint();
}
function asstUndo(){
  const {p,was}=asst.last;
  asstSet(p.kind,was);
  p.applied=false; asst.last=null; asstRedraw(p.kind); asstPaint();
}
function asstOpen(on,q){
  const box=ui('assistant');
  box.hidden=!on; document.body.classList.toggle('as-open',on); ui('assistantBtn').setAttribute('aria-expanded',on);
  if(on){ asstPaint(true); if(q) ui('asInput').value=q; ui('asInput').focus(); } else ui('assistantBtn').focus();
}
function asstInit(){
  const box=ui('assistant');
  box.innerHTML='<header><h2>Assistant</h2><button type="button" id="asClear" hidden>Clear</button><button type="button" id="asClose" aria-label="Close the assistant">✕</button></header>'+
    '<p class="as-context"></p><div class="as-log" tabindex="0" role="log" aria-label="Questions and answers"></div>'+
    '<form><textarea id="asInput" rows="2" aria-label="Question for the assistant" placeholder="Ask about this design"></textarea><button id="asSend" class="as-main">Ask</button></form>'+
    '<details class="as-set"><summary>Model on this computer</summary><label>Server address<input id="asUrl" aria-label="Model server address" type="url" spellcheck="false"></label>'+
    '<div class="as-row"><label>Reasoning<select id="asEffort" aria-label="Reasoning effort"><option>low</option><option>high</option><option>xhigh</option></select></label><label>API key (optional, not saved)<input id="asKey" aria-label="API key, optional and not saved" type="password" autocomplete="off"></label></div>'+
    '<div class="as-actions"><button type="button" id="asCheck">Check</button></div></details><p id="asModel" role="status"></p>';
  ui('asUrl').value=asst.url;
  ui('asUrl').onchange=e=>{ asst.url=e.target.value.trim(); };
  ui('asKey').onchange=e=>{ asst.key=e.target.value; };
  ui('asEffort').onchange=e=>{ asst.effort=e.target.value; };
  ui('asCheck').onclick=asstCheck; ui('asClose').onclick=()=>asstOpen(false);
  ui('asClear').onclick=()=>{ asst.log=[]; asst.last=null; asstPaint(); ui('asInput').focus(); };
  ui('assistantBtn').onclick=()=>asstOpen(box.hidden);
  box.querySelector('form').onsubmit=e=>{ e.preventDefault(); if(asst.busy) asst.busy.abort(); else asstAsk(ui('asInput').value); };
  ui('asInput').onkeydown=e=>{ if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); if(!asst.busy) asstAsk(e.target.value); } };
  box.addEventListener('keydown',e=>{ if(e.key==='Escape'){ e.stopPropagation(); asstOpen(false); } });
  box.addEventListener('click',e=>{
    const b=e.target.closest('button'), at=id=>{ const [i,j]=id.split('.'); return asst.log[i].proposals[j]; };
    if(!b) return;
    if(b.dataset.asAsk!==undefined) asstAsk(b.textContent);
    else if(b.dataset.asPreview){ const p=at(b.dataset.asPreview); p.open=!p.open; asstPaint(); if(p.open) asstShowTop('.as-card:has([data-as-preview="'+b.dataset.asPreview+'"])'); }
    else if(b.dataset.asApply) asstApply(at(b.dataset.asApply));
    else if(b.dataset.asUndo!==undefined) asstUndo();
  });
}
