/* IC design flow: the frame every stage shares. Stage tabs, spec strip, spec page, and the
   Problems / Results / History panel. Checks come from icCheckAll, so no view can disagree. */

// Simulated values that match the current design, by spec key. Imported runs are OTA decks.
function icSimValues(s){
  const run=icBlockKind(s)==='ota'?icCurrentResults(s):null, out={};
  if(!run) return out;
  const tr=run.stb||run.trace;
  if(tr?.log&&tr.head.includes('gain_db')){
    out.gainDb=[tr.rows[0][tr.head.indexOf('gain_db')],'TT'];
    if(tr.unity) out.gbwMhz=[tr.unity/1e6,'TT'];
    if(tr.pm!=null) out.pmDeg=[tr.pm,'TT'];
  }
  if(run.power!=null) out.powerUw=[run.power,'TT'];
  if(run.swing!=null) out.swingV=[run.swing,'TT'];
  if(run.cm!=null) out.cmV=[run.cm,'TT'];
  // run.noise is left out: the Level 1 models it comes from have no flicker noise, so it would flatter the design.
  if(Array.isArray(run.pvt)&&(run.pvtFp??icPvtFingerprint(run.pvt))===icFingerprint(s)){
    const {completed,expected,unexpected,duplicates}=icPvtCoverage(s,run.pvt);
    if(completed===expected&&!unexpected&&!duplicates){
      for(const [k,[key]] of Object.entries(icPvtMetrics)) out[key]=[icPvtWorst(run.pvt,k)[k],'PVT'];
    }
  }
  return out;
}
function icLimitOf(s,key){
  return icOtaLimits[key]?icSavedOta(s)[icOtaLimits[key][3]]:icLimits(s)[key];
}
function icWithEvidence(s,checks){
  const sim=icSimValues(s);
  return checks.map(c=>{
    const hit=sim[c.key];
    if(!hit||!Number.isFinite(hit[0])) return c;
    return {...c,sim:{value:hit[0],scope:hit[1],margin:c.dir*(hit[0]-icLimitOf(s,c.key))}};
  });
}
const icStageOf=task=>icNavGroups.find(g=>g.tasks.includes(task));
const icStageLast={};

function icBindFrame(v){
  const stage=icStageOf(icTask);
  icStageLast[stage.group]=icTask;
  v.querySelectorAll('[data-ic-stage]').forEach(b=>b.onclick=()=>{
    const to=icNavGroups.find(g=>g.group===b.dataset.icStage);
    icGoto(icStageLast[to.group]||to.tasks[0]);
    document.querySelector('[data-ic-stage="'+to.group+'"]').focus({preventScroll:true});
  });
  v.querySelectorAll('[data-ic-to]').forEach(b=>b.onclick=()=>icGoto(b.dataset.icTo));
  if(ui('icRunNow')) ui('icRunNow').onclick=()=>{ icGoto('ota'); ui('icSimOta').click(); ui('icDeskStatus').scrollIntoView({block:'center'}); };
  if(ui('icReport')) ui('icReport').onclick=()=>downloadText((icState.meta.name||'ic-block').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-signoff.md',icSignoffReportMd(icState),'text/markdown');
  icRefreshFrame();
  const bar=v.querySelector('.ic-stages'),tab=bar.querySelector('[aria-current]');
  bar.scrollLeft=tab.offsetLeft-bar.offsetLeft-(bar.clientWidth-tab.offsetWidth)/2;
}
// The process the numbers come from: a node preset, an imported kit or custom routing. Null means generic example devices.
function icProcessName(s){ return icNodePresets[s.node]?.name.split(' (')[0]||s.kit?.name||(s.profile==='custom'?s.custom?.name||'Custom':null); }
// Runs after every save, so the header, strip and panel follow edits made on any page.
function icRefreshFrame(){
  if(state.tab!=='ic'||!ui('icContext')) return;
  const s=icState,v=s.values;
  ui('icBlockTitle').textContent=s.meta.name;
  const model={sq:'Square-law',ekv:'EKV',lut:'gm/ID table'}[s.deviceModel],proc=icProcessName(s),stage=icStageOf(icTask).group;
  ui('icContext').textContent=[s.meta.rev,icBlocks[icBlockKind(s)].label,proc||'No process',icFmt(v.vdd)+' V · '+icFmt(v.temp)+' °C',model].join(' · ');
  // Until a process is picked every number comes from generic example devices, so say so once, above the page.
  const note=ui('icProcNote');
  if(proc||stage==='Specs'||stage==='Reference') note.replaceChildren();
  else{
    note.innerHTML='<div class="ic-proc-note" role="note"><span><b>No process chosen</b> - estimates use generic example devices ('+model.toLowerCase().replace('gm/id','gm/ID')+' model).</span><button type="button" data-proc-pick>Choose a process →</button></div>';
    note.querySelector('[data-proc-pick]').onclick=()=>{ icGoto('specs'); ui('icSpecNode').focus(); };
  }
  const strip=ui('icStrip');
  // Specs lists the same rows in full, and the schematic draws larger cards of its own.
  // Elsewhere one line counts the results and opens the chips. Each chip shows the worst value,
  // then its margin to the limit, so a margin is never read as the value.
  if(stage==='Overview'||stage==='Specs'||stage==='Reference'||icTask==='schematics') strip.replaceChildren();
  else{
    const rows=icWithEvidence(s,icCheckAll(s).checks).filter(c=>c.key);
    const status=c=>schSimulated(c)?c.sim.margin<0?'fail':'pass':c.status;
    const count=k=>rows.filter(c=>status(c)===k).length;
    const sum=[['fail','fail'],['warn','marginal'],['pass','pass']].filter(([k])=>count(k)).map(([k,l])=>'<span data-status="'+k+'">'+count(k)+' '+l+'</span>').join(' · ');
    strip.innerHTML='<button type="button" class="ic-strip-sum" aria-expanded="'+icStripOpen+'" aria-controls="icStripChips" title="'+(icStripOpen?'Hide':'Show')+' each spec\'s worst value and margin">'+
      '<b>Specs</b> '+sum+'<span class="ic-strip-caret" aria-hidden="true">▾</span></button>'+
      '<div class="ic-strip" id="icStripChips" role="group" aria-label="Spec margins"'+(icStripOpen?'':' hidden')+'>'+rows.map((c,i)=>
      '<button type="button" data-ic-spec="'+i+'" data-status="'+status(c)+'" title="'+esc((schSimulated(c)?'Simulated '+icFmt(c.sim.value)+' '+c.unit+', estimated ':'Estimated ')+c.calc+' vs '+c.target+' at '+c.corner)+'"><small>'+esc(c.name.replace(/^OTA (.)/,(_,a)=>a.toUpperCase()))+
      '</small><b>'+esc(schSimulated(c)?icFmt(c.sim.value)+(c.unit==='°'?'':' ')+c.unit:c.calc)+'</b><small>'+schMargin(schSimulated(c)?{...c,margin:c.sim.margin}:c)+' margin</small>'+schBadge(c)+'</button>').join('')+'</div>'+
      (icBlockKind(s)!=='ota'&&['corners','noise','ota','spice'].includes(icTask)?'<p class="sch-limit-note">This page works on the OTA model. The '+esc(icBlocks[icBlockKind(s)].label)+' limits above are already judged across every corner.</p>':'');
    strip.querySelector('.ic-strip-sum').onclick=()=>{ icStripOpen=!icStripOpen; icRefreshFrame(); ui('icStrip').querySelector('.ic-strip-sum').focus({preventScroll:true}); };
    strip.querySelectorAll('[data-ic-spec]').forEach(b=>b.onclick=()=>{
      icSpecPick=rows[+b.dataset.icSpec].key; icSelDev=''; icGoto('schematics');
    });
  }
  icDrawDock(s);
}

// What each stage still needs before the next one can rely on it. These are warnings, never locks:
// every stage stays open, and an item can be accepted with a reason that expires when the design changes.
const icFlow=['Specs','Design','Simulate','Verify','Physical','Review'];
function icActiveProject(){ return icProjects.find(p=>p.id===icActiveProjId); }
function icGateKey(s){
  return icHash([icBlockKind(s),s.node,s.deviceModel,s.ekv,s.lut,s.curves,s.kit,s.profile,s.custom,s.layer,s.ota,s.ldo,s.pll,icLimits(s),s.values,s.corners,s.em]);
}
function icLimitsKey(s){
  const c=s.corners,o=icSavedOta(s);
  return icHash([icBlockKind(s),Object.values(icOtaLimits).map(d=>o[d[3]]),icLimits(s),s.node||'',s.values.vdd,c.vddTol,c.tMin,c.tMax]);
}
function icGates(s){
  const kind=icBlockKind(s),checks=icWithEvidence(s,icCheckAll(s).checks),keyed=checks.filter(c=>c.key),p=icActiveProject();
  const sim=icSimValues(s),corner=sim.gainDb?.[1]==='PVT',key=icGateKey(s);
  const gates=Object.fromEntries(icFlow.map(k=>[k,[]]));
  const add=(stage,id,text,ok,detail,task,spec='')=>gates[stage].push({id,text,ok:!!ok,detail:ok&&!/^(Estimated|\d)/.test(detail)?'':detail,task,spec});   // advice is for open items
  add('Specs','process','Process chosen',!!icProcessName(s),'Pick a process so limits, supply and device models agree.','specs');
  add('Specs','limits','Limits confirmed',p?.limitsKey===icLimitsKey(s),p?.limitsKey?'A limit or condition changed since it was confirmed.':'The starting limits are placeholders. Check them against your block requirements.','specs');
  const misses=keyed.filter(c=>c.status==='fail');
  if(!misses.length) add('Design','specs','Every estimated spec met at its worst case',true,keyed.length+' specs','schematics');
  for(const c of misses) add('Design',c.key,c.name+' meets its limit',false,'Estimated '+c.calc+' vs '+c.target+'. '+c.hint+'.','schematics',c.key);
  const stale=icEvidence(s)&&!icCurrentResults(s);
  if(kind==='ota'){
    add('Simulate','nominal','Simulation matches this design',Object.keys(sim).length,stale?'The design changed after the last simulation.':'Run ngspice from the OTA Designer, or import a log.','ota');
    for(const c of keyed) if(c.sim?.scope==='TT'&&c.sim.margin<0) add('Simulate','sim-'+c.key,c.name+' meets its limit in simulation',false,'Simulated '+icFmt(c.sim.value)+' '+c.unit+' vs '+c.target+'.','schematics',c.key);
    add('Verify','corners','Gain, bandwidth, phase margin and power simulated at every corner',corner,corner?'Estimated only: offset, noise and headroom.':stale?'The design changed after the last sweep.':'Export the PVT deck, run it, then import the log.',corner?'results':'spice');
    for(const c of keyed) if(c.sim?.scope==='PVT'&&c.sim.margin<0) add('Verify','pvt-'+c.key,c.name+' meets its limit at every corner',false,'Simulated worst '+icFmt(c.sim.value)+' '+c.unit+' vs '+c.target+'.','schematics',c.key);
    add('Physical','parasitics','Layout parasitics included',s.ota.parasitics,'Switch on "Include layout parasitics" in the OTA Designer.','ota');
  } else {
    const own='There is no built-in testbench for this block. Simulate it in your own tools, then accept this item with a note.';
    add('Simulate','nominal','Nominal simulation',false,own,'spice');
    add('Verify','corners','Corner simulation',false,own,'spice');
  }
  for(const c of checks.filter(c=>!c.key)) add('Physical',c.task+'-'+(/^STA/.test(c.name)?'sta':'em'),c.name+' within limits',c.status!=='fail','Estimated '+c.calc+' vs '+c.target+(c.status==='pass'?'':'. '+c.hint),'em');
  for(const [stage,items] of Object.entries(gates)) for(const it of items){
    const note=p?.accepted?.[stage+'.'+it.id];
    it.stage=stage;
    it.state=it.ok?'met':note?.key===key?'accepted':'open';
    if(!it.ok&&note) it.note=String(note.note), it.expired=note.key!==key;
  }
  const open=icFlow.reduce((n,k)=>n+gates[k].filter(i=>i.state==='open').length,0);
  gates.Review.push({id:'all',stage:'Review',text:'Every earlier stage settled',ok:!open,state:open?'open':'met',detail:open?open+' open '+(open===1?'item':'items')+' listed in the review.':'',task:'review',fixed:true});
  return gates;
}
// The review list every workbench uses: each item is met, accepted with a reason, or open with the buttons
// actions(item) returns. key(item) names it in data-gate.
function gateListHtml(items,key,actions){
  return '<ul class="ic-gate">'+items.map(i=>'<li data-state="'+i.state+'" data-gate="'+key(i)+'"><b>'+{met:'✓ Met',accepted:'✓ Accepted',open:'! Open'}[i.state]+'</b><span>'+esc(i.text)+
    (i.detail?'<small>'+esc(i.detail)+'</small>':'')+(i.note!=null?'<small>'+(i.expired?'Earlier acceptance expired because the design changed: ':'Reason: ')+esc(i.note)+'</small>':'')+'</span>'+
    (i.state==='open'?actions(i):'')+(i.state==='accepted'?'<button type="button" data-undo>Withdraw</button>':'')+'</li>').join('')+'</ul>';
}
// Asks for the reason under an Accept button and hands it to save.
function gateAcceptForm(button,text,save){
  const form=document.createElement('form');
  form.innerHTML='<input required maxlength="200" aria-label="Reason for accepting: '+esc(text)+'" placeholder="Why is this acceptable?"><button>Accept</button>';
  button.closest('li').append(form); button.hidden=true; form.firstChild.focus();
  form.onsubmit=e=>{
    e.preventDefault();
    const note=form.firstChild.value.replace(/[<>"]/g,'').trim();
    if(note) save(note);
  };
}
function icGateList(items){
  return gateListHtml(items,i=>i.stage+'.'+i.id,i=>(i.id==='limits'?'<button type="button" data-confirm>Confirm limits</button>':'')+
    '<button type="button" data-go>'+(i.fixed?'Open review →':'Fix →')+'</button>'+(i.fixed||i.id==='limits'?'':'<button type="button" data-accept>Accept…</button>'));
}
function icBindGates(root,s,items,redraw){
  const find=el=>items.find(i=>i.stage+'.'+i.id===el.closest('[data-gate]').dataset.gate);
  const save=(id,value)=>{
    const p=icActiveProject(); p.accepted={...p.accepted};
    if(value) p.accepted[id]=value; else delete p.accepted[id];
    icSaveStorage(); redraw();
  };
  root.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>{ const i=find(b); if(i.spec){ icSpecPick=i.spec; icSelDev=''; } icGoto(i.task); });
  root.querySelectorAll('[data-confirm]').forEach(b=>b.onclick=()=>{ icConfirmLimits(s); redraw(); });
  root.querySelectorAll('[data-undo]').forEach(b=>b.onclick=()=>save(b.closest('[data-gate]').dataset.gate));
  root.querySelectorAll('[data-accept]').forEach(b=>b.onclick=()=>{
    const i=find(b);
    gateAcceptForm(b,i.text,note=>save(i.stage+'.'+i.id,{note,key:icGateKey(s),at:new Date().toISOString()}));
  });
}
function icConfirmLimits(s){ const p=icActiveProject(); if(p){ p.limitsKey=icLimitsKey(s); icSaveStorage(); } }
function icMarkStages(gates){
  for(const stage of icFlow){
    const tab=document.querySelector('[data-ic-stage="'+stage+'"]'),mark=tab?.querySelector('[data-mark]');
    if(!mark) continue;
    const open=gates[stage].filter(i=>i.state==='open').length,accepted=gates[stage].some(i=>i.state==='accepted');
    mark.textContent=open?stage==='Review'?'':String(open):'✓';
    mark.toggleAttribute('data-open',!!open);
    tab.title=open?stage==='Review'?'Open items remain in earlier stages':open+' open '+(open===1?'item':'items'):accepted?'Settled, with accepted items':'Nothing open';
    tab.setAttribute('aria-label',stage+', '+tab.title.toLowerCase());
  }
}
function icReviewMd(s,gates){
  const cell=x=>String(x??'').replace(/\|/g,'/').replace(/[\r\n]+/g,' '),p=icActiveProject();
  return ['# Block review: '+cell(s.meta.name)+' ('+cell(s.meta.rev)+')','',
    '- Block: '+icBlocks[icBlockKind(s)].label,'- Process: '+cell(icNodePresets[s.node]?.name||icProfile(s).name),
    '- Conditions: '+s.values.vdd+' V ±'+s.corners.vddTol+'%, '+s.corners.tMin+' to '+s.corners.tMax+' °C','- Design fingerprint: '+icGateKey(s),'- Written: '+new Date().toISOString(),'',
    '## Stages','','| Stage | Item | State | Detail or reason |','|---|---|---|---|',
    ...icFlow.slice(0,-1).flatMap(k=>gates[k].map(i=>'| '+k+' | '+cell(i.text)+' | '+{met:'Met',accepted:'Accepted',open:'OPEN'}[i.state]+' | '+cell(i.state==='accepted'?i.note+' ('+String(p.accepted[k+'.'+i.id].at).slice(0,10)+')':i.state==='open'?i.detail:'')+' |')),'',
    '## Specs','','| Spec | Limit | Worst estimate | Simulated | Condition |','|---|---|---|---|---|',
    ...icWithEvidence(s,icCheckAll(s).checks).map(c=>'| '+[c.name,c.target,c.calc,c.sim?icFmt(c.sim.value)+' '+c.unit+' ('+c.sim.scope+')':'none',c.corner].map(cell).join(' | ')+' |'),'',
    'Estimates come from analytical models. They do not replace foundry-model simulation, DRC, LVS or extraction.',''].join('\n');
}
function renderIcReview(box,s){
  const gates=icGates(s),items=icFlow.slice(0,-1).flatMap(k=>gates[k]),count=k=>items.filter(i=>i.state===k).length,open=count('open');
  box.innerHTML='<section class="ic-box ic-review"><div class="ic-title"><h3>Sign-off review</h3><button type="button" data-review-md>Review summary (.md) ↓</button></div>'+
    '<p role="status">'+(open?'<b>'+open+' open</b> · ':'<b>Nothing open</b> · ')+count('accepted')+' accepted with a reason · '+count('met')+' met</p>'+
    icFlow.slice(0,-1).map(k=>'<h4>'+k+'</h4>'+icGateList(gates[k])).join('')+
    '<p class="sch-limit-note">This reviews the block inside the workbench. Foundry-model simulation, DRC, LVS and extraction still happen in your own tools.</p></section>';
  icBindGates(box,s,items,()=>renderIcReview(box,s));
  box.querySelector('[data-review-md]').onclick=()=>downloadText((s.meta.name||'ic-block').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-review.md',icReviewMd(s,gates),'text/markdown');
}

// Problems / Checklist / Results / History
let icDockTab='problems';
function icDrawDock(s){
  const host=ui('icDock');
  if(!host) return;
  if(icStageOf(icTask).group==='Reference'){ host.hidden=true; icMarkStages(icGates(s)); return; }
  const checks=icWithEvidence(s,icCheckAll(s).checks);
  // A marginal estimate is settled once every corner passes in simulation.
  const bad=c=>c.sim?.margin<0||(c.status!=='pass'&&!(c.status==='warn'&&schSimulated(c))), rank=c=>c.sim?.margin<0?-1:STATUS_RANK[c.status];
  const problems=checks.filter(bad).sort((a,b)=>rank(a)-rank(b)), history=icHistory();
  // Overview is not a stage of the flow: it has no checklist of its own, and its next step is Specs.
  const gates=icGates(s),stage=icStageOf(icTask).group,next=icFlow[icFlow.indexOf(stage)+1],open=(gates[stage]||[]).filter(i=>i.state==='open').length;
  icMarkStages(gates);
  const tabs={problems:'Problems ('+problems.length+')',...gates[stage]&&{checklist:'Stage checklist ('+open+' open)'},results:'Results',history:'History ('+history.length+')'};
  if(!tabs[icDockTab]) icDockTab='problems';
  host.className='ic-dock';
  host.innerHTML='<div class="ic-dock-tabs" role="tablist" aria-label="Design panel">'+Object.entries(tabs).map(([k,label])=>
    '<button type="button" role="tab" data-ic-dock="'+k+'" aria-selected="'+(k===icDockTab)+'">'+label+'</button>').join('')+
    (next?'<button type="button" class="ic-next" data-ic-next title="'+(open?open+' open '+(open===1?'item':'items')+' in this stage. You can still continue.':'')+'">Next: '+next+' →</button>':'')+'</div><div role="tabpanel"></div>';
  const body=host.lastElementChild;
  if(next) host.querySelector('[data-ic-next]').onclick=()=>document.querySelector('[data-ic-stage="'+next+'"]').click();
  host.querySelectorAll('[data-ic-dock]').forEach(b=>b.onclick=()=>{
    icDockTab=b.dataset.icDock; icDrawDock(s); ui('icDock').querySelector('[data-ic-dock="'+icDockTab+'"]').focus({preventScroll:true});
  });
  if(icDockTab==='problems'){ body.innerHTML=schProblems(problems); schBindProblems(body,'ic',problems); }
  else if(icDockTab==='checklist'){
    body.innerHTML=icGateList(gates[stage]);
    icBindGates(body,s,gates[stage],()=>icTask==='review'?renderIcReview(ui('icCustom'),s):icDrawDock(s));
  }
  else if(icDockTab==='results') icDrawResults(body,s,checks);
  else icDrawHistory(body,s,history);
}
function icDrawResults(body,s,checks){
  const run=icEvidence(s),current=icCurrentResults(s),sourced=Object.values(run?.sources||{});
  const unit=c=>(c.unit==='°'?'':' ')+c.unit;
  body.innerHTML='<p>'+(!run?'No simulation recorded. Every value below is an estimate.':!current?'<strong style="color:var(--orange)">Stale: the design changed after the last simulation.</strong> Run it again to compare.':
    'Simulated '+esc(String(run.saved||'').slice(0,16).replace('T',' '))+(sourced.length?' · '+esc(sourced.map(r=>r.stage).filter(Boolean).join(', ')):''))+'</p>'+
    '<div class="scroll-x">'+icTable(['Spec','Limit','Worst estimate','Simulated','Evidence'],checks.filter(c=>c.key).map(c=>[c.name,c.target,c.calc,
      c.sim?icFmt(c.sim.value)+unit(c)+' ('+(c.sim.scope==='PVT'?'worst of all corners':'TT only')+')':'-',{html:schBadge(c)}]))+'</div>'+
    '<div class="ic-actions"><button type="button" data-go="spice">Testbench and netlist →</button><button type="button" data-go="results">Import or review results →</button></div>';
  body.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>icGoto(b.dataset.go));
}

// Named checkpoints of the active block, stored with it and exported with the project file.
const icHistoryMax=12;
function icHistory(){
  const p=icProjects.find(p=>p.id===icActiveProjId);
  return Array.isArray(p?.history)?p.history:[];
}
function icCheckpoint(label){
  const p=icProjects.find(p=>p.id===icActiveProjId);
  if(!p) return false;
  const before=p.history;
  p.history=[{id:crypto.randomUUID(),at:new Date().toISOString(),label:label.replace(/[<>"]/g,'').trim().slice(0,60)||'Checkpoint',rev:icState.meta.rev,
    state:structuredClone(icState)},...icHistory()].slice(0,icHistoryMax);
  if(icSaveStorage()) return true;
  p.history=before;
  return false;
}
// Every field counts, because a restore replaces them all. Long data such as curves is listed by size.
function icDesignDiff(a,b){
  const rows=[], groups=['ota','ldo','pll','limits','values','corners','em','ekv'];
  [a,b]=[a,b].map(x=>icValidate(structuredClone(x)));
  const add=(name,x,y)=>{ if(JSON.stringify(x)!==JSON.stringify(y)) rows.push([name,String(x??'-'),String(y??'-')]); };
  for(const k of ['block','node','deviceModel','profile']) add(k,a[k]||'-',b[k]||'-');
  for(const group of groups)
    for(const k of new Set([...Object.keys(a[group]||{}),...Object.keys(b[group]||{})])) add(group+'.'+k,a[group]?.[k],b[group]?.[k]);
  for(const k of ['name','rev']) add('block '+k,a.meta[k],b.meta[k]);
  const brief=x=>{ const text=typeof x==='string'?x:JSON.stringify(x); return !text||text==='null'?'-':text.length<60?text:Array.isArray(x)?x.length+' entries':x.name||'Edited data'; };
  for(const k of new Set([...Object.keys(a),...Object.keys(b)])){
    if(['version','meta','block','node','deviceModel','profile',...groups].includes(k)||JSON.stringify(a[k])===JSON.stringify(b[k])) continue;
    const x=brief(a[k]),y=brief(b[k]);
    rows.push([k,x,x===y?y+' (changed)':y]);
  }
  return rows;
}
function icDrawHistory(body,s,history){
  body.innerHTML='<form class="ic-actions"><input aria-label="Checkpoint name" maxlength="60" placeholder="e.g. Before raising Rz"><button>Save checkpoint</button></form>'+
    '<p role="status"></p>'+(history.length?'<div class="scroll-x">'+icTable(['Checkpoint','Revision','Saved','Estimated checks',''],history.map((h,i)=>{
      let sum='Cannot be read';
      try{ const r=icCheckAll(icValidate(structuredClone(h.state))).summary; sum=r.pass+' pass, '+r.warn+' marginal, '+r.fail+' fail'; }catch{}
      return [h.label,h.rev,String(h.at).slice(0,16).replace('T',' ')+' UTC',sum,{html:'<button type="button" data-cmp="'+i+'">Compare</button> <button type="button" data-restore="'+i+'">Restore</button> <button type="button" data-drop="'+i+'" aria-label="Delete checkpoint '+esc(h.label)+'">Delete</button>'}];
    }))+'</div><div data-diff></div>':'<p>No checkpoints yet. Save one before a risky change, then compare or restore it. The latest '+icHistoryMax+' are kept.</p>');
  const say=text=>{ ui('icDock').querySelector('[role=status]').textContent=text; };
  body.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const ok=icCheckpoint(e.target.querySelector('input').value);
    say(ok?'Checkpoint saved.':'Not saved. Browser storage is full; delete a checkpoint or export the project first.');
  };
  const read=i=>{ try{ return icValidate(structuredClone(history[i].state)); }catch{ say('This checkpoint is damaged and cannot be opened.'); return null; } };
  body.querySelectorAll('[data-cmp]').forEach(b=>b.onclick=()=>{
    const old=read(+b.dataset.cmp); if(!old) return;
    const a=icCheckAll(old).checks,now=icCheckAll(s).checks,diff=icDesignDiff(old,s);
    body.querySelector('[data-diff]').innerHTML='<h4>'+esc(history[+b.dataset.cmp].label)+' compared with now</h4>'+(diff.length?
      '<div class="scroll-x">'+icTable(['Check','Then','Now'],now.map(c=>{ const was=a.find(x=>x.name===c.name); return [c.name,was?{html:esc(was.calc)+' '+schBadge(was)}:'-',{html:esc(c.calc)+' '+schBadge(c)}]; }))+
      icTable(['Changed value','Then','Now'],diff)+'</div>':'<p>The design has not changed since this checkpoint.</p>');
  });
  body.querySelectorAll('[data-restore]').forEach(b=>b.onclick=()=>{
    const h=history[+b.dataset.restore],old=read(+b.dataset.restore); if(!old) return;
    // The current design is kept first, so a restore can itself be undone.
    if(!icDesignDiff(old,s).length){ say('The design already matches "'+h.label+'".'); return; }
    if(!icCheckpoint('Before restoring '+h.label)){ say('Not restored: browser storage is full, so the current design could not be kept.'); return; }
    old.meta={...old.meta,id:icState.meta.id};
    icState=old; icViews.clear(); icSelDev=icSpecPick=''; icSaveStorage(); renderIC();
    say('Restored "'+h.label+'". The previous design is in this list.');
  });
  body.querySelectorAll('[data-drop]').forEach(b=>b.onclick=()=>{
    const p=icProjects.find(p=>p.id===icActiveProjId);
    p.history=history.filter((_,i)=>i!==+b.dataset.drop); icSaveStorage();
    say('Checkpoint deleted.');
  });
}

// One place for every limit and the conditions it must hold over.
function renderIcSpecs(box,s){
  const kind=icBlockKind(s),checks=icWithEvidence(s,icCheckAll(s).checks);
  const v=s.values,c=s.corners;
  const cond=(id,label,unit,value,min,max,step='any')=>'<label>'+label+' ('+unit+')<input id="'+id+'" type="number" step="'+step+'" min="'+min+'" max="'+max+'" value="'+value+'"></label>';
  box.innerHTML='<section class="ic-box"><div class="ic-title"><h3>Block specification</h3><button type="button" class="primary" data-next>Confirm limits and continue →</button></div>'+
    '<div class="ic-specs-head"><label>Block type<select id="icSpecBlock">'+Object.entries(icBlocks).map(([k,b])=>icOption(k,b.label,kind)).join('')+'</select></label>'+
      (kind==='ota'?'<label>Topology<select id="icSpecTopo">'+[['miller','Two-stage Miller'],['folded','Folded cascode'],['telescopic','Telescopic']].map(([k,l])=>icOption(k,l,s.ota.topo)).join('')+'</select></label>':'')+
      '<label>Process<select id="icSpecNode">'+icOption('',icProcessName(s)?'Custom / current':'None chosen',s.node||'')+Object.entries(icNodePresets).map(([k,n])=>icOption(k,n.name,s.node||'')).join('')+'</select></label>'+
      cond('icSpecVdd','Supply','V',v.vdd,icFields.vdd[3],icFields.vdd[4])+cond('icSpecTol','Supply tolerance','±%',c.vddTol,0,30)+
      cond('icSpecTmin','Coldest','°C',c.tMin,-55,25)+cond('icSpecTmax','Hottest','°C',c.tMax,25,175)+'</div>'+
    '<div class="scroll-x"><table class="pb-table ic-spec-table"><thead><tr><th>Spec</th><th>Limit</th><th class="num">Worst estimate</th><th class="num">Margin</th><th>Limiting condition</th><th class="num">Simulated</th><th>Status</th></tr></thead><tbody>'+
    checks.map((r,i)=>'<tr><td><b>'+esc(r.name)+'</b></td><td>'+(r.key?'<span class="ic-limit">'+(r.dir>0?'≥':'≤')+'<input type="number" step="any" min="0" data-limit="'+r.key+'" aria-label="'+esc(r.name)+' limit in '+esc(r.unit)+'" value="'+icLimitOf(s,r.key)+'"><small>'+esc(r.unit)+'</small></span>':esc(r.target))+'</td>'+
      '<td class="num">'+esc(r.calc)+'</td><td class="num">'+(r.margin==null?'-':schMargin(r))+'</td><td class="u-mut">'+esc(r.corner)+'</td>'+
      '<td class="num">'+(r.sim?icFmt(r.sim.value)+(r.unit==='°'?'':' ')+esc(r.unit)+' · '+r.sim.scope:'-')+'</td><td>'+schBadge(r)+'</td></tr>').join('')+
    '</tbody></table></div><p class="sch-limit-note" role="status" data-spec-note>Worst estimates cover '+icCornerList(s).length+' process, supply and temperature cases'+(kind==='ota'?', except offset and noise, which are nominal':'')+'. Only a full-corner simulation earns a solid pass.</p></section>';
  const note=text=>{ box.querySelector('[data-spec-note]').textContent=text; };
  const redraw=focus=>{ icSaveStorage(); renderIcSpecs(box,s); box.querySelector(focus)?.focus({preventScroll:true}); };
  box.querySelector('[data-next]').onclick=()=>{ icConfirmLimits(s); icGoto('schematics'); };
  box.querySelectorAll('[data-limit]').forEach(el=>el.onchange=()=>{
    const x=el.valueAsNumber,key=el.dataset.limit;
    if(!(x>0)){ el.value=icLimitOf(s,key); note('A limit must be greater than zero. The previous value is kept.'); return; }
    if(icOtaLimits[key]) s.ota[icOtaLimits[key][3]]=x; else s.limits={...s.limits,[key]:x};
    redraw('[data-limit="'+key+'"]');
  });
  ui('icSpecBlock').onchange=e=>{ s.block=e.target.value; icSelDev=icSpecPick=''; icSaveStorage(); renderIC(); ui('icSpecBlock').focus(); };
  if(ui('icSpecTopo')) ui('icSpecTopo').onchange=e=>{ s.ota.topo=e.target.value; icSelDev=''; redraw('#icSpecTopo'); };
  ui('icSpecNode').onchange=e=>{ if(e.target.value) icApplyNode(s,e.target.value); else { s.node=''; s.kit=null; } icSaveStorage(); renderIC(); ui('icSpecNode').focus(); };
  for(const [id,target,key] of [['icSpecVdd',v,'vdd'],['icSpecTol',c,'vddTol'],['icSpecTmin',c,'tMin'],['icSpecTmax',c,'tMax']]) ui(id).onchange=e=>{
    if(!e.target.value||!e.target.validity.valid){ e.target.value=target[key]; note('Enter a value from '+e.target.min+' to '+e.target.max+'. The previous value is kept.'); return; }
    target[key]=e.target.valueAsNumber;
    if(key==='vdd'){ icSaveStorage(); renderIC(); ui(id).focus(); } else redraw('#'+id);
  };
}

// New work starts from the block, not from a menu of tools.
function icNewBlock(kind){
  startDesign('ic');
  icCreateProject(()=>{
    const s=kind==='ota'?icSkyOtaPreset():icDefaults();
    if(kind!=='ota'){ icApplyNode(s,'sky130'); s.profile='sky'; s.deviceModel='ekv'; }
    s.block=kind;
    s.meta={name:'New '+icBlocks[kind].label,rev:'Rev A'};
    return s;
  });
  icGoto('specs');
}
// What the description set and what it could not read, shown on the new block's Overview until it is edited.
const icDescribed=new Map();
const icDescribedKey=s=>JSON.stringify([s.ota,s.values,s.corners,s.limits,s.node,s.block]);
function icDescribedNote(box,s){
  const d=icDescribed.get(s.meta.id);
  if(!d) return;
  if(d.key!==icDescribedKey(s)){ icDescribed.delete(s.meta.id); return; }
  const note=document.createElement('p');
  note.className='ic-described';
  note.innerHTML=(d.unread.length?'<strong>Not understood, so not checked: '+esc(d.unread.join(' · '))+'.</strong> ':'')+
    'Set from your description: '+esc(d.applied.join(' · '))+'. The OTA was sized against these limits at '+d.corners+' corners. '+
    '<button type="button" data-ic-to="specs">Check the limits on Specs →</button>';
  note.querySelector('[data-ic-to]').onclick=()=>icGoto('specs');
  box.prepend(note);
}
// Describe the block, the most direct start: the words become limits, the sizes are searched against them, and
// anything the words held that no check reads is named before any result.
function icStartFromWords(text,status){
  const s=icSkyOtaPreset();
  const {state,applied,unread}=icParseSpecPrompt(text,s);
  if(!applied.some(a=>/[≥≤=]/.test(a))) throw Error('No limit was read from that. Name the specs with numbers and units, for example: SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW.');
  Object.assign(s,state);
  s.meta={...s.meta,name:'Described OTA'};
  status.textContent='Sizing against every corner…';
  s.ota=icOptimize(s).ota;
  startDesign('ic');
  icCreateProject(()=>s);
  icDescribed.set(icState.meta.id,{applied,unread,key:icDescribedKey(icState),corners:icCheckAll(icState).otaCorners.length});
  icGoto('dashboard');
}
function icRenderStart(view,after,inBlock=false){
  const box=document.createElement('section');
  box.className='start-screen';
  box.setAttribute('aria-label','Start a design');
  const notes={ota:'Gain, bandwidth, stability',ldo:'Dropout, stability, PSRR',bgr:'Temperature drift, offset error',pll:'Jitter, lock time',sar:'Settling, noise, linearity'};
  box.innerHTML='<h3>Describe your block</h3><p>Write the specification in words. The limits are set from it, the OTA is sized against all 45 corners, and its overview opens. This runs on this computer.</p>'+
    '<form class="start-describe" data-describe><input required aria-label="Block specification in words" placeholder="SKY130 Miller OTA 60 dB 40 MHz 60 deg 2 pF 400 uW -40 to 125 C">'+
    '<button class="primary">Set limits and size it</button></form><p role="status" data-describe-status></p>'+
    '<h3>Or choose a block</h3><p>It opens on its spec page with editable limits on SKY130, then moves through design, simulation, verification and physical checks.</p>'+
    '<div class="launch-grid start-blocks">'+Object.entries(icBlocks).map(([k,b])=>'<button type="button" data-new="'+k+'"><span>'+b.label+'<small>'+notes[k]+'</small></span></button>').join('')+'</div>'+
    '<h3>Or begin with</h3><div class="launch-grid"><button type="button" data-sized><span>Open the sized SKY130 OTA<small>Meets every limit at 45 corners, some by about 3%</small></span></button>'+
    '<button type="button" data-example><span>'+(inBlock?'Keep this example OTA':'Open the example OTA')+'<small>A Miller OTA with failing specs to fix</small></span></button>'+
    '<button type="button" data-import><span>Import a project<small>Open a saved project file</small></span></button></div>';
  if(inBlock) view.prepend(box); else if(after) after.after(box); else view.append(box);
  box.querySelector('[data-describe]').onsubmit=e=>{
    e.preventDefault();
    const status=box.querySelector('[data-describe-status]'),text=box.querySelector('[data-describe] input').value;
    status.textContent='Reading…';
    // Let the status paint before the corner search, which takes a moment.
    setTimeout(()=>{ try{ icStartFromWords(text,status); }catch(err){ status.textContent=err.message; } },30);
  };
  box.querySelectorAll('[data-new]').forEach(b=>b.onclick=()=>icNewBlock(b.dataset.new));
  box.querySelector('[data-sized]').onclick=()=>{ startDesign('ic'); icCreateProject(icSkySizedOtaPreset); icGoto('dashboard'); };
  box.querySelector('[data-example]').onclick=()=>{
    startDesign('ic');
    // The first project starts as the example. Once edited it is the engineer's own, so the example opens beside it.
    if(icProjects.length===1&&JSON.stringify(icValidate(structuredClone(icState)))===JSON.stringify(icValidate(icDefaults()))) icGoto('schematics');
    else icCreateProject(icDefaults);
  };
  box.querySelector('[data-import]').onclick=()=>{ switchTab('projects'); ui('projects-view').querySelector('[data-archive]').click(); };
}
