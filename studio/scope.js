// Synchronized four-channel display with physical time/frequency coordinates.
const StudioScope=(()=>{
  const {colors,clamp}=StudioParts;
  function plot(box,s,m,run,baseline){
    const ac=s.mode==='ac',time=s.mode==='time',pts=run.points;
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
    const axis=ac?'Hz':time?'s':StudioParts.types[m.parts.find(p=>p.id===s.sweep).t][1];
    const fmt=x=>schFmt(x,axis);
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
    const phase=ac&&s.phase;
    const ref=baseline&&baseline.mode===s.mode&&baseline.probes.join()===s.probes.join()&&baseline.points[0].x===pts[0].x&&baseline.points.at(-1).x===pts.at(-1).x?baseline.points:null;
    let svg='',legend='';
    const lim={};
    for(const unit of ['V','A']){
      const items=channels.filter(c=>c.unit===unit);
      if(!items.length)continue;
      let lo=Infinity,hi=-Infinity;
      for(const c of items)for(const row of ref?pts.concat(ref):pts){
        const y=row.values[c.i]?.[phase?1:0];
        if(Number.isFinite(y)){lo=Math.min(lo,y);hi=Math.max(hi,y);}
      }
      const pad=(hi-lo||Math.abs(hi)||1)*.08;
      if(phase){lo=-180;hi=180;}else{lo-=pad;hi+=pad;}
      lim[unit]=v=>18+173*(hi-v)/(hi-lo);
      for(let j=0;j<=4;j++){
        const v=hi-j*(hi-lo)/4,right=unit==='A';
        svg+='<text x="'+(right?916:69)+'" text-anchor="'+(right?'start':'end')+'" y="'+(22+j*43.25)+'">'+(phase?icFmt(v)+'°':schFmt(v,unit))+'</text>';
      }
    }
    for(let i=0;i<=4;i++){
      const t=xmin+span*i/4,x=80+i*206;
      svg+='<path d="M80 '+(18+i*43.25)+'H904M'+x+' 18V191" stroke="#253849"/><text x="'+x+'" y="213" text-anchor="middle">'+fmt((ac?Math.exp(t):t)-trig)+'</text>';
    }
    if(trig)svg+='<path d="M'+X(trig)+' 18V191" stroke="#fd995b" stroke-dasharray="4 3"/>';
    for(const c of channels){
      const {i,unit,name,low,high,rms}=c;
      for(const rows of ref?[ref,pts]:[pts]){
        const d=rows.map((row,j)=>(j?'L':'M')+X(row.x).toFixed(2)+' '+lim[unit](row.values[i][phase?1:0]).toFixed(2)).join(' ');
        svg+='<path d="'+d+'" fill="none" stroke="'+colors[i]+'" stroke-width="2" '+(rows===ref?'stroke-dasharray="5 4" opacity=".55"':'')+'/>';
      }
      legend+='<div style="color:'+colors[i]+'">CH'+(i+1)+' · '+esc(name)+' <b data-read="'+i+'"></b><small>'+
        (time?'p-p '+schFmt(high-low,unit)+' · RMS '+schFmt(rms,unit):'Max '+schFmt(high,unit))+'</small></div>';
    }
    box.innerHTML='<div class="st-legend">'+legend+'</div><svg viewBox="0 0 990 226" role="img" aria-label="Four channel '+s.mode+' plot" fill="#aabaca" font-size="12">'+svg+
      '<path data-a stroke="#ddefff"/><path data-b stroke="#ffce88" stroke-dasharray="4 3"/></svg>'+
      '<div class="st-cursors"><label>A <input type="range" aria-label="Cursor A"></label><label>B <input type="range" aria-label="Cursor B"></label><output></output></div>'+
      '<small>'+warning+' '+pts.length+' samples · '+(ac?'Log frequency · unit excitation':time?'Adaptive step · '+(trig?'orange line marks t = 0':'full window'):'DC parameter sweep')+(ref?' · dashed baseline':baseline?' · baseline needs matching axes and probes':'')+'</small>';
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
        const y=l.values[i][phase?1:0],z=r.values[i][phase?1:0],show=v=>phase?icFmt(v)+'°':schFmt(v,unit);
        box.querySelector('[data-read="'+i+'"]').textContent='A '+show(y)+' · Δ '+show(z-y);
      }
    }
    a.oninput=b.oninput=inspect;
    graph.onpointerdown=graph.onpointermove=e=>{
      if(!e.buttons&&e.type==='pointermove')return;
      const rect=graph.getBoundingClientRect();
      (e.shiftKey?b:a).value=nearest(990*(e.clientX-rect.left)/rect.width);inspect();
    };
    inspect();
  }
  return {plot};
})();
