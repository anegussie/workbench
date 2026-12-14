// Synchronized four-channel display with physical time/frequency coordinates,
// Math channels (CH1−CH2, CH1×CH2, CH1 FFT/THD), and multi-trace .step overlays.
const StudioScope=(()=>{
  const {colors,clamp}=StudioParts;
  const stepColors=['#60a5fa','#34d399','#fbbf24','#f472b6','#a78bfa'];
  function plot(box,s,m,run,baseline,stepRuns){
    const ac=s.mode==='ac',time=s.mode==='time',temp=s.mode==='temp',pts=run.points;
    const channels=s.probes.map((key,i)=>{
      const [kind,pin]=key.split(':');
      if(!pts[0].values[i])return null;
      const unit=kind==='i'?'A':'V',name=kind==='v'?m.names[pin]:kind.toUpperCase()+'('+pin+')';
      const values=pts.map(p=>p.values[i][0]);
      const low=Math.min(...values),high=Math.max(...values);
      let sum=0;
      for(let j=1;j<pts.length;j++)sum+=(pts[j].x-pts[j-1].x)*(values[j]**2+values[j-1]**2)/2;
      const rms=Math.sqrt(sum/(pts.at(-1).x-pts[0].x));
      return {i,unit,name,low,high,rms};
    }).filter(Boolean);
    if(!channels.length){box.textContent='Choose a probe channel, then click a wire or select a signal.';return;}
    const active=channels.find(c=>c.i===s.active)||channels[0];
    const axis=ac?'Hz':time?'s':temp?'°C':StudioParts.types[m.parts.find(p=>p.id===s.sweep).t][1];
    const fmt=x=>temp?icFmt(x)+' °C':schFmt(x,axis);
    let trig=0,warning='';
    if(time&&s.trigger!=='Free'){
      const values=pts.map(p=>p.values[active.i][0]),up=s.trigger==='Rising';
      const j=values.findIndex((x,j)=>j&&(up?x>=s.threshold&&values[j-1]<s.threshold:x<=s.threshold&&values[j-1]>s.threshold));
      if(j<0)warning='No trigger crossing. Showing full capture.';
      else trig=pts[j-1].x+(pts[j].x-pts[j-1].x)*(s.threshold-values[j-1])/(values[j]-values[j-1]);
    }
    const log=x=>ac?Math.log(x):x;
    const xmin=log(pts[0].x),span=log(pts.at(-1).x)-xmin;
    const X=x=>80+824*(log(x)-xmin)/span;
    const phase=ac&&s.phase===true,gdMode=ac&&s.phase==='gd';
    const gdOf=cIdx=>{
      const out=new Array(pts.length).fill(0);
      for(let j=1;j<pts.length;j++){
        const df=pts[j].x-pts[j-1].x;
        const dph=((pts[j].values[cIdx][1]-pts[j-1].values[cIdx][1]+540)%360)-180;
        out[j]=df>0?-(dph/360)/df:0;
      }
      if(pts.length>1)out[0]=out[1];
      return out;
    };
    const gdCache=ac?Object.fromEntries(channels.map(c=>[c.i,gdOf(c.i)])):{};
    const ref=baseline&&(baseline.external||(baseline.mode===s.mode&&baseline.probes.join()===s.probes.join()&&baseline.points[0].x===pts[0].x&&baseline.points.at(-1).x===pts.at(-1).x))?baseline.points:null;
    const mathMode=s.math||'off';
    const ch0=channels.find(c=>c.i===0),ch1=channels.find(c=>c.i===1);
    let math=null;
    if(!phase&&(mathMode==='diff'||mathMode==='power')&&ch0&&ch1){
      const vals=pts.map(p=>{
        if(mathMode==='diff'&&ac){
          const [m1,p1]=p.values[0],[m2,p2]=p.values[1];
          const re=m1*Math.cos(p1*Math.PI/180)-m2*Math.cos(p2*Math.PI/180);
          const im=m1*Math.sin(p1*Math.PI/180)-m2*Math.sin(p2*Math.PI/180);
          return Math.hypot(re,im);
        }
        return mathMode==='diff'?p.values[0][0]-p.values[1][0]:p.values[0][0]*p.values[1][0];
      });
      const mLow=Math.min(...vals),mHigh=Math.max(...vals);
      let sumSq=0,sumAvg=0;
      for(let j=1;j<pts.length;j++){
        const dx=pts[j].x-pts[j-1].x;
        sumSq+=dx*(vals[j]**2+vals[j-1]**2)/2;
        sumAvg+=dx*(vals[j]+vals[j-1])/2;
      }
      const dxTot=pts.at(-1).x-pts[0].x||1;
      const mUnit=mathMode==='diff'?(ch0.unit===ch1.unit?ch0.unit:''):(ch0.unit!==ch1.unit?'W':ch0.unit==='V'?'V²':'A²');
      math={mode:mathMode,vals,low:mLow,high:mHigh,rms:Math.sqrt(sumSq/dxTot),avg:sumAvg/dxTot,unit:mUnit,sameAxis:mathMode==='diff'&&ch0.unit===ch1.unit};
    }
    const steps=stepRuns&&stepRuns.traces&&stepRuns.traces.length>1?stepRuns:null;
    let svg='',legend='';
    const lim={};
    for(const unit of ['V','A']){
      const items=channels.filter(c=>c.unit===unit);
      if(!items.length)continue;
      let lo=Infinity,hi=-Infinity;
      for(const c of items){
        const arr=gdMode?gdCache[c.i]:null;
        const rows=ref&&!gdMode?pts.concat(ref):pts;
        for(let j=0;j<rows.length;j++){
          const y=gdMode?arr[j]:rows[j].values[c.i]?.[phase?1:0];
          if(Number.isFinite(y)){lo=Math.min(lo,y);hi=Math.max(hi,y);}
        }
      }
      if(math&&!gdMode&&math.sameAxis&&math.unit===unit){
        lo=Math.min(lo,math.low);hi=Math.max(hi,math.high);
      }
      if(steps&&!gdMode&&active.unit===unit){
        for(const tr of steps.traces)for(const row of tr.run.points){
          const y=row.values[active.i]?.[phase?1:0];
          if(Number.isFinite(y)){lo=Math.min(lo,y);hi=Math.max(hi,y);}
        }
      }
      const pad=(hi-lo||Math.abs(hi)||1)*.08;
      if(phase){lo=-180;hi=180;}else{lo-=pad;hi+=pad;}
      lim[unit]=v=>18+173*(hi-v)/(hi-lo);
      for(let j=0;j<=4;j++){
        const v=hi-j*(hi-lo)/4,right=unit==='A';
        svg+='<text x="'+(right?916:69)+'" text-anchor="'+(right?'start':'end')+'" y="'+(22+j*43.25)+'">'+(phase?icFmt(v)+'°':gdMode?schFmt(v,'s'):schFmt(v,unit))+'</text>';
      }
    }
    for(let i=0;i<=4;i++){
      const t=xmin+span*i/4,x=80+i*206;
      svg+='<path d="M80 '+(18+i*43.25)+'H904M'+x+' 18V191" stroke="#253849"/><text x="'+x+'" y="213" text-anchor="middle">'+fmt((ac?Math.exp(t):t)-trig)+'</text>';
    }
    if(trig)svg+='<path d="M'+X(trig)+' 18V191" stroke="#fd995b" stroke-dasharray="4 3"/>';
    if(steps){
      steps.traces.forEach((tr,ti)=>{
        const col=stepColors[ti%stepColors.length],nom=tr.mult===1;
        const d=tr.run.points.map((row,j)=>(j?'L':'M')+X(row.x).toFixed(2)+' '+lim[active.unit](row.values[active.i][phase?1:0]).toFixed(2)).join(' ');
        svg+='<path data-step-trace="'+ti+'" d="'+d+'" fill="none" stroke="'+col+'" stroke-width="'+(nom?'2.3':'1.6')+'" opacity="'+(nom?'1':'.82')+'"/>';
      });
    }
    for(const c of channels){
      const {i,unit,name,low,high,rms}=c;
      if(!(steps&&!gdMode&&i===active.i)){
        for(const rows of ref&&!gdMode?[ref,pts]:[pts]){
          const d=rows.map((row,j)=>(j?'L':'M')+X(row.x).toFixed(2)+' '+lim[unit](gdMode?gdCache[i][j]:row.values[i][phase?1:0]).toFixed(2)).join(' ');
          svg+='<path d="'+d+'" fill="none" stroke="'+colors[i]+'" stroke-width="2" '+(rows===ref?'stroke-dasharray="5 4" opacity=".55"':'')+'/>';
        }
      }
      legend+='<div style="color:'+colors[i]+'">CH'+(i+1)+' · '+esc(name)+' <b data-read="'+i+'"></b><small>'+
        (time?'p-p '+schFmt(high-low,unit)+' · RMS '+schFmt(rms,unit):gdMode?'τ_g':('Max '+schFmt(high,unit)))+'</small></div>';
    }
    if(math){
      let yMap;
      if(math.sameAxis&&lim[math.unit])yMap=lim[math.unit];
      else{
        const pad=(math.high-math.low||Math.abs(math.high)||1)*.08;
        const mLo=math.low-pad,mHi=math.high+pad;
        yMap=v=>18+173*(mHi-v)/(mHi-mLo);
      }
      const d=pts.map((row,j)=>(j?'L':'M')+X(row.x).toFixed(2)+' '+yMap(math.vals[j]).toFixed(2)).join(' ');
      svg+='<path data-math-trace="'+math.mode+'" d="'+d+'" fill="none" stroke="#f472b6" stroke-width="2" stroke-dasharray="6 3"/>';
      legend+='<div style="color:#f472b6">MATH · '+(math.mode==='diff'?'CH1−CH2':'CH1×CH2')+' <b data-read="math"></b><small>'+
        (math.mode==='diff'?'p-p '+schFmt(math.high-math.low,math.unit)+' · RMS '+schFmt(math.rms,math.unit):'Pavg '+schFmt(math.avg,math.unit)+' · Pk '+schFmt(Math.max(Math.abs(math.low),Math.abs(math.high)),math.unit))+
        '</small></div>';
    }
    let stepBar='';
    if(steps){
      stepBar='<div data-step-legend style="display:flex;flex-wrap:wrap;gap:6px 12px;margin:4px 0;font-size:11px"><span style="color:#94a3b8">.step CH'+(active.i+1)+':</span> '+
        steps.traces.map((tr,ti)=>'<span style="color:'+stepColors[ti%stepColors.length]+'">● '+esc(tr.label)+(tr.mult===1?' (nom)':'')+'</span>').join(' ')+'</div>';
    }
    let fftHtml='',fftInfo=null;
    if(time&&mathMode==='fft'){
      try{
        const t0=pts[0].x,series=pts.map(p=>({x:p.x-t0,y:p.values[active.i][0]}));
        const spec=StudioMetrics.spectrum(series);
        const f0=spec.k/spec.t,a0=spec.bins[spec.k];
        let pSig=0,pNad=0,maxSpur=0,maxSpurBin=0;
        for(let b=1;b<spec.bins.length;b++){
          const v=spec.bins[b];
          if(Math.abs(b-spec.k)<=1)pSig+=v*v;
          else if(b>1&&Math.abs(b-spec.k)>2){pNad+=v*v;if(v>maxSpur){maxSpur=v;maxSpurBin=b;}}
        }
        const sndr=pNad>1e-30?10*Math.log10(pSig/pNad):120;
        const sfdr=maxSpur>1e-15?20*Math.log10(a0/maxSpur):120;
        const enob=(sndr-1.76)/6.02;
        const jitMax=f0>0?Math.pow(10,-sndr/20)/(2*Math.PI*f0):0;
        const hDb=h=>spec.k*h<spec.bins.length?(20*Math.log10(Math.max(1e-12,spec.bins[spec.k*h]/a0))).toFixed(1)+' dBc':'n/a';
        const spurTxt=maxSpurBin?schFmt(maxSpurBin/spec.t,'Hz'):'n/a';
        fftInfo={f0,fs:spec.bins.length*2/spec.t,enob};
        const maxBin=Math.min(spec.bins.length-1,Math.max(spec.k*12,32));
        const dbFloor=-120;
        const fX=b=>80+824*(b/Math.max(1,maxBin));
        const fY=db=>16+92*(0-Math.max(dbFloor,Math.min(0,db)))/(0-dbFloor);
        let fSvg='';
        for(let i=0;i<=4;i++){
          const db=-i*30,y=fY(db);
          fSvg+='<path d="M80 '+y+'H904" stroke="#253849"/><text x="69" y="'+(y+4)+'" text-anchor="end">'+db+' dB</text>';
        }
        const y12=fY(-74);
        fSvg+='<path d="M80 '+y12.toFixed(1)+'H904" stroke="#4ade80" stroke-dasharray="4 3" opacity=".55"/><text x="908" y="'+(y12+3).toFixed(1)+'" font-size="9" fill="#4ade80">12b</text>';
        for(let i=0;i<=4;i++){
          const b=Math.round(maxBin*i/4),x=fX(b);
          fSvg+='<path d="M'+x+' 16V108" stroke="#253849"/><text x="'+x+'" y="124" text-anchor="middle">'+schFmt(b/spec.t,'Hz')+'</text>';
        }
        let d='';
        for(let b=1;b<=maxBin;b++){
          const db=20*Math.log10(Math.max(1e-12,spec.bins[b]/a0));
          d+=(b===1?'M':'L')+fX(b).toFixed(2)+' '+fY(db).toFixed(2)+' ';
        }
        fSvg+='<path d="'+d+'" fill="none" stroke="#38bdf8" stroke-width="1.8"/>';
        for(let h=1;h<=5;h++){
          const hb=spec.k*h;
          if(hb>maxBin)break;
          const db=20*Math.log10(Math.max(1e-12,spec.bins[hb]/a0));
          fSvg+='<circle cx="'+fX(hb).toFixed(1)+'" cy="'+fY(db).toFixed(1)+'" r="3" fill="'+(h===1?'#fbbf24':'#f472b6')+'"/>'+
            '<text x="'+fX(hb).toFixed(1)+'" y="'+(Math.max(12,fY(db)-6)).toFixed(1)+'" text-anchor="middle" font-size="10" fill="'+(h===1?'#fbbf24':'#f472b6')+'">'+(h===1?'f₀':h+'f₀')+'</text>';
        }
        fftHtml='<div data-scope-fft style="margin-top:8px"><div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;font-size:12px;margin-bottom:4px"><span style="color:#38bdf8">CH'+(active.i+1)+' FFT Spectrum</span> · f₀ <b>'+schFmt(f0,'Hz')+'</b> · SNDR <b>'+sndr.toFixed(1)+' dB</b> · SFDR <b>'+sfdr.toFixed(1)+' dBc</b> · ENOB <b>'+enob.toFixed(1)+' bit</b> · THD <b>'+(spec.thd!=null?spec.thd.toFixed(2)+'%':'n/a')+'</b> · Jitter≤ <b>'+(jitMax?schFmt(jitMax,'s'):'n/a')+'</b> · H2 <b>'+hDb(2)+'</b> · H3 <b>'+hDb(3)+'</b> · Spur <b>'+spurTxt+'</b> <button type="button" data-send-dsp style="margin-left:auto;padding:1px 7px;font-size:11px">Send to DSP</button></div>'+
          '<svg viewBox="0 0 990 132" role="img" aria-label="Channel FFT spectrum" fill="#aabaca" font-size="11">'+fSvg+'</svg></div>';
      }catch(e){
        fftHtml='<div data-scope-fft style="margin-top:6px;font-size:12px;color:#94a3b8">FFT (CH'+(active.i+1)+'): '+esc(e.message)+'</div>';
      }
    }
    let xyHtml='';
    if(!phase&&mathMode==='xy'&&ch0&&ch1){
      const xs=pts.map(p=>p.values[0][0]),ys=pts.map(p=>p.values[1][0]);
      let xLo=Math.min(...xs),xHi=Math.max(...xs),yLo=Math.min(...ys),yHi=Math.max(...ys);
      const xPad=(xHi-xLo||Math.abs(xHi)||1)*.08,yPad=(yHi-yLo||Math.abs(yHi)||1)*.08;
      xLo-=xPad;xHi+=xPad;yLo-=yPad;yHi+=yPad;
      const mX=v=>80+824*(v-xLo)/(xHi-xLo),mY=v=>16+160*(yHi-v)/(yHi-yLo);
      let xSvg='';
      for(let i=0;i<=4;i++){
        const xv=xLo+(xHi-xLo)*i/4,yv=yHi-(yHi-yLo)*i/4;
        const gx=80+i*206,gy=16+i*40;
        xSvg+='<path d="M80 '+gy+'H904M'+gx+' 16V176" stroke="#253849"/>'+
          '<text x="69" y="'+(gy+4)+'" text-anchor="end">'+schFmt(yv,ch1.unit)+'</text>'+
          '<text x="'+gx+'" y="194" text-anchor="middle">'+schFmt(xv,ch0.unit)+'</text>';
      }
      const d=pts.map((_,j)=>(j?'L':'M')+mX(xs[j]).toFixed(2)+' '+mY(ys[j]).toFixed(2)).join(' ');
      xSvg+='<path data-xy-trace d="'+d+'" fill="none" stroke="#38bdf8" stroke-width="2"/>'+
        '<circle cx="'+mX(xs[0]).toFixed(1)+'" cy="'+mY(ys[0]).toFixed(1)+'" r="3.5" fill="#4ade80"/>'+
        '<circle cx="'+mX(xs.at(-1)).toFixed(1)+'" cy="'+mY(ys.at(-1)).toFixed(1)+'" r="3.5" fill="#fbbf24"/>';
      xyHtml='<div data-scope-xy style="margin-top:8px"><div style="display:flex;flex-wrap:wrap;gap:6px 12px;font-size:12px;margin-bottom:4px"><span style="color:#38bdf8">XY Mode</span> · X: <b>CH1 ('+esc(ch0.name)+')</b> · Y: <b>CH2 ('+esc(ch1.name)+')</b> · <span style="color:#4ade80">● start</span> <span style="color:#fbbf24">● end</span></div>'+
        '<svg viewBox="0 0 990 206" role="img" aria-label="XY plot CH1 versus CH2" fill="#aabaca" font-size="11">'+xSvg+'</svg></div>';
    }
    let measHtml='';
    if(time){
      const vals=pts.map(p=>p.values[active.i][0]),u=active.unit;
      const mn=active.low,mx=active.high,pp=mx-mn;
      let sumAvg=0;for(let j=1;j<pts.length;j++)sumAvg+=(pts[j].x-pts[j-1].x)*(vals[j]+vals[j-1])/2;
      const avg=sumAvg/(pts.at(-1).x-pts[0].x||1);
      const chips=[
        ['CH'+(active.i+1)+' Auto',''],
        ['Min',schFmt(mn,u)],['Max',schFmt(mx,u)],['Vpp',schFmt(pp,u)],['Avg',schFmt(avg,u)],['RMS',schFmt(active.rms,u)]
      ];
      if(pp>1e-9){
        const mid=(mn+mx)/2,rises=[],falls=[];
        for(let j=1;j<vals.length;j++){
          if(vals[j-1]<mid&&vals[j]>=mid){
            const tx=pts[j-1].x+(pts[j].x-pts[j-1].x)*(mid-vals[j-1])/(vals[j]-vals[j-1]);
            rises.push(tx);
          }else if(vals[j-1]>mid&&vals[j]<=mid){
            const tx=pts[j-1].x+(pts[j].x-pts[j-1].x)*(mid-vals[j-1])/(vals[j]-vals[j-1]);
            falls.push(tx);
          }
        }
        if(rises.length>=2){
          const per=(rises.at(-1)-rises[0])/(rises.length-1);
          if(per>0){
            chips.push(['Freq',schFmt(1/per,'Hz')],['Period',schFmt(per,'s')]);
            const fAfter=falls.find(t=>t>rises[0]&&t<rises[1]);
            if(fAfter!=null)chips.push(['Duty',(100*(fAfter-rises[0])/per).toFixed(1)+'%']);
          }
        }
        const lo10=mn+.1*pp,hi90=mn+.9*pp;
        let t10=null,tRise=null,t90=null,tFall=null,maxSr=0;
        for(let j=1;j<vals.length;j++){
          const dt=pts[j].x-pts[j-1].x;
          if(dt>0)maxSr=Math.max(maxSr,Math.abs(vals[j]-vals[j-1])/dt);
          if(t10==null&&vals[j-1]<lo10&&vals[j]>=lo10)t10=pts[j-1].x+dt*(lo10-vals[j-1])/(vals[j]-vals[j-1]);
          else if(t10!=null&&tRise==null&&vals[j-1]<hi90&&vals[j]>=hi90)tRise=pts[j-1].x+dt*(hi90-vals[j-1])/(vals[j]-vals[j-1])-t10;
          if(t90==null&&vals[j-1]>hi90&&vals[j]<=hi90)t90=pts[j-1].x+dt*(hi90-vals[j-1])/(vals[j]-vals[j-1]);
          else if(t90!=null&&tFall==null&&vals[j-1]>lo10&&vals[j]<=lo10)tFall=pts[j-1].x+dt*(lo10-vals[j-1])/(vals[j]-vals[j-1])-t90;
        }
        if(tRise>0)chips.push(['Rise 10–90%',schFmt(tRise,'s')],['12b settle',schFmt(tRise*(9.0109/2.1972),'s')]);
        if(tFall>0)chips.push(['Fall 90–10%',schFmt(tFall,'s')]);
        if(maxSr>0)chips.push(['Slew',schFmt(maxSr,u+'/s')]);
        const vEnd=vals.at(-1),over=vEnd>mn+.5*pp?100*(mx-vEnd)/pp:0;
        if(over>0.5&&over<80)chips.push(['Over',over.toFixed(1)+'%']);
      }
      measHtml='<div data-scope-meas style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:4px;font-size:11px;color:#cbd5e1">'+
        chips.map(([k,v],idx)=>idx?'<span>'+k+' <b>'+v+'</b></span>':'<span style="color:'+colors[active.i]+'"><b>'+k+':</b></span>').join(' ')+'</div>';
    }else if(ac){
      const mags=pts.map(p=>p.values[active.i][0]),phs=pts.map(p=>p.values[active.i][1]);
      let pkIdx=0;for(let j=1;j<mags.length;j++)if(mags[j]>mags[pkIdx])pkIdx=j;
      const pk=mags[pkIdx],pkDb=20*Math.log10(Math.max(1e-15,pk)),cut=pk/Math.SQRT2;
      let fLo=null,fHi=null,f0db=null,pm=null,f180=null,gm=null;
      for(let j=pkIdx;j>0;j--)if(mags[j]>=cut&&mags[j-1]<cut){fLo=pts[j-1].x+(pts[j].x-pts[j-1].x)*(cut-mags[j-1])/(mags[j]-mags[j-1]);break;}
      for(let j=pkIdx+1;j<mags.length;j++)if(mags[j-1]>=cut&&mags[j]<cut){fHi=pts[j-1].x+(pts[j].x-pts[j-1].x)*(cut-mags[j-1])/(mags[j]-mags[j-1]);break;}
      for(let j=1;j<mags.length;j++){
        if(f0db==null&&mags[j-1]>=1&&mags[j]<1){
          const frac=(1-mags[j-1])/(mags[j]-mags[j-1]);
          f0db=pts[j-1].x+(pts[j].x-pts[j-1].x)*frac;
          const ph=phs[j-1]+(phs[j]-phs[j-1])*frac;
          pm=((180+ph+540)%360)-180;
        }
        if(f180==null&&((phs[j-1]<0&&phs[j]>0&&phs[j-1]<-90)||(phs[j-1]>0&&phs[j]<0&&phs[j-1]>90))){
          f180=Math.sqrt(pts[j-1].x*pts[j].x);
          gm=-20*Math.log10(Math.max(1e-15,(mags[j-1]+mags[j])/2));
        }
      }
      const chips=[['CH'+(active.i+1)+' AC',''],['Peak',pkDb.toFixed(1)+' dB @ '+schFmt(pts[pkIdx].x,'Hz')]];
      if(fLo)chips.push(['f_L (−3 dB)',schFmt(fLo,'Hz')]);
      if(fHi)chips.push(['f_H (−3 dB)',schFmt(fHi,'Hz')]);
      if(fLo&&fHi)chips.push(['BW',schFmt(fHi-fLo,'Hz')]);
      if(f0db!=null)chips.push(['f_c (0 dB)',schFmt(f0db,'Hz')],['PM',pm.toFixed(1)+'°']);
      if(f180!=null)chips.push(['GM',gm.toFixed(1)+' dB']);
      const gd=gdCache[active.i];
      if(gd?.length){
        const pb=gd.filter((_,j)=>mags[j]>=cut);
        chips.push(['τ_g',schFmt(gd[pkIdx],'s')]);
        if(pb.length>1)chips.push(['Δτ_g',schFmt(Math.max(...pb)-Math.min(...pb),'s')]);
      }
      const fNyq=(typeof dspState!=='undefined'&&dspState?.fs>0?dspState.fs:48000)/2;
      if(fNyq>=pts[0].x&&fNyq<=pts.at(-1).x){
        const nx=X(fNyq).toFixed(1);
        svg+='<path d="M'+nx+' 18V191" stroke="#38bdf8" stroke-dasharray="4 3" opacity=".65"/><text x="'+nx+'" y="14" text-anchor="middle" font-size="9" fill="#38bdf8">f_s/2</text>';
        const idx=pts.findIndex(p=>p.x>=fNyq);
        const mNyq=idx>0?mags[idx-1]+(mags[idx]-mags[idx-1])*(fNyq-pts[idx-1].x)/(pts[idx].x-pts[idx-1].x):mags[0];
        chips.push(['Atten @ f_s/2',(20*Math.log10(Math.max(1e-15,pk/Math.max(1e-15,mNyq)))).toFixed(1)+' dB']);
      }
      if(math?.mode==='diff'&&ch0&&ch1){
        let dPk=0;for(let j=1;j<math.vals.length;j++)if(math.vals[j]>math.vals[dPk])dPk=j;
        const [m1,p1]=pts[dPk].values[0],[m2,p2]=pts[dPk].values[1];
        const cm=0.5*Math.hypot(m1*Math.cos(p1*Math.PI/180)+m2*Math.cos(p2*Math.PI/180),m1*Math.sin(p1*Math.PI/180)+m2*Math.sin(p2*Math.PI/180));
        const dMag=Math.max(1e-15,math.vals[dPk]);
        chips.push(['Diff Peak',(20*Math.log10(dMag)).toFixed(1)+' dB'],['CMRR',Math.min(140,20*Math.log10(dMag/Math.max(1e-15,cm))).toFixed(1)+' dB']);
      }
      measHtml='<div data-scope-meas style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:4px;font-size:11px;color:#cbd5e1">'+
        chips.map(([k,v],idx)=>idx?'<span>'+k+' <b>'+v+'</b></span>':'<span style="color:'+colors[active.i]+'"><b>'+k+':</b></span>').join(' ')+'</div>';
    }
    const mathWarn=(mathMode==='diff'||mathMode==='power'||mathMode==='xy')&&!(ch0&&ch1)?' · Math/XY requires CH1 & CH2':'';
    box.innerHTML='<div class="st-legend">'+legend+'</div>'+stepBar+'<svg viewBox="0 0 990 226" role="img" aria-label="Four channel '+s.mode+' plot" fill="#aabaca" font-size="12">'+svg+
      '<path data-a stroke="#ddefff"/><path data-b stroke="#ffce88" stroke-dasharray="4 3"/></svg>'+
      '<div class="st-cursors"><label>A <input type="range" aria-label="Cursor A"></label><label>B <input type="range" aria-label="Cursor B"></label><output></output></div>'+
      measHtml+fftHtml+xyHtml+
      '<small>'+warning+' '+pts.length+' samples · '+(ac?'Log frequency · unit excitation':time?'Adaptive step · '+(trig?'orange line marks t = 0':'full window'):temp?'DC temperature sweep (°C)':'DC parameter sweep')+(ref?' · dashed baseline':baseline?' · baseline needs matching axes and probes':'')+mathWarn+'</small>';
    const [a,b]=box.querySelectorAll('input'),graph=box.querySelector('svg');
    a.max=b.max=pts.length-1;
    function nearest(x){
      let lo=0,hi=pts.length-1;
      while(lo<hi){const mid=(lo+hi)>>1;if(X(pts[mid].x)<x)lo=mid+1;else hi=mid;}
      return lo&&Math.abs(X(pts[lo-1].x)-x)<Math.abs(X(pts[lo].x)-x)?lo-1:lo;
    }
    a.value=nearest(trig?X(trig):286);b.value=nearest(698);
    function inspect(){
      const l=pts[a.value],r=pts[b.value],dx=r.x-l.x;
      box.querySelector('[data-a]').setAttribute('d','M'+X(l.x)+' 18V191');
      box.querySelector('[data-b]').setAttribute('d','M'+X(r.x)+' 18V191');
      box.querySelector('output').textContent='A '+fmt(l.x-trig)+' · B '+fmt(r.x-trig)+' · Δ '+fmt(dx)+(time&&dx?' · 1/Δt '+schFmt(Math.abs(1/dx),'Hz'):'');
      for(const {i,unit} of channels){
        const y=gdMode?gdCache[i][a.value]:l.values[i][phase?1:0],z=gdMode?gdCache[i][b.value]:r.values[i][phase?1:0];
        const show=v=>phase?icFmt(v)+'°':gdMode?schFmt(v,'s'):schFmt(v,unit);
        box.querySelector('[data-read="'+i+'"]').textContent='A '+show(y)+' · Δ '+show(z-y);
      }
      if(math){
        const y=math.vals[a.value],z=math.vals[b.value];
        const el=box.querySelector('[data-read="math"]');
        if(el)el.textContent='A '+schFmt(y,math.unit)+' · Δ '+schFmt(z-y,math.unit);
      }
    }
    a.oninput=b.oninput=inspect;
    graph.onpointerdown=graph.onpointermove=e=>{
      if(!e.buttons&&e.type==='pointermove')return;
      const rect=graph.getBoundingClientRect();
      (e.shiftKey?b:a).value=nearest(990*(e.clientX-rect.left)/rect.width);inspect();
    };
    inspect();
    const dspBtn=box.querySelector('[data-send-dsp]');
    if(dspBtn&&fftInfo)dspBtn.onclick=()=>{
      if(typeof dspState==='undefined'||typeof dspGo!=='function')return;
      dspState.fs=Math.max(100,Math.round(fftInfo.fs));
      dspState.fir.fp=Math.max(10,Math.round(fftInfo.f0));
      dspState.iir.fc=Math.max(10,Math.round(fftInfo.f0));
      dspState.bitsIn=Math.max(4,Math.min(24,Math.round(Math.max(4,fftInfo.enob))));
      dspSaveStorage();dspGo('sandbox');
    };
  }
  return {plot};
})();
