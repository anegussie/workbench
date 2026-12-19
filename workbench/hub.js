// Cross-domain hardware handoffs (CPU and GPU -> Power/PCB, Elements -> PCB/RF) and opt-in local ngspice bridge.
const WorkbenchHub=(()=>{
  const transferKey='pt.handoffs.v1';
  // Currents below 1 A read in mA (a small core draws well under 1 mA).
  const amp=a=>Math.abs(a)>=1||!a?icFmt(+(+a).toPrecision(4))+' A':icFmt(+(a*1000).toPrecision(3))+' mA';
  const phaseA=40;   // a usual most for one phase of a low-voltage buck
  let transferUndo=null;
  function readHandoffs(){
    try{return JSON.parse(projectFiles.getItem(transferKey))||{};}catch{return {};}
  }
  // The chips that send their supply: [clock MHz, V, mW, A] now or from saved project data, the record of their PCB
  // rail, and where their page shows a message. They share the one regulator design; each keeps a PCB rail of its own.
  const chips={
    cpu:{label:'CPU',rail:'rail',status:'cpuTransferStatus',estimate(data){
      const saved=data?.['pt.cpu.estimate'], vdd=cpuNodes[data?.[cpuStateKey]?.node]?.vdd;
      if(data) return saved&&vdd?[saved.targetMhz,vdd,saved.totalMw,saved.totalMw/(vdd*1000)]:null;
      const ev=cpuEvaluate(cpuState);
      return [cpuState.targetMhz,ev.nd.vdd,ev.totalMw,ev.totalMw/(ev.nd.vdd*1000)];
    }},
    gpu:{label:'GPU',rail:'gpuRail',status:'gpuTransferStatus',estimate(data){
      const s=data?data[gpuStateKey]&&gpuValidateState(data[gpuStateKey]):gpuState;
      return s?gpuSupply(s):null;
    }}
  };
  const sourceOf=chip=>chips[chip].label+' power estimate';
  const chipOf=record=>record?.source===sourceOf('gpu')?'gpu':'cpu';
  const isRail=key=>key==='rail'||key==='gpuRail';
  function handoffEntry(key,source,input,description,{destination='',location,received,railId}){
    return {[transferKey]:{...readHandoffs(),[key]:
      {source,input,description,destination,location,received,railId,revision:projectFiles.meta().rev,at:new Date().toISOString(),acceptedAt:null}}};
  }
  let dspUndo=null;
  const analogInputs=s=>[s.filter.f0Hz,anaEvaluateBudget(s).enob];
  const dspInputs=s=>[s.fir.fp,s.iir.fc,s.fs,s.bitsIn];
  function writeDsp(next,records){
    const projects=dspProjects.map(p=>p.id===dspActiveProjId?{...p,state:structuredClone(next)}:p);
    projectFiles.setItems(structuredClone({[dspKey]:next,[dspProjKey]:{activeId:dspActiveProjId,projects},[transferKey]:records}));
    dspState=next;
    dspProjects=projects;
    statusChanged();
  }
  function previewDsp(host){
    const input=analogInputs(anaState), [cutoff,enob]=input;
    const before=structuredClone(dspState), next=structuredClone(before), id=dspActiveProjId;
    next.fir.fp=next.iir.fc=Math.max(10,cutoff);
    next.fs=Math.max(next.fs,Math.round(cutoff*4),Math.ceil(next.fir.fp*4));
    next.bitsIn=Math.max(8,Math.min(24,Math.round(enob)));
    const labels=['FIR passband (Hz)','IIR cutoff (Hz)','Sample rate (Hz)','Input bits'];
    host.innerHTML='<h4>Transfer to '+esc(next.meta.name)+'</h4>'+
      icTable(['Input','Current','Proposed'],labels.map((label,i)=>[label,dspInputs(before)[i],dspInputs(next)[i]]))+
      '<p>Input width uses the estimated '+icFmt(enob)+' ENOB, rounded and limited to 8–24 bits.</p>'+
      '<div class="ic-actions"><button data-dsp-apply>Apply to DSP</button><button data-dsp-cancel>Cancel</button></div>';
    host.querySelector('[data-dsp-cancel]').onclick=()=>host.replaceChildren();
    host.querySelector('[data-dsp-apply]').onclick=()=>{
      if(id!==dspActiveProjId||JSON.stringify(dspState)!==JSON.stringify(before)||
        JSON.stringify(input)!==JSON.stringify(analogInputs(anaState))){
        host.textContent='Inputs changed. Preview again.';return;
      }
      const records=readHandoffs(), applied=handoffEntry('dsp','Analog filter and noise budget',input,
        icFmt(cutoff)+' Hz and '+icFmt(enob)+' ENOB to DSP',{destination:id,received:dspInputs(next)})[transferKey];
      try{writeDsp(next,applied);}catch(error){host.textContent=error.message;return;}
      dspUndo={id,before,records,after:JSON.stringify(next),applied:JSON.stringify(applied)};
      startDesign('dsp');
      dspGo('fir');
    };
  }
  function bindDspUndo(button){
    const u=dspUndo;
    button.hidden=!u||u.id!==dspActiveProjId;
    button.onclick=()=>{
      if(!u||u!==dspUndo||u.id!==dspActiveProjId||JSON.stringify(dspState)!==u.after||
          JSON.stringify(readHandoffs())!==u.applied){
        ui('dspMessage').textContent='Destination or transfers changed. Undo is unavailable.';return;
      }
      try{writeDsp(u.before,u.records);}catch(error){ui('dspMessage').textContent=error.message;return;}
      dspUndo=null;
      renderDsp();
    };
  }
  // A DSP filter constrains the Analog anti-alias filter only after a transfer.
  let filterUndo=null;
  const filterInputs=s=>[s.fir.fp,s.fs];
  function previewFilter(host){
    const input=filterInputs(dspState), source=dspActiveProjId;
    const before=structuredClone(anaState), next=structuredClone(before);
    next.filter.f0Hz=Math.max(10,input[0]);
    const current=anaEvaluateFilter(before), proposed=anaEvaluateFilter(next);
    host.innerHTML='<h4>Analog filter preview</h4>'+icTable(['Parameter','Current','Proposed'],[
      ['Cutoff (Hz)',before.filter.f0Hz,next.filter.f0Hz],
      ['GBW margin',icFmt(current.gbwMargin)+'×',icFmt(proposed.gbwMargin)+'×'],
      ['Below input Nyquist',before.filter.f0Hz<input[1]/2?'Yes':'No',next.filter.f0Hz<input[1]/2?'Yes':'No']
    ])+'<p>Uses the FIR passband edge as a starting cutoff. Check attenuation at the folding bands.</p>'+
      '<div class="ic-actions"><button data-filter-apply>Apply to Analog</button><button data-filter-cancel>Cancel</button></div>';
    host.querySelector('[data-filter-cancel]').onclick=()=>host.replaceChildren();
    host.querySelector('[data-filter-apply]').onclick=()=>{
      if(source!==dspActiveProjId||JSON.stringify(input)!==JSON.stringify(filterInputs(dspState))||
          JSON.stringify(before)!==JSON.stringify(anaState)){host.textContent='Inputs changed. Preview again.';return;}
      const records=readHandoffs(), entry=handoffEntry('filter','DSP FIR',input,
        icFmt(input[0])+' Hz passband at '+icFmt(input[1])+' Hz to Analog filter',
        {location:source,received:[next.filter.f0Hz]});
      try{projectFiles.setItems(structuredClone({'pt.ana.v1':next,...entry}));}
      catch(error){host.textContent=error.message;return;}
      filterUndo={before,records,after:JSON.stringify(next),applied:JSON.stringify(entry[transferKey])};
      anaState=next;startDesign('ana');statusChanged();anaGoto('filter');
    };
  }
  function bindFilterUndo(button){
    button.hidden=!filterUndo;
    button.onclick=()=>{
      const u=filterUndo;
      if(!u||JSON.stringify(anaState)!==u.after||JSON.stringify(readHandoffs())!==u.applied){
        ui('anaDspPreview').textContent='Destination or transfers changed. Undo is unavailable.';return;
      }
      try{projectFiles.setItems(structuredClone({'pt.ana.v1':u.before,[transferKey]:u.records}));}
      catch(error){ui('anaDspPreview').textContent=error.message;return;}
      anaState=u.before;filterUndo=null;statusChanged();renderAna();
    };
  }
  const handoffDependentsMap={
    filter:['Analog cutoff and GBW margin','Signal-chain bandwidth'],
    dsp:['FIR and IIR response','Fixed-point verification'],
    smps:['Analog signal-chain power rail','Analog verification dashboard','Projects verification (Analog)'],
    rail:['PCB rail inspector','Power tree','Manufacturing review (DRC-Elec)','Projects verification (PCB)'],
    gpuRail:['PCB rail inspector','Power tree','Manufacturing review (DRC-Elec)','Projects verification (PCB)'],
    trace:['PCB trace DRC','Rail inspector conductor losses','Projects verification (PCB)']
  };
  function handoffDependents(key){ return handoffDependentsMap[key]||[]; }
  function acceptHandoff(key){
    const records=readHandoffs(); const r=records[key]; if(!r) return false;
    let received=null;
    try{
      if(key==='filter') received=[anaState.filter.f0Hz];
      else if(key==='dsp'&&r.destination===dspActiveProjId) received=dspInputs(dspState);
      else if(key==='smps') received=smpsInputs(anaState.smps);
      else if(board.meta.id===r.destination){
        if(isRail(key)){ const rail=board.rails.find(row=>row.transferId===r.location); if(rail) received=[rail.volts,rail.amps]; }
        else if(key==='trace'){ const rail=board.rails.findIndex(row=>row.transferId===r.railId);
          if(rail>=0&&board.stack[r.location]) received=traceDestination(board,r.location,rail); }
      }
    }catch{}
    if(!received) return false;
    records[key]={...r,received,acceptedAt:new Date().toISOString()};
    try{ projectFiles.setItems({[transferKey]:records}); }catch{ return false; }
    try{ if(state.tab==='ana') renderAna(); else if(state.tab==='pcb') renderBoard(); else if(state.tab==='dsp') renderDsp(); }catch{}
    return true;
  }
  function status(chip,message){
    const el=ui(chips[chip].status);
    if(el) el.textContent=message;
  }
  function smpsInputs(smps){
    return [smps.topo,smps.vinV,smps.voutV,smps.ioutA];
  }
  function proposedSmps(chip='cpu'){
    const [,vdd,,amps]=chips[chip].estimate();
    const previous=anaState.smps;
    return {...previous,topo:'buck',vinV:previous.vinV>vdd?previous.vinV:Math.max(3.3,Math.ceil(vdd*2)),voutV:vdd,ioutA:amps};
  }
  function toPowerAlternative(chip='cpu'){
    const input=chips[chip].estimate(), smps=proposedSmps(chip);
    try{
      const alt={...structuredClone(anaState),smps,meta:{...anaState.meta,name:anaState.meta.name+' ('+chips[chip].label+' alt)'}};
      const result=anaEvaluateSmps(alt);
      if(result.status==='invalid') throw Error(result.message);
      let list=[]; try{list=JSON.parse(localStorage.getItem('pt.ana.alternatives.v1')||'[]');}catch{}
      list.push({id:'alt-'+Date.now().toString(36),created:new Date().toISOString(),source:sourceOf(chip),input,state:alt});
      localStorage.setItem('pt.ana.alternatives.v1',JSON.stringify(list.slice(-20)));
      status(chip,'Alternative created ('+alt.meta.name+'). Current Analog design unchanged. Open it from the transfer preview alternatives list.');
      return list.at(-1);
    }catch(error){status(chip,error.message);}
  }
  function openAnaAlternative(id){
    let list=[]; try{list=JSON.parse(localStorage.getItem('pt.ana.alternatives.v1')||'[]');}catch{}
    const alt=list.find(a=>a.id===id); if(!alt) return;
    const current=structuredClone(anaState);
    list=list.map(a=>a.id===id?{...a,state:current,id:'alt-'+Date.now().toString(36)}:a);
    // Swap: current design is preserved as an alternative, chosen one becomes active.
    try{localStorage.setItem('pt.ana.alternatives.v1',JSON.stringify(list));}catch{}
    anaState=anaValidate(alt.state); anaSaveStorage(); anaGoto('smps');
  }
  function toPower(chip='cpu'){
    const input=chips[chip].estimate(), [,vdd,,amps]=input;
    const smps=proposedSmps(chip);
    try{
      const next={...anaState,smps}, result=anaEvaluateSmps(next);
      if(result.status==='invalid') throw Error(result.message);
      const before=structuredClone(anaState), records=readHandoffs();
      const entry=handoffEntry('smps',sourceOf(chip),input,
        icFmt(vdd)+' V · '+amp(amps)+' to Analog SMPS',{received:smpsInputs(smps)});
      projectFiles.setItems({'pt.ana.v1':next,...entry});
      anaState=next;
      transferUndo={kind:'smps',before,after:JSON.stringify(next),records,applied:JSON.stringify(entry[transferKey]),project:sessionStorage.getItem('pt.active.v2')};
      anaGoto('smps');
    }catch(error){status(chip,error.message);}
  }
  function toPcb(chip='cpu',alternative=false){
    const {label,rail:key}=chips[chip], railName=label+' estimate';
    const input=chips[chip].estimate(), [clock,vdd,,amps]=input;
    const next=structuredClone(board);
    if(alternative){ next.meta={...next.meta,id:'proj-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,5),name:(next.meta.name||'Board')+' ('+label+' alt)'}; }
    const previous=readHandoffs()[key];
    let index=previous?.destination===next.meta.id?
      next.rails.findIndex(r=>previous.location?r.transferId===previous.location:r.name===railName):-1;
    if(index<0){
      if(next.rails.length>=20){status(chip,'PCB Design already has 20 rails.');return;}
      index=next.rails.length;
      next.rails.push(boardHydrateRail({name:railName,volts:vdd,amps,eff:90}));
    }
    const rail=next.rails[index];
    rail.transferId ||= crypto.randomUUID();
    Object.assign(rail,{volts:vdd,amps});
    next.rail=index;
    const original=board, records=readHandoffs();
    try{
      board=boardValidate(next);
      const entry=handoffEntry(key,sourceOf(chip),input,
        icFmt(clock)+' MHz · '+icFmt(vdd)+' V · '+amp(amps)+' to PCB rail',
        {destination:board.meta.id,location:rail.transferId,received:[vdd,amps]});
      if(alternative){
        boardProjects.push({id:board.meta.id,board:structuredClone(board),baseline:structuredClone(original)});
        boardActiveProjId=board.meta.id;
      }
      if(!boardSaveStorage(entry)) throw Error('Could not save transferred PCB inputs.');
      transferUndo={kind:'rail',before:structuredClone(original),after:JSON.stringify(board),records,applied:JSON.stringify(entry[transferKey]),project:sessionStorage.getItem('pt.active.v2'),boardId:boardActiveProjId};
      boardGo('power');
    }catch(error){board=original;status(chip,error.message);}
  }
  function undoTransfer(){
    const undo=transferUndo;
    if(!undo) return 'No transfer to undo.';
    const current=undo.kind==='smps'?anaState:board;
    if(sessionStorage.getItem('pt.active.v2')!==undo.project ||
       (undo.kind==='rail'&&boardActiveProjId!==undo.boardId) ||
       JSON.stringify(current)!==undo.after || JSON.stringify(readHandoffs())!==undo.applied)
      return 'Transfer or destination changed. Undo is unavailable.';
    try{
      if(undo.kind==='smps'){
        projectFiles.setItems({'pt.ana.v1':undo.before,[transferKey]:undo.records});
        anaState=undo.before;
      }else{
        const projects=boardProjects.map(p=>p.id===boardActiveProjId?
          {...p,board:structuredClone(undo.before),baseline:boardBase&&structuredClone(boardBase)}:p);
        projectFiles.setItems({[transferKey]:undo.records,[boardKey]:undo.before,
          [boardProjKey]:{activeId:boardActiveProjId,projects}});
        board=undo.before;
        boardProjects=projects;
      }
      transferUndo=null;
      return 'Transfer undone.';
    }catch(error){return error.message;}
  }
  function previewTransfer(kind,host,chip='cpu'){
    const {label,rail:key}=chips[chip], railName=label+' estimate rail';
    const [,vdd,,amps]=chips[chip].estimate();
    const prior=readHandoffs()[key];
    const rail=prior?.destination===board.meta.id?board.rails.find(r=>r.transferId===prior.location):null;
    const current=kind==='smps'?anaState.smps:rail;
    let proposedMode='Existing model';
    if(kind==='smps'){
      const r=anaEvaluateSmps({...anaState,smps:proposedSmps(chip)});
      proposedMode=r.status==='invalid'?'Invalid':r.status==='unverified'?'Requires verification ('+(r.message||'')+')':r.ccm?'Estimated CCM':'Requires verification';
    }
    const rows=[
      ['Source revision',projectFiles.meta().rev,projectFiles.meta().rev+' ('+label+' estimate)'],
      ['Destination',kind==='smps'?'Analog SMPS':rail?railName:'New PCB rail',kind==='smps'?'Analog SMPS':railName],
      ['Voltage',current?icFmt(kind==='smps'?current.voutV:current.volts)+' V':'-',icFmt(vdd)+' V'],
      ['Current',current?amp(kind==='smps'?current.ioutA:current.amps):'-',amp(amps)],
      ['Operating mode','Existing',proposedMode]
    ];
    if(kind==='smps'){
      rows.push(['Topology',current.topo,'buck']);
      rows.push(['Input voltage',icFmt(current.vinV)+' V',icFmt(proposedSmps(chip).vinV)+' V']);
    }
    let alts='';
    if(kind==='smps'){
      let list=[]; try{list=JSON.parse(localStorage.getItem('pt.ana.alternatives.v1')||'[]');}catch{}
      if(list.length) alts='<div><h5>Saved alternatives</h5><ul>'+list.map(a=>'<li>'+esc(a.state.meta.name)+' · '+esc(a.created)+
        ' <button type="button" data-alt-open="'+esc(a.id)+'">Open alternative</button></li>').join('')+'</ul><p>Opening an alternative preserves the current design as an alternative.</p></div>';
    }
    host.innerHTML='<h4>Transfer preview</h4>'+icTable(['Parameter','Current','Proposed'],rows)+
      (kind==='smps'&&amps>phaseA?'<p class="wb-note">'+amp(amps)+' is more than one buck phase usually carries (about '+phaseA+' A). Analog models one phase: size it for '+amp(amps/Math.ceil(amps/phaseA))+' and use '+Math.ceil(amps/phaseA)+' in parallel.</p>':'')+alts+
      '<div class="ic-actions" style="margin-top:10px"><button type="button" data-transfer-apply>Update existing design</button> '+
      '<button type="button" data-transfer-alt>Create alternative</button> '+
      '<button type="button" data-transfer-cancel>Cancel</button> '+
      '<span role="status" data-transfer-msg></span></div>';
    host.querySelector('[data-transfer-apply]').onclick=()=>{
      host.replaceChildren();
      if(kind==='smps') toPower(chip); else toPcb(chip);
    };
    host.querySelector('[data-transfer-alt]').onclick=()=>{
      if(kind==='smps'){ toPowerAlternative(chip); const m=host.querySelector('[data-transfer-msg]'); if(m) m.textContent='Alternative created. Current design unchanged.'; }
      else { host.replaceChildren(); toPcb(chip,true); }
    };
    host.querySelector('[data-transfer-cancel]').onclick=()=>host.replaceChildren();
    host.querySelectorAll('[data-alt-open]').forEach(b=>b.onclick=()=>{host.replaceChildren();openAnaAlternative(b.dataset.altOpen);});
    host.querySelector('[data-transfer-apply]').focus();
  }
  function traceInputs(values){
    return [values.pcbW,values.pcbOz,values.pcbDT,values.pcbI].map(Number).concat(values.pcbWhere==='in'?1:0);
  }
  function traceDestination(pcb,layer,rail){
    const {width,rise,parallel}=pcb.values;
    return [width*boardFactor(pcb),pcb.stack[layer].cu,rise,pcb.rails[rail].amps,parallel];
  }
  function traceHandoff(){
    const input=traceInputs(tools);
    return handoffEntry('trace','IPC-2221 trace calculator',input,
      input[0]+' mil · '+input[1]+' oz · '+input[2]+' °C rise · '+input[3]+' A to PCB trace',
      {destination:board.meta.id,location:board.layer,railId:board.rails[board.rail].transferId,received:traceDestination(board,board.layer,board.rail)});
  }
  function handoffStates(records=readHandoffs(),data=null){
    return Object.entries(records).map(([key,r])=>{
      const pcb=data?.[boardKey]||board;
      const input=key==='filter'?(r.location===(data?data[dspProjKey]?.activeId:dspActiveProjId)?
        filterInputs(data?data[dspKey]:dspState):null):key==='dsp'?analogInputs(data?data['pt.ana.v1']:anaState):key==='trace'?traceInputs(data?(data[TOOLS_KEY]||{}):tools):chips[chipOf(r)].estimate(data);
      let received;
      if(key==='filter') received=[(data?data['pt.ana.v1']:anaState).filter.f0Hz];
      else if(key==='dsp'){
        if(r.destination===(data?data[dspProjKey]?.activeId:dspActiveProjId)) received=dspInputs(data?data[dspKey]:dspState);
      }else if(key==='smps') received=smpsInputs((data?.['pt.ana.v1']||anaState).smps);
      else if(pcb.meta.id===r.destination){
        if(isRail(key)){
          const rail=pcb.rails.find(row=>row.transferId===r.location);
          if(rail) received=[rail.volts,rail.amps];
        }else if(pcb.stack[r.location]){
          const rail=pcb.rails.findIndex(row=>row.transferId===r.railId);
          if(rail>=0) received=traceDestination(pcb,r.location,rail);
        }
      }
      const states=[!input?'Source snapshot unavailable':JSON.stringify(input)===JSON.stringify(r.input)?'Source matches':'Source changed',
        !r.received?'Destination snapshot unavailable':!received?'Destination unavailable':
        JSON.stringify(received)===JSON.stringify(r.received)?'Destination matches':'Destination changed'];
      const stale=states.some(x=>x!=='Source matches'&&x!=='Destination matches');
      return {key,record:r,states,stale,dependents:handoffDependents(key)};
    });
  }
  function handoffNotes(records=readHandoffs(),data=null){
    const notes=handoffStates(records,data).map(({record:r,states,stale,dependents})=>{
      const bits=[r.source,r.description,'revision '+r.revision,...states];
      if(r.at) bits.push('transferred '+(typeof r.at==='string'?r.at.slice(0,19).replace('T',' '):r.at));
      if(stale&&dependents.length) bits.push('downstream: '+dependents.join(', '));
      if(r.acceptedAt) bits.push('destination accepted '+(typeof r.acceptedAt==='string'?r.acceptedAt.slice(0,19).replace('T',' '):r.acceptedAt));
      return '<li>'+esc(bits.join(' · '))+'</li>';
    });
    return notes.length?'<h3>Transferred inputs</h3><ul>'+notes.join('')+'</ul>':'';
  }
  function destinationWarnings(keys){
    const warnings=handoffStates().filter(({key,record,states})=>keys.includes(key)&&
      (key==='smps'||key==='filter'||record.destination===(key==='dsp'?dspActiveProjId:board.meta.id))&&states.some(s=>s!=='Source matches'&&s!=='Destination matches'));
    if(!warnings.length) return '';
    const html='<div class="ic-box" role="status"><strong>Transferred inputs need review</strong><ul>'+
      warnings.map(({key,record,states,dependents})=>'<li>'+esc([record.description,...states].join(' · '))+
        (dependents.length?'<br><small>Downstream affected: '+esc(dependents.join(', '))+'</small>':'')+
        (states.includes('Destination changed')?' <button type="button" data-handoff-accept="'+esc(key)+'">Accept current destination</button>':'')+
        '</li>').join('')+'</ul></div>';
    setTimeout(()=>document.querySelectorAll('[data-handoff-accept]').forEach(b=>{
      if(b.dataset.handoffBound) return; b.dataset.handoffBound='1';
      b.onclick=()=>acceptHandoff(b.dataset.handoffAccept);
    }),0);
    return html;
  }
  function elementToTool(el,target){
    if(target==='pcb'&&el.s==='Cu') boardGo('trace');
    if(target==='ant'&&CONDUCTORS.includes(el)) applyCalculator('Skin depth and AC wire resistance',{skinM:el.s});
  }
  async function runLocalSpice(deck,statusEl){
    if(statusEl) statusEl.textContent='Running local ngspice…';
    try{
      const r=await fetch('http://127.0.0.1:8765/run-ngspice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deck})});
      const j=await r.json();
      if(statusEl) statusEl.textContent=j.ok?'ngspice OK · '+(j.log||'').trim().split('\n').slice(-2).join(' | ').slice(0,110):'ngspice error: '+(j.error||'failed');
    }catch{
      if(statusEl) statusEl.textContent=WbBridge.offline();
    }
  }
  const problemIcons={fail:'🔴',warn:'🟡',unverified:'⚪',invalid:'🔴',stale:'🟠',running:'🔵'};
  // Review, Projects and Problems judge the same limits, including marginal results.
  function chipChecks(tab,s){
    const gpu=tab==='gpu', rows=gpu?gpuLimitRows(s):cpuLimitRows(s);
    return rows.filter(r=>r.status!=='none').map(r=>{
      const basis=r.basis==='Synthesized'?(gpu?'FMA lane':'CPU logic')+' synthesis before placement':
        r.basis==='Measured'?(gpu?'Warp cycle simulation · scaled to GPU':'Program cycle simulation'):'Estimated';
      return {tab,task:'dashboard',name:chips[tab].label+' '+r.name.toLowerCase()+' limit',
        calc:r.valueText,target:r.limitText,marginText:r.marginText,status:r.status,
        basis:basis+(gpu&&['gflops','powerW'].includes(r.id)?' · '+gpuKernels[s.kernel].name:''),
        hint:r.why+'. '+r.fix,focus:r.id==='clock'?'#'+tab+'Mhz':'[data-limit="'+r.id+'"]'};
    });
  }
  function collectProblems(){
    const out=[];
    const push=(tab,task,name,status,calc,target,basis,hint,key)=>{ if(status==='pass')return;
      out.push({tab,task:task||'',name,status:status==='warn'?'warn':status,calc:String(calc??'-'),target:String(target??'-'),basis:basis||'Estimated',hint:hint||'',key}); };
    const safe=fn=>{try{fn()}catch{}};
    safe(()=>{ for(const c of icCheckAll(icState).checks) push('ic',c.task,c.name,c.status,c.calc,c.target,'Estimated · '+(c.corner||''),c.hint,c.key); });
    safe(()=>{ const rep=boardCheckAll(board); const seen=new Set();
      for(const c of [...rep.checks,...rep.drcMfg,...rep.drcElec]){ if(seen.has(c.name))continue; seen.add(c.name);
        push('pcb',c.task,c.name,c.status,c.calcText,c.targetText,'Estimated',c.hint); } });
    safe(()=>{ for(const r of anaVerificationChecks(anaState)) push('ana',r.t,r.name,r.st,r.val,r.tgt,'Estimated',''); });
    safe(()=>{
      out.push(...chipChecks('cpu',cpuState).filter(r=>r.status!=='pass'));
      const rtl=cpuRtlStatus(cpuState);
      if(rtl) push('cpu','rtl','RTL regression',rtl.simOk?'pass':rtl.runs?'fail':'unverified',rtl.runs?rtl.simDetail:'No recorded run of this RTL','Every test program passes',
        rtl.runs?'Recorded':'Missing evidence','Run the test suite on RTL & Verification');
    });
    safe(()=>{
      out.push(...chipChecks('gpu',gpuState).filter(r=>r.status!=='pass'));
    });
    safe(()=>out.push(...dspPipelineChecks(dspState).checks.filter(r=>r.status!=='pass')));
    safe(()=>{ for(const c of dspCheckAll(dspState).checks) push('dsp',c.task,c.name,c.status,c.calc,c.target,'Estimated',c.hint); });
    safe(()=>{ for(const c of antCheckAll(antState).checks) push('ant',c.task,c.name,c.status,c.calc,c.target,'Estimated',c.hint); });
    safe(()=>{ for(const {key,record,states} of handoffStates()){
      if(states.every(x=>x==='Source matches'||x==='Destination matches'))continue;
      const dest=key==='filter'?['ana','filter']:key==='dsp'?['dsp','fir']:key==='smps'?['ana','smps']:key==='trace'?['pcb','trace']:['pcb','power'];
      push(dest[0],dest[1],'Transferred input: '+record.description,'stale',states.join(' · '),'Source and destination match','Handoff · downstream: '+handoffDependents(key).join(', '),'Update, undo, or accept the destination');
    }});
    const rank={fail:0,invalid:1,stale:2,warn:3,unverified:4};
    out.sort((a,b)=>(rank[a.status]??5)-(rank[b.status]??5)||a.tab.localeCompare(b.tab)||a.name.localeCompare(b.name));
    return out;
  }
  const problemFocusByTask={
    pcb:{trace:'#pb-width',via:'#pb-count',impedance:'#pb-line',power:'#pbRailInspect',pdn:'#pb-ca',delay:'#pb-route',xtalk:'#pb-spacingMm'},
    ana:{budget:'[data-ab="gain"]',filter:'[data-af="f0Hz"]',smps:'[data-as="voutV"]',inamp:'[data-ai="gain"]'},
    cpu:{dashboard:'#cpuMhz',rtl:'#rtVerify,#cpuUse'},
    gpu:{dashboard:'#gpuMhz'},
    dsp:{fir:'[data-fir="taps"]',iir:'#dspIirOrd',multirate:'[data-mu="r"]',fixed:'#dspBAcc',fft:'#dspFftN',
      chain:'#dspRunMask',sandbox:'#dspSbTgt',rtos:'[data-rt="frameN"]',resamp:'#dspVerifyResamp'},ant:{}
  };
  function problemFocusFor(tab,task,name=''){
    const n=String(name).toLowerCase();
    if(tab==='dsp'){
      if(n.includes('quantized')||n.includes('stopband'))return '#dspBCoef';
      if(n.includes('accumulator'))return '#dspBAcc';
      if(n.includes('transferred input'))return '#dspFs';
    }
    if(tab==='pcb'){
      if(n.includes('trace width')||n.includes('min trace')) return '#pb-width';
      if(n.includes('spacing')||n.includes('clearance')) return '#pb-line';
      if(n.includes('via')) return '#pb-count';
      if(n.includes('impedance')||n.includes('differential')) return '#pb-line';
      if(n.includes('decoupl')||n.includes('pdn')) return '#pb-ca';
    }
    if(tab==='ana'){
      if(n.includes('enob')||n.includes('noise')||n.includes('offset')) return '[data-ab="gain"]';
      if(n.includes('filter')||n.includes('gbw margin')) return '[data-af="f0Hz"]';
      if(n.includes('smps')||n.includes('ripple')||n.includes('efficiency')) return '[data-as="voutV"]';
      if(n.includes('in-amp')||n.includes('diamond')) return '[data-ai="gain"]';
    }
    return (problemFocusByTask[tab]||{})[task]||'';
  }
  function focusProblemControl(tab,task,focusSel=''){
    const sel=focusSel||problemFocusFor(tab,task);
    const view=document.querySelector('.view[aria-hidden="false"]')||document.getElementById(tab+'-view')||document.body;
    let el=sel&&sel!=='input'?view.querySelector(sel):null;
    if(!el) el=view.querySelector('input,select,button');
    if(!el) return false;
    try{
      let node=el;
      while(node){ if(node.tagName==='DETAILS'&&!node.open) node.open=true; node=node.parentElement; }
      el.scrollIntoView({block:'center',behavior:'smooth'});
      const prev=el.style.outline, prevOffset=el.style.outlineOffset;
      el.style.outline='2px solid var(--cyan)'; el.style.outlineOffset='2px';
      try{ el.focus({preventScroll:true}); }catch{}
      setTimeout(()=>{ el.style.outline=prev; el.style.outlineOffset=prevOffset; },2600);
      return true;
    }catch{ return false; }
  }
  function gotoProblem(tab,task,focusSel='',key=''){
    if(tab==='ic'){
      icSpecPick=key||''; icSelDev='';
      if(task==='ota'&&key) focusSel='[data-sch-lever]';
    }
    try{
      if(tab==='gpu') gpuGo(task);
      else if(tab==='cpu') cpuGo(task);
      else if(typeof benches!=='undefined'&&benches[tab]&&Object.hasOwn(benches[tab].tasks,task)) benches[tab].go(task);
      else switchTab(tab);
    }catch{ try{switchTab(tab)}catch{} }
    setTimeout(()=>focusProblemControl(tab,task,focusSel),450);
  }
  function renderProblems(host){
    const problems=collectProblems();
    const fails=problems.filter(p=>p.status==='fail'||p.status==='invalid').length;
    const warns=problems.filter(p=>p.status==='warn').length;
    const other=problems.length-fails-warns;
    host.innerHTML='<div style="display:flex;align-items:center;gap:8px;margin-bottom:8px"><strong>Problems</strong>'+
      '<span>'+fails+' failed · '+warns+' marginal · '+other+' unverified/stale</span>'+
      '<label>Domain <select data-prob-domain><option value="">All</option>'+[...new Set(problems.map(p=>p.tab))].map(t=>'<option value="'+esc(t)+'">'+esc(t)+'</option>').join('')+'</select></label>'+
      '<label>Status <select data-prob-status><option value="">All</option><option value="fail">Fail</option><option value="warn">Marginal</option><option value="unverified">Unverified</option><option value="stale">Stale</option></select></label>'+
      '<button type="button" data-prob-refresh>Refresh</button></div>'+
      (problems.length?'<div class="scroll-x"><table class="pb-table"><thead><tr>'+['Status','Domain','Problem','Result','Target','Basis / action'].map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
        problems.map((p,i)=>'<tr><td>'+esc((problemIcons[p.status]||'⚪')+' '+(p.status==='warn'?'Marginal':p.status))+'</td><td>'+esc(p.tab+' · '+p.task)+'</td>'+
          '<td><button type="button" data-prob-go="'+i+'">'+esc(p.name)+'</button>'+(p.hint?'<br><small>'+esc(p.hint)+'</small>':'')+'</td>'+
          '<td>'+esc(p.calc)+'</td><td>'+esc(p.target)+'</td><td>'+esc(p.basis)+'</td></tr>').join('')+'</tbody></table></div>'
        :'<p>No open problems. Every collected check passes.</p>')+
      '<p><small>Live estimates across IC, CPU, Analog, PCB, DSP and RF plus stale cross-domain transfers. Select a problem to open its calculator.</small></p>';
    const rows=[...host.querySelectorAll('[data-prob-go]')];
    rows.forEach(b=>b.onclick=()=>{const p=problems[+b.dataset.probGo]; const d=ui('problemsDlg'); if(d&&d.open)d.close(); gotoProblem(p.tab,p.task,p.focus||problemFocusFor(p.tab,p.task,p.name),p.key);});
    const filt=()=>{const dom=host.querySelector('[data-prob-domain]').value,st=host.querySelector('[data-prob-status]').value;
      host.querySelectorAll('tbody tr').forEach((tr,i)=>{const p=problems[i]; tr.hidden=!!((dom&&p.tab!==dom)||(st&&p.status!==st));});};
    host.querySelector('[data-prob-domain]').onchange=filt;
    host.querySelector('[data-prob-status]').onchange=filt;
    host.querySelector('[data-prob-refresh]').onclick=()=>renderProblems(host);
    if(filt) filt();
    return problems;
  }
  function openProblems(){
    const d=ui('problemsDlg'); if(!d)return;
    renderProblems(d.querySelector('#problemsBody'));
    if(!d.open)d.showModal();
  }
  let statusCache={at:0,text:''};
  function statusContext(){
    const parts=[];
    try{
      const meta=projectFiles.meta();
      parts.push('<span>📁 '+esc(meta.name||'Local workspace')+' · Rev '+esc(meta.rev||'A')+'</span>');
    }catch{}
    try{
      const tab=state.tab;
      if(tab==='ic'){ const pn=icNodePresets[icState.node]?.name||icState.node||''; parts.push('<span>'+(pn?esc(pn)+' · ':'')+icFmt(icState.values.vdd)+' V · '+icFmt(icState.values.temp)+' °C</span>'); }
      else if(tab==='cpu') parts.push('<span>'+esc(cpuState.node)+' · '+esc(cpuState.isa)+' · target '+icFmt(cpuState.targetMhz)+' MHz</span>');
      else if(tab==='gpu') parts.push('<span>'+esc(gpuState.node)+' · '+gpuState.cus+' CUs · '+icFmt(gpuState.targetMhz)+' MHz</span>');
      else if(tab==='pcb') parts.push('<span>'+esc(board.fabRules?.name||board.fab)+' · '+board.stack.length+'L · rail '+esc(board.rails[board.rail]?.name||'-')+'</span>');
      else if(tab==='ana') parts.push('<span>SMPS '+icFmt(anaState.smps.voutV)+' V · '+esc(anaState.meta.name)+'</span>');
      else if(tab==='studio') parts.push('<span>Schematic Studio</span>');
    }catch{}
    return parts.join('');
  }
  // Edits refresh the counts shortly after they settle, so the bar never claims a stale all-clear.
  let statusTimer=0;
  function statusChanged(){ clearTimeout(statusTimer); statusTimer=setTimeout(()=>refreshStatusBar(true),250); }
  function refreshStatusBar(force=false){
    const host=ui('wbStatus'); if(!host) return;
    const now=Date.now();
    let counts=statusCache.text;
    if(force||now-statusCache.at>15000){
      try{
        const ps=collectProblems().filter(p=>designStarted(p.tab));
        const fails=ps.filter(p=>p.status==='fail'||p.status==='invalid').length;
        const warns=ps.filter(p=>p.status==='warn').length;
        const other=ps.length-fails-warns;
        counts=!['ic','cpu','gpu','ana','pcb','dsp','ant'].some(designStarted)?'<span title="The workspaces hold example values. Change, create or open a design to track its problems.">Example values · not your design yet</span>':'<button type="button" id="wbStatusProblems" title="Open shared problems panel">'+
          (fails?'<span class="wb-bad">🔴 '+fails+' failed</span> ':warns?'<span class="wb-warn">🟡 '+warns+' marginal</span> ':'<span class="wb-ok">🟢 No failures</span> ')+
          (other?'<span class="wb-warn">'+other+' unverified/stale</span>':'')+'</button>';
        statusCache={at:now,text:counts};
      }catch{ counts=''; }
    }
    const saved=sessionStorage.getItem('pt.active.v2')?'Project saved locally':'Workspace · local storage';
    host.innerHTML=statusContext()+counts+'<span class="wb-right">💾 '+esc(saved)+'</span>';
    const b=ui('wbStatusProblems'); if(b) b.onclick=()=>openProblems();
  }
  function refreshProblemCount(){
    const btn=ui('openProblems'); if(!btn)return;
    // Counted like the status bar: example values are not the engineer's problems until a design is started.
    let n=0,f=0; try{const ps=collectProblems().filter(p=>designStarted(p.tab)); n=ps.length; f=ps.filter(p=>p.status==='fail'||p.status==='invalid').length;}catch{}
    btn.textContent=n?'Problems ('+n+(f?' · '+f+' failed':'')+')':'Problems';
    btn.title='Shared problems panel across all disciplines';
  }
  return {statusChanged,previewFilter,bindFilterUndo,previewDsp,bindDspUndo,toPower,toPowerAlternative,openAnaAlternative,proposedSmps,toPcb,chips,chipOf,chipChecks,previewTransfer,undoTransfer,elementToTool,runLocalSpice,traceHandoff,handoffStates,handoffNotes,destinationWarnings,handoffDependents,acceptHandoff,collectProblems,renderProblems,openProblems,refreshProblemCount,gotoProblem,problemFocusFor,focusProblemControl,refreshStatusBar,statusContext};
})();
