// One working copy per saved project. History is local to the current editing session.
const SchematicStudio=(()=>{
  const {types,pins,create,clone,colors,clamp,connect}=StudioParts;
  const group=new Set();
  let clipboard=null,marquee=false;
  const storage='ptStudio1';
  let library={active:0,projects:[StudioParts.example('clip')]};
  try{
    const data=JSON.parse(localStorage.getItem(storage));
    if(data?.projects?.[data.active]&&data.projects.every(s=>s.parts&&s.wires&&s.probes&&connect(s)))library=data;
  }catch{}
  let s=library.projects[library.active],box,svg,m,run,selected='R1',pending=null,placement=null,probe=null;
  let history=[],redo=[],baseline=null,view=[0,0,960,480],drag=null,notice='';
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
    try{localStorage.setItem(storage,JSON.stringify(library));notice='';}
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
    redo=[];fn();save();refresh();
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
    box.innerHTML='<div class="st-title"><h2>Schematic Studio</h2>'+
      pick('projects','Project',library.projects.map((p,i)=>[i,p.name]),library.active)+
      button('duplicate','Duplicate')+button('new','New')+
      pick('example','Start from',[['','Choose example'],['rc','RC low-pass'],['clip','Diode limiter'],['npn','NPN inverter'],['mos','NMOS switch'],['op','Voltage follower'],['reg','Linear regulator']],'')+
      button('rename','Rename')+'<button data-sch-full></button></div>'+
      '<div class="st-tools">'+button('parts','Components','aria-pressed="true"')+button('undo','Undo')+button('redo','Redo')+
      button('select','Select')+button('copy','Copy')+button('paste','Paste')+button('flip','Mirror')+
      button('wire','Wire')+button('rotate','Rotate')+button('delete','Delete')+button('tidy','Tidy')+button('autorate','Auto-rate 2×')+button('fit','Fit')+button('out','−','aria-label="Zoom out"')+button('in','+','aria-label="Zoom in"')+button('inspect','Inspector','aria-pressed="true"')+'<span data-st="saved"></span></div>'+
      '<section data-st="design"></section><div class="st-layout">'+
      pick('layer','DC overlay',[['off','Off'],['all','All (V + I + P)'],['volts','Node voltage'],['amps','Branch current'],['watts','Power'],['limits','Rating usage'],['thermal','Temperature'],['alerts','Violations']],s.layer||'off')+
      button('frame','Sheet frame','aria-pressed="'+!!s.frame+'"')+
      '<input data-st="find" aria-label="Find component or net" placeholder="Find ref/net…" style="width:128px;padding:4px 8px;font-size:12px">'+
      '<small data-st="key"></small>'+[['left','Parts',140,235,164],['work','Canvas',340,760,480],['right','Inspector',190,335,238]].map(([k,n,min,max,v])=>
        '<label class="st-resize">'+n+'<input type="range" data-resize="'+k+'" min="'+min+'" max="'+max+'" value="'+(parseInt(box.style.getPropertyValue('--'+k))||v)+'"></label>').join('')+'</div>'+
      '<div class="st-grid"><aside class="st-parts"><h3>Components</h3>'+Object.entries(types).map(([k,[n]])=>
        '<button draggable="true" data-add="'+k+'"><svg viewBox="-52 -40 104 82" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="4.5">'+StudioDrawing.symbol(k)+'</svg>'+n+'</button>').join('')+
        '<div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:6px">'+['VCC','3V3','IN','OUT'].map(lbl=>'<button type="button" data-qport="'+lbl+'" style="flex:1;padding:3px 4px;font-size:11px">+'+lbl+'</button>').join('')+'</div>'+
        '<small>Drag onto the grid or click, then place.</small></aside>'+
      '<section class="st-work"><svg data-st="canvas" role="group" aria-label="Circuit editor" tabindex="0"></svg><div class="st-help" data-st="help"></div></section>'+
      '<aside class="st-inspector" data-st="inspector"></aside></div>'+
      '<div data-st="issues" aria-live="polite"></div>'+
      '<section class="st-analysis"><div class="st-tools">'+button('scope','Scope','aria-expanded="true"')+
      button('dc','DC')+button('time','Transient')+button('ac','AC sweep')+button('sweep','Parameter sweep')+button('advanced','Measurements')+
      button('autoprobe','Auto-probe')+button('pin','Pin baseline')+button('csv','CSV ↓')+button('run','Run analysis')+'</div>'+
      '<div data-st="metrics" hidden></div><div data-st="analysis"><div class="st-tools" data-st="settings"></div><div data-st="channels"></div><div data-st="plot"></div></div></section>'+
      '<details class="st-notes"><summary>Controls and model limits</summary><p>Click a terminal then another terminal to wire. Click empty grid points for bends. Finish on a wire to create a junction. Crossings connect only at dots. Name junctions alike to connect them. Drag the background to pan. Esc cancels, R rotates, Delete removes. Values use SI base units. The generator uses offset ± amplitude. Step goes from offset to offset + amplitude. DC and AC bias use the DC field. AC drives one source with unit amplitude. Click the plot for cursor A or Shift-click for B.</p>'+
      '<p>Models use an ideal voltage amplifier, a saturating op amp, a room-temperature diode, a simplified Ebers–Moll NPN and a square-law NMOS. Optional capacitor ESR and ESL, inductor DCR, NMOS gate capacitance and amplifier dynamics use entered values. Thermal estimates are steady-state only. Currents and power use the main output branch. Limits cover DC and sampled time or parameter sweeps. A limit of zero disables it. Transients use adaptive backward Euler. CSV contains the displayed probes.</p></details>';
    svg=$('canvas');schFull(box);
    $('layer').onchange=e=>{s.layer=e.target.value;save();paint();};
    $('frame').onclick=()=>{s.frame=!s.frame;$('frame').setAttribute('aria-pressed',String(!!s.frame));save();paint();};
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
    box.querySelectorAll('[data-resize]').forEach(el=>el.oninput=()=>box.style.setProperty('--'+el.dataset.resize,el.value+'px'));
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
    for(const key of ['parts','inspect'])$(key).onclick=()=>{
      const off=box.classList.toggle('st-hide-'+key);$(key).setAttribute('aria-pressed',String(!off));
    };
    $('scope').onclick=()=>{if(!$('metrics').hidden){$('advanced').click();return;}$('analysis').hidden=!$('analysis').hidden;$('scope').setAttribute('aria-expanded',String(!$('analysis').hidden));};
    $('undo').onclick=()=>restore(history,redo);$('redo').onclick=()=>restore(redo,history);
    $('rotate').onclick=()=>{if(part())edit(()=>chosen().forEach(p=>p.rot=(p.rot+1)%4));};
    $('flip').onclick=()=>{if(part())edit(()=>chosen().forEach(p=>p.flip=!p.flip));};
    $('select').onclick=()=>{const on=!marquee;cancel();marquee=on;paint();};
    $('copy').onclick=copy;$('paste').onclick=paste;
    $('delete').onclick=remove;
    $('wire').onclick=()=>{const on=placement!=='wire'&&!pending;cancel();if(on)placement='wire';paint();};
    $('tidy').onclick=()=>edit(()=>{s.parts.forEach(p=>{p.x=Math.round(p.x/24)*24;p.y=Math.round(p.y/24)*24;});fit();});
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
      $('metrics').hidden=!open;$('analysis').hidden=open;
      $('advanced').setAttribute('aria-pressed',String(open));$('scope').setAttribute('aria-expanded',String(!open));
      if(open)StudioMetrics.render($('metrics'),s,m,save);
    };
    $('run').onclick=()=>{if(!$('metrics').hidden)$('advanced').click();refresh();};
    $('pin').onclick=()=>{baseline=baseline?null:{mode:s.mode,probes:s.probes.slice(),points:run.points};refresh();};
    $('csv').onclick=exportData;
    for(const key of ['time','dc','ac','sweep'])$(key).onclick=()=>{if(!$('metrics').hidden)$('advanced').click();s.mode=key;save();refresh();};
    box.querySelectorAll('[data-add]').forEach(el=>{
      el.onclick=()=>{cancel();placement=el.dataset.add;paint();};
      el.ondragstart=e=>e.dataTransfer.setData('text/plain',el.dataset.add);
    });
    bindCanvas();refresh();
  }
  function paint(){
    if(!group.has(selected))group.clear();
    StudioDrawing.draw(svg,s,m,run,selected,pending,probe,view,group);
    StudioBench.overlay(svg,s,m,run);
    $('key').textContent=({all:'Wire color = DC voltage · badges show V, I & P',volts:'Wire color + badges show DC voltage to ground',amps:'Arrows show conventional DC current',watts:'Negative = supplied · regulator shows loss',thermal:'Ambient + DC heat × θ · enter θ in Model',limits:'Highest DC usage · amber ≥80% · red >100%',alerts:'DC and sampled limit violations'})[s.layer]||'';
    $('select').setAttribute('aria-pressed',String(marquee));
    $('paste').disabled=!clipboard;$('copy').disabled=$('flip').disabled=!part();
    const info=marquee?'Drag around parts to select a group':pending?'From '+pending+' · click a pin, wire or bend point':probe!=null?'CH'+(probe+1)+' · select a wire or pin':placement==='wire'?'Select the first pin or wire':placement?'Place '+types[placement][0]:group.size>1?group.size+' selected · drag, copy or delete':'Shift-select · Click pins to wire · Scroll to zoom';
    $('help').textContent=info+(pending||placement||probe!=null?' · Esc cancels':'');
    $('wire').setAttribute('aria-pressed',String(placement==='wire'||!!pending));
    box.querySelectorAll('[data-add]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.add===placement)));
    $('delete').disabled=!selected;$('rotate').disabled=!part();
    $('saved').textContent=notice||'Saved locally';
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
  function bindCanvas(){
    const point=e=>{const t=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());return [t.x,t.y];};
    svg.ondragover=e=>e.preventDefault();
    svg.ondrop=e=>{
      e.preventDefault();const type=e.dataTransfer.getData('text/plain');
      if(!Object.hasOwn(types,type))return;
      cancel();edit(()=>selected=add(type,...point(e)));
    };
    svg.onwheel=e=>{e.preventDefault();zoom(e.deltaY<0?.88:1.14,point(e));};
    svg.onpointerdown=e=>{
      if(e.button!==0)return;
      const item=e.target.closest('[data-part],[data-wire],[data-pin]');
      const data=item?.dataset||{};
      const p=s.parts.find(o=>o.id===data.part);
      drag={multi:e.shiftKey,rect:marquee||(e.shiftKey&&!p&&!data.pin),x:e.clientX,y:e.clientY,at:point(e),view:view.slice(),pin:data.pin,wire:data.wire,part:data.part,origin:p?[p.x,p.y]:null};
      svg.focus({preventScroll:true});svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      if(!drag||!e.buttons)return;
      const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
      if(Math.hypot(dx,dy)<4&&!drag.moved)return;
      drag.moved=true;
      const scale=svg.getScreenCTM().a;
      if(drag.rect){
        const [x,y]=point(e),[u,v]=drag.at;
        svg.querySelector('.selection')?.remove();
        svg.insertAdjacentHTML('beforeend','<rect class="selection" x="'+Math.min(x,u)+'" y="'+Math.min(y,v)+'" width="'+Math.abs(x-u)+'" height="'+Math.abs(y-v)+'" fill="#38dac429" stroke="#44ddca" stroke-dasharray="6 4"/>');
      }else if(drag.part&&!pending&&!placement&&probe==null){
        if(!drag.start){
          if(!group.has(drag.part))choose([drag.part]);
          selected=drag.part;drag.start=chosen().map(p=>[p,p.x,p.y]);
        }
        for(const [p,x,y] of drag.start){p.x=snap(x+dx/scale);p.y=snap(y+dy/scale);}
        m=connect(s);paint();
      }else if(!drag.pin){
        view=[drag.view[0]-dx/scale,drag.view[1]-dy/scale,...drag.view.slice(2)];svg.setAttribute('viewBox',view.join(' '));
      }
    };
    function drop(e){
      if(!drag)return;
      const d=drag;drag=null;
      if(d.rect){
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
    box.onkeydown=e=>{
      if(e.key==='Escape'){cancel();box.classList.remove('sch-full');paint();return;}
      if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return;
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
        else if(k==='g'){cancel();placement='G';paint();}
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
      const at=path.slice(1).map((end,i)=>d.at.map((n,k)=>clamp(n,Math.min(end[k],path[i][k]),Math.max(end[k],path[i][k]))))
        .sort((a,b)=>Math.hypot(a[0]-d.at[0],a[1]-d.at[1])-Math.hypot(b[0]-d.at[0],b[1]-d.at[1]))[0];
      edit(()=>{
        selected=add('J',...at);const pin=selected+'.a';
        s.wires.splice(+d.wire,1);join(a,pin);join(pin,b);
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
    group.clear();selected=d.part||(d.wire!=null?'@'+d.wire:null);refresh();
  }
  const partPresets={
    D:[
      ['1N4148','1N4148 (Fast Si, 0.7V)',{pkg:'1N4148 SOD-123',v:1e-9,maxV:75,maxA:.2,limit:.3,theta:350,tmax:150}],
      ['1N5819','1N5819 (Schottky, 0.35V)',{pkg:'1N5819 DO-41',v:1e-5,maxV:40,maxA:1,limit:1,theta:80,tmax:125}],
      ['1N4007','1N4007 (Rectifier, 1kV 1A)',{pkg:'1N4007 DO-41',v:5e-9,maxV:1000,maxA:1,limit:1.5,theta:50,tmax:150}],
      ['LED_R','Red LED (Vf ≈ 1.8V, 20mA)',{pkg:'0603 Red LED',v:1e-18,maxV:5,maxA:.025,limit:.06,theta:400,tmax:100}]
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
      ['OPA2134','OPA2134 (8MHz, 20V/µs, Audio)',{pkg:'OPA2134 SOIC-8',v:1e6,sat:13.5,gbw:8e6,slew:20e6,vos:.5e-3,en:8e-9,rail:15}],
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
      const wire=selected&&s.wires[+selected.slice(1)];
      panel.innerHTML='<h3>Inspector</h3>'+(wire?'<p>'+wire.join(' → ')+'</p><b>'+esc(m.names[wire[0]])+'</b><p>Choose Wire and click this segment to insert a branch.</p>':'<p>Select a part to change its value or set ratings. Click a channel below to probe a net.</p>');return;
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
        html+='<label style="margin-top:4px">Live Tune (<span data-st="tunemult">1.00×</span>)'+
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
      if(p.t==='M')number('vt','Threshold · V',0);
      if(p.t==='O')number('sat','Output swing · ±V',.001);
      const dc=run?.bias;
      if(dc){
        const v=dc.d[p.id][0],i=dc.i[p.id][0];
        html+='<div class="st-readout"><small>DC operating point</small>'+[['Voltage',v,'V'],['Current',i,'A'],[p.t==='U'?'Output power':'Power',p.t==='U'?-v*i:v*i,'W']].map(([k,x,u])=>'<div>'+k+'<strong>'+schFmt(x,u)+'</strong></div>').join('')+'</div>';
      }
      html+=StudioBench.details(p,s,m,dc);
      html+='<details data-model '+(box.dataset.model==='1'?'open':'')+'><summary>Model &amp; package</summary>'+textField('pkg','Package / part',p.pkg||'');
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
      const role=({M:['Drain','Source','Gate'],Q:['Collector','Emitter','Base'],O:['Output','','+ input','− input'],E:['Output','','Input'],U:['Output','','Input']})[p.t]?.[['a','b','ctrl','neg'].indexOf(k)]||k.toUpperCase();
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
    for(const k of ['pkg','dielectric'])if($(k))$(k).onchange=e=>edit(()=>p[k]=e.target.value.trim());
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
      html+=pick('phase','Display',[['mag','Magnitude'],['angle','Phase']],s.phase?'angle':'mag');
    }
    if(s.mode==='sweep'){
      html+=pick('sweep','Sweep component',[['','Choose part'],...items],s.sweep);
      n('lo','From · SI',-1e12,1e12);n('hi','To · SI',-1e12,1e12);
    }
    if(['sweep','ac'].includes(s.mode))n('points','Samples',3,1001);
    if(s.mode!=='dc'){
      const mathOpts=[['off','Off'],['diff','CH1 − CH2'],['power','CH1 × CH2 (Power)']];
      if(s.mode==='time')mathOpts.push(['fft','CH1 FFT / THD']);
      if(s.mode==='time'||s.mode==='sweep')mathOpts.push(['xy','XY Plot (CH1 vs CH2)']);
      html+=pick('math','Math',mathOpts,s.math||'off');
    }
    if(s.mode==='time'||s.mode==='ac'){
      const steppable=m.parts.filter(p=>'RCLVI'.includes(p.t)&&Number.isFinite(p.v)&&p.v!==0);
      const validStep=steppable.some(p=>p.id===s.stepPart)?s.stepPart:'';
      html+=pick('stepPart','.step part',[['','Off'],...steppable.map(p=>[p.id,p.id+' ('+schFmt(p.v,types[p.t][1])+')'])],validStep);
      if(validStep)html+=pick('stepSpan','.step values',[['3','0.5× · 1× · 2×'],['5','0.5× · 0.75× · 1× · 1.5× · 2×'],['dec','0.1× · 1× · 10×']],s.stepSpan||'3');
    }
    $('settings').innerHTML=html;
    if($('points'))$('points').step='1';
    keys.forEach(k=>numberChange(k,s));
    for(const key of ['trigger','active','drive','phase','sweep','math','stepPart','stepSpan'])if($(key))$(key).onchange=e=>{
      const v=e.target.value;
      edit(()=>{
        s[key]=key==='phase'?v==='angle':key==='active'?+v:v;
        if(key==='sweep'&&v){
          const x=m.parts.find(p=>p.id===v).v;
          s.lo=x>0?x/10:x*2;s.hi=x>0?x*2:1;
        }
      });
    };
    for(const mode of ['dc','time','ac','sweep'])$(mode).setAttribute('aria-pressed',String(s.mode===mode));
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
    const rows=[[ac?'Hz':s.mode==='time'?'s':s.mode==='dc'?'DC':s.sweep,...cols],...run.points.map(p=>[p.x,...p.values.flatMap(v=>v?ac?v:[v[0]]:[])])];
    downloadText('studio-'+s.mode+'.csv',rows.map(r=>r.map(v=>csvField(String(v))).join(',')).join('\n'));
  }
  function refresh(){
    if(selected&&!selected.startsWith('@')&&!part())selected=null;
    m=connect(s);run=null;
    if(!m.faults.length){
      try{run=StudioMath.calculate(s,m);}
      catch(e){m.faults.push({text:e.message});}
    }
    $('undo').disabled=!history.length;$('redo').disabled=!redo.length;
    $('pin').textContent=baseline?'Clear baseline':'Pin baseline';
    $('pin').disabled=!baseline&&(!run||s.mode==='dc');
    $('csv').disabled=!run||!s.probes.some(Boolean);
    inspector();settings();paint();
    if(!$('metrics').hidden)StudioMetrics.render($('metrics'),s,m,save);
    StudioTargets.render($('design'),s,m,{edit,activate,save,run,focus:id=>{choose([id]);inspector();paint();},refresh});
    const errors=m.faults.concat(run?.issues||[]);
    const rev=StudioBench.review(s,m,run,null,null);
    const revPass=rev.filter(r=>r.status==='Pass').length,revWarn=rev.filter(r=>r.status==='Fail'||r.status==='Review').length;
    $('issues').innerHTML=errors.length?errors.map((e,i)=>'<button data-issue="'+i+'">'+esc(e.text)+'</button>').join(''):
      '<span>✓ Connected</span> · '+m.parts.length+' components · '+Object.keys(m.nets).length+' nets · '+
      m.parts.filter(p=>p.maxA||p.maxV||p.limit).length+'/'+m.parts.length+' rated · '+
      revPass+' checks passed'+(revWarn?' · '+revWarn+' review':'')+
      ' <button type="button" data-qtab="review" style="margin-left:8px;padding:2px 7px;font-size:11px">Review</button>'+
      ' <button type="button" data-qtab="pcb" style="padding:2px 7px;font-size:11px">PCB Handoff</button>'+
      ' <button type="button" data-qtab="export" style="padding:2px 7px;font-size:11px">Export</button>';
    box.querySelectorAll('[data-qtab]').forEach(el=>el.onclick=()=>box.querySelector('[data-d="'+el.dataset.qtab+'"]')?.click());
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
  return {render,importLab,openProject,projects};
})();
