// Cross-domain hardware handoffs (CPU -> Power/PCB, Elements -> PCB/RF) and opt-in local ngspice bridge.
const WorkbenchHub=(()=>{
  const transferKey='pt.handoffs.v1';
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
  function cpuToPower(){
    const input=cpuEstimate(), [,vdd,,amps]=input;
    const previous=anaState.smps;
    const smps={...previous,topo:'buck',vinV:previous.vinV>vdd?previous.vinV:Math.max(3.3,Math.ceil(vdd*2)),
      voutV:vdd,ioutA:amps};
    try{
      const next={...anaState,smps}, result=anaEvaluateSmps(next);
      if(result.status==='invalid') throw Error(result.message);
      projectFiles.setItems({'pt.ana.v1':next,...handoffEntry('smps','CPU power estimate',input,
        icFmt(vdd)+' V · '+icFmt(amps)+' A to Analog SMPS',{received:smpsInputs(smps)})});
      anaState=next;
      anaGoto('smps');
    }catch(error){status(error.message);}
  }
  function cpuToPcb(){
    const input=cpuEstimate(), [clock,vdd,,amps]=input;
    const next=structuredClone(board);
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
    const original=board;
    try{
      board=boardValidate(next);
      const entry=handoffEntry('rail','CPU power estimate',input,
        icFmt(clock)+' MHz · '+icFmt(vdd)+' V · '+icFmt(amps)+' A to PCB rail',
        {destination:board.meta.id,location:rail.transferId,received:[vdd,amps]});
      if(!boardSaveStorage(entry)) throw Error('Could not save transferred PCB inputs.');
      boardGo('power');
    }catch(error){board=original;status(error.message);}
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
  function handoffNotes(records=readHandoffs(),data=null){
    const notes=Object.entries(records).map(([key,r])=>{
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
      return '<li>'+esc([r.source,r.description,'revision '+r.revision,...states].join(' · '))+'</li>';
    });
    return notes.length?'<h3>Transferred inputs</h3><ul>'+notes.join('')+'</ul>':'';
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
  return {cpuToPower,cpuToPcb,elementToTool,runLocalSpice,traceHandoff,handoffNotes};
})();
