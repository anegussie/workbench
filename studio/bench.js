// DC overlays use only the bias solution, even when the current plot is AC.
const StudioBench=(()=>{
  const {clone,types,pins}=StudioParts;
  const fields={
    C:[['esr','ESR · Ω'],['esl','ESL · H'],['biasLoss','Capacitance loss at bias · %',0,99],['ripple','RMS ripple limit · A']],
    L:[['dcr','DCR · Ω'],['isat','Saturation limit · A'],['srf','Self-resonance · Hz']],
    M:[['ron','Switch R on · Ω'],['cgs','Gate-source capacitance · F'],['qg','Gate charge · C']],
    O:[['gbw','Gain bandwidth · Hz'],['slew','Slew rate · V/s'],['vos','Input offset · V',-1e3],['en','White noise · V/√Hz'],['rail','Symmetric supply · ±V']],
    U:[['drop','Dropout · V'],['iq','Quiescent current · A'],['minC','Required output C · F']]
  };
  const notes={
    M:'R on replaces square law with a threshold switch. Gate charge is for sizing only.',
    C:'Loss is fixed at the chosen bias. Enter it from the dielectric curve.',
    L:'Saturation and self-resonance are review limits.',
    O:'One pole. The smaller of swing and supply limits clips the output.',
    U:'Linear regulator with implicit ground. Checks minimum capacitance only, not loop stability.'
  };
  function stress(s,p,b){
    const v=b.d[p.id][0],i=b.i[p.id][0],power=v*i;
    const heat=p.t==='U'?(b.v[p.ctrl][0]-v)*Math.max(0,-i)+b.v[p.ctrl][0]*(p.iq||0):Math.max(0,power);
    const temp=p.theta?(s.ambient??25)+heat*p.theta:null;
    const limits=[[Math.abs(v),p.maxV,'V'],[Math.abs(i),p.maxA,'A'],[p.t==='U'?heat:Math.abs(power),p.limit,'W'],[Math.abs(i),p.isat,'A']].filter(r=>r[1]);
    const ratio=limits.length?Math.max(...limits.map(([x,y])=>x/y)):null;
    const danger=ratio>1+1e-9||temp!=null&&p.tmax&&temp>p.tmax;
    return {v,i,power,heat,temp,ratio,danger,limits};
  }
  function mosOp(p,b,ambient=25){
    if(!b||!'MF'.includes(p.t))return null;
    const sgn=p.t==='F'?-1:1;
    const vg=b.v[p.ctrl]?.[0]??0, vs=b.v[p.b]?.[0]??0, vd=b.v[p.a]?.[0]??0;
    const dBody=p.t==='M'&&p.gamma?p.gamma*(Math.sqrt(0.7+Math.max(0,vs))-Math.sqrt(0.7)):0;
    const vthEff=(p.vt||0)+dBody;
    const vgs=sgn*(vg-vs), vds=sgn*(vd-vs), vov=vgs-vthEff, id=Math.abs(b.i[p.id]?.[0]||0);
    const region=vov<=1e-4?'CUT':vds>=vov?'SAT':'TRI';
    const gm=vov>1e-4?p.v*Math.min(vov,Math.max(0,vds))*(1+(p.lambda||0)*Math.abs(vds)):0;
    const gmid=id>1e-12?gm/id:0, headroom=vds-Math.max(0,vov);
    const ro=p.lambda&&id>1e-12?1/(p.lambda*id):Infinity, gmro=Number.isFinite(ro)?gm*ro:Infinity;
    const cgs=p.cgs||(p.w&&p.l?(2/3)*8.5e-15*p.w*p.l*(p.mult||1):0);
    const cgd=p.cgd||(p.w?0.35e-15*p.w*(p.mult||1):0);
    const ftHz=(cgs+cgd)>0&&gm>0?gm/(2*Math.PI*(cgs+cgd)):0;
    const vnNv=gm>1e-12?Math.sqrt(4*1.380649e-23*(ambient+273.15)*(2/3)/gm)*1e9:0;
    return {vgs,vds,vov,vthEff,id,region,gm,gmid,headroom,ro,gmro,cgs,cgd,ftHz,vnNv};
  }
  function overlay(svg,s,m,run){
    if(!run||!s.layer||s.layer==='off')return;
    const b=run.bias;
    let html='';
    function badge(x,y,label,col='#85ebdc'){
      const w=label.length*7.4+14;
      html+='<g transform="translate('+x+' '+y+')"><rect x="'+(-w/2)+'" y="-11" width="'+w+'" height="21" rx="5" fill="#0b1824eb" stroke="'+col+'" stroke-width="1.2"/><text y="4" font-size="12.5" font-weight="600" text-anchor="middle" fill="'+col+'">'+esc(label)+'</text></g>';
    }
    if(s.layer==='icop'){
      for(const p of m.parts){
        const op=mosOp(p,b,s.ambient??25); if(!op)continue;
        const tight=op.region==='SAT'&&op.headroom<0.1;
        const tag=tight?'SAT!':op.region;
        const lbl=op.region==='CUT'?'CUT · Vov '+schFmt(op.vov,'V'):tag+' · gm '+schFmt(op.gm,'S')+' · '+(op.headroom>=0?'+':'')+schFmt(op.headroom,'V');
        const col=op.region==='SAT'?(tight?'#fbbf24':'#4ade80'):op.region==='TRI'?'#ff8e73':'#94a3b8';
        badge(p.x+78,p.y+38,lbl,col);
      }
      svg.insertAdjacentHTML('beforeend','<g pointer-events="none" data-overlay="icop">'+html+'</g>');
      return;
    }
    const failed=s.layer==='alerts'?review(s,m,run,null,null).filter(r=>r.status==='Fail').map(r=>r.id):[];
    if(s.layer==='volts'||s.layer==='all'){
      for(const [name,keys] of m.groups){
        const k=keys.find(k=>k.startsWith(name==='0'?'G':'J'))||keys[0];
        const [x,y]=m.coords[k];
        badge(x,y+(name==='0'?42:-48),schFmt(b.v[name][0],'V'));
      }
    }
    if(s.layer!=='volts')for(const p of m.parts){
      const q=stress(s,p,b),obj=s.parts.find(o=>o.id===p.id);
      const {a,b:end}=pins(obj),side=end?a[0]===end[0]:a[1]!==p.y;
      const arrow=end?(side?(a[1]<end[1]?'↓↑':'↑↓'):(a[0]<end[0]?'→←':'←→')):'';
      const marginTxt=q.ratio==null?'Unrated':q.ratio>1?'−'+icFmt(100*(q.ratio-1))+'% over':'+'+icFmt(100*(1-q.ratio))+'% margin';
      const shown={all:(q.i?(end?arrow[+(q.i<0)]:'')+' ':'')+schFmt(Math.abs(q.i),'A')+' · '+schFmt(p.t==='U'?q.heat:q.power,'W'),
        amps:(q.i?(end?arrow[+(q.i<0)]:q.i<0?'out':'in')+' ':'')+schFmt(Math.abs(q.i),'A'),
        watts:schFmt(p.t==='U'?q.heat:q.power,'W'),thermal:q.temp==null?'No θ':icFmt(q.temp)+' °C',
        limits:q.ratio==null?'Unrated':icFmt(100*q.ratio)+'% used',
        margin:marginTxt,
        alerts:q.danger?'Over limit':failed.includes(p.id)?'Review':''}[s.layer];
      if(shown)badge(p.x+(side?74:0),p.y+(side?38:58),shown,q.danger||s.layer==='alerts'?'#ff8e73':
        q.ratio>=.8?'#ffcc78':q.ratio==null?'#a6bfd7':'#85ebdc');
    }
    svg.insertAdjacentHTML('beforeend','<g pointer-events="none" data-overlay="'+s.layer+'">'+html+'</g>');
  }
  function details(p,s,m,b){
    if(!b)return '';
    const q=stress(s,m.parts.find(o=>o.id===p.id),b);
    let text='P = V × I = '+schFmt(q.power,'W');
    if(p.t==='R'&&p.v)text+=' · I = V / R = '+schFmt(q.i,'A');
    if(p.t==='C')text+=' · Effective C = '+schFmt(p.v*(1-(p.biasLoss||0)/100),'F');
    if(p.t==='M'&&p.qg){
      const ctrl=m.names[p.id+'.ctrl'];
      const inputs=[ctrl,...m.parts.filter(a=>a.t==='R'&&(a.a===ctrl||a.b===ctrl)).map(a=>a.a===ctrl?a.b:a.a)];
      const gate=m.parts.find(a=>a.t==='V'&&a.shape==='Pulse'&&inputs.includes(a.a));
      if(gate)text+='<br>Gate drive · Qg × f = '+schFmt(p.qg*gate.hz,'A')+' assuming one gate cycle per '+gate.id+' pulse.';
    }
    if(p.t==='U'){
      const vin=b.v[m.names[p.id+'.ctrl']][0],input=vin*(-q.i+(p.iq||0));
      text+=' · Loss '+schFmt(q.heat,'W')+(input>0?' · Efficiency '+icFmt(-100*q.power/input)+'%':'');
    }
    if(q.temp!=null)text+=' · T ≈ ambient + P × θ = '+icFmt(q.temp)+' °C';
    for(const [v,lim,u] of q.limits)text+='<br>'+schFmt(lim-v,u)+' margin · '+icFmt(v/lim*100)+'% used';
    if(!'VIEO'.includes(p.t)){
      const min=[[Math.abs(q.v),'V'],[Math.abs(q.i),'A'],[q.heat,'W']].filter(([v])=>v>1e-12);
      if(min.length)text+='<br>80% DC sizing guideline · ≥ '+min.map(([x,u])=>schFmt(x/.8,u)).join(', ')+'. Verify peaks separately.';
    }
    return '<small>'+text+'</small>';
  }
  // Search logarithmically on either side of the current value, then bisect
  // the closest bracket. Always evaluate preferred values in the full graph.
  function size(s,p,index,goal){
    if(p.locked||!(p.v>0))throw Error('Unlock a positive component first.');
    const a=clone(s),q=a.parts.find(x=>x.id===p.id),t=a.targets[index];
    if(t.type==='droop')throw Error('Use Optimize for transient targets.');
    const measure=v=>{q.v=v;return StudioDesign.measure(a);};
    const error=v=>measure(v).values[index]-goal;
    let low=p.v,high=p.v,left=error(low),right=left,lo,hi;
    if(left===0)lo=hi=p.v;
    for(let k=0;k<24&&!lo;k++){
      const l=low/2,h=high*2;
      if(l>=1e-18)try{
        const y=error(l);if(y*left<=0){lo=l;hi=low;break;}
        left=y;low=l;
      }catch{left=NaN;}
      if(h<=1e12)try{
        const y=error(h);if(y*right<=0){lo=high;hi=h;break;}
        right=y;high=h;
      }catch{right=NaN;}
    }
    if(!lo)throw Error('No crossing nearby. Check the target and the part controlling it.');
    const sign=error(lo);
    for(let j=0;j<38;j++){
      const mid=Math.sqrt(lo*hi);
      if(sign*error(mid)<=0)hi=mid;else lo=mid;
    }
    const ideal=Math.sqrt(lo*hi);
    if(Math.abs(error(ideal))>1e-5*Math.max(1e-10,Math.abs(goal)))throw Error('No continuous solution found.');
    const d=10**Math.floor(Math.log10(ideal));
    const e96=[.1,1,10].flatMap(k=>ANA_E96.map(r=>+(r*d*k).toPrecision(8))).sort((a,b)=>Math.abs(a-ideal)-Math.abs(b-ideal));
    const options=[['Calculated',ideal],['E24',StudioDesign.nearby(ideal,0)[0]],['E96',e96[0]],['E96',e96[1]]];
    return options.filter(([,v])=>v>=1e-18&&v<=1e12).map(([name,v])=>({name,v,result:measure(v)}));
  }
  function sizing(panel,s,p,edit){
    if(!p||!'RCL'.includes(p.t))return;
    const specs=s.targets||[];
    const box=document.createElement('details');
    box.innerHTML='<summary>Size '+p.id+' to a target</summary>';
    panel.querySelector('[data-variation]').before(box);
    if(!specs.length||p.locked){box.innerHTML+='<small>'+(p.locked?'Unlock under Design variation.':'Add a measurement in Targets first.')+'</small>';return;}
    box.innerHTML+='<label>Measurement<select>'+specs.map((t,i)=>icOption(i,StudioDesign.fields[t.type]+' · '+t.id,0)).join('')+'</select></label>'+
      '<label>Desired value<input data-size="goal"></label><button data-size="solve">Calculate</button><div data-size="results"></div>';
    const sel=box.querySelector('select'),inp=box.querySelector('input'),out=box.querySelector('div');
    const unit=()=>StudioDesign.targetUnit(specs[sel.value],s);
    sel.onchange=()=>{
      const {lo,hi}=specs[sel.value];
      inp.value=lo!=null&&hi!=null?(lo+hi)/2:lo??hi;
      inp.parentNode.firstChild.textContent='Desired · '+unit();out.replaceChildren();
    };
    sel.onchange();inp.oninput=()=>out.replaceChildren();
    box.querySelector('button').onclick=()=>{
      const goal=StudioDesign.parse(inp.value),i=+sel.value;
      try{
        if(!Number.isFinite(goal))throw Error('Enter a numeric target.');
        const choices=size(s,p,i,goal);
        out.innerHTML=choices.map(({v,result:r,name},j)=>{
          const x=r.values[i];
          return '<div class="st-readout"><b>'+name+' · '+schFmt(v,types[p.t][1])+'</b><small>'+schFmt(x,unit())+' · '+(goal?icFmt(100*(x-goal)/Math.abs(goal))+'% error':schFmt(x,unit())+' error')+'</small>'+
            '<button data-choice="'+j+'">Apply</button> <span class="sd-'+(r.pass?'ok':'fail')+'">'+(r.pass?'Pass':'Review')+'</span></div>';
        }).join('');
        out.querySelectorAll('button').forEach(el=>el.onclick=()=>edit(()=>p.v=choices[+el.dataset.choice].v));
      }catch(e){out.textContent=e.message;}
    };
  }
  function review(s,m,run,result,study){
    const rows=[];
    const row=(check,status,text,id,fix)=>rows.push({check,status,text,id,fix});
    if(m.faults.length)m.faults.forEach(f=>row('Circuit','Fail',f.text,f.id));
    else row('Connectivity','Pass',m.parts.length+' parts · '+Object.keys(m.nets).length+' nets');
    if(!s.targets?.length)row('Targets','Missing','Define bounds under Targets.');
    else if(result){
      s.targets.forEach((t,i)=>row(StudioDesign.fields[t.type],result.margins[i]<0?'Fail':'Pass',
        schFmt(result.margins[i],StudioDesign.targetUnit(t,s))+' margin'+(result.margins[i]<0?' · Check Diagnostics for corrections.':''),t.id));
      row('Tolerances',study?study.ok?'Pass':'Review':'Missing',study?.text||'Run a study for this design.');
    }else row('Targets','Missing','Resolve circuit or target errors first.');
    if(!run)return rows;
    for(const err of run.issues)row('Rating','Fail',err.text,err.id);
    const b=run.bias;
    for(const p of m.parts){
      if('VIE'.includes(p.t))continue;
      const {id,t}=p,q=stress(s,p,b);
      if(!q.limits.length)row('Ratings','Missing','Set applicable voltage, current and power limits.',id);
      for(const [v,lim,u] of q.limits){
        if(v>lim*(1+1e-9))continue;
        row('DC '+({W:'power',A:'current',V:'voltage'})[u],v>=.8*lim?'Review':'Pass',
          schFmt(v,u)+' of '+schFmt(lim,u)+(v>=.8*lim?' · Check derating and peaks.':''),id);
      }
      if(p.theta&&p.tmax)row('DC temperature',q.temp>p.tmax?'Fail':q.temp>p.tmax-10?'Review':'Pass',
        icFmt(q.temp)+' °C · '+icFmt(p.tmax-q.temp)+' °C margin. Check thermal path.',id);
      else if(q.heat>0&&!'O'.includes(t))row('Temperature','Missing','Enter thermal resistance and temperature limit.',id);
      if(t==='O'&&(!p.gbw||!p.slew||!p.rail))row('Amplifier model','Missing','Specify bandwidth, slew and supplies.',id);
      if(t==='M'||t==='F'){
        const mop=mosOp(p,b);
        if(mop&&mop.region==='TRI')row('MOSFET region','Review',id+' is in triode (Vds−Vdsat = '+schFmt(mop.headroom,'V')+'). Check bias headroom.',id);
      }
      if(t==='M'&&(!p.ron||!p.cgs))row('NMOS model','Review','Confirm on-state behavior and gate capacitance.',id);
      if(t==='L'&&s.mode==='ac'&&p.srf&&s.end>=p.srf)row('Inductor model','Review','Sweep reaches self-resonance. Verify with impedance data.',id);
      if(t==='C'&&!p.esr)row('Capacitor model','Review','Ideal ESR. Check dielectric, bias and ESR.',id);
      if(t==='U'){
        const avail=b.v[p.ctrl][0]-p.v-(p.drop||0);
        row('Dropout',avail<0?'Fail':'Pass',schFmt(avail,'V')+' headroom after dropout.',id);
        if(q.i>1e-10)row('Reverse drive','Review','Regulator sinks current in this ideal model. Verify reverse protection.',id);
        const caps=m.parts.filter(o=>o.t==='C'&&[o.a,o.b].includes(p.a)&&[o.a,o.b].includes('0'));
        const c=caps.reduce((v,o)=>v+o.v*(1-(o.biasLoss||0)/100),0);
        const change=caps.find(o=>!o.locked);
        let fix;
        if(change&&c<p.minC){
          const ideal=change.v+(p.minC-c)/(1-(change.biasLoss||0)/100);
          const value=StudioDesign.nearby(ideal).find(v=>v>=ideal&&v<=1e12);
          if(value)fix={id:change.id,value};
        }
        row('Decoupling',!p.minC?'Missing':c<p.minC?'Fail':'Pass',schFmt(c,'F')+' to ground. '+(p.minC?'Minimum '+schFmt(p.minC,'F')+'.':'Enter required output capacitance.')+
          (c<p.minC?' Add effective capacitance and verify stability.':''),id,fix);
      }
    }
    const mGroups=new Map();
    for(const p of m.parts)if('MF'.includes(p.t)&&p.match){(mGroups.get(p.match)??mGroups.set(p.match,[]).get(p.match)).push(p);}
    for(const [grp,list] of mGroups){
      if(list.length>=2&&list.some(p=>p.t!==list[0].t||(p.l||0)!==(list[0].l||0)))
        row('Match group','Fail','Match group '+grp+' has mismatched device type or channel length L.',list[0].id);
    }
    if(!rows.some(r=>r.check==='Rating'||r.check.startsWith('DC ')))row('DC ratings','Missing','No component ratings checked.');
    return rows;
  }
  return {fields,notes,stress,mosOp,details,overlay,size,sizing,review};
})();
