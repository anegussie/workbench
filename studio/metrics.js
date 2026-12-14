// Extra measurements are run on a copy so test currents, opened loops and
// temporary sources cannot leak back into the project or its scope baseline.
const StudioMetrics=(()=>{
  const {connect,clone,colors}=StudioParts;
  const modes={step:'Step response',load:'Load transient',line:'Line transient',fft:'FFT & distortion',z:'Impedance',loop:'Loop gain',noise:'Noise',family:'AC comparison'};
  const db=x=>20*Math.log10(Math.max(1e-15,x));
  function spectrum(points){
    const n=1024,t=points.at(-1).x,re=[],im=Array(n).fill(0);
    let j=1;
    for(let i=0;i<n;i++){
      const x=i*t/n;
      while(points[j].x<x)j++;
      const a=points[j-1],b=points[j];
      re.push(a.y+(b.y-a.y)*(x-a.x)/(b.x-a.x));
    }
    const mean=re.reduce((a,b)=>a+b,0)/n;
    for(let i=0;i<n;i++)re[i]=(re[i]-mean)*(.5-.5*Math.cos(2*Math.PI*i/n));
    dspFftRadix2(re,im);
    const maxDt=Math.max(...points.slice(1).map((p,i)=>p.x-points[i].x));
    const bins=re.slice(0,Math.min(n/2,Math.floor(t/(2*maxDt)))).map((x,k)=>Math.hypot(x,im[k])*4/n);
    const k=bins.indexOf(Math.max(...bins.slice(1)));
    if(k<1||bins[k]<1e-12)throw Error('No resolved AC signal. Choose a driven node.');
    const energy=i=>bins[i-1]**2+bins[i]**2+bins[i+1]**2;
    let thd=null;
    if(k>=4&&k*10+1<bins.length&&Math.abs(bins[k+1]-bins[k-1])<.1*bins[k]){
      let sum=0;
      for(let i=2;i<=10;i++)sum+=energy(i*k);
      thd=100*Math.sqrt(sum/energy(k));
    }
    return {bins,k,t,thd};
  }
  function response(points,final){
    const start=points[0].y,delta=final-start;
    const result={start,final,min:Math.min(...points.map(p=>p.y)),max:Math.max(...points.map(p=>p.y))};
    if(Math.abs(delta)<1e-12)return result;
    const normal=points.map(p=>(p.y-start)/delta);
    const crossing=k=>points[normal.findIndex(x=>x>=k)]?.x;
    const last=normal.findLastIndex(x=>Math.abs(1-x)>.02);
    return {...result,rise:crossing(.9)-crossing(.1),settle:points[last+1]?.x,over:100*Math.max(0,Math.max(...normal)-1)};
  }
  function analyze(s,mode,{node,part,lo,hi,count,step}){
    const m=connect(s);
    if(m.faults.length)throw Error(m.faults[0].text);
    if(!node||!m.nets[node])throw Error('Choose a node.');
    const pin=m.groups.get(node)[0],p=m.parts.find(q=>q.id===part);
    const graphs=[],graph=(unit,x,lines,log=true)=>graphs.push({unit,x,lines,log});
    const stats=[];
    const add=(k,v)=>stats.push([k,v]);
    const msg=(note)=>({graphs,stats,note});
    if(['step','load','line','fft'].includes(mode)){
      if(!(hi>0&&hi<=1e8))throw Error('Enter a positive time window.');
      const test={...s,duration:hi,mode:'time',probes:['v:'+pin]};
      if(mode!=='fft'){
        if(!Number.isFinite(step)||!step)throw Error('Enter a nonzero step.');
        for(const q of m.parts)if('VI'.includes(q.t))q.shape='DC';
        if(mode==='load')m.parts.push({id:'Itest',t:'I',a:node,b:'0',v:0,shape:'Step',offset:0,amp:step});
        else{
          if(!p||!'VI'.includes(p.t))throw Error('Select a source.');
          Object.assign(p,{shape:'Step',offset:mode==='line'?p.v:0,amp:step});
        }
      }
      const points=StudioMath.calculate(test,m).points.map(q=>({x:q.x,y:q.values[0][0]}));
      if(mode==='fft'){
        const {bins,k,t,thd}=spectrum(points);
        add('Dominant',schFmt(k/t,'Hz'));add('Amplitude',schFmt(bins[k],'Vpk'));
        add('THD · H2–10',thd==null?'Unresolved':icFmt(thd)+'%');
        graph('dBV peak',bins.slice(1).map((_,i)=>(i+1)/t),[[node,bins.slice(1).map(db)]],false);
        return msg('Hann window · interpolated samples. Assumes the largest tone is fundamental. Use ≥4 whole cycles and resolve ten harmonics for approximate THD.');
      }
      const final=StudioMath.solve(m,q=>q.shape==='Step'?q.offset+q.amp:q.v).v[node][0];
      const r=response(points,final);
      add('Initial → DC final',schFmt(r.start,'V')+' → '+schFmt(final,'V'));add('Range',schFmt(r.min,'V')+' … '+schFmt(r.max,'V'));
      add('10–90%',schFmt(r.rise,'s'));add('Overshoot',r.over==null?'—':icFmt(r.over)+'%');
      add('2% settling',r.settle==null?'Unresolved':schFmt(r.settle,'s'));
      graph('V',points.map(p=>p.x),[[node,points.map(p=>p.y)]],false);
      return msg('Other generators held at DC. Settling is checked through the end of this window against the new DC solution.');
    }
    if(!(hi>lo&&lo>0&&hi<=1e18))throw Error('Choose increasing positive frequencies.');
    const x=Array.from({length:count},(_,i)=>lo*(hi/lo)**(i/(count-1)));
    const bias=StudioMath.solve(m,p=>p.v),models=StudioMath.models(m,bias);
    const solve=(f,ctx={},drive='')=>schSolve({...m,drive},f,0,null,1,{models,...ctx});
    if(mode==='z'){
      if(p?.t!=='V')throw Error('Choose an input voltage source.');
      const zin=x.map(f=>1/Math.hypot(...solve(f,{},p.id).i[p.id]));
      const zout=x.map(f=>Math.hypot(...solve(f,{inject:[node,'0']}).v[node]));
      if(!zin.every(Number.isFinite))throw Error('Input current is zero. Check the selected port.');
      add('Input at start',schFmt(zin[0],'Ω'));add('Output at start',schFmt(zout[0],'Ω'));
      graph('Ω',x,[['In · '+p.id,zin],['Out · '+node,zout]]);
      return msg('Input uses 1 V excitation. Output uses 1 A injection with independent AC drives zeroed. Loads remain connected.');
    }
    if(mode==='family'){
      if(!p||!'RCL'.includes(p.t)||!p.v||!(step>0&&step<100))throw Error('Choose a positive passive and variation between 0 and 100%.');
      if(!m.parts.some(o=>o.id===s.drive&&'VI'.includes(o.t)))throw Error('Select an AC drive in AC sweep.');
      const base=p.v,lines=[];
      for(const factor of [1-step/100,1,1+step/100]){
        p.v=base*factor;
        const ctx={models:StudioMath.models(m,StudioMath.solve(m,q=>q.v))};
        const y=x.map(f=>Math.hypot(...solve(f,ctx,s.drive).v[node]));
        lines.push([schFmt(p.v,StudioParts.types[p.t][1]),y]);
      }
      graph(s.drive[0]==='V'?'V/V':'Ω',x,lines);
      add('Largest sampled response',icFmt(Math.max(...lines.flatMap(r=>r[1]))));
      return msg('Unit excitation on '+s.drive+'. Three separate AC solves about their own DC operating points.');
    }
    if(mode==='noise'){
      const sources=m.parts.filter(o=>o.t==='R'&&o.v>0||o.t==='O'&&o.en);
      if(!sources.length)throw Error('Add a resistor or specify an op amp noise density.');
      if(sources.length*count*m.parts.length**3>6e7)throw Error('Reduce the sample count or circuit size for noise analysis.');
      const y=x.map(f=>{
        let sum=0;
        for(const q of sources){
          const r=q.t==='R';
          const density=r?4*1.380649e-23*((s.ambient??25)+273.15)/q.v:q.en**2;
          const op=solve(f,r?{inject:[q.a,q.b]}:{noise:q.id});
          sum+=density*Math.hypot(...op.v[node])**2;
        }
        return Math.sqrt(sum);
      });
      let area=0;
      for(let i=1;i<x.length;i++)area+=(x[i]-x[i-1])*(y[i]**2+y[i-1]**2)/2;
      add('Integrated RMS',schFmt(Math.sqrt(area),'V'));add('Noise sources',sources.length);
      graph('V/√Hz',x,[[node,y]]);
      return msg('Uncorrelated resistor thermal noise at ambient and specified white op amp voltage noise. Other devices and flicker noise excluded.');
    }
    if(p?.t!=='O'||!p.gbw)throw Error('Choose a feedback op amp and enter gain bandwidth under Model & package.');
    const mag=[],phase=[];
    for(const f of x){
      const op=solve(f,{loop:p.id});
      const [a,b]=op.v[p.neg].map((v,i)=>v-op.v[p.ctrl][i]);
      const z=f*p.v/p.gbw;
      mag.push(db(models[p.id].gain*Math.hypot(a,b)/Math.hypot(1,z)));
      let angle=(Math.atan2(b,a)-Math.atan(z))*180/Math.PI;
      if(phase.length){
        while(angle-phase.at(-1)>180)angle-=360;
        while(angle-phase.at(-1)<-180)angle+=360;
      }
      phase.push(angle);
    }
    if(mag[0]<=-299||Math.abs(phase[0])>=90)throw Error('No low-frequency negative feedback detected. Check connections or lower the start frequency.');
    function crossing(y,level,z){
      for(let i=1;i<x.length;i++)if(y[i-1]>=level&&y[i]<level){
        const t=(level-y[i-1])/(y[i]-y[i-1]);
        return [z[i-1]+t*(z[i]-z[i-1]),x[i-1]*(x[i]/x[i-1])**t];
      }
    }
    const pm=crossing(mag,0,phase),gm=crossing(phase,-180,mag);
    add('Unity gain',pm?schFmt(pm[1],'Hz'):'Outside band');
    add('Phase margin',pm?icFmt(180+pm[0])+'°':'Unresolved');
    add('Gain margin',gm?icFmt(-gm[0])+' dB':'No −180° crossing');
    graph('dB',x,[[part,mag]]);graph('degrees',x,[[part,phase]]);
    return msg('Single feedback loop only. Opens the ideal amplifier output at DC bias and probes its return ratio. First downward crossings only. The amplifier model has one pole.');
  }
  function plot(g){
    const {unit,x,lines,log}=g;
    const ys=lines.flatMap(l=>l[1]),low=Math.min(...ys),high=Math.max(...ys);
    const ax=log||unit==='dBV peak'?'Hz':'s';
    const X=v=>98+760*(log?Math.log(v/x[0])/Math.log(x.at(-1)/x[0]):(v-x[0])/(x.at(-1)-x[0]));
    const Y=v=>159-139*(v-low)/(high-low||1);
    let svg='<svg viewBox="0 0 900 202" role="img" aria-label="'+unit+'">';
    const label=(x,y,v)=>'<text x="'+x+'" y="'+y+'" fill="#b5c5d4" font-size="14" text-anchor="end">'+v+'</text>';
    for(let j=0;j<=4;j++){
      const y=159-139*j/4,a=x[Math.round(j*(x.length-1)/4)];
      svg+='<path d="M98 '+y+'H858M'+X(a)+' 20V159" stroke="#26394b"/>'+
        label(88,y+5,schFmt(low+j*(high-low)/4,unit))+label(X(a)+26,188,schFmt(a,ax));
    }
    lines.forEach(([,values],j)=>{
      svg+='<polyline stroke="'+colors[j]+'" stroke-width="2" fill="none" points="'+values.map((v,i)=>X(x[i]).toFixed(2)+','+Y(v).toFixed(2)).join(' ')+'"/>';
    });
    return '<div class="sd-line">'+lines.map(([n],i)=>'<b style="color:'+colors[i]+'">'+esc(n)+'</b>').join('')+'</div>'+svg+'</svg>';
  }
  function render(box,s,m,save){
    const mode=s.metric||'step',time=['step','line','load','fft'].includes(mode);
    const pick=(key,title,options,value)=>'<label>'+title+'<select data-m="'+key+'">'+options.map(([k,n])=>icOption(k,n,value)).join('')+'</select></label>';
    const field=(k,t,v)=>'<label>'+t+'<input data-m="'+k+'" value="'+v+'"></label>';
    const q=k=>box.querySelector('[data-m="'+k+'"]');
    const ids=m.parts.filter(p=>({family:'RCL',loop:'O',z:'V',step:'VI',line:'V'}[mode]||'').includes(p.t));
    const nodes=Object.keys(m.nets).filter(n=>n!=='0');
    const config=s.measurements?.[mode]||{};
    const node=config.node||m.names[s.probes[1]?.slice(2)]||nodes.at(-1);
    box.innerHTML='<div class="sd-row">'+pick('mode','Measurement',Object.entries(modes),mode)+
      (mode==='loop'?'':pick('node','Output net',nodes.map(n=>[n,n]),node))+
      (['step','line','z','family','loop'].includes(mode)?pick('part',mode==='z'?'Input source':'Component',ids.map(p=>[p.id,p.id]),config.part):'')+
      (time?field('hi','Window · s',config.hi||s.duration):field('lo','Start · Hz',config.lo||s.start)+field('hi','End · Hz',config.hi||(mode==='loop'?1e8:s.end))+field('count','Samples',config.count||121))+
      (['load','step','family','line'].includes(mode)?field('step',({load:'Added load · A',family:'Variation · ±%',line:'Line change · V',step:'Step from 0 · V or A'})[mode],config.step??({load:.01,family:10,line:.1,step:1})[mode]):'')+
      '<button data-m="run">Measure</button></div><div data-m="out" aria-live="polite"></div>';
    q('mode').onchange=e=>{s.metric=e.target.value;save();render(box,s,m,save);};
    const out=q('out');
    for(const el of box.querySelectorAll('input,select'))el.oninput=()=>out.replaceChildren();
    q('run').onclick=()=>{
      try{
        const num=k=>StudioDesign.parse(q(k)?.value);
        const params={node:q('node')?.value||nodes[0],part:q('part')?.value,hi:num('hi')};
        if(!time){
          params.lo=num('lo');params.count=num('count');
          if(!Number.isInteger(params.count)||params.count<5||params.count>501)throw Error('Choose 5 to 501 samples.');
        }
        if(q('step'))params.step=num('step');
        const r=analyze(s,mode,params);
        s.measurements??={};s.measurements[mode]=params;save();
        out.innerHTML='<div class="sd-line">'+r.stats.map(([n,v])=>'<span>'+n+' <b class="sd-ok">'+esc(v)+'</b></span>').join('')+'</div><small>'+esc(r.note)+'</small>'+r.graphs.map(plot).join('');
      }catch(e){out.textContent=e.message;}
    };
  }
  return {render,analyze,spectrum,response};
})();
