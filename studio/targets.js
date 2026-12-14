const StudioTargets=(()=>{
  const D=StudioDesign,studies=new WeakMap();
  const signature=s=>JSON.stringify([s.parts,s.wires,s.targets,s.study,s.duration,s.tol,s.drive,s.ambient]);
  let active='',project,epoch=0,kind='rc';
  const pick=(k,label,list,v)=>'<label>'+label+'<select data-d="'+k+'">'+list.map(([id,name])=>icOption(id,name,v)).join('')+'</select></label>';
  const field=(k,label,x='')=>'<label>'+label+'<input data-d="'+k+'" type="text" value="'+esc(x??'')+'"></label>';
  const btn=(k,name,on=false)=>'<button data-d="'+k+'" aria-pressed="'+on+'">'+name+'</button>';
  const table=(head,rows)=>'<div class="scroll-x"><table class="pb-table"><thead><tr>'+head.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  const tag=(pass,text)=>'<b class="sd-'+(pass?'ok':'fail')+'">'+text+'</b>';
  const fmt=(x,u)=>x==null?'—':u==='V/V'?icFmt(x)+'×':schFmt(x,u);
  function render(box,s,m,api){
    const token=++epoch;
    if(project!==s){project=s;active=s.targets?.length?'targets':'';}
    s.targets??=[];
    s.study??={samples:200,seed:42,cold:25,hot:25,objective:'center'};
    const spec=s.targets,cfg=s.study;
    const unit=i=>D.targetUnit(spec[i],s);
    const targetName=t=>D.fields[t.type]+' · '+esc(t.id)+(t.pin?'.'+t.pin:'')+(t.type==='gain'?' at '+schFmt(t.hz,'Hz'):'');
    const range=(t,i)=>fmt(t.lo,unit(i))+' … '+fmt(t.hi,unit(i));
    const q=k=>box.querySelector('[data-d="'+k+'"]');
    const num=k=>{
      const v=D.parse(q(k).value);
      if(!Number.isFinite(v))throw Error('Check '+q(k).parentNode.firstChild.textContent+'. Use a number or an engineering suffix.');
      return v;
    };
    let result,reason='';
    if(spec.length)try{result=D.measure(s,m);}catch(e){reason=e.message;}
    const count=result?.margins.filter(x=>x>=0).length||0;
    const sections={synth:'Generate circuit',blocks:'Building blocks',targets:'Targets ('+spec.length+')',stats:'Tolerances',opt:'Optimize',fix:'Diagnostics',review:'Design review',pcb:'PCB handoff',export:'Export & Report'};
    const status=reason?tag(false,'Review targets'):spec.length?tag(result.pass,count+'/'+spec.length+' targets met'+(result.ratings.length?' · rating exceeded':'')):'';
    box.innerHTML='<div class="sd-nav">'+Object.entries(sections).map(([k,n])=>btn(k,n,active===k)).join('')+status+'</div>'+
      (active?'<div class="sd-panel"><div data-d="body"></div><div data-d="message" role="status"></div><div data-d="output"></div></div>':'');
    for(const k in sections)q(k).onclick=()=>{active=active===k?'':k;render(box,s,m,api);};
    if(!active)return;
    const body=q('body'),out=q('output'),msg=q('message');
    const report=e=>msg.textContent=e.message||e;
    const bind=(key,fn)=>q(key).onclick=async()=>{try{msg.textContent='';await fn();}catch(e){if(token===epoch)report(e);}};
    function select(id){api.focus(id);box.closest('.st-hide-inspect')?.querySelector('[data-st=inspect]')?.click();}
    function targetTable(){
      return table(['Measurement','Limits','Nominal','Margin','Status',''],spec.map((t,i)=>[
        btn('loc'+i,targetName(t)),range(t,i),fmt(result?.values[i],unit(i)),fmt(result?.margins[i],unit(i)),
        result?tag(result.margins[i]>=0,result.margins[i]>=0?'Pass':'Fail'):'Unknown',
        btn('change'+i,'Edit')+btn('del'+i,'Remove')]));
    }
    if(active==='synth'){
      const desc=D.generators[kind];
      body.innerHTML='<div class="sd-row">'+pick('template','Circuit',Object.entries(D.generators).map(([k,d])=>[k,d[0]]),kind)+
        desc.map((x,i)=>i%2?field('arg'+i,x,desc[i+1]):'').join('')+btn('generate','Create project')+'</div>'+
        '<small>Creates an editable project with initial targets and E24 sizing where applicable. Use 4.7k, 100n, 2.2u or 10M.</small>';
      q('template').onchange=()=>{kind=q('template').value;render(box,s,m,api);};
      bind('generate',()=>{
        const next=D.generate(kind,desc.flatMap((x,i)=>i%2?[num('arg'+i)]:[]));
        D.measure(next);api.activate(next);
      });return;
    }
    if(active==='targets'){
      body.classList.add('sd-targets');
      body.innerHTML=(s.basis?'<small>'+esc(s.basis)+'</small>':'')+(spec.length?targetTable():'')+
        '<div class="sd-row" data-d="form"></div><small>Blank bounds are open. Use SI units. AC uses the selected unit drive. Cutoff is the first low-pass crossing relative to the low-frequency response. Droop uses the transient window.</small>';
      if(reason)report(reason);
      function form(index=-1,type){
        const t=spec[index]||{type:'voltage',hz:1000};type=type||t.type;
        const branch=['power','current'].includes(type);
        const pairs=branch?m.parts.map(p=>[p.id,p.id]):[...m.groups].filter(([name])=>name!=='0').map(([name,keys])=>{
          const pin=keys.find(k=>k.startsWith('J'))||keys[0];return [pin,name+' · '+pin];});
        const u=D.targetUnit({type},s);
        const existing=t.id+(branch?'':'.'+(t.pin||'a'));
        q('form').innerHTML=pick('type','Measure',Object.entries(D.fields),type)+pick('at',branch?'Component':'Net',pairs,existing)+
          field('min','Minimum · '+u,t.lo)+field('max','Maximum · '+u,t.hi)+(type==='gain'?field('hz','Frequency · Hz',t.hz):'')+
          btn('add',index<0?'Add target':'Update target')+(index>=0?btn('cancel','Cancel'):'');
        q('type').onchange=()=>form(index,q('type').value);
        if(index>=0)bind('cancel',()=>form());
        bind('add',()=>{
          const bound=k=>q(k).value.trim()?num(k):null;
          const [id,pin]=q('at').value.split('.'),lo=bound('min'),hi=bound('max'),hz=type==='gain'?num('hz'):1000;
          if(type==='cutoff'&&(lo!=null&&lo<0||(hi??lo)<=0))throw Error('Enter a positive cutoff range.');
          if(!id||lo==null&&hi==null||lo!=null&&hi!=null&&lo>hi||hz<=0)throw Error('Select a measurement point, positive frequency and at least one valid bound.');
          api.edit(()=>spec.splice(index<0?spec.length:index,index<0?0:1,{id,pin,type,lo,hi,hz}));
        });
      }
      form();
      spec.forEach((t,i)=>{
        bind('loc'+i,()=>select(t.id));bind('change'+i,()=>form(i));bind('del'+i,()=>api.edit(()=>spec.splice(i,1)));
      });return;
    }
    const passives=s.parts.filter(p=>'RCL'.includes(p.t)&&p.v>0);
    if(active==='review'){
      const study=studies.get(s);
      const rows=StudioBench.review(s,m,api.run,result,study?.key===signature(s)?study:null);
      const levels=['Fail','Review','Missing','Pass'];
      rows.sort((a,b)=>levels.indexOf(a.status)-levels.indexOf(b.status));
      body.innerHTML='<div class="sd-line">'+levels.map(k=>'<b class="review-'+k+'">'+rows.filter(r=>r.status===k).length+' '+k+'</b>').join(' · ')+
        '</div><small>Entered limits only. Checks DC and sampled peaks in the current run. Review from 80% usage. Thermal estimates use steady DC. Select a part to inspect.</small>'+
        table(['Check','Status','Part','Finding'],rows.map((r,i)=>[r.check,'<b class="review-'+r.status+'">'+r.status+'</b>',r.id?btn('jump'+i,r.id):'',esc(r.text)+
          (r.fix?' '+btn('fix'+i,'Set '+r.fix.id+' to '+schFmt(r.fix.value,'F')):'')]));
      rows.forEach(({fix},i)=>{
        if(fix)bind('fix'+i,()=>api.edit(()=>s.parts.find(p=>p.id===fix.id).v=fix.value));
      });
      rows.forEach((r,i)=>{if(r.id)bind('jump'+i,()=>select(r.id));});return;
    }
    if(active==='fix'){
      const list=m.faults.concat(result?.ratings.map(r=>({id:r.id,text:r.id+' · '+fmt(r.val,r.u)+' exceeds '+fmt(r.lim,r.u)+'. Choose a part rated above '+fmt(r.val,r.u)+' or reduce the applied load.'}))||[]);
      if(reason)list.push({text:reason});
      result?.margins.forEach((v,i)=>{
        if(v>=0)return;
        const t=spec[i],low=result.values[i]<t.lo;
        const action=t.type==='cutoff'?(low?'Decrease':'Increase')+' the RC time constant.':t.type==='power'?'Check branch current and resistance.':
          t.type==='droop'?'Check source resistance and available output capacitance.':'Review the source and load, then try Optimize.';
        list.push({id:t.id,text:D.fields[t.type]+' is '+fmt(-v,unit(i))+' '+(low?'below minimum':'above maximum')+'. '+action});
      });
      if(!spec.length&&!m.faults.length){
        try{D.measure(s,m).ratings.forEach(r=>list.push({id:r.id,text:r.id+' exceeds '+fmt(r.lim,r.u)+' at DC. Review load and part rating.'}));}catch(e){list.push({text:e.message});}
      }
      const gaps=m.parts.filter(p=>!p.maxA&&!p.limit&&!p.maxV);
      body.innerHTML=(list.length?list.map((item,i)=>'<div class="sd-line">'+(item.id?btn('loc'+i,item.id):'')+esc(item.text)+'</div>').join(''):tag(true,'No DC or target violations detected.'))+
        '<small>'+gaps.length+' components without ratings. Enter limits in Inspector → Ratings. Review sampled peaks in the analysis below.</small>'+
        (passives.length?btn('try','Find candidate values'):'');
      list.forEach((r,i)=>{if(r.id)bind('loc'+i,()=>select(r.id));});
      if(q('try'))bind('try',()=>{active='opt';render(box,s,m,api);});return;
    }
    if(active==='blocks'){
      const sheets=(api.sheets?api.sheets():[]).filter(sh=>sh.proj!==s);
      const all=[...Object.entries(StudioExport.blocks).map(([id,b])=>({id,...b})),...StudioExport.customBlocks().map((b,i)=>({id:'custom_'+i,...b}))];
      body.innerHTML='<div class="sd-row">'+
        '<label>Save current circuit as block<input data-d="blkname" aria-label="Custom building block name" type="text" placeholder="e.g. Sensor Preamp"></label>'+
        btn('blksave','Save custom block')+btn('syncdsp','Sync AAF from DSP')+
        (sheets.length?pick('subsheet','Instantiate open sheet',sheets.map((sh,i)=>[i,sh.name+' ('+sh.proj.parts.length+' parts)']),0)+btn('inssheet','Insert sheet as subcircuit'):'')+'</div>'+
        table(['Category','Building Block','Description',''],all.map((b,i)=>[
          '<b>'+esc(b.cat)+'</b>',esc(b.name),esc(b.desc),btn('ins'+i,'Insert into schematic')
        ]));
      bind('blksave',()=>{
        const nm=q('blkname').value.trim();
        if(!nm)throw Error('Enter a name for the custom block.');
        StudioExport.saveCustomBlock(nm,s);render(box,s,m,api);
      });
      bind('syncdsp',()=>{
        if(typeof SchematicStudio==='undefined'||!SchematicStudio.openProject)return;
        SchematicStudio.openProject(StudioExport.buildFromDspAaf(typeof dspState!=='undefined'?dspState:null));
      });
      if(sheets.length)bind('inssheet',()=>{
        const src=sheets[+q('subsheet').value]?.proj;if(!src||!src.parts.length)throw Error('Selected sheet is empty.');
        api.edit(()=>{const ids=StudioExport.insertSheet(s,src);if(ids.length)api.focus(ids[0]);});
      });
      all.forEach((b,i)=>bind('ins'+i,()=>api.edit(()=>{
        const ids=StudioExport.insertBlock(s,b);
        if(ids.length)api.focus(ids[0]);
      })));
      return;
    }
    if(active==='pcb'){
      const sum=StudioExport.pcbSummary(s,m,api.run);
      body.innerHTML='<div class="sd-row">'+
        '<span><b>Max I:</b> '+schFmt(sum.maxI,'A')+'</span>'+
        '<span><b>Total Heat:</b> '+schFmt(sum.totP,'W')+(sum.hotPart?' ('+sum.hotPart+')':'')+'</span>'+
        btn('topcb','Send currents & thermal to PCB Design →')+'</div>'+
        (sum.traces.length?table(['Part','Net','Sim Current','Min Trace (1 oz, 10°C)','Layout Note'],sum.traces.map(t=>[
          btn('pt'+t.id,t.id),esc(t.net),schFmt(t.amps,'A'),t.wMm.toFixed(2)+' mm',esc(t.loop)
        ])):'<small>Run DC simulation or increase load current (≥50 mA) to see high-current trace sizing.</small>')+
        (sum.decoupling.length?table(['IC / Reg','Decoupling Check','PCB Recommendation'],sum.decoupling.map(d=>[
          btn('pd'+d.id,d.id),tag(d.ok,d.ok?'OK':'Review'),esc(d.rec)
        ])):'');
      bind('topcb',()=>{if(!StudioExport.sendToPcb(s,m,api.run))throw Error('PCB Design workspace unavailable.');});
      sum.traces.forEach(t=>bind('pt'+t.id,()=>select(t.id)));
      sum.decoupling.forEach(d=>bind('pd'+d.id,()=>select(d.id)));
      return;
    }
    if(active==='export'){
      const base=(s.name||'schematic').toLowerCase().replace(/[^a-z0-9]+/g,'-');
      const simp=StudioExport.simplifiedModels(m);
      body.innerHTML='<div class="sd-row">'+
        btn('exkicad','Wired KiCad (.kicad_sch) ↓')+btn('exnet','KiCad Netlist (.net) ↓')+btn('exasc','LTspice (.asc) ↓')+btn('exxsch','xschem (.sch) ↓')+btn('exspice','SPICE Netlist (.cir) ↓')+
        btn('expy','Python/ngspice (.py) ↓')+btn('exs2p','Touchstone (.s2p) ↓')+btn('exbom','BOM (.csv) ↓')+btn('exfabbom','Fab BOM (.csv) ↓')+btn('exsvg','Printable SVG ↓')+
        btn('exmd','Design Report (.md) ↓')+btn('exjson','Export Project (.json) ↓')+btn('exall','Archive All Workbenches (.json) ↓')+
        btn('imjson','Import JSON / Archive')+btn('imspice','Import SPICE / LTspice / KiCad')+
        '<input data-d="imfile" aria-label="Import Schematic Studio project or workbench archive JSON" type="file" accept=".json" hidden>'+
        '<input data-d="imcir" aria-label="Import SPICE, LTspice or KiCad schematic file" type="file" accept=".cir,.sp,.net,.asc,.kicad_sch,.txt" hidden></div>'+
        (simp.length?'<div data-d="modelNote" class="sd-line" style="font-size:12px;color:#fbbf24">⚠ Simplified SPICE models: '+esc(simp.join(' · '))+'</div>':'')+
        '<small>KiCad (.kicad_sch / .net), LTspice (.asc), xschem, Python/ngspice, Touchstone (.s2p) and grouped Fab BOMs ready for external tools. Paste SPICE, LTspice or KiCad below to import.</small>'+
        '<div class="sd-row" style="margin-top:6px">'+btn('excopy','Copy preview')+btn('loadspice','Load SPICE / LTspice / KiCad →')+'</div>'+
        '<textarea data-d="expre" aria-label="Export preview or SPICE import box" rows="10" style="width:100%;margin-top:6px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px;background:var(--bg);color:var(--cyan);padding:8px;border:var(--edge);border-radius:6px"></textarea>';
      try{q('expre').value=StudioExport.kicadSch(s,m);}catch(err){report(err);}
      bind('exkicad',()=>{const t=StudioExport.kicadSch(s,m);q('expre').value=t;downloadText(base+'.kicad_sch',t,'text/plain');});
      bind('exnet',()=>{const t=StudioExport.kicadNetlist(s,m);q('expre').value=t;downloadText(base+'.net',t,'text/plain');});
      bind('exasc',()=>{const t=StudioExport.ltspiceAsc(s,m);q('expre').value=t;downloadText(base+'.asc',t,'text/plain');});
      bind('exxsch',()=>{const t=StudioExport.xschemSch(s,m);q('expre').value=t;downloadText(base+'.sch',t,'text/plain');});
      bind('exspice',()=>{const t=StudioExport.spice(s,m);q('expre').value=t;downloadText(base+'.cir',t,'text/plain');});
      bind('expy',()=>{const t=StudioExport.pythonNgspice(s,m);q('expre').value=t;downloadText(base+'_verify.py',t,'text/x-python');});
      bind('exs2p',()=>{const t=StudioExport.touchstoneS2p(s,m,api.run);q('expre').value=t;downloadText(base+'.s2p',t,'text/plain');});
      bind('exbom',()=>{const t=StudioExport.bomCsv(s,m,api.run);q('expre').value=t;downloadText(base+'-bom.csv',t,'text/csv');});
      bind('exfabbom',()=>{const t=StudioExport.fabBomCsv(s);q('expre').value=t;downloadText(base+'-fab-bom.csv',t,'text/csv');});
      bind('excopy',()=>{navigator.clipboard?.writeText(q('expre').value);q('excopy').textContent='Copied';setTimeout(()=>{if(q('excopy'))q('excopy').textContent='Copy preview';},1200);});
      bind('exsvg',()=>{const el=document.querySelector('#studio-view [data-st="canvas"]');if(el)downloadText(base+'.svg',el.outerHTML,'image/svg+xml');});
      bind('exmd',()=>{const t=StudioExport.reportMd(s,m,api.run);q('expre').value=t;downloadText(base+'-report.md',t,'text/markdown');});
      bind('exjson',()=>{const t=StudioExport.projectJson(s);q('expre').value=t;downloadText(base+'.studio.json',t,'application/json');});
      bind('exall',()=>{if(typeof exportWorkbenchArchive==='function'){const t=exportWorkbenchArchive();q('expre').value=t;downloadText('engineering-workbench-archive.json',t,'application/json');}});
      bind('imjson',()=>q('imfile').click());
      bind('imspice',()=>q('imcir').click());
      const parseNet=txt=>/^\s*\(kicad_sch\b/.test(txt)?StudioExport.importKicadSch(txt):/^\s*Version\s+4/i.test(txt)?StudioExport.importLtspiceAsc(txt):StudioExport.importSpice(txt);
      bind('loadspice',()=>api.activate(parseNet(q('expre').value)));
      q('imcir').onchange=async e=>{
        const file=e.target.files[0];if(!file)return;
        try{api.activate(parseNet(await file.text()));}catch(err){report(err);}
      };
      q('imfile').onchange=async e=>{
        const file=e.target.files[0];if(!file)return;
        try{
          const txt=await file.text(), d=JSON.parse(txt);
          if(d?.format==='WORKBENCH-1'&&typeof importWorkbenchArchive==='function'){importWorkbenchArchive(txt);report('Restored WORKBENCH-1 archive across all workbenches.');return;}
          if(d?.format!=='STUDIO-1'||!d.project?.parts)throw Error('Expected STUDIO-1 or WORKBENCH-1 JSON.');
          api.activate(d.project);
        }catch(err){report(err);}
      };
      return;
    }
    if(!result){body.textContent=reason||'Add at least one measurement under Targets, or generate a circuit with targets.';return;}
    const stats=active==='stats';
    const vars=stats?s.parts.filter(p=>!'GJ'.includes(p.t)):passives;
    body.innerHTML='<div class="sd-row">'+(stats?field('samples','Trials · 10–5000',cfg.samples)+field('seed','Seed',cfg.seed)+field('cold','Min temp · °C',cfg.cold)+field('hot','Max temp · °C',cfg.hot):
      pick('objective','After meeting limits',[['center','Closest to target centers'],['loss','Lowest DC resistor loss']],cfg.objective))+
      btn('go',stats?'Run study':'Search E24 values')+btn('stop','Stop')+'</div>'+
      '<small>'+(stats?'Independent uniform value errors and one shared uniform temperature per trial. Temperature acts through entered ppm/°C from 25 °C. Click a component to edit variation.':
        'Ranks nominal target and DC rating violations first. Searches nearby standard values and selected pairs. Check tolerance after applying.')+'</small>'+
      '<div class="sd-row">'+vars.map((p,i)=>btn('part'+i,p.id+' · '+(stats?'±'+(p.variation||0)+'%':p.locked?'locked':schFmt(p.v,StudioParts.types[p.t][1])),!stats&&p.locked)).join('')+'</div>';
    vars.forEach((p,i)=>bind('part'+i,()=>{
      if(stats){select(p.id);const el=document.querySelector('#studio-view [data-variation]');if(el)el.open=true;}
      else api.edit(()=>p.locked=!p.locked);
    }));
    q('stop').hidden=true;
    let stop=false;
    bind('stop',()=>stop=true);
    bind('go',async()=>{
      if(stats){
        const samples=num('samples'),seed=num('seed'),cold=num('cold'),hot=num('hot');
        if(!Number.isInteger(samples)||samples<10||samples>5000||!Number.isInteger(seed)||hot<cold||cold< -273.15)throw Error('Check trial count, integer seed and temperature range.');
        if(!vars.some(p=>p.variation||p.ppm))throw Error('Select a component and enter a value tolerance or temperature coefficient first.');
        Object.assign(cfg,{samples,seed,cold,hot});
      }else cfg.objective=q('objective').value;
      api.save();
      const snapshot=StudioParts.clone(s);
      stop=false;q('go').disabled=true;q('stop').hidden=false;out.replaceChildren();
      let last=performance.now(),n=0;
      async function tick(){
        n++;
        if(performance.now()-last>35){
          msg.textContent=n+' evaluations…';await new Promise(resolve=>setTimeout(resolve,0));last=performance.now();
        }
        if(stop||token!==epoch||!box.isConnected||state.tab!=='studio')throw Error('Study stopped.');
      }
      try{
        const data=await (stats?D.analyze:D.optimize)(snapshot,tick);
        if(token!==epoch)return;
        msg.textContent='';
        if(stats)distribution(data);else alternatives(data);
      }finally{if(token===epoch){q('go').disabled=false;q('stop').hidden=true;}}
    });
    function distribution(data){
      const {pass,failed,samples,corners,cornerFailed,exact,sensitivity}=data;
      if(!samples.length)throw Error('No trials solved. Review component ranges.');
      const fraction=icFmt(100*pass/cfg.samples);
      const cornerPass=corners.filter(r=>r.pass).length;
      studies.set(s,{key:signature(s),ok:pass===cfg.samples&&cornerPass===corners.length&&!cornerFailed,
        text:fraction+'% estimated yield · '+cornerPass+'/'+(corners.length+cornerFailed)+' '+(exact?'endpoints':'sampled corners')+' passed.'});
      out.innerHTML='<div class="sd-line">'+tag(pass===cfg.samples,fraction+'% estimated yield')+' · '+pass+' / '+cfg.samples+' trials · '+failed+' unsolved · '+
        tag(cornerPass===corners.length&&!cornerFailed,cornerPass+' / '+(corners.length+cornerFailed)+' '+(exact?'endpoint combinations':'sampled corners')+' passed')+'</div>'+
        '<small>Unsolved cases count as failures. Statistics use solved trials. Endpoints can miss interior extrema. Sensitivity varies one part at a time.</small>';
      if(data.tighter){
        const {id,value,count}=data.tighter;
        out.insertAdjacentHTML('beforeend','<div class="sd-line">'+btn('tighten','Set '+id+' to ±'+value+'%')+
          'All '+count+' endpoints passed with this change. Rerun the study to estimate yield.</div>');
        bind('tighten',()=>api.edit(()=>s.parts.find(p=>p.id===id).variation=value));
      }
      spec.forEach((t,i)=>{
        const u=unit(i),v=samples.map(row=>row[i]).sort((a,b)=>a-b),pct=p=>fmt(v[Math.round((v.length-1)*p)],u);
        const c=corners.map(r=>r.values[i]);
        const bins=Array(24).fill(0);
        for(const x of v)bins[Math.min(23,Math.floor(24*(x-v[0])/(v.at(-1)-v[0]||1)))]++;
        const peak=Math.max(...bins);
        const rank=sensitivity.slice().sort((a,b)=>b.impact[i]-a.impact[i]).slice(0,4);
        out.insertAdjacentHTML('beforeend','<div class="sd-line"><b>'+targetName(t)+'</b> · '+range(t,i)+' · corners '+(c.length?fmt(Math.min(...c),u)+' to '+fmt(Math.max(...c),u):'unavailable')+'</div>'+
          '<div class="sd-hist" role="img" aria-label="Trial histogram">'+bins.map(n=>'<i title="'+n+' trials" style="height:'+100*n/peak+'%"></i>').join('')+'</div>'+
          '<small>P5 '+pct(.05)+' · Median '+pct(.5)+' · P95 '+pct(.95)+'</small><div class="sd-row">Largest shifts '+rank.map((r,j)=>btn('rank'+i+'x'+j,r.id+' · '+fmt(r.impact[i],u))).join('')+'</div>');
        rank.forEach((r,j)=>bind('rank'+i+'x'+j,()=>select(r.id)));
      });
    }
    function alternatives(data){
      const {original,candidates}=data;
      if(!candidates.length)throw Error('No nearby E24 change improves this objective. Check locks or change the objective.');
      const desc=p=>p.changes.map(([id,x,y])=>id+' '+fmt(x,StudioParts.types[id[0]][1])+' → '+fmt(y,StudioParts.types[id[0]][1])).join(', ');
      const row=r=>[...r.values.map((x,i)=>tag(r.margins[i]>=0,fmt(x,unit(i)))),fmt(r.loss,'W'),tag(r.pass,r.pass?'Pass':'Review')];
      out.innerHTML='<div data-d="preview"></div>'+table(['Candidate',...spec.map(targetName),'DC resistor loss','Status',''],[
        ['Current',...row(original),''],...candidates.map((p,i)=>[desc(p),...row(p.r),btn('preview'+i,'Preview')])]);
      candidates.forEach((p,i)=>bind('preview'+i,()=>{
        q('preview').innerHTML='<div class="sd-line">'+desc(p)+' · '+tag(p.r.pass,p.r.pass?'Meets nominal checks':p.r.ratings.length?'Rating exceeded':'Outside target')+'</div>'+
          table(['Check','Target','Before','After','New margin'],spec.map((t,j)=>[targetName(t),range(t,j),fmt(original.values[j],unit(j)),fmt(p.r.values[j],unit(j)),fmt(p.r.margins[j],unit(j))]))+
          btn('apply','Apply values')+' <small>Undo restores all changed parts together.</small>';
        bind('apply',()=>{active='targets';api.edit(()=>p.changes.forEach(([id,,x])=>s.parts.find(o=>o.id===id).v=x));});
      }));
      q('preview0').click();
    }
  }
  function invalidate(box){epoch++;box.textContent='Correct the invalid input to resume target checks.';}
  return {render,invalidate};
})();
