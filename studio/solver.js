// Shared modified nodal solver. Nonlinear devices contribute a local tangent
// conductance and offset. AC uses that tangent about the converged DC bias.
function schSolve(m,f=0,dt=0,prev=null,level=1,ctx=null){
  const nets=Object.keys(m.nets).filter(k=>k!=='0'),idx=k=>nets.indexOf(k);
  const extra=m.parts.filter(p=>['V','E','L','O','U'].includes(p.t)||p.t==='C'&&(dt||f)&&(p.esr||p.esl)||p.t==='R'&&p.v===0);
  const n=nets.length+extra.length,N=f?2*n:n;
  const A=Array.from({length:N},()=>new Float64Array(N+1));
  function stamp(i,j,re,im=0){
    if(i<0||j<0)return;
    A[i][j]+=re;
    if(f){A[i+n][j+n]+=re;A[i][j+n]-=im;A[i+n][j]+=im;}
  }
  const rhs=(i,b)=>{if(i>=0)A[i][N]+=b;};
  const w=2*Math.PI*f;
  const cap=p=>p.v*(1-(p.biasLoss||0)/100);
  if(f&&ctx?.inject){
    const [a,b]=ctx.inject;rhs(idx(a),1);rhs(idx(b),-1);
  }
  const excite=p=>ctx&&!f?ctx.source(p):(f?p.id===m.drive?1:0:p.id===m.drive?(p.t==='I'?p.v+m.step*level:p.v*level):p.v);
  for(const p of m.parts){
    const a=idx(p.a),b=idx(p.b),extraIdx=extra.indexOf(p);
    if(extraIdx>=0){
      const k=nets.length+extraIdx;
      stamp(a,k,1);stamp(b,k,-1);stamp(k,a,1);stamp(k,b,-1);
      if(p.t==='V')rhs(k,excite(p));
      if(p.t==='U'){
        const x=idx(p.ctrl),vin=ctx.last?.v[p.ctrl]?.[0]??ctx.models[p.id]?.vin??0;
        const drop=p.drop||0,reg=Math.min(p.v,Math.max(0,vin-drop));
        const g=vin>drop&&vin<drop+p.v?1:0;
        stamp(x,k,-1);stamp(k,x,-g);
        if(!f){rhs(k,reg-g*vin);rhs(x,-(p.iq||0));}
      }
      if(p.t==='O'){
        let {gain,offset}=ctx.models[p.id];
        const tau=p.gbw?p.v/(2*Math.PI*p.gbw):0;
        if(dt){
          const old=prev.d[p.id][0],factor=dt/(dt+tau);
          gain*=factor;offset=offset*factor+(1-factor)*old;
          if(p.slew){
            const diff=ctx.last.v[p.ctrl][0]-ctx.last.v[p.neg][0];
            const step=gain*diff+offset-old;
            if(Math.abs(step)>p.slew*dt){offset=old+Math.sign(step)*p.slew*dt;gain=0;}
          }
        }
        if(f&&ctx.loop===p.id)rhs(k,1);
        else{
          const g=gain/(1+(w*tau)**2);
          stamp(k,idx(p.ctrl),-g,g*w*tau);stamp(k,idx(p.neg),g,-g*w*tau);
          if(!f)rhs(k,offset);
          else if(ctx.noise===p.id){rhs(k,g);rhs(k+n,-g*w*tau);}
        }
      }
      if(p.t==='C'){
        // Series branch, with backward Euler history on both energy stores.
        const c=cap(p),l=p.esl||0;
        stamp(k,k,-(p.esr||0)-(dt?l/dt+dt/c:0),f?1/(w*c)-w*l:0);
        if(dt)rhs(k,(prev.cap?.[p.id]??prev.d[p.id][0])-l*prev.i[p.id][0]/dt);
      }
      if(p.t==='E')stamp(k,idx(p.ctrl),-p.v);
      if(p.t==='L'){
        stamp(k,k,-(p.dcr||0)-(dt?p.v/dt:0),-w*p.v);
        if(dt)rhs(k,-p.v*prev.i[p.id][0]/dt);
      }
    }else if(ctx?.models[p.id]){
      if('MF'.includes(p.t)&&(dt||f)){
        const cgs=p.cgs||(p.w&&p.l?(2/3)*8.5e-15*p.w*p.l*(p.mult||1):0);
        const cgd=p.cgd||(p.w?0.35e-15*p.w*(p.mult||1):0);
        const c=idx(p.ctrl);
        if(cgs){
          const g=dt?cgs/dt:0,y=w*cgs;
          stamp(c,c,g,y);stamp(b,b,g,y);stamp(c,b,-g,-y);stamp(b,c,-g,-y);
          if(dt){const hist=g*(prev.v[p.ctrl][0]-prev.v[p.b][0]);rhs(c,hist);rhs(b,-hist);}
        }
        if(cgd){
          const g=dt?cgd/dt:0,y=w*cgd;
          stamp(c,c,g,y);stamp(a,a,g,y);stamp(c,a,-g,-y);stamp(a,c,-g,-y);
          if(dt){const hist=g*(prev.v[p.ctrl][0]-prev.v[p.a][0]);rhs(c,hist);rhs(a,-hist);}
        }
      }
      for(const law of ctx.models[p.id]){
        const from=idx(law.from),to=idx(law.to);
        for(const [name,g] of law.slopes){
          stamp(from,idx(name),g);stamp(to,idx(name),-g);
        }
        if(!f){rhs(from,-law.offset);rhs(to,law.offset);}
      }
    }else if(p.t==='H'){
      const c=idx(p.ctrl);stamp(a,c,p.v);stamp(b,c,-p.v);
    }else if(p.t==='I'){
      rhs(a,-excite(p));rhs(b,excite(p));
    }else{
      const g=p.t==='R'?1/p.v:dt?cap(p)/dt:0, y=p.t==='C'?w*cap(p):0;
      stamp(a,a,g,y);stamp(b,b,g,y);stamp(a,b,-g,-y);stamp(b,a,-g,-y);
      if(dt&&p.t==='C'){
        const hist=g*prev.d[p.id][0];rhs(a,hist);rhs(b,-hist);
      }
    }
  }
  for(let k=0;k<N;k++){
    let r=k;
    for(let j=k+1;j<N;j++)if(Math.abs(A[j][k])>Math.abs(A[r][k]))r=j;
    if(!Number.isFinite(A[r][k])||Math.abs(A[r][k])<1e-22)throw Error('Singular circuit. Check ground, ideal sources and zero-ohm paths.');
    [A[k],A[r]]=[A[r],A[k]];
    const pivot=A[k][k];
    for(let j=k;j<=N;j++)A[k][j]/=pivot;
    for(let i=0;i<N;i++)if(i!==k&&A[i][k]){
      const c=A[i][k];for(let j=k;j<=N;j++)A[i][j]-=c*A[k][j];
    }
  }
  const read=k=>[A[k][N],f?A[k+n][N]:0];
  const result={v:{'0':[0,0]},d:{},i:{},cap:{}};
  nets.forEach((k,j)=>result.v[k]=read(j));
  for(const p of m.parts){
    const u=result.v[p.a].map((v,i)=>v-result.v[p.b][i]);
    const j=extra.indexOf(p);
    const branch=ctx?.models[p.id]?.[0];
    const current=branch?[0,1].map(h=>branch.slopes.reduce((sum,[key,g])=>sum+result.v[key][h]*g,!h&&!f?branch.offset:0)):j>=0?read(nets.length+j):p.t==='H'?result.v[p.ctrl].map(v=>v*p.v):p.t==='I'?[excite(p),0]:p.t==='R'?u.map(v=>v/p.v):
      dt?[cap(p)*(u[0]-prev.d[p.id][0])/dt,0]:[-w*cap(p)*u[1],w*cap(p)*u[0]];
    if(!u.concat(current).every(x=>Number.isFinite(x)&&Math.abs(x)<1e60)) throw Error('Unbounded response. Check gain, feedback and component values.');
    if(dt&&p.t==='C'&&j>=0)result.cap[p.id]=(prev.cap?.[p.id]??prev.d[p.id][0])+current[0]*dt/cap(p);
    result.d[p.id]=u;result.i[p.id]=current;
  }
  return result;
}

const StudioMath=(()=>{
  function models(m,prev,ambient=25,corner='TT'){
    const out={};
    const cTemp=corner==='FF'?-40:corner==='SS'?125:ambient;
    const vt=0.02585*((cTemp+273.15)/298.15);
    const dvth=corner==='FF'?-0.06:corner==='SS'?0.06:0;
    const muMul=corner==='FF'?1.15:corner==='SS'?0.85:1;
    const voltage=k=>prev?.v[k]?.[0]??0;
    for(const p of m.parts){
      if(p.t==='U')out[p.id]={vin:voltage(p.ctrl)};
      if(!['D','Z','M','F','Q','P','O'].includes(p.t))continue;
      const {a,b,ctrl:c}=p;
      const v=voltage(a)-voltage(b),u=voltage(c)-voltage(b);
      if(p.t==='O'){
        const x=voltage(c)-voltage(p.neg);
        const sat=Math.min(p.sat,p.rail||Infinity);
        const y=Math.tanh(p.v*(x+(p.vos||0))/sat),gain=p.v*(1-y*y);
        out[p.id]={gain,offset:sat*y-gain*x};continue;
      }
      const laws=out[p.id]=[];
      function law(from,to,current,slopes){
        const offset=slopes.reduce((sum,[k,g])=>sum-g*voltage(k),current);
        laws.push({from,to,offset,slopes});
      }
      // Forward junction with linear continuation beyond exponent 40.
      function junction(x,is){
        const w=x/vt,ex=is*Math.exp(Math.min(40,w));
        return [ex*(1+Math.max(0,w-40))-is+1e-12*x,ex/vt+1e-12];
      }
      if(p.t==='D'){
        const [i,g]=junction(v,p.v);
        law(a,b,i,[[a,g],[b,-g]]);
      }else if(p.t==='Z'){
        const [ifw,gfw]=junction(v,1e-12),[irv,grv]=junction(-v-p.v,1e-9);
        law(a,b,ifw-irv,[[a,gfw+grv],[b,-gfw-grv]]);
      }else if(p.t==='Q'){
        const [ib,gb]=junction(u,1e-15),[ir,gr]=junction(u-v,1e-15);
        const alpha=p.v/(p.v+1),reverse=.5;
        law(a,b,alpha*ib-ir,[[a,gr],[b,-alpha*gb],[c,alpha*gb-gr]]);
        law(c,b,(1-alpha)*ib+(1-reverse)*ir,[[a,-(1-reverse)*gr],[b,-(1-alpha)*gb],[c,(1-alpha)*gb+(1-reverse)*gr]]);
      }else if(p.t==='P'){
        const [ib,gb]=junction(-u,1e-15),[ir,gr]=junction(v-u,1e-15);
        const alpha=p.v/(p.v+1),reverse=.5;
        law(b,a,alpha*ib-ir,[[a,-gr],[b,alpha*gb],[c,gr-alpha*gb]]);
        law(b,c,(1-alpha)*ib+(1-reverse)*ir,[[a,(1-reverse)*gr],[b,(1-alpha)*gb],[c,-(1-alpha)*gb-(1-reverse)*gr]]);
      }else if(p.t==='F'){
        const pvt=Math.max(0.05,(p.vt||0)+dvth), pkp=p.v*muMul, lam=p.lambda||0;
        if(p.ron){
          const g=-u>pvt?1/p.ron:1e-10;
          law(a,b,g*v,[[a,g],[b,-g]]);continue;
        }
        const vsg=-u,vsd=-v,d=Math.abs(vsd),over=Math.max(0,vsg-Math.min(0,vsd)-pvt),x=Math.min(over,d);
        const i0=pkp*x*(over-.5*x), clm=1+lam*d;
        const gm=pkp*x*clm, gd=pkp*(over-x)*clm+lam*i0+1e-10;
        const i=Math.sign(vsd)*i0*clm+vsd*1e-10;
        law(b,a,i,vsd>=0?[[a,-gd],[b,gd+gm],[c,-gm]]:[[a,-gd-gm],[b,gd],[c,gm]]);
      }else{
        const vsb=Math.max(0,voltage(b)), dBody=p.gamma?p.gamma*(Math.sqrt(0.7+vsb)-Math.sqrt(0.7)):0;
        const pvt=Math.max(0.05,(p.vt||0)+dvth+dBody), pkp=p.v*muMul, lam=p.lambda||0;
        if(p.ron){
          const g=u>pvt?1/p.ron:1e-10;
          law(a,b,g*v,[[a,g],[b,-g]]);continue;
        }
        // Symmetric square law + channel-length modulation, K in A/V².
        const d=Math.abs(v),over=Math.max(0,u-Math.min(0,v)-pvt),x=Math.min(over,d);
        const i0=pkp*x*(over-.5*x), clm=1+lam*d;
        const gm=pkp*x*clm, gd=pkp*(over-x)*clm+lam*i0+1e-10;
        const i=Math.sign(v)*i0*clm+v*1e-10;
        law(a,b,i,v>=0?[[a,gd],[b,-gd-gm],[c,gm]]:[[a,gd+gm],[b,-gd],[c,-gm]]);
      }
    }
    return out;
  }
  function wave(p,t){
    if(p.shape==='DC')return p.v;
    if(p.shape==='Ramp'){
      const tr=p.hz>0?1/p.hz:1e-3;
      return p.offset+p.amp*Math.min(1,Math.max(0,t/tr));
    }
    if(p.shape==='Chirp'){
      return p.offset+p.amp*Math.sin(2*Math.PI*p.hz*t*(1+2*p.hz*t));
    }
    if(p.shape==='PWL'){
      const pts=p.pwlPts||[[0,0],[1e-3,p.amp||3.3]];
      if(t<=pts[0][0])return pts[0][1];
      for(let i=1;i<pts.length;i++){
        if(t<=pts[i][0]){
          const [t0,v0]=pts[i-1],[t1,v1]=pts[i];
          return v0+(v1-v0)*(t-t0)/Math.max(1e-18,t1-t0);
        }
      }
      return pts[pts.length-1][1];
    }
    const f=t*p.hz%1;
    if(p.shape==='Arbitrary'){
      const data=p.samples||[0,1,0,-1],x=f*data.length,j=Math.floor(x);
      return p.offset+p.amp*(data[j]+(data[(j+1)%data.length]-data[j])*(x-j));
    }
    const q=p.shape==='Sine'?Math.sin(2*Math.PI*f):p.shape==='Triangle'?1-4*Math.abs(f-.5):
      p.shape==='Step'?(t>0?1:0):f<p.duty/100?1:-1;
    return p.offset+p.amp*q;
  }
  function solve(m,source,dt=0,prev=null,ambient=25,corner='TT'){
    let last=prev;
    const devices=m.parts.filter(p=>'DZQPMFOU'.includes(p.t));
    for(let iter=0;iter<100;iter++){
      const op=schSolve(m,0,dt,prev,1,{models:models(m,last,ambient,corner),source,last});
      if(!devices.length)return op;
      let diff=0;
      for(const k of Object.keys(op.v))diff=Math.max(diff,Math.abs(op.v[k][0]-(last?.v[k][0]??0)));
      if(diff<1e-8)return op;
      // Limit changes in junction voltages without slowing unrelated nets.
      let factor=1;
      for(const p of devices){
        const change=k=>op.v[k][0]-(last?.v[k][0]??0);
        const diff='DZ'.includes(p.t)?Math.abs(change(p.a)-change(p.b)):
          'QP'.includes(p.t)?Math.max(Math.abs(change(p.ctrl)-change(p.b)),Math.abs(change(p.ctrl)-change(p.a))):
          !dt&&p.t==='O'?Math.abs(change(p.ctrl)-change(p.neg))*p.v/(Math.min(p.sat,p.rail||Infinity)*10):0;
        if(diff>.18)factor=Math.min(factor,.18/diff);
      }
      if(factor<1)for(const k in op.v)op.v[k][0]=factor*op.v[k][0]+(1-factor)*(last?.v[k][0]??0);
      last=op;
    }
    throw Error('DC iteration did not converge. Check device bias, feedback and supply values.');
  }
  function transient(m,s,emit){
    const amb=s.ambient??25, cor=s.corner||'TT';
    let t=0,prev=solve(m,p=>wave(p,0),0,null,amb,cor),dt=s.duration/200,attempts=0;
    emit(0,prev);
    const signals=m.parts.filter(p=>['V','I'].includes(p.t)&&!['DC','Step'].includes(p.shape));
    const ceiling=Math.min(s.duration/120,...signals.map(p=>1/(p.hz*Math.max(48,2*(p.samples?.length||0)))));
    const tiny=s.duration*1e-10;
    if(ceiling*6000<s.duration)throw Error('Too many cycles. Shorten the time window or reduce generator frequency.');
    while(s.duration-t>tiny){
      if(++attempts>6000)throw Error('Step limit reached. Shorten the window or relax the tolerance.');
      dt=Math.min(dt,ceiling,s.duration-t);
      for(const p of signals)if(p.shape==='Pulse'){
        const u=t*p.hz+1e-11,n=Math.floor(u);
        dt=Math.min(dt,(n+(u-n<p.duty/100?p.duty/100:1))/p.hz-t);
      }
      const next=t+dt;
      const src=p=>wave(p,p.shape==='Pulse'?next-dt*1e-8:next);
      let coarse,fine;
      try{
        coarse=solve(m,src,dt,prev,amb,cor);
        const half=solve(m,p=>wave(p,t+dt/2),dt/2,prev,amb,cor);
        fine=solve(m,src,dt/2,half,amb,cor);
      }catch(err){if(dt<tiny*10)throw err;dt/=4;continue;}
      let err=0;
      for(const k of Object.keys(fine.v)){
        const value=fine.v[k][0];
        err=Math.max(err,Math.abs(value-coarse.v[k][0])/(1e-5+s.tol*Math.max(.01,Math.abs(value))));
      }
      if(err>1&&dt>tiny){dt*=Math.max(.2,.8/Math.sqrt(err));continue;}
      t=next;prev=fine;emit(t,prev);
      dt*=Math.min(2,.9/Math.sqrt(Math.max(.001,err)));
    }
  }
  function calculate(s,m){
    const points=[],issues=[],peaks=new Map(),ripple={};let lastTime=0;
    const amb=s.ambient??25, cor=s.corner||'TT';
    const bias=solve(m,p=>p.v,0,null,amb,cor);
    function emit(x,op){
      const values=s.probes.map(probe=>{
        const [type,id]=probe.split(':');
        const z=type==='v'?op.v[m.names[id]]:type==='i'?op.i[id]:type==='d'?op.d[id]:null;
        if(!z)return null;
        return s.mode==='ac'?[Math.hypot(...z),Math.atan2(z[1],z[0])*180/Math.PI]:[z[0],0];
      });
      points.push({x,values});
      if(s.mode==='time'){
        for(const p of m.parts)if(p.t==='C'&&p.ripple){
          const r=ripple[p.id]??={sum:0,sq:0},i=op.i[p.id][0];
          r.sum+=i*(x-lastTime);r.sq+=i*i*(x-lastTime);
        }
        lastTime=x;
      }
      if(s.mode!=='ac')check(op);
    }
    function check(op){
      for(const p of m.parts){
        const v=Math.abs(op.d[p.id][0]),i=Math.abs(op.i[p.id][0]);
        const watts=p.t==='U'?StudioBench.stress(s,p,op).heat:v*i;
        for(const [key,actual,limit] of [['A',i,p.maxA],['W',watts,p.limit],['V',v,p.maxV],['Isat',i,p.isat]]){
          if(key==='Isat'&&limit&&actual>limit){
            peaks.set(p.id+key,{id:p.id,text:p.id+' exceeds saturation current. Increase Isat.'});continue;
          }
          if(limit>0&&actual>limit*(1+1e-9)){
            const tag=p.id+key;
            if(!(peaks.get(tag)?.actual>=actual))peaks.set(tag,{id:p.id,actual,text:p.id+' · '+schFmt(actual,key)+' exceeds '+schFmt(limit,key)+'. '+(key==='W'?'Reduce dissipation or raise the power rating.':key==='A'?'Review load and series resistance.':'Check supply and voltage rating.')});
          }
        }
      }
    }
    check(bias);
    if(s.mode==='dc')emit(0,bias);
    if(s.mode==='time')transient(m,s,emit);
    if(s.mode==='ac'){
      if(!(s.end>s.start))throw Error('End frequency must exceed start frequency.');
      if(!m.parts.some(p=>p.id===s.drive&&['V','I'].includes(p.t)))throw Error('Select an independent source for AC excitation.');
      const ctx={models:models(m,bias,amb,cor)};
      for(let i=0;i<s.points;i++){
        const f=s.start*(s.end/s.start)**(i/(s.points-1));
        emit(f,schSolve(m,f,0,null,1,ctx));
      }
    }
    if(s.mode==='sweep'){
      const part=m.parts.find(p=>p.id===s.sweep);
      if(!part||!(s.hi>s.lo)||(!'VI'.includes(part.t)&&s.lo<=0))throw Error('Choose a part and increasing sweep limits. Passive and semiconductor values must be positive.');
      const initial=part.v;
      try{
        for(let j=0;j<s.points;j++){
          part.v=s.lo+(s.hi-s.lo)*j/(s.points-1);
          emit(part.v,solve(m,p=>p.v,0,null,amb,cor));
        }
      }finally{part.v=initial;}
    }
    if(s.mode==='temp'){
      const lo=s.tLo??-40,hi=s.tHi??125,pts=Math.max(3,Math.min(201,Math.round(s.points||34)));
      if(!(hi>lo)||lo<-273.14)throw Error('Enter an increasing temperature range above −273.14 °C.');
      const saved=m.parts.map(p=>[p,p.v]);
      try{
        for(let j=0;j<pts;j++){
          const T=lo+(hi-lo)*j/(pts-1);
          for(const [p,v0] of saved)if(p.ppm)p.v=v0*(1+p.ppm*1e-6*(T-25));
          emit(T,solve(m,p=>p.v,0,null,T));
        }
      }finally{for(const [p,v0] of saved)p.v=v0;}
    }
    for(const [id,r] of Object.entries(ripple)){
      const rms=Math.sqrt(Math.max(0,r.sq/lastTime-(r.sum/lastTime)**2));
      if(rms>m.parts.find(p=>p.id===id).ripple)issues.push({id,text:id+' ripple '+schFmt(rms,'A')+' RMS exceeds rating. Increase ripple rating.'});
    }
    issues.push(...peaks.values());
    return {points,bias,issues};
  }
  return {solve,wave,calculate,models};
})();
