/* ---------- full data table ---------- */
const DATA_COLS = ['z','s','n','cat','grp','per','blk','m','phase','natural','stable','ec','en','ea','i1','i2','i3','i4','epot','ov','ov_rare',
  'mp','bp','sub','triple_k','crit_k','crit_p','hf','hv','hc','tc','texp','vp25','rho','rho_gas','res','ar','cov','vdw',
  'cs','pearson','lat','young','shear','bulk','poisson','mohs','vickers','brinell','tensile','sound','mag','curie','neel',
  'superconducting','bandgap','spin','half_y','iso_abundance','ppm','prod','gold','supply','recycle','risk','cost','cas','disc',
  'wf','wf_lo','wf_hi','susceptibility',
  've','unpaired','nneu','mu_eff','mu_chi','kalpha','kalpha_a','rion','effus','tdiff','dt','mvol','cp_g','cond','wfk',
  'fermi','plasma','skin1k','rws','edens','spec','accimp','specact','meltfrac','vhc',
  'half','disc_by','uses','processes','compounds','reactivity','safety','material','app'];

let sortCol = 'z', sortDir = 1;
const dataPrefs={preset:'All',columns:DATA_COLS,filters:[],picked:new Set()};
const dataNames={z:'Atomic no.',s:'Symbol',n:'Element',cat:'Category',grp:'Group',per:'Period',blk:'Block',
  ec:'Electron configuration',ov:'Oxidation states',ov_rare:'Rare oxidation states',cs:'Crystal structure',
  lat:'Lattice',mag:'Magnetism',disc:'Discovery',disc_by:'Discovered by',app:'Applications',cas:'CAS number',
  half:'Half-life',gold:'Goldschmidt class',iso_abundance:'Isotope abundance'};
function colLabel(c){
  const unit=propUnit(c);
  const label=dataNames[c] || propLabel(c);
  return label.charAt(0).toUpperCase()+label.slice(1).replaceAll('_',' ')+(unit?' ('+unit+')':'');
}
function dbControlPanel(v){
  const prefs=dataPrefs;
  const select=items=>items.map(([k,label])=>'<option value="'+k+'">'+esc(label)+'</option>').join('');
  const panel=document.createElement('div');
  panel.className='db-controls';
  panel.innerHTML='<div class="wb-row"><label>View <select id="dbPreset" aria-label="Column preset">'+select(['All',...Object.keys(propertySets),'Custom'].map(k=>[k,k]))+'</select></label>'+
    '<button id="dbAdd">+ Condition</button><button id="dbClear">Clear conditions</button><button id="dbExport">Export selected</button></div>'+
    '<details><summary>Choose columns</summary><input type="search" id="dbFind" aria-label="Find column" placeholder="Find a property">'+
    '<div class="wb-options">'+DATA_COLS.slice(3).map(k=>'<label><input type="checkbox" aria-label="'+esc(colLabel(k))+'" data-field="'+k+'">'+esc(colLabel(k))+'</label>').join('')+'</div></details>'+
    '<div id="dbRules"></div>';
  v.append(panel);
  ui('dbFind').oninput=e=>panel.querySelectorAll('.wb-options label').forEach(l=>l.hidden=!l.textContent.toLowerCase().includes(e.target.value.toLowerCase()));
  ui('dbPreset').onchange=e=>{
    prefs.preset=e.target.value;
    if(prefs.preset!=='Custom') prefs.columns=prefs.preset==='All'?DATA_COLS:['z','s','n',...propertySets[prefs.preset].filter(k=>DATA_COLS.includes(k))];
    renderData();
  };
  panel.querySelectorAll('[data-field]').forEach(c=>c.onchange=()=>{
    prefs.preset='Custom';
    prefs.columns=['z','s','n',...[...panel.querySelectorAll('[data-field]:checked')].map(b=>b.dataset.field)];
    renderData();
  });
  const rules=()=>{
    const fields=DATA_COLS.filter(k=>PROPS[k]).map(k=>[k,colLabel(k)]).sort((a,b)=>a[1].localeCompare(b[1]));
    ui('dbRules').innerHTML=prefs.filters.map(()=>'<div class="wb-row"><select aria-label="Property">'+select(fields)+'</select>'+
      '<select aria-label="Operator">'+select([['gt','>'],['lt','<'],['ge','≥'],['le','≤'],['eq','=']])+'</select>'+
      '<input type="number" step="any" aria-label="Threshold" placeholder="Threshold"><button aria-label="Remove condition">×</button></div>').join('');
    [...ui('dbRules').children].forEach((row,i)=>{
      const [key,op,value,del]=row.children, f=prefs.filters[i];
      key.value=f.key; op.value=f.op; value.value=f.value;
      key.onchange=op.onchange=value.oninput=()=>{
        Object.assign(f,{key:key.value,op:op.value,value:value.value,unit:state.tempUnit});
        renderData();
      };
      del.onclick=()=>{prefs.filters.splice(i,1);rules();renderData()};
    });
  };
  ui('dbAdd').onclick=()=>{
    prefs.filters.push({key:'tc',op:'gt',value:'',unit:state.tempUnit});
    rules();ui('dbRules').lastElementChild.firstChild.focus();
  };
  ui('dbClear').onclick=()=>{prefs.filters=[];rules();renderData()};
  ui('dbExport').onclick=()=>{
    const lines=[prefs.columns.map(colLabel)];
    for(const r of ui('dataTable').tBodies[0].rows){
      if(prefs.picked.has(+r.dataset.z)) lines.push([...r.cells].map(c=>c.textContent.trim()));
    }
    downloadText('selected-elements.csv',lines.map(line=>line.map(csvField).join(',')).join('\n'));
  };
  rules();
}
function renderData(){
  const v=ui('data-view'), prefs=dataPrefs, cols=prefs.columns;
  if(v.dataset.unit!==state.tempUnit || !ui('dbRules')){
    for(const f of prefs.filters){
      if(TEMP_KEYS.includes(f.key) && f.value!=='' && f.unit!==state.tempUnit){
        const k=f.unit==='C'?+f.value+273.15:f.unit==='F'?(+f.value-32)/1.8+273.15:+f.value;
        f.value=String(+toTemp(k).toPrecision(12));
      }
      f.unit=state.tempUnit;
    }
    v.dataset.unit=state.tempUnit;
    v.innerHTML='<h2>Element database</h2>';
    dbControlPanel(v);
    v.insertAdjacentHTML('beforeend','<div id="dbCount" class="wb-note"></div><div id="dbResult"></div>');
  }
  ui('dbPreset').value=prefs.preset;
  v.querySelectorAll('[data-field]').forEach(box=>box.checked=cols.includes(box.dataset.field));
  if(!cols.includes(sortCol)){sortCol='z';sortDir=1}
  const shown=ELEMENTS.filter(e=>matches(e) && prefs.filters.every(f=>{
    if(f.value==='') return true;
    if(!isNum(e[f.key])) return false;
    const val=TEMP_KEYS.includes(f.key)?toTemp(e[f.key]):e[f.key], n=+f.value;
    return {gt:val>n,lt:val<n,ge:val>=n,le:val<=n,eq:val===n}[f.op];
  }));
  const rows = shown.slice().sort((a,b) => {
    /* a cell counts as blank if it is null, undefined, an empty list or an empty string:
       ov_rare is [] for a dozen elements and several text columns are "", and those used
       to sort to the top ascending instead of sinking with the rest of the missing data */
    const isBlank = v => v === null || v === undefined ||
      (Array.isArray(v) && !v.length) ||
      (typeof v === 'string' && !v.trim());
    const x = a[sortCol], y = b[sortCol];
    const xn = isBlank(x), yn = isBlank(y);
    /* blanks always sink to the bottom, in both directions, and the comparator stays
       antisymmetric so the sort is well defined when a column is mostly missing */
    if(xn && yn) return 0;
    if(xn) return 1;
    if(yn) return -1;
    if(typeof x === 'number' && typeof y === 'number') return (x-y)*sortDir;
    return String(x).localeCompare(String(y))*sortDir;
  });
  const head = cols.map(c => '<th data-col="'+c+'" aria-sort="'+(c === sortCol ? (sortDir > 0 ? 'ascending' : 'descending') : 'none')+'" class="'+(c===sortCol?'sorted':'')+'">'+colLabel(c)+(c===sortCol ? (sortDir > 0 ? ' \u25b2' : ' \u25bc') : '')+'</th>').join('');
  const body = rows.map(e => '<tr data-z="'+e.z+'">'+cols.map(c => {
    if(c==='z') return '<td><input type="checkbox" aria-label="Select '+e.s+'" '+(prefs.picked.has(e.z)?'checked':'')+'> '+e.z+'</td>';
    let val = e[c];
    if(val === null || val === undefined) return '<td></td>';
    if(Array.isArray(val)) return '<td>'+val.join(', ')+'</td>';
    if(['z','grp','per'].includes(c)) return '<td>'+val+'</td>';
    if(TEMP_KEYS.includes(c) && state.tempUnit !== 'K') val = toTemp(val);
    if(isNum(val)){
      const a = Math.abs(val);
      val = (a !== 0 && (a < 1e-4 || a >= 1e7)) ? val.toExponential(4) : val.toFixed(dec(c));
    }
    return '<td>'+val+'</td>';
  }).join('')+'</tr>').join('');
  const result=ui('dbResult');
  const left=result.querySelector('.scroll-x')?.scrollLeft || 0;
  const status=()=>{
    const count=shown.filter(el=>prefs.picked.has(el.z)).length;
    ui('dbCount').textContent=shown.length+' of 118 elements · '+cols.length+' columns · Source units with temperatures in '+state.tempUnit+
      (state.search || state.filter ? ' · Periodic table filters applied':'')+' · Select rows for export or click a name for details.';
    ui('dbExport').textContent='Export selected ('+count+')';
    ui('dbExport').disabled=!count;
  };
  status();
  result.innerHTML='<div class="scroll-x"><table class="qr-table sortable" id="dataTable"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table></div>';
  result.querySelectorAll('th[data-col]').forEach(th => th.addEventListener('click', () => {
    const c = th.dataset.col;
    if(sortCol === c) sortDir = -sortDir; else { sortCol = c; sortDir = 1; }
    renderData();
  }));
  result.querySelectorAll('input').forEach(box=>box.onclick=e=>{
    e.stopPropagation();
    const z=+box.closest('tr').dataset.z;
    if(box.checked) prefs.picked.add(z); else prefs.picked.delete(z);
    updateHash();
    status();
  });
  attachRowLinks(result);
  wrapWideTables(result);
  result.querySelector('.scroll-x').scrollLeft=left;
  if(state.tab==='data') updateHash();
}

// Link data is untrusted. Only known columns, modes, elements and operators
// can enter the UI. Old links without these options retain their defaults.
function restoreEngineeringViews(h){
  const object=text=>{
    try{const x=JSON.parse(text);return x && typeof x==='object'?x:{}}catch{return {}}
  };
  const list=a=>Array.isArray(a)?[...new Set(a)]:[];
  const view=x=>['All','Custom',...Object.keys(propertySets)].includes(x)?x:'All';
  const cmp=object(h.compare);
  Object.assign(comparisonPrefs,{
    mode:view(cmp.mode),base:state.compare.includes(cmp.base)?cmp.base:0,
    diff:cmp.diff===true,complete:cmp.complete===true,
    goal:['max','min'].includes(cmp.goal)?cmp.goal:'none',
    custom:list(cmp.custom??['rho','tc','cond','res']).filter(k=>typeof k==='string' && Object.hasOwn(PROPS,k))
  });
  if(state.tab!=='data') return;
  const d=object(h.db),preset=view(d.view);
  const keys=preset==='All'?DATA_COLS:preset==='Custom'?list(d.cols):propertySets[preset];
  const columns=[...new Set(['z','s','n',...keys.filter(k=>DATA_COLS.includes(k))])];
  const filters=list(d.filters).filter(f=>f && DATA_COLS.includes(f.key) && PROPS[f.key] &&
    ['gt','lt','ge','le','eq'].includes(f.op) && typeof f.value==='string' &&
    Number.isFinite(+f.value)).map(f=>({key:f.key,op:f.op,value:f.value,unit:state.tempUnit}));
  Object.assign(dataPrefs,{preset,columns,filters,picked:new Set(list(d.picked).filter(z=>BY_Z.has(z)))});
  sortCol=columns.includes(d.sort)?d.sort:'z';
  sortDir=d.dir===-1?-1:1;
  delete ui('data-view').dataset.unit;
}
