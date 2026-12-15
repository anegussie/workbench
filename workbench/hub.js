// Cross-domain hardware handoffs (CPU -> Power/PCB, Elements -> PCB/RF) and opt-in local ngspice bridge.
const WorkbenchHub=(()=>{
  function switchTo(tab){
    const el=document.querySelector('#navigation .tab[data-tab="'+tab+'"]');
    if(el) el.click();
  }
  function cpuToPower(){
    if(typeof cpuEvaluate!=='function'||typeof anaState==='undefined')return;
    const ev=cpuEvaluate(cpuState);
    if(anaState.smps){
      anaState.smps.vout=ev.nd.vdd;
      anaState.smps.vin=Math.max(3.3,Math.ceil(ev.nd.vdd*2));
      anaState.smps.ioutA=Math.max(0.05,+(ev.totalMw/(ev.nd.vdd*1000)).toFixed(3));
    }
    if(typeof anaTask!=='undefined') anaTask='smps';
    switchTo('ana');
    if(typeof renderAna==='function') renderAna();
  }
  function cpuToPcb(){
    if(typeof cpuEvaluate!=='function'||typeof board==='undefined')return;
    const ev=cpuEvaluate(cpuState);
    if(board){
      if('fMhz' in board) board.fMhz=cpuState.targetMhz;
      if('iA' in board) board.iA=Math.max(0.05,+(ev.totalMw/(ev.nd.vdd*1000)).toFixed(3));
    }
    switchTo('pcb');
  }
  function elementToTool(el,target){
    if(!el)return;
    if(target==='pcb'&&typeof board!=='undefined'){
      if('metal' in board) board.metal=el.s;
      if('sigma' in board&&el.cond) board.sigma=el.cond;
    }
    if(target==='ant'&&typeof antState!=='undefined'&&antState.wire&&el.cond){
      antState.wire.sigma=el.cond;
    }
    switchTo(target);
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
  return {cpuToPower,cpuToPcb,elementToTool,runLocalSpice};
})();
