// IC design studies. All inputs, plots and imports stay in this browser.
function icTable(head,rows){
  return '<div class="scroll-x"><table class="pb-table"><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+
    rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function icNumber(group,k,label,unit,value,min=0,max=1e9,step='any'){
  return '<label>'+esc(label)+'<span class="ic-input"><input type="number" aria-label="'+esc(label)+'" data-'+group+'="'+k+'" value="'+esc(value)+'" min="'+min+'" max="'+max+'" step="'+step+'" required><small>'+unit+'</small></span></label>';
}
function icCondition(c){ return c.name+' · '+icFmt(c.vdd)+' V · '+c.temp+' °C'; }
function icSpecs(s){
  const o=s.ota;
  return [['Gain','gainDb',o.targetGain,'dB'],['GBW','gbwMhz',o.targetGbw,'MHz'],['PM','pmDeg',o.targetPm,'°'],['Power','powerUw',o.targetPower,'µW',-1],['Headroom','headMargin',0.15,'V']];
}
function icMarginRows(s,rep){
  const pinned=icPinned&&icEvaluateOta(icPinned);
  return icSpecs(s).map(([label,k,target,unit,dir=1])=>{
    const a=rep.otaCorners, w=a.reduce((x,y)=>dir*y.r[k]<dir*x.r[k]?y:x);
    const fmt=n=>icFmt(n)+' '+unit;
    return [label,(dir>0?'≥ ':'≤ ')+fmt(target),fmt(a[0].r[k]),fmt(w.r[k]),fmt(dir*(w.r[k]-target)),icCondition(w.c),pinned?fmt(pinned[k]):'—'];
  });
}
function icMarginPanel(box,s,rep){
  box.insertAdjacentHTML('afterbegin','<section class="ic-box" style="margin-bottom:12px"><div class="ic-title"><h3>OTA margins · 45 estimated cases</h3><button id="icReview">Simulation results →</button></div>'+
    icTable(['Spec','Target','Nominal','Worst','Margin','Limiting case',icPinned?'Pinned · '+icPinned.meta.rev:'Pinned'],icMarginRows(s,rep))+
    '<p>Positive margins meet target. OTA uses '+(s.deviceModel==='ekv'?'EKV':'square-law')+' estimates. A gm/ID table applies to single-stage sizing only. Verify with the foundry models before layout.</p></section>');
  ui('icReview').onclick=()=>icGoto('results');
}
function icTargetInputs(o){
  return icNumber('ota','targetPm','Minimum PM','°',o.targetPm,1,179)+icNumber('ota','targetGain','Minimum gain','dB',o.targetGain,0,250)+icNumber('ota','targetPower','Power budget','µW',o.targetPower,0.01);
}
function icTrialInputs(s){
  const c=s.corners;
  return '<div class="ic-fields">'+icNumber('cn','trials','Trials','',c.trials,10,10000,1)+icNumber('cn','seed','Random seed','',c.seed,0,4294967295,1)+
    icNumber('cn','goal','Yield goal','%',c.goal,0,100)+icNumber('ota','cl','OTA load','pF',s.ota.cl,0.01)+
    '<label>Variation<select id="icVariation">'+[['both','Process + mismatch'],['process','Process only'],['local','Mismatch only']].map(([k,v])=>icOption(k,v,c.variation)).join('')+'</select></label></div>'+
    '<p>Process samples use the rail, mobility and threshold spreads as ±3σ at nominal temperature. Local variation uses AVT and Aβ on the input pair and second stage. The grid sweeps temperature separately. Joint pass requires gain, GBW, PM, power and headroom.</p>';
}
function icBindTrials(box,s,rows){
  const redraw=()=>{ icSaveStorage(); renderIcCorners(box,s); };
  box.querySelectorAll('[data-cn],[data-ota]').forEach(el=>el.onchange=()=>{
    const obj=el.dataset.cn?s.corners:s.ota, key=el.dataset.cn||el.dataset.ota;
    if(!el.validity.valid||!Number.isFinite(el.valueAsNumber)){el.value=obj[key];return;}
    obj[key]=el.valueAsNumber; redraw();
  });
  ui('icVariation').onchange=e=>{s.corners.variation=e.target.value;redraw();};
  ui('icCsv').onclick=()=>downloadText('ota-pvt.csv',['process,VDD_V,temp_C,load_pF,gain_dB,GBW_MHz,PM_deg,power_uW,headroom_V,meets_targets',
    ...rows.map(({cn,ota})=>[cn.name,cn.vdd,cn.temp,s.ota.cl,ota.gainDb,ota.gbwMhz,ota.pmDeg,ota.powerUw,ota.headMargin,
      icSpecs(s).every(([,k,t,,d=1])=>d*(ota[k]-t)>=0)].join(','))].join('\n'),'text/csv');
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
// Compare a bounded grid over every corner, then let the user apply a candidate.
function icOptimize(s){
  const o=s.ota, specs=icSpecs(s), cases=icCornerList(s).map(c=>icApplyCorner(s,c));
  let best=null;
  for(const w of [.75,1,1.5]) for(const b of [.75,1,1.5]) for(const i of [.7,1,1.3]) for(const j of [.7,1,1.3])
    for(const cc of (o.topo==='folded'?[1]:[.7,1,1.5,2])) for(const rz of (o.topo==='folded'?[1]:[.5,1,1.5,2])){
      const ota={...o,w1:o.w1*w,w2:o.w2*b,itail:o.itail*i,i2:o.i2*j,cc:o.cc*cc,rz:o.rz*rz};
      for(const k of ['w1','w2','itail','i2','cc','rz']) ota[k]=+ota[k].toPrecision(5);
      let gap=0;
      for(const cs of cases){
        const r=icEvaluateOta({...cs,ota});
        for(const [,k,t,,d=1] of specs) gap=Math.max(gap,d*(t-r[k])/Math.max(.1,t));
      }
      const power=icEvaluateOta({...s,ota}).powerUw;
      if(!best||gap<best.gap||(gap===best.gap&&power<best.power)) best={ota,gap,power};
    }
  return best;
}
function icOptimizer(box,s){
  box.insertAdjacentHTML('beforeend','<section class="ic-box"><div class="ic-title"><h3>Corner optimization</h3><button id="icOptimize">Search sizing grid</button></div><p>Minimize the largest relative target miss across 45 cases, then minimize nominal power. Verify device geometry against your process rules.</p><div id="icCandidate" role="status"></div></section>');
  ui('icOtaAuto').disabled=s.ota.topo==='folded';
  ui('icOptimize').onclick=()=>{
    const {ota,gap}=icOptimize(s), target={...s,ota};
    ui('icCandidate').innerHTML='<p>'+(gap?'Closest candidate misses a target by '+icFmt(100*gap)+'%.':'All five estimated targets met.')+'</p>'+
      icTable(['Parameter','Current','Candidate'],[['w1','W1 µm'],['w2','W2 µm'],['itail','Tail µA'],['i2','I2 µA'],['cc','CC pF'],['rz','RZ kΩ']].map(([k,label])=>[label,s.ota[k],ota[k]]))+
      icTable(['Spec','Target','Nominal','Worst','Margin','Limiting case'],icMarginRows(target,icCheckAll(target)).map(r=>r.slice(0,6)))+
      '<button id="icApplyCandidate">Pin current design &amp; apply</button>';
    ui('icApplyCandidate').onclick=()=>{icPinned=structuredClone(s);s.ota=ota;icSaveStorage();renderIcOta(box,s);};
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
  const corners={...icDefaultCorners(),...s.corners},ota={...icDefaultOta(),...s.ota};
  const limits={trials:[10,10000],seed:[0,4294967295],goal:[0,100],vddTol:[0,30],tMin:[-55,25],tMax:[25,175],muScale:[0,.5],dvth:[0,.3]};
  if(!['both','process','local'].includes(corners.variation)||![corners.trials,corners.seed].every(Number.isInteger)||
    Object.entries(limits).some(([k,[a,b]])=>!Number.isFinite(corners[k])||corners[k]<a||corners[k]>b)) throw Error('Invalid PVT or trial settings.');
  if(!['miller','folded'].includes(ota.topo)||Object.keys(icDefaultOta()).some(k=>k!=='topo'&&(!Number.isFinite(ota[k])||ota[k]<0||(!ota[k]&&!['rz','targetGain'].includes(k))))) throw Error('Invalid OTA parameters.');
  const extra={};
  if(s.fab)extra.fab=icStudyDefaults(icFabFields,s.fab);
  if(s.study){
    const {key,a,b}=s.study;
    if(!Object.hasOwn(icStudies,key)||[a,b].some((v,i)=>{
      const [lo,hi,step]=icStudyRange(key,i);
      return !Number.isFinite(v)||v<lo||v>hi||(step===1&&!Number.isInteger(v));
    }))throw Error('Invalid circuit study.');
    icStudyPoint(key,a,b,s);
    extra.study={key,a,b};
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
function icInstallKit(s,data){
  if(!data||!data.device||!Array.isArray(data.jmax)||data.jmax.length!==5||!data.jmax.every(x=>Number.isFinite(x)&&x>0)) throw Error('Use the process template with five positive current density limits.');
  const t=icKitTemplate(s),kit=Object.fromEntries(Object.keys(t).map(k=>[k,data[k]]));
  const next=structuredClone(s);
  for(const k of Object.keys(t.device)) next.values[k]=kit.device[k];
  Object.assign(next,{node:'',kit,profile:'custom',custom:{name:kit.name,sheet:kit.sheet,via:kit.via},curves:[],lutSource:'',lut:icDefaultLut});
  next.em.jmax=kit.jmax;
  Object.assign(s,icValidate(next));
}
function icProcessPanel(box,s){
  const k=s.kit, c=s.curves||[],name=k?.name||icNodePresets[s.node]?.name||'Custom analytical device';
  const v=s.values.vdd*(1+s.corners.vddTol/100);
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>'+esc(name)+'</h3>'+
    icTable(['Process parameter','Active value'],[['High rail',icFmt(v)+' V'],['Device limit',k?k.maxV+' V · '+(v>k.maxV?'Exceeded':'Within limit'):'Unspecified'],['Library',k?k.lib+' · '+k.section:'Preset or Level 1'],['Transistors',k?k.n+' / '+k.p:'Preset'],['Routing',icProfile(s).name]])+
    '<div class="ic-actions"><button id="icKitExample">Download JSON template</button><button id="icKitLoad">Import process</button><input id="icKitFile" type="file" accept=".json" hidden></div>'+
    '<p>Use a local .lib path and section. M selects a MOS model, X a subcircuit. Enter device dimensions in µm. Set units to m for SPICE u suffixes or um for bare micrometers. Sheet in mΩ/□, via in Ω, Jmax in mA/µm. Import replaces device, metal and sweep data. Check model limits before simulation.</p></section>'+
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
  ui('icCurves').onclick=()=>ui('icLutFile').click();
  ui('icSizeNow').onclick=()=>icGoto('sizing');
  if(c.length)ui('icSlice').onchange=e=>{icUseCurve(s,c[+e.target.value]);icSaveStorage();renderIC();};
}

// Both formats use the same ordered devices and terminals from the reference deck.
function icSpiceNetlist(s,circuit){
  const deck=icReferenceDeck(s,circuit);
  const output={ota:'v(out)',pair:'v(out2)',mos:'i(vd)',mirror:'i(vd)',wire:'v(out)'}[circuit];
  if(!output) throw Error('No testbench for this topology.');
  const ac=['ota','pair'].includes(circuit);
  const traces=ac?['let gain_db = db('+output+')','let phase_deg = 180/pi*ph('+output+')','wrdata ic-wave.txt gain_db phase_deg']:
    ['let response = '+output,'wrdata ic-wave.txt response'];
  const sweep=ac?'ac dec 20 10 1g':circuit==='wire'?'tran 1p 1n':'dc Vd 0 '+s.values.vdd+' '+s.values.vdd/100;
  return deck.replace(/\.end\s*$/,['.control','set wr_singlescale','set wr_vecnames','op',sweep,...traces,
    ...(circuit==='ota'?['noise v(out) Vin dec 20 10 100meg']:[]),'quit','.endc','.end',''].join('\n'));
}
function icPdkSpiceTb(s,circuit='mos'){
  const kits={
    sky130:{lib:'$PDK_ROOT/sky130A/libs.tech/ngspice/sky130.lib.spice',section:'tt',n:'sky130_fd_pr__nfet_01v8',p:'sky130_fd_pr__pfet_01v8',prefix:'X',units:'um'},
    gf180:{lib:'$PDK_ROOT/gf180mcuD/libs.tech/ngspice/sm141064.ngspice',section:'typical',n:'nfet_03v3',p:'pfet_03v3',prefix:'X',units:'m'}
  };
  const kit=s.kit||kits[s.node], deck=icSpiceNetlist(s,circuit);
  if(!kit||circuit==='wire') return '* Analytical reference · no process model selected for this test\n'+deck;
  const suffix=kit.units==='m'?'u':'';
  return deck.replace(/^\* Level 1.*$/m,'* Process '+(s.node||'custom')+' | '+kit.section+' | replace $PDK_ROOT with the local path')
    .replace(/^\.model nch.*\n\.model pch.*$/m,()=>'.lib "'+kit.lib+'" '+kit.section)
    .replace(/^(M\d+) (.+?) ([np])ch w=(\S+)u l=(\S+)u$/gm,(_,id,pins,type,w,l)=>
      (kit.prefix==='X'?'X':'')+id+' '+pins+' '+kit[type]+' W='+w+suffix+' L='+l+suffix);
}
function icXschemExport(s,circuit){
  const lines=['v {xschem version=3.4.5 file_version=1.2}','G {}','K {}','V {}','S {}','E {}'];
  const code=[],symbols={V:'vsource',I:'isource',R:'res',C:'capa'};
  let idx=0,pin=0;
  for(const row of icReferenceDeck(s,circuit).replaceAll('{VDD}',String(s.values.vdd)).split('\n')){
    if(!row||row.startsWith('*')||row==='.end') continue;
    if(row.startsWith('.')){code.push(row);continue;}
    const [id,...args]=row.split(/\s+/),mos=id[0]==='M',p=args[4]==='pch';
    const x=180+idx%4*360,y=140+Math.floor(idx/4)*220;
    idx++;
    const sym=mos?(p?'pmos4':'nmos4'):symbols[id[0]];
    const attr=mos?'model='+args.slice(4).join(' ')+' m=1':'value="'+args.slice(2).join(' ')+'"';
    lines.push('C {devices/'+sym+'.sym} '+x+' '+y+' 0 0 {name='+id+' '+attr+'}');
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
const icImported=new WeakMap();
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
  const g=head.indexOf('gain_db'),p=head.indexOf('phase_deg');
  let unity=null,pm=null;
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
  return {head,rows,log,unity,pm};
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
function icPlot(node,trace,col){
  const {rows,log,head}=trace,scale=x=>log?Math.log10(x):x;
  const min=scale(rows[0][0]),max=scale(rows.at(-1)[0]);
  let lo=Infinity,hi=-Infinity;
  for(const a of rows){lo=Math.min(lo,a[col]);hi=Math.max(hi,a[col]);}
  const x=a=>90+550*(scale(a[0])-min)/(max-min),y=a=>hi===lo?116:205-180*(a[col]-lo)/(hi-lo);
  const points=rows.map(a=>x(a).toFixed(2)+','+y(a).toFixed(2)).join(' ');
  node.innerHTML='<svg viewBox="0 0 680 250" role="img" aria-label="'+esc(head[col])+'" style="width:100%;max-height:320px">'+
    [0,.25,.5,.75,1].map(t=>'<path d="M90 '+(25+180*t)+'h550" stroke="var(--muted)" opacity=".22"/><text x="80" y="'+(29+180*t)+'" text-anchor="end" fill="var(--muted)" font-size="12">'+icFmt(hi-(hi-lo)*t)+'</text>').join('')+
    '<polyline points="'+points+'" stroke="var(--cyan)" stroke-width="2" fill="none"/><line y1="22" y2="206" stroke="var(--orange)" />'+
    '<g fill="var(--muted)" font-size="13"><text x="90" y="232">'+icFmt(rows[0][0])+'</text><text x="360" y="232" text-anchor="middle">'+esc(trace.axis||(log?'Frequency · Hz (log)':head[0]==='time'?'Time · s':head[0]==='temp-sweep'?'Temperature · °C':'Voltage · V'))+'</text><text x="640" y="232" text-anchor="end">'+icFmt(rows.at(-1)[0])+'</text></g></svg>'+
    '<input style="width:100%" type="range" min="0" max="'+(rows.length-1)+'" aria-label="Trace sample"><output></output>';
  const input=node.querySelector('input'),svg=node.querySelector('svg');
  const move=i=>{
    const a=rows[i];input.value=i;
    for(const attr of ['x1','x2']) node.querySelector('line').setAttribute(attr,x(a));
    node.querySelector('output').textContent=a.map((v,k)=>head[k]+' '+icFmt(v)).join(' · ');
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
  const store=icImported.get(s)||{};
  icImported.set(s,store);
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>Simulator trace</h3><p>Open ic-wave.txt or CSV. Use frequency (Hz), time (s) or v-sweep (V) followed by signal columns. For AC metrics use gain_db and phase_deg. Files stay in memory for this design session.</p>'+
    '<div class="ic-actions"><select id="icStage" aria-label="Simulation stage"><option>Simulated</option><option>Post-layout</option></select><button id="icWaveLoad">Open trace</button><input id="icWaveFile" type="file" hidden><button id="icGetDeck">Testbenches →</button></div><div id="icTrace"></div></section>'+
    '<section class="ic-box"><h3>OpenSTA timing paths</h3><p>Load a report_checks text report. Choose the report time unit. Negative slack is a violation.</p><div class="ic-actions"><select id="icStaUnits" aria-label="Report time unit"><option>ns</option><option>ps</option></select><button id="icStaLoad">Open timing report</button><input id="icStaFile" type="file" hidden></div><div id="icPaths"></div></section></div><p role="status" id="icResultStatus"></p>';
  ui('icGetDeck').onclick=()=>icGoto('spice');
  function draw(){
    const t=store.trace;
    if(t){
      ui('icTrace').innerHTML='<h4>'+esc(t.stage+' · '+t.name+' · '+t.rows.length+' points')+'</h4>'+
        '<label>Signal<select id="icSignal">'+t.head.slice(1).map((h,i)=>icOption(i+1,h,1)).join('')+'</select></label><div id="icGraph"></div>'+
        (t.log&&t.head.includes('gain_db')?icTable(['Low-frequency gain','First falling unity crossing','PM (loop gain only)'],[[icFmt(t.rows[0][t.head.indexOf('gain_db')])+' dB',t.unity?icFmt(t.unity/1e6)+' MHz':'No crossing',t.pm===null?'—':icFmt(t.pm)+'°']]):'');
      ui('icSignal').onchange=e=>icPlot(ui('icGraph'),t,+e.target.value);
      icPlot(ui('icGraph'),t,1);
    }
    if(store.paths){
      const rows=store.paths,unit=ui('icStaUnits').value,m=unit==='ps'?1:1000;
      ui('icPaths').innerHTML='<h4>'+esc(store.report)+' · '+rows.filter(x=>x.slack<0).length+' violations / '+rows.length+' paths</h4><p>Worst slack '+icFmt(rows[0].slack*m)+' ps · up to 200 worst paths shown</p><div style="max-height:440px;overflow:auto">'+icTable(['Path','Group','Start','End','Slack (ps)'],rows.slice(0,200).map(p=>[p['path type']||'—',p['path group']||'—',p.startpoint,p.endpoint,icFmt(p.slack*m)]))+'</div>';
    }
  }
  ui('icStaUnits').value=store.unit||'ns';
  ui('icStaUnits').onchange=e=>{store.unit=e.target.value;draw();};
  for(const key of ['Wave','Sta']){
    const file=ui('ic'+key+'File');
    ui('ic'+key+'Load').onclick=()=>file.click();
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      try{
        if(f.size>12000000) throw Error('Choose a file under 12 MB.');
        const text=await f.text();
        if(!box.isConnected||!file.isConnected)return;
        if(key==='Wave') store.trace={...icParseTrace(text),name:f.name,stage:ui('icStage').value};
        else {store.paths=icParseSta(text);store.report=f.name;}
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
  mu:['Electron μ at 300 K','cm²/Vs',950,1,5000],reverse:['Reverse bias','V',1,0,100],
  tox:['Gate film','nm',4,.1,1000],er:['Relative permittivity','',3.9,1,100],vfb:['Flat-band voltage','V',-.7,-10,10],
  thick:['Metal thickness','µm',.5,.001,100],maxV:['Rail limit','V',2,0.01,200],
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
  const T=s.values.temp+273.15,vt=KB*T/QE,eps=8.8541878128e-14;
  const eg=t=>1.17-4.73e-4*t*t/(t+636);
  const ni=1e10*(T/300)**1.5*Math.exp((eg(300)/300-eg(T)/T)*QE/(2*KB));
  const phi=vt*Math.log(a.na/ni),bi=vt*Math.log(a.na*a.nd/(ni*ni)),cox=a.er*eps/(a.tox*1e-7);
  const w=1e4*Math.sqrt(2*11.7*eps/QE*(1/a.na+1/a.nd)*Math.max(0,bi+a.reverse));
  const mu=a.mu*(T/300)**(-s.values.exponent);
  return {eg:eg(T),mu,ni,bi,w,rho:1/(QE*a.nd*mu),cox:cox*1e7,eot:a.tox*3.9/a.er,
    vth:a.vfb+2*phi+Math.sqrt(4*QE*11.7*eps*a.na*Math.max(0,phi))/cox};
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
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>Silicon · '+v.temp+' °C</h3>'+grid(['na','nd','mu','reverse','tox','er','vfb'])+
    table([['Si bandgap',r.eg,'eV'],['Intrinsic concentration',r.ni,'cm⁻³'],['Electron mobility',r.mu,'cm²/Vs'],['n-type resistivity',r.rho,'Ω·cm'],['Gate capacitance',r.cox,'fF/µm²'],['Oxide equivalent',r.eot,'nm']])+
    (Math.min(a.na,a.nd)>10*r.ni?table([['Built-in potential',r.bi,'V'],['Abrupt junction width',r.w,'µm'],['Long-channel Vth',r.vth,'V']]):'<p>Doping too close to intrinsic density for these junction estimates.</p>')+
    '<p>Assumes full ionization, nondegenerate silicon, a uniform abrupt junction and zero body bias. Mobility scales as (T/300)⁻ᵐ with m = '+icFmt(v.exponent)+'. Change temperature in the shared setup.</p>'+
    '<h3>Bandgap at 300 K</h3>'+icTable(['Si','4H-SiC','GaN (wurtzite)','GaAs'],[['1.12 eV','3.23 eV','3.44 eV','1.424 eV']])+
    '<p>Band structure data · '+['Si','SiC','GaN','GaAs'].map(m=>'<a href="https://www.ioffe.ru/SVA/NSM/Semicond/'+m+'/bandstr.html" target="_blank" rel="noopener">Ioffe '+m+'</a>').join(' · ')+'</p></section>'+
    '<section class="ic-box"><h3>Metal &amp; reliability</h3>'+grid(['thick',...(s.kit?[]:['maxV']),'ea','n'])+
    icTable(['Metal','Bulk nΩ·m','Wire Ω','Loss mV'],['Cu','Al','Co','Ru'].map(symbol=>{
      const e=ELEMENTS.find(x=>x.s===symbol),res=e.res*1e6*v.length/(v.width*a.thick);
      return [e.n,icFmt(e.res*1e9),icFmt(res),icFmt(res*v.current)];
    }))+'<p>Bulk data from the periodic table · '+icFmt(v.length)+' × '+icFmt(v.width)+' µm at '+icFmt(v.current)+' mA. Thin-film, via and size effects excluded.</p>'+
    table([['High rail / limit',rail,'V / '+icFmt(maxV)+' V · '+(rail>maxV+1e-9?'Exceeded':'Within limit')],['Estimated junction',thermal.tjC,'°C'],['EM current / limit',em.jDc,'/ '+icFmt(em.jLim)+' mA/µm'],['Relative EM lifetime',Number.isFinite(ratio)?ratio:null,'×'],['Gate footprint',v.w*v.l,'µm²'],['Gate capacitance',v.w*v.l*r.cox,'fF'],['Fingers',layout.nf,'× '+icFmt(layout.wf)+' µm']])+
    '<p>Black’s model relative to the selected J limit at 125 °C. Uses estimated die power and thermal resistance. Activation energy and exponent are assumptions. This is a sensitivity study.</p>'+
    '<button id="icGoMetal">Edit wire geometry →</button> <button id="icGoEm">Thermal &amp; EM →</button></section></div>'+
    '<section class="ic-box"><h3>Wafer economics</h3>'+grid(['diameter','cost','area','density'])+
    icTable(['Gross dies','Poisson yield','Expected good dies','Fabrication cost / good die'],[[dies,icFmt(100*yieldFrac)+'%',icFmt(good),good?'$'+icFmt(a.cost/good):'—']])+
    '<p>Area estimate with edge correction. Dicing streets belong in die area. Assumes independent random defects and excludes packaging and testing.</p></section>';
  ui('icGoMetal').onclick=()=>icGoto('wire');ui('icGoEm').onclick=()=>icGoto('em');
  box.querySelectorAll('[data-fab]').forEach(el=>el.onchange=()=>{
    if(!el.validity.valid){el.reportValidity();return;}
    a[el.dataset.fab]=el.valueAsNumber;icSaveStorage();icPhysicsPanel(box,s);
  });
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
function icStudyDeck(k,a,b,s){
  const v=s.values.vdd,f=s.values.freq,metric=icStudyPoint(k,a,b,s);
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
  const {key:k,a,b}=s.study??={key:'folded',a:1,b:2};
  const t=icStudies[k],value=icStudyPoint(k,a,b,s);
  const field=(i,v)=>icNumber('study',i?'b':'a',t[2+3*i],t[3+3*i],v,...icStudyRange(k,i));
  const groups=[...new Set(Object.values(icStudies).map(x=>x[0]))];
  const deck=icStudyDeck(k,a,b,s);
  const nodes=deck.split('\n').slice(1).filter(x=>/^[A-Z]/.test(x)).map(line=>line.split(' '));
  const diagram=nodes.map(([name,from,to,...rest],i)=>{
    const y=32+i*64;
    return '<g transform="translate(0 '+y+')"><path stroke="var(--muted)" d="M70 0H174M306 0H410"/><rect x="174" y="-19" width="132" height="38" rx="6" fill="var(--bg)" stroke="var(--cyan)"/>'+
      '<g fill="var(--text)" text-anchor="middle" font-size="14"><text x="40" y="4">'+esc(from)+'</text><text x="240" y="4">'+esc(name)+'</text><text x="440" y="4">'+esc(to)+'</text></g><title>'+esc(rest.join(' '))+'</title></g>';
  }).join('');
  box.innerHTML='<div class="pb-split"><section class="ic-box"><h3>'+t[1]+'</h3>'+
    '<label>Study<select id="icStudy">'+groups.map(group=>'<optgroup label="'+group+'">'+Object.entries(icStudies).filter(([,r])=>r[0]===group).map(([key,r])=>icOption(key,r[1],k)).join('')+'</optgroup>').join('')+'</select></label>'+
    '<div class="ic-fields">'+field(0,a)+field(1,b)+'</div><p id="icStudyStatus" role="status"></p>'+
    '<div class="pb-kpi"><small>'+t[8]+' · estimated</small><strong>'+icFmt(value)+' '+t[9]+'</strong></div><p>'+t[10]+'</p>'+
    '<div id="icStudyPlot"></div><p>First-order sensitivity. Move the cursor or use the slider to inspect the sweep.</p></section>'+
    '<section class="ic-box"><h3>Equivalent branches</h3><svg viewBox="0 0 480 '+nodes.length*64+'" role="img" aria-label="Component branches between named nodes" style="width:100%;max-height:240px">'+diagram+'</svg>'+
    '<p>Matching node names connect. Node 0 is ground. The experiment below isolates one effect using ideal sources or equivalent components. Clocked blocks use idealized waveforms. Read the model before interpreting results.</p>'+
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
    s.study={key,a:row[4],b:row[7]};icSaveStorage();icLibraryPanel(box,s);
  };
  box.querySelectorAll('[data-study]').forEach(el=>el.onchange=()=>{
    if(!el.validity.valid){el.reportValidity();return;}
    const next={...s.study,[el.dataset.study]:el.valueAsNumber};
    try{icStudyPoint(k,next.a,next.b,s);}
    catch(err){ui('icStudyStatus').textContent=err.message;el.value=s.study[el.dataset.study];return;}
    s.study=next;icSaveStorage();icLibraryPanel(box,s);
  });
  ui('icStudyLab').onclick=()=>icGoto(t[12]);
  ui('icStudyResult').onclick=()=>icGoto('results');
  ui('icStudyDeck').onclick=()=>downloadText('study-'+k+'.cir',deck,'text/plain');
}
