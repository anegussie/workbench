// One working copy per saved project. History is local to the current editing session.
const SchematicStudio=(()=>{
  const {types,pins,create,clone,colors,clamp,connect}=StudioParts;
  const group=new Set();
  let clipboard=null,marquee=false;
  const storage='ptStudio1';
  let library={active:0,projects:[StudioParts.example('clip')]};
  try{
    const data=JSON.parse(projectFiles.getItem(storage));
    if(data?.projects?.[data.active]&&data.projects.every(s=>s.parts&&s.wires&&s.probes&&connect(s)))library=data;
  }catch{}
  let s=library.projects[library.active],box,svg,m,run,selected='R1',pending=null,placement=null,probe=null;
  let history=[],redo=[],baseline=null,view=[0,0,960,480],drag=null,notice='',spacePan=false;
  const $=k=>box.querySelector('[data-st="'+k+'"]');
  const button=(key,name,attr='')=>'<button type="button" data-st="'+key+'" '+attr+'>'+name+'</button>';
  const options=(pairs,v)=>pairs.map(([k,label])=>icOption(k,label,v)).join('');
  const pick=(key,label,pairs,v)=>'<label>'+label+'<select data-st="'+key+'">'+options(pairs,v)+'</select></label>';
  const input=(key,label,v,lo=-1e12,hi=1e12)=>'<label>'+label+'<input data-st="'+key+'" type="number" step="any" min="'+lo+'" max="'+hi+'" value="'+Number(v.toPrecision(10))+'"></label>';
  const textField=(key,label,value)=>'<label>'+label+'<input data-st="'+key+'" maxlength="36" value="'+esc(value)+'"></label>';
  const pair=items=>items.map(x=>[x,x]);
  const part=()=>s.parts.find(p=>p.id===selected);
  const snap=n=>Math.round(n/12)*12;
  const save=()=>{
    library.projects[library.active]=s;
    try{projectFiles.setItem(storage,JSON.stringify(library));notice='';}
    catch{notice='Local save failed. Check browser storage.';}
  };
  function chosen(){return s.parts.filter(p=>p.id===selected||group.has(p.id));}
  function choose(ids){
    group.clear();ids.forEach(k=>group.add(k));selected=ids.at(-1)||null;
  }
  function copy(){
    const parts=chosen();if(!parts.length)return;
    const has=k=>parts.some(p=>p.id===k.split('.')[0]);
    clipboard=clone({parts,wires:s.wires.filter(w=>w.every(has))});
    $('paste').disabled=false;$('help').textContent=parts.length+' copied with internal connections.';
  }
  function paste(){
    if(!clipboard)return;
    cancel();
    edit(()=>{
      const ids={},labels={};
      const lookup=k=>{const [id,pin]=k.split('.');return ids[id]+'.'+pin;};
      let dx=48;
      while(s.parts.some(p=>clipboard.parts.some(o=>p.x===o.x+dx&&p.y===o.y+dx)))dx+=48;
      for(const p of clipboard.parts){
        const id=add(p.t,p.x+dx,p.y+dx);ids[p.id]=id;
        const next=s.parts.at(-1);
        Object.assign(next,clone(p),{id,x:p.x+dx,y:p.y+dx});
        if(p.label){
          if(!labels[p.label]){
            let j=2,key;
            do{key=p.label.slice(0,18)+'_'+j++;}while(s.parts.some(o=>o.label===key));
            labels[p.label]=key;
          }
          next.label=labels[p.label];
        }
      }
      clipboard.wires.forEach(([a,b])=>join(lookup(a),lookup(b)));
      choose(Object.values(ids));fit();
    });
  }
  function edit(fn){
    history.push(clone(s));if(history.length>60)history.shift();
    redo=[];fn();
    if(s.routes){
      const keys=new Set(s.wires.map(w=>w.join('|')));
      for(const k of Object.keys(s.routes))if(!keys.has(k))delete s.routes[k];
    }
    save();refresh();
  }
  function cancel(){pending=placement=probe=drag=null;marquee=false;}
  function restore(from,to){
    if(!from.length)return;
    cancel();group.clear();to.push(s);s=from.pop();save();refresh();
  }
  function fit(){
    const xs=s.parts.map(p=>p.x),ys=s.parts.map(p=>p.y);
    const x=Math.min(0,...xs.map(v=>v-105)),y=Math.min(0,...ys.map(v=>v-86));
    view=[x,y,Math.max(960,...xs.map(v=>v+168))-x,Math.max(480,...ys.map(v=>v+78))-y];
  }
  function activate(next){
    cancel();group.clear();history=[];redo=[];baseline=null;
    if(typeof next==='number')library.active=next;
    else{
      const base=next.name;
      let i=2;while(library.projects.some(o=>o.name===next.name))next.name=base+' '+i++;
      library.active=library.projects.push(next)-1;
    }
    s=library.projects[library.active];selected=s.parts.find(p=>p.t==='R')?.id||null;
    fit();save();if(state.tab==='studio')render();
  }
  function importLab(model){
    activate(StudioParts.fromLab(model));switchTab('studio');
  }
  function openProject(proj){
    activate(proj);switchTab('studio');
  }
  function render(){
    box=ui('studio-view');cancel();
    const partCats=[
      ['Passive',['R','C','L']],
      ['Sources',['V','I','H','G']],
      ['Diodes',['D','Z']],
      ['Transistors',['Q','P','M','F']],
      ['Analog & Power',['O','U','E']],
      ['Ports',['J']]
    ];
    const std=s.symbolStd||'ansi';
    const partBtn=k=>'<button draggable="true" data-add="'+k+'" data-part-name="'+esc((types[k][0]+' '+k).toLowerCase())+'"><svg viewBox="-52 -40 104 82" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4.5">'+StudioDrawing.symbol(k,std)+'</svg>'+types[k][0]+'</button>';
    const overlayPills=[['off','Off'],['all','All'],['volts','V'],['amps','I'],['watts','P'],['icop','IC'],['thermal','°C'],['limits','%'],['margin','Margin'],['alerts','Alerts']];
    box.innerHTML='<div class="st-title"><h2>Schematic Studio</h2>'+button('projectMenu','Project ▾','aria-expanded="false"')+
      '<div class="st-tabs" role="group" aria-label="Open schematics">'+library.projects.map((p,i)=>
        '<span class="st-tab"><button data-project="'+i+'" aria-pressed="'+(library.active===i)+'" title="'+esc(p.name)+'">'+esc(p.name)+'</button>'+
        (library.projects.length>1?'<button type="button" class="st-tab-x" data-close-project="'+i+'" aria-label="Close '+esc(p.name)+'">×</button>':'')+'</span>').join('')+
      '<button type="button" class="st-tab-add" data-st="addTab" title="New schematic tab" aria-label="New schematic tab">+</button></div>'+
      '<span data-st="saved"></span><button data-sch-full></button>'+button('run','▶ Run','title="Run analysis (Ctrl or ⌘ + Enter)"')+'</div>'+
      '<div data-st="projectTools" class="st-tools" hidden>'+
      pick('projects','Project',library.projects.map((p,i)=>[i,p.name]),library.active)+
      button('duplicate','Duplicate')+button('new','New')+
      pick('example','Start from',[['','Choose example'],['rc','RC low-pass'],['clip','Diode limiter'],['npn','NPN inverter'],['mos','NMOS switch'],['op','Voltage follower'],['reg','Linear regulator']],'')+
      button('rename','Rename')+'</div>'+
      '<div class="st-tools st-main">'+button('parts','Parts','title="Components (A)"')+button('undo','Undo')+button('redo','Redo')+
      button('select','Select','title="Box select · M for Move"')+button('wire','Wire','title="Wire (W)"')+button('rotate','Rotate','title="Rotate (R)"')+button('flip','Mirror')+button('delete','Delete')+
      button('more','More ▾','aria-expanded="false"')+button('fit','Fit','title="Fit (F)"')+button('out','−','aria-label="Zoom out"')+button('in','+','aria-label="Zoom in"')+button('inspect','Inspector')+
      pick('layer','DC overlay',[['off','Off'],['all','All (V + I + P)'],['volts','Node voltage'],['amps','Branch current'],['watts','Power'],['icop','IC op-point (SAT/gm)'],['limits','Rating usage'],['margin','Design margin'],['thermal','Temperature'],['alerts','Violations']],s.layer||'off')+
      '<input data-st="find" aria-label="Find component or net" placeholder="Find ref/net…" style="width:128px;padding:4px 8px;font-size:12px">'+
      '</div><div class="st-layout" data-st="extra" hidden>'+button('copy','Copy')+button('paste','Paste')+
      button('alignH','Align row')+button('alignV','Align col')+button('distH','Distribute')+button('addNote','+ Note')+
      button('tidy','Tidy')+button('autorate','Auto-rate 2×')+button('frame','Sheet frame','aria-pressed="'+!!s.frame+'"')+button('printSheet','Print sheet')+
      pick('symStd','Symbols',[['ansi','ANSI'],['iec','IEC']],s.symbolStd||'ansi')+
      pick('theme','Theme',[['dark','Dark'],['light','Light'],['print','Print']],s.theme||'dark')+
      pick('wireW','Wire',[['1.6','Thin'],['2.4','Normal'],['3.4','Thick']],String(s.wireW||2.4))+
      pick('sheetSize','Sheet',[['A4','A4'],['A3','A3']],s.sheetSize||'A4')+
      button('resetLayout','Reset panels')+button('designMenu','Design tools','aria-expanded="true"')+'</div>'+
      '<small data-st="key"></small>'+
      '<div class="st-grid"><aside class="st-parts"><h3>Components</h3>'+
        '<input data-st="partSearch" type="search" aria-label="Search components" placeholder="Search…">'+
        partCats.map(([cat,ks])=>'<details class="st-cat" open><summary>'+cat+'</summary>'+ks.map(partBtn).join('')+'</details>').join('')+
        '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">'+['VCC','3V3','IN','OUT'].map(lbl=>'<button type="button" data-qport="'+lbl+'" style="flex:1;padding:3px 4px;font-size:11px">+'+lbl+'</button>').join('')+'</div>'+
        '<small>Drag onto grid or click to place.</small></aside>'+
      '<section class="st-work"><svg data-st="canvas" role="group" aria-label="Circuit editor" tabindex="0"></svg>'+
      '<div class="st-ovbar" data-st="overlayBar" role="group" aria-label="Live schematic overlays">'+
        overlayPills.map(([k,n])=>'<button type="button" data-ov="'+k+'" aria-pressed="'+(k===(s.layer||'off'))+'">'+n+'</button>').join('')+'</div>'+
      '<div class="st-help" data-st="help"></div><div class="st-mini" data-st="minimap" hidden title="Click to pan"></div>'+
      [['left','Parts'],['work','Canvas'],['right','Inspector']].map(([k,n])=>'<div role="separator" tabindex="0" aria-label="Resize '+n+'" aria-orientation="'+(k==='work'?'horizontal':'vertical')+'" data-resize="'+k+'"></div>').join('')+'</section>'+
      '<aside class="st-inspector" data-st="inspector"></aside></div>'+
      '<section data-st="design"></section>'+
      '<div data-st="issues" aria-live="polite"></div>'+
      '<section class="st-analysis"><div class="st-tools">'+button('scope','Scope','aria-expanded="true"')+
      button('dc','DC')+button('time','Transient')+button('ac','AC sweep')+button('sweep','Parameter sweep')+button('temp','Temp')+button('fftTab','FFT')+button('advanced','Measurements')+button('bomTab','BOM')+button('icOpTab','IC Op')+
      button('setup','Settings','aria-expanded="true"')+button('autoprobe','Auto-probe')+button('pin','Pin baseline')+button('refcsv','Import Ref CSV')+button('csv','CSV ↓')+'<input data-st="reffile" aria-label="Import bench reference CSV" type="file" accept=".csv,.txt" hidden></div>'+
      '<div data-st="metrics" hidden></div><div data-st="bom" hidden></div><div data-st="icop" hidden></div><div data-st="analysis"><div data-st="plot"></div><div data-st="controls"><div data-st="channels"></div><div class="st-tools" data-st="settings"></div></div></div></section>'+
      '<div class="st-statusbar" data-st="statusbar" role="status"></div>'+
      '<details class="st-notes"><summary>Controls and model limits</summary><p>Click a terminal then another terminal to wire. Click empty grid points for bends. Finish on a wire to create a junction. Crossings connect only at dots. Name junctions alike to connect them. Drag the background or hold Space + drag to pan. Drag part labels to reposition. Esc cancels, M move, W wire, R rotates, G ground, L/J label, P probe, F fit, Delete removes. Values use SI base units. The generator uses offset ± amplitude. Step goes from offset to offset + amplitude. DC and AC bias use the DC field. AC drives one source with unit amplitude. Click the plot for cursor A or Shift-click for B.</p>'+
      '<p>Models use an ideal voltage amplifier, a saturating op amp, a room-temperature diode, a simplified Ebers–Moll NPN and a square-law NMOS. Optional capacitor ESR and ESL, inductor DCR, NMOS gate capacitance and amplifier dynamics use entered values. Thermal estimates are steady-state only. Currents and power use the main output branch. Limits cover DC and sampled time or parameter sweeps. A limit of zero disables it. Transients use adaptive backward Euler. CSV contains the displayed probes.</p></details>';
    svg=$('canvas');schFull(box);
    const activeTab=box.querySelector('[data-project][aria-pressed=true]');
    activeTab.parentNode.parentNode.scrollLeft=activeTab.parentNode.offsetLeft;
    box.querySelectorAll('[data-project]').forEach(el=>el.onclick=()=>{if(el!==activeTab)activate(+el.dataset.project);});
    box.querySelectorAll('[data-close-project]').forEach(el=>el.onclick=e=>{
      e.stopPropagation();
      if(library.projects.length<=1)return;
      const idx=+el.dataset.closeProject;
      library.projects.splice(idx,1);
      if(library.active>=library.projects.length)library.active=library.projects.length-1;
      else if(idx<library.active)library.active--;
      activate(library.active);
    });
    $('addTab').onclick=()=>activate(StudioParts.example('blank'));
    $('partSearch').oninput=e=>{
      const q=e.target.value.trim().toLowerCase();
      box.querySelectorAll('.st-cat').forEach(cat=>{
        let any=false;
        cat.querySelectorAll('[data-add]').forEach(b=>{
          const ok=!q||b.dataset.partName.includes(q);
          b.hidden=!ok;if(ok)any=true;
        });
        cat.hidden=!any;
        if(q&&any)cat.open=true;
      });
    };
    for(const [toggle,panel] of [['projectMenu','projectTools'],['more','extra'],['designMenu','design'],['setup','controls']]){
      $(toggle).onclick=()=>{
        if(toggle==='setup')showScope();
        $(panel).hidden=!$(panel).hidden;
        $(toggle).setAttribute('aria-expanded',String(!$(panel).hidden));
      };
    }
    if(innerWidth<=860){
      $('designMenu').click();$('setup').click();
      box.classList.add('st-hide-parts','st-hide-inspect');
    }
    const setLayer=v=>{s.layer=v;$('layer').value=v;save();paint();};
    $('layer').onchange=e=>setLayer(e.target.value);
    box.querySelectorAll('[data-ov]').forEach(el=>el.onclick=()=>setLayer(el.dataset.ov));
    $('frame').onclick=()=>{s.frame=!s.frame;$('frame').setAttribute('aria-pressed',String(!!s.frame));save();paint();};
    $('printSheet').onclick=()=>{
      const prevTheme=s.theme,prevFrame=s.frame;
      s.theme='print';s.frame=true;paint();
      const restore=()=>{s.theme=prevTheme;s.frame=prevFrame;paint();};
      window.addEventListener('afterprint',restore,{once:true});
      try{window.print();}catch{}
    };
    $('minimap').onclick=e=>{
      const b=($('minimap').dataset.bounds||'').split(',').map(Number);
      if(b.length!==4)return;
      const r=$('minimap').getBoundingClientRect();
      const wx=b[0]+b[2]*(e.clientX-r.left)/r.width,wy=b[1]+b[3]*(e.clientY-r.top)/r.height;
      view[0]=wx-view[2]/2;view[1]=wy-view[3]/2;paint();
    };
    $('symStd').onchange=e=>{
      s.symbolStd=e.target.value;
      box.querySelectorAll('[data-add]').forEach(b=>b.querySelector('svg').innerHTML=StudioDrawing.symbol(b.dataset.add,s.symbolStd));
      save();paint();
    };
    $('theme').onchange=e=>{s.theme=e.target.value;save();paint();};
    $('wireW').onchange=e=>{s.wireW=+e.target.value;save();paint();};
    $('sheetSize').onchange=e=>{s.sheetSize=e.target.value;save();paint();};
    $('find').onkeydown=e=>{
      if(e.key!=='Enter')return;
      const q=e.target.value.trim().toUpperCase();if(!q)return;
      const hit=s.parts.find(p=>p.id.toUpperCase()===q||(p.label||'').toUpperCase()===q)||
        s.parts.find(p=>p.id.toUpperCase().includes(q)||(p.label||'').toUpperCase().includes(q));
      if(hit){choose([hit.id]);view[0]=hit.x-view[2]/2;view[1]=hit.y-view[3]/2;inspector();paint();}
      else{
        const net=Object.keys(m.nets).find(n=>n.toUpperCase()===q);
        const k=net&&m.groups.get(net)?.[0];
        if(k&&m.coords[k]){const [nx,ny]=m.coords[k];view[0]=nx-view[2]/2;view[1]=ny-view[3]/2;paint();}
      }
    };
    box.querySelectorAll('[data-qport]').forEach(el=>el.onclick=()=>edit(()=>{
      const x=view[0]+view[2]/2,y=view[1]+view[3]/2;
      let i=1;while(s.parts.some(p=>p.id==='J'+i))i++;
      const p=create('J','J'+i,snap(x),snap(y));p.label=el.dataset.qport;
      s.parts.push(p);choose([p.id]);
    }));
    bindSplitters();
    $('projects').onchange=e=>activate(+e.target.value);
    $('example').onchange=e=>{if(e.target.value)activate(StudioParts.example(e.target.value));};
    $('duplicate').onclick=()=>activate(clone(s));
    $('new').onclick=()=>activate(StudioParts.example('blank'));
    $('rename').onclick=()=>{
      const el=document.createElement('input');el.value=s.name;el.maxLength=48;el.setAttribute('aria-label','Project name');
      $('projects').replaceWith(el);el.focus();el.select();
      el.onkeydown=e=>{if(e.key==='Enter')el.blur();if(e.key==='Escape'){el.value=s.name;el.blur();}};
      el.onblur=()=>{s.name=el.value.trim()||s.name;save();render();};
    };
    for(const key of ['parts','inspect']){
      $(key).setAttribute('aria-pressed',String(!box.classList.contains('st-hide-'+key)));
      $(key).onclick=()=>{
        const off=box.classList.toggle('st-hide-'+key);$(key).setAttribute('aria-pressed',String(!off));
      };
    }
    $('scope').onclick=()=>{
      if(!$('metrics').hidden||!$('bom').hidden||!$('icop').hidden){showScope();return;}
      $('analysis').hidden=!$('analysis').hidden;$('scope').setAttribute('aria-expanded',String(!$('analysis').hidden));
    };
    $('undo').onclick=()=>restore(history,redo);$('redo').onclick=()=>restore(redo,history);
    $('rotate').onclick=()=>{if(part())edit(()=>chosen().forEach(p=>p.rot=(p.rot+1)%4));};
    $('flip').onclick=()=>{if(part())edit(()=>chosen().forEach(p=>p.flip=!p.flip));};
    $('select').onclick=()=>{const on=!marquee;cancel();marquee=on;paint();};
    $('copy').onclick=copy;$('paste').onclick=paste;
    $('alignH').onclick=()=>{const ps=chosen();if(ps.length<2)return;const y=snap(ps.reduce((a,p)=>a+p.y,0)/ps.length);edit(()=>ps.forEach(p=>p.y=y));};
    $('alignV').onclick=()=>{const ps=chosen();if(ps.length<2)return;const x=snap(ps.reduce((a,p)=>a+p.x,0)/ps.length);edit(()=>ps.forEach(p=>p.x=x));};
    $('distH').onclick=()=>{
      const ps=chosen();if(ps.length<3)return;
      const xs=ps.map(p=>p.x),ys=ps.map(p=>p.y);
      const horiz=Math.max(...xs)-Math.min(...xs)>=Math.max(...ys)-Math.min(...ys);
      const axis=horiz?'x':'y',sorted=ps.slice().sort((a,b)=>a[axis]-b[axis]);
      const lo=sorted[0][axis],span=sorted.at(-1)[axis]-lo;
      edit(()=>sorted.forEach((p,i)=>p[axis]=snap(lo+span*i/(sorted.length-1))));
    };
    $('addNote').onclick=()=>edit(()=>{
      s.notes??=[];
      const id='N'+(s.notes.length+1+'_'+Date.now().toString(36).slice(-3));
      s.notes.push({id,x:snap(view[0]+view[2]/2-48),y:snap(view[1]+view[3]/2-24),text:'Design note'});
      group.clear();selected='note:'+id;
    });
    $('delete').onclick=remove;
    $('wire').onclick=()=>{const on=placement!=='wire'&&!pending;cancel();if(on)placement='wire';paint();};
    $('tidy').onclick=()=>edit(()=>{s.routes={};s.parts.forEach(p=>{p.x=Math.round(p.x/24)*24;p.y=Math.round(p.y/24)*24;delete p.refOff;delete p.valOff;});fit();});
    $('autorate').onclick=()=>{
      if(!run?.bias)return;
      const stdW=[0.125,0.25,0.5,1,2,5,10,25],stdV=[6.3,10,16,25,35,50,100,250];
      const pickStd=(val,arr)=>arr.find(x=>x>=val*2)||+(val*2).toPrecision(2);
      edit(()=>{
        for(const p of s.parts){
          const mp=m.parts.find(x=>x.id===p.id);if(!mp||'GJVI'.includes(p.t))continue;
          const st=StudioBench.stress(s,mp,run.bias);if(!st)continue;
          if(p.t==='R'&&!p.limit)p.limit=pickStd(Math.max(0.01,st.heat),stdW);
          if(p.t==='C'&&!p.maxV)p.maxV=pickStd(Math.max(1,Math.abs(st.v)),stdV);
          if('LMDQU'.includes(p.t)&&!p.maxA)p.maxA=+Math.max(0.1,Math.abs(st.i)*2).toPrecision(2);
          if('MQU'.includes(p.t)&&!p.limit)p.limit=pickStd(Math.max(0.05,st.heat),stdW);
        }
      });
    };
    $('autoprobe').onclick=()=>{
      const nets=[...m.groups.keys()].filter(n=>n!=='0');
      const outNet=nets.find(n=>/OUT|VOUT/i.test(n))||nets.at(-1);
      const inNet=nets.find(n=>/IN|VIN/i.test(n)&&n!==outNet)||nets.find(n=>n!==outNet);
      const curPart=m.parts.find(p=>p.t==='L')||m.parts.find(p=>p.t==='R')||m.parts.find(p=>p.t==='U');
      s.probes=[
        outNet?'v:'+m.groups.get(outNet)[0]:'',
        inNet?'v:'+m.groups.get(inNet)[0]:'',
        curPart?'i:'+curPart.id:'',
        ''
      ];
      save();refresh();
    };
    $('fit').onclick=()=>{fit();paint();};
    $('in').onclick=()=>zoom(.8);$('out').onclick=()=>zoom(1.25);
    $('advanced').onclick=()=>{
      const open=$('metrics').hidden;
      $('metrics').hidden=!open;$('bom').hidden=true;$('icop').hidden=true;$('analysis').hidden=open;
      $('advanced').setAttribute('aria-pressed',String(open));$('bomTab').setAttribute('aria-pressed','false');$('icOpTab').setAttribute('aria-pressed','false');$('scope').setAttribute('aria-expanded',String(!open));
      if(open)StudioMetrics.render($('metrics'),s,m,save);
    };
    $('bomTab').onclick=()=>{
      const open=$('bom').hidden;
      $('bom').hidden=!open;$('metrics').hidden=true;$('icop').hidden=true;$('analysis').hidden=open;
      $('bomTab').setAttribute('aria-pressed',String(open));$('advanced').setAttribute('aria-pressed','false');$('icOpTab').setAttribute('aria-pressed','false');$('scope').setAttribute('aria-expanded',String(!open));
      if(open)renderBom();
    };
    $('icOpTab').onclick=()=>{
      const open=$('icop').hidden;
      $('icop').hidden=!open;$('metrics').hidden=true;$('bom').hidden=true;$('analysis').hidden=open;
      $('icOpTab').setAttribute('aria-pressed',String(open));$('advanced').setAttribute('aria-pressed','false');$('bomTab').setAttribute('aria-pressed','false');$('scope').setAttribute('aria-expanded',String(!open));
      if(open)renderIcOp();
    };
    $('fftTab').onclick=()=>{
      showScope();s.mode='time';s.math=s.math==='fft'?'off':'fft';save();refresh();
    };
    function showScope(){
      $('metrics').hidden=true;$('bom').hidden=true;$('icop').hidden=true;$('analysis').hidden=false;
      $('advanced').setAttribute('aria-pressed','false');$('bomTab').setAttribute('aria-pressed','false');$('icOpTab').setAttribute('aria-pressed','false');$('scope').setAttribute('aria-expanded','true');
    }
    $('run').onclick=()=>{showScope();refresh();(run?$('plot'):$('issues')).scrollIntoView({block:'nearest'});};
    $('pin').onclick=()=>{baseline=baseline?null:{mode:s.mode,probes:s.probes.slice(),points:run.points};refresh();};
    $('refcsv').onclick=()=>$('reffile').click();
    $('reffile').onchange=async e=>{
      const f=e.target.files[0];if(!f)return;
      const rows=(await f.text()).split(/\r?\n/).map(l=>l.trim().split(/[\s,;]+/).map(Number)).filter(a=>a.length>=2&&Number.isFinite(a[0])&&Number.isFinite(a[1]));
      if(rows.length>=2){
        baseline={external:true,mode:s.mode,probes:s.probes.slice(),points:rows.map(([x,y])=>({x,values:[[y,0],null,null,null]}))};
        refresh();
      }
      e.target.value='';
    };
    $('csv').onclick=exportData;
    for(const key of ['time','dc','ac','sweep','temp'])$(key).onclick=()=>{showScope();s.mode=key;save();refresh();};
    box.querySelectorAll('[data-add]').forEach(el=>{
      el.onclick=()=>{cancel();placement=el.dataset.add;if(innerWidth<=860)$('parts').click();paint();};
      el.ondragstart=e=>e.dataTransfer.setData('text/plain',el.dataset.add);
    });
    bindCanvas();refresh();
  }
  function bindSplitters(){
    const sizes={left:['.st-parts',140,270],right:['.st-inspector',190,360],work:['.st-work',260,840]};
    function sync(){
      box.querySelectorAll('[data-resize]').forEach(el=>{
        const k=el.dataset.resize,node=box.querySelector(sizes[k][0]);
        el.setAttribute('aria-valuenow',k==='work'?node.offsetHeight:node.offsetWidth);
      });
    }
    $('resetLayout').onclick=()=>{for(const k in sizes)box.style.removeProperty('--'+k);sync();};
    box.querySelectorAll('[data-resize]').forEach(el=>{
      const k=el.dataset.resize,vertical=k==='work',axis=vertical?'clientY':'clientX',dir=k==='right'?-1:1;
      const [,lo,hi]=sizes[k];
      el.setAttribute('aria-valuemin',lo);el.setAttribute('aria-valuemax',hi);
      const size=()=>+el.getAttribute('aria-valuenow');
      const resize=n=>{box.style.setProperty('--'+k,clamp(n,lo,hi)+'px');sync();};
      el.onpointerdown=e=>{
        sync();const start=size(),pos=e[axis];
        el.setPointerCapture(e.pointerId);
        el.onpointermove=move=>resize(start+dir*(move[axis]-pos));
      };
      el.onlostpointercapture=()=>el.onpointermove=null;
      el.onkeydown=e=>{
        const i=(vertical?['ArrowUp','ArrowDown']:['ArrowLeft','ArrowRight']).indexOf(e.key);
        if(i<0)return;
        e.preventDefault();sync();resize(size()+dir*(i?12:-12));
      };
    });
    sync();
  }
  function paint(){
    if(!group.has(selected))group.clear();
    StudioDrawing.draw(svg,s,m,run,selected,pending,probe,view,group);
    StudioDrawing.minimap($('minimap'),s,view);
    StudioBench.overlay(svg,s,m,run);
    $('key').textContent=({all:'Wire color = DC voltage · badges show V, I & P',volts:'Wire color + badges show DC voltage to ground',amps:'Arrows show conventional DC current',watts:'Negative = supplied · regulator shows loss',icop:'MOSFET region (SAT/TRI/CUT) · gm · Vds−Vdsat headroom',thermal:'Ambient + DC heat × θ · enter θ in Model',limits:'Highest DC usage · amber ≥80% · red >100%',margin:'Remaining DC rating headroom · amber <20% · red over',alerts:'DC and sampled limit violations'})[s.layer]||'';
    box.querySelectorAll('[data-ov]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.ov===(s.layer||'off'))));
    $('select').setAttribute('aria-pressed',String(marquee));
    $('paste').disabled=!clipboard;$('copy').disabled=$('flip').disabled=!part();
    $('alignH').disabled=$('alignV').disabled=chosen().length<2;$('distH').disabled=chosen().length<3;
    const info=spacePan?'Space + drag to pan':marquee?'Drag around parts to select a group':pending?'From '+pending+' · click a pin, wire or bend point':probe!=null?'CH'+(probe+1)+' · select a wire or pin':placement==='wire'?'Select the first pin or wire':placement?'Place '+types[placement][0]:group.size>1?group.size+' selected · drag, copy or delete':'Shift-select · Click pins to wire · Space+drag pan · Scroll zoom';
    $('help').textContent=info+(pending||placement||probe!=null?' · Esc cancels':'');
    $('wire').setAttribute('aria-pressed',String(placement==='wire'||!!pending));
    box.querySelectorAll('[data-add]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.add===placement)));
    $('delete').disabled=!selected;$('rotate').disabled=!part();
    $('saved').textContent=notice||'Saved locally';
    updateStatusBar();
  }
  function updateStatusBar(){
    const bar=$('statusbar');if(!bar||!m)return;
    const errs=m.faults.length+(run?.issues?.length||0);
    const zoomPct=Math.round(960/view[2]*100);
    bar.innerHTML='<span class="'+(errs?'st-dot-err':'st-dot-ok')+'">● '+(errs?errs+' error'+(errs>1?'s':''):run?'Simulation complete':'Ready')+'</span>'+
      '<span>'+m.parts.length+' components</span><span>'+Object.keys(m.nets).length+' nets</span><span>'+errs+' errors</span><span>Zoom '+zoomPct+'%</span>';
  }
  function renderBom(){
    const bom=$('bom');if(!bom)return;
    const pkg={R:'0603',C:'0603',L:'1210',D:'SOD-123',Q:'SOT-23',M:'SOT-23',U:'SOT-223',O:'SOIC-8',V:'HDR-2',I:'HDR-2',E:'IC'};
    bom.innerHTML='<div class="scroll-x"><table class="pb-table"><thead><tr><th>Ref</th><th>Type</th><th>Value</th><th>Package</th><th>Rating</th><th>DC V</th><th>DC I</th><th>Power</th></tr></thead><tbody>'+
      m.parts.map(p=>{
        const st=run?.bias?StudioBench.stress(s,p,run.bias):null;
        const rat=[p.maxV?schFmt(p.maxV,'V'):'',p.maxA?schFmt(p.maxA,'A'):'',p.limit?schFmt(p.limit,'W'):''].filter(Boolean).join(' / ')||'—';
        return '<tr><td><button data-bom-part="'+p.id+'">'+p.id+'</button></td><td>'+esc(types[p.t][0])+'</td><td>'+esc(StudioDrawing.value(p))+'</td><td>'+esc(p.pkg||pkg[p.t]||'SMD')+'</td><td>'+esc(rat)+'</td><td>'+(st?schFmt(st.v,'V'):'—')+'</td><td>'+(st?schFmt(st.i,'A'):'—')+'</td><td>'+(st?schFmt(st.heat,'W'):'—')+'</td></tr>';
      }).join('')+'</tbody></table></div>';
    bom.querySelectorAll('[data-bom-part]').forEach(el=>el.onclick=()=>{choose([el.dataset.bomPart]);inspector();paint();});
  }
  function renderIcOp(){
    const el=$('icop');if(!el)return;
    const mos=m.parts.filter(p=>'MF'.includes(p.t));
    if(!mos.length){el.innerHTML='<small style="padding:8px">No NMOS or PMOS devices in this schematic. Insert a CMOS block or place M/F devices.</small>';return;}
    const ops=mos.map(p=>({p,op:run?.bias?StudioBench.mosOp(p,run.bias,s.ambient??25):null}));
    const totGm=ops.reduce((acc,r)=>acc+(r.op?.gm||0),0);
    el.innerHTML='<div class="scroll-x"><table class="pb-table"><thead><tr><th>Ref</th><th>Type</th><th>W/L</th><th>Region</th><th>Vgs</th><th>Vds</th><th>Vov</th><th>Vds−Vdsat</th><th>Id</th><th>gm</th><th>gm/ID</th><th>ro</th><th>gm·ro</th><th>fT</th><th>vn (nV/√Hz)</th><th>Noise %</th></tr></thead><tbody>'+
      ops.map(({p,op})=>{
        const tight=op?.region==='SAT'&&op.headroom<0.1;
        const col=op?.region==='SAT'?(tight?'#fbbf24':'#4ade80'):op?.region==='TRI'?'#ff8e73':'#94a3b8';
        const share=op&&totGm>1e-12?(100*op.gm/totGm).toFixed(1)+'%':'—';
        return '<tr><td><button data-icop-part="'+p.id+'">'+p.id+'</button></td><td>'+(p.t==='F'?'PMOS':'NMOS')+'</td><td>'+esc(StudioDrawing.value(p))+'</td>'+
          '<td style="color:'+col+';font-weight:700">'+(op?(tight?'SAT!':op.region):'—')+'</td>'+
          '<td>'+(op?schFmt(op.vgs,'V'):'—')+'</td><td>'+(op?schFmt(op.vds,'V'):'—')+'</td><td>'+(op?schFmt(op.vov,'V'):'—')+'</td>'+
          '<td>'+(op?schFmt(op.headroom,'V'):'—')+'</td><td>'+(op?schFmt(op.id,'A'):'—')+'</td>'+
          '<td>'+(op?schFmt(op.gm,'S'):'—')+'</td><td>'+(op?icFmt(op.gmid)+' V⁻¹':'—')+'</td>'+
          '<td>'+(op&&Number.isFinite(op.ro)?schFmt(op.ro,'Ω'):'∞')+'</td><td>'+(op&&Number.isFinite(op.gmro)?icFmt(op.gmro)+'×':'∞')+'</td>'+
          '<td>'+(op&&op.ftHz?schFmt(op.ftHz,'Hz'):'—')+'</td><td>'+(op&&op.vnNv?icFmt(op.vnNv):'—')+'</td><td>'+share+'</td></tr>';
      }).join('')+'</tbody></table></div>';
    el.querySelectorAll('[data-icop-part]').forEach(b=>b.onclick=()=>{choose([b.dataset.icopPart]);inspector();paint();});
  }
  function add(t,x,y){
    let i=1;while(s.parts.some(p=>p.id===t+i))i++;
    const p=create(t,t+i,snap(x),snap(y));
    if(t==='V'||t==='I'){
      if(!s.parts.some(o=>o.id===s.drive))s.drive=p.id;
    }
    s.parts.push(p);return p.id;
  }
  function join(a,b){
    if(a!==b&&!s.wires.some(w=>w.includes(a)&&w.includes(b)))s.wires.push([a,b]);
  }
  function remove(){
    if(!selected)return;
    cancel();
    edit(()=>{
      if(selected.startsWith('@'))s.wires.splice(+selected.slice(1),1);
      else if(selected.startsWith('note:'))s.notes=(s.notes||[]).filter(n=>'note:'+n.id!==selected);
      else{
        const gone=new Set(chosen().map(p=>p.id));
        s.parts=s.parts.filter(p=>!gone.has(p.id));
        s.wires=s.wires.filter(w=>!w.some(pin=>gone.has(pin.split('.')[0])));
        s.probes=s.probes.map(k=>gone.has(k.split(':')[1]?.split('.')[0])?'':k);
      }
      selected=null;
    });
  }
  function zoom(f,at){
    const [x,y,w,h]=view;
    const [cx,cy]=at||[x+w/2,y+h/2];
    f=clamp(w*f,180,5100)/w;
    view=[cx+(x-cx)*f,cy+(y-cy)*f,w*f,h*f];paint();
  }
  function closestLeg(path,at){
    let best=Infinity,index=0;
    for(let i=0;i<path.length-1;i++){
      const distance=Math.hypot(...at.map((x,k)=>x-clamp(x,Math.min(path[i][k],path[i+1][k]),Math.max(path[i][k],path[i+1][k]))));
      if(distance<best){best=distance;index=i;}
    }
    return index;
  }
  function bindCanvas(){
    const point=e=>{const t=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());return [t.x,t.y];};
    function preview(points){
      svg.querySelector('.st-preview')?.remove();
      if(points)svg.insertAdjacentHTML('beforeend','<polyline class="st-preview" points="'+points.map(a=>a.join(',')).join(' ')+'" fill="none" stroke="#ffca69" stroke-dasharray="6 4" stroke-width="3" pointer-events="none"/>');
    }
    function reshape(d,at){
      const path=StudioDrawing.route(s,m,s.wires[d.wire]),points=clone(path);
      if(path.length<2)return;
      const i=d.bend||closestLeg(path,d.at);
      // Duplicate fixed endpoints before sliding a leg. A new perpendicular
      // lead keeps each terminal anchored, even on a straight two-pin wire.
      if(d.bend){
        for(const j of [i-1,i+1]){
          const axis=path[j][0]===path[i][0]?0:1;
          points[j][axis]=at[axis];
        }
        points[i]=at;
      }else{
        const axis=path[i][0]===path[i+1][0]?0:1;
        points[i][axis]=points[i+1][axis]=at[axis];
      }
      d.path=StudioDrawing.simplify([path[0],...points,path.at(-1)]);
      preview(d.path);
    }
    svg.onpointerleave=()=>{if(!drag)preview(null);};
    svg.ondragover=e=>e.preventDefault();
    svg.ondrop=e=>{
      e.preventDefault();const type=e.dataTransfer.getData('text/plain');
      if(!Object.hasOwn(types,type))return;
      cancel();edit(()=>selected=add(type,...point(e)));
    };
    svg.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?.88:1.14,point(e));};
    svg.onpointerdown=e=>{
      if(e.button!==0)return;
      const lbl=e.target.closest('[data-label]');
      const noteEl=spacePan?null:e.target.closest('[data-note]');
      const item=spacePan?null:e.target.closest('[data-part],[data-wire],[data-pin]');
      const data=item?.dataset||{};
      const p=s.parts.find(o=>o.id===data.part);
      const noteObj=noteEl?(s.notes||[]).find(n=>n.id===noteEl.dataset.note):null;
      const lp=lbl&&!spacePan?s.parts.find(o=>o.id===lbl.dataset.for):null;
      const lkey=lbl?.dataset.label==='val'?'valOff':'refOff';
      drag={multi:e.shiftKey,pan:spacePan,rect:!spacePan&&!noteObj&&(marquee||(e.shiftKey&&!p&&!data.pin)),x:e.clientX,y:e.clientY,at:point(e),view:view.slice(),pin:data.pin,wire:data.wire,part:data.part,origin:p?[p.x,p.y]:null,noteObj,noteOrig:noteObj?[noteObj.x,noteObj.y]:null,lblPart:lp,lblKey:lkey,lblOrig:lp?[...(lp[lkey]||[0,0])]:null};
      drag.bend=Number(e.target.dataset.bend);
      svg.focus({preventScroll:true});svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      const from=pending||drag?.pin;
      if(from&&m.coords[from]&&probe==null){
        const target=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-pin]')?.dataset.pin;
        const tip=m.coords[target]||point(e).map(snap);
        preview(StudioDrawing.route(s,{coords:{...m.coords,tip}},[from,'tip']));
      }
      if(!drag||!e.buttons)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.hypot(dx,dy)<4&&!drag.moved)return;
      drag.moved=true;
      const scale=svg.getScreenCTM().a;
      if(drag.pan){
        view=[drag.view[0]-dx/scale,drag.view[1]-dy/scale,...drag.view.slice(2)];svg.setAttribute('viewBox',view.join(' '));updateStatusBar();
      }else if(drag.rect){
        const [x,y]=point(e),[u,v]=drag.at;
        svg.querySelector('.selection')?.remove();
        svg.insertAdjacentHTML('beforeend','<rect class="selection" x="'+Math.min(x,u)+'" y="'+Math.min(y,v)+'" width="'+Math.abs(x-u)+'" height="'+Math.abs(y-v)+'" fill="#38dac429" stroke="#44ddca" stroke-dasharray="6 4"/>');
      }else if(drag.noteObj&&!pending&&!placement&&probe==null){
        drag.noteObj.x=snap(drag.noteOrig[0]+dx/scale);drag.noteObj.y=snap(drag.noteOrig[1]+dy/scale);
        drag.noteMoved=true;selected='note:'+drag.noteObj.id;paint();
      }else if(drag.lblPart&&!pending&&!placement&&probe==null){
        const snap4=n=>Math.round(n/4)*4;
        drag.lblPart[drag.lblKey]=[snap4(drag.lblOrig[0]+dx/scale),snap4(drag.lblOrig[1]+dy/scale)];
        drag.lblMoved=true;
        paint();
      }else if(drag.part&&!pending&&!placement&&probe==null){
        if(!drag.start){
          if(!group.has(drag.part))choose([drag.part]);
          selected=drag.part;drag.start=chosen().map(p=>[p,p.x,p.y]);
        }
        for(const [p,x,y] of drag.start){p.x=snap(x+dx/scale);p.y=snap(y+dy/scale);}
        m=connect(s);paint();
      }else if(drag.wire!=null&&!pending&&!placement&&probe==null){
        reshape(drag,point(e).map(snap));
      }else if(!drag.pin&&!pending){
        view=[drag.view[0]-dx/scale,drag.view[1]-dy/scale,...drag.view.slice(2)];svg.setAttribute('viewBox',view.join(' '));updateStatusBar();
      }
    };
    function drop(e){
      if(!drag)return;
      const d=drag;drag=null;preview(null);
      if(d.noteMoved){
        const nx=d.noteObj.x,ny=d.noteObj.y;
        d.noteObj.x=d.noteOrig[0];d.noteObj.y=d.noteOrig[1];
        if(e.type!=='pointercancel')edit(()=>{d.noteObj.x=nx;d.noteObj.y=ny;});else refresh();
      }else if(d.lblMoved){
        const finalOff=[...d.lblPart[d.lblKey]];
        d.lblPart[d.lblKey]=d.lblOrig;
        if(e.type!=='pointercancel')edit(()=>{d.lblPart[d.lblKey]=finalOff;});else refresh();
      }else if(d.path){
        if(e.type==='pointercancel')return;
        selected='@'+d.wire;
        edit(()=>{
          const key=s.wires[d.wire].join('|');
          s.routes??={};
          if(d.path.length>2)s.routes[key]=d.path;else delete s.routes[key];
        });
      }else if(d.rect){
        const [x,y]=point(e),[u,v]=d.at;
        choose(s.parts.filter(p=>(p.x-x)*(p.x-u)<=0&&(p.y-y)*(p.y-v)<=0).map(p=>p.id));
        cancel();refresh();
      }else if(d.start){
        const positions=d.start.map(([p])=>[p,p.x,p.y]);
        for(const [p,x,y] of d.start)Object.assign(p,{x,y});
        if(e.type!=='pointercancel')edit(()=>positions.forEach(([p,x,y])=>Object.assign(p,{x,y})));else refresh();
      }else if(e.type!=='pointercancel'&&(!d.moved||d.pin)){
        if(d.moved){
          const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-pin]');
          if(hit&&hit.dataset.pin!==d.pin){edit(()=>join(d.pin,hit.dataset.pin));return;}
        }
        tap(d);
      }
    }
    svg.onpointerup=svg.onpointercancel=drop;
    box.onkeyup=e=>{
      if(e.code==='Space'&&spacePan){spacePan=false;svg.classList.remove('panning');paint();}
    };
    box.onkeydown=e=>{
      if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();$('run').click();return;}
      if(e.key==='Escape'){cancel();spacePan=false;svg.classList.remove('panning');box.classList.remove('sch-full');paint();return;}
      if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
      if(e.code==='Space'&&!e.repeat){e.preventDefault();spacePan=true;svg.classList.add('panning');paint();return;}
      if(e.key==='Enter'&&e.target.dataset.pin){tap({pin:e.target.dataset.pin});return;}
      if(e.key==='Enter'&&e.target.dataset.part){choose([e.target.dataset.part]);refresh();return;}
      if(e.ctrlKey||e.metaKey){
        const key=e.key.toLowerCase();
        if(['c','v','a','d'].includes(key)&&!window.getSelection()?.toString()){
          e.preventDefault();
          if(key==='a'){choose(s.parts.map(p=>p.id));refresh();}
          if(key==='c'||key==='d')copy();
          if(key==='v'||key==='d')paste();
          return;
        }
      }
      if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();remove();}
      else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();$(e.shiftKey?'redo':'undo').click();}
      else if(!e.ctrlKey&&!e.metaKey){
        const k=e.key.toLowerCase();
        if(k==='r')$('rotate').click();
        else if(k==='w')$('wire').click();
        else if(k==='m'){cancel();paint();}
        else if(k==='g'){cancel();placement='G';paint();}
        else if(k==='a'){if(box.classList.contains('st-hide-parts'))$('parts').click();($('partSearch')||box.querySelector('[data-add]')).focus();}
        else if(k==='j'||k==='l'){cancel();placement='J';paint();}
        else if(k==='p')box.querySelector('[data-probing="0"]').click();
        else if(k==='f'){fit();paint();}
      }
    };
  }
  function tap(d){
    if(probe!=null){
      const k=d.pin??s.wires[d.wire]?.[0];
      if(k){s.probes[probe]='v:'+k;s.active=probe;cancel();save();refresh();}
      return;
    }
    if(placement&&placement!=='wire'){
      if(!d.at)return;
      const t=placement;cancel();edit(()=>selected=add(t,...d.at));return;
    }
    if(d.multi&&d.pin&&!pending&&!placement){
      d.part=d.pin.split('.')[0];d.pin=null;
    }
    if(d.pin){
      if(pending){
        const start=pending;cancel();edit(()=>join(start,d.pin));
      }else{pending=d.pin;placement=null;paint();}
      return;
    }
    if(d.wire!=null&&(pending||placement==='wire')){
      const [a,b]=s.wires[d.wire],path=StudioDrawing.route(s,m,[a,b]);
      if(path.length<2)return;
      const i=closestLeg(path,d.at),end=path[i+1];
      const at=d.at.map((n,k)=>clamp(snap(n),Math.min(end[k],path[i][k]),Math.max(end[k],path[i][k])));
      edit(()=>{
        selected=add('J',...at);const pin=selected+'.a';
        s.wires.splice(+d.wire,1);join(a,pin);join(pin,b);
        if(s.routes?.[a+'|'+b]){
          s.routes[a+'|'+pin]=StudioDrawing.simplify([...path.slice(0,i+1),at]);
          s.routes[pin+'|'+b]=StudioDrawing.simplify([at,...path.slice(i+1)]);
        }
        if(pending){join(pending,pin);cancel();}else pending=pin;
      });return;
    }
    if(pending&&d.at){
      edit(()=>{const next=add('J',...d.at)+'.a';join(pending,next);pending=next;});return;
    }
    if(d.multi&&d.part){
      const ids=chosen().map(p=>p.id);
      choose(ids.includes(d.part)?ids.filter(k=>k!==d.part):ids.concat(d.part));refresh();return;
    }
    if(d.noteObj){group.clear();selected='note:'+d.noteObj.id;refresh();return;}
    group.clear();selected=d.part||(d.wire!=null?'@'+d.wire:null);refresh();
  }
  const partPresets={
    D:[
      ['1N4148','1N4148 (Fast Si, 0.7V)',{pkg:'1N4148 SOD-123',v:1e-9,maxV:75,maxA:.2,limit:.3,theta:350,tmax:150}],
      ['1N5819','1N5819 (Schottky, 0.35V)',{pkg:'1N5819 DO-41',v:1e-5,maxV:40,maxA:1,limit:1,theta:80,tmax:125}],
      ['1N4007','1N4007 (Rectifier, 1kV 1A)',{pkg:'1N4007 DO-41',v:5e-9,maxV:1000,maxA:1,limit:1.5,theta:50,tmax:150}],
      ['LED_R','Red LED (Vf ≈ 1.8V, 20mA)',{pkg:'0603 Red LED',v:1e-18,maxV:5,maxA:.025,limit:.06,theta:400,tmax:100}]
    ],
    Z:[
      ['BZX84C5V1','BZX84C5V1 (5.1V 250mW SOT-23)',{pkg:'SOT-23',mpn:'BZX84C5V1',v:5.1,maxV:10,maxA:.05,limit:.25,theta:400,tmax:150}],
      ['1N4733A','1N4733A (5.1V 1W DO-41)',{pkg:'DO-41',mpn:'1N4733A',v:5.1,maxV:10,maxA:.18,limit:1,theta:100,tmax:175}],
      ['BZX84C3V3','BZX84C3V3 (3.3V 250mW SOT-23)',{pkg:'SOT-23',mpn:'BZX84C3V3',v:3.3,maxV:10,maxA:.07,limit:.25,theta:400,tmax:150}],
      ['SMBJ5V0','SMBJ5.0A (5V TVS Clamp)',{pkg:'SMB',mpn:'SMBJ5.0A',v:6.4,maxV:12,maxA:5,limit:5,theta:40,tmax:150}]
    ],
    P:[
      ['2N3906','2N3906 (PNP, β=150, 0.2A)',{pkg:'SOT-23',mpn:'2N3906',v:150,maxV:40,maxA:.2,limit:.35,theta:350,tmax:150}],
      ['BC557B','BC557B (PNP, β=280, 0.1A)',{pkg:'TO-92',mpn:'BC557B',v:280,maxV:45,maxA:.1,limit:.5,theta:200,tmax:150}]
    ],
    F:[
      ['BSS84','BSS84 (PMOS -50V 0.13A)',{pkg:'SOT-23',mpn:'BSS84',v:.04,vt:1.7,ron:8,cgs:45e-12,maxV:50,maxA:.13,limit:.36,theta:350,tmax:150}],
      ['Si2301','Si2301 (PMOS -20V 2.3A, 110mΩ)',{pkg:'SOT-23',mpn:'Si2301CDS',v:2.5,vt:.95,ron:.11,cgs:320e-12,maxV:20,maxA:2.3,limit:.75,theta:166,tmax:150}]
    ],
    Q:[
      ['2N2222A','2N2222A (NPN, β=200, 0.6A)',{pkg:'2N2222A TO-92',v:200,maxV:40,maxA:.6,limit:.5,theta:200,tmax:150}],
      ['2N3904','2N3904 (NPN, β=150, 0.2A)',{pkg:'2N3904 SOT-23',v:150,maxV:40,maxA:.2,limit:.35,theta:350,tmax:150}],
      ['BC547B','BC547B (NPN, β=300, 0.1A)',{pkg:'BC547B TO-92',v:300,maxV:45,maxA:.1,limit:.5,theta:200,tmax:150}]
    ],
    M:[
      ['2N7002','2N7002 (60V 0.3A, 2Ω)',{pkg:'2N7002 SOT-23',v:.08,vt:2.1,ron:2,cgs:35e-12,qg:.5e-9,maxV:60,maxA:.3,limit:.35,theta:350,tmax:150}],
      ['BS170','BS170 (60V 0.5A, 1.8Ω)',{pkg:'BS170 TO-92',v:.12,vt:2.0,ron:1.8,cgs:40e-12,qg:.7e-9,maxV:60,maxA:.5,limit:.83,theta:150,tmax:150}],
      ['Si2302','Si2302 (20V 2.5A, 60mΩ)',{pkg:'Si2302 SOT-23',v:4,vt:.95,ron:.06,cgs:340e-12,qg:3.2e-9,maxV:20,maxA:2.5,limit:.75,theta:166,tmax:150}],
      ['IRLZ44N','IRLZ44N (55V 47A, 22mΩ)',{pkg:'IRLZ44N TO-220',v:18,vt:1.6,ron:.022,cgs:1.7e-9,qg:48e-9,maxV:55,maxA:47,limit:110,theta:62,tmax:175}]
    ],
    O:[
      ['LM358','LM358 (1MHz, 0.3V/µs)',{pkg:'LM358 SOIC-8',v:1e5,sat:13.5,gbw:1e6,slew:3e5,vos:2e-3,en:40e-9,rail:15}],
      ['TL072','TL072 (3MHz, 13V/µs, JFET)',{pkg:'TL072 SOIC-8',v:2e5,sat:13.5,gbw:3e6,slew:13e6,vos:3e-3,en:18e-9,rail:15}],
      ['OPA2134','OPA2134 (8MHz, 20V/µs, Audio)',{pkg:'OPA2134 SOIC-8',v:1e6,sat:13.5,gbw:8e6,slew:20e6,vos:3.5e-3,en:8e-9,rail:15}],
      ['OPA320','OPA320 (20MHz, 10V/µs, R-R)',{pkg:'OPA320 SOT-23-5',v:5e5,sat:5,gbw:20e6,slew:10e6,vos:.15e-3,en:7e-9,rail:5.5}]
    ],
    U:[
      ['LM7805','LM7805 (5V 1A, 2V drop)',{pkg:'LM7805 TO-220',v:5,drop:2,iq:5e-3,minC:.1e-6,maxV:35,maxA:1,limit:15,theta:50,tmax:125}],
      ['AMS1117','AMS1117-3.3 (3.3V 1A, 1.1V drop)',{pkg:'AMS1117-3.3 SOT-223',v:3.3,drop:1.1,iq:5e-3,minC:22e-6,maxV:15,maxA:1,limit:1.2,theta:90,tmax:125}],
      ['TPS7A47','TPS7A4700 (3.3V 1A, 0.3V LDO)',{pkg:'TPS7A4700 QFN-20',v:3.3,drop:.31,iq:.6e-3,minC:10e-6,maxV:36,maxA:1,limit:2,theta:35,tmax:125}]
    ],
    C:[
      ['100n_X7R','100 nF 50V X7R 0603',{pkg:'0603 MLCC',dielectric:'X7R',v:100e-9,esr:.02,esl:.6e-9,biasLoss:10,maxV:50}],
      ['10u_X5R','10 µF 16V X5R 0805',{pkg:'0805 MLCC',dielectric:'X5R',v:10e-6,esr:.005,esl:.8e-9,biasLoss:35,maxV:16}],
      ['100u_EL','100 µF 25V Low-ESR Elec',{pkg:'6.3x7.7mm Elec',dielectric:'Al-Elec',v:100e-6,esr:.18,esl:4e-9,biasLoss:0,ripple:.45,maxV:25}]
    ],
    L:[
      ['4u7_PWR','4.7 µH 3A Shielded Power',{pkg:'5x5mm Shielded',v:4.7e-6,dcr:.045,isat:3.2,srf:35e6,maxA:3}],
      ['10u_PWR','10 µH 2A Shielded Power',{pkg:'6x6mm Shielded',v:10e-6,dcr:.07,isat:2.2,srf:22e6,maxA:2}]
    ]
  };
  function inspector(){
    const p=part(),panel=$('inspector');
    if(!p){
      if(selected?.startsWith('note:')){
        const note=(s.notes||[]).find(n=>'note:'+n.id===selected);
        if(note){
          panel.innerHTML='<h3>Annotation</h3><label>Note text<textarea data-st="noteText" rows="4" style="width:100%;border:var(--edge);background:var(--bg);color:var(--text);padding:6px;border-radius:6px;font:inherit">'+esc(note.text)+'</textarea></label>'+button('delNote','Delete note');
          $('noteText').onchange=e=>edit(()=>note.text=e.target.value.trim()||'Note');
          $('delNote').onclick=remove;
          return;
        }
      }
      const wire=selected&&s.wires[+selected.slice(1)];
      if(!wire){panel.innerHTML='<h3>Inspector</h3><p>Select a part to edit its value or a wire to trace its net.</p>';return;}
      const net=m.names[wire[0]];
      panel.innerHTML='<h3>Net · '+esc(net)+'</h3><p>'+esc(m.groups.get(net).join(' · '))+'</p>'+
        '<p>Drag a segment or square bend. Use Wire to branch.</p>'+button('autoRoute','Reset route');
      $('autoRoute').onclick=()=>edit(()=>{if(s.routes)delete s.routes[wire.join('|')];});
      return;
    }
    let html='<h3>'+p.id+' · '+types[p.t][0]+'</h3>';
    if(partPresets[p.t]){
      html+=pick('preset','Part library',[['','Choose real part…'],...partPresets[p.t].map(([k,n])=>[k,n])],'');
    }
    if(p.t==='J')html+=textField('label','Net label',p.label)+'<small>Matching labels connect junctions.</small>';
    const keys=[];
    function number(k,title,lo,hi){
      keys.push(k);html+=input(k,title,p[k]??0,lo,hi);
    }
    if(!'GJ'.includes(p.t)){
      number('v',('VI'.includes(p.t)?'DC bias':'Value')+' · '+types[p.t][1],'VI'.includes(p.t)?-1e12:'RL'.includes(p.t)?0:1e-18,1e12);
      if(p.v!==0&&'RCLVIUOM'.includes(p.t)){
        html+='<label style="margin-top:4px"><span>Live Tune (<span data-st="tunemult">1.00×</span>)</span>'+
          '<input type="range" data-st="livetune" aria-label="Live tune '+p.id+' value multiplier" min="-0.7" max="0.7" step="0.01" value="0"></label>';
      }
      if('VI'.includes(p.t)){
        html+=pick('shape','Generator',pair(['DC','Sine','Triangle','Pulse','Step','Ramp','Chirp','PWL','Arbitrary']),p.shape);
        if(p.shape!=='DC'){
          if(p.shape==='PWL'){
            html+=textField('pwl','PWL pairs (t,v, …)',p.pwl||'0,0, 1m,3.3, 3m,3.3, 4m,1.8');
            html+='<small>Comma-separated time,value pairs (SI suffixes like 1m, 100u supported).</small>';
          }else{
            number('offset','Offset · '+types[p.t][1]);number('amp','Amplitude · '+types[p.t][1]);
            if(p.shape!=='Step')number('hz',(p.shape==='Ramp'?'1 / Ramp time':'Frequency')+' · Hz',1e-9,1e15);
            if(p.shape==='Pulse')number('duty','Duty cycle · %',.01,99.99);
            if(p.shape==='Arbitrary'){
              html+=textField('samples','One period · comma separated',(p.samples||[0,1,0,-1]).join(','));
              html+='<small>Equally spaced samples from −1 to 1. Values interpolate and repeat.</small>';
            }
          }
        }
      }
      if(p.t==='M'||p.t==='F'){
        number('vt','Threshold · V',0);
        html+='<details data-icwl '+(p.w?'open':'')+'><summary>IC Sizing (W / L / m / λ)</summary>'+
          input('icW','Width W · µm',p.w||0,0,1e5)+input('icL','Length L · µm',p.l||0.5,0.01,1e4)+
          input('icMult','Multiplier m',p.mult||1,1,1000)+input('icKp','µCox · µA/V²',p.kp||(p.t==='F'?95:260),1,5000)+
          input('icLam','Modulation λ · 1/V',p.lambda||0,0,5)+
          input('icGam','Body γ · √V',p.gamma||0,0,2)+
          textField('matchGrp','Match group (layout)',p.match||'')+
          '<small>W/L updates K and auto-derives Cgs/Cgd. λ enables finite ro; γ enables body effect.</small></details>';
      }
      if(p.t==='O')number('sat','Output swing · ±V',.001);
      const dc=run?.bias;
      if(dc){
        const v=dc.d[p.id][0],i=dc.i[p.id][0],mp=m.parts.find(o=>o.id===p.id);
        const st=mp?StudioBench.stress(s,mp,dc):null;
        const mop=mp?StudioBench.mosOp(mp,dc,s.ambient??25):null;
        const badge=st?.danger?'<div class="st-lim-bad">⚠ Over limit</div>':st?.ratio!=null?'<div class="st-lim-ok">✓ Within limits ('+icFmt(st.ratio*100)+'%)</div>':'';
        const mosInfo=mop?'<div>Region<strong style="color:'+(mop.region==='SAT'?'#4ade80':mop.region==='TRI'?'#ffcc78':'#94a3b8')+'">'+mop.region+'</strong></div>'+
          '<div>gm / gm/ID<strong>'+schFmt(mop.gm,'S')+' · '+icFmt(mop.gmid)+' V⁻¹</strong></div>'+
          (Number.isFinite(mop.ro)?'<div>ro / gm·ro<strong>'+schFmt(mop.ro,'Ω')+' · '+icFmt(mop.gmro)+'×</strong></div>':'')+
          (mop.cgs?'<div>Cgs / Cgd<strong>'+schFmt(mop.cgs,'F')+' · '+schFmt(mop.cgd,'F')+'</strong></div>':'')+
          (mop.ftHz?'<div>fT / Thermal vn<strong>'+schFmt(mop.ftHz,'Hz')+' · '+icFmt(mop.vnNv)+' nV/√Hz</strong></div>':'')+
          '<div>Vds − Vdsat<strong>'+schFmt(mop.headroom,'V')+'</strong></div>':'';
        const capInfo=p.t==='C'&&p.v>0?(()=>{
          const vn=Math.sqrt(1.380649e-23*((s.ambient??25)+273.15)/p.v);
          const snr=20*Math.log10((0.5/Math.SQRT2)/vn);
          const clk=s.parts.find(q=>'VI'.includes(q.t)&&q.hz>0)?.hz||1e6;
          return '<div>kT/C noise<strong>'+schFmt(vn,'Vrms')+'</strong></div><div>kT/C DR (1Vpp)<strong>'+snr.toFixed(1)+' dB · '+((snr-1.76)/6.02).toFixed(1)+' bit</strong></div><div>SC Req @ '+schFmt(clk,'Hz')+'<strong>'+schFmt(1/(clk*p.v),'Ω')+'</strong></div>';
        })():p.t==='R'&&p.v>0?'<div>Thermal vn (√4kTR)<strong>'+icFmt(Math.sqrt(4*1.380649e-23*((s.ambient??25)+273.15)*p.v)*1e9)+' nV/√Hz</strong></div>':
        p.t==='L'&&p.v>0?(()=>{
          const f=s.parts.find(q=>'VI'.includes(q.t)&&q.hz>0)?.hz||1e6,xl=2*Math.PI*f*p.v;
          return '<div>XL @ '+schFmt(f,'Hz')+'<strong>'+schFmt(xl,'Ω')+(p.dcr>0?' · Q '+icFmt(xl/p.dcr):'')+'</strong></div>';
        })():p.t==='O'&&(p.gbw||p.slew)?(p.gbw?'<div>GBW<strong>'+schFmt(p.gbw,'Hz')+'</strong></div>':'')+(p.slew?'<div>FPBW (1Vpk)<strong>'+schFmt(p.slew/(2*Math.PI),'Hz')+'</strong></div>':''):'';
        html+='<div class="st-readout"><small>DC operating point</small>'+[['Voltage',v,'V'],['Current',i,'A'],[p.t==='U'?'Output power':'Power',p.t==='U'?-v*i:v*i,'W']].map(([k,x,u])=>'<div>'+k+'<strong>'+schFmt(x,u)+'</strong></div>').join('')+mosInfo+capInfo+badge+'</div>';
      }
      html+=StudioBench.details(p,s,m,dc);
      html+='<details data-model '+(box.dataset.model==='1'?'open':'')+'><summary>Model &amp; package</summary>'+textField('pkg','Package / part',p.pkg||'')+textField('mpn','MPN / datasheet ref',p.mpn||'');
      if(p.t==='C')html+=textField('dielectric','Dielectric',p.dielectric||'');
      for(const [key,title,min=0,max] of StudioBench.fields[p.t]||[])number(key,title,min,max);
      if(!'VIEO'.includes(p.t)){
        number('theta','Thermal resistance · °C/W',0);
        number('tmax','Temperature limit · °C',0);
      }
      html+='<small>Zero leaves optional parameters off. '+(StudioBench.notes[p.t]||'')+'</small></details>';
      html+='<details '+(box.dataset.variation==='1'?'open':'')+' data-variation><summary>Design variation</summary>';
      if('VI'.includes(p.t)&&p.shape!=='DC')html+='<small>Variation applies to DC bias only. Transient waveform settings stay fixed.</small>';
      number('variation','Value tolerance · %',0,95);
      number('ppm','Temperature coefficient · ppm/°C',-10000,10000);
      html+='<label><input type="checkbox" data-st="locked" '+(p.locked?'checked':'')+'> Lock during optimization</label></details>';
      html+='<details '+(box.dataset.ratings==='1'?'open':'')+' data-ratings><summary>Ratings</summary>';
      number('maxV','Voltage · V',0);number('maxA','Current · A',0);number('limit','Power · W',0);
      html+='<small>0 disables a check.</small></details>';
    }
    html+='<h4>Connections</h4>';
    for(const k of Object.keys(pins(p))){
      const pin=p.id+'.'+k;
      const role=({M:['Drain','Source','Gate'],F:['Drain','Source','Gate'],Q:['Collector','Emitter','Base'],P:['Collector','Emitter','Base'],O:['Output','','+ input','− input'],E:['Output','','Input'],H:['Out+','Out−','Input'],U:['Output','','Input']})[p.t]?.[['a','b','ctrl','neg'].indexOf(k)]||k.toUpperCase();
      html+='<button data-terminal="'+pin+'">'+role+' · '+esc(m.names[pin])+'</button>';
    }
    panel.innerHTML=html;
    panel.querySelectorAll('[data-terminal]').forEach(el=>el.onclick=()=>tap({pin:el.dataset.terminal}));
    const variation=panel.querySelector('[data-variation]');
    if(variation){
      variation.ontoggle=()=>box.dataset.variation=variation.open?'1':'0';
      $('locked').onchange=e=>edit(()=>p.locked=e.target.checked);
    }
    const model=panel.querySelector('[data-model]');
    if(model)model.ontoggle=()=>box.dataset.model=model.open?'1':'0';
    for(const k of ['pkg','mpn','dielectric'])if($(k))$(k).onchange=e=>edit(()=>p[k]=e.target.value.trim());
    StudioBench.sizing(panel,s,p,edit);
    const details=panel.querySelector('[data-ratings]');
    if(details)details.ontoggle=()=>box.dataset.ratings=details.open?'1':'0';
    if($('preset'))$('preset').onchange=e=>{
      const hit=(partPresets[p.t]||[]).find(([k])=>k===e.target.value);
      if(!hit)return;
      edit(()=>Object.assign(p,hit[2]));
    };
    if($('label'))$('label').onchange=e=>{
      const name=e.target.value.trim();
      if(name&&(!/^[A-Za-z][A-Za-z0-9_+-]{0,23}$/.test(name)||name in Object.prototype)){
        e.target.value=p.label;$('help').textContent='Start with a letter. Use up to 24 letters, digits, +, − or underscore.';return;
      }
      edit(()=>p.label=name);
    };
    if($('shape'))$('shape').onchange=e=>edit(()=>p.shape=e.target.value);
    if($('pwl')){
      $('pwl').onchange=e=>{
        const toks=e.target.value.split(/[\s,]+/).filter(Boolean).map(t=>StudioDesign.parse(t));
        if(toks.length<4||toks.length%2||!toks.every(Number.isFinite)){
          $('help').textContent='Enter at least two time,value pairs (e.g. 0,0, 1m,3.3).';return;
        }
        const pts=[];for(let i=0;i<toks.length;i+=2)pts.push([toks[i],toks[i+1]]);
        pts.sort((a,b)=>a[0]-b[0]);
        edit(()=>{p.pwl=e.target.value.trim();p.pwlPts=pts;});
      };
    }
    if($('livetune')){
      const baseV=p.v;
      $('livetune').oninput=e=>{
        const mult=Math.pow(10,+e.target.value);
        if($('tunemult'))$('tunemult').textContent=mult.toFixed(2)+'×';
        p.v=+(baseV*mult).toPrecision(4);
        if($('v'))$('v').value=p.v;
        m=connect(s);
        try{run=StudioMath.calculate(s,m);}catch{run=null;}
        paint();
        if(run&&s.mode!=='dc')StudioScope.plot($('plot'),s,m,run,baseline,computeStepRuns());
      };
      $('livetune').onchange=e=>{
        const finalV=p.v;p.v=baseV;
        edit(()=>{p.v=finalV;});
      };
    }
    if($('samples')){
      $('samples').maxLength=2048;
      $('samples').onchange=e=>{
        const raw=e.target.value.split(','),arr=raw.map(Number);
        if(arr.length<2||raw.some(k=>!k.trim())||!arr.every(v=>Number.isFinite(v)&&Math.abs(v)<=1)){
          $('help').textContent='Enter at least two samples between −1 and 1.';
          e.target.value=(p.samples||[0,1,0,-1]).join(',');return;
        }
        edit(()=>p.samples=arr);
      };
    }
    for(const k of ['icW','icL','icMult','icKp','icLam','icGam'])if($(k))$(k).onchange=()=>{
      const w=+$('icW').value, l=Math.max(0.01,+$('icL').value||0.5), mlt=Math.max(1,Math.round(+$('icMult').value||1)), kp=Math.max(1,+$('icKp').value||(p.t==='F'?95:260)), lam=Math.max(0,+$('icLam').value||0), gam=Math.max(0,+$('icGam').value||0);
      edit(()=>{ p.w=w>0?w:0; p.l=l; p.mult=mlt; p.kp=kp; p.lambda=lam; p.gamma=gam; if(w>0) p.v=+(kp*1e-6*mlt*(w/l)).toPrecision(5); });
    };
    if($('matchGrp'))$('matchGrp').onchange=e=>edit(()=>p.match=e.target.value.trim().slice(0,16));
    for(const k of keys)numberChange(k,p);
  }
  function numberChange(k,obj){
    const el=$(k);
    const read=()=>StudioDesign.parse(el.value);
    if(k!=='points'){el.type='text';el.title='Engineering suffixes: p n µ u m k M G';}
    function valid(){
      const v=read(),ok=Number.isFinite(v)&&v>=+el.min&&v<=+el.max&&(k!=='points'||Number.isInteger(v));
      el.setCustomValidity(ok?'':'Use a value from '+el.min+' to '+el.max+'. Examples: 4.7k, 100n, 1M.');
      return ok;
    }
    el.oninput=()=>{
      if(!valid()){
        StudioTargets.invalidate($('design'));$('metrics').replaceChildren();
        $('plot').replaceChildren();$('issues').textContent='Enter a valid value for '+el.parentNode.firstChild.textContent+'.';$('csv').disabled=true;
        box.querySelector('.st-readout')?.remove();run=null;paint();
      }
    };
    el.onchange=()=>{
      if(!valid()){el.reportValidity();return;}
      edit(()=>obj[k]=read());
    };
    el.onkeydown=e=>{if(e.key==='Enter')el.blur();if(e.key==='Escape')refresh();};
  }
  function settings(){
    let html='';const keys=[];
    function n(k,label,lo,hi){keys.push(k);html+=input(k,label,s[k],lo,hi);}
    const items=m.parts.map(p=>[p.id,p.id+' · '+types[p.t][0]]);
    if(s.ambient==null)s.ambient=25;
    n('ambient','Ambient · °C',-273.14,1e4);
    html+=pick('corner','PVT Corner',[['TT','TT (Nom)'],['FF','FF (+15% μ, −60mV)'],['SS','SS (−15% μ, +60mV)']],s.corner||'TT');
    if(s.mode==='time'){
      n('duration','Window · s',1e-15,1e8);n('tol','Relative tolerance',.000001,.1);
      html+=pick('trigger','Trigger',pair(['Free','Rising','Falling']),s.trigger);
      if(s.trigger!=='Free'){
        html+=pick('active','On channel',colors.map((_,i)=>[i,'CH'+(i+1)]),s.active??0);
        n('threshold','Threshold · V or A',-1e12,1e12);
      }
    }
    if(s.mode==='ac'){
      html+=pick('drive','Unit excitation',[['','Choose source'],...items.filter(([id])=>'VI'.includes(id[0]))],s.drive);
      n('start','Start · Hz',1e-12,1e18);n('end','End · Hz',1e-12,1e18);
      html+=pick('phase','Display',[['mag','Magnitude'],['angle','Phase'],['gd','Group delay']],s.phase==='gd'?'gd':s.phase?'angle':'mag');
    }
    if(s.mode==='sweep'){
      html+=pick('sweep','Sweep component',[['','Choose part'],...items],s.sweep);
      n('lo','From · SI',-1e12,1e12);n('hi','To · SI',-1e12,1e12);
    }
    if(s.mode==='temp'){
      if(s.tLo==null)s.tLo=-40;if(s.tHi==null)s.tHi=125;
      n('tLo','From · °C',-273.14,1e4);n('tHi','To · °C',-273.14,1e4);
    }
    if(['sweep','ac','temp'].includes(s.mode))n('points','Samples',3,1001);
    if(s.mode!=='dc'){
      const mathOpts=[['off','Off'],['diff','CH1 − CH2'],['power','CH1 × CH2 (Power)']];
      if(s.mode==='time')mathOpts.push(['fft','CH1 FFT / THD']);
      if(s.mode==='time'||s.mode==='sweep')mathOpts.push(['xy','XY Plot (CH1 vs CH2)']);
      html+=pick('math','Math',mathOpts,s.math||'off');
    }
    if(s.mode==='time'||s.mode==='ac'){
      const steppable=m.parts.filter(p=>'RCLVI'.includes(p.t)&&Number.isFinite(p.v)&&p.v!==0);
      const validStep=s.stepPart==='__PVT__'?'__PVT__':steppable.some(p=>p.id===s.stepPart)?s.stepPart:'';
      html+=pick('stepPart','.step part',[['','Off'],['__PVT__','PVT (TT · FF · SS)'],...steppable.map(p=>[p.id,p.id+' ('+schFmt(p.v,types[p.t][1])+')'])],validStep);
      if(validStep&&validStep!=='__PVT__')html+=pick('stepSpan','.step values',[['3','0.5× · 1× · 2×'],['5','0.5× · 0.75× · 1× · 1.5× · 2×'],['dec','0.1× · 1× · 10×']],s.stepSpan||'3');
    }
    $('settings').innerHTML=html;
    if($('points'))$('points').step='1';
    keys.forEach(k=>numberChange(k,s));
    for(const key of ['corner','trigger','active','drive','phase','sweep','math','stepPart','stepSpan'])if($(key))$(key).onchange=e=>{
      const v=e.target.value;
      edit(()=>{
        s[key]=key==='phase'?(v==='gd'?'gd':v==='angle'):key==='active'?+v:v;
        if(key==='sweep'&&v){
          const x=m.parts.find(p=>p.id===v).v;
          s.lo=x>0?x/10:x*2;s.hi=x>0?x*2:1;
        }
      });
    };
    for(const mode of ['dc','time','ac','sweep','temp'])$(mode).setAttribute('aria-pressed',String(s.mode===mode));
    const signals=[['','Off']];
    for(const [key,pins] of m.groups)if(key!=='0'){
      const list=pins.map(p=>p.split('.')[0]);
      signals.push(['v:'+pins[0],key+' · '+list.slice(0,3).join('/')]);
    }
    for(const p of m.parts)signals.push(['i:'+p.id,'I('+p.id+')'],['d:'+p.id,'V('+p.id+')']);
    $('channels').innerHTML=colors.map((color,i)=>{
      const k=s.probes[i],net=k.startsWith('v:')?m.names[k.slice(2)]:null;
      const current=net?'v:'+m.groups.get(net)[0]:k;
      return '<div><button data-probing="'+i+'" aria-pressed="'+(probe===i)+'" style="color:'+color+'" title="Click then select a pin or wire">CH'+(i+1)+'</button>'+
        '<select aria-label="Channel '+(i+1)+'" data-channel="'+i+'">'+options(signals,current)+'</select></div>';
    }).join('');
    box.querySelectorAll('[data-probing]').forEach(b=>b.onclick=()=>{
      const on=probe!==+b.dataset.probing;cancel();if(on)probe=+b.dataset.probing;settings();paint();
    });
    box.querySelectorAll('[data-channel]').forEach(el=>el.onchange=()=>{
      cancel();s.probes[+el.dataset.channel]=el.value;save();refresh();
    });
  }
  function computeStepRuns(){
    if((s.mode!=='time'&&s.mode!=='ac')||!s.stepPart||!run)return null;
    if(s.stepPart==='__PVT__'){
      const traces=[];
      for(const cor of ['TT','FF','SS']){
        try{
          const cs=clone(s);cs.corner=cor;const cm=connect(cs);
          if(!cm.faults.length){const crun=StudioMath.calculate(cs,cm);if(crun?.points?.length)traces.push({mult:cor==='TT'?1:0,value:0,label:cor,run:crun});}
        }catch{}
      }
      return traces.length>1?{partId:'PVT',unit:'',traces}:null;
    }
    const target=s.parts.find(p=>p.id===s.stepPart);
    if(!target||!Number.isFinite(target.v)||target.v===0)return null;
    const mults=s.stepSpan==='5'?[.5,.75,1,1.5,2]:s.stepSpan==='dec'?[.1,1,10]:[.5,1,2];
    const unit=types[target.t][1],traces=[];
    for(const mult of mults){
      const val=+(target.v*mult).toPrecision(5);
      const label=target.id+'='+schFmt(val,unit);
      if(mult===1){traces.push({mult,value:val,label,run});continue;}
      try{
        const cs=clone(s),cp=cs.parts.find(p=>p.id===target.id);
        cp.v=val;
        const cm=connect(cs);
        if(!cm.faults.length){
          const crun=StudioMath.calculate(cs,cm);
          if(crun?.points?.length)traces.push({mult,value:val,label,run:crun});
        }
      }catch{}
    }
    return traces.length>1?{partId:target.id,unit,traces}:null;
  }
  function exportData(){
    const ac=s.mode==='ac';
    const cols=s.probes.flatMap((k,i)=>{
      if(!k)return [];
      const [kind,id]=k.split(':'),label='CH'+(i+1)+' '+(kind==='v'?m.names[id]:k)+' ('+(kind==='i'?'A':'V')+')';
      return ac?[label,label+' phase (deg)']:[label];
    });
    const rows=[[ac?'Hz':s.mode==='time'?'s':s.mode==='dc'?'DC':s.mode==='temp'?'°C':s.sweep,...cols],...run.points.map(p=>[p.x,...p.values.flatMap(v=>v?ac?v:[v[0]]:[])])];
    downloadText('studio-'+s.mode+'.csv',rows.map(r=>r.map(v=>csvField(String(v))).join(',')).join('\n'));
  }
  function refresh(){
    if(selected&&!selected.startsWith('@')&&!selected.startsWith('note:')&&!part())selected=null;
    m=connect(s);run=null;
    if(!m.faults.length){
      try{run=StudioMath.calculate(s,m);}
      catch(e){m.faults.push({text:e.message});}
    }
    $('undo').disabled=!history.length;$('redo').disabled=!redo.length;
    $('pin').textContent=baseline?'Clear baseline':'Pin baseline';
    $('pin').disabled=!baseline&&(!run||s.mode==='dc');
    $('csv').disabled=!run||!s.probes.some(Boolean);
    $('fftTab').setAttribute('aria-pressed',String(s.mode==='time'&&s.math==='fft'));
    inspector();settings();paint();
    if(!$('metrics').hidden)StudioMetrics.render($('metrics'),s,m,save);
    if(!$('bom').hidden)renderBom();
    if(!$('icop').hidden)renderIcOp();
    StudioTargets.render($('design'),s,m,{edit,activate,save,run,focus:id=>{choose([id]);inspector();paint();},refresh,sheets:()=>library.projects.map((p,i)=>({name:p.name,proj:p,index:i}))});
    const errors=m.faults.concat(run?.issues||[]);
    const rev=StudioBench.review(s,m,run,null,null);
    const revPass=rev.filter(r=>r.status==='Pass').length,revWarn=rev.filter(r=>r.status==='Fail'||r.status==='Review').length;
    $('issues').innerHTML=errors.length?errors.map((e,i)=>'<button data-issue="'+i+'">'+esc(e.text)+'</button>').join(''):
      '<span>✓ Connected</span> · '+m.parts.length+' components · '+Object.keys(m.nets).length+' nets · '+
      m.parts.filter(p=>p.maxA||p.maxV||p.limit).length+'/'+m.parts.length+' rated · '+
      revPass+' checks passed'+(revWarn?' · '+revWarn+' review':'')+
      ' <button type="button" data-qtab="review" style="margin-left:8px;padding:2px 7px;font-size:11px">Review</button>'+
      ' <button type="button" data-qtab="pcb" style="padding:2px 7px;font-size:11px">PCB Handoff</button>'+
      ' <button type="button" data-qtab="export" style="padding:2px 7px;font-size:11px">Export</button>'+
      ' <button type="button" id="stRunSpice" data-needs="ngspice" style="padding:2px 7px;font-size:11px">Local ngspice</button><small id="stSpiceMsg" style="margin-left:6px;color:var(--muted)"></small>';
    const spBtn=box.querySelector('#stRunSpice');
    if(spBtn) spBtn.onclick=()=>typeof WorkbenchHub!=='undefined'&&WorkbenchHub.runLocalSpice(StudioExport.spice(s,m),box.querySelector('#stSpiceMsg'));
    box.querySelectorAll('[data-qtab]').forEach(el=>el.onclick=()=>{
      if($('design').hidden)$('designMenu').click();
      const target=box.querySelector('[data-d="'+el.dataset.qtab+'"]');
      if(target.getAttribute('aria-pressed')!=='true')target.click();
      $('design').scrollIntoView({block:'start'});
    });
    box.querySelectorAll('[data-issue]').forEach(el=>el.onclick=()=>{
      const id=errors[+el.dataset.issue].id;
      if(id){selected=id;inspector();paint();}
    });
    const plot=$('plot');
    if(!run)plot.innerHTML='';
    else if(s.mode==='dc'){
      plot.innerHTML='<div class="scroll-x"><table class="pb-table"><thead><tr><th>Component</th><th>Voltage</th><th>Current</th><th>Power</th></tr></thead><tbody>'+m.parts.map(p=>{
        const v=run.bias.d[p.id][0],i=run.bias.i[p.id][0];
        return '<tr><td><button data-dc="'+p.id+'">'+p.id+'</button></td><td>'+schFmt(v,'V')+'</td><td>'+schFmt(i,'A')+'</td><td>'+schFmt(v*i,'W')+'</td></tr>';
      }).join('')+'</tbody></table></div>';
      plot.querySelectorAll('button').forEach(el=>el.onclick=()=>{selected=el.dataset.dc;inspector();paint();});
    }else StudioScope.plot(plot,s,m,run,baseline,computeStepRuns());
  }
  function projects(){
    return library.projects.map((p,i)=>({name:p.name,active:library.active===i}));
  }
  return {render,importLab,openProject,projects,snapshot:()=>clone(library)};
})();
