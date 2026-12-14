// Specification checks always use the connected circuit, including edited loads.
const StudioDesign=(()=>{
  const {project,create,clone,connect,example}=StudioParts;
  const parse=text=>{
    const m=String(text).trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:[Ee][+-]?\d+)?)\s*(meg|[fpnuµμmkKMG]?)\s*(?:Hz|Ω|V|A|F|W|H|s|ohm)?$/);
    return m?Number(m[1])*({'':1,f:1e-15,p:1e-12,n:1e-9,u:1e-6,'µ':1e-6,'μ':1e-6,m:.001,k:1e3,K:1e3,M:1e6,meg:1e6,G:1e9})[m[2]]:NaN;
  };
  const series=[10,11,12,13,15,16,18,20,22,24,27,30,33,36,39,43,47,51,56,62,68,75,82,91];
  function nearby(v,n=1){
    const d=10**(Math.floor(Math.log10(v))-1);
    const list=[.1,1,10].flatMap(mult=>series.map(x=>+(x*mult*d).toPrecision(8)));
    const i=list.reduce((j,x,k)=>Math.abs(x-v)<Math.abs(list[j]-v)?k:j,0);
    return list.slice(i-n,i+n+1);
  }
  const snap=x=>nearby(x,0)[0];
  const units={voltage:'V',current:'A',power:'W',gain:'V/V',cutoff:'Hz'};
  const generators={
    rc:['RC low-pass','Cutoff · Hz','1600','Capacitance · F','100n'],
    divider:['Voltage divider','Supply · V','3.3','Output · V','1.2','Divider current · A','100u'],
    led:['LED ballast','Supply · V','5','Forward drop · V','2','Current · A','10m'],
    active:['Buffered low-pass','Cutoff · Hz','10k','Capacitance · F','1n','Voltage gain','2'],
    amp:['Non-inverting amplifier','Gain','5','Lower resistor · Ω','10k'],
    sense:['Current sensor','Input · A','2','Shunt drop · V','50m','Output · V','2.5'],
    mos:['NMOS switch','Load supply · V','5','Load · A','100m','Gate high · V','3.3'],
    adc:['ADC input RC','Acquisition · s','1u','Sample cap · F','25p','Resolution · bits','12'],
    ldo:['LDO output network','Output · V','3.3','Load step · A','.2','Hold-up · s','5u','Drop budget · V','50m'],
    term:['Differential termination','Pair impedance · Ω','100','Differential drive · V','1','Source resistance · Ω','25']
  };
  function generate(kind,args){
    if(!args.every(x=>Number.isFinite(x)&&x>0&&x<=1e12))throw Error('Enter positive values in the displayed units.');
    const [a,b,c,d]=args;
    const s=kind==='mos'?example('mos'):project(generators[kind][0]);
    s.targets=[];s.mode='dc';s.name=generators[kind][0];s.probes=['v:J1.a','v:J2.a','',''];
    const want=(type,id,value,tol=.05,hz=1000)=>s.targets.push({type,id,lo:value*(1-tol),hi:value*(1+tol),hz});
    const wire=(a,b)=>s.wires.push([a,b]);
    function put(id,x,y,v,rot=0){
      const p=create(id[0],id,x,y,v,rot);
      p.variation=p.t==='R'?1:p.t==='C'?10:0;
      if(p.t==='R')p.limit=.125;
      s.parts.push(p);return p;
    }
    function ground(pin,x,y){
      const g=put('G'+(s.parts.filter(p=>p.t==='G').length+1),x,y);wire(pin,g.id+'.a');
    }
    const source=(v,x=120)=>{const p=put('V1',x,240,v,1);wire('V1.a','J1.a');ground('V1.b',x,384);return p;};
    const load=(id,value,x=648)=>{const p=put(id,x,240,value,1);wire('J2.a',id+'.a');ground(id+'.b',x,384);return p;};
    const seriesR=value=>{put('R1',336,120,value);wire('J1.a','R1.a');wire('R1.b','J2.a');};
    if(kind==='mos'){
      if(c<=1.2)throw Error('Choose a drive above the example NMOS threshold of 1.2 V.');
      const p=id=>s.parts.find(o=>o.id===id);
      Object.assign(p('V1'),{v:c,offset:c/2,amp:c/2});p('V2').v=a;
      Object.assign(p('R2'),{v:snap(a/b),variation:1,limit:.25});p('R1').v=100;
      p('M1').v=2*b/((c-1.2)**2*.18);
      want('current','R2',b,.1);s.mode='time';
      s.basis='Low-side switch. Rload ≈ supply / current. K gives ideal saturation current headroom. Check the on-state drop and load rating.';
      return s;
    }
    const buffered=kind==='active'||kind==='sense';
    put('J1',120,120).label='IN';
    put('J2',buffered?468:648,120).label=buffered?'SENSE':'OUT';
    if(buffered){
      put('E1',624,120,kind==='sense'?c/b:c);
      put('J3',804,120).label='OUT';
      wire('J2.a','E1.ctrl');wire('E1.a','J3.a');s.probes[1]='v:J3.a';
      put('R3',804,240,10000,1).locked=true;
      wire('J3.a','R3.a');ground('R3.b',804,384);
    }
    if(['rc','active','adc'].includes(kind)){
      if(kind==='adc'&&(!Number.isInteger(c)||c>32))throw Error('Use an integer resolution of 1–32 bits.');
      const adc=kind==='adc',f=adc?Math.log(2)*(c+1)/(2*Math.PI*a):a;
      const ideal=1/(2*Math.PI*f*b);
      const r=adc?nearby(ideal).filter(x=>x<=ideal).at(-1):snap(ideal);
      Object.assign(source(1),{shape:'Step',offset:0,amp:1});seriesR(r);load('C1',b,buffered?468:648);
      Object.assign(s,{mode:adc?'time':'ac',start:f/100,end:f*100,duration:adc?a:2/f});
      const id=buffered?'J3':'J2';
      if(adc)s.targets.push({type:'cutoff',id,lo:f,hi:null});
      else want('cutoff',id,a,.0625);
      if(buffered)want('gain',id,c,.05,f/100);
      s.basis=adc?'Ideal step acquisition to half an LSB. R ≤ t / ((bits + 1) ln(2) C). Include ADC switch resistance in the series budget.':
        'R = 1 / (2π f C), rounded to E24. '+(buffered?'One pole with ideal voltage gain.':'Cutoff is relative to low-frequency gain.');
    }else if(kind==='sense'){
      put('I1',120,240,a,3);wire('I1.b','J1.a');ground('I1.a',120,384);
      put('R1',276,120,0).locked=true;wire('J1.a','R1.a');wire('R1.b','J2.a');
      load('R2',snap(b/a),468);s.drive='I1';want('voltage','J3',c);
      s.basis='Shunt = drop / current. Ideal gain = output / drop. The zero-ohm link represents the sense connection.';
    }else if(kind==='amp'){
      if(a<=1)throw Error('Non-inverting gain must exceed one.');
      source(.25);put('O1',420,144,100000).sat=Math.max(5,a*.4);
      wire('J1.a','O1.ctrl');wire('O1.a','J2.a');put('J3',312,288).label='FB';
      put('R1',312,372,b,1);ground('R1.b',312,468);wire('J3.a','R1.a');wire('J3.a','O1.neg');
      put('R2',516,288,snap((a-1)*b));wire('J3.a','R2.a');wire('R2.b','J2.a');
      want('gain','J2',a);s.basis='Gain ≈ 1 + R2/R1. Example 250 mV DC bias. Amplifier has finite gain and smooth saturation.';
    }else if(kind==='ldo'){
      if(d>=a)throw Error('Drop budget must be below output voltage.');
      source(a);seriesR(snap(d/b));load('C1',nearby(b*c/d).find(x=>x>=b*c/d));
      load('I1',0,828);Object.assign(s.parts.find(o=>o.id==='I1'),{shape:'Step',amp:b,offset:0});
      s.mode='time';s.duration=c*4;s.drive='I1';
      s.targets.push({type:'droop',id:'J2',lo:0,hi:d,hz:0});
      s.basis='Output equivalent. C ≥ step × hold-up / drop. R1 approximates source resistance. Verify regulator stability and dropout separately.';
    }else{
      if(kind!=='term'&&a<=b)throw Error('Supply must exceed the output or forward drop.');
      source(kind==='term'?b:a);
      if(kind==='term'){
        seriesR(c);load('R2',snap(a));want('voltage','J2',b*a/(a+c));
        s.basis='Differential resistive equivalent. R2 matches the pair impedance. Reflections and line delay are excluded.';
      }else{
        seriesR(snap((a-b)/c));
        if(kind==='led'){
          load('V2',b).locked=true;want('current','R1',c,.1);
          s.basis='Constant forward drop LED equivalent. R = (supply − Vf) / current. V2 models forward drop.';
        }else{
          load('R2',snap(b/c));want('voltage','J2',b);want('current','R1',c,.1);
          s.basis='Unloaded divider. R1 = (supply − output) / current and R2 = output / current.';
        }
      }
    }
    if(s.parts.some(p=>!Number.isFinite(p.v)||Math.abs(p.v)>1e12))throw Error('Requested values exceed the model range.');
    return s;
  }
  units.droop='V';
  const fields={voltage:'DC node voltage',current:'DC branch current',power:'DC dissipation',gain:'AC magnitude',cutoff:'Low-pass −3 dB',droop:'Step droop'};
  const targetUnit=(t,s)=>t.type==='gain'&&s.drive.startsWith('I')?'Ω':units[t.type];
  function measure(s,m=connect(s)){
    if(m.faults.length)throw Error(m.faults[0].text);
    const bias=StudioMath.solve(m,p=>p.v),ctx={models:StudioMath.models(m,bias)},cache=new Map();
    let time;
    function ac(k,f){
      if(!m.parts.some(p=>p.id===s.drive&&'VI'.includes(p.t)))throw Error('Choose an AC drive.');
      if(!cache.has(f))cache.set(f,schSolve(m,f,0,null,1,ctx));
      return Math.hypot(...cache.get(f).v[k]);
    }
    const values=s.targets.map(t=>{
      const k=m.names[t.id+'.'+(t.pin||'a')];
      if(!k)throw Error('Target references missing '+t.id+'. Remove or reassign it.');
      if(t.type==='voltage')return bias.v[k][0];
      if(t.type==='current')return bias.i[t.id][0];
      if(t.type==='power'){
        if(t.id.startsWith('U'))return StudioBench.stress(s,m.parts.find(p=>p.id===t.id),bias).heat;
        return Math.abs(bias.i[t.id][0]*bias.d[t.id][0]);
      }
      if(t.type==='gain')return ac(k,t.hz);
      if(t.type==='droop'){
        if(!time){
          const ts={...s,mode:'time',probes:s.targets.filter(o=>o.type==='droop').map(o=>'v:'+o.id+'.'+(o.pin||'a'))};
          time=StudioMath.calculate(ts,m).points;
        }
        const j=s.targets.filter(o=>o.type==='droop').indexOf(t);
        return time[0].values[j][0]-Math.min(...time.map(pt=>pt.values[j][0]));
      }
      // First downward -3 dB crossing relative to the low-frequency plateau.
      const mid=t.hi||t.lo||1000;
      let l=mid*1e-5,h=l;
      const ref=ac(k,l)/Math.SQRT2;
      if(ref>1e-15){
        for(let i=0;i<40;i++){
          h*=2;
          if(ac(k,h)<=ref){
            for(let j=0;j<20;j++){
              const f=Math.sqrt(l*h);
              if(ac(k,f)>ref)l=f;else h=f;
            }
            return Math.sqrt(l*h);
          }
          l=h;
        }
      }
      throw Error('No low-pass crossing at '+t.id+'. Check drive and output.');
    });
    if(values.some(x=>!Number.isFinite(x)))throw Error('Non-finite target result.');
    let loss=0;
    const ratings=[];
    for(const p of m.parts){
      const v=Math.abs(bias.d[p.id][0]),i=Math.abs(bias.i[p.id][0]);
      if(p.t==='R')loss+=v*i;
      for(const [val,lim,u] of StudioBench.stress(s,p,bias).limits){
        if(lim&&val>lim*(1+1e-9))ratings.push({id:p.id,u,val,lim});
      }
    }
    const margins=values.map((x,i)=>margin(s.targets[i],x));
    return {values,loss,ratings,margins,pass:margins.every(n=>n>=0)&&!ratings.length};
  }
  const margin=(t,x)=>Math.min(t.lo==null?Infinity:x-t.lo,t.hi==null?Infinity:t.hi-x);
  const variables=s=>s.parts.filter(p=>p.v&&(p.variation||p.ppm));
  function perturb(s,rand,temp){
    for(const p of variables(s)){
      const f=1+(temp-25)*(p.ppm||0)*1e-6;
      if(f<=0)throw Error('Temperature coefficient takes '+p.id+' out of range.');
      p.v*=f*(1+(p.variation||0)*rand()/100);
    }
    return s;
  }
  function random(seed){
    let n=seed>>>0;
    return ()=>{n=(Math.imul(n,1664525)+1013904223)>>>0;return n/4294967296;};
  }
  async function analyze(s,tick){
    const cfg=s.study,vars=variables(s),nom=measure(s),samples=[],corners=[],sensitivity=[];
    const k=vars.filter(p=>p.variation).length,temps=vars.some(p=>p.ppm)?[cfg.cold,cfg.hot]:[25];
    for(const p of vars)if(temps.some(t=>1+(t-25)*(p.ppm||0)*1e-6<=0))
      throw Error('Temperature coefficient takes '+p.id+' out of range.');
    const exact=k<=8,patterns=exact?2**k:128,rng=random(cfg.seed);
    let failed=0,cornerFailed=0,pass=0;
    for(const p of vars){
      await tick();
      const endpoints=temps.flatMap(t=>[-1,1].map(sign=>{
        const a=clone(s),q=a.parts.find(t=>t.id===p.id);
        q.v*=1+sign*(p.variation||0)/100;
        q.v*=1+(q.ppm||0)*(t-25)*1e-6;
        try{return measure(a).values;}catch{return null;}
      }));
      const impact=nom.values.map((x,j)=>Math.max(...endpoints.map(e=>e?Math.abs(e[j]-x):Infinity)));
      sensitivity.push({id:p.id,impact});
    }
    for(let mask=0;mask<patterns;mask++)for(const temp of temps){
      await tick();
      const a=clone(s);
      let j=0;
      for(const p of variables(a)){
        const sign=!p.variation?0:exact?((mask>>j++)&1?1:-1):mask<2?mask*2-1:rng()<.5?-1:1;
        p.v*=(1+sign*(p.variation||0)/100)*(1+(temp-25)*(p.ppm||0)*1e-6);
      }
      try{corners.push(measure(a));}catch{cornerFailed++;}
    }
    for(let i=0;i<cfg.samples;i++){
      await tick();
      const a=perturb(clone(s),()=>2*rng()-1,cfg.cold+rng()*(cfg.hot-cfg.cold));
      try{const r=measure(a);samples.push(r.values);if(r.pass)pass++;}catch{failed++;}
    }
    // Offer a single tighter tolerance only after checking every endpoint again.
    let tighter;
    if(cfg.samples&&nom.pass&&exact&&(cornerFailed||corners.some(r=>!r.pass))){
      for(const p of vars.filter(p=>p.variation&&!p.locked).sort((a,b)=>b.variation-a.variation)){
        const alt=clone(s);
        alt.study.samples=0;
        alt.parts.find(q=>q.id===p.id).variation=p.variation/2;
        const r=await analyze(alt,tick);
        if(!r.cornerFailed&&r.corners.every(x=>x.pass)){
          tighter={id:p.id,value:p.variation/2,count:r.corners.length};break;
        }
      }
    }
    return {nom,pass,failed,cornerFailed,samples,corners,exact,sensitivity,tighter};
  }
  function score(s,r){
    let distance=0,penalty=0;
    r.values.forEach((v,i)=>{
      const t=s.targets[i],both=t.lo!=null&&t.hi!=null;
      const span=Math.max(1e-15,both?t.hi-t.lo:Math.abs(t.lo??t.hi));
      if(both)distance+=Math.abs(v-(t.lo+t.hi)/2)/span;
      penalty+=Math.max(0,-r.margins[i]/span);
    });
    for(const x of r.ratings)penalty+=x.val/x.lim-1;
    return [penalty,s.study.objective==='loss'?r.loss:distance];
  }
  async function optimize(s,tick){
    const changeable=s.parts.filter(p=>'RCL'.includes(p.t)&&p.v>0&&!p.locked);
    if(!changeable.length)throw Error('Unlock a positive R, C or L value first.');
    const original=measure(s),base=score(s,original),results=[];
    const choices=changeable.map(p=>[...new Set([p.v,...nearby(p.v,3).filter(x=>Math.abs(x-p.v)>1e-12*p.v&&x<=1e12)])]);
    async function trial(values){
      await tick();
      const a=clone(s),changes=[];
      for(const p of a.parts)if(values[p.id]!=null&&p.v!==values[p.id]){
        changes.push([p.id,p.v,values[p.id]]);p.v=values[p.id];
      }
      if(!changes.length)return;
      try{
        const r=measure(a),rank=score(s,r);
        results.push({values,changes,r,rank});
      }catch{}
    }
    const sort=()=>results.sort((a,b)=>a.rank[0]-b.rank[0]||a.rank[1]-b.rank[1]||a.changes.length-b.changes.length);
    for(let i=0;i<changeable.length;i++)for(const v of choices[i])await trial({[changeable[i].id]:v});
    const seeds=sort().slice(0,4);
    for(const seed of seeds)for(let i=0;i<changeable.length;i++){
      const id=changeable[i].id;
      if(id in seed.values)continue;
      for(const v of choices[i])if(v!==changeable[i].v)await trial({...seed.values,[id]:v});
    }
    const seen=new Set();
    return {original,candidates:sort().filter(o=>{
      if(o.rank[0]>base[0]||o.rank[0]===base[0]&&o.rank[1]>=base[1])return false;
      const key=JSON.stringify(o.changes);
      if(seen.has(key))return false;seen.add(key);return true;
    }).slice(0,4)};
  }
  return {parse,units,fields,generators,generate,measure,analyze,optimize,margin,targetUnit,nearby};
})();
