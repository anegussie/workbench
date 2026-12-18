// The local tools behind the optional loopback bridge (scripts/wb-bridge.cjs): whether it is running, and which of
// its tools it found. Buttons that need a tool carry data-needs="ngspice" (several are space separated); they are
// dimmed while that tool is known to be missing, and a click on one checks again before it runs or explains what is
// missing. The bridge is asked only on 127.0.0.1, only from the design workspaces, and never in the background:
// when one of them opens, when the window regains focus there, and on request.
// Top-level functions, so the bundle can pool their text; they run only after boot.
const wbStart='node scripts/wb-bridge.cjs --port 8765';
const wbNow={state:'unknown',health:null,at:0,pending:null,want:''};
// id, name, what it is used for, and whether the health report has it: true, false, or undefined when an older
// bridge does not report it. Only a tool reported missing holds a button back.
function wbTools(){
  return [
    ['ngspice','ngspice','IC and board circuit simulation',h=>h.ngspice],
    ['iverilog','Icarus Verilog','RTL simulation and test programs',h=>h.iverilog],
    ['verilator','Verilator','RTL lint',h=>h.verilator],
    ['yosys','Yosys','Synthesis, formal checks and design sweeps',h=>h.yosys],
    ['sta','OpenSTA','Timing after synthesis',h=>h.sta],
    ['cells','SKY130 or GF180 cells','CPU synthesis on foundry cells',h=>h.cpuCells&&!!(h.cpuCells.sky130||h.cpuCells.gf180)],
    ['layout','Magic, Netgen and the SKY130 PDK','Layout DRC, LVS and extraction',h=>h.magic===undefined?undefined:!!(h.magic&&h.netgen&&h.layoutPdk)]
  ];
}
function wbHas(id){
  if(wbNow.state!=='online') return false;
  const t=wbTools().find(t=>t[0]===id);
  return !t||t[3](wbNow.health)!==false;
}
function wbMissing(needs){ return String(needs||'').split(/\s+/).filter(Boolean).filter(id=>!wbHas(id)); }
function wbNames(ids){
  const a=ids.map(id=>wbTools().find(t=>t[0]===id)?.[1]||'the local bridge');
  return a.length<2?a.join(''):a.slice(0,-1).join(', ')+' and '+a.at(-1);
}
// What a button needs, in words, while it cannot run.
function wbReason(needs){
  const {state}=wbNow;
  if(state==='offline') return 'Needs the local bridge. Start it with: '+wbStart;
  if(state!=='online') return 'Runs through the local bridge on this computer';
  const m=wbMissing(needs);
  return m.length?'Needs '+wbNames(m)+' on this computer. Install it and restart the bridge.':'Runs on this computer through the local bridge';
}
function wbCheck(){
  if(wbNow.pending) return wbNow.pending;
  wbNow.state='checking'; wbPaint();
  wbNow.pending=(async()=>{
    const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),2500);
    try{
      const h=await (await fetch('http://127.0.0.1:8765/health',{signal:ctl.signal})).json();
      if(!h||h.service!=='wb-bridge') throw Error('not the workbench bridge');
      wbNow.health=h; wbNow.state='online';
    }catch{ wbNow.health=null; wbNow.state='offline'; }
    finally{ clearTimeout(timer); }
    wbNow.at=Date.now(); wbNow.pending=null; wbPaint();
    return wbNow.state;
  })();
  return wbNow.pending;
}
// A request to the bridge failed to connect: say so everywhere without asking again.
function wbOffline(){
  if(wbNow.state!=='offline'){ wbNow.state='offline'; wbNow.health=null; wbNow.at=Date.now(); wbPaint(); }
  return 'Local tools offline · start '+wbStart;
}
function wbPanelHtml(){
  const {state,health,at,want}=wbNow, tools=wbTools();
  const time=at?new Date(at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
  const head={unknown:'Not checked yet.',checking:'Checking…',offline:'The bridge is not running.',online:'Connected to the bridge on 127.0.0.1:8765.'}[state]+(time&&state!=='checking'?' Checked '+time+'.':'');
  return (want?'<p class="lt-want" role="alert">'+esc(want)+'</p>':'')+
    '<p class="lt-head">'+head+'</p>'+
    (state==='online'?'':'<p class="lt-start">Start it in a terminal in the project folder:</p><div class="lt-cmd"><code>'+wbStart+'</code><button type="button" data-lt-copy>Copy</button></div>')+
    '<table class="lt-tools"><tbody>'+tools.map(([id,label,use,test])=>{
      const v=state==='online'?test(health):null;
      return '<tr data-lt-tool="'+id+'"><td><b>'+label+'</b><small>'+use+'</small></td><td>'+(v===true?'<span class="lt-ok">Found</span>':v===false?'<span class="lt-miss">Missing</span>':
        v===undefined?'<span class="u-mut" title="This bridge does not report it. Restart it from this version of the workbench.">Not reported</span>':'<span class="u-mut">-</span>')+'</td></tr>';
    }).join('')+'</tbody></table>'+
    (state==='online'&&tools.some(t=>t[3](health)===false)?'<p class="lt-note">Install a missing tool and restart the bridge, or give its path, for example <code>--ngspice /path/to/ngspice</code>.</p>':'')+
    '<p class="lt-note">The bridge runs only on this computer. Nothing is sent anywhere else.</p>'+
    '<div class="lt-actions"><button type="button" data-lt-check'+(state==='checking'?' disabled':'')+'>Check again</button></div>';
}
function wbPaint(){
  const {state,health}=wbNow, tools=wbTools(), cls=document.body.classList;
  [...cls].filter(c=>c.startsWith('lt-')).forEach(c=>cls.remove(c));
  cls.add('lt-'+state);
  if(state==='online') for(const [id,,,test] of tools) if(test(health)===false) cls.add('lt-no-'+id);
  const box=document.getElementById('localTools');
  if(!box) return;
  const found=state==='online'?tools.filter(t=>t[3](health)===true).length:0;
  box.dataset.state=state;
  box.querySelector('[data-lt-label]').textContent={unknown:'Local tools',checking:'Checking tools…',offline:'Local tools offline',online:'Local tools '+found+'/'+tools.length}[state];
  box.querySelector('summary').title={unknown:'Local tools: not checked yet',checking:'Checking the local bridge',offline:'The local bridge is not running',online:found+' of '+tools.length+' local tools found'}[state];
  if(box.open) box.querySelector('.lt-panel').innerHTML=wbPanelHtml();
}
// Opens the panel with the reason a button could not run.
function wbExplain(el,m){
  const label=(el.getAttribute('aria-label')||el.textContent||'This action').trim().replace(/\s+/g,' ');
  wbNow.want='"'+label+'" needs '+(wbNow.state==='offline'?'the local bridge':wbNames(m))+'.';
  const box=document.getElementById('localTools');
  if(box){ box.hidden=false; box.open=true; wbPaint(); box.querySelector('summary').focus(); }
}
function wbVisible(tab){
  const box=document.getElementById('localTools');
  if(!box) return;
  box.hidden=!['ic','cpu','studio','ana'].includes(tab);
  if(!box.hidden&&(wbNow.state==='unknown'||Date.now()-wbNow.at>30000)) wbCheck();
}
function wbInit(){
  const box=document.getElementById('localTools');
  wbPaint();
  if(!box) return;
  box.addEventListener('toggle',()=>{ if(box.open){ if(wbNow.state!=='checking') wbCheck(); wbPaint(); } else wbNow.want=''; });
  box.addEventListener('click',e=>{
    if(e.target.closest('[data-lt-check]')){ wbNow.want=''; wbCheck(); }
    const copy=e.target.closest('[data-lt-copy]');
    if(copy) navigator.clipboard?.writeText(wbStart).then(()=>{ copy.textContent='Copied'; },()=>{});
  });
  document.addEventListener('keydown',e=>{ if(e.key==='Escape'&&box.open){ box.open=false; box.querySelector('summary').focus(); } });
  // The path, not the target: a click on Check again redraws the panel and detaches the button it hit.
  document.addEventListener('click',e=>{ if(box.open&&!e.composedPath().includes(box)) box.open=false; });
  window.addEventListener('focus',()=>{ if(!box.hidden&&wbNow.state!=='checking'&&Date.now()-wbNow.at>10000) wbCheck(); });
  // A button that needs a missing tool checks again first: it runs if the tool is there now, otherwise the panel says why.
  document.addEventListener('click',async e=>{
    const el=e.target.closest?.('[data-needs]');
    if(!el||el.dataset.ltPass||el.disabled||!wbMissing(el.dataset.needs).length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    await wbCheck();
    const m=wbMissing(el.dataset.needs);
    if(!m.length){ el.dataset.ltPass='1'; el.click(); delete el.dataset.ltPass; }
    else wbExplain(el,m);
  },true);
  document.addEventListener('mouseover',e=>{
    const el=e.target.closest?.('[data-needs]');
    if(!el) return;
    if(el.dataset.ltTitle==null) el.dataset.ltTitle=el.title||'';
    el.title=(el.dataset.ltTitle?el.dataset.ltTitle+'. ':'')+wbReason(el.dataset.needs);
  });
}
const WbBridge={check:wbCheck,offline:wbOffline,has:wbHas,missing:wbMissing,reason:wbReason,visible:wbVisible,init:wbInit,
  get state(){ return wbNow.state; },get health(){ return wbNow.health; }};
