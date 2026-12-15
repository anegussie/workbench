// A named project occupies one storage key. The original workspace retains
// its legacy keys. Each tab chooses a project independently.
const projectFiles=(()=>{
  const prefix='pt.project.v2.', pointer='pt.active.v2';
  let key='', file=null;
  try{
    const id=sessionStorage.getItem(pointer);
    if(id?.startsWith(prefix)){
      const data=JSON.parse(localStorage.getItem(id));
      if(data?.format==='WORKBENCH-2'){key=id;file=data}
    }
  }catch{}
  function warn(){
    const s=document.getElementById('projectStatus');
    if(s) s.textContent='Storage failed · export a copy';
  }
  function put(data){
    try{
      const stored=JSON.parse(localStorage.getItem(key));
      if(!stored || stored.edit!==file.edit) throw Error('Changed in another tab. Reopen or export this copy.');
      data.edit=file.edit+1;
      localStorage.setItem(key,JSON.stringify(data));
      file=data;
    }catch(e){warn();throw e}
  }
  function getItem(k){
    if(!file) return localStorage.getItem(k);
    return Object.hasOwn(file.data,k)?JSON.stringify(file.data[k]):null;
  }
  function setItem(k,v){
    try{
      if(file) put({...file,data:{...file.data,[k]:JSON.parse(v)}});
      else localStorage.setItem(k,v);
    }catch(e){warn();throw e}
  }
  function list(){
    const found=[];
    try{
      for(let i=0;i<localStorage.length;i++){
        const id=localStorage.key(i);
        if(!id.startsWith(prefix))continue;
        const item=JSON.parse(localStorage.getItem(id));
        found.push([id,item.name+' · '+item.rev]);
      }
    }catch{warn()}
    return found;
  }
  function meta(){
    return file || {name:'Local workspace',rev:'A',requirements:'',shared:{}};
  }
  function capture(){
    const data={};
    for(const k of [icStorage,icProjKey,boardKey,boardProjKey,dspKey,dspProjKey,antKey,antProjKey,'pt.ana.v1','ptStudio1','pt.cpu.sheets.1','pt.cpu.rtl.1','pt.cpu.rtl.1.programs','pt.cpu.rtl.1.runs',SHEET_KEY,TOOLS_KEY,'pt.library.v1']){
      const raw=getItem(k);
      if(raw!==null) data[k]=JSON.parse(raw);
    }
    for(const [primary,bank,current,projects,activeId,prop] of [
      [icStorage,icProjKey,icState,icProjects,icActiveProjId,'state'],
      [boardKey,boardProjKey,board,boardProjects,boardActiveProjId,'board'],
      [dspKey,dspProjKey,dspState,dspProjects,dspActiveProjId,'state'],
      [antKey,antProjKey,antState,antProjects,antActiveProjId,'state']
    ]){
      data[primary]=current;
      data[bank]={activeId,projects:projects.map(p=>p.id===activeId?{...p,[prop]:current}:p)};
    }
    data['pt.ana.v1']=anaState;
    data.ptStudio1=SchematicStudio.snapshot();
    data[SHEET_KEY]=designSheet;
    if(document.querySelector('#tools-view .calc-grid')) data[TOOLS_KEY]=toolsSnapshot();
    return {...meta(),format:'WORKBENCH-2',edit:0,data};
  }
  function activate(id){
    if(id && (!id.startsWith(prefix)||!localStorage.getItem(id))) throw Error('Project unavailable');
    sessionStorage.setItem(pointer,id);
    pendingHash=null;
    history.replaceState(null,'',location.pathname+'#t=projects');
    location.reload();
  }
  function create(data){
    const id=prefix+crypto.randomUUID();
    localStorage.setItem(id,JSON.stringify({...data,edit:0}));
    activate(id);
  }
  function parse(text){
    const invalid=()=>{throw Error('Invalid project file. The current workspace is unchanged.')};
    if(text.length>5000000) invalid();
    const source=JSON.parse(text,(k,v)=>{
      if(['__proto__','constructor','prototype'].includes(k))invalid();
      if(typeof v==='number' && !Number.isFinite(v))invalid();
      return v;
    });
    const d=source?.data;
    if(source?.format!=='WORKBENCH-2'||!d||typeof source.name!=='string'||!source.name.trim()||
      typeof source.rev!=='string'||typeof source.requirements!=='string') invalid();
    const data={};
    function check(x){
      if(typeof x==='string' && /[<>"]/.test(x))invalid();
      if(x && typeof x==='object') for(const [k,v] of Object.entries(x)){
        if(/[<>"]/.test(k))invalid();
        check(v);
      }
    }
    for(const [primary,bank,prop,validate] of [
      [icStorage,icProjKey,'state',icValidate],[boardKey,boardProjKey,'board',boardValidate],
      [dspKey,dspProjKey,'state',dspValidate],[antKey,antProjKey,'state',antValidate]
    ]){
      const b=d[bank];
      if(!Array.isArray(b?.projects)||!b.projects.some(p=>p.id===b.activeId)) invalid();
      check(b);
      for(const p of b.projects){
        if(typeof p.id!=='string')invalid();
        p[prop]=validate(p[prop]);
      }
      data[bank]=b;
      data[primary]=b.projects.find(p=>p.id===b.activeId)[prop];
    }
    check(d['pt.ana.v1']);
    data['pt.ana.v1']=anaValidate(d['pt.ana.v1']);
    const studio=d.ptStudio1;
    if(!Array.isArray(studio?.projects)||!Number.isInteger(studio.active)||!studio.projects[studio.active])invalid();
    check(studio);
    for(const s of studio.projects){
      if(!Array.isArray(s.parts)||!Array.isArray(s.probes)||!Array.isArray(s.wires)||
        s.parts.length>2000||!s.parts.every(p=>Object.hasOwn(StudioParts.types,p.t)))invalid();
      StudioParts.connect(s);
    }
    data.ptStudio1=studio;
    if(d['pt.cpu.sheets.1']!=null){
      if(typeof Digital!=='undefined') data['pt.cpu.sheets.1']=Digital.validate(d['pt.cpu.sheets.1']);
    }
    // RTL is plain editor text. Imported copies are never selected or run on load.
    const rtl='pt.cpu.rtl.1',copy=d[rtl],programs=d[rtl+'.programs'],runs=d[rtl+'.runs'];
    if(copy!=null){
      if(!['reference','schematic'].includes(copy.origin)||typeof copy.base!=='string'||typeof copy.text!=='string')invalid();
      data[rtl]=copy;
    }
    if(programs!=null){
      if(!Array.isArray(programs)||!programs.every(c=>typeof c?.id==='string'&&/^case-\d+$/.test(c.id)&&
          typeof c.name==='string'&&typeof c.asm==='string'&&['RV32I','RV32IM'].includes(c.isa))||
          new Set(programs.map(c=>c.id)).size!==programs.length)invalid();
      data[rtl+'.programs']=programs;
    }
    if(runs!=null){
      if(!Array.isArray(runs)||runs.length>30||!runs.every(h=>typeof h?.name==='string'&&typeof h.time==='string'&&
          ['reference','schematic','draft'].includes(h.mode)&&['pass','fail','skipped'].includes(h.status)&&
          [h.rtl,h.bench].every(v=>v==null||typeof v==='string')))invalid();
      data[rtl+'.runs']=runs;
    }
    const sheet=d[SHEET_KEY];
    if(!Array.isArray(sheet)||sheet.length>200)invalid();
    for(const e of sheet){
      if(!['title','verdict','inputs','notes','cls'].every(k=>typeof e[k]==='string'))invalid();
      if(e.study && (!e.study.values||!isNum(e.study.result)||typeof e.study.name!=='string'))invalid();
    }
    data[SHEET_KEY]=sheet;
    const grades=d['pt.library.v1']||[];
    if(!Array.isArray(grades)||grades.length>100||!grades.every(g=>validGrade(g,true)))invalid();
    data['pt.library.v1']=grades;
    const tools=d[TOOLS_KEY]||{};
    if(typeof tools!=='object'||Array.isArray(tools)||!Object.values(tools).every(v=>typeof v==='string'||isNum(v)))invalid();
    data[TOOLS_KEY]=tools;
    const shared=source.shared||{};
    for(const k of ['length','area'])if(shared[k]!=null&&!(isNum(shared[k])&&shared[k]>0))invalid();
    if(new Set(grades.map(g=>g[0].toLowerCase())).size!==grades.length)invalid();
    return {format:source.format,name:source.name.slice(0,71)+' (import)',rev:source.rev.slice(0,24),
      requirements:source.requirements.slice(0,4000),shared:{length:shared.length,area:shared.area},data};
  }
  function buildReport(snap){
    const m=snap||capture(),rows=[];
    if(typeof cpuEvaluate==='function'&&typeof cpuState!=='undefined'){
      const e=cpuEvaluate(cpuState);
      rows.push(['CPU Core',cpuState.isa+' · '+cpuState.stages+'-stage @ '+cpuState.targetMhz+' MHz ('+e.nd.name+')',
        'fmax '+e.fmaxMhz.toFixed(0)+' MHz · '+e.totalMw.toFixed(2)+' mW · '+e.totalAreaMm2.toFixed(3)+' mm²',e.timingPass?'PASS':'FAIL']);
    }
    if(typeof icEvaluate==='function'&&typeof icState!=='undefined'){
      const e=icEvaluate(icState);
      rows.push(['IC Analog OTA',icState.node+' · '+(icState.topology||'miller'),
        'Gain '+(e.dcGainDb||0).toFixed(1)+' dB · UGF '+(e.ugfMhz||0).toFixed(1)+' MHz · PM '+(e.pmDeg||0).toFixed(1)+'°',e.pass?'PASS':'CHECK']);
    }
    if(typeof board!=='undefined') rows.push(['PCB Stackup',(board.layers||4)+'-layer · '+((board.er||4.2))+' εr','Z0 target '+(board.z0Target||50)+' Ω','INFO']);
    if(typeof anaState!=='undefined') rows.push(['Analog Chain','SMPS '+(anaState.smps?.vout||3.3)+' V / '+(anaState.smps?.ioutA||1)+' A','Filter fc '+(anaState.filter?.fcHz||1000)+' Hz','INFO']);
    const tr=rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(String(c))+'</td>').join('')+'</tr>').join('');
    const ds=(m.data[SHEET_KEY]||[]).map(e=>'<tr><td>'+esc(e.title)+'</td><td>'+esc(e.inputs)+'</td><td>'+esc(e.verdict)+'</td></tr>').join('');
    const svgs=[['CPU Datapath','#cpu-view svg'],['Analog Plot','#ana-view svg'],['RF Plot','#ant-view svg'],['Schematic Studio','#studio-view svg']]
      .map(([lbl,sel])=>{const el=document.querySelector(sel);return el?'<h3>'+lbl+'</h3><div style="background:#101622;padding:8px;border-radius:8px;overflow:auto">'+el.outerHTML+'</div>':'';}).join('');
    return '<!doctype html><html><head><meta charset="utf-8"><title>Design Review · '+esc(m.name)+'</title>'+
      '<style>body{font-family:system-ui,sans-serif;max-width:920px;margin:24px auto;padding:0 16px;color:#111}table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ccc;padding:7px 9px;text-align:left;font-size:13px}th{background:#f4f4f6}svg{max-width:100%;height:auto}@media print{body{margin:0}}</style></head><body>'+
      '<h1>Engineering Design Review — '+esc(m.name)+' ('+esc(m.rev)+')</h1>'+
      (m.requirements?'<p><strong>Requirements:</strong> '+esc(m.requirements)+'</p>':'')+
      '<h2>Multi-Domain Summary</h2><table><thead><tr><th>Domain</th><th>Configuration</th><th>Key Metrics</th><th>Status</th></tr></thead><tbody>'+tr+'</tbody></table>'+
      (ds?'<h2>Design Sheet Log</h2><table><thead><tr><th>Item</th><th>Inputs</th><th>Verdict</th></tr></thead><tbody>'+ds+'</tbody></table>':'')+
      (svgs?'<h2>Embedded Visuals</h2>'+svgs:'')+
      '</body></html>';
  }
  function compareRows(otherId){
    if(!otherId)return '';
    let o;try{o=JSON.parse(localStorage.getItem(otherId));}catch{return '';}
    if(!o?.data)return '';
    const cur=capture(),a=cur.data,b=o.data;
    const rows=[
      ['IC Node',a[icStorage]?.node||'—',b[icStorage]?.node||'—'],
      ['PCB Layers',(a[boardKey]?.layers||'—')+'L',(b[boardKey]?.layers||'—')+'L'],
      ['Analog SMPS',(a['pt.ana.v1']?.smps?.vout||'—')+' V',(b['pt.ana.v1']?.smps?.vout||'—')+' V'],
      ['CPU Sheets',String((a['pt.cpu.sheets.1']||[]).length),String((b['pt.cpu.sheets.1']||[]).length)],
      ['Studio Projects',String((a.ptStudio1?.projects||[]).length),String((b.ptStudio1?.projects||[]).length)],
      ['Design Sheet',String((a[SHEET_KEY]||[]).length),String((b[SHEET_KEY]||[]).length)]
    ];
    return '<table><thead><tr><th>Metric</th><th>'+esc(cur.name)+'</th><th>'+esc(o.name)+'</th></tr></thead><tbody>'+
      rows.map(r=>'<tr>'+r.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
  }
  function display(host){
    const m=meta();
    host.innerHTML='<div class="pj-line"><b>'+esc(m.name)+'</b><span>'+esc(m.rev)+'</span>'+
      '<button data-act="export">Export JSON</button><button data-act="report">Review HTML</button><button data-act="import">Import copy</button>'+
      '<input hidden type="file" aria-label="Project archive" accept=".json" data-archive></div>'+
      '<div class="pj-line"><label>Open project <select aria-label="Open project" data-open>'+
      [['','Local workspace'],...list()].map(([k,n])=>'<option value="'+esc(k)+'" '+(k===key?'selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select></label><button data-act="open">Open</button></div>'+
      '<div class="pj-line"><label>Project name <input aria-label="Project name" maxlength="80" data-name value="'+esc(file?m.name:'')+'" placeholder="New project"></label>'+
      '<label>Revision <input aria-label="Revision" maxlength="24" data-rev value="'+esc(m.rev)+'"></label></div>'+
      '<label>Requirements<textarea aria-label="Requirements" maxlength="4000" data-notes rows="2">'+esc(m.requirements)+'</textarea></label>'+
      '<details><summary>Shared geometry · optional</summary><p>Apply length and area to material studies, wire length and heat loss. Saved results stay unchanged.</p>'+
      '<div class="pj-line">'+['length','area'].map(k=>'<label>'+(k==='length'?'Length (mm)':'Area (mm²)')+' <input data-param="'+k+'" aria-label="Shared '+k+'" inputmode="decimal" value="'+(m.shared[k]??'')+'"></label>').join('')+'</div></details>'+
      '<div class="pj-line"><button data-act="copy" class="primary">Create from current</button>'+
      (file?'<button data-act="save">Apply changes</button>':'')+'<span role="status"></span></div>'+
      (list().length?'<div class="pj-line"><label>Compare with <select data-cmp><option value="">Select saved project…</option>'+
        list().map(([k,n])=>'<option value="'+esc(k)+'">'+esc(n)+'</option>').join('')+'</select></label></div><div data-cmpout></div>':'')+
      '<p>Creating a copy includes all six design workspaces, CPU sheets, calculator inputs, the design sheet and custom grades. Imports open separately.</p>';
    const q=selector=>host.querySelector(selector);
    const status=msg=>q('[role=status]').textContent=msg;
    let dirty=false;
    host.oninput=e=>{
      if(e.target.matches('[data-open],[data-archive]'))return;
      dirty=true;status('Unapplied changes');
    };
    const read=()=>{
      const name=q('[data-name]').value.trim(),rev=q('[data-rev]').value.trim();
      if(!name || !rev) throw Error('Enter a name and revision.');
      const next={...capture(),name,rev,requirements:q('textarea').value,shared:{}};
      for(const el of host.querySelectorAll('[data-param]')){
        if(!el.value.trim())continue;
        const n=Number(el.value);
        if(!isNum(n)||n<=0||n>1e9) throw Error('Use positive dimensions up to 10⁹.');
        next.shared[el.dataset.param]=n;
      }
      const t=next.data[TOOLS_KEY]||={};
      const {length,area}=next.shared;
      if(length)Object.assign(t,{wireL:String(length/1000),insD:String(length)});
      if(area)t.insA=String(area/1e6);
      return next;
    };
    host.onclick=e=>{
      const act=e.target.dataset.act;
      try{
        if(act==='open')activate(q('[data-open]').value);
        if(act==='copy')create(read());
        if(act==='save'){
          const next=read();
          put(next);
          clearTimeout(toolsSaveTimer);
          window.removeEventListener('pagehide',saveToolsState);
          activate(key);
        }
        if(act==='export') downloadText('workbench-project.json',JSON.stringify(dirty?read():capture(),null,2),'application/json');
        if(act==='report') downloadText('design-review.html',buildReport(dirty?read():capture()),'text/html');
        if(act==='import') q('[data-archive]').click();
      }catch(err){status(err.message)}
    };
    q('[data-archive]').onchange=async e=>{
      const input=e.target,upload=input.files[0];
      if(!upload)return;
      try{create(parse(await upload.text()))}catch(err){status(err.message)}
      input.value='';
    };
    const cmpSel=q('[data-cmp]');
    if(cmpSel) cmpSel.onchange=e=>{q('[data-cmpout]').innerHTML=compareRows(e.target.value);};
  }
  return {getItem,setItem,display,meta,parse,capture,report:buildReport,active:()=>!!key};
})();
