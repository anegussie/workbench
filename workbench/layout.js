// Keep one live view per workspace. Closing a shortcut leaves the design intact.
const workLayout=(()=>{
  const undo=[],redo=[];
  let tabs=[],before,ready=false;
  const settings=(()=>{
    try{return JSON.parse(localStorage.getItem('pt.layout.v2'))||{}}catch{return {}}
  })();
  const views={
    ic:['ota','corners','schematics','results','review'],
    cpu:['sim','schematic','waves','cache','rtl'],
    gpu:['dashboard','kernels','occupancy','warps','memory'],
    ana:['chain','filter','tia','budget','adc'],
    dsp:['chain','sandbox','fir','iir','rtos']
  };
  let current='', frame=0;
  const profile=()=>Object.hasOwn(views,current)?((settings.designs??={})[current]??={}):settings;
  function style(){
    document.body.dataset.theme=settings.theme||'dark';
    document.body.classList.toggle('dense',settings.density==='compact');
    ui('navigation').style.zoom=document.querySelector('main').style.zoom=
      ['90','100','110','120'].includes(settings.scale)?settings.scale+'%':'100%';
    for(const side of ['left','right']){
      const px=profile()[side]??settings[side];
      if(Number.isFinite(px))document.body.style.setProperty('--'+side,px+'px');
      else document.body.style.removeProperty('--'+side);
    }
  }
  function save(){
    try{localStorage.setItem('pt.layout.v2',JSON.stringify(settings))}catch{}
    style();
  }
  function resize(id,side,low,high){
    const grip=ui(id);
    const start=()=>grip.parentNode.getBoundingClientRect().width;
    const dir=side==='left'?1:-1;
    const set=n=>{
      profile()[side]=Math.round(Math.max(low,Math.min(n,high)));
      grip.setAttribute('aria-valuenow',profile()[side]);
      style();
    };
    grip.setAttribute('aria-valuemin',low);
    grip.setAttribute('aria-valuemax',high);
    grip.onpointerdown=e=>{
      const x=e.clientX,w=start();
      grip.setPointerCapture(e.pointerId);
      grip.onpointermove=ev=>set(w+dir*(ev.clientX-x));
    };
    grip.onlostpointercapture=()=>{grip.onpointermove=null;save()};
    grip.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();
      set(start()+dir*(e.key==='ArrowLeft'?-12:12));save();
    };
  }
  function editButtons(){
    ui('editUndo').disabled=!undo.length;
    ui('editRedo').disabled=!redo.length;
  }
  function apply(from,to){
    const change=from.at(-1);
    if(!change)return;
    const el=change.el;
    if(!el.isConnected || !el.getClientRects().length || el.value!==change.after){
      ui('projectStatus').textContent='Return to the edited input to undo.';
      return;
    }
    from.pop();
    el.value=change.before;
    fireField(el);
    el.scrollIntoView({block:'nearest'});
    to.push({el,before:change.after,after:change.before});
    editButtons();
  }
  function history(){
    const eligible='#tools-view .calc input[type=number],#studyInputs input[type=number],#dbRules input[type=number]';
    document.addEventListener('focusin',e=>{
      if(e.target.matches(eligible))before={el:e.target,value:e.target.value};
    });
    document.addEventListener('change',e=>{
      if(!e.isTrusted || before?.el!==e.target || before.value===e.target.value)return;
      undo.push({el:e.target,before:before.value,after:e.target.value});
      before.value=e.target.value;
      if(undo.length>60)undo.shift();
      redo.length=0;editButtons();
    },true);
    ui('editUndo').onclick=()=>apply(undo,redo);
    ui('editRedo').onclick=()=>apply(redo,undo);
    editButtons();
  }
  const observer=new MutationObserver(queueInspector);
  function queueInspector(){
    if(frame||ui('projectPanel').hidden||!views[current])return;
    frame=requestAnimationFrame(()=>{frame=0;context();});
  }
  function context(){
    const tab=current, box=ui('designInspector');
    if(ui('projectPanel').hidden||!views[tab]){box.hidden=true;return;}
    const root=ui(tab+'-view'), bench=benches[tab], task={ic:icTask,cpu:cpuTask,gpu:gpuTask,ana:anaTask,dsp:dspTask}[tab];
    const label=bench.tasks[task]?.label||task;
    let title=label, note='', metrics=[], fields=[];
    const read=selector=>root.querySelector(selector)?.textContent.trim()||'';
    if(tab==='ic'){
      const inspector=root.querySelector('#icInspector');
      if(inspector){
        title=read('#icInspector h3');
        metrics=Array.from(inspector.querySelectorAll('dt'),dt=>[dt.textContent,dt.nextElementSibling?.textContent]);
        note=read('#icInspector small:last-child');
        fields=[...inspector.querySelectorAll('[data-linked]')];
      }else{
        metrics=[['Process',icState.kit?.name||icState.node||icState.profile],['Supply',icFmt(icState.values.vdd)+' V'],['Temperature',icFmt(icState.values.temp)+' °C']];
        note='Select an OTA device for bias, dimensions and operating region.';
      }
    }else if(tab==='cpu'){
      title=read('#cpuDiagram h4')||cpuState.isa;
      note=read('#cpuDiagram output')||read('#dgDock .dg-focus h4');
      metrics=[['Clock',cpuState.targetMhz+' MHz'],['Stages',cpuState.stages],
        ...Array.from(root.querySelectorAll('#cpuDiagram tbody tr'),r=>[r.cells[0].textContent,r.cells[1].textContent])];
      if(read('#cpuDiagram p'))metrics.push(['Execution',read('#cpuDiagram p')]);
    }else if(tab==='gpu'){
      const r=gpuResult(gpuState);
      title=r.k.name;
      metrics=[['Compute units',gpuState.cus],['Resident warps',r.occ.activeWarps],['Occupancy',icFmt(100*r.occ.occupancy)+'%'],['Limiter',r.occ.limiter],['Roofline bound',r.bound],['Est. power',icFmt(r.powerW)+' W']];
      note=r.occ.why;
    }else if(tab==='ana'){
      const chain=anaChainEvaluate(anaState), row=chain.rows.find(r=>r.task===task);
      title=row?.label||label;
      if(row)metrics=[['Stage output',icFmt(row.levelMv)+' mV'],['Stage status',row.status]];
      metrics.push(['Chain ENOB',icFmt(chain.enob)+' bits'],['Chain bandwidth',chain.bwFinite?icFmt(chain.bwHz)+' Hz':'Unlimited']);
      note='Estimated signal chain · '+chain.rows.map(r=>r.label).join(' → ');
    }else{
      const probe=root.querySelector('#dspProbe [data-probe][aria-pressed=true]');
      title=probe?'Probe · '+probe.dataset.probe.toUpperCase():label;
      metrics=[['Design rate',icFmt(dspState.fs)+' Hz'],['Input',dspState.bitsIn+' bits'],['Coefficients',dspState.bitsCoef+' bits'],['Accumulator',dspState.bitsAcc+' bits']];
      note=probe?probe.dataset.probe.toUpperCase()+' · '+probe.querySelector('small').textContent+' · '+(ui('dspProbe').dataset.probeInfo||''):read('#dspProbeRoute .probe-route');
    }
    if(!fields.length)fields=[...root.querySelectorAll('input[type=number]:enabled')].filter(el=>el.getClientRects().length).slice(0,5);
    const checks=(tab==='ic'?icCheckAll(icState).checks:tab==='ana'?anaVerificationChecks(anaState).map(r=>({task:r.t,name:r.name,status:r.st,calc:r.val,target:r.tgt})):
      tab==='dsp'?[...dspPipelineChecks(dspState).checks,...dspCheckAll(dspState).checks]:WorkbenchHub.chipChecks(tab,tab==='gpu'?gpuState:cpuState))
      .filter(r=>r.status!=='pass').sort((a,b)=>Number(b.task===task)-Number(a.task===task)).slice(0,3);
    const html='<h3>'+esc(tabName(tab))+' · Inspect</h3><nav aria-label="Design views">'+views[tab].filter(k=>bench.tasks[k]).map(k=>
      '<button data-view-task="'+k+'"'+(k===task?' aria-current="page"':'')+'>'+esc(bench.tasks[k].label)+'</button>').join('')+
      '</nav><h4>'+esc(title)+'</h4><dl>'+metrics.map(([k,v])=>'<dt>'+esc(k)+'</dt><dd>'+esc(v??'—')+'</dd>').join('')+
      '</dl><p>'+esc(note||'')+'</p>'+fields.map((el,i)=>'<button class="desk-link" data-field-at="'+i+'">'+
        esc(el.getAttribute('aria-label')||el.closest('label')?.textContent.trim()||el.id)+' · '+esc(el.value)+' ↗</button>').join('')+
      (checks.length?'<h4>Check limits</h4>':'')+checks.map((r,i)=>'<button class="desk-link" data-limit-at="'+i+'">'+esc(r.name)+
        '<br><small>'+esc(r.calc??r.calcText??'—')+' vs '+esc(r.target??r.targetText??'—')+'</small></button>').join('')+
      '<button data-open-review>Project verification →</button>';
    box.hidden=false;
    if(box.innerHTML!==html)box.innerHTML=html;
    box.onclick=e=>{
      const b=e.target.closest('button');
      if(!b)return;
      if(innerWidth<1180)inspect(false);
      const f=fields[b.dataset.fieldAt], row=checks[b.dataset.limitAt];
      if(f){f.focus();f.scrollIntoView({block:'center'});}
      else if(row)WorkbenchHub.gotoProblem(tab,row.task,row.focus||WorkbenchHub.problemFocusFor(tab,row.task,row.name),row.key);
      else if(b.dataset.viewTask)bench.go(b.dataset.viewTask);
      else ui('openVerification').click();
    };
  }
  function inspect(open){
    if(open && !ui('inspector').hidden)setInspector(false);
    ui('projectPanel').hidden=!open;
    document.body.classList.toggle('panel-open',open);
    ui('showProjectPanel').setAttribute('aria-expanded',String(open));
    observer.disconnect();
    if(!open)return;
    if(views[current])observer.observe(ui(current+'-view'),{childList:true,subtree:true,characterData:true});
    context();
    const meta=projectFiles.meta();
    ui('projectSummary').textContent=meta.name+' · '+meta.rev;
    ui('projectNotes').textContent=meta.requirements||'Add project requirements in Projects.';
    ui('projectParams').textContent=[meta.shared.length?'Length '+meta.shared.length+' mm':'',
      meta.shared.area?'Area '+meta.shared.area+' mm²':''].filter(Boolean).join(' · ')||'No shared geometry';
    ui('panelTools').innerHTML='';
    for(const name of recentTools){
      const b=document.createElement('button');
      b.textContent=name;
      b.onclick=()=>{if(innerWidth<1100)inspect(false);launchCalc(name)};
      ui('panelTools').append(b);
    }
    ui('showRecords').textContent='Design sheet · '+designSheet.length;
  }
  function bind(){
    ready=true;
    try{tabs=JSON.parse(sessionStorage.getItem('pt.openTabs'))?.filter(t=>TABS.includes(t))||[]}catch{}
    ui('projectHome').onclick=()=>switchTab('projects');
    function toggle(open){
      if(views[current]&&innerWidth>=1180){profile().open=open;save();}
      inspect(open);
    }
    ui('showProjectPanel').onclick=()=>toggle(ui('projectPanel').hidden);
    ui('panelClose').onclick=()=>toggle(false);
    document.addEventListener('change',queueInspector);
    ui('showRecords').onclick=()=>{inspect(false);launchCalc('Design sheet')};
    ui('panelProject').onclick=()=>{inspect(false);switchTab('projects')};
    for(const el of document.querySelectorAll('[data-appearance]')){
      const k=el.dataset.appearance;
      if([...el.options].some(o=>o.value===settings[k]))el.value=settings[k];
      el.onchange=()=>{settings[k]=el.value;save()};
    }
    style();history();
    resize('navGrip','left',184,316);
    resize('panelGrip','right',240,430);
  }
  function render(tab){
    if(!ready)return;
    if(!tabs.includes(tab))tabs.push(tab);
    try{sessionStorage.setItem('pt.openTabs',JSON.stringify(tabs))}catch{}
    const meta=projectFiles.meta();
    const title=projectFiles.active()?meta.name+' · '+meta.rev:'Local workspace';
    ui('projectHome').textContent=title;
    ui('projectHome').title=title;
    const host=ui('openViews');
    host.replaceChildren();
    for(const key of tabs){
      const group=document.createElement('span'), b=document.createElement('button');
      b.textContent=tabName(key);
      b.onclick=()=>switchTab(key);
      if(tab===key)b.setAttribute('aria-current','page');
      group.append(b);
      if(tabs.length>1){
        const close=document.createElement('button');
        close.textContent='×';close.setAttribute('aria-label','Close '+tabName(key));
        close.onclick=()=>{
          tabs=tabs.filter(t=>t!==key);
          if(tab===key)switchTab(tabs.at(-1));else render(tab);
        };
        group.append(close);
      }
      host.append(group);
      if(tab===key)host.scrollLeft=Math.max(0,group.offsetLeft+group.offsetWidth-host.clientWidth);
    }
    const changed=current!==tab, wasDesign=!!views[current];
    current=tab;
    if(changed){
      style();
      ui('showProjectPanel').textContent=views[tab]?'Inspect':'Workspace ⚙';
      ui('showProjectPanel').title=views[tab]?'Inspect design and adjust workspace':'Project and display settings';
      if(views[tab]||wasDesign)inspect(!!views[tab]&&innerWidth>=1180&&!!profile().open);
    }else if(!ui('projectPanel').hidden)inspect(true);
    for(const stack of [undo,redo])while(stack.length&&!stack.at(-1).el.isConnected)stack.pop();
    editButtons();
  }
  return {bind,render};
})();
