// Cross-domain hardware handoffs (CPU -> Power/PCB, Elements -> PCB/RF) and opt-in local ngspice bridge.
const WorkbenchHub=(()=>{
  const transferKey='pt.handoffs.v1';
  let transferUndo=null;
  function readHandoffs(){
    try{return JSON.parse(projectFiles.getItem(transferKey))||{};}catch{return {};}
  }
  function cpuEstimate(){
    const ev=cpuEvaluate(cpuState);
    return [cpuState.targetMhz,ev.nd.vdd,ev.totalMw,ev.totalMw/(ev.nd.vdd*1000)];
  }
  function handoffEntry(key,source,input,description,{destination='',location,received,railId}){
    return {[transferKey]:{...readHandoffs(),[key]:
      {source,input,description,destination,location,received,railId,revision:projectFiles.meta().rev}}};
  }
  function status(message){
    const el=ui('cpuTransferStatus');
    if(el) el.textContent=message;
  }
  function smpsInputs(smps){
    return [smps.topo,smps.vinV,smps.voutV,smps.ioutA];
  }
  function proposedSmps(){
    const [,vdd,,amps]=cpuEstimate();
    const previous=anaState.smps;
    return {...previous,topo:'buck',vinV:previous.vinV>vdd?previous.vinV:Math.max(3.3,Math.ceil(vdd*2)),voutV:vdd,ioutA:amps};
  }
  function cpuToPowerAlternative(){
    const input=cpuEstimate(), smps=proposedSmps();
    try{
      const alt={...structuredClone(anaState),smps,meta:{...anaState.meta,name:anaState.meta.name+' (CPU alt)'}};
      const result=anaEvaluateSmps(alt);
      if(result.status==='invalid') throw Error(result.message);
      let list=[]; try{list=JSON.parse(localStorage.getItem('pt.ana.alternatives.v1')||'[]');}catch{}
      list.push({id:'alt-'+Date.now().toString(36),created:new Date().toISOString(),source:'CPU power estimate',input,state:alt});
      localStorage.setItem('pt.ana.alternatives.v1',JSON.stringify(list.slice(-20)));
      status('Alternative created ('+alt.meta.name+'). Current Analog design unchanged. Open it from the transfer preview alternatives list.');
      return list.at(-1);
    }catch(error){status(error.message);}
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
  function cpuToPower(){
    const input=cpuEstimate(), [,vdd,,amps]=input;
    const smps=proposedSmps();
    try{
      const next={...anaState,smps}, result=anaEvaluateSmps(next);
      if(result.status==='invalid') throw Error(result.message);
      const before=structuredClone(anaState), records=readHandoffs();
      const entry=handoffEntry('smps','CPU power estimate',input,
        icFmt(vdd)+' V · '+icFmt(amps)+' A to Analog SMPS',{received:smpsInputs(smps)});
      projectFiles.setItems({'pt.ana.v1':next,...entry});
      anaState=next;
      transferUndo={kind:'smps',before,after:JSON.stringify(next),records,applied:JSON.stringify(entry[transferKey]),project:sessionStorage.getItem('pt.active.v2')};
      anaGoto('smps');
    }catch(error){status(error.message);}
  }
  function cpuToPcb(alternative=false){
    const input=cpuEstimate(), [clock,vdd,,amps]=input;
    const next=structuredClone(board);
    if(alternative){ next.meta={...next.meta,id:'proj-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,5),name:(next.meta.name||'Board')+' (CPU alt)'}; }
    const previous=readHandoffs().rail;
    let index=previous?.destination===next.meta.id?
      next.rails.findIndex(r=>previous.location?r.transferId===previous.location:r.name==='CPU estimate'):-1;
    if(index<0){
      if(next.rails.length>=20){status('PCB Design already has 20 rails.');return;}
      index=next.rails.length;
      next.rails.push(boardHydrateRail({name:'CPU estimate',volts:vdd,amps,eff:90}));
    }
    const rail=next.rails[index];
    rail.transferId ||= crypto.randomUUID();
    Object.assign(rail,{volts:vdd,amps});
    next.rail=index;
    const original=board, records=readHandoffs();
    try{
      board=boardValidate(next);
      const entry=handoffEntry('rail','CPU power estimate',input,
        icFmt(clock)+' MHz · '+icFmt(vdd)+' V · '+icFmt(amps)+' A to PCB rail',
        {destination:board.meta.id,location:rail.transferId,received:[vdd,amps]});
      if(alternative){
        boardProjects.push({id:board.meta.id,board:structuredClone(board),baseline:structuredClone(original)});
        boardActiveProjId=board.meta.id;
      }
      if(!boardSaveStorage(entry)) throw Error('Could not save transferred PCB inputs.');
      transferUndo={kind:'rail',before:structuredClone(original),after:JSON.stringify(board),records,applied:JSON.stringify(entry[transferKey]),project:sessionStorage.getItem('pt.active.v2'),boardId:boardActiveProjId};
      boardGo('power');
    }catch(error){board=original;status(error.message);}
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
  function previewTransfer(kind,host){
    const [,vdd,,amps]=cpuEstimate();
    const prior=readHandoffs().rail;
    const rail=prior?.destination===board.meta.id?board.rails.find(r=>r.transferId===prior.location):null;
    const current=kind==='smps'?anaState.smps:rail;
    let proposedMode='Existing model';
    if(kind==='smps'){
      const r=anaEvaluateSmps({...anaState,smps:proposedSmps()});
      proposedMode=r.status==='invalid'?'Invalid':r.status==='unverified'?'Requires verification ('+(r.message||'')+')':r.ccm?'Estimated CCM':'Requires verification';
    }
    const rows=[
      ['Source revision',projectFiles.meta().rev,projectFiles.meta().rev+' (CPU estimate)'],
      ['Destination',kind==='smps'?'Analog SMPS':rail?'CPU estimate rail':'New PCB rail',kind==='smps'?'Analog SMPS':'CPU estimate rail'],
      ['Voltage',current?icFmt(kind==='smps'?current.voutV:current.volts)+' V':'-',icFmt(vdd)+' V'],
      ['Current',current?icFmt(kind==='smps'?current.ioutA:current.amps)+' A':'-',icFmt(amps)+' A'],
      ['Operating mode','Existing',proposedMode]
    ];
    if(kind==='smps'){
      rows.push(['Topology',current.topo,'buck']);
      rows.push(['Input voltage',icFmt(current.vinV)+' V',icFmt(proposedSmps().vinV)+' V']);
    }
    let alts='';
    if(kind==='smps'){
      let list=[]; try{list=JSON.parse(localStorage.getItem('pt.ana.alternatives.v1')||'[]');}catch{}
      if(list.length) alts='<div><h5>Saved alternatives</h5><ul>'+list.map(a=>'<li>'+esc(a.state.meta.name)+' · '+esc(a.created)+
        ' <button type="button" data-alt-open="'+esc(a.id)+'">Open alternative</button></li>').join('')+'</ul><p>Opening an alternative preserves the current design as an alternative.</p></div>';
    }
    host.innerHTML='<h4>Transfer preview</h4>'+icTable(['Parameter','Current','Proposed'],rows)+alts+
      '<button type="button" data-transfer-apply>Update existing design</button> '+
      '<button type="button" data-transfer-alt>Create alternative</button> '+
      '<button type="button" data-transfer-cancel>Cancel</button> '+
      '<span role="status" data-transfer-msg></span>';
    host.querySelector('[data-transfer-apply]').onclick=()=>{
      host.replaceChildren();
      if(kind==='smps') cpuToPower(); else cpuToPcb(false);
    };
    host.querySelector('[data-transfer-alt]').onclick=()=>{
      if(kind==='smps'){ cpuToPowerAlternative(); const m=host.querySelector('[data-transfer-msg]'); if(m) m.textContent='Alternative created. Current design unchanged.'; }
      else { host.replaceChildren(); cpuToPcb(true); }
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
      const cpu=data?.['pt.cpu.estimate'], pcb=data?.[boardKey]||board;
      const cpuConfig=data?.[cpuStateKey];
      const vdd=cpuConfig&&cpuNodes[cpuConfig.node]?.vdd;
      const input=key==='trace'?traceInputs(data?(data[TOOLS_KEY]||{}):tools):cpu&&vdd?
        [cpu.targetMhz,vdd,cpu.totalMw,cpu.totalMw/(vdd*1000)]:data?null:cpuEstimate();
      let received;
      if(key==='smps') received=smpsInputs((data?.['pt.ana.v1']||anaState).smps);
      else if(pcb.meta.id===r.destination){
        if(key==='rail'){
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
      return {key,record:r,states};
    });
  }
  function handoffNotes(records=readHandoffs(),data=null){
    const notes=handoffStates(records,data).map(({record:r,states})=>
      '<li>'+esc([r.source,r.description,'revision '+r.revision,...states].join(' · '))+'</li>');
    return notes.length?'<h3>Transferred inputs</h3><ul>'+notes.join('')+'</ul>':'';
  }
  function destinationWarnings(keys){
    const warnings=handoffStates().filter(({key,record,states})=>keys.includes(key)&&
      (key==='smps'||record.destination===board.meta.id)&&states.some(s=>s!=='Source matches'&&s!=='Destination matches'));
    return warnings.length?'<div class="ic-box" role="status"><strong>Transferred inputs need review</strong><ul>'+
      warnings.map(({record,states})=>'<li>'+esc([record.description,...states].join(' · '))+'</li>').join('')+'</ul></div>':'';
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
      if(statusEl) statusEl.textContent='Local bridge offline · start: node scripts/wb-bridge.cjs --port 8765';
    }
  }
  return {cpuToPower,cpuToPowerAlternative,openAnaAlternative,proposedSmps,cpuToPcb,previewTransfer,undoTransfer,elementToTool,runLocalSpice,traceHandoff,handoffNotes,destinationWarnings};
})();
