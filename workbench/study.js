// Material studies use explicit SI inputs, independently of table display units.
const materialStudy={key:'e29',project:'sheet',open:false,axis:'length'};
const studyFields=[
  ['length','Path length (mm)',100],['area','Cross section (mm²)',10],
  ['tolerance','Length tolerance (%)',5],['temp','Temperature (°C)',20],
  ['alpha','Resistivity coefficient (1/K)',0],['span','Temperature span (± K)',20]
];
function projectChoices(){
  return [{key:'sheet',name:projectFiles.active()?projectFiles.meta().name:'Design sheet'},...projectList().map(p=>({
    key:p.tab+'-'+(p.id??p.name),name:tabName(p.tab)+' · '+p.name
  }))];
}
function projectPicker(){
  const projects=projectChoices();
  if(!projects.some(p=>p.key===materialStudy.project)) materialStudy.project='sheet';
  return '<label>Project <select aria-label="Project" class="study-project">'+projects.map(p=>
    '<option value="'+esc(p.key)+'"'+(p.key===materialStudy.project?' selected':'')+'>'+esc(p.name)+'</option>').join('')+'</select></label>';
}
function openMaterialStudy(el,axis){
  materialStudy.requested='e'+el.z;
  if(axis) materialStudy.requestedAxis=axis;
  materialStudy.open=true;
  switchTab('mats');
  ui('studyPick').focus();
}
function applyCalculator(title,values){
  launchCalc(title);
  for(const [k,v] of Object.entries(values)){
    ui(k).value=String(v);
    ui(k).dispatchEvent(new Event('input',{bubbles:true}));
  }
}
function prettyMeasurement(text){
  return text.replaceAll('g/cm3','g/cm³').replaceAll('W/m K','W/(m·K)').replaceAll('ohm m','Ω·m').replaceAll('mm2/s','mm²/s');
}
function inspectorActions(el){
  const box=ui('properties');
  const link=(label,action)=>{
    const b=document.createElement('button');
    b.textContent=label;
    b.onclick=action;
    box.append(b);
  };
  const caption=document.createElement('details');
  caption.className='wb-note';
  caption.innerHTML='<summary>Sources & conditions</summary><p>Screening data · <a href="'+esc(el.src)+'" target="_blank" rel="noopener">'+esc(el.n)+' reference</a> and Bowserinator dataset. Individual measurement citations are unavailable.</p>'+
    ['cond','res','bandgap','tc','mp','bp','rho','young','mohs'].filter(k=>isNum(el[k])).map(k=>'<p>'+esc(propLabel(k))+' · '+(k==='cond'?'Derived from resistivity':k==='res'?'Reference at 20 °C':'Compiled value · verify conditions')+'</p>').join('');
  box.append(caption);
  if(el.phase==='solid' && el.res>0) link('Wire resistance',()=>applyCalculator('Wire resistance and heating',{wireM:el.s}));
  if(CONDUCTORS.includes(el)) link('Skin depth',()=>applyCalculator('Skin depth and AC wire resistance',{skinM:el.s}));
  if(el.s==='Cu') link('PCB trace sizing',()=>boardGo('trace'));
  if(el.tc>0 || el.res>0) link('Resistance & sweeps',()=>openMaterialStudy(el));
  if(el.res>0) link('Resistivity vs. temperature',()=>openMaterialStudy(el,'temperature'));
  if(el.s==='Cu' || el.s==='Al') link('Compare Cu / Al',()=>{
    state.compare=[29,13];
    comparisonPrefs.mode='Electrical';
    ui('cp').classList.remove('active');
    renderTable();
    toggleCompare();
  });
  box.insertAdjacentHTML('beforeend','<div class="wb-row">'+projectPicker()+'</div>');
  box.querySelector('.study-project').onchange=e=>materialStudy.project=e.target.value;
  link('Save element',e=>{
    materialStudy.project=box.querySelector('.study-project').value;
    const ok=saveReference(el.n+' · '+el.s,'Element '+el.z+' · '+el.src,
      ['rho','tc','res','young'].filter(k=>isNum(el[k])).map(k=>propLabel(k)+' '+fmtVal(k,el[k])).join(' | '));
    e.target.textContent=ok?'Saved to design sheet':'Save failed · check browser storage';
  });
}
// Keep geometry at project scope. Coefficients belong to a specific conductor.
const studyDrafts=new Map();
function lastStudy(project=materialStudy.project){
  return designSheet.find(e=>e.project===project && e.study?.values)?.study;
}
function readStudyInputs(){
  const draft=studyDrafts.get(materialStudy.project);
  if(draft) return draft.values;
  if(lastStudy()) return lastStudy().values;
  try{return JSON.parse(projectFiles.getItem('pt.study.'+materialStudy.project))||{}}catch{return {}}
}
function restoreLastStudy(){
  const recent=designSheet.find(e=>e.study?.values && e.project);
  if(recent){
    materialStudy.project=recent.project;
    materialStudy.open=true;
  }
}
function studyPlot(points,unit,label){
  const low=Math.min(...points.map(p=>p.y)),high=Math.max(...points.map(p=>p.y));
  const fmt=v=>Number(v.toPrecision(4));
  const x=i=>92+i*22, y=v=>high===low?77:132-110*(v-low)/(high-low);
  return '<svg role="img" aria-label="'+esc(label)+'" viewBox="0 0 550 180" width="100%">'+
    '<path d="M92 20V136H532" fill="none" stroke="var(--muted)"/>'+
    '<polyline stroke="var(--cyan)" stroke-width="2.5" fill="none" points="'+points.map((p,i)=>x(i)+','+y(p.y)).join(' ')+'"/>'+
    points.map((p,i)=>'<circle r="'+(i===10?5:3)+'" cx="'+x(i)+'" cy="'+y(p.y)+'" fill="var(--cyan)"><title>'+fmt(p.x)+' '+label+' · '+fmt(p.y)+' '+unit+'</title></circle>').join('')+
    '<g fill="currentColor" font-size="13"><text x="4" y="17">'+unit+'</text>'+
    (low===high?[low]:[low,high]).map(v=>'<text x="4" y="'+(y(v)+6)+'">'+fmt(v)+'</text>').join('')+
    '<text x="92" y="158">'+fmt(points[0].x)+'</text><text x="530" y="158" text-anchor="end">'+fmt(points[20].x)+'</text>'+
    '<text x="312" y="158" text-anchor="middle">'+label+'</text></g></svg>';
}
function mountStudy(){
  const host=ui('materialStudy'), st=materialStudy;
  const choices=[
    ...MATERIALS.map((m,i)=>({id:'m'+i,name:m[0],k:m[9],grade:m,source:m[7]})),
    ...ELEMENTS.filter(e=>e.res>0 || e.tc>0).map(e=>({id:'e'+e.z,name:e.s+' · '+e.n,k:e.tc,r:e.res,source:e.src}))
  ];
  host.open=st.open;
  host.ontoggle=()=>st.open=host.open;
  host.innerHTML='<summary>Resistance, parameter sweeps & tolerances</summary>'+
    '<div class="wb-row">'+projectPicker()+'<label>Material <select id="studyPick" aria-label="Study material">'+choices.map(c=>'<option value="'+c.id+'">'+esc(c.name)+'</option>').join('')+'</select></label></div>'+
    '<div class="wb-row" id="studyInputs">'+studyFields.map(([k,label])=>'<label>'+label+' <input aria-label="'+label+'" type="number" step="any"  data-study="'+k+'"></label>').join('')+'</div>'+
    '<div class="wb-row"><label>Sweep <select id="studyAxis" aria-label="Sweep axis"><option value="length">Length · thermal</option><option value="wire">Length · electrical</option><option value="temperature">Temperature · electrical</option></select></label>'+
    '<button id="studyHeat">Open heat loss</button><button id="studyWire">Open wire calculator</button>'+
    '<button id="studySave" class="primary">Save revision</button></div>'+
    '<div id="studyResult" aria-live="polite"></div>';
  const pick=ui('studyPick'), axis=ui('studyAxis'), out=ui('studyResult');
  const inputs=[...host.querySelectorAll('[data-study]')];
  const alphaField=inputs.find(i=>i.dataset.study==='alpha');
  function setCoefficient(){
    const selected=choices.find(m=>m.id===pick.value);
    const draft=studyDrafts.get(st.project);
    const entry=designSheet.find(e=>e.project===st.project && e.study?.name===selected.name);
    const value=draft?.coefficients.get(selected.name)??entry?.study.values.alpha;
    alphaField.value=isNum(value)?value:0;
    alphaField.disabled=!(selected.r>0);
  }
  function populate(){
    const saved={...readStudyInputs(),...projectFiles.meta().shared}, record=studyDrafts.get(st.project)||lastStudy();
    pick.value=st.requested || choices.find(m=>m.name===record?.name)?.id || 'e29';
    delete st.requested;
    axis.value=st.requestedAxis||(['length','wire','temperature'].includes(record?.axis)?record.axis:'length');
    delete st.requestedAxis;
    inputs.forEach((input,i)=>input.value=isNum(saved[input.dataset.study])?saved[input.dataset.study]:studyFields[i][2]);
    setCoefficient();
    draw();
  }
  function draw(){
    const m=choices.find(c=>c.id===pick.value);
    st.key=m.id;
    const v=Object.fromEntries(inputs.map(input=>[input.dataset.study,input.valueAsNumber]));
    const {length,area,tolerance,temp,alpha,span}=v;
    const coefficients=studyDrafts.get(st.project)?.coefficients || new Map();
    coefficients.set(m.name,alpha);
    axis.options[0].disabled=!(m.k>0);
    axis.options[1].disabled=axis.options[2].disabled=!(m.r>0);
    if(axis.selectedOptions[0].disabled) axis.value=m.k>0?'length':'wire';
    st.axis=axis.value;
    studyDrafts.set(st.project,{values:v,axis:st.axis,name:m.name,coefficients});
    const thermal=st.axis==='length', heat=st.axis==='temperature';
    const el=!m.grade && elByZ(+m.id.slice(1));
    ui('studyHeat').hidden=!m.grade || !(m.k>0);
    ui('studyWire').hidden=!el || el.phase!=='solid' || !(m.r>0);
    ui('studySave').textContent='Save revision';
    for(const id of ['studyHeat','studyWire','studySave']) ui(id).disabled=true;
    if(!(length>0 && area>0 && tolerance>=0 && tolerance<100 && span>0 && temp-span>=-273.15 && isNum(alpha))){
      out.textContent='Enter positive dimensions and span, tolerance from 0 to below 100%, and a sweep above absolute zero.';return;
    }
    const resist=t=>m.r*(1+alpha*(t-20));
    if(!thermal && m.r>0 && Math.min(resist(temp-span),resist(temp+span))<=0){
      out.textContent='The linear resistivity model is invalid over this range. Reduce the span or change the coefficient.';return;
    }
    const calc=(l,t)=>thermal?1000*l/(m.k*area):1000*l*resist(t)/area;
    const points=Array.from({length:21},(_,i)=>{
      const x=heat?temp+span*(i-10)/10:length*(1+(i-10)/20);
      return {x,y:calc(heat?length:x,heat?x:temp)};
    });
    const unit=thermal?'K/W':'Ω', y=points[10].y;
    const lo=y*(1-tolerance/100),hi=y*(1+tolerance/100);
    if(!points.every(p=>isNum(p.y)&&p.y>0) || !isNum(hi)){
      out.textContent='The result is outside the numeric range.';return;
    }
    const model=thermal?'Rθ = L / (kA) · k = '+m.k+' W/(m·K), constant, one-dimensional conduction':
      'R = ρ₂₀ [1 + α(T − 20)] L / A · ρ₂₀ = '+m.r+' Ω·m. Enter a measured α for your range. Zero assumes constant resistivity.';
    const summary='Length tolerance only · '+lo.toPrecision(4)+' – '+hi.toPrecision(4)+' '+unit;
    out.innerHTML='<div class="study-plot"><div><h3>'+y.toPrecision(5)+' '+unit+'</h3><p>'+summary+'</p><p class="wb-note">'+model+'</p><small>Screening estimate · '+esc(m.source)+'</small></div>'+
      studyPlot(points,unit,heat?'Temperature (°C)':'Length (mm)')+'</div>';
    for(const id of ['studyHeat','studyWire','studySave']) ui(id).disabled=false;
    ui('studyHeat').onclick=()=>applyCalculator('Insulation and heat loss',{insM:m.name,insD:length,insA:area/1e6});
    ui('studyWire').title='Transfer conductor and length only. The wire calculator uses its own gauge and reference resistivity.';
    ui('studyWire').textContent='Use length & conductor →';
    ui('studyWire').onclick=()=>applyCalculator('Wire resistance and heating',{wireM:el.s,wireL:length/1000});
    ui('studySave').onclick=()=>{
      const before=designSheet.find(e=>e.project===st.project && e.study?.name===m.name && e.study.unit===unit);
      const changes=before?studyFields.filter(([k])=>before.study.values[k]!==v[k]).map(([k,label])=>label+' '+before.study.values[k]+' → '+v[k]):[];
      const diff=before?' · Δ '+(y-before.study.result).toPrecision(4)+' '+unit+(changes.length?' · '+changes.join(', '):''):'';
      const ok=saveReference(m.name+' · '+y.toPrecision(5)+' '+unit+diff,
        axis.selectedOptions[0].text+' · '+studyFields.map(([k,label])=>label+' '+v[k]).join(', '),model+' · '+summary+' · '+m.source,
        {name:m.name,result:y,unit,values:v,axis:st.axis});
      ui('studySave').textContent=ok?'Revision saved':'Save failed · check browser storage';
    };
  }
  host.querySelector('.study-project').onchange=e=>{st.project=e.target.value;populate()};
  pick.onchange=()=>{setCoefficient();draw()};
  axis.onchange=ui('studyInputs').oninput=draw;
  populate();
}
