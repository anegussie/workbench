// IC design studies. All inputs, plots and imports stay in this browser.
const icCandidateUndo=new WeakMap();
function icTable(head,rows){
  return '<div class="scroll-x"><table class="pb-table"><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(x=>'<td>'+(x&&typeof x==='object'&&typeof x.html==='string'?x.html:esc(x))+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function icNumber(group,k,label,unit,value,min=0,max=1e9,step='any'){
  return '<label>'+esc(label)+'<span class="ic-input"><input type="number" aria-label="'+esc(label)+'" data-'+group+'="'+k+'" value="'+esc(value)+'" min="'+min+'" max="'+max+'" step="'+step+'" required><small>'+unit+'</small></span></label>';
}
function icCondition(c){ return c.name+' · '+icFmt(c.vdd)+' V · '+c.temp+' °C'; }
function icSpecs(s){
  const o=s.ota;
  return [['Gain','gainDb',o.targetGain,'dB'],['GBW','gbwMhz',o.targetGbw,'MHz'],['PM','pmDeg',o.targetPm,'°'],['Power','powerUw',o.targetPower,'µW',-1],['Headroom','headMargin',o.targetHead??0.05,'V'],['Swing','swingV',o.targetSwing??0.5,'V'],['Input range','cmV',o.targetCm??0.2,'V'],['PSRR','psrrDb',o.targetPsrr??40,'dB'],['CMRR','cmrrDb',o.targetCmrr??40,'dB']];
}
function icLutDevice(s,type,idUa,wUm,lUm){
  const list=(s.curves||[]).filter(c=>c.type===type);
  const evalRows=rows=>{
    const target=idUa/Math.max(1e-6,wUm), byIdw=rows.slice().sort((a,b)=>a[1]-b[1]);
    let row=byIdw[0];
    if(target>=byIdw.at(-1)[1]) row=byIdw.at(-1);
    else if(target>byIdw[0][1]){
      const i=byIdw.findIndex(r=>r[1]>=target), a=byIdw[i-1], b=byIdw[i], t=(target-a[1])/Math.max(1e-12,b[1]-a[1]);
      row=[0,1,2,3].map(j=>a[j]+t*(b[j]-a[j]));
    }
    return row;
  };
  let row;
  if(list.length>1){
    // Multi-dimensional inverse-distance surrogate across (L, VDS, Temp)
    let wSum=0; row=[0,0,0,0];
    for(const c of list){
      const dL=(c.l-lUm)/Math.max(0.05,lUm), dV=(c.vds-s.values.drain)/Math.max(0.2,s.values.vdd), dT=(c.temp-s.values.temp)/100;
      const w=1/(dL*dL+0.5*dV*dV+0.5*dT*dT+1e-4), r=evalRows(c.rows);
      wSum+=w; for(let j=0;j<4;j++) row[j]+=w*r[j];
    }
    row=row.map(x=>x/wSum);
  }else{
    const pick=list.length?list[0].rows:s.lut;
    if(!pick||pick.length<2) return null;
    row=evalRows(pick);
  }
  const gm=row[0]*idUa;
  return {gm,ro:row[2]/Math.max(1e-6,gm)*1000,ft:row[3]};
}
function icOtaBodeAt(s,freqs,ev=icEvaluateOta(s)){
  return freqs.map(f=>{
    const [mag,ph]=icOtaShape(ev,f/1e6), k=f/1e3/Math.max(1e-3,ev.fp1Khz);
    return [f,20*Math.log10(Math.max(1e-6,ev.av0*mag/Math.hypot(1,k))),ph-Math.atan(k)*180/Math.PI];
  });
}
// The estimated Bode plot drawn at the pixel width it is shown at, so its 12 px labels stay 12 px. Decades from
// 100 Hz to 1 GHz, gain on the left, phase on the right, and the unity-gain crossover with its phase margin.
function icBodeSvg(s,width){
  const ev=icEvaluateOta(s), W=Math.max(320,Math.round(width||640)), H=260, L=50, R=W-50, T=14, B=H-44, f0=100, f1=1e9;
  const x=f=>L+(R-L)*Math.log10(f/f0)/Math.log10(f1/f0), top=Math.max(100,Math.ceil(ev.gainDb/20)*20), bot=-40;
  const yd=db=>T+(B-T)*(top-Math.max(bot,Math.min(top,db)))/(top-bot), yp=ph=>T+(B-T)*(-Math.max(-180,Math.min(0,ph)))/180;
  const n=Math.min(400,Math.round((R-L)/2)), pts=icOtaBodeAt(s,Array.from({length:n+1},(_,i)=>f0*(f1/f0)**(i/n)),ev);
  const path=k=>pts.map(([f,...v],i)=>(i?'L':'M')+x(f).toFixed(1)+' '+(k?yp(v[1]):yd(v[0])).toFixed(1)).join('');
  const txt=(X,Y,t,c='var(--muted)',a='middle')=>'<text x="'+X+'" y="'+Y+'" fill="'+c+'" text-anchor="'+a+'">'+t+'</text>';
  let g='';
  ['100','1k','10k','100k','1M','10M','100M','1G'].forEach((t,i)=>{ const X=x(100*10**i).toFixed(1);
    g+='<line x1="'+X+'" y1="'+T+'" x2="'+X+'" y2="'+B+'" stroke="var(--border)"/>'+txt(X,B+16,t); });
  for(let d=bot;d<=top;d+=20) g+='<line x1="'+L+'" y1="'+yd(d)+'" x2="'+R+'" y2="'+yd(d)+'" stroke="var(--border)"'+(d===0?' stroke-dasharray="4 3" stroke-width="1.5"':'')+'/>'+txt(L-6,yd(d)+4,d,'var(--cyan)','end');
  for(const p of [0,-45,-90,-135,-180]) g+=txt(R+6,yp(p)+4,p+'°','var(--orange)','start');
  const fu=ev.gbwMhz*1e6, X=x(fu), Y=yp(ev.pmDeg-180), inside=fu>=f0&&fu<=f1;
  const mark=inside?'<line x1="'+X+'" y1="'+T+'" x2="'+X+'" y2="'+B+'" stroke="var(--text)" stroke-dasharray="2 3" opacity=".7"/>'+
    '<line x1="'+X+'" y1="'+yp(-180)+'" x2="'+X+'" y2="'+Y+'" stroke="var(--orange)" stroke-width="3" opacity=".55"/>'+
    '<circle cx="'+X+'" cy="'+yd(0)+'" r="4" fill="var(--cyan)"/><circle cx="'+X+'" cy="'+Y+'" r="4" fill="var(--orange)"/>'+
    txt(X+(X>R-150?-8:8),T+12,'PM '+icFmt(ev.pmDeg)+'° at '+icFmt(ev.gbwMhz)+' MHz','var(--text)',X>R-150?'end':'start'):'';
  return '<p class="ic-bode-key"><span class="ic-key-mag">|A(f)| dB</span> <span class="ic-key-ph">Phase</span> · <i>estimate at TT, '+icFmt(s.values.vdd)+' V, '+icFmt(s.values.temp)+' °C</i> · <i>DC gain '+icFmt(ev.gainDb)+' dB</i></p>'+
    '<svg viewBox="0 0 '+W+' '+H+'" width="'+W+'" height="'+H+'" font-size="12" role="img" aria-label="OTA Bode plot: gain and phase from 100 Hz to 1 GHz, phase margin '+icFmt(ev.pmDeg)+' degrees at '+icFmt(ev.gbwMhz)+' MHz" style="display:block;max-width:100%">'+
    '<rect x="'+L+'" y="'+T+'" width="'+(R-L)+'" height="'+(B-T)+'" fill="var(--bg)"/>'+g+
    '<path d="'+path(0)+'" fill="none" stroke="var(--cyan)" stroke-width="2.2"/><path d="'+path(1)+'" fill="none" stroke="var(--orange)" stroke-width="1.8" stroke-dasharray="5 3"/>'+mark+
    '<rect x="'+L+'" y="'+T+'" width="'+(R-L)+'" height="'+(B-T)+'" fill="none" stroke="var(--border)"/>'+txt((L+R)/2,H-6,'Frequency (Hz)')+'</svg>';
}
function icOtaMargins(s, cases){
  return icSpecs(s).map(([label,key,target,unit,direction=1])=>{
    const worst=cases.reduce((a,b)=>direction*b.r[key]<direction*a.r[key]?b:a);
    return {label,key,target,unit,direction,worst,margin:direction*(worst.r[key]-target)};
  });
}
function icMarginRows(s,rep,baseline=icPinned){
  const pinned=baseline&&icOtaMargins(s,icCheckAll(baseline).otaCorners);
  const results=icCurrentResults(s), tr=results?.stb||results?.trace;
  const simVal={powerUw:results?.power,gainDb:tr&&tr.log&&tr.head.includes('gain_db')?tr.rows[0][tr.head.indexOf('gain_db')]:null,gbwMhz:tr?.unity?tr.unity/1e6:null,pmDeg:tr?.pm??null,swingV:results?.swing??null,cmV:results?.cm??null};
  return icOtaMargins(s,rep.otaCorners).map(({label,key,target,unit,direction,worst,margin},i)=>{
    const fmt=n=>icFmt(n)+' '+unit;
    const row=[label,(direction>0?'≥ ':'≤ ')+fmt(target),fmt(rep.otaCorners[0].r[key]),fmt(worst.r[key]),
      fmt(margin),icCondition(worst.c),pinned?fmt(pinned[i].worst.r[key]):'—'];
    if(tr&&tr.log&&tr.head.includes('gain_db')) row.push(simVal[key]!=null?fmt(simVal[key]):'—');
    return row;
  });
}
function icOtaStudyFields(o){
  const fields={w1:['W1','µm',0.2],l1:['L1','µm',0.05],w2:['W2','µm',0.2],l2:['L2','µm',0.05],
    itail:['Tail current','µA',1],i2:['Stage 2 current','µA',1],cc:['CC','pF',0.05],rz:['RZ','kΩ',0]};
  if(o.topo==='folded'){delete fields.cc;delete fields.rz;}
  return fields;
}
// The sizing knob that moves one spec the most at the case that limits it, and the parts it sizes.
// This probes the same model the checks use, so the outline follows the numbers.
function icLimitingPart(s,check){
  const o=s.ota,at=icApplyCorner(s,check.at);
  const value=ota=>check.dir*icEvaluateOta({...at,ota})[check.key], base=value(o);
  let best=null;
  for(const [param,[label,unit]] of Object.entries(icOtaStudyFields(o))) for(const sign of [1,-1]){
    const to=Math.max(0,o[param]+sign*(param==='rz'?Math.max(0.1,o.rz*0.1):o[param]*0.1));
    const gain=value({...o,[param]:to})-base;
    if(to!==o[param]&&Number.isFinite(gain)&&gain>1e-9&&(!best||gain>best.gain)) best={param,label,unit,gain,raise:to>o[param]};
  }
  if(!best) return null;
  const pair=['M1','M2'],second=o.topo==='miller'?['M5']:['M5','M6'];
  best.parts={w1:pair,l1:pair,w2:second,l2:second,itail:['Itail'],cc:['Cc'],rz:['Rz'],
    i2:o.topo==='miller'?['I2']:o.topo==='folded'?['M3','M4']:second}[best.param];
  return best;
}
// A spec picked through a Fix control, kept so the schematic and the designer explain the same one.
let icSpecPick='';
let icStripOpen=false;
// The part the engineer last selected, shared by every stage that draws the circuit.
let icSelDev='';
function icFocusCheck(checks,chosen){
  const open=checks.filter(c=>c.status!=='pass');
  return checks.find(c=>c.key===chosen)||open.find(c=>c.key===icSpecPick)||open.find(c=>c.status==='fail')||open[0]||null;
}
function icShowLimit(box,s,check){
  const note=box.querySelector('[data-sch-note]');
  if(!check){ note.textContent='Every spec is met at its worst corner. Select one to see what sets it.'; schOutline(box,[],''); return null; }
  const part=icLimitingPart(s,check), gap=icFmt(Math.abs(+check.margin.toPrecision(3)))+(check.unit==='°'?'':' ')+esc(check.unit);
  note.innerHTML='<b>'+esc(check.name)+'</b> '+(check.status==='fail'?'misses its limit by '+gap:check.status==='warn'?'passes by only '+gap:'has '+gap+' of margin')+
    ' at '+esc(icCondition(check.at))+'.'+(part?' Strongest lever: <b>'+(part.raise?'raise ':'lower ')+esc(part.label)+'</b> ('+part.parts.join(', ')+', outlined).':'');
  schOutline(box,part?part.parts:[],check.status);
  return part;
}
// extra: also count the offset limit, which holds at the nominal corner, and the noise limit at its worst corner.
function icFixAdvisor(s,rep,{extra=false}={}){
  const o=s.ota, fields=icOtaStudyFields(o);
  const withExtra=(rows,ota,cases)=>{ if(!extra) return rows; const e=icEvaluateOta({...s,ota}), noisy=icWorstNoise(cases);
    return [...rows,{label:'Offset',key:'sigVos3Mv',target:o.targetOffset,unit:'mV',direction:-1,worst:{r:e},margin:o.targetOffset-e.sigVos3Mv},
      {label:'Noise',key:'noiseUv',target:o.targetNoise,unit:'µVrms',direction:-1,worst:noisy,margin:o.targetNoise-noisy.r.noiseUv}]; };
  const base=withExtra(icOtaMargins(s,rep.otaCorners),o,rep.otaCorners);
  if(base.every(m=>m.margin>=0)) return [];
  const cases=rep.otaCorners.map(({c})=>({c,state:icApplyCorner(s,c)}));
  const candidates=[];
  for(const [param,[label,pUnit,min]] of Object.entries(fields)){
    const from=o[param];
    const values=new Set([0.4,0.5,0.65,0.8,0.9,1.1,1.25,1.5,1.67,2,2.5,3]
      .map(f=>+Math.max(min,(from||0.5)*f).toPrecision(4)));
    for(const to of values){
      if(to===from) continue;
      const ota={...o,[param]:to};
      const tried=cases.map(({c,state})=>({c,r:icEvaluateOta({...state,ota})})), margins=withExtra(icOtaMargins(s,tried),ota,tried);
      if(margins.some(({margin},i)=>!Number.isFinite(margin)||(margin<0&&base[i].margin>=0))) continue;
      const deficit=rows=>rows.reduce((sum,{margin,target})=>sum+Math.max(0,-margin)/Math.max(1e-9,Math.abs(target)),0);
      const gain=deficit(base)-deficit(margins);
      if(gain>1e-9) candidates.push({label,param,from,to,pUnit,ota,margins,gain,
        failures:margins.filter(m=>m.margin<0).length});
    }
  }
  // Prefer the most specifications met, then the smallest remaining deficit.
  // If all targets pass, prefer the smallest relative change.
  return candidates.sort((a,b)=>a.failures-b.failures||(a.failures?b.gain-a.gain:0)||
    Math.abs(a.to-a.from)/(a.from||0.5)-Math.abs(b.to-b.from)/(b.from||0.5)).slice(0,3);
}
// Why each limit misses, worked out at its worst corner from the terms of the estimate, so an engineer (or an AI)
// can see the mechanism before changing anything. Phase costs are each pole's own lag at crossover.
function icExplainOta(s,rep=icCheckAll(s),{path:withPath=true}={}){
  const o=s.ota, f=(x,d=3)=>icFmt(+x.toPrecision(d)), out=[];
  const names={
    miller:{fp2Mhz:'output pole (gm of M5 against its gate capacitance, Cc and the load)',fp3Mhz:'pole of Rz with the M5 gate and Cc',fmMhz:'mirror pole at the M3/M4 gates',
      fq1Mhz:'channel charge delay of the input pair',fq2Mhz:'channel charge delay of M5',fqmMhz:'channel charge delay of the mirror'},
    folded:{fp2Mhz:'folding-node pole (gm of cascode M5 against the capacitance at its source)',fmMhz:'pole of the cascoded NMOS mirror',fcMhz:'second pole of the cascoded mirror',
      fq1Mhz:'channel charge delay of the input pair',fqmMhz:'channel charge delay of the mirror'},
    telescopic:{fp2Mhz:'pole at the source of the NMOS cascode',fmMhz:'pole of the cascoded PMOS mirror',fcMhz:'second pole of the cascoded mirror',
      fq1Mhz:'channel charge delay of the input pair',fqmMhz:'channel charge delay of the mirror'}}[o.topo]||{};
  for(const m of icOtaMargins(s,rep.otaCorners)){
    if(m.margin>=0) continue;
    const cs=icApplyCorner(s,m.worst.c), e=icEvaluateOta(cs), at=icCondition(m.worst.c), terms=[];
    let cause='';
    if(m.key==='gainDb'){
      if(o.topo==='miller'){
        const a2=e.av0/Math.max(1e-9,e.gm1*e.ro1/1000), a1=e.av0/a2;
        cause='Two stages give '+f(20*Math.log10(a1))+' dB (gm1·ro1, λ '+f(icLambdaAt(cs,o.l1))+'/V at L1 '+o.l1+' µm) and '+f(20*Math.log10(a2))+' dB (gm5·ro5, λ '+f(icLambdaAt(cs,o.l2))+'/V at L2 '+o.l2+' µm). Longer channels or less current per device raise ro.';
      } else cause='Gain is gm1 ('+f(e.gm1)+' µS) times the cascoded output resistance ('+f(e.routK/1000)+' MΩ). The devices behind the cascodes set it: longer L1/L2 raise it.';
    } else if(m.key==='gbwMhz'){
      const gbp=o.topo==='miller'?e.gm1/(2*Math.PI*o.cc):e.gm1/(2*Math.PI*o.cl);
      cause='Gain-bandwidth product gm1/(2π·'+(o.topo==='miller'?'Cc':'CL')+') is '+f(gbp)+' MHz with gm1 '+f(e.gm1)+' µS'+(gbp>e.gbwMhz*1.1?', and later poles pull the crossover down to '+f(e.gbwMhz)+' MHz':'')+'. More input-pair current or width raises gm1'+(o.topo==='miller'?'; a smaller Cc raises it too but costs phase margin.':'.');
    } else if(m.key==='pmDeg'){
      const fc=e.gbwMhz;
      for(const [k,label] of Object.entries(names)){
        const p=e[k]; if(!Number.isFinite(p)) continue;
        terms.push({name:label,mhz:+p.toPrecision(3),deg:+(Math.atan(fc/Math.abs(p))*180/Math.PI).toFixed(1)});
      }
      if(Number.isFinite(e.fzMhz)) terms.push({name:e.fzMhz>0?'Rz-Cc zero in the left half plane (adds phase)':'Rz-Cc zero in the right half plane (Rz below 1/gm5)',mhz:+e.fzMhz.toPrecision(3),deg:+((e.fzMhz>0?-1:1)*Math.atan(fc/Math.abs(e.fzMhz))*180/Math.PI).toFixed(1)});
      terms.sort((a,b)=>b.deg-a.deg);
      const top=terms.filter(x=>x.deg>0).slice(0,2);
      cause='At the '+f(fc)+' MHz crossover the phase goes mostly to '+top.map(x=>'the '+x.name+' at '+f(x.mhz)+' MHz ('+x.deg+'°)').join(' and ')+'.';
    } else if(m.key==='powerUw'){
      cause='Power is VDD '+f(cs.values.vdd)+' V times '+(o.topo==='folded'?'Itail + 2·I2':o.topo==='miller'?'Itail + I2':'Itail')+' = '+f(e.powerUw)+' µW.';
    } else if(m.key==='headMargin'){
      const who={Itail:'The tail transistor M0',I2:'The M6 current sink'}[e.headAt]||e.headAt;
      cause=who+(e.headMargin<0?' is '+f(-1000*e.headMargin)+' mV short of saturation':' has only '+f(1000*e.headMargin)+' mV beyond saturation')+' at '+f(cs.values.vdd)+' V, and '+f(1000*(o.targetHead??0.05))+' mV are kept in reserve. Lower overdrive (wider devices or less current) gives it room.';
    } else if(m.key==='swingV'){
      cause='The output stays saturated from '+f(e.swingLo)+' V to '+f(e.swingHi)+' V; each end is one saturation voltage from a rail'+(o.topo==='miller'?'':' plus the cascode stack')+'. Lower overdrive widens it.';
    } else if(m.key==='cmV'){
      cause='The input pair stays saturated for inputs from '+f(e.cmLo)+' V to '+f(e.cmHi)+' V: the tail needs VGS of the pair plus its own saturation voltage below, and the load its VGS above.';
    } else if(m.key==='psrrDb'||m.key==='cmrrDb'){
      const nom=e[m.key.replace('Db','NomDb')], from=m.key==='psrrDb'?'the supply':'a signal common to both inputs';
      cause='Low-frequency rejection of '+from+' is the '+f(e.gainDb)+' dB gain plus what the two halves cancel. Perfectly matched transistors would give '+f(nom)+' dB; 3 sigma of mismatch leaves '+f(e[m.key])+' dB. '+
        (nom-e[m.key]>6?'Mismatch dominates, and falls as 1/√(W·L) of the pair and its loads.':'The built-in error dominates: longer channels raise the gain and stiffen the bias currents.');
    }
    out.push({limit:m.label,target:m.target,worst:+m.worst.r[m.key].toPrecision(4),unit:m.unit,at,cause,...(terms.length?{phaseTerms:terms}:{})});
  }
  const nom=icEvaluateOta(s);
  if(nom.sigVos3Mv>o.targetOffset) out.push({limit:'Offset',target:o.targetOffset,worst:+nom.sigVos3Mv.toPrecision(3),unit:'mV',at:'nominal',
    cause:'3-sigma offset from device mismatch, which falls as 1/√(W·L): the input pair is '+f(o.w1*o.l1)+' µm². A larger pair area, or a load with less gm per current, lowers it.'});
  const noisy=icWorstNoise(rep.otaCorners), noise=noisy.r.noiseUv;
  if(noise>o.targetNoise) out.push({limit:'Noise',target:o.targetNoise,worst:+noise.toPrecision(3),unit:'µVrms',at:icCondition(noisy.c),
    cause:'Integrated output noise in unity gain, '+icFmt(nom.noiseUv)+' µVrms at the nominal corner. It usually rises with temperature. Thermal noise falls with more input-pair gm; flicker noise with more gate area; a smaller bandwidth integrates less.'});
  // A short chain of checked single changes, each kept only when it helps without breaking a passing limit.
  const path=[]; let cur=s;
  if(!withPath) return {pass:out.length===0,limits:out};
  for(let step=0;step<8;step++){
    const best=icFixAdvisor(cur,icCheckAll(cur),{extra:true})[0]; if(!best||best.margins.every(m=>m.margin>=0)&&!path.length&&out.length===0) break;
    cur={...cur,ota:best.ota};
    path.push({change:best.label,param:best.param,from:best.from,to:best.to,unit:best.pUnit,limitsStillMissed:best.failures});
    if(!best.failures) break;
  }
  // What the path leaves missed, offset and noise included, which the single-change search does not aim at.
  const end=icEvaluateOta(cur), endCorners=icCheckAll(cur).otaCorners, left=[...icOtaMargins(cur,endCorners).filter(m=>m.margin<0).map(m=>m.label),
    ...(end.sigVos3Mv>o.targetOffset?['Offset']:[]),...(icWorstNoise(endCorners).r.noiseUv>o.targetNoise?['Noise']:[])];
  return {pass:out.length===0,limits:out,fixPath:path,...(path.length?{afterFixPath:{stillMissed:left,ota:cur.ota}}:{}),
    ...(left.length&&out.length?{next:'Single changes did not meet every limit. optimize_ota resizes every value together.'}:{})};
}
function icOtaSweepPanel(box,s){
  const fields=icOtaStudyFields(s.ota), specs=icSpecs(s);
  const panel=document.createElement('details');
  panel.className='ic-box';
  panel.innerHTML='<summary>Worst-case parameter sweep</summary><div class="ic-fields">'+
    '<label>Parameter<select data-sweep-field>'+Object.entries(fields).map(([key,[label,unit]])=>
      '<option value="'+key+'">'+label+' · '+unit+'</option>').join('')+'</select></label>'+
    '<label>Start<input data-sweep-start type="number" step="any"></label>'+
    '<label>End<input data-sweep-end type="number" step="any"></label>'+
    '<label>Plot margin<select data-sweep-metric>'+specs.map(([label],i)=>
      '<option value="'+i+'">'+label+'</option>').join('')+'</select></label>'+
    '<label>Scale<select data-sweep-scale><option value="lin">Linear</option><option value="log">Log</option></select></label>'+
    '<label>Points<input data-sweep-n type="number" min="2" max="201" value="21"></label></div>'+
    '<div class="ic-actions"><button data-sweep-run>Run sweep</button>'+
    '<button data-sweep-csv disabled>Export sweep CSV</button><button data-sweep-save disabled>Save experiment</button></div>'+
    '<label>Experiment name <input data-sweep-name value="OTA parameter sweep"></label>'+
    '<p role="status"></p><div data-sweep-plot></div>';
  box.append(panel);
  const get=key=>panel.querySelector('[data-sweep-'+key+']');
  const chart=get('plot'), csv=get('csv'), status=panel.querySelector('[role=status]');
  const saveBtn=get('save');
  let trace;
  function reset(){
    const key=get('field').value, value=s.ota[key]||0.5;
    get('start').value=+Math.max(fields[key][2],value*0.5).toPrecision(4);
    get('end').value=+(value*1.5).toPrecision(4);
    clear();
  }
  function clear(){
    trace=null;
    csv.disabled=true;saveBtn.disabled=true;
    chart.textContent='';
    status.textContent='';
  }
  function plot(){
    if(!trace) return;
    // A zero-margin overlay shows the pass threshold at every sample.
    icPlot(chart,trace,+get('metric').value+1,{rows:trace.rows.map(([x])=>[x,0]),label:'target'});
  }
  get('field').onchange=reset;
  get('start').oninput=get('end').oninput=()=>clear();
  get('scale').onchange=()=>clear();get('n').oninput=()=>clear();
  saveBtn.onclick=()=>{
    if(!trace)return;
    try{const mi=+get('metric').value,spec=icSpecs(s)[mi]||[];
      EngExperiments.save({name:get('name').value,kind:'ota-1d-sweep',rev:s.meta.rev,design:s,
      config:{field:get('field').value,scale:get('scale').value,points:trace.rows.length,
        start:get('start').valueAsNumber,end:get('end').valueAsNumber,
        metric:{index:mi,label:spec[0]||'',unit:spec[3]||''}},
      head:trace.head,rows:trace.rows.map(r=>[...r])});
      status.textContent='Experiment saved. It persists across tasks and in project files.';
    }catch(e){status.textContent=e.message}
  };
  get('metric').onchange=plot;
  get('run').onclick=()=>{
    clear();
    const key=get('field').value, lo=get('start').valueAsNumber, hi=get('end').valueAsNumber;
    const [label,unit,minimum]=fields[key];
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||lo<minimum||hi<=lo){
      status.textContent='Enter an increasing range starting at '+minimum+' '+unit+' or above.';
      return;
    }
    const corners=icCornerList(s).map(c=>({c,state:icApplyCorner(s,c)}));
    const n=Math.round(get('n').valueAsNumber),scale=get('scale').value;
    if(!Number.isInteger(n)||n<2||n>201){status.textContent='Use 2 to 201 sweep points.';return}
    let xs;try{xs=EngSweep.values(lo,hi,n,scale)}catch(e){status.textContent=e.message;return}
    const rows=xs.map(x=>{
      const ota={...s.ota,[key]:x};
      const cases=corners.map(({c,state})=>({c,r:icEvaluateOta({...state,ota})}));
      return [x,...icOtaMargins(s,cases).map(m=>m.margin)];
    });
    if(!rows.every(row=>row.every(Number.isFinite))){
      status.textContent='Some model results are outside the numeric range. Reduce the sweep range.';
      return;
    }
    const axis=label+' ('+unit+')';
    trace={axis,head:[axis,...specs.map(([label,,,unit])=>label+' margin ('+unit+')')],rows};
    const passing=EngSweep.passRanges(rows.map(r=>({x:r[0],pass:r.slice(1).every(m=>m>=0)})));
    status.textContent=rows.length+' samples ('+scale+') · '+corners.length+' estimated operating cases per sample'+(passing.length?' · Passing range: '+passing.map(([a,b])=>icFmt(a)+' to '+icFmt(b)+' '+unit).join(', '):' · No passing range in this interval');
    csv.disabled=false;saveBtn.disabled=false;
    plot();
  };
  csv.onclick=()=>downloadText('ota-parameter-sweep.csv',
    [trace.head,...trace.rows].map(row=>row.join(',')).join('\n'),'text/csv');
  reset();
}

// Power in the spec text is case-sensitive: MW is mega, mW is milli, uW/µW is micro.
// Returns microwatts, or null when no power is written.
function icSpecPowerUw(text){
  const m=String(text).match(/(\d+(?:\.\d+)?)\s*([GMkmuµμnp]?)W\b/i);
  if(!m)return null;
  const raw=m[2],f=raw===''?1:raw==='G'?1e9:raw==='M'?1e6:raw==='k'||raw==='K'?1e3:raw==='m'?1e-3:/[uµμ]/i.test(raw)?1e-6:/n/i.test(raw)?1e-9:raw==='p'?1e-12:null;
  // lowercase "mw" is read as milliwatt, so "m" is milli whatever the case of the W
  return f==null?null:+(+m[1]*f*1e6).toPrecision(12);
}
// Reads an amplifier spec written in words. Each requirement that is understood is blanked out of the text, and whatever
// still looks like a requirement afterwards is returned as unread, so nothing is dropped without saying so.
// Requirements given twice with different values: [{what, used, other, item}], item as it stands in unread. The first is
// in use, but only the person who wrote the spec can say which one they meant.
function icSpecConflicts(unread,used){
  const topo=t=>/fold/i.test(t)?'Folded-Cascode':/telescop/i.test(t)?'Telescopic':/miller|stage/i.test(t)?'Miller':'';
  const node=t=>/130/.test(t)?'SKY130':/180/.test(t)?'GF180MCU':/65/.test(t)?'65 nm LP':'28 nm Bulk';
  return unread.flatMap(item=>{
    const n=/^(?:(?:at least|above|over|min(?:imum)?|gain|and|or)\D{0,12}?\s*)?(\d+(?:\.\d+)?)\s*(db|mhz|deg(?:rees?)?|°|[munµμ]?w|pf)(?:\s+(?:dc |open[- ]loop )?gain)?$/i.exec(item), u=n?.[2].toLowerCase();
    const [what,other]=/^(?:folded|telescop|miller|two|2[- ]?stage)/i.test(item)?['topology',topo(item)]:/^(?:sky130|gf180|\d+\s*nm$)/i.test(item)?['process',node(item)]:
      !n?[]:u==='db'?['gain',+n[1]+' dB']:u==='mhz'?['bandwidth',+n[1]+' MHz']:u==='pf'?['load',+n[1]+' pF']:u.endsWith('w')?['power',icSpecPowerUw(item)+' µW']:['phase margin',+n[1]+'°'];
    return what&&used[what]&&used[what]!==other?[{what,used:used[what],other,item}]:[];
  });
}
// What a described spec left open, for the page: what was given twice, then what was not understood.
function icUnreadHtml({unread,conflicts=[]}){
  const rest=unread.filter(u=>!conflicts.some(c=>c.item===u));
  return (conflicts.length?'<strong>Given twice, so check which you meant: '+esc(conflicts.map(c=>c.what+' '+c.used+' (used) or '+c.other).join(' · '))+'.</strong> ':'')+
    (rest.length?'<strong>Not understood, so not checked: '+esc(rest.join(' · '))+'.</strong> ':'');
}
function icParseSpecPrompt(text,s){
  text=String(text).replace(/\bmilli-?watts?\b/gi,'mW').replace(/\bmicro-?watts?\b/gi,'uW').replace(/\u2212/g,'-');
  let rest=text.toLowerCase();
  // Lower case can change the length of a few letters, and snippets are cut from the original by position.
  if(rest.length!==text.length) text=rest;
  const applied=[],unread=[],next=structuredClone(s),N='(\\d+(?:\\.\\d+)?)';
  const blank=m=>{ rest=rest.slice(0,m.index)+'|'.repeat(m[0].length)+rest.slice(m.index+m[0].length); return m; };
  const take=(...patterns)=>{ for(const p of patterns){ const m=rest.match(p); if(m) return blank(m); } return null; };
  const miss=m=>{ unread.push(text.slice(m.index,m.index+m[0].length).replace(/\s+/g,' ').trim()); blank(m); };
  const node=[['sky130','SKY130',/\bsky130\w*|\b130\s*nm\b/],['gf180','GF180MCU',/\bgf180\w*|\b180\s*nm\b/],['n65','65 nm LP',/\b65\s*nm\b|\bn65\b/],['n28','28 nm Bulk',/\b28\s*nm\b|\bn28\b/]]
    .find(([,,p])=>take(p));
  if(node){ icApplyNode(next,node[0]); applied.push('Node: '+node[1]); }
  const topo=[['folded','Folded-Cascode',/\bfolded(?:[- ]cascode)?\b/],['telescopic','Telescopic',/\btelescop\w*(?:[- ]cascode)?/],['miller','Miller',/\bmiller\b|\b(?:two|2)[- ]?stage\b/]].find(([,,p])=>take(p));
  if(topo){ next.ota.topo=topo[0]; applied.push('Topo: '+topo[1]); if(topo[0]==='miller') take(/\b(?:two|2)[- ]?stage\b/); }
  // A second process or topology is a conflict to settle, not a detail to skip.
  for(let m;(m=rest.match(/\b(?:sky130\w*|gf180\w*|(?:130|180|65|28)\s*nm|folded(?:[- ]cascode)?|telescop\w*|miller|two[- ]?stage)\b/));) miss(m);
  take(/\b45[- ]?(?:pvt[- ]?)?corners?\b/);
  // Rejection is estimated at low frequency, so a limit at any other frequency is left unread, number and all.
  const upto='(?:\\s*(?:of|at least|above|over|to|in|>=?|≥|=|:))*\\s*', rejects=[['targetPsrr','PSRR','(?:psrr?|(?:power[- ])?supply rejection(?: ratio)?)'],['targetCmrr','CMRR','(?:cmrr?|common[- ]mode rejection(?: ratio)?)']];
  // A number after the name is not its own when it goes with the next one: "70 dB PSRR 80 dB CMRR", but "PSRR 70 dB CMRR 80 dB".
  const isGain='\\s*(?:dc |open[- ]loop )?gain\\b', claimed=isGain+'|\\s*(?:'+rejects.map(r=>r[2]).join('|')+')\\b(?!'+upto+'-?'+N+'\\s*db\\b(?!'+isGain+'))';
  const at='\\s*(?:at|@|up to)\\s*'+N+'\\s*[kmg]?hz\\b';
  for(const [,,w] of rejects) for(let m;(m=rest.match(RegExp('\\b'+w+'\\b'+upto+'-?'+N+'\\s*db'+at))||rest.match(RegExp('(?:'+N+'\\s*db\\s+)?\\b'+w+'\\b'+at+'(?:'+upto+'-?'+N+'\\s*db\\b(?!'+claimed+'))?')));) miss(m);
  const rejected=rejects.map(([key,label,w])=>[key,label,take(RegExp('\\b'+w+'\\b'+upto+'-?'+N+'\\s*db\\b(?!'+claimed+')(?:\\s+at dc\\b)?'),RegExp(N+'\\s*db\\s+(?:of\\s+)?(?:dc\\s+)?'+w+'\\b(?:\\s+at dc\\b)?'))]);
  // Specs this model has no estimate for. A number after the name belongs to it, otherwise the one before does.
  const other='(?:psrr|cmrr|supply rejection|common[- ]mode rejection|slew(?:[- ]rate)?|settl\\w*(?:[- ]time)?|thd|distortion|gain[- ]margin|area|iip3|output impedance|input capacitance|rail[- ]to[- ]rail|fully[- ]differential)';
  const unit='\\s*(?:%|[a-zµμ°][a-zµμ°/²0-9]*)?';
  for(let m;(m=rest.match(RegExp('\\b'+other+'\\b(?:\\s*(?:of|at least|under|below|above|over|to|in|>=?|<=?|≥|≤|=|:))*\\s*-?'+N+unit+'(?:\\s+in\\s+'+N+unit+')?(?!\\s*(?:dc |open-loop )?gain)'))||rest.match(RegExp('(?:'+N+unit+'\\s+)?\\b'+other+'\\b')));) miss(m);
  const tr=take(/(-?\d+)\s*(?:°\s*c|deg\s*c|c)?\s*(?:to|–|-)\s*(-?\d+)\s*(?:°\s*c|deg\s*c|c)\b/);
  if(tr&&+tr[1]<+tr[2]){next.corners.tMin=+tr[1];next.corners.tMax=+tr[2];}
  const volts=m=>+(m[1]*(m[2]?1e-3:1)).toPrecision(6);
  const limit=(key,label,sign,unitText,value)=>{ if(value>0){ next.ota[key]=value; applied.push(label+' '+sign+' '+value+unitText); return true; } return false; };
  const read=new Set();
  const g=take(RegExp('\\bgain\\D{0,12}?'+N+'\\s*db\\b'),RegExp(N+'\\s*db\\b(?:\\s*(?:dc |open[- ]loop )?gain\\b)?'));
  if(g&&limit('targetGain','Gain','≥',' dB',+g[1])) read.add('gain');
  // A second gain contradicts the first. It is listed whole, so nobody reads it as a different spec.
  for(let m;(m=rest.match(RegExp('(?:\\b(?:at least|above|over|min(?:imum)?)\\s+)?'+N+'\\s*db\\s*(?:dc |open[- ]loop )?gain\\b|\\bgain\\D{0,12}?'+N+'\\s*db\\b')));) miss(m);
  const bw=take(RegExp(N+'\\s*mhz\\b'));
  if(bw&&limit('targetGbw','GBW','≥',' MHz',+bw[1])) read.add('bandwidth');
  const pm=take(RegExp(N+'\\s*(?:deg(?:rees?)?|°)(?!\\s*c\\b)'),RegExp('\\b(?:pm|phase(?:\\s+margin)?)\\D{0,12}?'+N+'(?![\\d.])(?!\\s*(?:pf|db|mhz|ghz|[munµμ]?[vwa]\\b))'));
  if(pm&&limit('targetPm','PM','≥','°',+pm[1])) read.add('phase');
  const power=icSpecPowerUw(rest.replace(/\|/g,' '))&&icSpecPowerUw(text), pw=take(/(\d+(?:\.\d+)?)\s*([gmkuµμnp]?)w\b/);
  if(pw&&limit('targetPower','Power','≤',' µW',power)) read.add('power');
  const cl=take(RegExp(N+'\\s*pf\\b'));
  if(cl&&+cl[1]>0){next.ota.cl=+cl[1];applied.push('CL = '+cl[1]+' pF');}
  for(const [key,label,u,word,show] of [['targetOffset','Offset','mv','offset',' mV'],['targetNoise','Noise','[uµμ]v(?:rms)?','noise',' µVrms']]){
    const m=take(RegExp(N+'\\s*'+u+'\\s*(?:input[- ]referred\\s+|integrated\\s+)?'+word+'\\b'),RegExp('\\b'+word+'\\D{0,12}?'+N+'\\s*'+u+'\\b'),
      ...(word==='noise'?[RegExp(N+'\\s*[uµμ]vrms\\b')]:[])); // only noise is given in µVrms
    if(m&&limit(key,label,'≤',show,+m[1])) read.add(word);
  }
  const range='(?:icmr|input\\s+(?:common[- ]mode\\s+)?range)';
  const cm=take(RegExp(N+'\\s*(m?)v\\s*'+range+'\\b'),RegExp('\\b'+range+'\\D{0,12}?'+N+'\\s*(m?)v\\b'));
  const sw=take(RegExp(N+'\\s*(m?)v(?:pp)?\\s*(?:output\\s+)?swing\\b'),RegExp('\\bswing\\D{0,12}?'+N+'\\s*(m?)v(?:pp)?\\b'));
  if(sw&&limit('targetSwing','Swing','≥',' V',volts(sw))) read.add('swing');
  if(cm&&limit('targetCm','Input range','≥',' V',volts(cm))) read.add('input range');
  for(const [key,label,m] of rejected) if(m) limit(key,label,'≥',' dB',+m[1]);
  if(tr&&+tr[1]<+tr[2]) applied.push('Temp '+tr[1]+'..'+tr[2]+' °C');
  // The supply comes from the process, so naming that same supply asks for nothing new.
  const v=rest.match(RegExp(N+'\\s*v\\b(?:\\s*(?:supply|vdd|rail))?'));
  if(v&&+v[1]===next.values.vdd) blank(v);
  for(let m;(m=rest.match(/(?:\b(?!ota\b)[a-z][a-z-]*\s+)?[-+±]?\d+(?:\.\d+)?\s*(?:%|[a-zµμ°ω][a-zµμ°ω/²0-9]*)?/));) miss(m);
  for(let m;(m=rest.match(/(?:\b[a-z-]+\s+){0,3}\b(?:db|[mkg]hz|[munpµμ]w|[pf]f|[munµμ]v(?:rms)?)\b/));) miss(m);
  for(const [name,p] of [['gain',/\bgain\b/],['bandwidth',/\b(?:bandwidth|gbw|ugf)\b/],['phase',/\bphase(?:\s+margin)?\b/],['power',/\b(?:low[- ])?power\b(?!\s+supply)/],['offset',/\b(?:low[- ])?offset\b/],
    ['noise',/\b(?:low[- ])?noise\b/],['swing',/\b(?:output\s+)?swing\b/],['input range',RegExp('\\b'+range+'\\b')]]){ const m=!read.has(name)&&rest.match(p); if(m) miss(m); }
  if(!applied.length) throw Error('No recognized IC specs found. Include values like "SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 300 uW".');
  const conflicts=icSpecConflicts(unread,{topology:topo?.[1],process:node?.[1],gain:g&&+g[1]+' dB',bandwidth:bw&&+bw[1]+' MHz','phase margin':pm&&+pm[1]+'°',power:pw&&power+' µW',load:cl&&+cl[1]+' pF'});
  return {state:icValidate(next),applied,unread,conflicts};
}
function icAiBrief(s){
  const rep=icCheckAll(s), mc=icRunMonteCarlo(s), fixes=icFixAdvisor(s,rep), tr=icCurrentResults(s)?.stb||icCurrentResults(s)?.trace;
  return ['# IC Engineering Design Brief — '+s.meta.name+' ('+s.meta.rev+')',
    '- **Process**: '+(s.kit?.name||icNodePresets[s.node]?.name||'Custom')+' · **Model**: '+s.deviceModel.toUpperCase()+' · **VDD**: '+s.values.vdd+' V · **Temp**: '+s.values.temp+' °C',
    '- **OTA ('+s.ota.topo+')**: W1/L1='+s.ota.w1+'/'+s.ota.l1+' µm, W2/L2='+s.ota.w2+'/'+s.ota.l2+' µm, Itail='+s.ota.itail+' µA, I2='+s.ota.i2+' µA, CC='+s.ota.cc+' pF, RZ='+s.ota.rz+' kΩ, CL='+s.ota.cl+' pF',
    '- **45-Corner PVT Margins**:',
    ...icMarginRows(s,rep).map(r=>'  - '+r[0]+': target '+r[1]+', nominal '+r[2]+', worst '+r[3]+' (margin '+r[4]+' at '+r[5]+')'),
    '- **Monte Carlo ('+s.corners.trials+' trials, '+s.corners.variation+')**: PM yield '+icFmt(mc.pmYield)+'%, joint yield on all corner specs '+icFmt(mc.joint)+'%',
    ...fixes.map(f=>'- Candidate: '+f.label+' '+f.from+' → '+f.to+' '+f.pUnit+' · '+f.failures+' OTA requirements below target'),
    ...(tr?['- **Imported Trace ('+tr.stage+' · '+tr.name+')**: '+(tr.unity?'UGF '+icFmt(tr.unity/1e6)+' MHz':'')+(tr.pm!=null?' · PM '+icFmt(tr.pm)+'°':'')+(tr.noiseVrms!=null?' · Noise '+icFmt(tr.noiseVrms*1e6)+' µVrms':'')]:[]),
    '','```json',JSON.stringify({node:s.node,deviceModel:s.deviceModel,ota:s.ota,corners:s.corners},null,2),'```',''].join('\n');
}
function icParetoOta(s){
  const o=s.ota, specs=icSpecs(s), cases=icCornerList(s).map(c=>icApplyCorner(s,c)), minW=0.4, pts=[];
  let seed=1337; const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+0.5)/4294967296;
  const explore=o=>{
    const cands=[o];
    for(let i=0;i<96;i++){
      const f=(lo,hi)=>lo+rand()*(hi-lo);
      cands.push({...o,w1:+(Math.max(minW,o.w1*f(0.4,2.4))).toPrecision(3),w2:+(Math.max(minW,o.w2*f(0.4,2.4))).toPrecision(3),
        itail:+(Math.max(5,o.itail*f(0.35,2.2))).toPrecision(3),i2:+(Math.max(5,o.i2*f(0.35,2.2))).toPrecision(3),
        cc:o.topo==='folded'?o.cc:+(Math.max(0.1,o.cc*f(0.5,2.2))).toPrecision(3),rz:o.topo==='folded'?o.rz:+(Math.max(0.1,o.rz*f(0.4,2.4))).toPrecision(3)});
    }
    for(const ota of cands){
      let wGbw=Infinity, wPm=Infinity, wGain=Infinity, wPwr=0, pass=true, wNoise=0;
      for(const cs of cases){
        const r=icEvaluateOta({...cs,ota});
        if(r.gbwMhz<wGbw)wGbw=r.gbwMhz; if(r.pmDeg<wPm)wPm=r.pmDeg; if(r.gainDb<wGain)wGain=r.gainDb; if(r.powerUw>wPwr)wPwr=r.powerUw; if(r.noiseUv>wNoise)wNoise=r.noiseUv;
        pass=pass&&specs.every(([,k,t,,d=1])=>d*(r[k]-t)>=0);
      }
      const nom=icEvaluateOta({...s,ota});
      if(wPm>=o.targetPm-5&&wGain>=o.targetGain-6) pts.push({ota,power:nom.powerUw,wPwr,wGbw,wPm,wGain,noise:nom.noiseUv,pass:pass&&wNoise<=o.targetNoise&&nom.sigVos3Mv<=o.targetOffset});
    }
  };
  explore(o);
  if(!pts.some(p=>p.pass)) explore(icOptimize(s).ota); // nothing passes near the current sizes
  // A design that misses a spec never hides one that passes, and passing designs are listed first when space runs out.
  const front=pts.filter(a=>!pts.some(b=>b!==a&&b.pass>=a.pass&&b.power<=a.power&&b.wGbw>=a.wGbw&&b.noise<=a.noise&&(b.power<a.power||b.wGbw>a.wGbw)));
  return {all:pts,front:front.sort((a,b)=>b.pass-a.pass||a.power-b.power).slice(0,18).sort((a,b)=>a.power-b.power)};
}
function icMarginPanel(box,s,rep){
  const tr=icCurrentResults(s)?.stb||icCurrentResults(s)?.trace, hasSim=!!(tr&&tr.log&&tr.head.includes('gain_db')), fixes=icFixAdvisor(s,rep);
  // Pinned worst is only a column when a baseline is pinned.
  const keep=(_,i)=>i!==6||!!icPinned;
  const head=['Spec','Target','Nominal','Worst','Margin','Limiting case','Pinned worst',...(hasSim?['Simulation · '+tr.stage]:[])].filter(keep);
  const base=icOtaMargins(s,rep.otaCorners);
  const current=icMarginRows(s,rep);
  const undo=icCandidateUndo.get(s);
  const canUndo=undo&&JSON.stringify(s.ota)===undo.applied;
  const why=base.some(m=>m.margin<0)?icExplainOta(s,rep,{path:false}).limits.filter(l=>l.at!=='nominal'):[];
  const fixHtml=base.some(m=>m.margin<0)?(why.length?'<h4>Why it misses</h4><ul class="ic-why">'+why.map(l=>'<li><b>'+esc(l.limit)+'</b> at '+esc(l.at)+': '+esc(l.cause)+'</li>').join('')+'</ul>':'')+'<h4>OTA change candidates</h4>'+
    (fixes.length?fixes.map((f,i)=>'<details><summary>'+esc(f.label+' '+f.from+' → '+f.to+' '+f.pUnit+' · '+(f.margins.length-f.failures)+'/'+f.margins.length+' targets met')+'</summary>'+
      icTable(['Spec','Target','Current worst','Proposed worst','Proposed margin','Limiting case'],f.margins.map((m,j)=>[
        m.label,current[j][1],current[j][3],icFmt(m.worst.r[m.key])+' '+m.unit,icFmt(m.margin)+' '+m.unit,icCondition(m.worst.c)]))+
      '<button data-fix="'+i+'">Apply candidate</button></details>').join(''):
      '<p>The tested single-parameter changes found no improvement that preserves every passing target.</p>'):'';
  const statuses=base.map(m=>rep.checks.find(c=>c.key===m.key));
  const badges=statuses.map(c=>({pass:'Pass',warn:'Marginal',fail:'Fail'}[c.status]));
  const cards=current.map((row,i)=>'<div><strong>'+esc(row[0])+'</strong> <span class="pb-status '+statuses[i].status+'">'+badges[i]+'</span>'+
    '<span>Worst '+esc(row[3])+' · '+esc(row[1])+' target</span><span>Margin '+esc(row[4])+' · '+esc(row[5])+'</span></div>').join('');
  box.insertAdjacentHTML('afterbegin','<section class="ic-box" style="margin-bottom:12px"><div class="ic-title"><h3>OTA margins · '+rep.otaCorners.length+' estimated cases'+(s.corners.ageVth||s.corners.ageMu?' (incl. aging)':'')+'</h3><div class="ic-actions"><button id="icCopyBrief">Copy AI brief</button><button id="icReview">Simulation results →</button></div></div>'+
    '<div class="ic-margin-cards">'+cards+'</div><details class="ic-margin-details" '+(innerWidth>680?'open':'')+'><summary>OTA results and baseline</summary>'+
    // The one table of OTA results: each row opens the page that fixes it.
    '<div class="scroll-x"><table class="pb-table ic-spec-table"><thead><tr>'+head.concat('Status','Fix').map((h,i)=>'<th'+(i>=2&&i<=4?' class="num"':'')+'>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    current.map((row,i)=>'<tr class="pb-click" data-ic-jump="'+statuses[i].task+'" tabindex="0">'+row.filter(keep).map((x,j)=>'<td'+(j>=2&&j<=4?' class="num"':j===5?' class="u-mut ic-nowrap"':j===1?' class="ic-nowrap"':'')+'>'+
        (j===0?'<b>'+esc(x)+'</b>':j===4?schMargin({margin:base[i].margin,unit:base[i].unit}):esc(x))+'</td>').join('')+
      '<td>'+schBadge(statuses[i])+'</td><td class="u-mut">'+esc(statuses[i].hint)+' →</td></tr>').join('')+'</tbody></table></div>'+(icPinned?'<p>Pinned revision '+esc(icPinned.meta.rev)+' uses its saved operating conditions.</p>':'')+'</details>'+
    (canUndo?'<button id="icUndoCandidate">Undo applied candidate</button>':'')+fixHtml+
    '<details style="margin-top:10px"><summary>Design from a written spec or ask the assistant</summary>'+
    '<div style="margin-top:8px"><label>Natural-language design specification (runs offline)<input id="icNlSpec" aria-label="Natural-language design specification" type="text" placeholder="e.g. SKY130 Miller OTA 65 dB 40 MHz 60 deg 3 pF 350 uW -40 to 125 C" style="width:100%"></label>'+
    '<div class="ic-actions" style="margin-top:6px"><button id="icNlApply">Parse &amp; optimize</button><span id="icNlStatus" role="status"></span></div>'+
    '<div class="ic-actions" style="margin-top:8px"><button type="button" id="icAskAssistant">Ask the assistant about this OTA</button></div></div></details>'+
    '<p>Positive margins meet target. OTA uses '+(s.deviceModel==='lut'?'imported gm/ID surrogate':s.deviceModel==='ekv'?'EKV':'square-law')+' estimates'+(s.ota.parasitics?' with layout parasitics':'')+'. Verify with foundry models before layout.</p></section>');
  ui('icReview').onclick=()=>icGoto('results');
  ui('icCopyBrief').onclick=()=>{navigator.clipboard?.writeText(icAiBrief(s));ui('icCopyBrief').textContent='Copied';setTimeout(()=>{if(ui('icCopyBrief'))ui('icCopyBrief').textContent='Copy AI brief';},1200);};
  box.querySelectorAll('[data-fix]').forEach(btn=>btn.onclick=()=>{
    const previous=structuredClone(s.ota);
    s.ota=fixes[+btn.dataset.fix].ota;
    icCandidateUndo.set(s,{previous,applied:JSON.stringify(s.ota)});
    icSaveStorage();
    renderIcDashboard(box,s);
    ui('icUndoCandidate').focus();
  });
  const restore=ui('icUndoCandidate');
  if(restore) restore.onclick=()=>{
    s.ota=undo.previous;
    icCandidateUndo.delete(s);
    icSaveStorage();
    renderIcDashboard(box,s);
    box.querySelector('summary')?.focus();
  };
  ui('icNlApply').onclick=()=>{
    try{
      const {state,applied,unread,conflicts}=icParseSpecPrompt(ui('icNlSpec').value,s);
      icPinned=structuredClone(s); Object.assign(s,state); s.ota=icOptimize(s).ota; icSaveStorage();
      const typed=ui('icNlSpec').value;
      renderIcDashboard(box,s);
      ui('icNlSpec').closest('details').open=true; ui('icNlSpec').value=typed;
      ui('icNlStatus').innerHTML=icUnreadHtml({unread,conflicts})+'Applied: '+esc(applied.join(' · '));
    }catch(err){ui('icNlStatus').textContent=err.message;}
  };
  ui('icAskAssistant').onclick=()=>asstOpen(true);
}
function icTrialInputs(s){
  const c=s.corners;
  return '<div class="ic-fields">'+icNumber('cn','trials','Trials','',c.trials,10,10000,1)+icNumber('cn','seed','Random seed','',c.seed,0,4294967295,1)+
    icNumber('cn','goal','Yield goal','%',c.goal,0,100)+icNumber('ota','cl','OTA load','pF',s.ota.cl,0.01)+
    icNumber('cn','ageVth','BTI ΔVth','mV',c.ageVth||0,0,300)+icNumber('cn','ageMu','HCI Δμ','%',c.ageMu||0,0,50)+
    '<label>Variation<select id="icVariation">'+[['both','Process + mismatch'],['process','Process only'],['local','Mismatch only']].map(([k,v])=>icOption(k,v,c.variation)).join('')+'</select></label></div>'+
    '<p>Process samples use the rail, mobility and threshold spreads as ±3σ at nominal temperature. BTI/HCI aging shifts Vth and mobility across all 45 corners. Local variation uses AVT and Aβ on the input pair and second stage. Joint pass requires gain, GBW, PM, power and headroom.</p>';
}
function icBindTrials(box,s,rows){
  const redraw=()=>{ icSaveStorage(); renderIcCorners(box,s); };
  box.querySelectorAll('[data-cn],[data-ota]').forEach(el=>el.onchange=()=>{
    const obj=el.dataset.cn?s.corners:s.ota, key=el.dataset.cn||el.dataset.ota;
    if(!el.validity.valid||!Number.isFinite(el.valueAsNumber)){el.value=obj[key];return;}
    obj[key]=el.valueAsNumber; redraw();
  });
  ui('icVariation').onchange=e=>{s.corners.variation=e.target.value;redraw();};
  ui('icCsv').onclick=()=>downloadText('ota-pvt.csv',['process,VDD_V,temp_C,load_pF,gain_dB,GBW_MHz,PM_deg,power_uW,headroom_V,swing_V,input_range_V,PSRR_dB,CMRR_dB,meets_targets',
    ...rows.map(({cn,ota})=>[cn.name,cn.vdd,cn.temp,s.ota.cl,ota.gainDb,ota.gbwMhz,ota.pmDeg,ota.powerUw,ota.headMargin,ota.swingV,ota.cmV,ota.psrrDb,ota.cmrrDb,
      icSpecs(s).every(([,k,t,,d=1])=>d*(ota[k]-t)>=0)].join(','))].join('\n'),'text/csv');
}
// The Monte Carlo phase margins as an HTML histogram: text at table size, an axis in degrees, and the limit marked
// where it falls inside the samples or named when every sample is on one side of it.
function icPmHistogram(mc,limit,trials){
  const lo=mc.pmMin, hi=mc.pmMax>lo?mc.pmMax:lo+1, span=hi-lo, max=Math.max(1,...mc.bins), at=v=>(100*(v-lo)/span).toFixed(2)+'%';
  const raw=span/6, p=10**Math.floor(Math.log10(raw)), m=raw/p, step=p*(m<=1?1:m<=2?2:m<=5?5:10);
  const ticks=[]; for(let v=Math.ceil(lo/step)*step;v<=hi+1e-9;v+=step) ticks.push(+v.toPrecision(6));
  const inside=limit>lo&&limit<hi;
  const note=inside?'Dashed line: the '+limit+'° limit':mc.pmMax<limit?'Every sample is below the '+limit+'° limit':'Every sample clears the '+limit+'° limit';
  return '<div class="ic-hist" role="img" aria-label="Phase margin of '+trials+' Monte Carlo samples from '+icFmt(lo)+' to '+icFmt(hi)+' degrees. '+note+'">'+
    '<div class="ic-hist-bars">'+mc.bins.map((n,i)=>'<i style="height:'+(100*n/max).toFixed(1)+'%" title="'+icFmt(lo+span*i/16)+'° to '+icFmt(lo+span*(i+1)/16)+'°: '+n+' samples"></i>').join('')+
      (inside?'<b style="left:'+at(limit)+'"></b>':'')+'</div>'+
    '<div class="ic-hist-axis">'+ticks.map(v=>'<small style="left:'+at(v)+'">'+v+'°</small>').join('')+'</div>'+
    '<p class="ic-hist-note">Phase margin across '+trials+' samples · '+note+(inside?'':' ('+(mc.pmMax<limit?'highest':'lowest')+' '+icFmt(mc.pmMax<limit?mc.pmMax:mc.pmMin)+'°)')+'</p></div>';
}
function icRunMonteCarlo(s){
  const c=s.corners, o=s.ota, specs=icSpecs(s), N=c.trials, p=s.values;
  let seed=c.seed,pmPass=0,joint=0,inlPass=0;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+0.5)/4294967296;
  const normal=()=>Math.sqrt(-2*Math.log(rand()))*Math.cos(2*Math.PI*rand());
  const global=()=>c.variation==='local'?0:normal()/3;
  const local=()=>c.variation==='process'?0:normal();
  const ref=icEvaluateLdo(s), pll=icEvaluatePll(s), pms=[],bgrs=[];
  for(let i=0;i<N;i++){
    const mu=global()*c.muScale, vt=global()*c.dvth, a1=Math.sqrt(o.w1*o.l1),a2=Math.sqrt(o.w2*o.l2);
    const v={...p,vdd:p.vdd*(1+global()*c.vddTol/100),vtn:p.vtn+vt+local()*s.ekv.avt/1000/a1,
      kn:p.kn*Math.max(.01,1+mu+local()*s.ekv.abeta/100/a1),kp:p.kp*Math.max(.01,1+mu+local()*s.ekv.abeta/100/a2)};
    const r=icEvaluateOta({...s,values:v});
    pms.push(r.pmDeg);
    if(r.pmDeg>=o.targetPm) pmPass++;
    if(specs.every(([,k,t,,d=1])=>d*(r[k]-t)>=0)) joint++;
    bgrs.push(ref.vrefMv+local()*ref.vosErrMv/3+global()*12);
    if(Math.abs(pll.inl3SigLsb*local()/3)<=.5) inlPass++;
  }
  function stats(a){
    const mean=a.reduce((x,y)=>x+y,0)/N;
    return [mean,3*Math.sqrt(a.reduce((x,y)=>x+(y-mean)**2,0)/N)];
  }
  const [pmMean,pm3Sig]=stats(pms), pmMin=Math.min(...pms),pmMax=Math.max(...pms),bins=Array(16).fill(0);
  for(const x of pms) bins[Math.min(15,Math.floor(16*(x-pmMin)/(pmMax-pmMin||1)))]++;
  return {pmYield:100*pmPass/N,joint:100*joint/N,pmMean,pm3Sig,pmMin,pmMax,bgr3SigMv:stats(bgrs)[1],inlYield:100*inlPass/N,bins};
}
// The corner with the most noise. It is usually a hot one, 10 to 17% above nominal.
function icWorstNoise(cases){ return cases.reduce((a,b)=>b.r.noiseUv>a.r.noiseUv?b:a); }
// Offset is judged at the nominal corner and noise at its worst one; the 45-corner report holds neither. A list of
// limits without them reads as "all met" when one of them fails.
function icOffsetNoiseRows(s,cases=icCornerList(s).map(c=>({c,r:icEvaluateOta(icApplyCorner(s,c))}))){
  const e=icEvaluateOta(s), o=s.ota, n=icWorstNoise(cases), num=v=>+v.toPrecision(4);
  return [['Offset',e.sigVos3Mv,e.sigVos3Mv,o.targetOffset||5,'mV','nominal'],['Noise',e.noiseUv,n.r.noiseUv,o.targetNoise||100,'µVrms',icCondition(n.c)]].map(([limit,nom,v,max,unit,corner])=>({
    limit,target:'≤ '+max+' '+unit,nominal:num(nom)+' '+unit,worst:num(v)+' '+unit,margin:num(max-v)+' '+unit,meets:v<=max*(1+1e-6),corner}));
}
// How much a relative miss counts in a search. It grows ever more slowly, so easing a limit that is far out of
// reach does not pay for ruining another one, yet there is always something to gain by coming closer. Missing a limit
// at all costs as much as a further 1%, so a limit that can be met is met and not missed by a hair.
function icMissCost(m){ return m>0?Math.log1p(m)+.01:0; }
// Scores candidate sizes over all 45 corners: gap is the largest relative miss, miss the summed cost of them all, so
// progress on one limit counts while another is worse. A caller that only asks whether a candidate beats what it has
// passes that miss, and the power once nothing is missed, and gets null as soon as the candidate cannot. A miss only
// grows from corner to corner, so this never changes the answer. What ruled out the last one is tried first.
function icCandidateScorer(s){
  const o=s.ota, specs=icSpecs(s), cases=icCornerList(s).map(c=>icApplyCorner(s,c)), slow=specs.map(([,k])=>/^(psrr|cmrr)Db$/.test(k));
  const sum=a=>a.reduce((x,y)=>x+icMissCost(y),0);
  // The supply does not change noise, so one supply stands for all three (test-ai checks this against all 45 corners).
  const loud=cases.filter(c=>c.values.vdd===cases[0].values.vdd);
  let noisy=false;
  return (ota,limit=Infinity,power=Infinity)=>{
    const nom=icEvaluateOta({...s,ota}), worst=specs.map(()=>0), most=limit*(1+1e-12), offset=Math.max(0,nom.sigVos3Mv/(o.targetOffset||5)-1);
    if(nom.powerUw>power||icMissCost(offset)>most) return null;
    // Takes longest, so it comes last unless it is what fails. Stops at the first corner that rules the candidate out.
    const over=rest=>{ let most1=0;
      for(let i=0;i<loud.length;i++){
        most1=Math.max(most1,icEvaluateOta({...loud[i],ota}).noiseUv/(o.targetNoise||100)-1);
        if(rest+icMissCost(most1)>most){ loud.unshift(...loud.splice(i,1)); break; }
      }
      return most1; };
    let noise=noisy&&limit<Infinity?over(icMissCost(offset)):null;
    const rest=icMissCost(offset)+icMissCost(noise||0);
    if(rest>most) return null;
    for(let i=0;i<cases.length;i++){
      const r=icEvaluateOta({...cases[i],ota});
      for(const late of [false,true]){ // rejection costs as much as the rest together
        specs.forEach(([,k,t,,d=1],n)=>{ if(slow[n]===late) worst[n]=Math.max(worst[n],d*(t-r[k])/Math.max(.1,t)); });
        if(sum(worst)+rest>most){ cases.unshift(...cases.splice(i,1)); return null; }
      }
    }
    noise??=over(sum(worst)+icMissCost(offset)); noisy=noise>0;
    worst.push(noise,offset);
    if(sum(worst)>most) return null;
    return {ota,gap:Math.max(...worst),miss:sum(worst),power:nom.powerUw};
  };
}
// Two-stage coarse-to-fine search over all 45 corners with minimum-geometry and noise/offset penalties.
function icOptimize(s){
  const o=s.ota, evalCand=icCandidateScorer(s), minW=0.4;
  const better=(a,b)=>a&&(!b||a.miss<b.miss||(a.miss===b.miss&&a.power<b.power));
  let best=null;
  const search=(base,fW,fI,fC)=>{
    for(const w of fW) for(const b of fW) for(const i of fI) for(const j of fI)
      for(const cc of (o.topo==='folded'?[1]:fC)) for(const rz of (o.topo==='folded'?[1]:fC)){
        const ota={...base,w1:Math.max(minW,base.w1*w),w2:Math.max(minW,base.w2*b),itail:Math.max(1,base.itail*i),i2:Math.max(1,base.i2*j),cc:Math.max(0.05,base.cc*cc),rz:Math.max(0,base.rz*rz)};
        for(const k of ['w1','w2','itail','i2','cc','rz']) ota[k]=+ota[k].toPrecision(4);
        const cand=evalCand(ota,best?.miss,best?.miss===0?best.power:Infinity);
        if(better(cand,best)) best=cand;
      }
  };
  search(o,[.75,1,1.5],[.7,1,1.3],[.7,1,1.5,2]);
  search(best.ota,[.9,1,1.12],[.9,1,1.12],[.88,1,1.15]);
  // Still missing something: walk on from the best point, lengths included, with repeatable random steps that shrink.
  const range={w1:[minW,300],w2:[minW,300],l1:[Math.min(o.l1,s.values.l),2.5],l2:[Math.min(o.l2,s.values.l),2.5],itail:[1,450],i2:[1,450],cc:[.05,8],rz:[0,10]};
  const keys=Object.keys(range).slice(0,o.topo==='miller'?8:o.topo==='folded'?6:5), steps=1500;
  let seed=20261216;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)+.5)/4294967296;
  const walk=from=>{
    for(let i=0;i<steps&&from.miss>0;i++){
      const ota={...from.ota};
      for(const k of keys) if(rand()<.4) ota[k]=+Math.max(range[k][0],Math.min(range[k][1],ota[k]*Math.exp((rand()-.5)*.8*(1-i/steps)))).toPrecision(4);
      const cand=evalCand(ota,from.miss);
      if(better(cand,from)) from=cand;
    }
    return from;
  };
  best=walk(best);
  // Stuck: walk again from the best of a wide sample. Once is enough when a limit is still missed by more than half.
  for(let n=0;n<(best.gap>.5?1:4)&&best.miss>0;n++){
    let wide=null;
    for(let i=0;i<300;i++){
      const ota={...o};
      for(const k of keys){ const lo=Math.max(range[k][0],range[k][1]/30); ota[k]=+(lo*(range[k][1]/lo)**rand()).toPrecision(4); }
      const cand=evalCand(ota,wide?.miss);
      if(better(cand,wide)) wide=cand;
    }
    wide=walk(wide);
    if(better(wide,best)) best=wide;
  }
  return best;
}
function icOptimizer(box,s){
  box.insertAdjacentHTML('beforeend','<section class="ic-box"><div class="ic-title"><h3>Corner optimization &amp; Pareto frontier</h3><div class="ic-actions"><button id="icOptimize">Search sizing grid</button><button id="icPareto">Pareto front (Power vs GBW)</button></div></div><p>Minimize worst-case miss across 45 cases, or explore the multi-objective Power vs. GBW Pareto frontier.</p><div id="icCandidate" role="status"></div></section>');
  ui('icOptimize').onclick=()=>{
    const {ota,gap}=icOptimize(s), target={...s,ota};
    ui('icCandidate').innerHTML='<p>'+(gap?'Closest candidate misses a target by '+icFmt(100*gap)+'%.':'All estimated targets met.')+'</p>'+
      icTable(['Parameter','Current','Candidate'],[['w1','W1 µm'],['l1','L1 µm'],['w2','W2 µm'],['l2','L2 µm'],['itail','Tail µA'],['i2','I2 µA'],['cc','CC pF'],['rz','RZ kΩ']].map(([k,label])=>[label,s.ota[k],ota[k]]))+
      icTable(['Spec','Target','Nominal','Worst','Margin','Limiting case'],icMarginRows(target,icCheckAll(target)).map(r=>r.slice(0,6)))+
      '<button id="icApplyCandidate">Pin current design &amp; apply</button>';
    ui('icApplyCandidate').onclick=()=>{icPinned=structuredClone(s);s.ota=ota;icSaveStorage();renderIcOta(box,s);};
  };
  ui('icPareto').onclick=()=>{
    const {front}=icParetoOta(s);
    if(!front.length){ui('icCandidate').textContent='No near-passing Pareto points found. Relax targets or widen initial sizing.';return;}
    const minP=Math.min(...front.map(x=>x.power)), maxP=Math.max(...front.map(x=>x.power)), minG=Math.min(...front.map(x=>x.wGbw)), maxG=Math.max(...front.map(x=>x.wGbw));
    const px=p=>70+540*(p-minP)/Math.max(1e-6,maxP-minP), py=g=>185-155*(g-minG)/Math.max(1e-6,maxG-minG);
    const svg='<svg viewBox="0 0 640 220" role="img" aria-label="Power vs GBW Pareto frontier" style="width:100%;max-height:240px">'+
      '<polyline points="'+front.map(c=>px(c.power).toFixed(1)+','+py(c.wGbw).toFixed(1)).join(' ')+'" fill="none" stroke="var(--cyan)" stroke-width="2"/>'+
      front.map((c,i)=>'<circle data-pidx="'+i+'" cx="'+px(c.power).toFixed(1)+'" cy="'+py(c.wGbw).toFixed(1)+'" r="6" fill="'+(c.pass?'var(--green,#4ade80)':'var(--orange)')+'" style="cursor:pointer"><title>Power '+icFmt(c.power)+' µW · Worst GBW '+icFmt(c.wGbw)+' MHz · PM '+icFmt(c.wPm)+'°</title></circle>').join('')+
      '<g fill="var(--muted)" font-size="12"><text x="70" y="210">'+icFmt(minP)+' µW</text><text x="340" y="210" text-anchor="middle">Nominal Power (µW) · click any Pareto point to apply</text><text x="610" y="210" text-anchor="end">'+icFmt(maxP)+' µW</text><text x="60" y="34" text-anchor="end">'+icFmt(maxG)+' MHz</text><text x="60" y="188" text-anchor="end">'+icFmt(minG)+' MHz</text></g></svg>';
    ui('icCandidate').innerHTML=svg+icTable(['#','Power (µW)','Worst GBW (MHz)','Worst PM (°)','Worst Gain (dB)','Noise (µVrms)','Status'],
      front.map((c,i)=>['P'+(i+1),icFmt(c.power),icFmt(c.wGbw),icFmt(c.wPm),icFmt(c.wGain),icFmt(c.noise),c.pass?'Pass':'Near']));
    ui('icCandidate').querySelectorAll('[data-pidx]').forEach(el=>el.onclick=()=>{
      icPinned=structuredClone(s); s.ota=front[+el.dataset.pidx].ota; icSaveStorage(); renderIcOta(box,s);
    });
  };
}

function icCurve(rows){
  if(!Array.isArray(rows)||rows.length<2||rows.length>10000||!rows.every(r=>Array.isArray(r)&&r.length===4&&r.every(x=>Number.isFinite(x)&&x>0)))
    throw Error('Use 2–10,000 positive rows of gm/ID, ID/W, gm/gds and fT.');
  const result=rows.map(r=>r.slice()).sort((a,b)=>a[0]-b[0]);
  if(result.some((r,i)=>i&&result[i-1][0]===r[0])) throw Error('Duplicate gm/ID value in the same sweep.');
  return result;
}
function icValidateLab(s){
  const node=s.node??'', kit=s.kit??null, curves=s.curves??[],lutSource=s.lutSource??'';
  if(node!==''&&!Object.hasOwn(icNodePresets,node)) throw Error('Unknown process preset.');
  if(typeof lutSource!=='string'||lutSource.length>255||!Array.isArray(curves)||curves.length>500) throw Error('Invalid characterization metadata.');
  if(kit){
    if(typeof kit.name!=='string'||!kit.name.trim()||kit.name.length>60||typeof kit.lib!=='string'||!/^[/ a-zA-Z0-9_.:-]{1,300}$/.test(kit.lib)||
      ![kit.section,kit.n,kit.p].every(x=>typeof x==='string'&&/^[a-zA-Z0-9_.-]{1,100}$/.test(x))||
      !['um','m'].includes(kit.units)||!['M','X'].includes(kit.prefix)||!Number.isFinite(kit.maxV)||kit.maxV<=0) throw Error('Invalid model library, model name, units or process limit.');
  }
  const corners={...icDefaultCorners(),...s.corners},ota=icSavedOta(s);
  const limits={trials:[10,10000],seed:[0,4294967295],goal:[0,100],vddTol:[0,30],tMin:[-55,25],tMax:[25,175],muScale:[0,.5],dvth:[0,.3],ageVth:[0,300],ageMu:[0,50]};
  if(!['both','process','local'].includes(corners.variation)||![corners.trials,corners.seed].every(Number.isInteger)||
    Object.entries(limits).some(([k,[a,b]])=>!Number.isFinite(corners[k])||corners[k]<a||corners[k]>b)) throw Error('Invalid PVT or trial settings.');
  if(!['miller','folded','telescopic'].includes(ota.topo)||typeof ota.parasitics!=='boolean'||Object.keys(icDefaultOta()).some(k=>!['topo','parasitics'].includes(k)&&(!Number.isFinite(ota[k])||ota[k]<0||(!ota[k]&&!['rz','targetGain'].includes(k))))) throw Error('Invalid OTA parameters.');
  const extra={};
  if(s.fab)extra.fab=icStudyDefaults(icFabFields,s.fab);
  if(s.study){
    const {key,a,b,mode='ideal'}=s.study;
    if(!Object.hasOwn(icStudies,key)||!['ideal','mos'].includes(mode)||[a,b].some((v,i)=>{
      const [lo,hi,step]=icStudyRange(key,i);
      return !Number.isFinite(v)||v<lo||v>hi||(step===1&&!Number.isInteger(v));
    }))throw Error('Invalid circuit study.');
    icStudyPoint(key,a,b,s);
    extra.study={key,a,b,mode};
  }
  for(const k of ['lay','thermW','sram','cdc','clkTree','comp','esd','irGrid','logEff','pas','pkgPdn']){
    if(!s[k])continue;
    if(typeof s[k]!=='object'||Array.isArray(s[k])||!Object.values(s[k]).every(Number.isFinite)) throw Error('Invalid '+k+' settings.');
    extra[k]={...s[k]};
  }
  return {...extra,node,kit,corners,ota,lutSource,curves:curves.map(c=>{
    if(!['n','p'].includes(c.type)||![c.l,c.vds,c.vsb,c.temp].every(Number.isFinite)||!icValidField('l',c.l)||!icValidField('temp',c.temp)||!icValidField('drain',c.vds)||c.vsb<0) throw Error('Invalid device characterization bias.');
    return {...c,rows:icCurve(c.rows)};
  })};
}
function icUseCurve(s,c){
  s.polarity=c.type; Object.assign(s.values,{l:c.l,drain:c.vds,temp:c.temp});
  s.lut=c.rows;s.deviceModel='lut';
}
function icLoadCurves(s,text,name){
  let rows;
  if(/\.json$/i.test(name)) rows=JSON.parse(text);
  else {
    const lines=text.trim().split(/\r?\n/);
    if(/^gm|^type/i.test(lines[0])) lines.shift();
    rows=lines.map(line=>line.split(',').map(x=>/^[np]$/i.test(x.trim())?x.trim().toLowerCase():x.trim()?Number(x):NaN));
  }
  if(!Array.isArray(rows)||rows.length>10000) throw Error('Maximum 10,000 characterization points.');
  const groups=new Map();
  if(rows[0]?.length===9){
    for(const [type,l,vds,vsb,temp,...row] of rows){
      const key=[type,l,vds,vsb,temp].join(',');
      if(!groups.has(key)) groups.set(key,{type,l,vds,vsb,temp,rows:[]});
      groups.get(key).rows.push(row);
    }
  }
  const {curves}=icValidateLab({...s,curves:[...groups.values()],lutSource:name});
  if(curves.length) icUseCurve(s,curves[0]);
  else s.lut=icCurve(rows);
  s.curves=curves;s.lutSource=name;s.deviceModel='lut';
}
function icKitTemplate(s){
  const p=s.values;
  return {name:'Local process',lib:'/path/to/models.lib',section:'tt',n:'nch',p:'pch',prefix:'M',units:'m',maxV:p.vdd,
    device:Object.fromEntries(['vdd','vtn','vtp','kn','kp','lambda','l'].map(k=>[k,p[k]])),
    sheet:icProfile(s).sheet,via:icProfile(s).via,jmax:s.em.jmax};
}
// A preset node also sets mismatch, noise, slope and corner spread. An imported process does not supply them, so it
// falls back to the general defaults instead of being judged with data from another technology.
function icClearNodeFit(s){
  if(!s.node) return;
  const {fmin,fmax}=s.ekv;
  s.ekv={...icDefaultEkv(),fmin,fmax};
  s.corners.dvth=icDefaultCorners().dvth;
  s.values.exponent=icFields.exponent[2];
  s.node='';
}
function icInstallKit(s,data){
  if(!data||!data.device||!Array.isArray(data.jmax)||data.jmax.length!==5||!data.jmax.every(x=>Number.isFinite(x)&&x>0)) throw Error('Use the process template with five positive current density limits.');
  const t=icKitTemplate(s),kit=Object.fromEntries(Object.keys(t).map(k=>[k,data[k]]));
  const next=structuredClone(s);
  icClearNodeFit(next);
  for(const k of Object.keys(t.device)) next.values[k]=kit.device[k];
  Object.assign(next,{node:'',kit,profile:'custom',custom:{name:kit.name,sheet:kit.sheet,via:kit.via},curves:[],lutSource:'',lut:icDefaultLut});
  next.em.jmax=kit.jmax;
  Object.assign(s,icValidate(next));
}
function icParseSpiceModel(text){
  const flat=text.replace(/\r?\n\s*\+/g,' ');
  const found={};
  for(const m of flat.matchAll(/\.model\s+([a-zA-Z0-9_.-]+)\s+(nmos|pmos)\s*\(?([\s\S]*?)(?:\)|(?=\n\s*\.|\n\s*\*|$))/gi)){
    const name=m[1], type=m[2].toLowerCase()==='pmos'?'p':'n', body=m[3];
    const get=k=>{const r=body.match(new RegExp('\\b'+k+'\\s*=\\s*([+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?[numk]?)','i'));if(!r)return null;const s=r[1].toLowerCase(),mult={f:1e-15,p:1e-12,n:1e-9,u:1e-6,m:1e-3,k:1e3}[s.slice(-1)]||1;return parseFloat(s)*mult;};
    const vth=get('vth0')??get('vto'), kp=get('kp'), u0=get('u0'), tox=get('toxe')??get('tox'), lam=get('lambda');
    const knCalc=kp?kp*1e6:(u0&&tox?(u0*(u0>10?1e-4:1))*(3.9*8.854e-12/tox)*1e6:null);
    found[type]={name,vth:vth!=null?Math.abs(vth):null,k:knCalc,lambda:lam};
  }
  if(!found.n&&!found.p) throw Error('No .model <name> nmos/pmos card found in file.');
  return found;
}
function icProcessPanel(box,s){
  const k=s.kit, c=s.curves||[],name=k?.name||icNodePresets[s.node]?.name||'Custom analytical device';
  const v=s.values.vdd*(1+s.corners.vddTol/100);
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>'+esc(name)+'</h3>'+
    icTable(['Process parameter','Active value'],[['High rail',icFmt(v)+' V'],['Device limit',k?k.maxV+' V · '+(v>k.maxV?'Exceeded':'Within limit'):'Unspecified'],['Library',k?k.lib+' · '+k.section:'Preset or Level 1'],['Transistors',k?k.n+' / '+k.p:'Preset'],['Routing',icProfile(s).name]])+
    '<div class="ic-actions"><button id="icKitExample">Download JSON template</button><button id="icKitLoad">Import process</button><input id="icKitFile" type="file" accept=".json" hidden><button id="icModLoad">Import SPICE .model</button><input id="icModFile" type="file" accept=".lib,.spice,.mod,.cir,.txt" hidden></div>'+
    '<p>Use a local .lib path and section, or import a foundry SPICE .model card (Level 1 / BSIM3 / BSIM4) directly to extract Vth, k′, and λ. Check model limits before simulation.</p></section>'+
    '<section class="ic-box"><h3>Characterization · '+esc(s.lutSource||'Illustrative data')+'</h3><p>CSV or JSON rows in gm/ID (V⁻¹), ID/W (µA/µm), gm/gds, fT (GHz). For multiple curves prepend type (n/p), L (µm), |VDS| (V), |VSB| (V), temperature (°C).</p>'+
    '<div class="ic-actions"><button id="icCurves">Import curves</button><button id="icSizeNow">Open sizing →</button></div>'+
    (c.length?'<label>Bias slice<select id="icSlice">'+c.map((x,i)=>icOption(i,x.type.toUpperCase()+'MOS · L '+x.l+' µm · VDS '+x.vds+' V · VSB '+x.vsb+' V · '+x.temp+' °C',c.findIndex(a=>JSON.stringify(a.rows)===JSON.stringify(s.lut)&&a.type===s.polarity&&a.l===s.values.l&&a.temp===s.values.temp&&a.vds===s.values.drain))).join('')+'</select></label>':'')+
    '<div style="max-height:330px;overflow:auto">'+icTable(['gm/ID','ID/W','gm/gds','fT'],s.lut.slice(0,100))+'</div><p>First 100 points shown. Sizing interpolates within the selected slice. Select a new slice when bias or geometry changes.</p></section></div>';
  ui('icKitExample').onclick=()=>downloadText('process.json',JSON.stringify(k||icKitTemplate(s),null,2),'application/json');
  ui('icKitLoad').onclick=()=>ui('icKitFile').click();
  ui('icKitFile').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    try{ icInstallKit(s,JSON.parse(await f.text()));icSaveStorage();renderIC(); }
    catch(err){ ui('icMessage').textContent=err.message;e.target.value=''; }
  };
  ui('icModLoad').onclick=()=>ui('icModFile').click();
  ui('icModFile').onchange=async e=>{
    const f=e.target.files[0];if(!f)return;
    try{
      const parsed=icParseSpiceModel(await f.text());
      if(parsed.n){ if(parsed.n.vth)s.values.vtn=+parsed.n.vth.toPrecision(4); if(parsed.n.k)s.values.kn=+parsed.n.k.toPrecision(4); if(parsed.n.lambda)s.values.lambda=+parsed.n.lambda.toPrecision(4); }
      if(parsed.p){ if(parsed.p.vth)s.values.vtp=+parsed.p.vth.toPrecision(4); if(parsed.p.k)s.values.kp=+parsed.p.k.toPrecision(4); }
      s.kit={...icKitTemplate(s),name:f.name.slice(0,50),lib:f.name,n:parsed.n?.name||'nch',p:parsed.p?.name||'pch'};
      icClearNodeFit(s); icSaveStorage(); renderIC();
    }catch(err){ ui('icMessage').textContent=err.message;e.target.value=''; }
  };
  ui('icCurves').onclick=()=>ui('icLutFile').click();
  ui('icSizeNow').onclick=()=>icGoto('sizing');
  if(c.length)ui('icSlice').onchange=e=>{icUseCurve(s,c[+e.target.value]);icSaveStorage();renderIC();};
}

// Both formats use the same ordered devices and terminals from the reference deck.
function icOpCommands(deck){
  const names=[...deck.matchAll(/^(M\d+)\s/gm)].map(m=>m[1].toLowerCase());
  return ['echo OP_BEGIN','let power_uw = -v(vdd)*i(vdd)*1e6','print power_uw',
    ...names.map(d=>'print @'+d+'[id] @'+d+'[gm] @'+d+'[gds] @'+d+'[vdsat] @'+d+'[vds]'),'echo OP_END'];
}
// ngspice prints "Reference value : 9.00000e-01" progress during a sweep, rewritten with carriage returns and with
// no newline, so the next result can land on the same line ("...e-01cm_mid = 6.9e-02"). How often it prints depends
// on timing, so without this a result is lost only now and then. Every reader of ngspice output goes through here.
function icSpiceLog(text){
  return String(text).replace(/Reference value\s*:\s*[-+]?[\d.]+(?:e[-+]?\d+)?\s*/gi,'\n').replace(/\r(?!\n)/g,'\n');
}
function icMeasuredPower(log){
  log=icSpiceLog(log);
  const val=Number(log.match(/^power_uw\s*=\s*(\S+)/mi)?.[1]);
  return Number.isFinite(val)&&val>=0?val:null;
}
// Output range between the points where the DC gain is 20 dB below its value at mid-supply.
// The log holds both edges; a missing edge leaves the result unknown.
function icMeasuredSwing(log){
  log=icSpiceLog(log);
  const [lo,hi]=['low','high'].map(k=>parseFloat(log.match(RegExp('^swing_'+k+'\\s*=\\s*(\\S+)','mi'))?.[1]));
  return Number.isFinite(hi-lo)&&hi>=lo?hi-lo:null;
}
// Vsw sits inside the DC loop, so it moves the output while the loop finds the input that holds it there.
function icSwingProbe(s){
  const half=s.values.vdd/2;
  return ['dc Vsw '+(-half)+' '+half+' '+s.values.vdd/200,'let swing_gain = db(abs(deriv(v(out))/deriv(v(inp)-v(inn))))',
    'meas dc swing_mid find swing_gain at=0','let swing_drop = swing_gain - swing_mid + 20',
    'meas dc swing_low find v(out) when swing_drop=0 rise=last to=0','meas dc swing_high find v(out) when swing_drop=0 fall=1 from=0'];
}
// Width of the input range. A device out of saturation at mid-supply means no usable range; a side that never
// closes ends where its sweep does, at the rail.
function icMeasuredCm(log){
  log=icSpiceLog(log);
  const [mid,lo,hi,bottom,top]=['mid','low','high','bottom','top'].map(k=>parseFloat(log.match(RegExp('^cm_'+k+'\\s*=\\s*(\\S+)','mi'))?.[1]));
  if(mid<0) return 0;
  const range=(Number.isFinite(hi)?hi:top)-(Number.isFinite(lo)?lo:bottom);
  return mid>=0&&range>=0?range:null;
}
// The devices the input voltage moves: tail, pair and, in a telescopic stack, the cascodes above the pair.
function icCmDevices(s){ return ['telescopic','telescope'].includes(s.ota.topo)?['m0','m1','m2','m3','m4']:['m0','m1','m2']; }
function icCmSave(s){ return 'save all '+icCmDevices(s).map(d=>'@'+d+'[vds] @'+d+'[vdsat]').join(' '); }
// Ecm holds the output at mid-supply while the inputs move out from there towards each rail, which converges where
// a sweep up from 0 V may not. The smallest saturation margin crosses zero at the edges.
function icCmProbe(s){
  const vdd=s.values.vdd, margin=icCmDevices(s).flatMap((d,i)=>{ const m='abs(@'+d+'[vds])-abs(@'+d+'[vdsat])';
    return i?['let cm_next = '+m,'let cm_margin = (cm_margin+cm_next-abs(cm_margin-cm_next))/2']:['let cm_margin = '+m]; });
  return ['dc Vcm '+vdd/2+' 0 '+(-vdd/200),...margin,'let cm_mid = cm_margin[0]','print cm_mid','meas dc cm_bottom min v(vcm)','meas dc cm_low find v(vcm) when cm_margin=0 cross=1',
    'dc Vcm '+vdd/2+' '+vdd+' '+vdd/200,...margin,'meas dc cm_top max v(vcm)','meas dc cm_high find v(vcm) when cm_margin=0 cross=1'];
}
// Low-frequency gain from the supply and from both inputs together, against the differential gain of the sweep just
// run. The transistors of a deck match perfectly, so these compare with psrrNomDb and cmrrNomDb.
// The sweeps end above their start: ngspice 42 runs no point of a decade sweep from 10 Hz to 10 Hz, so the last result was read again.
const icRejectionProbe=['let rej_diff = mag(v(out)[0])','print rej_diff','alter @vac[acmag] = 0','alter @vdd[acmag] = 1','alter @vddb[acmag] = 1','ac dec 1 10 100','let rej_vdd = mag(v(out)[0])','print rej_vdd',
  'alter @vdd[acmag] = 0','alter @vddb[acmag] = 0','alter @vac[acmag] = 1','alter @vcm[acmag] = 1','ac dec 1 10 100','let rej_cm = mag(v(out)[0])','print rej_cm','alter @vcm[acmag] = 0'];
function icMeasuredRejection(log){
  log=icSpiceLog(log);
  const [diff,vdd,cm]=['diff','vdd','cm'].map(k=>parseFloat(log.match(RegExp('^rej_'+k+'\\s*=\\s*(\\S+)','mi'))?.[1]));
  const db=x=>diff>0&&x>0?20*Math.log10(diff/x):null;
  return {psrr:db(vdd),cmrr:db(cm)};
}
function icSpiceNetlist(s,circuit){
  const deck=icReferenceDeck(s,circuit);
  const output={ota:'v(out)',pair:'v(out2)',mos:'i(vd)',mirror:'i(vd)',wire:'v(out)'}[circuit];
  if(!output) throw Error('No testbench for this topology.');
  const ac=['ota','pair'].includes(circuit);
  const opCmd=icOpCommands(deck);
  const traces=ac?['let gain_db = db('+output+')','let phase_deg = 180/pi*ph('+output+')',circuit==='ota'?'wrdata ic-ac.txt gain_db phase_deg':'wrdata ic-wave.txt gain_db phase_deg']:
    ['let response = '+output,'wrdata ic-wave.txt response'];
  const sweep=ac?'ac dec 20 10 1g':circuit==='wire'?'tran 1p 1n':'dc Vd 0 '+s.values.vdd+' '+s.values.vdd/100;
  return deck.replace(/\.end\s*$/,['.control','set wr_singlescale','set wr_vecnames','op',...opCmd,sweep,...traces,'quit','.endc','.end',''].join('\n'));
}
// Loop gain with the feedback closed at DC, so every corner keeps a valid operating point.
function icLoopProbe(s){ return ['folded','telescopic','telescope'].includes(s.ota.topo)?'-v(out)/v(inn)':'-v(out)/v(inp)'; }
// The 1 GH choke stays far above a cascode output resistance even at 10 Hz.
function icOtaStbDeck(s){
  const base=icReferenceDeck(s,'ota'), s1=['folded','telescopic','telescope'].includes(s.ota.topo);
  const hold='Vsw out fb dc 0\nVmid vmid 0 '+(s.values.vdd/2).toFixed(3)+'\nEcm fb fbx vmid vcm 1\n';
  const fb=s1?'Vref inp vcm dc 0\n'+hold+'Lfb fbx inn 1e9\nCinj inn acsrc 1e6\nVac acsrc 0 ac 1':'Vref inn vcm dc 0\n'+hold+'Lfb fbx inp 1e9\nCinj inp acsrc 1e6\nVac acsrc 0 ac 1';
  return '* Closed-loop DC-feedback AC stability (STB) testbench\n'+
    base.replace(/^Vin .*\nVref .*$/m,fb).replace(/\.end\s*$/,'.control\nset wr_singlescale\nset wr_vecnames\nop\n'+icOpCommands(base).join('\n')+'\nac dec 20 10 1g\nlet loop_t = '+icLoopProbe(s)+'\nlet gain_db = db(loop_t)\nlet phase_deg = 180/pi*ph(loop_t)\nwrdata ic-stb.txt gain_db phase_deg\n'+[...icRejectionProbe,...icSwingProbe(s),icCmSave(s),...icCmProbe(s)].join('\n')+'\nquit\n.endc\n.end\n');
}
// The same unity-gain loop gives the output noise that the estimate and the noise target refer to.
function icOtaStepDeck(s){
  const base=icReferenceDeck(s,'ota'), v0=(s.values.vdd/2-0.05).toFixed(3), v1=(s.values.vdd/2+0.05).toFixed(3), s1=['folded','telescopic','telescope'].includes(s.ota.topo);
  const stim=s1?'Vin inp 0 ac 1 pulse('+v0+' '+v1+' 10n 50p 50p 1u 2u)\nVfb inn out 0':'Vin inn 0 ac 1 pulse('+v0+' '+v1+' 10n 50p 50p 1u 2u)\nVfb inp out 0';
  return '* Unity-gain OTA large-signal step settling testbench\n'+
    base.replace(/^Vin .*\nVref .*$/m,stim).replace(/\.end\s*$/,'.control\nset wr_singlescale\nset wr_vecnames\ntran 100p 200n\nlet v_in = v('+(s1?'inp':'inn')+')\nlet v_out = v(out)\nwrdata ic-step.txt v_in v_out\nnoise v(out) Vin dec 20 '+Math.max(1,s.ekv?.fmin||10)+' 10g\nsetplot noise1\nlet unity_noise = onoise_spectrum\nwrdata ic-noise.txt unity_noise\nquit\n.endc\n.end\n');
}
// What a corner sweep measures: row field -> [spec key, label, unit, sign of a better value].
const icPvtMetrics={gain:['gainDb','DC gain','dB',1],ugf:['gbwMhz','UGF','MHz',1],pm:['pmDeg','Phase margin','°',1],power:['powerUw','Power','µW',-1],swing:['swingV','Output swing','V',1],cm:['cmV','Input range','V',1],
  psrr:['psrrNomDb','PSRR without mismatch','dB',1],cmrr:['cmrrNomDb','CMRR without mismatch','dB',1]};
function icPvtWorst(rows,key){
  const sign=icPvtMetrics[key][3],seen=rows.filter(r=>Number.isFinite(r[key]));
  return seen.length?seen.reduce((a,b)=>sign*b[key]<sign*a[key]?b:a):null;
}
// Every case is the deck of icApplyCorner, the same model the estimates use, so supplies, the bias
// voltages derived from them and both device models move together. ngspice applies only the first
// value on an altermod line, hence one line per model parameter.
function icPvtSpiceTb(s,circuit='ota'){
  const ota=circuit==='ota',fp=icFingerprint(s),c=s.corners;
  const deck=x=>(ota?icOtaStbDeck(x):icReferenceDeck(x,circuit)).replace(/^\.control$[\s\S]*?^\.endc\n/m,'');
  const measure=ota?['let power_uw = -v(vdd)*i(vdd)*1e6','print power_uw','ac dec 20 10 1g',
      'let loop_t = '+icLoopProbe(s),'let gain_db = db(loop_t)','let phase_deg = 180/pi*cph(loop_t)',
      'meas ac dc_gain find gain_db at=10','meas ac ugf when gain_db=0 fall=1','meas ac phase_ugf find phase_deg when gain_db=0 fall=1']:
    circuit==='pair'?['ac dec 10 10 1g','meas ac dc_gain max vdb(out2)','meas ac ugf when vdb(out2)=0 fall=1']:
    circuit==='wire'?['tran 1p 1n']:['dc Vd 0 {VDD} 0.1'];
  const cases=icCornerList(s).map(cn=>{
    const at=icApplyCorner(s,cn),x=deck(at);
    return ['* '+cn.name+' '+cn.vdd+' V '+cn.temp+' C',
      ...[...x.matchAll(/^\.model (\w+) \w+ \(level=1 vto=(\S+) kp=(\S+).*/gm)].filter(m=>x.includes(' '+m[1]+' w=')).flatMap(m=>['altermod '+m[1]+' vto='+m[2],'altermod '+m[1]+' kp='+m[3],...(m[0].includes('tnom=')?['altermod '+m[1]+' tnom='+cn.temp]:[])]),
      ...[...x.matchAll(/^(V\w+) \S+ \S+ ([\d.]+|\{VDD\})$/gm)].map(m=>'alter '+m[1]+' = '+m[2]),
      'set temp = '+cn.temp,'op',...measure,...(ota?[...icRejectionProbe,...icSwingProbe(at),...icCmProbe(at)]:[]),
      'echo "PVT '+cn.name+' VDD='+cn.vdd+' TEMP='+cn.temp+' DESIGN='+fp+'"','destroy all'].join('\n').replaceAll('{VDD}',cn.vdd);
  });
  return '* '+cases.length+'-Corner PVT Sweep ('+circuit+') · DESIGN-FINGERPRINT: '+fp+' · aging ΔVth='+(c.ageVth||0)+'mV Δμ='+(c.ageMu||0)+'%\n'+
    deck(s).replace(/\.end\s*$/,'.control\n'+(ota?icCmSave(s)+'\n':'')+cases.join('\n')+'\nquit\n.endc\n.end\n');
}
function icPdkSpiceTb(s,circuit='mos'){
  const kits={
    sky130:{lib:'$PDK_ROOT/sky130A/libs.tech/ngspice/sky130.lib.spice',section:'tt',n:'sky130_fd_pr__nfet_01v8',p:'sky130_fd_pr__pfet_01v8',prefix:'X',units:'um'},
    gf180:{lib:'$PDK_ROOT/gf180mcuD/libs.tech/ngspice/sm141064.ngspice',section:'typical',n:'nfet_03v3',p:'pfet_03v3',prefix:'X',units:'m'}
  };
  const kit=s.kit||kits[s.node], deck=circuit==='stb'?icOtaStbDeck(s):icSpiceNetlist(s,circuit);
  if(!kit||circuit==='wire') return '* Analytical reference · no process model selected for this test\n'+deck;
  const suffix=kit.units==='m'?'u':'';
  // Wrapped device names depend on the local library. Only the CLI can
  // inspect its expanded subcircuits and bind those probes.
  return (kit.prefix==='X'?deck.replace(/^print @m\d+.*$/gmi,''):deck).replace(/^\* Level 1.*$/m,'* Process '+(s.node||'custom')+' | '+kit.section+' | replace $PDK_ROOT with the local path')
    .replace(/^(?:\.model [np]ch.*\n)+/m,()=>(!s.kit&&s.node==='gf180'?'.include "'+kit.lib.replace(/[^/]+$/,'design.ngspice')+'"\n':'')+'.lib "'+kit.lib+'" '+kit.section+'\n')
    .replace(/^(M\w+) (.+?) ([np])ch\d? w=(\S+)u l=(\S+)u$/gm,(_,id,pins,type,w,l)=>{
      const m=s.kit?1:Math.ceil(w/100); // foundry models stop at 100 µm, so wider devices go in parallel
      return (kit.prefix==='X'?'X':'')+id+' '+pins+' '+kit[type]+' W='+(m>1?+(w/m).toPrecision(6):w)+suffix+' L='+l+suffix+(m>1?' m='+m:'');
    });
}
function icXschemExport(s,circuit,pdkMode=false){
  const lines=['v {xschem version=3.4.5 file_version=1.2}','G {}','K {}','V {}','S {}','E {}'];
  const code=[],symbols={V:'vsource',I:'isource',R:'res',C:'capa'};
  const pdkSyms={
    sky130:{n:'sky130_fd_pr/nfet_01v8',p:'sky130_fd_pr/pfet_01v8',u:''},
    gf180:{n:'gf180mcu_fd_pr/nfet_03v3',p:'gf180mcu_fd_pr/pfet_03v3',u:'u'}
  }[pdkMode?s.node:''];
  const nfBase=Math.max(1,icLayoutPlan(s).nf||1);
  let idx=0,pin=0;
  for(const row of icReferenceDeck(s,circuit).replaceAll('{VDD}',String(s.values.vdd)).split('\n')){
    if(!row||/^\*|^CwM|^\.end$/.test(row)) continue; // a schematic holds no layout estimates
    if(row.startsWith('.')){code.push(row);continue;}
    const [id,...args]=row.split(/\s+/),mos=id[0]==='M',p=/^pch/.test(args[4]);
    const x=180+idx%4*360,y=140+Math.floor(idx/4)*220;
    idx++;
    const sym=mos?(pdkSyms?pdkSyms[p?'p':'n']:'devices/'+(p?'pmos4':'nmos4')):'devices/'+symbols[id[0]];
    let attr;
    if(mos&&pdkSyms){
      const wm=(args[5]||'w=1u').match(/w=([\d.]+)/i)?.[1]||'1', lm=(args[6]||'l=0.5u').match(/l=([\d.]+)/i)?.[1]||'0.5';
      const nf=Math.max(1,Math.min(nfBase,Math.round(+wm/4)||1));
      const m=Math.ceil(wm/100);
      attr='L='+lm+pdkSyms.u+' W='+(m>1?+(wm/m).toPrecision(6):wm)+pdkSyms.u+' nf='+nf+' mult='+m;
    }else attr=mos?'model='+args.slice(4).join(' ')+' m=1':'value="'+args.slice(2).join(' ')+'"';
    lines.push('C {'+sym+'.sym} '+x+' '+y+' 0 0 {name='+id+' '+attr+'}');
    const offsets=mos?[[20,p?30:-30],[-20,0],[20,p?-30:30],[20,0]]:[[0,-30],[0,30]];
    offsets.forEach(([a,b],i)=>{
      const tx=x+a+(b?0:a<0?-60:130),ty=y+b+Math.sign(b)*40;
      lines.push('N '+(x+a)+' '+(y+b)+' '+tx+' '+ty+' {lab='+args[i]+'}',
        'C {devices/lab_pin.sym} '+tx+' '+ty+' 0 '+(a>0&&!b?1:0)+' {name=p'+(++pin)+' lab='+args[i]+'}');
    });
  }
  lines.push('C {devices/code_shown.sym} 40 '+(100+Math.ceil(idx/4)*220)+' 0 0 {name=analysis value="'+code.join('\n')+'"}');
  return lines.join('\n')+'\n';
}

// Keep large traces out of localStorage. Files only belong to the active design.
// Bind the most recent result to a specific design and revision. Retain the
// previous evidence for export even when a design no longer matches it.
const icImported=new WeakMap();
function icDesignKey(s){
  return JSON.stringify([s.meta.id,s.meta.rev,s.node??'',s.deviceModel,s.kit,!!s.ota.parasitics,icReferenceDeck(s,'ota')]);
}
function icHash(value){
  const t=JSON.stringify(value); let h=0x811c9dc5;
  for(let i=0;i<t.length;i++){ h^=t.charCodeAt(i); h=Math.imul(h,0x01000193); }
  return (h>>>0).toString(16).padStart(8,'0');
}
// Short content hash of the design deck, embedded in generated PVT logs so an
// imported log can be attributed to the design that produced it. Logs without
// a matching fingerprint are unverifiable and never count as current.
function icFingerprint(s){
  // "pvt2": logs from earlier decks never varied KP or the bias voltages, so they must not match.
  return icHash([icDesignKey(s),'pvt2']);
}
function icPvtFingerprint(rows){
  if(!Array.isArray(rows)||!rows.length)return null;
  const fps=new Set(rows.map(r=>r&&Object.hasOwn(r,'fp')?r.fp:false));
  return fps.size===1&&!fps.has(false)?[...fps][0]:null;
}
function icPvtDesignKey(s){
  return JSON.stringify([icDesignKey(s),icHash(icPvtSpiceTb(s))]);
}
function icPvtCoverage(s,rows){
  const key=({corner,vdd,temp})=>JSON.stringify([corner,+vdd.toPrecision(4),temp]);
  const expected=new Set(icCornerList(s).map(c=>key({...c,corner:c.name})));
  // A case is complete once it has every metric that decides a limit. Rejection without mismatch decides none.
  const complete=new Set(rows.filter(r=>Object.entries(icPvtMetrics).every(([k,[key]])=>!icOtaLimits[key]||Number.isFinite(r[k]))).map(key));
  const observed=new Set(rows.map(key));
  // Identical repeats (e.g. a zero supply tolerance in an older deck) are not
  // conflicts; only a repeated corner with differing results is a duplicate.
  const byKey=new Map();
  for(const r of rows){const k=key(r);if(!byKey.has(k))byKey.set(k,new Set());byKey.get(k).add(JSON.stringify(Object.keys(icPvtMetrics).map(m=>r[m])))}
  const duplicates=[...byKey.values()].filter(v=>v.size>1).length;
  return {expected:expected.size,completed:[...expected].filter(c=>complete.has(c)).length,
    unexpected:[...observed].filter(c=>!expected.has(c)).length,duplicates};
}
function icEvidence(s){
  return icImported.get(s)||(typeof icProjects!=='undefined'&&s===icState&&icProjects.find(p=>p.id===icActiveProjId)?.evidence);
}
function icCurrentResults(s){
  const prev=icEvidence(s);
  if(!prev||prev.design!==icDesignKey(s)) return null;
  if(prev.pvt&&prev.pvtDesign!==icPvtDesignKey(s)){
    const {pvt,pvtDesign,...current}=prev;
    return current;
  }
  return prev;
}
function icStoreRun(s,data){
  data.design=icDesignKey(s);
  data.saved=new Date().toISOString();
  icImported.set(s,data);
  const p=icProjects.find(p=>p.id===icActiveProjId);
  if(!p||s!==icState)return;
  delete data.temporary;
  if(JSON.stringify(data).length<1000000){
    p.evidence=data;
    if(icSaveStorage())return;
  }
  delete p.evidence;
  data.temporary=true;
  icSaveStorage();
}
function icRunInfo(s){
  const data=icEvidence(s);
  if(!data)return '<small class="u-mut">No simulation recorded for this project.</small>';
  const runs=Object.values(data.sources||{});
  const pvtStale=data.pvt&&data.pvtDesign!==icPvtDesignKey(s);
  return '<details id="icRunInfo"><summary>'+
    (icCurrentResults(s)?'':'<strong style="color:var(--orange)">Stale · design changed · rerun required</strong> · ')+
    (pvtStale?'<strong style="color:var(--orange)">PVT stale · sweep settings changed or unavailable</strong> · ':'')+
    esc(data.saved)+' · '+(data.temporary?'Session only · ':'')+'Run details</summary>'+
    runs.map(r=>'<p>'+esc([r.name,r.stage,r.version,r.time,r.sha256].filter(Boolean).join(' · '))+'</p>').join('')+
    '<button id="icEvidenceDl">Save evidence JSON</button></details>';
}
function icBindRun(s,btn,status,done){
  btn.dataset.needs='ngspice';
  const save=ui('icEvidenceDl');
  if(save)save.onclick=()=>downloadText('ota-evidence.json',JSON.stringify(icEvidence(s),null,2),'application/json');
  btn.onclick=async()=>{
    const prior=icCurrentResults(s),key=icDesignKey(s),sources={},data={sources};
    // Retain independent timing and extraction imports on an OTA rerun.
    for(const k of ['par','pvt','paths','report','unit'])if(prior?.[k]!=null)data[k]=prior[k];
    for(const k of ['Sta','Pvt','Par'])if(prior?.sources[k])sources[k]=prior.sources[k];
    btn.disabled=true;
    try{
      const jobs=[['trace',icSpiceNetlist(s,'ota')],['stb',icOtaStbDeck(s)],['step',icOtaStepDeck(s)]];
      for(const [kind,deck] of jobs){
        const file=deck.match(/^wrdata (\S+)/m)[1];
        status.textContent='Running '+file+' via local ngspice…';
        const res=await fetch('http://127.0.0.1:8765/run-ngspice',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deck})});
        const result=await res.json();
        if(!res.ok||!result.ok)throw Error(result.error||'Bridge error');
        if(!btn.isConnected||s!==icState||key!==icDesignKey(s))return;
        if(!result.wave||result.file&&result.file!==file)throw Error('Missing '+file+' from bridge');
        const stage='Simulated';
        sources[kind]={name:file,stage,version:(result.version||'ngspice')+' · Level 1',time:new Date().toISOString(),sha256:result.sha256,deck};
        data[kind]={...icParseTrace(result.wave),name:file,stage};
        if(kind==='step'){
          if(!result.noise)throw Error('Missing ic-noise.txt');
          data.noise={...icParseTrace(result.noise),name:'ic-noise.txt (Level 1, no flicker noise)',stage};
        }
        if(kind==='stb'){
          data.op=icParseOp(result.log);
          data.power=icMeasuredPower(result.log);
          data.swing=icMeasuredSwing(result.log);
          data.cm=icMeasuredCm(result.log);
          data.rejection=icMeasuredRejection(result.log);
        }
      }
      icStoreRun(s,data);
      done();
    }catch(err){
      status.textContent=err instanceof TypeError?WbBridge.offline():'Simulation stopped ('+err.message+').';
    }finally{btn.disabled=false;}
  };
}

function icParseTrace(text){
  const lines=text.trim().split(/\r?\n/), fields=line=>line.trim().split(/\s*,\s*|\s+/);
  const head=fields(lines.shift()), rows=lines.map(line=>fields(line).map(t=>t===''?NaN:Number(t)));
  if(!['frequency','time','v-sweep','voltage','temp-sweep'].includes(head[0])||head.length<2||head.length>10||rows.length<2||rows.length>100000)
    throw Error('Use frequency, time or v-sweep followed by 1–9 signal columns and 2–100,000 samples.');
  const log=head[0]==='frequency';
  for(let i=0;i<rows.length;i++){
    const a=rows[i];
    if(a.length!==head.length||!a.every(Number.isFinite)||(i&&a[0]<=rows[i-1][0])||(log&&a[0]<=0)) throw Error('Check numeric samples and increasing scale on line '+(i+2)+'.');
  }
  const g=head.indexOf('gain_db'),p=head.indexOf('phase_deg'),ni=head.indexOf('unity_noise');
  let unity=null,pm=null,noiseVrms=null;
  if(log&&g>0){
    for(let i=1;i<rows.length;i++){
      const a=rows[i-1],b=rows[i];
      if(a[g]>0&&b[g]<=0){
        const u=a[g]/(a[g]-b[g]);
        unity=a[0]*(b[0]/a[0])**u;
        if(p>0){
          const d=b[p]-a[p];
          pm=180+a[p]+u*(d>180?d-360:d< -180?d+360:d);
          if(pm>180)pm-=360;
        }
        break;
      }
    }
  }
  if(log&&ni>0){
    let area=0;
    for(let i=1;i<rows.length;i++) area+=0.5*(rows[i-1][ni]**2+rows[i][ni]**2)*(rows[i][0]-rows[i-1][0]);
    noiseVrms=Math.sqrt(Math.max(0,area));
  }
  let stepMetrics=null;
  if(head[0]==='time'){
    const vo=head.indexOf('v_out')>0?head.indexOf('v_out'):1;
    const y0=rows[0][vo], y1=rows.at(-1)[vo], dy=y1-y0;
    if(Math.abs(dy)>1e-3){
      let maxSlope=0, peak=y1, settle=rows[0][0];
      for(let i=1;i<rows.length;i++){
        const dt=rows[i][0]-rows[i-1][0];
        if(dt>0) maxSlope=Math.max(maxSlope,Math.abs((rows[i][vo]-rows[i-1][vo])/dt));
        if((dy>0&&rows[i][vo]>peak)||(dy<0&&rows[i][vo]<peak)) peak=rows[i][vo];
        if(Math.abs(rows[i][vo]-y1)>0.01*Math.abs(dy)) settle=rows[i][0];
      }
      stepMetrics={slewVus:maxSlope/1e6,overshootPct:Math.max(0,100*Math.abs(peak-y1)/Math.abs(dy)),settleNs:settle*1e9};
    }
  }
  let bgrMetrics=null, snmMetrics=null;
  if(head[0]==='temp-sweep'){
    const ys=rows.map(r=>r[1]), vMin=Math.min(...ys), vMax=Math.max(...ys), vMid=ys[Math.floor(ys.length/2)];
    const tSpan=Math.max(1e-6,rows.at(-1)[0]-rows[0][0]);
    bgrMetrics={vMid,dvMv:(vMax-vMin)*1e3,tcPpm:1e6*(vMax-vMin)/(Math.max(1e-6,Math.abs(vMid))*tSpan)};
  }
  if(head[0]==='v-sweep'&&rows[0][1]>rows.at(-1)[1]+0.2){
    let hi=0, lo=0, vmV=rows[0][0];
    for(const [vx,vy] of rows){
      if(vy>vx) hi=Math.max(hi,(vy-vx)/Math.SQRT2);
      else lo=Math.max(lo,(vx-vy)/Math.SQRT2);
      if(Math.abs(vy-vx)<Math.abs(rows.find(r=>r[0]===vmV)[1]-vmV)) vmV=vx;
    }
    if(hi>0&&lo>0) snmMetrics={snmMv:Math.min(hi,lo)*1e3,vmV,mirror:rows.map(([vx,vy])=>[vy,vx]).sort((a,b)=>a[0]-b[0])};
  }
  return {head,rows,log,unity,pm,noiseVrms,stepMetrics,bgrMetrics,snmMetrics};
}
function icParseParasitics(text){
  const nodes=new Map(); let totalR=0, totalC=0, count=0;
  const val=s=>{const m=String(s).trim().toLowerCase().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(meg|[fpnumk])?/);if(!m)return NaN;return +m[1]*({f:1e-15,p:1e-12,n:1e-9,u:1e-6,m:1e-3,k:1e3,meg:1e6}[m[2]]||1);};
  for(const line of text.split(/\r?\n/)){
    const t=line.trim();
    if(!t||t[0]==='*'||t[0]==='.') continue;
    const p=t.split(/\s+/);
    if(p.length<4) continue;
    const v=val(p[3]);
    if(!Number.isFinite(v)||v<=0) continue;
    if(/^c/i.test(p[0])){
      totalC+=v; count++;
      for(const n of [p[1],p[2]]) if(n!=='0'&&!/^gnd$/i.test(n)) nodes.set(n,(nodes.get(n)||0)+v);
    }else if(/^r/i.test(p[0])){ totalR+=v; count++; }
  }
  if(!count) throw Error('No extracted R/C elements found. Load a Magic ext2spice .spice file.');
  const list=[...nodes.entries()].sort((a,b)=>b[1]-a[1]).map(([node,cF])=>({node,cPf:cF*1e12}));
  return {nodes:list,totalCPf:totalC*1e12,totalROhm:totalR,count};
}
function icSignoffBundleSh(s){
  const decks=[['ota.cir',icSpiceNetlist(s,'ota')],['ota-stb.cir',icOtaStbDeck(s)],['ota-step.cir',icOtaStepDeck(s)],['ota-pvt.cir',icPvtSpiceTb(s,'ota')]];
  return ['#!/usr/bin/env bash','set -euo pipefail','# Reproducible ngspice IC sign-off pack ('+s.meta.name+' '+s.meta.rev+')',
    ...decks.flatMap(([f,txt])=>['cat <<\'EOF\' > '+f,txt.trimEnd(),'EOF','ngspice -b '+f+' > '+f.replace('.cir','.log')+' 2>&1','echo "OK '+f+'"']),
    'echo "Simulations finished. Review results. Import ic-ac.txt, ic-stb.txt, ic-step.txt, ic-noise.txt, ota-stb.log and ota-pvt.log into Results."',''].join('\n');
}
function icParsePvt(text){
  const rows=[]; let cur={},low=NaN,high=NaN,block='';
  for(const line of icSpiceLog(text).split(/\r?\n/)){
    if(/^(?:cm|rej)_/i.test(line)) block+=line+'\n';
    const m=line.match(/^\s*(dc_gain|ugf|phase_ugf|power_uw|swing_low|swing_high)\s*=\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i);
    if(m){
      const k=m[1].toLowerCase(), v=+m[2];
      if(k==='dc_gain') cur.gain=v;
      else if(k==='ugf') cur.ugf=v/1e6;
      else if(k==='power_uw') cur.power=v;
      else if(k==='swing_low') low=v;
      else if(k==='swing_high') high=v;
      else{ const pm=((180+v)%360+360)%360; cur.pm=pm>180?pm-360:pm; }
    }
    const p=line.match(/^PVT\s+(\S+)\s+VDD=([+-]?[\d.eE+-]+)\s+TEMP=([+-]?[\d.eE+-]+)(?:\s+DESIGN=([0-9a-f]+))?/);
    if(p){ rows.push({corner:p[1],vdd:+p[2],temp:+p[3],gain:null,ugf:null,pm:null,power:null,swing:high>=low?high-low:null,cm:icMeasuredCm(block),...icMeasuredRejection(block),...cur,...(p[4]?{fp:p[4]}:{})}); cur={}; low=high=NaN; block=''; }
  }
  if(!rows.length) throw Error('No PVT records found. Export Multi-corner PVT (.cir) and run ngspice -b pvt.cir > pvt.log.');
  return rows;
}
function icParseOp(text){
  const map=new Map();
  for(const line of text.split(/\r?\n/)){
    const m=line.match(/@(?:m\.x)?(m\w+)(?:\.[\w.]+)?\[(id|gm|gds|vdsat|vds|vth)\]\s*=\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)/i);
    if(m){
      const name=m[1].toUpperCase(), k=m[2].toLowerCase(), v=+m[3];
      if(!Number.isFinite(v))continue;
      if(!map.has(name)) map.set(name,{name});
      map.get(name)[k]=v;
    }
  }
  const rows=[...map.values()].filter(r=>Number.isFinite(r.id)||Number.isFinite(r.gm));
  if(!rows.length) throw Error('No MOSFET .op records found. Export a deck and run ngspice -b design.cir > op.log.');
  return rows;
}
function icOtaDevices(s){
  return icReferenceDeck(s,'ota').split('\n').filter(line=>/^M[1-9]\d* /.test(line)&&!(s.ota.topo==='miller'&&line.startsWith('M6 '))).map(line=>{ // M0 is drawn as Itail, the Miller M6 as I2
    const [name,d,g,src,b,type,w,l]=line.split(' '),p=/^pch/.test(type);
    const group=s.ota.topo==='miller'?name==='M5'?2:1:p?2:1;
    return {name,d,g,src,b,p,group,w:parseFloat(w.slice(2)),l:parseFloat(l.slice(2))};
  });
}
function icOpStats(r){
  const id=Math.abs(r?.id),gm=Math.abs(r?.gm),v=Math.abs(r?.vds),sat=Math.abs(r?.vdsat);
  const margin=(v-sat)*1000;
  const region=!Number.isFinite(id)||!Number.isFinite(margin)?'Unmeasured':id===0||gm===0?'Off':margin<0?'Triode':'Saturation';
  const fmt=(x,u)=>Number.isFinite(x)?icFmt(x)+u:'—';
  return {region,margin,id:fmt(id*1e6,' µA'),fields:[
    ['|ID|',fmt(id*1e6,' µA')],['gm / ID',fmt(gm/id,' V⁻¹')],['|VDS|',fmt(v,' V')],
    ['|VDSAT|',fmt(sat,' V')],['Headroom',fmt(margin,' mV')],['Region',region]]};
}
// Bias estimate for an unsimulated device, from the same gm equations as icEvaluateOta.
// Drain voltage is not modeled, so headroom and region stay unmeasured.
function icOpEstimate(s,d){
  const o=s.ota,p=s.values,half=o.itail/2;
  const n=+d.name.slice(1),id=o.topo==='miller'?(n===5?o.i2:half):o.topo==='folded'?(n<3?half:n<5?half+o.i2:o.i2):half;
  const K=273.15+p.temp,beta=(d.p?p.kp:p.kn)*(K/298.15)**(-p.exponent)*d.w/d.l,ov=Math.sqrt(2*id/beta);
  const lut=s.deviceModel==='lut'?icLutDevice(s,d.p?'p':'n',id,d.w,d.l):null;
  const gm=lut?lut.gm:s.deviceModel==='ekv'?id/Math.hypot(s.ekv.n*KB*K/QE,ov/2):Math.sqrt(2*beta*id);
  return {name:d.name,id:id*1e-6,gm:gm*1e-6,vdsat:2*id/gm};
}
// Parts other than transistors that the inspector can size.
const icOtaParts={Itail:['itail','Tail current source'],I2:['i2','Output bias current'],Rz:['rz','Nulling resistor'],
  Cc:['cc','Miller compensation'],CL:['cl','Load capacitance']};
// Every value the OTA uses besides W and L, by the part that carries it. Folded cascodes have no CC or RZ.
function icOtaPartNames(o){
  const fields=icOtaStudyFields(o);
  return Object.entries(icOtaParts).filter(([,[key]])=>key==='cl'||fields[key]).map(([name])=>name);
}
// Shared by the schematic view and the OTA designer. Inputs carry data-linked; the caller applies edits.
function icInspectorHtml(s,name,op){
  const limits={...icOtaStudyFields({...s.ota,topo:'miller'}),cl:['CL','pF',0.05]};
  const input=key=>{
    const [label,unit,min]=limits[key];
    return '<label>'+label+' ('+unit+')<input type="number" aria-label="'+label+' in '+unit+'" data-linked="'+key+'" step="any" min="'+min+'" value="'+s.ota[key]+'"></label>';
  };
  if(icOtaParts[name]){
    const [key,role]=icOtaParts[name];
    const real={Itail:['M0','two input devices in parallel',2*s.ota.w1,s.ota.l1],I2:['M6','L2 at the current density of the pair',icOtaSinkWidth(s.ota),s.ota.l2]}[name];
    const m=real&&icOpStats(op?.find(r=>r.name===real[0])).margin;
    return '<h3>'+name+' · '+role+'</h3><div class="ic-size">'+input(key)+'</div>'+
      (real?'<small>'+real[0]+', '+real[1]+': '+icFmt(real[2])+'/'+real[3]+' µm.'+(Number.isFinite(m)?' Simulated headroom '+icFmt(+m.toPrecision(3))+' mV.':'')+'</small>':'');
  }
  const all=icOtaDevices(s),d=all.find(a=>a.name===name)||all[0];
  const run=op?.find(r=>r.name===d.name),stats=icOpStats(run||icOpEstimate(s,d));
  return '<h3>'+d.name+' · '+(d.p?'PMOS':'NMOS')+'</h3><small>D '+d.d+' · G '+d.g+' · S '+d.src+' · B '+d.b+'</small>'+
    '<div class="ic-size">'+input('w'+d.group)+input('l'+d.group)+'</div><small>Sizes '+all.filter(a=>a.group===d.group).map(a=>a.name).join(', ')+'</small>'+
    '<dl>'+stats.fields.map(([k,v])=>'<dt>'+k+'</dt><dd class="'+(stats.margin<0&&(k==='Headroom'||k==='Region')?'ic-low':'')+'">'+
      (run?v:v.replace(/^[\d.]+/,x=>'≈ '+icFmt(+(+x).toPrecision(3))))+'</dd>').join('')+'</dl>'+
    '<small>'+(run?'Simulated operating point.':'Estimated bias at '+icFmt(s.values.vdd)+' V, '+icFmt(s.values.temp)+' °C. Simulate for VDS, headroom and region.')+'</small>';
}
function icOtaSchematicSvg(s,op,interactive=false){
  const o=s.ota,m=o.topo==='miller',f=o.topo==='folded';
  // Columns list devices connected vertically. Identical pin labels share a net.
  const columns=m?[[3,1],[4,2],[5]]:f?[[3,1],[4,2],[5,9,7],[6,10,8]]:[[7,5,3,1],[8,6,4,2]];
  const h=m?330:450,dx=f?168:m?206:250,x0=f?76:m?96:170;
  const devices=icOtaDevices(s);
  const line=d=>'<path d="'+d+'" stroke="#93afbe" fill="none" stroke-width="1.8"/>';
  const label=(x,y,t,c='#c4d6e3',a='start')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+a+'" fill="'+c+'">'+t+'</text>';
  const pin=(x,y,t)=>label(x+6,y+4,t,'#5de5da');
  let body='<g font-family="monospace" font-size="14">';
  const vddEnd=x0+dx*(m?2:1),low=h-83;
  body+=line('M'+x0+' 25H'+vddEnd)+pin(x0,12,'vdd');
  columns.forEach((col,i)=>{
    const x=x0+i*dx,step=(low-25)/(m?2:col.length);
    body+=line('M'+x+' 25V'+(25+step*col.length));
    if(f&&i>1)body+=pin(x,22,'fn'+(i-1));
    col.forEach((num,j)=>{
      const d=devices[num-1],y=25+step*(j+.5),r=op?.find(a=>a.name===d.name),stats=icOpStats(r);
      const color=stats.margin<0?'#ff987e':d.p?'#ffc781':'#70d9ff';
      const net=d.p?d.d:d.src;
      body+='<g data-part="'+d.name+'" transform="translate('+x+' '+y+')" '+(interactive?'data-icdev="'+d.name+'" role="button" tabindex="0" aria-label="Inspect '+d.name+'"':'')+'>'+
        '<rect x="-30" y="-33" width="126" height="66" rx="8" fill="#0b1219" stroke="transparent"/>'+
        line('M0 -33V-16H-12V16H0V33M-18 -17V17M-38 0H-18')+
        (d.p?'<circle cx="-23" r="4" stroke="#ffc781" stroke-width="2" fill="#0b1219"/>':'')+
        label(-41,5,d.g,'#5de5da','end')+label(6,-3,d.name,color)+
        label(6,16,r?stats.id:d.w+'/'+d.l,'#d1e1ee')+'</g>';
      if(j<col.length-1||net==='out')body+=pin(x,25+step*(j+1),net);
    });
  });
  const mid=x0+dx/2;
  const act=n=>interactive?' data-icdev="'+n+'" role="button" tabindex="0" aria-label="Inspect '+n+'"':'';
  const sink=(x,y,t)=>'<g data-part="'+t.split(' ')[0]+'"'+act(t.split(' ')[0])+'>'+line('M'+x+' '+y+'v50m-10 0h20m-16 5h12m-9 5h6')+
    '<circle cx="'+x+'" cy="'+(y+25)+'" r="14" fill="#0b1219" stroke="#93afbe" stroke-width="2"/>'+
    line('M'+x+' '+(y+16)+'v17m-5 -6l5 6 5 -6')+label(x+22,y+29,t)+'</g>';
  body+=line('M'+x0+' '+low+'h'+dx)+pin(mid,low-10,'ntail')+sink(mid,low,'Itail '+o.itail+' µA')+label(mid+22,low+45,'M0 '+icFmt(2*o.w1)+'/'+o.l1,'#d1e1ee');
  if(m){
    const x=vddEnd,y=(25+low)/2;
    const cx=x-dx,cy=y+31;
    body+=line('M'+x+' '+y+'V'+low)+sink(x,low,'I2')+label(x-22,low+29,'M6 '+icFmt(icOtaSinkWidth(o))+'/'+o.l2,'#d1e1ee','end')+line('M'+cx+' '+y+'v31h66m40 0h30m8 0h'+(dx-144))+
      '<g data-part="Rz"'+act('Rz')+'>'+line('M'+(cx+66)+' '+cy+'l5 -7 10 14 10 -14 10 14 5 -7')+label(x-136,y+57,'Rz')+'</g>'+
      '<g data-part="Cc"'+act('Cc')+'>'+line('M'+(cx+136)+' '+(cy-10)+'v20m8 -20v20')+label(x-80,y+57,'Cc')+'</g>';
  }else if(f){
    for(const i of [2,3])body+=line('M'+(x0+dx*i)+' '+low+'v6m-10 0h20m-16 5h12m-9 5h6');
  }
  body+='<g data-part="CL"'+act('CL')+'>'+line('M614 '+(low+28)+'h14v-12m0 12v12m8 -24v24m0 -12h30m-4 -8v16')+
    label(582,low+33,'out','#5de5da')+label(610,low+57,'CL '+o.cl+'p')+'</g></g>';
  return icSchemWrap('icSvgOta','OTA · '+(op?'DC current':'W/L in µm')+' · matching labels share a net',body,h,686);
}
function icOtaDesk(box,s){
  const all=icOtaDevices(s),run=icCurrentResults(s),op=run?.op,profile=icProfile(s);
  const state=icViews.get('otaDesk')||{dev:'M1',tab:'op'};
  icViews.set('otaDesk',state);
  const desk=document.createElement('section');
  desk.className='ic-box ic-desk';
  box.prepend(desk);
  const pick=(name,title)=>'<button data-icdev="'+name+'">'+name+(title?' <small>'+title+'</small>':'')+'</button>';
  const tabs={op:'Operating point',trace:run?.sources.Wave?'Imported':'AC',stb:'Stability',step:'Step',noise:'Noise',bode:'Estimate'};
  desk.innerHTML='<div class="ic-actions"><strong>'+esc(s.meta.name+' · '+s.meta.rev)+'</strong><small>'+
    esc(icNodePresets[s.node]?.name||profile.name)+' · TT · '+s.values.temp+' °C · '+s.values.vdd+' V · Level 1</small></div>'+
    '<div class="ic-actions" id="icDeskTools"><label for="icOtaTopo">Topology<select id="icOtaTopo" aria-label="OTA topology">'+
      icOption('miller','Two-Stage Miller OTA',s.ota.topo)+icOption('folded','Folded-Cascode OTA',s.ota.topo)+icOption('telescopic','Telescopic OTA',s.ota.topo)+'</select></label>'+
      '<button id="icSimOta">Run local ngspice</button>'+
      '<label class="ic-check" title="Adds the junction and wiring capacitance of every transistor to the estimate and the simulation files"><input id="icOtaPar" type="checkbox"'+(s.ota.parasitics?' checked':'')+'>Include layout parasitics</label>'+
      (icOtaStudyFields(s.ota).cc?'<button id="icOtaAuto" title="The smallest CC that reaches the phase margin target at the nominal corner, and RZ to cancel the second pole">Estimate CC &amp; RZ</button>':'')+'</div>'+
    '<div role="status" id="icDeskStatus"></div>'+icRunInfo(s)+'<p class="sch-limit-note" data-sch-note></p>'+
    '<div class="ic-desk-body"><div class="ic-tree"><h3>Devices</h3>'+all.map(d=>pick(d.name,d.p?'P':'N')).join('')+
      '<h3>Parts</h3>'+icOtaPartNames(s.ota).map(n=>{ const key=icOtaParts[n][0]; return pick(n,icFmt(s.ota[key])+' '+{itail:'µA',i2:'µA',cc:'pF',rz:'kΩ',cl:'pF'}[key]); }).join('')+'</div>'+
    '<div class="ic-diagram">'+icOtaSchematicSvg(s,op,true)+'</div><div id="icInspector"></div></div>'+
    '<div class="ic-actions" id="icOtaTabs">'+Object.entries(tabs).map(([k,v])=>'<button data-icplot="'+k+'">'+v+'</button>').join('')+'</div>'+
    '<div id="icOtaPlot"></div>';
  icBindRun(s,ui('icSimOta'),ui('icDeskStatus'),()=>renderIcOta(box,s));
  const stat=d=>icOpStats(op?.find(r=>r.name===d.name));
  let lever=null;
  const parts=icOtaPartNames(s.ota);
  function select(name){
    const dev=parts.includes(name)?name:(all.find(a=>a.name===name)||all[0]).name;
    state.dev=dev;
    desk.querySelectorAll('[data-icdev]').forEach(el=>{
      const active=el.dataset.icdev===dev;
      el.setAttribute('aria-pressed',active);
      if(el.closest('tr'))el.closest('tr').classList.toggle('ic-hit',active);
    });
    ui('icInspector').innerHTML=icInspectorHtml(s,dev,op);
    // The field the spec note names is the one a Fix control focuses.
    if(lever) ui('icInspector').querySelector('[data-linked="'+lever.param+'"]')?.setAttribute('data-sch-lever','');
    desk.querySelectorAll('#icInspector [data-linked]').forEach(el=>el.onchange=()=>{
      if(!el.value||!el.reportValidity()) return;
      const key=el.dataset.linked;
      s.ota[key]=el.valueAsNumber; icSaveStorage(); renderIcOta(box,s);
      box.querySelector('#icInspector [data-linked="'+key+'"]')?.focus({preventScroll:true});
    });
  }
  function show(tab){
    state.tab=tab;
    desk.querySelectorAll('[data-icplot]').forEach(el=>el.setAttribute('aria-pressed',el.dataset.icplot===tab));
    const div=ui('icOtaPlot'),t=run?.[tab];
    if(tab==='bode')div.innerHTML=icBodeSvg(s,div.clientWidth);
    else if(tab==='op'){
      const rows=all.map(d=>[d.name,...stat(d).fields.map(a=>a[1])]);
      div.innerHTML=op?'<p>'+esc(run.sources.Op?run.sources.Op.name+' · '+run.sources.Op.stage:'Stability deck · DC feedback')+' · '+op.length+' records · Supply '+icFmt(run.power)+' µW</p>'+
        icTable(['Device',...stat(all[0]).fields.map(a=>a[0])],rows):
        '<p>Run local ngspice or import an OTA .op log in Results to see currents and saturation margins.</p>';
      div.querySelectorAll('tbody tr').forEach((tr,i)=>tr.firstElementChild.innerHTML=pick(all[i].name));
    }else if(t){
      const g=t.head.indexOf('gain_db');
      const val={gainDb:g>0?t.rows[0][g]:null,pmDeg:t.pm,gbwMhz:t.unity?t.unity/1e6:null,powerUw:run.power,swingV:run.swing,cmV:run.cm};
      const margin=icSpecs(s).filter(a=>val[a[1]]!=null).map(([label,k,target,u,dir=1])=>{
        const diff=dir*(val[k]-target);
        return label+' '+icFmt(val[k])+' '+u+' ('+(diff>=0?'+':'')+icFmt(diff)+')';
      });
      div.innerHTML='<div class="ic-actions"><select aria-label="Signal">'+t.head.slice(1).map((a,i)=>'<option value="'+(i+1)+'">'+esc(a)+'</option>').join('')+
        '</select><small>'+esc(t.name)+' · '+esc(t.stage)+'</small></div>'+
        (g>0?'<p>Value (margin to target) · '+margin.join(' · ')+'</p>':'')+'<div id="icScope"></div>';
      const channel=div.querySelector('select');
      channel.onchange=()=>icPlot(ui('icScope'),t,+channel.value);
      if(tab==='step'&&t.head.includes('v_out'))channel.value=t.head.indexOf('v_out');
      channel.onchange();
    }else div.innerHTML='<p>Run local ngspice to capture this trace.</p>';
    select(state.dev);
  }
  desk.onclick=e=>{
    const el=e.target.closest('[data-icdev],[data-icplot],tbody tr');
    if(el?.dataset.icplot)show(el.dataset.icplot);
    else if(el)select(icSelDev=el.dataset.icdev||el.firstElementChild.textContent);
  };
  desk.onkeydown=e=>{
    if(e.target.matches('g[data-icdev]')&&['Enter',' '].includes(e.key)){e.preventDefault();select(icSelDev=e.target.dataset.icdev);}
  };
  const limit=icShowLimit(desk,s,icFocusCheck(icCheckAll(s).checks.filter(c=>c.key)));
  // The lever is sized in the inspector, beside the drawing that outlines it: one place for each value.
  const leverPart=limit&&(limit.parts.find(n=>all.some(d=>d.name===n)||parts.includes(n)));
  lever=leverPart?limit:null;
  if(lever){
    desk.querySelector('[data-sch-note]').insertAdjacentHTML('beforeend',' <button type="button" data-sch-edit>Edit '+esc(limit.label)+' on '+esc(leverPart)+'</button>');
    desk.querySelector('[data-sch-edit]').onclick=()=>{ select(icSelDev=leverPart); ui('icInspector').querySelector('[data-sch-lever]')?.focus(); };
  }
  // Arriving from a Fix control opens the inspector on the limiting device, once.
  if(leverPart&&icSpecPick&&state.pick!==icSpecPick) state.dev=leverPart;
  else if(all.some(d=>d.name===icSelDev)||parts.includes(icSelDev)) state.dev=icSelDev;
  state.pick=icSpecPick;
  show(state.tab);
}
function icAttachSimOp(box,s){
  const op=icCurrentResults(s)?.op;
  if(op?.length){
    box.insertAdjacentHTML('beforeend','<section class="ic-box" style="margin-top:10px"><h3>Simulated .op back-annotation ('+op.length+' devices)</h3>'+
      icTable(['Device','ID (µA)','gm (µS)','ro (kΩ)','Vdsat (mV)','Vds (V)','Sat margin (mV)'],op.map(r=>{
        const vds=Math.abs(r.vds), vdsat=Math.abs(r.vdsat);
        return [r.name,r.id==null?'—':icFmt(Math.abs(r.id)*1e6),r.gm==null?'—':icFmt(r.gm*1e6),r.gds?icFmt(1e-3/Math.abs(r.gds)):'—',r.vdsat==null?'—':icFmt(vdsat*1e3),r.vds==null?'—':icFmt(vds),r.vds!=null&&r.vdsat!=null?icFmt((vds-vdsat)*1e3):'—'];
      }))+'</section>');
  }
  // Cross-probe: clicking a transistor label in SVG or a device row highlights matching entries.
  const highlight=id=>{
    box.querySelectorAll('[data-xprobe]').forEach(el=>el.style.outline=el.dataset.xprobe===id?'2px solid var(--orange)':'');
    box.querySelectorAll('tbody tr').forEach(tr=>{
      const hit=tr.firstElementChild&&new RegExp('\\b'+id+'\\b','i').test(tr.firstElementChild.textContent);
      tr.style.background=hit?'rgba(255,159,67,.18)':'';
    });
  };
  box.querySelectorAll('svg text').forEach(t=>{
    const m=t.textContent.trim().match(/^(M\d+)\b/);
    if(m){ t.dataset.xprobe=m[1]; t.style.cursor='pointer'; t.onclick=()=>highlight(m[1]); }
  });
  box.querySelectorAll('tbody tr').forEach(tr=>{
    const m=tr.firstElementChild?.textContent.trim().match(/\b(M\d+)\b/);
    if(m){ tr.style.cursor='pointer'; tr.onclick=()=>highlight(m[1]); }
  });
}
function icParseSta(text){
  const paths=[];let path=null;
  for(const line of text.split(/\r?\n/)){
    const m=line.trim().match(/^(Startpoint|Endpoint|Path Group|Path Type):\s*(.+)/i);
    if(m){
      const key=m[1].toLowerCase();
      if(key==='startpoint') path={};
      if(path)path[key]=m[2];
    }
    const slack=line.match(/^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s+slack\b/i);
    if(path?.endpoint&&slack&&Number.isFinite(+slack[1])){
      paths.push({...path,slack:+slack[1]});path=null;
    }
  }
  if(!paths.length) throw Error('No complete OpenSTA paths. Include startpoint, endpoint, path type and numeric slack.');
  return paths.sort((a,b)=>a.slack-b.slack);
}
// Match by signal and physical coordinate, with no extrapolation.
function icAlignTrace(primary,secondary,col){
  const k=secondary.head.indexOf(primary.head[col]);
  if(k<1||primary.head[0]!==secondary.head[0])return null;
  const data=secondary.rows,scale=primary.log?Math.log10:x=>x;
  let j=1;
  return primary.rows.map(([x])=>{
    if(x<data[0][0]||x>data.at(-1)[0])return [x,null];
    while(j<data.length-1&&data[j][0]<x)j++;
    const a=data[j-1],b=data[j],f=(scale(x)-scale(a[0]))/(scale(b[0])-scale(a[0]));
    return [x,a[k]+f*(b[k]-a[k])];
  });
}
function icPlot(node,trace,col,overlay=null){
  const {rows,log,head}=trace,scale=x=>log?Math.log10(x):x;
  const ovs=overlay?(Array.isArray(overlay)?overlay:[overlay]):[];
  const min=scale(rows[0][0]),max=scale(rows.at(-1)[0]);
  let lo=Infinity,hi=-Infinity;
  for(const a of rows){lo=Math.min(lo,a[col]);hi=Math.max(hi,a[col]);}
  for(const ov of ovs) for(const a of ov.rows){if(Number.isFinite(a[1])){lo=Math.min(lo,a[1]);hi=Math.max(hi,a[1]);}}
  const x=a=>90+550*(scale(a[0])-min)/(max-min),y=v=>hi===lo?116:205-180*(v-lo)/(hi-lo);
  const points=rows.map(a=>x(a).toFixed(2)+','+y(a[col]).toFixed(2)).join(' ');
  const ovLines=ovs.map(ov=>'<polyline points="'+ov.rows.filter(a=>Number.isFinite(a[1])).map(a=>x(a).toFixed(2)+','+y(a[1]).toFixed(2)).join(' ')+'" stroke="'+(ov.color||'var(--orange)')+'" stroke-width="1.6" stroke-dasharray="5 3" fill="none"/>').join('');
  node.innerHTML='<svg viewBox="0 0 680 250" role="img" aria-label="'+esc(head[col])+'" style="width:100%;max-height:320px">'+
    [0,.25,.5,.75,1].map(t=>'<path d="M90 '+(25+180*t)+'h550" stroke="var(--muted)" opacity=".22"/><text x="80" y="'+(29+180*t)+'" text-anchor="end" fill="var(--muted)" font-size="12">'+icFmt(hi-(hi-lo)*t)+'</text>').join('')+
    '<polyline points="'+points+'" stroke="var(--cyan)" stroke-width="2" fill="none"/>'+ovLines+
    '<line y1="22" y2="206" stroke="var(--orange)" />'+
    '<g fill="var(--muted)" font-size="13"><text x="90" y="232">'+icFmt(rows[0][0])+'</text><text x="360" y="232" text-anchor="middle">'+esc(trace.axis||(log?'Frequency · Hz (log)':head[0]==='time'?'Time · s':head[0]==='temp-sweep'?'Temperature · °C':'Voltage · V'))+(ovs.length?' · dashed: '+esc(ovs.map(o=>o.label).join(' / ')):'')+'</text><text x="640" y="232" text-anchor="end">'+icFmt(rows.at(-1)[0])+'</text></g></svg>'+
    '<input style="width:100%" type="range" min="0" max="'+(rows.length-1)+'" aria-label="Trace sample"><output></output>';
  const input=node.querySelector('input'),svg=node.querySelector('svg');
  const move=i=>{
    const a=rows[i];input.value=i;
    for(const attr of ['x1','x2']) node.querySelector('line').setAttribute(attr,x(a));
    let txt=a.map((v,k)=>head[k]+' '+icFmt(v)).join(' · ');
    for(const ov of ovs) if(Number.isFinite(ov.rows[i]?.[1])) txt+=' · '+ov.label+' '+icFmt(ov.rows[i][1])+(ovs.length===1?' (Δ '+icFmt(a[col]-ov.rows[i][1])+')':'');
    node.querySelector('output').textContent=txt;
  };
  input.oninput=()=>move(+input.value);
  svg.onpointermove=e=>{
    const pos=new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse()).x;
    let a=0,b=rows.length-1;
    while(b-a>1){const i=(a+b)>>1;if(x(rows[i])<pos)a=i;else b=i;}
    move(Math.abs(x(rows[a])-pos)<Math.abs(x(rows[b])-pos)?a:b);
  };
  move(0);
}
function icResultPanel(box,s){
  const store=icCurrentResults(s)||{};
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>Simulator trace, .op, PVT &amp; parasitics</h3><p>Open ic-ac.txt, ic-stb.txt, ic-step.txt, ic-noise.txt, CSV, .op log, 45-corner PVT log, or Magic ext2spice parasitics.</p>'+
    '<div class="ic-actions"><select id="icStage" aria-label="Simulation stage"><option>Simulated</option><option>Post-layout</option></select><button id="icWaveLoad">Open trace</button><input id="icWaveFile" type="file" hidden><button id="icWave2Load">Compare 2nd</button><input id="icWave2File" type="file" hidden><button id="icOpLoad">Open .op log</button><input id="icOpFile" type="file" hidden><button id="icPvtLoad">Open PVT log</button><input id="icPvtFile" type="file" hidden><button id="icParLoad">Open R/C .spice</button><input id="icParFile" type="file" hidden><button id="icRunBridge">Run local ngspice</button><button id="icGetDeck">Testbenches →</button></div><div id="icTrace"></div><div id="icOpBox"></div><div id="icParBox"></div></section>'+
    '<section class="ic-box"><h3>OpenSTA timing paths</h3><p>Load a report_checks text report. Choose the report time unit. Negative slack is a violation.</p><div class="ic-actions"><select id="icStaUnits" aria-label="Report time unit"><option>ns</option><option>ps</option></select><button id="icStaLoad">Open timing report</button><input id="icStaFile" type="file" hidden></div><div id="icPaths"></div></section></div><section class="ic-box" id="icPvtBox" hidden></section><p role="status" id="icResultStatus"></p>';
  ui('icGetDeck').onclick=()=>icGoto('spice');
  ui('icTrace').insertAdjacentHTML('beforebegin','<div id="icResultInfo">'+icRunInfo(s)+'</div>');
  const bind=()=>icBindRun(s,ui('icRunBridge'),ui('icResultStatus'),()=>icResultPanel(box,s));
  bind();
  function draw(){
    const t=store.trace, t2=store.trace2, ev=icEvaluateOta(s);
    if(t){
      const isAc=t.log&&t.head.includes('gain_db');
      const plotCol=col=>{
        let ov=null;
        if(t2)ui('icResultStatus').textContent='';
        const aligned=t2&&icAlignTrace(t,t2,col);
        if(aligned&&aligned.some(a=>a[1]!=null))ov={rows:aligned,label:t2.stage+' · '+t2.name};
        else if(t2)ui('icResultStatus').textContent='No overlapping samples with a matching axis and signal.';
        else if(isAc&&ui('icOvPvt')?.checked&&(t.head[col]==='gain_db'||t.head[col]==='phase_deg')){
          const freqs=t.rows.map(r=>r[0]), idx=t.head[col]==='gain_db'?1:2, c=s.corners, d=(c.vddTol||10)/100;
          const mk=(cn,vMul,temp,color)=>{
            const cs={...s,values:{...s.values,vdd:s.values.vdd*vMul,temp,vtn:s.values.vtn+cn.dvtn,vtp:s.values.vtp+cn.dvtp,kn:s.values.kn*cn.mkn,kp:s.values.kp*cn.mkp}};
            return {rows:icOtaBodeAt(cs,freqs).map(r=>[r[0],r[idx]]),label:cn.name,color};
          };
          const lc=icLegacyCorners(s), by=n=>lc.find(x=>x.name===n)||lc[0];
          ov=[mk(by('TT'),1,s.values.temp,'var(--orange)'),mk(by('SS'),1-d,c.tMax||125,'#ef4444'),mk(by('FF'),1+d,c.tMin??-40,'#22c55e')];
        }else if(isAc&&ui('icOvOta')?.checked&&(t.head[col]==='gain_db'||t.head[col]==='phase_deg')){
          const bode=icOtaBodeAt(s,t.rows.map(r=>r[0]));
          ov={rows:bode.map(r=>[r[0],t.head[col]==='gain_db'?r[1]:r[2]]),label:'Analytical OTA'};
        }else if(t.snmMetrics) ov={rows:t.snmMetrics.mirror,label:'Mirrored VTC (butterfly)'};
        icPlot(ui('icGraph'),t,col,ov);
      };
      const cmpRows=[];
      if(isAc){
        const g0=t.rows[0][t.head.indexOf('gain_db')];
        cmpRows.push(['DC Gain',icFmt(ev.gainDb)+' dB',icFmt(g0)+' dB',icFmt(g0-ev.gainDb)+' dB']);
        cmpRows.push(['Unity-Gain BW',icFmt(ev.gbwMhz)+' MHz',t.unity?icFmt(t.unity/1e6)+' MHz':'No crossing',t.unity?icFmt(t.unity/1e6-ev.gbwMhz)+' MHz':'—']);
        cmpRows.push(['Phase Margin',icFmt(ev.pmDeg)+'°',t.pm===null?'—':icFmt(t.pm)+'°',t.pm===null?'—':icFmt(t.pm-ev.pmDeg)+'°']);
        if(store.swing!=null) cmpRows.push(['Output swing',icFmt(ev.swingV)+' V',icFmt(store.swing)+' V',icFmt(store.swing-ev.swingV)+' V']);
        if(store.cm!=null) cmpRows.push(['Input common-mode range',icFmt(ev.cmV)+' V',icFmt(store.cm)+' V',icFmt(store.cm-ev.cmV)+' V']);
        for(const k of ['psrr','cmrr']){ const sim=store.rejection?.[k],est=ev[k+'NomDb']; if(sim!=null) cmpRows.push([k.toUpperCase()+' without mismatch',icFmt(est)+' dB',icFmt(sim)+' dB',icFmt(sim-est)+' dB']); }
      }
      if(t.noiseVrms!=null) cmpRows.push(['Integrated noise (unity gain)',icFmt(ev.noiseUv)+' µVrms',icFmt(t.noiseVrms*1e6)+' µVrms',icFmt(t.noiseVrms*1e6-ev.noiseUv)+' µVrms']);
      if(t.stepMetrics){
        cmpRows.push(['Slew Rate',icFmt(ev.srVus)+' V/µs',icFmt(t.stepMetrics.slewVus)+' V/µs',icFmt(t.stepMetrics.slewVus-ev.srVus)+' V/µs']);
        cmpRows.push(['Step Overshoot','—',icFmt(t.stepMetrics.overshootPct)+'%','—']);
        cmpRows.push(['1% Settling Time','—',icFmt(t.stepMetrics.settleNs)+' ns','—']);
      }
      if(t.bgrMetrics){
        cmpRows.push(['Bandgap Midpoint Vref','—',icFmt(t.bgrMetrics.vMid)+' V','—']);
        cmpRows.push(['Bandgap Spread (ΔV)','—',icFmt(t.bgrMetrics.dvMv)+' mV','—']);
        cmpRows.push(['Box-Method Tempco','—',icFmt(t.bgrMetrics.tcPpm)+' ppm/°C','—']);
      }
      if(t.snmMetrics){
        cmpRows.push(['6T SRAM Static Noise Margin','—',icFmt(t.snmMetrics.snmMv)+' mV','—']);
        cmpRows.push(['Inverter Trip Point (VM)','—',icFmt(t.snmMetrics.vmV)+' V','—']);
      }
      ui('icTrace').innerHTML='<h4>'+esc(t.stage+' · '+t.name+' · '+t.rows.length+' points')+(t2?' vs '+esc(t2.stage+' · '+t2.name):'')+'</h4>'+
        '<div class="ic-actions"><label>Signal<select id="icSignal">'+t.head.slice(1).map((h,i)=>icOption(i+1,h,1)).join('')+'</select></label>'+
        (isAc&&!t2?'<label style="display:inline-flex;align-items:center;gap:6px"><input id="icOvOta" type="checkbox" checked>Overlay analytical OTA</label><label style="display:inline-flex;align-items:center;gap:6px"><input id="icOvPvt" type="checkbox">Overlay TT/SS/FF corners</label>':'')+'</div><div id="icGraph"></div>'+
        (cmpRows.length?icTable(['Metric','Analytical',t.stage,'Δ (Sim − Est)'],cmpRows):'');
      ui('icSignal').onchange=e=>plotCol(+e.target.value);
      if(ui('icOvOta')) ui('icOvOta').onchange=()=>plotCol(+ui('icSignal').value);
      if(ui('icOvPvt')) ui('icOvPvt').onchange=()=>plotCol(+ui('icSignal').value);
      plotCol(1);
    }
    ui('icOpBox').innerHTML='';
    if(store.op) icAttachSimOp(ui('icOpBox'),s);
    ui('icPvtBox').hidden=!store.pvt;
    if(store.pvt){
      const pr=store.pvt, metrics=Object.entries(icPvtMetrics);
      const worst=metrics.map(([k,[,label,unit]])=>[k,label,unit,icPvtWorst(pr,k)]).filter(x=>x[3]);
      const coverage=icPvtCoverage(s,pr);
      const fp=icPvtFingerprint(pr);
      const status=fp!==icFingerprint(s)?'Unverified · log fingerprint '+(fp?'does not match this design':'missing (regenerate the deck)'):
        coverage.completed===coverage.expected&&!coverage.unexpected&&!coverage.duplicates?'Current settings · fingerprint '+fp:'Incomplete or mismatched coverage';
      ui('icPvtBox').innerHTML='<h4>Simulated PVT · '+status+' · '+coverage.completed+'/'+coverage.expected+' cases'+'</h4>'+
        (worst.length?'<p>Worst case: '+worst.map(([k,label,unit,r])=>label+' '+icFmt(r[k])+(unit==='°'?'':' ')+unit+' ('+esc(r.corner)+', '+icFmt(r.vdd)+' V, '+r.temp+' °C)').join(' · ')+'</p>':'')+
        '<div style="max-height:300px;overflow:auto">'+icTable(['Corner','VDD (V)','Temp (°C)',...metrics.map(([,[,label,unit]])=>label+' ('+unit+')')],pr.map(r=>[r.corner,icFmt(r.vdd),r.temp,...metrics.map(([k])=>r[k]!=null?icFmt(r[k]):'-')]))+'</div>';
    }
    if(store.par){
      const pa=store.par, outNode=pa.nodes.find(n=>/^out$/i.test(n.node))||pa.nodes[0];
      ui('icParBox').innerHTML='<h4>Extracted parasitics · '+pa.count+' R/C · '+icFmt(pa.totalCPf)+' pF total · '+icFmt(pa.totalROhm)+' Ω</h4>'+
        icTable(['Node','Extracted C (pF)'],pa.nodes.slice(0,12).map(n=>[n.node,icFmt(n.cPf)]))+
        (outNode?'<button id="icApplyPar">Add '+icFmt(outNode.cPf)+' pF ('+esc(outNode.node)+') to OTA CL</button>':'');
      if(ui('icApplyPar')) ui('icApplyPar').onclick=()=>{s.ota.cl=+(s.ota.cl+outNode.cPf).toPrecision(4);icSaveStorage();icGoto('ota');};
    }
    if(store.paths){
      const rows=store.paths,unit=ui('icStaUnits').value,m=unit==='ps'?1:1000;
      ui('icPaths').innerHTML='<h4>'+esc(store.report)+' · '+rows.filter(x=>x.slack<0).length+' violations / '+rows.length+' paths</h4><p>Worst slack '+icFmt(rows[0].slack*m)+' ps · up to 200 worst paths shown</p><div style="max-height:440px;overflow:auto">'+icTable(['Path','Group','Start','End','Slack (ps)'],rows.slice(0,200).map(p=>[p['path type']||'—',p['path group']||'—',p.startpoint,p.endpoint,icFmt(p.slack*m)]))+'</div>';
    }
  }
  ui('icStaUnits').value=store.unit||'ns';
  ui('icStaUnits').onchange=e=>{store.unit=e.target.value;draw();};
  for(const key of ['Wave','Wave2','Op','Pvt','Par','Sta']){
    const file=ui('ic'+key+'File');
    ui('ic'+key+'Load').onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      try{
        if(f.size>12000000) throw Error('Choose a file under 12 MB.');
        const text=await f.text();
        const hash=globalThis.crypto?.subtle&&await crypto.subtle.digest('SHA-256',await f.arrayBuffer());
        if(!box.isConnected||!file.isConnected||s!==icState)return;
        if(key==='Wave') store.trace={...icParseTrace(text),name:f.name,stage:ui('icStage').value};
        else if(key==='Wave2') store.trace2={...icParseTrace(text),name:f.name,stage:ui('icStage').value};
        else if(key==='Op') store.op=icParseOp(text);
        else if(key==='Pvt'){
          store.pvt=icParsePvt(text);
          // Attribute by the fingerprint embedded in the log itself. Never stamp
          // the current design key onto an imported log: a log from an earlier
          // design (or with no fingerprint) must stay Unverified.
          store.pvtFp=icPvtFingerprint(store.pvt);
          store.pvtDesign=store.pvtFp===icFingerprint(s)?icPvtDesignKey(s):'unverified:'+(store.pvtFp||'none');
        }
        else if(key==='Par') store.par=icParseParasitics(text);
        else {store.paths=icParseSta(text);store.report=f.name;}
        if(!store.sources)store.sources={};
        if(key==='Wave'){
          delete store.sources.trace;
          delete store.stb;delete store.step;delete store.noise;
          if(!store.sources.Op){delete store.op;delete store.power;delete store.swing;delete store.cm;delete store.rejection;}
          delete store.sources.stb;delete store.sources.step;
        }
        if(key==='Op'){store.power=icMeasuredPower(text);store.swing=icMeasuredSwing(text);store.cm=icMeasuredCm(text);store.rejection=icMeasuredRejection(text);}
        store.sources[key]={name:f.name,stage:ui('icStage').value,time:new Date().toISOString(),version:text.match(/ngspice(?:[- ]v?)([0-9][\w.-]*)/i)?.[1],sha256:hash&&Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')};
        icStoreRun(s,store);
        ui('icResultInfo').innerHTML=icRunInfo(s);bind();
        ui('icResultStatus').textContent=''; draw();
      }catch(err){ui('icResultStatus').textContent=err.message;}
      finally{file.value='';}
    };
  }
  draw();
}

// Material models use cm, F/cm and eV. The geometry editor uses nm and µm.
const icFabFields={
  na:['Acceptors','cm⁻³',1e16,1e10,1e20],nd:['Donors','cm⁻³',1e17,1e10,1e20],
  mu:['Manual μn (300K)','cm²/Vs',950,1,5000],reverse:['Reverse bias','V',1,0,100],
  tox:['Gate film','nm',4,.1,1000],er:['Relative permittivity','',3.9,1,100],vfb:['Flat-band voltage','V',-.7,-10,10],
  thick:['Metal thickness','µm',.5,.005,100],liner:['Cu barrier liner','nm',3,0,20],maxV:['Rail limit','V',2,0.01,200],
  ea:['EM activation energy','eV',.7,.01,5],n:['EM current exponent','',2,.1,5],cost:['Wafer cost','$',3000,0,1e7],
  diameter:['Usable diameter','mm',294,10,450],area:['Die area','mm²',16,.01,10000],density:['Defects','cm⁻²',.1,0,100]
};
function icStudyDefaults(fields,values={}){
  return Object.fromEntries(Object.entries(fields).map(([k,[,,d,min,max]])=>{
    const v=values[k]??d;
    if(!Number.isFinite(v)||v<min||v>max) throw Error('Invalid '+k+' in design study.');
    return [k,v];
  }));
}
function icSilicon(s,a){
  const T=s.values.temp+273.15,tr=T/300,vt=KB*T/QE,eps=8.8541878128e-14;
  const eg=t=>1.17-4.73e-4*t*t/(t+636);
  const ni=1e10*tr**1.5*Math.exp((eg(300)/300-eg(T)/T)*QE/(2*KB));
  const phi=vt*Math.log(a.na/ni),bi=vt*Math.log(a.na*a.nd/(ni*ni)),cox=a.er*eps/(a.tox*1e-7);
  const w=1e4*Math.sqrt(2*11.7*eps/QE*(1/a.na+1/a.nd)*Math.max(0,bi+a.reverse));
  // Caughey-Thomas doping + temperature mobility for silicon
  const muN=(88*tr**-0.57+1252*tr**-2.33/(1+(a.nd/(1.26e17*tr**2.4))**0.88));
  const muP=(54.3*tr**-0.57+406.9*tr**-2.23/(1+(a.na/(2.35e17*tr**2.4))**0.88));
  const mu=muN;
  return {eg:eg(T),mu,muN,muP,muMan:a.mu*tr**(-s.values.exponent),ni,bi,w,rho:1/(QE*a.nd*muN),rhoP:1/(QE*a.na*muP),cox:cox*1e7,eot:a.tox*3.9/a.er,
    vth:a.vfb+2*phi+Math.sqrt(4*QE*11.7*eps*a.na*Math.max(0,phi))/cox};
}
function icThinFilmRes(symbol,rhoBulk,wUm,tUm,lUm,linerNm){
  const mfp={Cu:39,Al:18.9,Co:11.8,Ru:6.6}[symbol]||20, R={Cu:.22,Al:.15,Co:.25,Ru:.2}[symbol]||.2;
  const wNm=Math.max(2,wUm*1000-(symbol==='Cu'?2*linerNm:0)), tNm=Math.max(2,tUm*1000-(symbol==='Cu'?linerNm:0));
  const d=Math.min(wNm,tNm), fs=1+0.375*0.5*mfp/d, ms=1+1.5*(R/(1-R))*mfp/d;
  const rhoEff=rhoBulk*(fs+ms-1);
  return {rhoEff,resBulk:rhoBulk*1e6*lUm/(wUm*tUm),resEff:rhoEff*1e12*lUm/(wNm*tNm)};
}
function icPhysicsPanel(box,s){
  const a=s.fab??=icStudyDefaults(icFabFields,{maxV:s.kit?.maxV??Math.min(200,s.values.vdd*1.1)}),v=s.values;
  const r=icSilicon(s,a),em=icEvaluateEm(s),thermal=icEvaluateThermalWafer(s),layout=icLayoutPlan(s);
  const dies=Math.max(0,Math.floor(Math.PI*a.diameter*a.diameter/(4*a.area)-Math.PI*a.diameter/Math.sqrt(2*a.area)));
  const yieldFrac=Math.exp(-a.area*a.density/100),good=dies*yieldFrac;
  const ratio=(em.jLim/em.jDc)**a.n*Math.exp(a.ea*QE/KB*(1/(273.15+thermal.tjC)-1/398.15));
  const maxV=s.kit?.maxV??a.maxV, rail=v.vdd*(1+s.corners.vddTol/100);
  const grid=keys=>'<div class="ic-fields">'+keys.map(k=>{
    const [label,unit,,min,max]=icFabFields[k];
    return icNumber('fab',k,label,unit,a[k],min,max);
  }).join('')+'</div>';
  const table=rows=>icTable(['Estimated quantity','Value'],rows.map(([n,x,u])=>[n,icFmt(x)+' '+u]));
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>Silicon · '+v.temp+' °C</h3>'+grid(['na','nd','reverse','tox','er','vfb'])+
    table([['Si bandgap',r.eg,'eV'],['Intrinsic concentration',r.ni,'cm⁻³'],['Caughey–Thomas μn / μp',r.muN,'/ '+icFmt(r.muP)+' cm²/Vs'],['n-type / p-type resistivity',r.rho,'/ '+icFmt(r.rhoP)+' Ω·cm'],['Gate capacitance',r.cox,'fF/µm²'],['Oxide equivalent',r.eot,'nm']])+
    (Math.min(a.na,a.nd)>10*r.ni?table([['Built-in potential',r.bi,'V'],['Abrupt junction width',r.w,'µm'],['Long-channel Vth',r.vth,'V']]):'<p>Doping too close to intrinsic density for these junction estimates.</p>')+
    '<p>Uses Caughey–Thomas doping &amp; temperature mobility with full ionization and abrupt junction assumptions. Change temperature in the shared setup.</p>'+
    '<h3>Bandgap at 300 K</h3>'+icTable(['Si','4H-SiC','GaN (wurtzite)','GaAs'],[['1.12 eV','3.23 eV','3.44 eV','1.424 eV']])+
    '<p>Band structure data · '+['Si','SiC','GaN','GaAs'].map(m=>'<a href="https://www.ioffe.ru/SVA/NSM/Semicond/'+m+'/bandstr.html" target="_blank" rel="noopener">Ioffe '+m+'</a>').join(' · ')+'</p></section>'+
    '<section class="ic-box"><h3>Metal, thin-film scaling &amp; reliability</h3>'+grid(['thick','liner',...(s.kit?[]:['maxV']),'ea','n'])+
    '<div class="ic-fields">'+icNumber('age','ageVth','BTI ΔVth (EOL)','mV',s.corners.ageVth||0,0,300)+icNumber('age','ageMu','HCI Δμ (EOL)','%',s.corners.ageMu||0,0,50)+'</div>'+
    icTable(['Metal','Bulk nΩ·m','Eff nΩ·m','Bulk Ω','Thin-film Ω','Loss mV'],['Cu','Al','Co','Ru'].map(symbol=>{
      const e=ELEMENTS.find(x=>x.s===symbol), tf=icThinFilmRes(symbol,e.res,v.width,a.thick,v.length,a.liner);
      return [e.n,icFmt(e.res*1e9),icFmt(tf.rhoEff*1e9),icFmt(tf.resBulk),icFmt(tf.resEff),icFmt(tf.resEff*v.current)];
    }))+'<p>Bulk data from periodic table + Fuchs–Sondheimer &amp; Mayadas–Shatzkes scattering ('+icFmt(v.length)+' × '+icFmt(v.width)+' × '+icFmt(a.thick)+' µm, '+icFmt(a.liner)+' nm Cu barrier). Narrow pitches show Co/Ru advantage.</p>'+
    table([['High rail / limit',rail,'V / '+icFmt(maxV)+' V · '+(rail>maxV+1e-9?'Exceeded':'Within limit')],['Estimated junction',thermal.tjC,'°C'],['EM current / limit',em.jDc,'/ '+icFmt(em.jLim)+' mA/µm'],['Relative EM lifetime',Number.isFinite(ratio)?ratio:null,'×'],['Gate footprint',v.w*v.l,'µm²'],['Gate capacitance',v.w*v.l*r.cox,'fF'],['Fingers',layout.nf,'× '+icFmt(layout.wf)+' µm']])+
    '<p>Black’s model relative to the selected J limit at 125 °C. BTI/HCI aging shifts propagate directly into all 45 PVT corners.</p>'+
    '<button id="icGoMetal">Edit wire geometry →</button> <button id="icGoEm">Thermal &amp; EM →</button></section></div>'+
    '<section class="ic-box"><h3>Wafer economics</h3>'+grid(['diameter','cost','area','density'])+
    icTable(['Gross dies','Poisson yield','Expected good dies','Fabrication cost / good die'],[[dies,icFmt(100*yieldFrac)+'%',icFmt(good),good?'$'+icFmt(a.cost/good):'—']])+
    '<p>Area estimate with edge correction. Dicing streets belong in die area. Assumes independent random defects and excludes packaging and testing.</p></section>';
  ui('icGoMetal').onclick=()=>icGoto('wire');ui('icGoEm').onclick=()=>icGoto('em');
  box.querySelectorAll('[data-fab]').forEach(el=>el.onchange=()=>{
    if(!el.validity.valid){el.reportValidity();return;}
    a[el.dataset.fab]=el.valueAsNumber;icSaveStorage();icPhysicsPanel(box,s);
  });
  box.querySelectorAll('[data-age]').forEach(el=>el.onchange=()=>{
    if(!el.validity.valid){el.reportValidity();return;}
    s.corners[el.dataset.age]=el.valueAsNumber;icSaveStorage();icPhysicsPanel(box,s);
  });
  icFloorplanPanel(box,s);
}
// Matched pair M1 (A) and M2 (B): nf single-finger units each, in the chosen order between two dummies.
// Only SKY130 has device generators and rules installed and checked here (verify-exports.sh runs Magic and Netgen).
function icPairPlan(s,pattern='ABBA'){
  const lay=icLayoutPlan(s,s.ota.w1,s.ota.l1), nf=Math.max(1,lay.nf||1), grid=v=>Math.round(v*200)/200;
  const units=Array.from({length:2*nf},(_,k)=>pattern==='ABBA'?(k%4===0||k%4===3?'A':'B'):(k%2?'B':'A'));
  return {cell:'matched_pair_'+pattern.toLowerCase(),nf,w:grid(lay.wf),l:grid(s.ota.l1),seq:['D',...units,'D'],
    supported:s.node==='sky130',device:'sky130_fd_pr__nfet_01v8'};
}
// Magic script: places one generated nfet per unit, routes each terminal to its bus (gates above on metal2, drains and
// the shared source below), ties the dummies to the source, rings the array with a substrate tap (pin B), flattens,
// then writes the DRC report, the extracted netlist for LVS and GDS. Exits with status 1 if DRC finds errors.
function icMagicExport(s,pattern='ABBA'){
  const p=icPairPlan(s,pattern);
  const head=['# Magic VLSI matched pair: '+pattern+', '+p.nf+' fingers of W = '+p.w+' um, L = '+p.l+' um per device, dummies at both ends',
    '# Run: ulimit -n 1024; magic -dnull -noconsole -rcfile $PDK_ROOT/sky130A/libs.tech/magic/sky130A.magicrc '+p.cell+'.tcl',
    '# Writes '+p.cell+'.mag, '+p.cell+'_drc.txt, '+p.cell+'_extracted.spice (for LVS), '+p.cell+'_pex.spice (with wiring and',
    '# junction capacitance, for post-layout simulation) and '+p.cell+'.gds.'];
  if(!p.supported) return [...head,'puts stderr "This layout generator supports SKY130 only; the design uses '+s.node+'."','quit -noprompt',''].join('\n');
  return [...head,
    'snap internal',
    'set cell '+p.cell,
    'set seq {'+p.seq.join(' ')+'}',
    'load ${cell}_units',
    'set x 0',
    'set i 0',
    'foreach tag $seq {',
    '  incr i',
    '  box $x 0 $x 0',
    '  magic::gencell sky130::'+p.device+' U$i w '+p.w+' l '+p.l+' nf 1 m 1 guard 0 topc 1 botc 0',
    '  select cell U$i',
    '  set x [expr {[lindex [box values] 2] + 120}]',
    '}',
    'select top cell',
    'set bb [box values]',
    'set x0 [expr {[lindex $bb 0] - 200}]',
    'set x1 [expr {[lindex $bb 2] + 200}]',
    'set yb [lindex $bb 1]',
    'set yt [lindex $bb 3]',
    '# Internal units (5 nm): 0.4 um metal, 0.26 um vias, pair buses on a 0.6 um pitch. The dummy-gate and source buses sit',
    '# 1.8 um out, so GB and DB, the outer pair buses, couple to them about as little as GA and DA do.',
    'set h 80',
    'set v 52',
    'array set bus [list GA [expr {$yt + 130}] GB [expr {$yt + 250}] DUM [expr {$yt + 610}] DA [expr {$yb - 130}] DB [expr {$yb - 250}] S [expr {$yb - 610}]]',
    'proc hbar {x0 x1 y h} { box $x0 [expr {$y - $h/2}] $x1 [expr {$y + $h/2}]; paint metal2 }',
    '# A strap runs from a terminal point (ya) to a bus centre (yb) and covers the via there.',
    'proc strap {x ya yb h} {',
    '  if {$yb > $ya} {set lo $ya; set hi [expr {$yb + $h/2}]} else {set lo [expr {$yb - $h/2}]; set hi $ya}',
    '  box [expr {$x - $h/2}] $lo [expr {$x + $h/2}] $hi; paint metal1',
    '}',
    'proc via {x y v} { box [expr {$x - $v/2}] [expr {$y - $v/2}] [expr {$x + $v/2}] [expr {$y + $v/2}]; paint via1 }',
    'foreach n {GA GB DUM DA DB S} { hbar $x0 $x1 $bus($n) $h }',
    'set i 0',
    '# Every A and B strap runs to the far bus (GB, DB) and crosses the other device\'s bus, so both devices see the same',
    '# strap length and crossings; the via picks the bus. Shorter A straps would give A less gate and drain capacitance.',
    'foreach tag $seq {',
    '  incr i',
    '  if {$tag eq "D"} {set to [dict create G DUM D S S S]; set reach $to} else {',
    '    set to [dict create G G$tag D D$tag S S]; set reach [dict create G GB D DB S S]',
    '  }',
    '  foreach pin {G D S} {',
    '    findlabel U$i/$pin',
    '    lassign [box values] px py',
    '    strap $px $py $bus([dict get $reach $pin]) $h',
    '    via $px $bus([dict get $to $pin]) $v',
    '  }',
    '}',
    '# Dummy gates join the source bus outside the row.',
    'set xs [expr {$x0 + 40}]',
    'strap $xs [expr {$bus(DUM) + $h/2}] $bus(S) $h',
    'via $xs $bus(DUM) $v',
    'via $xs $bus(S) $v',
    '# Substrate tap ring on a p-well under everything: one body node, pin B.',
    'select top cell',
    'set rb [box values]',
    'set r 68',
    'lassign [list [expr {[lindex $rb 0] - 120}] [expr {[lindex $rb 1] - 120}] [expr {[lindex $rb 2] + 120}] [expr {[lindex $rb 3] + 120}]] ra rlo rc rd',
    'box $ra $rlo $rc $rd; paint pwell',
    'foreach {a b c d} [list $ra $rlo $rc [expr {$rlo + $r}] $ra [expr {$rd - $r}] $rc $rd $ra $rlo [expr {$ra + $r}] $rd [expr {$rc - $r}] $rlo $rc $rd] {',
    '  box $a $b $c $d; paint psubdiff; paint locali; paint metal1',
    '}',
    '# Contacts on the straight runs only (corners would crowd the cuts), inset so metal1 encloses them.',
    'set e [expr {$r + 40}]',
    'foreach {a b c d} [list [expr {$ra + $e}] $rlo [expr {$rc - $e}] [expr {$rlo + $r}] [expr {$ra + $e}] [expr {$rd - $r}] [expr {$rc - $e}] $rd $ra [expr {$rlo + $e}] [expr {$ra + $r}] [expr {$rd - $e}] [expr {$rc - $r}] [expr {$rlo + $e}] $rc [expr {$rd - $e}]] {',
    '  box $a $b $c $d; paint psubdiffcont',
    '  box [expr {$a + 15}] [expr {$b + 15}] [expr {$c - 15}] [expr {$d - 15}]; paint viali',
    '}',
    '# One flat cell, so the devices, p-well and ring extract as one body node; pins are its only labels.',
    'flatten -nolabels $cell',
    'load $cell',
    'box [expr {$ra + 10}] [expr {$rlo + 10}] [expr {$ra + 10}] [expr {$rlo + 10}]',
    'label B c metal1',
    'port make',
    'foreach n {GA GB DA DB S} {',
    '  box [expr {$x1 - 40}] [expr {$bus($n) - 20}] [expr {$x1 - 40}] [expr {$bus($n) + 20}]',
    '  label $n c metal2',
    '  port make',
    '}',
    'select top cell',
    'drc check',
    'drc catchup',
    'set errors [drc list count total]',
    'set f [open ${cell}_drc.txt w]',
    'puts $f "DRC errors: $errors"',
    'foreach {why boxes} [drc listall why] { puts $f "$why: [llength $boxes]" }',
    'close $f',
    'puts "DRC errors: $errors"',
    'extract all',
    'ext2spice lvs',
    'ext2spice -o ${cell}_extracted.spice',
    'ext2spice cthresh 0',
    'ext2spice -o ${cell}_pex.spice',
    'gds write $cell.gds',
    'writeall force $cell',
    'if {$errors > 0} { exit 1 }',
    'quit -noprompt',''].join('\n');
}
// Post-layout testbench: a foundry-model OTA deck with the input pair M1/M2 replaced by a netlist of the pair layout,
// the Magic extraction with capacitance by default. Every OTA topology has M1 on inp and M2 on inn, sharing ntail.
function icPostLayoutDeck(deck,s,pattern='ABBA',netlist){
  const p=icPairPlan(s,pattern), file=netlist||p.cell+'_pex.spice';
  let found=0;
  const out=deck.replace(/^XM1 (\S+) inp ntail 0 \S+ .*\nXM2 (\S+) inn ntail 0 \S+ .*$/m,(_,d1,d2)=>{
    found++;
    return '* M1 and M2 are the '+pattern+' pair layout: '+p.nf+' fingers of '+p.w+' x '+p.l+' um each\n.include "'+file+'"\nXpair 0 inp inn '+d1+' '+d2+' ntail '+p.cell;
  });
  if(!found) throw Error('No foundry-model input pair XM1/XM2 on inp/inn and ntail in this deck');
  return out.replace(/^CwM[12][dsg] .*\n/gm,''); // the drawn pair brings its own capacitance
}
// The schematic the layout must match: every unit and dummy, as drawn.
function icPairSchematic(s,pattern='ABBA'){
  const p=icPairPlan(s,pattern);
  const pin={A:['DA','GA'],B:['DB','GB'],D:['S','S']}, count={A:0,B:0,D:0};
  return ['* Matched pair '+pattern+' schematic: M1 = '+p.nf+' x A, M2 = '+p.nf+' x B, W = '+p.w+' um, L = '+p.l+' um per finger, 2 dummies tied to S',
    '.subckt '+p.cell+' B GA GB DA DB S',
    ...p.seq.map(tag=>'X'+tag+(++count[tag])+' '+pin[tag][0]+' '+pin[tag][1]+' S B '+p.device+' w='+p.w+' l='+p.l),
    '.ends',''].join('\n');
}
function icLvsScript(s,pattern='ABBA'){
  const p=icPairPlan(s,pattern);
  return ['#!/usr/bin/env bash','set -euo pipefail',
    '# Netgen LVS: the Magic extraction of '+p.cell+' against its schematic. Run '+p.cell+'.tcl first.',
    '# Passes only on a unique match with no device size (property) errors.',
    'ulimit -n 1024',
    'netgen -batch lvs "'+p.cell+'_extracted.spice '+p.cell+'" "'+p.cell+'_schematic.spice '+p.cell+'" "$PDK_ROOT/sky130A/libs.tech/netgen/sky130A_setup.tcl" '+p.cell+'_lvs.out >/dev/null',
    'if grep -q "Circuits match uniquely" '+p.cell+'_lvs.out && ! grep -q "property errors" '+p.cell+'_lvs.out; then',
    '  echo "LVS: circuits match uniquely"',
    'else',
    '  grep -E "Final result|property errors|do not match" '+p.cell+'_lvs.out || true',
    '  echo "LVS: mismatch, see '+p.cell+'_lvs.out" >&2; exit 1',
    'fi',''].join('\n');
}
// Bridge results by design and pattern, so changing the pattern or the design never shows another layout's numbers.
const icLayoutRuns=new Map();
function icLayoutResultHtml(r){
  const st=id=>r.stages.find(x=>x.id===id), mark=x=>({pass:'Pass',fail:'Fail',skipped:'Skipped'})[x?.status]||'-';
  const fmt=(x,d=1)=>Number.isFinite(x)?x.toFixed(d):'-';
  const drc=st('drc'), lvs=st('lvs'), par=st('parasitics'), post=st('post');
  const rows=[['Magic DRC',mark(drc),drc?(drc.detail.errors!=null?drc.detail.errors+' errors'+drc.detail.rules.map(x=>' · '+x.rule+' ×'+x.count).join(''):drc.detail.error):'-'],
    ['Netgen LVS',mark(lvs),lvs?(lvs.detail.detail||lvs.detail.error)+(lvs.detail.devices?' ('+lvs.detail.devices+' devices)':''):'-']];
  if(par) rows.push(['Extracted capacitance',mark(par),'Gates A/B '+fmt(par.detail.gateFf[0])+' / '+fmt(par.detail.gateFf[1])+' fF ('+fmt(par.detail.gateMismatchPct)+'% apart) · drains A/B '+
    fmt(par.detail.drainFf[0])+' / '+fmt(par.detail.drainFf[1])+' fF ('+fmt(par.detail.drainMismatchPct)+'% apart)']);
  rows.push(['Post-layout simulation',mark(post),post?.detail.sims?'SKY130 typical corner at 25 °C below, then '+(post.detail.corners?.length||0)+' PVT corners'+
    (post.detail.layoutMisses?.length?' · the layout misses '+post.detail.layoutMisses.length+' target'+(post.detail.layoutMisses.length>1?'s':'')+' the schematic meets':''):post?.detail.error||'-']);
  const sims=post?.detail.sims?icTable(['Case','Gain','GBW','Phase margin','Power'],Object.values(post.detail.sims).map(x=>x.error?[x.label,x.error,'','','']:
    [x.label,fmt(x.gainDb)+' dB',fmt(x.gbwMhz)+' MHz',fmt(x.pmDeg)+'°',fmt(x.powerUw,0)+' µW'])):'';
  return icTable(['Stage','Status','Result'],rows)+sims+icLayoutCornersHtml(post?.detail)+'<p class="u-mut">'+esc(r.evidence.says)+'</p>';
}
// Schematic and extracted layout at each corner. A target the layout misses is marked, one the design misses is noted.
function icLayoutCornersHtml(d){
  if(!d?.corners?.length) return '';
  const name={gainDb:'gain',gbwMhz:'GBW',pmDeg:'phase margin',powerUw:'power'}, unit={gainDb:' dB',gbwMhz:' MHz',pmDeg:'°',powerUw:' µW'};
  const fmt=(x,k)=>Number.isFinite(x)?x.toFixed(k==='powerUw'?0:1):'-';
  const cell=(r,k)=>{
    const miss=r.layoutMisses.includes(k), a=fmt(r.schematic[k],k), b=fmt(r.extracted[k],k);
    return {html:esc(a+' → ')+(miss?'<strong class="ic-layout-miss">'+esc(b+unit[k])+' ✗</strong>':esc(b+unit[k]))};
  };
  const t=d.targets, w=d.worst;
  const note=(w?'Worst phase margin '+fmt(w.pmDeg,'pmDeg')+'° at '+esc(w.corner)+' ('+w.vdd.toFixed(2)+' V, '+Math.round(w.temp)+' °C). The drawn pair costs '+
      (w.pmDropDeg>0?'up to '+fmt(w.pmDropDeg,'pmDeg')+'°':'no')+' phase margin and up to '+fmt(w.gbwDropPct,'')+'% of GBW'+'. ':'')+
    (d.layoutMisses.length?'The layout misses '+d.layoutMisses.length+' target'+(d.layoutMisses.length>1?'s':'')+' the schematic meets (marked ✗).':
      'The layout misses no target the schematic meets.'+(d.designMisses.length?' The design itself misses its '+d.designMisses.map(k=>name[k]).join(' and ')+' target.':''));
  return '<h4>Corners · schematic → extracted layout</h4>'+
    icTable(['Corner','Gain ≥ '+t.gainDb+' dB','GBW ≥ '+t.gbwMhz+' MHz','Phase margin ≥ '+t.pmDeg+'°','Power ≤ '+t.powerUw+' µW'],
      d.corners.map(r=>[r.corner+' · '+r.vdd.toFixed(2)+' V · '+Math.round(r.temp)+' °C',...['gainDb','gbwMhz','pmDeg','powerUw'].map(k=>cell(r,k))]))+
    '<p>'+note+'</p>';
}
function icFloorplanPanel(box,s){
  // The same plan the Magic export draws: nf fingers of each device between two dummies.
  const pat=box.dataset.pat||'ABBA', p=icPairPlan(s,pat), seq=p.seq, corners=box.dataset.corners||'pvt5';
  const runKey=icDesignKey(s)+'|'+pat+'|'+corners, last=icLayoutRuns.get(runKey);
  const W=Math.max(520,40+seq.length*38), x0=(W-seq.length*38)/2+5;
  const rects=seq.map((tag,i)=>{
    const x=x0+i*38, col=tag==='D'?'var(--muted)':tag==='A'?'var(--cyan)':'var(--orange)';
    return '<rect x="'+x+'" y="22" width="28" height="72" rx="3" fill="'+col+'" opacity="'+(tag==='D'?.25:.75)+'" stroke="'+col+'"/><text x="'+(x+14)+'" y="63" text-anchor="middle" fill="var(--bg)" font-weight="700" font-size="13">'+tag+'</text>';
  }).join('');
  const buttons=[['icMagicDl','Magic layout + DRC (.tcl) ↓'],['icPairDl','Schematic (.spice) ↓'],['icLvsDl','Netgen LVS (.sh) ↓'],['icPostDl','Post-layout testbench (.cir) ↓']];
  box.insertAdjacentHTML('beforeend','<section class="ic-box" style="margin-top:12px"><div class="ic-title"><h3>Input pair layout · '+pat+' ('+p.nf+' fingers × '+icFmt(p.w)+' µm per device + dummies)</h3>'+
    '<div class="ic-actions"><select id="icPat" aria-label="Matching pattern">'+icOption('ABBA','Common-centroid (ABBA)',pat)+icOption('ABAB','Interdigitated (ABAB)',pat)+'</select>'+
    (p.supported?'':'<small class="ic-unsupported">Layout export needs SKY130</small>')+
    buttons.map(([id,label])=>'<button id="'+id+'"'+(p.supported?'':' disabled')+'>'+label+'</button>').join('')+'</div></div>'+
    '<div style="overflow-x:auto"><svg viewBox="0 0 '+W+' 120" role="img" aria-label="Matched transistor finger array" style="width:100%;min-width:'+Math.round(W*0.7)+'px;max-height:140px"><rect x="6" y="8" width="'+(W-12)+'" height="104" rx="8" fill="none" stroke="var(--border)" stroke-dasharray="6 4"/>'+rects+
    '<text x="'+(W/2)+'" y="108" text-anchor="middle" fill="var(--muted)" font-size="11">Substrate tap ring · D = dummy tied to S · A/B = M1/M2 fingers · L = '+icFmt(p.l)+' µm</text></svg></div>'+
    '<div class="ic-actions"><select id="icLayoutCorners" aria-label="Post-layout corners" style="width:auto"'+(p.supported?'':' disabled')+'>'+
    icOption('pvt5','5 corners (about 10 s)',box.dataset.corners||'pvt5')+icOption('full','45 corners (about 1 min)',box.dataset.corners||'pvt5')+'</select>'+
    '<button id="icLayoutRun" data-needs="layout ngspice"'+(p.supported?'':' disabled')+'>Run DRC, LVS and post-layout simulation</button>'+
    '<span id="icLayoutStatus" class="u-mut" role="status">'+(p.supported?'Runs Magic, Netgen and ngspice through the local bridge':'')+'</span></div>'+
    '<div id="icLayoutResult">'+(last?icLayoutResultHtml(last):'')+'</div></section>');
  ui('icPat').onchange=e=>{box.dataset.pat=e.target.value;icPhysicsPanel(box,s);};
  ui('icLayoutCorners').onchange=e=>{box.dataset.corners=e.target.value;icPhysicsPanel(box,s);};
  const cell=p.cell;
  ui('icMagicDl').onclick=()=>downloadText(cell+'.tcl',icMagicExport(s,pat),'text/plain');
  ui('icPairDl').onclick=()=>downloadText(cell+'_schematic.spice',icPairSchematic(s,pat),'text/plain');
  ui('icLvsDl').onclick=()=>downloadText('lvs-'+pat.toLowerCase()+'.sh',icLvsScript(s,pat),'text/plain');
  ui('icPostDl').onclick=()=>downloadText(cell+'_post.cir',icPostLayoutDeck(icPdkSpiceTb(s,'stb'),s,pat),'text/plain');
  const btn=ui('icLayoutRun'), status=ui('icLayoutStatus');
  btn.onclick=async()=>{
    btn.disabled=true; status.textContent='Running Magic, Netgen and ngspice…';
    try{
      const res=await fetch('http://127.0.0.1:8765/layout-run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({state:s,pattern:pat,corners})});
      const r=await res.json();
      if(!res.ok) throw Error(r.error||'Bridge error');
      icLayoutRuns.set(runKey,r);
      if(!btn.isConnected||s!==icState||runKey!==icDesignKey(s)+'|'+pat+'|'+corners) return;
      ui('icLayoutResult').innerHTML=icLayoutResultHtml(r);
      status.textContent=r.ok?'DRC clean, LVS match, post-layout simulated at '+r.evidence.corners+' corners':r.stages.some(x=>x.status==='fail')?'Failed: see the stages below':'Some stages skipped: see below';
    }catch(err){
      status.textContent=err instanceof TypeError?WbBridge.offline():err.message;
    }finally{ if(btn.isConnected) btn.disabled=false; }
  };
}
// Each study exposes an editable first-order metric and a matching SPICE experiment.
// The transfer sketches describe the model boundary, not a physical implementation.
const icStudies={
  folded:['Analog','Folded cascode OTA','Input gm','mS',1,'Load','pF',2,'Unity frequency','MHz','gm / (2π CL)',(g,c)=>g*1000/(2*Math.PI*c),'ota'],
  telescope:['Analog','Telescopic OTA','Input gm','mS',1,'Device ro','kΩ',100,'DC gain','dB','20 log₁₀((gm ro)² / 2)',(g,r)=>20*Math.log10((g*r)**2/2),'ota'],
  mirror:['Analog','Current mirror','Reference','µA',50,'Mirror ratio','×',2,'Output','µA','Iref × ratio',(i,m)=>i*m,'mirror'],
  comparator:['Analog','Comparator','Time constant','ps',80,'Input step','mV',5,'Regeneration','ps','τ ln(500 mV / ΔV)',(t,v)=>t*Math.log(500/v),'noise'],
  bandgap:['Analog','Bandgap reference','VBE','mV',680,'PTAT weight','×',10,'Output','mV','VBE + k VT ln(8)',(v,k,s)=>v+k*1000*KB*(273.15+s.values.temp)/QE*Math.log(8),'ldo'],
  sar:['Mixed signal','SAR ADC','Resolution','bits',12,'Trial clock','MHz',100,'Throughput','MS/s','fclk / (N + 1)',(n,f)=>f/(n+1),'pll'],
  dac:['Mixed signal','Binary DAC','Resolution','bits',10,'Code','',512,'Output','V','VDD × code / 2ᴺ',(n,k,s)=>s.values.vdd*k/2**n,'pll'],
  pll:['Mixed signal','PLL','Reference','MHz',25,'Divide ratio','',80,'Locked rate','MHz','N × fref',(f,n)=>f*n,'pll'],
  vco:['Mixed signal','VCO','Center','MHz',100,'Gain','MHz/V',25,'Output at VDD/2','MHz','f₀ + KVCO VDD / 2',(f,g,s)=>f+g*s.values.vdd/2,'pll'],
  hold:['Mixed signal','Sample and hold','On resistance','Ω',250,'Hold capacitor','pF',2,'1% acquisition','ns','ln(100) Ron CH',(r,c)=>Math.log(100)*r*c/1000,'pll'],
  cmos:['Digital','CMOS inverter','Drive resistance','Ω',300,'Output load','fF',20,'50% delay','ps','ln(2) Ron CL',(r,c)=>Math.LN2*r*c/1000,'timing'],
  flop:['Digital','D flip-flop','Clock to Q','ps',65,'Setup','ps',45,'Zero-logic limit','GHz','1 / (tCQ + tsetup)',(a,b)=>1000/(a+b),'timing'],
  shift:['Digital','Level shifter','High rail','V',3.3,'Output load','fF',40,'Supply energy','fJ','CL VH² per rising transition',(v,c)=>v*v*c,'power'],
  sram:['Digital','SRAM read','Bitline load','fF',120,'Read current','µA',25,'100 mV read','ps','CBL × 0.1 V / Iread',(c,i)=>100*c/i,'em'],
  clock:['Digital','Clock buffer','Fanout','',32,'Gate capacitance','fF',8,'Dynamic power','µW','N Cin VDD² fclk',(n,c,s)=>n*c*s.values.vdd**2*s.values.freq/1000,'power'],
  ldo:['Power','LDO','Load','mA',25,'Pass resistance','Ω',2,'Dropout','mV','Iload Rpass',(i,r)=>i*r,'ldo'],
  buck:['Power','Buck converter','Duty','%',60,'Load','Ω',20,'Ideal output','V','D × VDD in continuous conduction',(d,r,s)=>s.values.vdd*d/100,'power'],
  pump:['Power','Charge pump','Flying capacitor','pF',20,'Switching rate','MHz',10,'Equivalent R','kΩ','1 / (Cfly fsw)',(c,f)=>1000/(c*f),'power'],
  lna:['RF','LNA','Input gm','mS',12,'Tuned load','Ω',500,'Voltage gain','dB','20 log₁₀(gm RL)',(g,r)=>20*Math.log10(g*r/1000),'noise'],
  mixer:['RF','Switching mixer','RF','MHz',915,'LO','MHz',900,'Difference tone','MHz','|fRF − fLO|',(a,b)=>Math.abs(a-b),'noise'],
  matching:['RF','L matching network','Source','Ω',50,'Load','Ω',200,'Series reactance','Ω','Rs √(RL / Rs − 1)',(r,l)=>r*Math.sqrt(l/r-1),'wire'],
  lc:['RF','LC oscillator','Tank L','nH',5,'Tank C','pF',2,'Resonance','MHz','1 / (2π √(LC))',(l,c)=>1e6/(2*Math.PI*Math.sqrt(l*c*1000)),'pll']
};
function icStudyRange(k,i){
  const integer=['sar','dac','clock'].includes(k)&&i===0||['pll','dac'].includes(k)&&i===1;
  return [integer?(k==='dac'&&i===1?0:1):.001,k==='buck'&&!i?100:k==='comparator'&&i?499:['dac','sar'].includes(k)&&!i?24:1e7,integer?1:'any'];
}
function icStudyPoint(k,a,b,s){
  if(k==='dac'&&b>=2**a) throw Error('Code exceeds the converter range.');
  if(k==='matching'&&b<=a) throw Error('Use a load greater than the source resistance.');
  return icStudies[k][11](a,b,s);
}
const icMosStudies=new Set(['folded','telescope','mirror','cmos','ldo','sram','comparator','bandgap','flop','lc']);
function icStudyDeck(k,a,b,s,mode='ideal'){
  const p=s.values,v=p.vdd,f=p.freq,metric=icStudyPoint(k,a,b,s);
  if(mode==='mos'&&['folded','telescope'].includes(k))
    return icReferenceDeck({...s,ota:{...s.ota,topo:k==='folded'?k:'telescopic',cl:k==='folded'?b:1}},'ota').replace(/^\.op[\s\S]*/m,
      ['.control','set wr_singlescale','set wr_vecnames','op','ac dec 20 10 1g','let gain_db=db(v(out))','let phase_deg=180/pi*ph(v(out))','wrdata ic-wave.txt gain_db phase_deg','quit','.endc','.end',''].join('\n'));
  if(mode==='mos'&&icMosStudies.has(k)){
    const hdr=['* '+icStudies[k][1]+' - transistor-level MOSFET deck',
      '.model nch nmos (level=1 vto='+p.vtn+' kp='+(p.kn*1e-6).toExponential(3)+' lambda='+p.lambda+' cgso=2e-10 cgdo=2e-10)',
      '.model pch pmos (level=1 vto=-'+p.vtp+' kp='+(p.kp*1e-6).toExponential(3)+' lambda='+p.lambda+' cgso=2e-10 cgdo=2e-10)',
      'Vdd vdd 0 '+v,'.temp '+p.temp];
    const mos={
      mirror:['Iref vdd g '+a+'u','Vd out 0 '+(v/2).toFixed(3),'M1 g g 0 0 nch w='+p.w+'u l='+p.l+'u','M2 out g 0 0 nch w='+(p.w*b).toFixed(2)+'u l='+p.l+'u'],
      cmos:['Vin in 0 pulse(0 '+v+' 0 10p 10p 1n 2n)','Mn out in 0 0 nch w='+p.w+'u l='+p.l+'u','Mp out in vdd vdd pch w='+(p.w*2).toFixed(2)+'u l='+p.l+'u','Cl out 0 '+b+'f'],
      ldo:['Vref ref 0 '+(v*0.6).toFixed(3),'Eea gate 0 out ref 200','Mpass out gate vdd vdd pch w=200u l='+p.l+'u','Iload out 0 '+a+'m','Cout out 0 1u'],
      sram:['* 6T SRAM half-cell read butterfly sweep','Vbl bl 0 '+v,'Vwl wl 0 '+v,'Vin in 0 0',
        'Mpd out in 0 0 nch w='+(p.w*1.5).toFixed(2)+'u l='+p.l+'u','Mpu out in vdd vdd pch w='+p.w+'u l='+p.l+'u','Mpg bl wl out 0 nch w='+p.w+'u l='+p.l+'u'],
      comparator:['* StrongARM dynamic comparator transient','Vclk clk 0 pulse(0 '+v+' 0.5n 20p 20p 2n 4n)',
        'Vinp inp 0 '+(v/2+b/2000).toFixed(4),'Vinn inn 0 '+(v/2-b/2000).toFixed(4),
        'M0 tail clk 0 0 nch w='+p.w*2+'u l='+p.l+'u','M1 d1 inp tail 0 nch w='+p.w+'u l='+p.l+'u','M2 d2 inn tail 0 nch w='+p.w+'u l='+p.l+'u',
        'M3 out outb d1 0 nch w='+p.w+'u l='+p.l+'u','M4 outb out d2 0 nch w='+p.w+'u l='+p.l+'u',
        'M5 out outb vdd vdd pch w='+p.w+'u l='+p.l+'u','M6 outb out vdd vdd pch w='+p.w+'u l='+p.l+'u',
        'M7 out clk vdd vdd pch w='+p.w+'u l='+p.l+'u','M8 outb clk vdd vdd pch w='+p.w+'u l='+p.l+'u','Co out 0 20f','Cob outb 0 20f'],
      bandgap:['* Diode-BJT Kuijk bandgap temperature sweep','.model pnp_d d (is=1e-15 n=1.0 eg=1.12 xti=3)',
        'Rtop1 out n1 10k','Rtop2 out n2 10k','Rptat n2 d2 1.2k','D1 n1 0 pnp_d area=1','D2 d2 0 pnp_d area=8','Eea out 0 n1 n2 500'],
      flop:['* CMOS master-slave D flip-flop transient','Vclk clk 0 pulse(0 '+v+' 0.5n 20p 20p 1n 2n)','Vclkb clkb 0 pulse('+v+' 0 0.5n 20p 20p 1n 2n)',
        'Vd d 0 pulse(0 '+v+' 0.2n 20p 20p 2n 4n)','M1 m clkb d 0 nch w='+p.w+'u l='+p.l+'u','Mn1 mb m 0 0 nch w='+p.w+'u l='+p.l+'u','Mp1 mb m vdd vdd pch w='+(p.w*2).toFixed(2)+'u l='+p.l+'u',
        'M2 s clk mb 0 nch w='+p.w+'u l='+p.l+'u','Mn2 out s 0 0 nch w='+p.w+'u l='+p.l+'u','Mp2 out s vdd vdd pch w='+(p.w*2).toFixed(2)+'u l='+p.l+'u','Cq out 0 20f'],
      lc:['* Cross-coupled NMOS LC VCO startup','L1 vdd out '+a/2+'n','L2 vdd outb '+a/2+'n','C1 out outb '+b+'p ic=0.2','R1 out outb 2k',
        'M1 out outb tail 0 nch w='+(p.w*3).toFixed(2)+'u l='+p.l+'u','M2 outb out tail 0 nch w='+(p.w*3).toFixed(2)+'u l='+p.l+'u','Itail tail 0 1m']
    }[k];
    const isTr=['cmos','comparator','flop','lc'].includes(k);
    const an=k==='sram'?'dc Vin 0 '+v+' '+(v/100).toFixed(4):k==='bandgap'?'dc temp -40 125 5':isTr?(k==='lc'?'tran 10p 15n uic':'tran 10p 4n'):'dc Vdd '+(v*0.8).toFixed(3)+' '+v+' '+(v*0.02).toFixed(4);
    const out=k==='mirror'?['let output_v=i(vd)','wrdata ic-wave.txt output_v']:['let output_v=v(out)','wrdata ic-wave.txt output_v'];
    return [...hdr,...mos,'.control','set wr_singlescale','set wr_vecnames','op',an,...out,'quit','.endc','.end',''].join('\n');
  }
  const step='Vin in 0 pulse(0 '+v+' 0 1p 1p 5n 10n)',ac='Vin in 0 ac 1',ramp='Vin in 0 pulse(0 '+v+' 0 10n 10n 1n 30n)';
  const sine=hz=>'Vout out 0 sin(0 1 '+hz+'meg)';
  const models={
    folded:[ac,'Gm 0 out in 0 '+a+'m','Ro out 0 1meg','Cl out 0 '+b+'p'],
    telescope:[ac,'Gm 0 out in 0 '+a+'m','Ro out 0 '+a*b*b/2+'k','Cl out 0 1p'],
    mirror:['Iref 0 ref '+a+'u','Vsense ref 0 0','Fcopy 0 out Vsense '+b,'Rmeter out 0 1k'],
    comparator:['Cregen out 0 1p ic='+b+'m','Bregen 0 out I={v(out)<0.5?v(out)/'+a+':0}'],
    bandgap:['Vbe base 0 '+a+'m','Vptat out base '+(metric-a)+'m'],
    sar:[ramp,'Bquant out 0 V={floor(min(v(in)/'+v+',0.999999999)*'+2**a+')*'+v/2**a+'}'],
    dac:['Vout out 0 '+metric],
    pll:[sine(metric)],vco:[sine(metric)],
    hold:[step,'Rtrack in out '+a,'Chold out 0 '+b+'p'],
    cmos:[step,'Binv drv 0 V={'+v+'-v(in)}','Rdrv drv out '+a,'Cload out 0 '+b+'f'],
    flop:['Vq out 0 pulse(0 '+v+' '+a+'p 1p 1p '+(a+b)+'p '+2*(a+b)+'p)'],
    shift:[step,'Eshift out 0 in 0 '+a/v,'Cl out 0 '+b+'f'],
    sram:['Cbl out 0 '+a+'f ic='+v,'Bread out 0 I={v(out)>0?'+b+'u:0}'],
    clock:['Vclk drv 0 pulse(0 '+v+' 0 1p 1p '+450/f+'n '+1000/f+'n)','Rbuf drv out 50','Cfan out 0 '+a*b+'f'],
    ldo:['Vin in 0 '+v,'Rpass in out '+b,'Iload out 0 '+a+'m'],
    buck:['Vavg out 0 '+metric,'Rload out 0 '+b],
    pump:['Vboost ideal 0 '+2*v,'Req ideal out '+metric+'k','Rload out 0 100k'],
    lna:[ac,'Gm out 0 in 0 '+a+'m','Rl out 0 '+b],
    mixer:['Vrf rf 0 sin(0 1 '+a+'meg)','Vlo lo 0 sin(0 1 '+b+'meg)','Bmix out 0 V={v(rf)*(v(lo)>0?1:-1)}'],
    matching:[ac,'Rs in src '+a,'Ls src out '+metric/(2*Math.PI*f)+'u','Cp out 0 '+Math.sqrt(b/a-1)/(2*Math.PI*f*b)+'u','Rl out 0 '+b],
    lc:['Ltank out 0 '+a+'n','Ctank out 0 '+b+'p ic=1','Rloss out 0 100k']
  };
  const acTest=models[k][0]===ac,dc=['mirror','bandgap','dac','ldo','buck','pump'].includes(k);
  const ns={comparator:metric*.003,sram:metric*.005,pll:5000/metric,vco:5000/metric,lc:5000/metric,mixer:10000/Math.max(a,b),clock:5000/f}[k]||20;
  const analysis=acTest?'ac dec 40 1 100g':dc?'dc temp 20 30 1':'tran '+ns/2000+'n '+ns+'n uic';
  return ['* '+icStudies[k][1]+' - idealized experiment, '+a+' / '+b,...models[k],'.temp '+s.values.temp,
    '.control','set wr_singlescale','set wr_vecnames',analysis,
    ...(acTest?['let gain_db=db(v(out))','let phase_deg=180/pi*ph(v(out))','wrdata ic-wave.txt gain_db phase_deg']:['let output_v=v(out)','wrdata ic-wave.txt output_v']),
    'quit','.endc','.end',''].join('\n');
}

function icLibraryPanel(box,s){
  const {key:k,a,b,mode='ideal'}=s.study??={key:'folded',a:1,b:2,mode:'ideal'};
  const t=icStudies[k],value=icStudyPoint(k,a,b,s),hasMos=icMosStudies.has(k),effMode=hasMos?mode:'ideal';
  const field=(i,v)=>icNumber('study',i?'b':'a',t[2+3*i],t[3+3*i],v,...icStudyRange(k,i));
  const groups=[...new Set(Object.values(icStudies).map(x=>x[0]))];
  const deck=icStudyDeck(k,a,b,s,effMode);
  const nodes=deck.split('\n').slice(1).filter(x=>/^[A-Z]/.test(x)).map(line=>line.split(' '));
  const diagram=nodes.map(([name,from,to,...rest],i)=>{
    const y=32+i*64;
    return '<g transform="translate(0 '+y+')"><path stroke="var(--muted)" d="M70 0H174M306 0H410"/><rect x="174" y="-19" width="132" height="38" rx="6" fill="var(--bg)" stroke="var(--cyan)"/>'+
      '<g fill="var(--text)" text-anchor="middle" font-size="14"><text x="40" y="4">'+esc(from)+'</text><text x="240" y="4">'+esc(name)+'</text><text x="440" y="4">'+esc(to)+'</text></g><title>'+esc(rest.join(' '))+'</title></g>';
  }).join('');
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>'+t[1]+'</h3>'+
    '<div class="ic-fields"><label>Study<select id="icStudy">'+groups.map(group=>'<optgroup label="'+group+'">'+Object.entries(icStudies).filter(([,r])=>r[0]===group).map(([key,r])=>icOption(key,r[1],k)).join('')+'</optgroup>').join('')+'</select></label>'+
    (hasMos?'<label>SPICE model<select id="icStudyMode">'+icOption('ideal','Idealized macro',effMode)+icOption('mos','Transistor (MOSFET)',effMode)+'</select></label>':'')+'</div>'+
    '<div class="ic-fields">'+field(0,a)+field(1,b)+'</div><p id="icStudyStatus" role="status"></p>'+
    '<div class="pb-kpi"><small>'+t[8]+' · estimated</small><strong>'+icFmt(value)+' '+t[9]+'</strong></div><p>'+t[10]+'</p>'+
    '<div id="icStudyPlot"></div><p>First-order sensitivity. Move the cursor or use the slider to inspect the sweep.</p></section>'+
    '<section class="ic-box"><h3>Equivalent branches</h3><svg viewBox="0 0 480 '+nodes.length*64+'" role="img" aria-label="Component branches between named nodes" style="width:100%;max-height:240px">'+diagram+'</svg>'+
    '<p>Matching node names connect. Node 0 is ground. '+(effMode==='mos'?'Transistor-level MOSFET deck using shared process parameters.':'Idealized experiment isolating one effect.')+' Read the model before interpreting results.</p>'+
    '<details><summary>Inspect ngspice model</summary><pre style="overflow:auto">'+esc(deck)+'</pre></details><div class="ic-actions"><button id="icStudyDeck">Download .cir</button><button id="icStudyLab">Related tool · '+icTasks[t[12]].label+' →</button><button id="icStudyResult">Results →</button></div></section></div>';
  const [min,max,step]=icStudyRange(k,0), rows=[];
  for(let i=0;i<=100;i++){
    let x=Math.min(max,Math.max(min,a*(.5+i/100)));
    if(step===1)x=Math.round(x);
    if(x===rows.at(-1)?.[0]||(k==='matching'&&x>=b)||(k==='dac'&&2**x<=b))continue;
    rows.push([x,icStudyPoint(k,x,b,s)]);
  }
  if(rows.length>1)icPlot(ui('icStudyPlot'),{rows,head:[t[2]+' '+t[3],t[8]+' '+t[9]],axis:t[2]+' · '+t[3]},1);
  ui('icStudy').onchange=e=>{
    const key=e.target.value,row=icStudies[key];
    s.study={key,a:row[4],b:row[7],mode:icMosStudies.has(key)?effMode:'ideal'};icSaveStorage();icLibraryPanel(box,s);
  };
  if(ui('icStudyMode')) ui('icStudyMode').onchange=e=>{ s.study.mode=e.target.value; icSaveStorage(); icLibraryPanel(box,s); };
  box.querySelectorAll('[data-study]').forEach(el=>el.onchange=()=>{
    if(!el.validity.valid){el.reportValidity();return;}
    const next={...s.study,[el.dataset.study]:el.valueAsNumber};
    try{icStudyPoint(k,next.a,next.b,s);}
    catch(err){ui('icStudyStatus').textContent=err.message;el.value=s.study[el.dataset.study];return;}
    s.study=next;icSaveStorage();icLibraryPanel(box,s);
  });
  ui('icStudyLab').onclick=()=>icGoto(t[12]);
  ui('icStudyResult').onclick=()=>icGoto('results');
  ui('icStudyDeck').onclick=()=>downloadText('study-'+k+'-'+effMode+'.cir',deck,'text/plain');
}
