// Shared engineering analysis: unit parser, universal sweeps, sensitivity,
// and persistent experiments. Used by the IC workbench and Project
// Verification; evaluation functions are injected so every domain can reuse
// the same engine without duplicating UI or storage code.
const EngUnit=(()=>{
  // Canonical unit is SI for the dimension (Hz, F, ohm, W, V, A, s, m).
  const table={
    hz:['frequency',1],khz:['frequency',1e3],mhz:['frequency',1e6],ghz:['frequency',1e9],thz:['frequency',1e12],
    f:['capacitance',1],pf:['capacitance',1e-12],nf:['capacitance',1e-9],uf:['capacitance',1e-6],'µf':['capacitance',1e-6],
    'μf':['capacitance',1e-6],mf:['capacitance',1e-3],
    ohm:['resistance',1],'Ω':['resistance',1],kohm:['resistance',1e3],megohm:['resistance',1e6],
    w:['power',1],mw:['power',1e-3],uw:['power',1e-6],'µw':['power',1e-6],'μw':['power',1e-6],kw:['power',1e3],
    v:['voltage',1],mv:['voltage',1e-3],kv:['voltage',1e3],
    a:['current',1],ma:['current',1e-3],ua:['current',1e-6],'µa':['current',1e-6],'μa':['current',1e-6],
    s:['time',1],ms:['time',1e-3],us:['time',1e-6],'µs':['time',1e-6],'μs':['time',1e-6],ns:['time',1e-9],min:['time',60],
    m:['length',1],mm:['length',1e-3],cm:['length',1e-2],um:['length',1e-6],'µm':['length',1e-6],'μm':['length',1e-6],
    nm:['length',1e-9],mil:['length',25.4e-6],inch:['length',0.0254],in:['length',0.0254],
    db:['dimensionless',1],'%':['dimensionless',0.01],'':['dimensionless',1]
  };
  const prefixes={p:1e-12,n:1e-9,u:1e-6,'µ':1e-6,'μ':1e-6,m:1e-3,k:1e3,meg:1e6,g:1e9};
  const canonical={frequency:'Hz',capacitance:'F',resistance:'ohm',power:'W',voltage:'V',current:'A',time:'s',length:'m',dimensionless:''};
  const casePrefixes={T:1e12,G:1e9,Meg:1e6,MEG:1e6,M:1e6,k:1e3,K:1e3,m:1e-3,u:1e-6,'µ':1e-6,'μ':1e-6,n:1e-9,p:1e-12,f:1e-15};
  const baseUnits={hz:'frequency',f:'capacitance',ohm:'resistance','ω':'resistance',w:'power',v:'voltage',a:'current',s:'time'};
  function caseSensitiveUnit(raw){
    const pm=raw.match(/^(Meg|MEG|[TGMkKmuµμnpf])(.+)$/);
    if(!pm)return null;
    const rest=pm[2].toLowerCase();
    // a bare "mil" or "min" is a unit, not milli-/mega- of something
    if(!Object.hasOwn(baseUnits,rest))return null;
    // "Ms"/"MS" style capital-S is left alone; only a real base unit takes a prefix
    return[baseUnits[rest],casePrefixes[pm[1]]];
  }
  function parse(text,expectedDim){
    if(typeof text==='number'){if(!Number.isFinite(text))throw Error('Not a finite number.');return{value:text,dim:expectedDim||'dimensionless',unit:canonical[expectedDim]||'',raw:String(text)}}
    const m=String(text??'').trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([A-Za-zµμΩ%]*)$/);
    if(!m)throw Error('Enter a value like 4.7k, 100nF, 2.45GHz or 350uW.');
    const num=+m[1],raw=m[2]||'',lower=raw.toLowerCase();
    let dim,factor,unit;
    // Case carries meaning once any capital is typed: M = mega, m = milli (MW vs mW,
    // Mohm vs mohm). An all-lowercase unit keeps the old lenient reading.
    const caseUnit=raw!==lower?caseSensitiveUnit(raw):null;
    if(caseUnit){[dim,factor]=caseUnit;unit=canonical[dim]}
    else if(raw==='M'){dim='multiplier';factor=1e6;unit=''}   // bare 2M is mega, not metres
    else if(Object.hasOwn(table,lower)){[dim,factor]=table[lower];unit=canonical[dim]}
    else if(Object.hasOwn(prefixes,lower)||/^(meg|[pnumk])\w*$/i.test(lower)){
      // Bare engineering multiplier (4.7k, 2M): numeric scaling, no dimension.
      const pm=lower.match(/^(meg|[pnumkgµμ])(.*)$/);
      const rest=pm[2];
      if(rest&&Object.hasOwn(table,rest)){[dim]=table[rest];factor=prefixes[pm[1]]*table[rest][1];unit=canonical[dim]}
      else if(rest)throw Error('Unknown unit "'+raw+'".');
      else{dim='multiplier';factor=raw==='M'||raw==='meg'?1e6:prefixes[lower]??prefixes[lower.replace('meg','meg')];unit=''}
    }else throw Error('Unknown unit "'+raw+'".');
    if(!Number.isFinite(num*factor))throw Error('Value out of range.');
    if(expectedDim&&dim!==expectedDim&&dim!=='multiplier')
      throw Error('Unit mismatch: "'+text+'" is '+dim+', expected '+expectedDim+'.');
    return{value:num*factor,dim,unit,raw:String(text)};
  }
  function convert(text,toUnit){
    const to=(table[String(toUnit).toLowerCase()]||[])[1];
    if(to==null)throw Error('Unknown target unit "'+toUnit+'".');
    const parsed=parse(text);
    const targetDim=(table[String(toUnit).toLowerCase()]||[])[0];
    if(parsed.dim!==targetDim&&parsed.dim!=='multiplier')throw Error('Cannot convert '+parsed.dim+' to '+targetDim+'.');
    return parsed.value/to;
  }
  function format(value,dim){
    if(!Number.isFinite(value))return'-';
    const steps={frequency:[['THz',1e12],['GHz',1e9],['MHz',1e6],['kHz',1e3],['Hz',1]],
      capacitance:[['mF',1e-3],['µF',1e-6],['nF',1e-9],['pF',1e-12],['F',1]],
      resistance:[['Mohm',1e6],['kohm',1e3],['ohm',1]],
      power:[['kW',1e3],['W',1],['mW',1e-3],['µW',1e-6]],
      voltage:[['kV',1e3],['V',1],['mV',1e-3]],current:[['A',1],['mA',1e-3],['µA',1e-6]],
      time:[['s',1],['ms',1e-3],['µs',1e-6],['ns',1e-9]],
      length:[['m',1],['mm',1e-3],['µm',1e-6],['nm',1e-9]]}[dim]||[['',1]];
    const [label,f]=steps.find(([,x])=>Math.abs(value)>=x)||steps.at(-1);
    return icFmt(value/f)+' '+label;
  }
  return{parse,convert,format,table};
})();

const EngSweep=(()=>{
  function values(min,max,n,scale='lin'){
    n=Math.round(n);
    if(!Number.isFinite(min)||!Number.isFinite(max)||!Number.isInteger(n)||n<2||max<=min)throw Error('Sweep needs an increasing range and at least 2 points.');
    if(scale==='log'){
      if(min<=0)throw Error('Logarithmic sweep needs a positive start.');
      const a=Math.log(min),b=Math.log(max);
      return Array.from({length:n},(_,i)=>Math.exp(a+(b-a)*i/(n-1)));
    }
    if(scale!=='lin')throw Error('Sweep scale must be lin or log.');
    return Array.from({length:n},(_,i)=>min+(max-min)*i/(n-1));
  }
  // eval(x) returns an object of margins (all >= 0 passes) or a bare number.
  function run1D({min,max,n=21,scale='lin',eval:fn}){
    const rows=values(min,max,n,scale).map(x=>{
      const m=fn(x),metrics=m&&typeof m==='object'?m:{margin:+m};
      const margins=Object.values(metrics);
      return{x,metrics,margin:Math.min(...margins),pass:margins.every(v=>Number.isFinite(v)&&v>=0)};
    });
    if(!rows.every(r=>Object.values(r.metrics).every(Number.isFinite)))throw Error('Sweep produced non-finite results. Reduce the range.');
    return rows;
  }
  function run2D({xMin,xMax,yMin,yMax,nx=7,ny=7,scale='lin',eval:fn}){
    const xs=values(xMin,xMax,nx,scale),ys=values(yMin,yMax,ny,scale);
    const cells=ys.map(y=>xs.map(x=>{
      const m=fn(x,y),margin=m&&typeof m==='object'?Math.min(...Object.values(m)):+m;
      if(!Number.isFinite(margin))throw Error('Sweep produced non-finite results. Reduce the range.');
      return{x,y,margin,pass:margin>=0};
    }));
    return{xs,ys,cells};
  }
  function passRanges(rows){
    const out=[];let start=null;
    rows.forEach((r,i)=>{if(r.pass&&start===null)start=i;if(!r.pass&&start!==null){out.push([rows[start].x,rows[i-1].x]);start=null}});
    if(start!==null)out.push([rows[start].x,rows.at(-1).x]);
    return out;
  }
  return{values,run1D,run2D,passRanges};
})();

const EngExperiments=(()=>{
  const KEY='pt.experiments.v1';
  let memory=[];
  function load(){
    try{const v=JSON.parse(localStorage.getItem(KEY));if(Array.isArray(v))return v}catch{}
    return memory;
  }
  function persist(list){
    memory=list;
    try{localStorage.setItem(KEY,JSON.stringify(list))}catch{throw Error('Experiment storage full or unavailable. Export and clear old experiments.')}
  }
  function save(exp){
    if(!exp||typeof exp.name!=='string'||!exp.name.trim())throw Error('Give the experiment a name.');
    const list=load();
    const row={id:'EXP-'+Date.now().toString(36),name:exp.name.trim().slice(0,120),kind:exp.kind||'sweep',
      time:new Date().toISOString(),modelVersion:exp.modelVersion||'Workbench review 1',
      rev:exp.rev||'',config:exp.config||{},design:exp.design?JSON.parse(JSON.stringify(exp.design)):null,head:exp.head||[],rows:(exp.rows||[]).slice(0,5000).map(r=>r.map(v=>typeof v==='number'?+v.toPrecision(8):v))};
    list.unshift(row);persist(list.slice(0,50));
    return row;
  }
  function remove(id){persist(load().filter(e=>e.id!==id))}
  function csv(exp){
    const dq=String.fromCharCode(34);
    const q=v=>/["\,\n]/.test(String(v))?dq+String(v).replaceAll(dq,dq+dq)+dq:v;
    return[exp.head,...exp.rows].map(r=>r.map(q).join(',')).join('\n');
  }
  function download(exp){downloadText(exp.name.replace(/[^\w.-]+/g,'-')+'.csv',csv(exp),'text/csv')}
  function renderLibrary(host,onLoad){
    if(!host)return;
    const draw=()=>{
      const list=load();
      host.innerHTML='<h3>Saved experiments ('+list.length+')</h3>'+
        (list.length?icTable(['Name','Kind','Saved','Rev',''],list.map(e=>[e.name,e.kind,e.time.slice(0,19).replace('T',' '),e.rev||'-',
          {html:'<button type="button" data-exp-load="'+e.id+'">Load</button> <button type="button" data-exp-csv="'+e.id+'">CSV</button> <button type="button" data-exp-del="'+e.id+'">Delete</button>'}])):'<p>No saved experiments yet. Run a sweep and choose Save experiment.</p>');
      host.querySelectorAll('[data-exp-del]').forEach(b=>b.onclick=()=>{remove(b.dataset.expDel);draw()});
      host.querySelectorAll('[data-exp-csv]').forEach(b=>b.onclick=()=>download(list.find(e=>e.id===b.dataset.expCsv)));
      host.querySelectorAll('[data-exp-load]').forEach(b=>b.onclick=()=>onLoad&&onLoad(list.find(e=>e.id===b.dataset.expLoad)));
    };
    draw();return draw;
  }
  return{KEY,load,save,remove,csv,download,renderLibrary};
})();

const EngAnalysis=(()=>{
  function otaSensitivity(s,metricIndex=2){
    const fields=icOtaStudyFields(s.ota),specs=icSpecs(s);
    const corners=icCornerList(s).map(c=>({c,state:icApplyCorner(s,c)}));
    const marginsFor=ota=>icOtaMargins(s,corners.map(({c,state})=>({c,r:icEvaluateOta({...state,ota})})));
    const base=marginsFor(s.ota),target=base[metricIndex];
    const rows=Object.entries(fields).map(([key,[label,pUnit,min]])=>{
      const from=s.ota[key]||0.5,up=Math.max(min,from*1.1),down=Math.max(min,from*0.9);
      const deltaOf=to=>(marginsFor({...s.ota,[key]:to})[metricIndex].margin-target.margin);
      const dUp=deltaOf(up),dDown=deltaOf(down),swing=dUp-dDown;
      return{key,label,unit:pUnit,from,up,down,dUp,dDown,swing,delta:dUp};
    }).sort((a,b)=>Math.abs(b.swing)-Math.abs(a.swing));
    const max=Math.max(...rows.map(r=>Math.abs(r.swing)),1e-12);
    rows.forEach(r=>r.influence=Math.abs(r.swing)>=0.66*max?'Very high':Math.abs(r.swing)>=0.33*max?'High':Math.abs(r.swing)>=0.1*max?'Medium':'Low');
    const fixes=typeof icFixAdvisor==='function'?icFixAdvisor(s,{otaCorners:corners.map(({c,state})=>({c,r:icEvaluateOta(state)}))}):[];
    return{rows,base,target,specs,fixes};
  }
  function mountIc(box,s){
    const panel=document.createElement('details');panel.className='ic-box';
    panel.innerHTML='<summary>Sensitivity, 2D sweep &amp; experiments</summary>'+
      '<div class="ic-fields"><label>Metric<select data-an-metric>'+icSpecs(s).map(([label],i)=>'<option value="'+i+'"'+(i===2?' selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label>'+
      '<label>2D X<select data-an-x></select></label><label>2D Y<select data-an-y></select></label>'+
      '<label>Grid<select data-an-n><option>5</option><option selected>7</option><option>9</option></select></label></div>'+
      '<div class="ic-actions"><button type="button" data-an-sens>Run ±10% sensitivity</button><button type="button" data-an-corners>Run corner heatmap</button><button type="button" data-an-2d>Run 2D sweep</button>'+
      '<button type="button" data-an-save disabled>Save 2D experiment</button></div>'+
      '<label>Experiment name <input data-an-name value="OTA 2D sweep"></label><p role="status"></p><div data-an-out></div><div data-an-lib></div>';
    box.append(panel);
    const q=x=>panel.querySelector('[data-an-'+x+']'),out=q('out'),status=panel.querySelector('[role=status]');
    const fields=icOtaStudyFields(s.ota),opts=Object.entries(fields).map(([k,[l,u]])=>'<option value="'+k+'">'+esc(l)+' · '+esc(u)+'</option>').join('');
    q('x').innerHTML=opts;q('y').innerHTML=opts;q('y').value='itail' in fields?'itail':Object.keys(fields).at(-1);
    if(q('x').value===q('y').value)q('y').selectedIndex=1;
    let grid=null,fixes=[];
    const drawLib=()=>EngExperiments.renderLibrary(q('lib'),exp=>{status.textContent='Loaded "'+exp.name+'" ('+exp.rows.length+' rows). Re-run to apply it to the current design.'});
    drawLib();
    q('sens').onclick=()=>{
      try{
        const{rows,target,fixes:f}=otaSensitivity(s,+q('metric').value);fixes=f;
        const unit=icSpecs(s)[+q('metric').value][3];
        out.innerHTML=icTable(['Parameter','Change','Worst-margin change','Influence','Bar (%)'],rows.map(r=>[r.label,
          '+10% ('+icFmt(r.from)+' → '+icFmt(r.up)+' '+r.unit+')',
          (r.delta>=0?'+':'')+icFmt(r.delta)+' '+unit,r.influence,icFmt(100*Math.abs(r.swing)/Math.max(...rows.map(x=>Math.abs(x.swing)),1e-12))]))+
          (fixes.length?'<p>Suggested adjustments: '+esc(fixes.map(f=>f.label+' '+f.from+' → '+f.to+' '+f.pUnit).join(' · '))+'</p>':'')+
          '<p>Base worst margin for target: '+icFmt(target.margin)+' '+unit+' at '+esc(icCondition(target.worst.c))+'.</p>';
      }catch(e){status.textContent=e.message}
    };
    q('corners').onclick=()=>{
      try{
        const mi=+q('metric').value,[label,key,target,unit,direction=1]=icSpecs(s)[mi];
        const cases=icCornerList(s).map(c=>({c,r:icEvaluateOta(icApplyCorner(s,c))}));
        const procs=[...new Set(cases.map(x=>x.c.name))],temps=[...new Set(cases.map(x=>x.c.temp))].sort((a,b)=>a-b);
        const margins=icOtaMargins(s,cases),worst=margins[mi].worst;
        const cell=(proc,temp)=>{
          const hit=cases.filter(x=>x.c.name===proc&&x.c.temp===temp).sort((a,b)=>direction*b.r[key]-direction*a.r[key])[0];
          if(!hit)return '<td>-</td>';
          const pass=direction*(hit.r[key]-target)>=0,isWorst=hit===worst;
          return '<td title="'+esc(icCondition(hit.c))+(isWorst?' · limiting corner':'')+'" style="background:'+(pass?'rgba(40,167,69,.35)':'rgba(220,53,69,.35)')+(isWorst?';outline:2px solid currentColor':'')+'">'+icFmt(hit.r[key])+'</td>';
        };
        out.innerHTML='<p>Corner heatmap - '+esc(label)+' ('+esc(unit)+'), target '+(direction>0?'≥':'≤')+' '+icFmt(target)+'. Rows: process, columns: temperature. Outlined cell is the limiting corner.</p>'+
          '<div class="scroll-x"><table class="pb-table"><thead><tr><th>Process</th>'+temps.map(t=>'<th>'+icFmt(t)+' °C</th>').join('')+'</tr></thead><tbody>'+
          procs.map(proc=>'<tr><th>'+esc(proc)+'</th>'+temps.map(t=>cell(proc,t)).join('')+'</tr>').join('')+'</tbody></table></div>'+
          '<p>Limiting corner: <b>'+esc(icCondition(worst.c))+'</b> · '+esc(label)+' = '+icFmt(worst.r[key])+' '+esc(unit)+' · margin '+icFmt(margins[mi].margin)+' '+esc(unit)+'.</p>';
        status.textContent='Corner heatmap complete.';
      }catch(e){status.textContent=e.message}
    };
    q('2d').onclick=()=>{
      try{
        const xk=q('x').value,yk=q('y').value;
        if(xk===yk)throw Error('Choose two different sweep parameters.');
        const xi=+q('n').value,corners=icCornerList(s).map(c=>({c,state:icApplyCorner(s,c)})),mi=+q('metric').value;
        const range=k=>{const v=s.ota[k]||0.5,mn=fields[k][2];return[Math.max(mn,v*0.5),v*1.5]};
        const[xl,xh]=range(xk),[yl,yh]=range(yk);
        grid=EngSweep.run2D({xMin:xl,xMax:xh,yMin:yl,yMax:yh,nx:xi,ny:xi,eval:(x,y)=>{
          const ota={...s.ota,[xk]:x,[yk]:y};
          return{margin:icOtaMargins(s,corners.map(({c,state})=>({c,r:icEvaluateOta({...state,ota})}))) [mi].margin};
        }});
        grid.meta={xk,yk,mi,xl,xh,yl,yh};
        const unit=icSpecs(s)[mi][3];
        out.innerHTML='<p>Worst-case '+esc(icSpecs(s)[mi][0])+' margin ('+esc(unit)+') · rows '+esc(fields[yk][0])+', columns '+esc(fields[xk][0])+'</p>'+
          '<div class="scroll-x"><table class="pb-table"><thead><tr><th></th>'+grid.xs.map(x=>'<th>'+icFmt(x)+'</th>').join('')+'</tr></thead><tbody>'+
          grid.cells.map((row,i)=>'<tr><th>'+icFmt(grid.ys[i])+'</th>'+row.map(c=>'<td style="background:'+(c.pass?'rgba(40,167,69,.35)':'rgba(220,53,69,.35)')+'">'+icFmt(c.margin)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
        q('save').disabled=false;status.textContent='2D sweep complete.';
      }catch(e){status.textContent=e.message}
    };
    q('save').onclick=()=>{
      if(!grid)return;
      try{
        const{xk,yk,mi}=grid.meta;
        const spec=icSpecs(s)[mi]||[];
        EngExperiments.save({name:q('name').value,kind:'ota-2d-sweep',rev:s.meta.rev,design:s,
          config:{x:{field:xk,min:grid.meta.xl,max:grid.meta.xh},y:{field:yk,min:grid.meta.yl,max:grid.meta.yh},points:grid.xs.length,
            metric:{index:mi,label:spec[0]||'',unit:spec[3]||''},[xk]:[grid.meta.xl,grid.meta.xh],[yk]:[grid.meta.yl,grid.meta.yh]},head:[fields[yk][0],...grid.xs.map(x=>fields[xk][0]+'='+icFmt(x))],
           rows:grid.cells.map((row,i)=>[grid.ys[i],...row.map(c=>c.margin)])});
        drawLib();status.textContent='Experiment saved.';
      }catch(e){status.textContent=e.message}
    };
  }
  function mountProjectLibrary(host,onLoad){
    const el=document.createElement('div');
    el.innerHTML='<h3>Engineering units</h3><div class="pj-line"><label>Value <input data-u-in placeholder="2.45GHz" aria-label="Engineering unit value"></label>'+
      '<label>Dimension <select data-u-dim><option value="">Any</option>'+['frequency','capacitance','resistance','power','voltage','current','time','length'].map(d=>'<option>'+d+'</option>').join('')+'</select></label>'+
      '<span data-u-out role="status"></span></div><div data-exp-lib></div>';
    host.append(el);
    const inp=el.querySelector('[data-u-in]'),sel=el.querySelector('[data-u-dim]'),o=el.querySelector('[data-u-out]');
    const go=()=>{try{const p=EngUnit.parse(inp.value,sel.value||undefined);o.textContent=inp.value.trim()+' = '+EngUnit.format(p.value,p.dim==='multiplier'?'':p.dim)+(p.unit?' ('+p.value+' '+p.unit+')':'')}catch(e){o.textContent=e.message}};
    inp.oninput=go;sel.onchange=go;
    return EngExperiments.renderLibrary(el.querySelector('[data-exp-lib]'),onLoad);
  }
  return{otaSensitivity,mountIc,mountProjectLibrary};
})();
