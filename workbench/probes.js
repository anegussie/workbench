// A probe reads outputs of the same pass as the sandbox. Time is relative to
// the selected record. Index zero after a CIC follows the first R inputs.
const DspProbes=(()=>{
  const picks=new Map();
  const kind=stage=>stage?.kind||'input';
  const task={input:'sandbox',cic:'multirate',fir:'fir',iir:'iir',resamp:'resamp'};
  function open(id){
    picks.set(dspActiveProjId,{id,time:0});
    dspState.sandbox.target='chain';
    dspSaveStorage();
    dspGo('sandbox');
  }
  function buttons(plan,rate){
    return '<div class="probe-route" role="group" aria-label="Signal probes">'+[null,...plan.stages].map(stage=>
      '<button type="button" data-probe="'+kind(stage)+'" aria-pressed="false">'+
      (stage?stage.kind.toUpperCase():'Input')+'<small>'+icFmt(stage?.fsOut??rate)+' Hz</small></button>').join('<span aria-hidden="true">→</span>')+'</div>';
  }
  function route(host,plan){
    host.innerHTML='<small>Probe a stage in the signal sandbox</small>'+buttons(plan,plan.stages[0]?.fsIn??plan.fsOut);
    host.querySelectorAll('button').forEach(b=>{
      b.disabled=!!plan.resampleError;
      b.onclick=()=>open(b.dataset.probe);
    });
  }
  const drawable=id=>['fir','iir','cic'].includes(id);
  let linked=null;
  function schematic(box,s,topo){
    if(!drawable(topo))return;
    const host=document.createElement('section');
    host.className='ic-box';
    host.id='dspProbe';
    box.append(host);
    const target=box.dataset.probeTarget||topo;
    const render=()=>{
      try{
        const probes=[], settings={...s,sandbox:{...s.sandbox,target}};
        const capture=dspCaptureSelection(dspCaptureFiles.get(dspActiveProjId),settings);
        const ev=dspRunSandbox(settings,capture,probes);
        const selected=probes.find(p=>p.stage?.kind===topo);
        if(!selected)throw Error('This block is disabled in the selected pipeline.');
        mount(host,ev,probes,topo);
        const note=document.createElement('p');
        note.textContent=(target===topo?'Standalone block':'Sandbox · '+target)+' · '+icFmt(selected.stage.fsIn)+' Hz stage input';
        host.prepend(note);
      }catch(error){host.textContent=error.message;}
    };
    if(box.dataset.probeTarget)render();
    else{
      const button=document.createElement('button');
      button.textContent='Probe '+topo.toUpperCase()+' waveform and spectrum';
      button.onclick=()=>{box.dataset.probeTarget=topo;render();};
      host.append(button);
    }
  }
  function takeLink(){
    const value=linked;
    linked=null;
    return value;
  }
  function mount(host,ev,probes,topo){
    const {plan,settings:s,overflows}=ev, quant=s.sandbox.quant;
    const project=dspActiveProjId, pick=picks.get(project)||{time:0};
    let offset=0;
    probes.forEach(p=>{
      p.fs=p.stage?.fsOut??ev.fsIn;
      if(p.stage?.kind==='cic') offset+=(p.stage.r-1)/p.stage.fsIn;
      p.offset=offset;
    });
    host.innerHTML='<h4>Signal probes</h4>'+buttons(plan,ev.fsIn)+
      overflows.map((row,i)=>'<button type="button" class="probe-error" data-overflow="'+i+'">First overflow in '+
        esc(row.stage)+' at sample '+row.index+' →</button>').join('')+
      '<div class="probe-detail"></div>';
    const detail=host.querySelector('.probe-detail');
    function select(p,index){
      const {stage,values,fixed,fs,offset}=p;
      const id=pick.id=kind(stage);
      picks.set(project,pick);
      host.querySelectorAll('[data-probe]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.probe===id)));
      const last=values.length-1;
      if(topo&&id!==topo&&drawable(id)){
        const box=ui('dspCustom');
        box.dataset.topo=id;
        if(index!=null)pick.time=offset+index/fs;
        renderDspSchematics(box,dspState);
        return;
      }
      if(last<0){host.dataset.probeInfo='';detail.textContent='No output samples. Use a longer input record.';return;}
      const at=Math.min(last,Math.max(0,index??Math.round((pick.time-offset)*fs)));
      detail.innerHTML='<div class="ic-actions"><b>'+esc(stage?.name||'Input')+'</b> · '+values.length+' samples'+
        (stage?' <button type="button" data-probe-edit>Edit stage</button>':'')+
        (!topo&&drawable(id)?' <button type="button" data-probe-schematic>View schematic</button>':'')+'</div>'+
        '<label>Sample <input type="number" min="0" max="'+last+'" step="1" aria-label="Probe sample" value="'+at+'"></label>'+
        '<input type="range" min="0" max="'+last+'" step="1" aria-label="Probe cursor" value="'+at+'">'+
        '<p data-readout></p><div data-trace></div><div data-spectrum></div>';
      if(stage) detail.querySelector('[data-probe-edit]').onclick=()=>dspGo(task[id]);
      if(!topo&&drawable(id))detail.querySelector('[data-probe-schematic]').onclick=()=>{
        linked={topo:id,probeTarget:s.sandbox.target};
        dspGo('schematics');
        ui('dspProbe')?.scrollIntoView({block:'nearest'});
      };
      const [number,slider]=detail.querySelectorAll('input');
      const trace=detail.querySelector('[data-trace]'), spectrum=detail.querySelector('[data-spectrum]');
      let prev=-1;
      function draw(i){
        i=Math.min(last,Math.max(0,Math.round(i)||0));
        pick.time=offset+i/fs;
        number.value=slider.value=i;
        const delta=(fixed[i]-values[i])*2**(s.bitsIn-1);
        const info=icFmt(1000*pick.time)+' ms · Float '+values[i].toPrecision(5)+
          (quant?' · Fixed '+fixed[i].toPrecision(5)+' · Error '+icFmt(delta)+' LSB':' · Floating point only');
        detail.querySelector('[data-readout]').textContent=info;
        host.dataset.probeInfo=info;
        const n=Math.min(161,last+1), start=Math.max(0,Math.min(i-80,last+1-n)), end=start+n;
        let peak=1;
        for(let j=start;j<end;j++) peak=Math.max(peak,Math.abs(values[j]),Math.abs(fixed[j]));
        const x=j=>8+484*(j-start)/Math.max(1,n-1);
        const line=(arr,color)=>'<polyline fill="none" stroke="'+color+'" stroke-width="1.6" points="'+
          Array.from(arr.subarray(start,end),(v,k)=>x(start+k).toFixed(2)+','+(63-54*v/peak).toFixed(2)).join(' ')+'"/>';
        trace.innerHTML='<svg viewBox="0 0 500 126" role="img" aria-label="Stage waveform and sample cursor">'+
          '<path d="M8 63H492" stroke="var(--border)"/>'+line(values,'var(--cyan)')+(quant?line(fixed,'#e7a241'):'')+
          '<path d="M'+x(i)+' 4V122" stroke="var(--text)" stroke-dasharray="4 2"/>'+
          '<circle cx="'+x(i)+'" cy="'+(63-54*fixed[i]/peak)+'" r="3" fill="var(--text)"/></svg>'+
          '<small>Samples '+start+'–'+(end-1)+' · <span style="color:var(--cyan)">Float</span>'+
          (quant?' / <span style="color:#e7a241">Fixed</span>':'')+' · ±'+icFmt(peak)+'</small>';
        trace.querySelector('svg').onclick=e=>{
          const svg=e.currentTarget, point=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse());
          draw(start+(point.x-8)*(n-1)/484);
        };
        // Center the FFT record on the cursor, clamping at the capture boundaries.
        const length=Math.min(last+1,Math.max(16,Math.min(65536,Math.round(s.fft.n)||2048)));
        const first=Math.min(last+1-length,Math.max(0,i-Math.floor(length/2)));
        if(first===prev)return;
        prev=first;
        const {spec,analysis}=dspMeasureSpectrum(fixed.subarray(first,first+length),fs,s.fft,s.fir.beta);
        spectrum.innerHTML=analysis?'<p>'+(quant?'Fixed':'Float')+' spectrum · samples '+first+'–'+(first+length-1)+
          ' · Δf '+icFmt(analysis.binHz)+' Hz</p>'+dspMagSvg(dspDisplaySpectrum(spec),null,fs,null,'dBFS'):
          '<p>Spectrum needs 16 stage samples.</p>';
      }
      number.onchange=()=>draw(number.valueAsNumber);
      slider.oninput=()=>draw(slider.valueAsNumber);
      draw(at);
    }
    host.querySelectorAll('[data-probe]').forEach((b,i)=>b.onclick=()=>select(probes[i]));
    host.querySelectorAll('[data-overflow]').forEach((b,i)=>b.onclick=()=>{
      const event=overflows[i];
      const p=probes.find(p=>(p.stage?.name||'Input')===event.stage);
      if(p)select(p,event.index);
    });
    const selected=probes.find(p=>kind(p.stage)===(topo||pick.id));
    if(selected)select(selected);
    else detail.textContent='Select a signal to inspect samples and spectrum.';
  }
  return {open,route,mount,schematic,takeLink};
})();
