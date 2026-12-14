/* Curated engineering materials - typical rounded design values for
   screening. Strength = yield for ductile, tensile for brittle; max T =
   melting point for metals, continuous service temperature for polymers. */
const MATERIALS = [
  ['AISI 1020 steel','steel','Fe, 0.2 C',7.87,200,350,1530,'weldable workhorse',0.7,50],
  ['AISI 1080 steel','steel','Fe, 0.8 C',7.87,200,515,1490,'hardenable spring and tool steel',0.9,45],
  ['A36 structural steel','steel','Fe, 0.2 C',7.85,200,250,1530,'standard beams and plate',0.6,50],
  ['304 stainless','steel','Fe, 18 Cr, 8 Ni',7.90,193,215,1400,'passivates; work hardens',3,15],
  ['316 stainless','steel','Fe, 17 Cr, 10 Ni, 2 Mo',8.00,193,228,1400,'Mo fights chloride pitting',4.5,14],
  ['Gray cast iron','cast iron','Fe, 3.5 C',7.20,100,140,1200,'compressive strength 4x tensile; good damping',0.4,43],
  ['Ductile cast iron','cast iron','Fe, 3.5 C, Si',7.10,169,280,1200,'spheroidal graphite gives ductility',0.6,42],
  ['Al 6061-T6','aluminum','Al, 1 Mg, 0.7 Si',2.70,69,276,616,'general purpose; weldable',3,167],
  ['Al 7075-T6','aluminum','Al, 2.5 Zn, 1.6 Cu',2.81,73,434,560,'strongest common Al; hates welding',4,130],
  ['Al 2024-T3','aluminum','Al, 4.5 Cu',2.78,73,340,530,'airframe sheet; needs protective cladding',3.5,170],
  ['Mg AZ31','magnesium','Mg, 3 Al, 1 Zn',1.77,70,220,620,'lightest structural alloy; watch corrosion',2.5,90],
  ['Ti-6Al-4V','titanium','Ti, 6 Al, 4 V',4.43,114,880,1650,'the titanium alloy; strength-to-weight champion',15,7],
  ['CP titanium','titanium','Ti, impurities',4.51,101,340,1660,'corrosion and bio compatible',12,12],
  ['Inconel 718','superalloy','Ni, 18 Cr, 5 Nb',8.10,200,644,1260,'turbine discs; still strong at 700 C',25,11],
  ['Inconel 625','superalloy','Ni, 22 Cr, 9 Mo',8.40,206,540,1350,'high temperature plus corrosion resistance',28,11],
  ['Monel 400','nickel alloy','Ni, 30 Cu',8.30,187,350,1350,'seawater and acid service',20,16],
  ['Brass C260','copper alloy','Cu, 35 Zn',8.50,100,340,900,'machines beautifully; decorative',5,110],
  ['Phosphor bronze','copper alloy','Cu, 3 Sn',8.80,103,330,940,'bearings, springs, marine fittings',6,60],
  ['Beryllium copper','copper alloy','Cu, 2 Be',8.20,200,620,930,'high-strength spring alloy',12,130],
  ['PEEK','polymer','C16H12O3 repeat',1.30,3.6,120,250,'top engineering polymer',55,0.25],
  ['Nylon 6,6','polymer','C6H10NO repeat',1.14,2.8,75,120,'tough; absorbs moisture',4,0.25],
  ['HDPE','polymer','C2H4 repeat',0.95,1.1,26,80,'cheap, tough, chemical resistant',1.5,0.35],
  ['PTFE','polymer','C2F4 repeat',2.15,0.5,22,260,'lowest friction; low strength',25,0.25],
  ['PVC','polymer','C2H3Cl repeat',1.40,3.2,50,60,'pipe and framing',1.5,0.17],
  ['Cured epoxy','polymer','cross-linked resin',1.20,3.5,70,150,'matrix for composites and adhesives',8,0.2],
  ['CFRP, unidirectional','composite','carbon fiber, epoxy',1.60,140,800,150,'best axial specific strength here',30,5],
  ['GFRP','composite','glass fiber, epoxy',1.90,45,400,150,'cheap composite',5,0.3],
  ['Alumina','ceramic','Al2O3',3.97,370,null,2072,'hard, insulating, brittle',3,23],
  ['Silicon carbide','ceramic','SiC',3.21,410,null,2700,'abrasive; refractory',15,110],
  ['Borosilicate glass','glass','SiO2, B2O3',2.50,64,null,800,'Pyrex; thermal-shock tolerant',2,1.2],
  ['Fused silica','glass','SiO2',2.20,73,null,1580,'low expansion; optical',8,1.4],
  ['Structural concrete','concrete','cement, aggregate',2.40,30,null,null,'compression only; tensile about 3 MPa',0.1,1.4],
  ['Polyurethane foam','insulator','closed-cell foam',0.05,null,null,80,'cheap insulation; k about 0.025',3,0.025],
  ['Mineral wool','insulator','glass fiber batt',0.04,null,null,250,'building insulation, fire resistant',1,0.04],
  ['Aerogel','insulator','silica aerogel',0.15,null,null,250,'best solid insulation known; fragile and pricey',100,0.013],
  ['Wood (softwood)','natural','cellulose, lignin',0.50,10,40,100,'natural, anisotropic, hygroscopic',0.8,0.12]
];
// Keep the physical basis separate from the score used to sort each row.
function materialBasis(m){
  if(m[10]) return m[10];
  if(['polymer','composite'].includes(m[1])) return 'Service';
  if(['ceramic','glass','concrete','natural','insulator'].includes(m[1])) return 'Unspecified';
  return 'Melting';
}
function strengthBasis(m){
  if(!isNum(m[5])) return '—';
  if(m[11]) return m[11];
  if(m[0]==='Gray cast iron' || m[1]==='composite') return 'Tensile';
  return materialBasis(m)==='Melting' ? 'Yield' : 'Unspecified';
}
function materialTemp(m,basis){
  return materialBasis(m)===basis && isNum(m[6]) ? m[6] : null;
}
const MAT_RANKS = [
  ['Specific strength','Strength / ρ · kJ/kg', m => isNum(m[5]) ? m[5]/m[3] : null],
  ['Beam stiffness index','∛E / ρ · GPa⅓·cm³/g', m => isNum(m[4]) ? Math.cbrt(m[4])/m[3] : null],
  ['Specific modulus','E / ρ · MJ/kg', m => isNum(m[4]) ? m[4]/m[3] : null],
  ['Service temperature','Continuous rating only', m => materialTemp(m,'Service'), 'temperature'],
  ['Low density','1 / ρ · cm³/g', m => 1/m[3]],
  ['Low cost','Bulk estimate · $/kg, lowest first', m => isNum(m[8]) ? -m[8] : null, 'cost'],
  ['Melting point','Melting only', m => materialTemp(m,'Melting'), 'temperature']
];
function renderMaterials(){
  const v = document.getElementById('mats-view');
  const restore = retainSelections(v);
  const cats = [...new Set(MATERIALS.map(m => m[1]))].sort();
  v.innerHTML = '<h2>Engineering materials</h2>'+
    '<details id="materialStudy"></details><details id="gradePlot"></details><details id="gradeLibrary"></details>'+
    '<div class="qr-section"><div class="fields">'+
    '<input type="text" id="matFilter" aria-label="Filter materials" placeholder="filter by name, class or composition">'+
    '<select id="matCat" aria-label="Material class"><option value="">all classes</option>'+cats.map(c => '<option value="'+c+'">'+c+'</option>').join('')+'</select>'+
    '<select id="matRank" aria-label="Rank materials by">'+MAT_RANKS.map((r, i) => '<option value="'+i+'"'+(i===0?' selected':'')+'>'+r[0]+'</option>').join('')+'</select>'+
    '<button id="jumpMaterials">Compare grades ↓</button></div><div id="rankFormula" class="wb-note"></div>'+
    '<div id="matOut"></div>'+
    '<div class="hint">Screening values only. Verify grade, temper and conditions against a supplier datasheet. Costs are rough 2024 bulk estimates.</div></div>'+
    '<div class="qr-section"><h3>Head-to-head</h3><div class="fields">'+
    ['A36 structural steel','Al 6061-T6','Ti-6Al-4V'].map((def, i) => '<select id="matCmp'+i+'" aria-label="Material to compare, slot '+(i+1)+'"><option value="">- pick a material -</option>'+MATERIALS.map(m => '<option value="'+esc(m[0])+'"'+(m[0]===def?' selected':'')+'>'+esc(m[0])+'</option>').join('')+'</select>').join('')+
    '</div><div id="matCmpOut"></div>'+
    '<div class="hint">Side-by-side screening of two or three materials, with the derived numbers engineers argue about: specific strength, specific stiffness, cost per unit of stiffness, and the classic Ashby tie-rod selection indices (lightest, stiffest, cheapest - lower is better). Best value in each row is bolded and the winner tally counts them up. Same rounded-value caveats as the table above.</div></div>';
  ui('jumpMaterials').onclick=()=>ui('matCmp0').focus();
  const draw = () => {
    const q = (document.getElementById('matFilter').value || '').toLowerCase().trim();
    const cat = document.getElementById('matCat').value;
    const rank = MAT_RANKS[+document.getElementById('matRank').value];
    const tempUnit=state.tempUnit==='K' ? 'K' : '°'+state.tempUnit;
    const caption=rank[1]+(rank[3]==='temperature' ? ' · '+tempUnit : '');
    ui('rankFormula').textContent=caption+' · Rounded screening data. Missing scores sort last. Check strength basis before comparing.';
    let rows = MATERIALS.filter(m => !cat || m[1] === cat);
    if(q) rows = rows.filter(m => (m[0]+' '+m[1]+' '+m[2]+' '+m[7]).toLowerCase().includes(q));
    plotGrades(rows);
    rows = rows.map(m => ({m, idx: rank[2](m)}));
    const strengthSort=rank===MAT_RANKS[0];
    if(strengthSort) ui('rankFormula').textContent+=' Ranked separately by strength basis.';
    rows.sort((a,b)=>(strengthSort && strengthBasis(a.m).localeCompare(strengthBasis(b.m))) || (b.idx === null ? -1e9 : b.idx) - (a.idx === null ? -1e9 : a.idx));
    const us = state.units === 'US';
    const fR = v => us ? (v*62.4305).toFixed(2) : v.toFixed(2);            /* g/cm3 -> lb/ft3 */
    const fE = v => us ? Math.round(v*145.038).toLocaleString() : String(+v.toPrecision(4)); /* GPa -> ksi */
    const fS = v => us ? (v*0.145038).toFixed(1) : String(Math.round(v));  /* MPa -> ksi */
    const fK = v => us ? (v*0.57779).toFixed(2) : String(+v.toPrecision(4));            /* W/m K -> BTU/h ft F */
    const fT = v => toTemp(v+273.15).toFixed(0);
    document.getElementById('matOut').innerHTML = '<table class="qr-table sortable" id="matsTable"><thead><tr><th>Material</th><th>Class</th><th>Composition</th><th>rho ('+(us?'lb/ft3':'g/cm3')+')</th><th>E ('+(us?'ksi':'GPa')+')</th><th>Strength ('+(us?'ksi':'MPa')+')</th><th>Basis</th><th>Melting ('+tempUnit+')</th><th>Service ('+tempUnit+')</th><th>Other T ('+tempUnit+', basis unknown)</th><th>k ('+(us?'BTU/h ft F':'W/m K')+')</th><th>Cost ($/kg)</th><th>'+rank[0]+' ('+caption+')</th><th>Notes</th></tr></thead><tbody>'+
      rows.map(r => '<tr><td>'+r.m[0]+'</td><td>'+r.m[1]+'</td><td>'+r.m[2].split(',').map(tok => {
        const mm = tok.trim().match(/[A-Za-z]+$/);
        const el = mm ? elOf(mm[0]) : null;
        return el ? '<a data-z="'+el.z+'" style="color:var(--cyan);cursor:pointer">'+tok.trim()+'</a>' : tok.trim();
      }).join(', ')+'</td><td>'+(isNum(r.m[3]) ? fR(r.m[3]) : '-')+'</td><td>'+(isNum(r.m[4]) ? fE(r.m[4]) : '-')+'</td><td>'+(isNum(r.m[5]) ? fS(r.m[5]) : '-')+'</td><td>'+strengthBasis(r.m)+'</td>'+['Melting','Service','Unspecified'].map(b=>'<td>'+(isNum(materialTemp(r.m,b)) ? fT(r.m[6]) : '-')+'</td>').join('')+'<td>'+(isNum(r.m[9]) ? fK(r.m[9]) : '-')+'</td><td>'+(isNum(r.m[8]) ? '$'+r.m[8] : '-')+'</td><td><b>'+(isNum(r.idx) ? (rank[3]==='cost' ? '$'+(-r.idx) : rank[3]==='temperature' ? fT(r.idx) : r.idx.toFixed(2)) : '-')+'</b></td><td>'+r.m[7]+'</td></tr>').join('')+'</tbody></table>';
    ui('matOut').querySelectorAll('tbody tr').forEach((tr,i)=>{
      const button=document.createElement('button');
      button.textContent=rows[i].m[0];
      button.title='Open material study';
      button.onclick=()=>selectStudyGrade(rows[i].m);
      tr.cells[0].replaceChildren(button);
    });
    attachSort(document.getElementById('matOut'));
    wrapWideTables(document.getElementById('matOut'));
    document.getElementById('matOut').querySelectorAll('a[data-z]').forEach(a => a.addEventListener('click', () => showDetail(elByZ(+a.dataset.z))));
  };
  document.getElementById('matFilter').addEventListener('input', draw);
  document.getElementById('matCat').addEventListener('change', draw);
  document.getElementById('matRank').addEventListener('change', draw);
  const drawCmp = () => {
    const out = document.getElementById('matCmpOut');
    const mats = [0,1,2].map(i => MATERIALS.find(m => m[0] === document.getElementById('matCmp'+i).value)).filter(Boolean);
    if(new Set(mats).size!==mats.length){
      out.innerHTML='<p class="warn-note">Choose different grades. Duplicate selections cannot be scored.</p>';
      return;
    }
    if(mats.length < 2){ out.innerHTML = '<span class="warn-note">Pick at least two materials to compare.</span>'; return; }
    const us = state.units === 'US';
    const rows = [
      ['Class', m => m[1], () => null, ''],
      ['Composition', m => m[2], () => null, ''],
      ['Density '+(us?'(lb/ft3)':'(g/cm3)'), m => isNum(m[3]) ? (us ? (m[3]*62.4305).toFixed(2) : m[3].toFixed(2)) : null, m => isNum(m[3]) ? m[3] : null, 'min'],
      ['Young '+(us?'(ksi)':'(GPa)'), m => isNum(m[4]) ? (us ? Math.round(m[4]*145.038).toLocaleString() : String(m[4])) : null, m => isNum(m[4]) ? m[4] : null, 'max'],
      ['Strength '+(us?'(ksi)':'(MPa)'), m => isNum(m[5]) ? (us ? (m[5]*0.145038).toFixed(1) : String(m[5])) : null, m => isNum(m[5]) ? m[5] : null, 'max'],
      ['Strength basis', strengthBasis, () => null, ''],
      ...['Melting','Service','Unspecified'].map(b=>[
        (b==='Unspecified'?'Other T · basis unknown':b+' temperature')+' ('+state.tempUnit+')',
        m=>isNum(materialTemp(m,b)) ? toTemp(m[6]+273.15).toFixed(0) : null,
        m=>materialTemp(m,b), b==='Unspecified'?'':'max']),
      ['k '+(us?'(BTU/h ft F)':'(W/m K)'), m => isNum(m[9]) ? (us ? (m[9]*0.57779).toFixed(2) : String(m[9])) : null, m => isNum(m[9]) ? m[9] : null, 'max'],
      ['Cost ($/kg)', m => isNum(m[8]) ? String(m[8]) : null, m => isNum(m[8]) ? m[8] : null, 'min'],
      ['Specific strength (kJ/kg)', m => isNum(m[5]) && isNum(m[3]) ? (m[5]/m[3]).toFixed(1) : null, m => isNum(m[5]) && isNum(m[3]) ? m[5]/m[3] : null, 'max'],
      ['Beam stiffness index (∛E / ρ)', m => isNum(m[4]) && isNum(m[3]) ? (Math.cbrt(m[4])/m[3]).toFixed(2) : null, m => isNum(m[4]) && isNum(m[3]) ? Math.cbrt(m[4])/m[3] : null, 'max'],
      ['Modulus / unit cost (GPa·kg/$)', m => isNum(m[4]) && isNum(m[8]) && m[8] > 0 ? (m[4]/m[8]).toFixed(1) : null, m => isNum(m[4]) && isNum(m[8]) && m[8] > 0 ? m[4]/m[8] : null, 'max'],
      ['Lightest tie rod (rho / strength)', m => isNum(m[3]) && isNum(m[5]) ? (m[3]/m[5]).toFixed(3) : null, m => isNum(m[3]) && isNum(m[5]) ? m[3]/m[5] : null, 'min'],
      ['Stiffest tie rod (rho / E)', m => isNum(m[3]) && isNum(m[4]) ? (m[3]/m[4]).toFixed(3) : null, m => isNum(m[3]) && isNum(m[4]) ? m[3]/m[4] : null, 'min'],
      ['Cheapest tie rod (cost x rho / strength)', m => isNum(m[8]) && isNum(m[3]) && isNum(m[5]) ? (m[8]*m[3]/m[5]).toFixed(3) : null, m => isNum(m[8]) && isNum(m[3]) && isNum(m[5]) ? m[8]*m[3]/m[5] : null, 'min'],
      ['Notes', m => m[7], () => null, '']
    ];
    const bases=new Set(mats.filter(m=>isNum(m[5])).map(strengthBasis));
    const mixed=bases.size!==1 || bases.has('Unspecified');
    const wins = mats.map(() => 0);
    let dirRows = 0;
    const body = rows.map(r => {
      const raws = mats.map(r[2]);
      const vals = raws.filter(v => v !== null);
      const blocked=mixed && /strength/i.test(r[0]);
      const score=r[3] && !blocked && vals.length===mats.length;
      const optimum=score ? Math[r[3]](...vals) : null;
      const tied=score && vals.filter(n=>n===optimum).length>1;
      const best=score && !tied ? raws.indexOf(optimum) : -1;
      if(best>=0){wins[best]++;dirRows++}
      const note=blocked?' · different or unknown basis':tied?' · tie':'';
      return '<tr><td>'+r[0]+note+'</td>'+mats.map((m,i)=>{
        const value=r[1](m)??'—';
        return '<td>'+(best===i?'<b>'+value+'</b>':value)+'</td>';
      }).join('')+'</tr>';
    }).join('');
    const winRow = dirRows > 1 ? '<tr><td>Wins</td>'+mats.map((m, i) => '<td>'+(wins[i] === Math.max(...wins) ? '<b>'+wins[i]+'</b> of '+dirRows : String(wins[i])+' of '+dirRows)+'</td>').join('')+'</tr>' : '';
    out.innerHTML = '<p class="wb-note">Wins count unique leaders with complete data. Ties and incompatible strength measurements are excluded.</p><div class="scroll-x"><table class="qr-table"><thead><tr><th>Property</th>'+mats.map(m => '<th>'+esc(m[0])+'</th>').join('')+'</tr></thead><tbody>'+body+winRow+'</tbody></table></div>';
  };
  [0,1,2].forEach(i => document.getElementById('matCmp'+i).addEventListener('change', drawCmp));
  restore();
  mountStudy();
  mountLibrary();
  draw();
  drawCmp();
}

function selectStudyGrade(m){
  ui('materialStudy').open=true;
  ui('studyPick').value='m'+MATERIALS.indexOf(m);
  ui('studyPick').onchange();
  ui('studyPick').focus();
  ui('materialStudy').scrollIntoView({block:'center'});
}
function plotGrades(rows){
  const box=ui('gradePlot'), metric=ui('gradeMetric')?.value || '4';
  const labels={4:'Young’s modulus (GPa)',5:'Strength (MPa)',9:'Thermal conductivity (W/m·K)'};
  box.innerHTML='<summary>Material property map · density vs property</summary>'+
    '<div class="wb-row"><select aria-label="Vertical axis" id="gradeMetric">'+Object.entries(labels).map(([k,v])=>
      '<option value="'+k+'">'+v+'</option>').join('')+'</select>Log scales · select a point to study the grade</div>';
  ui('gradeMetric').value=metric;
  ui('gradeMetric').onchange=()=>plotGrades(rows);
  const points=rows.filter(m=>m[metric]>0 && m[3]>0);
  if(!points.length){box.insertAdjacentHTML('beforeend','<p>No matching values.</p>');return}
  function axis(key,start,size){
    const v=points.map(m=>Math.log10(m[key]));
    const a=Math.floor(Math.min(...v)), b=Math.max(a+1,Math.ceil(Math.max(...v)));
    return {at:x=>start+size*(Math.log10(x)-a)/(b-a),ticks:Array.from({length:b-a+1},(_,i)=>10**(a+i))};
  }
  const x=axis(3,85,580),y=axis(metric,260,-230);
  box.insertAdjacentHTML('beforeend','<svg viewBox="0 0 700 320" width="100%" aria-label="Material property map">'+
    '<g fill="currentColor" font-size="13" text-anchor="middle">'+
    x.ticks.map(n=>'<path stroke="var(--border)" d="M'+x.at(n)+' 30v230"/><text x="'+x.at(n)+'" y="280">'+Number(n.toPrecision(2))+'</text>').join('')+
    y.ticks.map(n=>'<path stroke="var(--border)" d="M85 '+y.at(n)+'h580"/><text text-anchor="end" x="74" y="'+(y.at(n)+4)+'">'+Number(n.toPrecision(2))+'</text>').join('')+
    '<text x="375" y="305">Density (g/cm³)</text></g>'+
    points.map(m=>'<circle tabindex="0" role="button" aria-label="'+esc(m[0])+'" fill="var(--cyan)" opacity=".82" r="6" cx="'+x.at(m[3])+'" cy="'+y.at(m[metric])+'"><title>'+esc(m[0])+'</title></circle>').join('')+
    '</svg><p class="wb-note" aria-live="polite"></p>');
  box.querySelectorAll('circle').forEach((c,i)=>{
    const m=points[i];
    c.onfocus=c.onmouseenter=()=>box.querySelector('p').textContent=m[0]+' · '+m[3]+' g/cm³ · '+labels[metric]+' '+m[metric]+(metric==='5'?' · '+strengthBasis(m):'');
    c.onclick=()=>selectStudyGrade(m);
    c.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();c.onclick()}};
  });
}
const builtInGrades=MATERIALS.length;
const gradeFields=['Grade','Source / condition','Density (g/cm³)','Young’s modulus (GPa)','Strength (MPa)','k (W/m·K)'];
function validGrade(values,importing=false){
  return Array.isArray(values) && values.length===6 &&
    values.slice(0,2).every(s=>typeof s==='string' && /^[A-Za-z0-9][A-Za-z0-9 ._()/+-]{0,70}$/.test(s)) &&
    values.slice(2).every(n=>Number.isFinite(n) && n>=1e-6 && n<=1e6) &&
    !MATERIALS.slice(0,importing?builtInGrades:MATERIALS.length).some(m=>m[0].toLowerCase()===values[0].toLowerCase());
}
function appendGrade([name,source,rho,E,strength,k]){
  MATERIALS.push([name,'custom','User grade',rho,E,strength,null,source,null,k,'Unspecified','Unspecified']);
}
try{
  const stored=JSON.parse(projectFiles.getItem('pt.library.v1')||'[]');
  if(Array.isArray(stored)) for(const item of stored.slice(0,100)) if(validGrade(item)) appendGrade(item);
}catch{}
function mountLibrary(){
  const host=ui('gradeLibrary');
  host.innerHTML='<summary>Local material library · '+(MATERIALS.length-builtInGrades)+' custom</summary>';
  host.ontoggle=()=>{
    if(!host.open || host.querySelector('form')) return;
    host.insertAdjacentHTML('beforeend','<form class="wb-row">'+gradeFields.map((name,i)=>'<label>'+name+' <input aria-label="'+name+'" required '+(i>1?'type="number" min="0.000001" max="1000000" step="any"':'maxlength="71"')+'></label>').join('')+
    '<button>Save grade</button></form><p class="wb-note" role="status">Stored in this browser. Include the strength basis in the source note.</p>');
  host.querySelector('form').onsubmit=e=>{
    e.preventDefault();
    const values=[...e.target.querySelectorAll('input')].map((input,i)=>i<2?input.value.trim():input.valueAsNumber);
    const msg=host.querySelector('p');
    if(!validGrade(values)){msg.textContent='Use a unique grade and a plain text source starting with a letter or digit.';return}
    const stored=MATERIALS.slice(builtInGrades).map(m=>[m[0],m[7],m[3],m[4],m[5],m[9]]);
    if(stored.length>=100){msg.textContent='The library holds 100 grades.';return}
    try{projectFiles.setItem('pt.library.v1',JSON.stringify([...stored,values]))}
    catch{msg.textContent='Could not save to browser storage.';return}
    appendGrade(values);
    renderMaterials();
    ui('matFilter').value=values[0];
    ui('matCat').value='';
    ui('matFilter').dispatchEvent(new Event('input'));
    selectStudyGrade(MATERIALS.at(-1));
    };
  };
}
