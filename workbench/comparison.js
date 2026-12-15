// Shared discipline presets. Keep raw numeric keys for unit conversion and CSV.
const propertySets = {
  Electrical:['cond','res','skin1k','rho','tc','wf'],
  Thermal:['tc','tdiff','effus','texp','cp_g','mp','bp','rho'],
  Mechanical:['rho','young','shear','bulk','vickers','tensile','mohs','spec'],
  Semiconductor:['bandgap','wf','ea','res','tc','fermi'],
  Manufacturing:['mp','bp','rho','mohs','texp','tc','ppm','prod']
};
const comparisonPrefs={mode:'All',base:0,diff:false,complete:false,custom:['rho','tc','cond','res'],goal:'none'};
function saveReference(title,inputs,notes,study){
  const projects=projectChoices();
  const project=projects.find(p=>p.key===materialStudy.project) || projects[0];
  return logDesign({project:project.key,study,title:project.name+' · '+title,at:new Date().toLocaleString(),cls:'ok',verdict:'Reference',inputs,notes});
}
function renderCompare(){
  updateHash();
  const cc = document.getElementById('cc');
  cc.dataset.priority=state.cellValue+'|'+state.colorBy;
  const els = state.compare.map(z => elByZ(z)).filter(Boolean);
  const picks = els.map(e => '<button data-remove="'+e.z+'" aria-label="Remove '+e.n+'">'+e.s+' ×</button>').join('');
  const picker = '<select id="addComparison" aria-label="Add element to comparison"'+(els.length === 4 ? ' disabled' : '')+'>'+
    '<option value="">'+(els.length === 4 ? 'Four selected' : '+ Add element')+'</option>'+
    ELEMENTS.filter(e => !state.compare.includes(e.z)).map(e => '<option value="'+e.z+'">'+e.s+' · '+e.n+'</option>').join('')+'</select>';
  cc.innerHTML = picks + picker;
  cc.querySelectorAll('[data-remove]').forEach(b => b.onclick = () => changeComparison(elByZ(+b.dataset.remove)));
  ui('addComparison').onchange = e => { if(e.target.value) changeComparison(elByZ(+e.target.value)); };
  if(els.length < 2){
    cc.insertAdjacentHTML('beforeend','<p>Select two to four elements here or Shift-click cells in the table.</p>');
    return;
  }
  const keys = ['m','en','i1','i2','mp','bp','rho','ar','cov','rion','epot','tc','hc','hv','young','mohs','bandgap','res','ppm','prod','wf','susceptibility',
                'mvol','cp_g','tdiff','spec','cond','ve','unpaired','mu_eff','mu_chi','fermi','kalpha','effus','skin1k','nneu'];
  const prefs=comparisonPrefs;
  const active=state.colorBy!=='category' && PROPS[state.colorBy] ? state.colorBy : state.cellValue;
  const all=[...new Set([...keys,...Object.values(propertySets).flat()])];
  if(PROPS[active] && !all.includes(active)) all.push(active);
  const chosen=prefs.mode==='All' ? all : prefs.mode==='Custom' ? prefs.custom : propertySets[prefs.mode];
  const ordered=chosen.includes(active) ? [active,...chosen.filter(k=>k!==active)] : chosen;
  const baseline=els.find(e=>e.z===prefs.base) || els[0];
  const options=(items,value)=>items.map(([k,label])=>'<option value="'+k+'"'+(k===value?' selected':'')+'>'+esc(label)+'</option>').join('');
  cc.insertAdjacentHTML('beforeend',
    '<div class="wb-row"><label>Properties <select id="cmpMode" aria-label="Property preset">'+options(['All',...Object.keys(propertySets),'Custom'].map(k=>[k,k]),prefs.mode)+'</select></label>'+
    '<label>Baseline <select id="cmpBase" aria-label="Baseline">'+options(els.map(e=>[e.z,e.s]),baseline.z)+'</select></label>'+
    '<label>First property <select id="cmpGoal" aria-label="First property">'+options([['none','No preference'],['min','Minimize'],['max','Maximize']],prefs.goal)+'</select></label>'+
    '<label><input type="checkbox" id="cmpDiff" aria-label="Differences only" '+(prefs.diff?'checked':'')+'> Differences only</label>'+
    '<label><input type="checkbox" id="cmpComplete" aria-label="Complete rows" '+(prefs.complete?'checked':'')+'> Complete rows</label></div>'+
    (prefs.mode==='Custom'?'<details open><summary>Choose properties</summary><div class="wb-options">'+all.map(k=>'<label><input type="checkbox" aria-label="'+esc(propLabel(k))+'" data-cmp="'+k+'" '+(chosen.includes(k)?'checked':'')+'>'+esc(propLabel(k))+'</label>').join('')+'</div></details>':'')+
    '<p class="wb-note">Bars compare magnitudes within each row. Δ vs '+baseline.s+' uses source values (temperatures in K).</p>');
  for(const [id,key] of Object.entries({cmpMode:'mode',cmpBase:'base',cmpDiff:'diff',cmpComplete:'complete',cmpGoal:'goal'})){
    ui(id).onchange=ev=>{
      const input=ev.target;
      prefs[key]=input.type==='checkbox'?input.checked:key==='base'?+input.value:input.value;
      renderCompare();
      ui(id).focus({preventScroll:true});
    };
  }
  cc.querySelectorAll('[data-cmp]').forEach(box=>box.onchange=()=>{
    prefs.custom=[...cc.querySelectorAll('[data-cmp]:checked')].map(c=>c.dataset.cmp);
    renderCompare();
    cc.querySelector('[data-cmp="'+box.dataset.cmp+'"]').focus({preventScroll:true});
  });
  const head = '<tr><th>Property</th>'+els.map(e => '<th style="color:var(--blue)">'+e.s+'</th>').join('')+'</tr>';
  const available=ordered.filter(k=>{
    const vals=els.map(e=>e[k]);
    return vals.some(isNum) && (!prefs.complete || vals.every(isNum)) && (!prefs.diff || new Set(vals).size>1);
  });
  const numeric=available.map((k,i)=>{
    const vals=els.map(e=>e[k]).filter(isNum);
    const span=Math.max(...vals.map(Math.abs)) || 1;
    const base=baseline[k];
    const target=i===0 && prefs.goal!=='none' && vals.length>1 ? Math[prefs.goal](...vals) : null;
    return '<tr><td>'+esc(propLabel(k))+'</td>'+els.map(el=>{
      const v=el[k];
      if(!isNum(v)) return '<td>—</td>';
      const delta=isNum(base) && base!==0 && el!==baseline ? 100*(v-base)/Math.abs(base) : null;
      const mark=target===null ? '' : v===target ? ' ✓' : v===(prefs.goal==='max'?Math.min(...vals):Math.max(...vals)) ? ' ↓' : '';
      return '<td class="cmp-value" style="--score:'+100*Math.abs(v)/span+'%">'+esc(prettyMeasurement(fmtVal(k,v)))+
        (mark?'<strong class="'+(v===target?'wb-best':'wb-worst')+'">'+(v===target?' Best':' Worst')+'</strong>':'')+
        (delta===null?'':' <small>Δ '+(delta>0?'+':'')+Number(delta.toPrecision(3))+'%</small>')+'</td>';
    }).join('')+'</tr>';
  }).join('');
  const info=prefs.mode==='All' ? [
    ['Category',e=>CAT_NAMES[e.cat]],['Oxidation states',e=>fmtOv(e.ov)],
    ['Electron config',e=>e.ec],['Crystal structure',e=>e.cs],['Magnetism',e=>e.mag]
  ].filter(([,read])=>{
    const vals=els.map(read);
    return (!prefs.diff || new Set(vals).size>1) && (!prefs.complete || vals.every(v=>v && v!=='-'));
  }) : [];
  const rows=numeric+info.map(([label,read])=>'<tr><td>'+label+'</td>'+els.map(e=>'<td>'+esc(read(e)||'-')+'</td>').join('')+'</tr>').join('');
  cc.insertAdjacentHTML('beforeend','<div class="scroll-x"><table class="ct"><thead>'+head+'</thead><tbody>'+rows+'</tbody></table></div>'+
    (rows?'':'<p>No matching properties. Adjust the filters.</p>')+
    '<div class="wb-row"><button id="cmpExport">Export comparison CSV</button><button id="cmpMd">Export Markdown</button>'+projectPicker()+'<button id="cmpSave">Save to design sheet</button></div>');
  cc.querySelector('.study-project').onchange=e=>materialStudy.project=e.target.value;
  ui('cmpSave').onclick=()=>{
    materialStudy.project=cc.querySelector('.study-project').value;
    const ok=saveReference('Comparison · '+els.map(e=>e.s).join(' / '),prefs.mode+' · baseline '+baseline.s+' · '+prefs.goal+' '+(available.length?propLabel(available[0]):''),
      [...info.map(([label,read])=>label+' · '+els.map(e=>e.s+' '+(read(e)||'—')).join(', ')),...available.map(k=>propLabel(k)+' · '+els.map(e=>e.s+' '+fmtVal(k,e[k])).join(', '))].join(' | '));
    ui('cmpSave').textContent=ok?'Saved to design sheet':'Save failed · check browser storage';
  };
  document.getElementById('cmpExport').addEventListener('click', () => {
    const rows = [['Property', ...els.flatMap(e => [e.s,e.s+' unit'])]];
    for(const [label,read] of info) rows.push([label, ...els.flatMap(e => [read(e) || '', ''])]);
    for(const k of available){
      if(!els.some(e => isNum(e[k]))) continue;
      rows.push([propLabel(k), ...els.flatMap(e => {
        const {number,unit} = measurement(k,e[k]);
        // Group separators vary by locale. Only abundance and production use them.
        const grouped = (k === 'ppm' || k === 'prod') && e[k] >= 1000 && e[k] < 1e7;
        return [grouped ? String(Math.round(e[k])) : number,unit];
      })]);
    }
    const metadata=Array(els.length*2+1).fill('');
    metadata[0]='Baseline';metadata[1]=baseline.s;
    rows.push(metadata);
    rows.push(['Objective',prefs.goal,available.length?propLabel(available[0]):'',...metadata.slice(3)]);
    downloadText('compare-'+els.map(e => e.s).join('-')+'.csv',
      rows.map(row => row.map(csvField).join(',')).join('\n'));
  });
  ui('cmpMd').onclick = () => {
    const hdr = '| Property | ' + els.map(e => e.s).join(' | ') + ' |';
    const sep = '|---|' + els.map(() => '---').join('|') + '|';
    const body = available.filter(k => els.some(e => isNum(e[k]))).map(k =>
      '| ' + propLabel(k) + ' | ' + els.map(e => fmtVal(k, e[k])).join(' | ') + ' |');
    downloadText('compare-'+els.map(e => e.s).join('-')+'.md', [hdr, sep, ...body].join('\n') + '\n', 'text/markdown');
  };
}
