// A named project occupies one storage key. The original workspace retains
// its legacy keys. Each tab chooses a project independently.
const projectFiles=(()=>{
  const prefix='pt.project.v2.', pointer='pt.active.v2';
  const rtlKey='pt.cpu.rtl.1';
  const synthKey=rtlKey+'.synth', formalKey=rtlKey+'.formal';
  const scopeLabels={ic:'Analog IC',cpu:'Digital IC / CPU',gpu:'GPU',pcb:'PCB',ana:'Analog & power electronics',dsp:'DSP',ant:'RF'};
  const allDomains=Object.keys(scopeLabels);
  const modelVersion='Workbench review 1';
  let key='', file=null;
  // Unsaved editor state survives in-app navigation (e.g. following a
  // verification link to another workspace and back).
  let pendingEdits=null;
  try{
    const id=sessionStorage.getItem(pointer);
    if(id?.startsWith(prefix)){
      const data=JSON.parse(localStorage.getItem(id));
      if(data?.format==='WORKBENCH-2'){key=id;file=data}
    }
  }catch{}
  function warn(){
    const s=document.getElementById('projectStatus');
    if(s) s.textContent='Storage failed · export a copy';
  }
  function put(data){
    try{
      const stored=JSON.parse(localStorage.getItem(key));
      if(!stored || stored.edit!==file.edit) throw Error('Changed in another tab. Reopen or export this copy.');
      data.edit=file.edit+1;
      localStorage.setItem(key,JSON.stringify(data));
      file=data;
    }catch(e){warn();throw e}
  }
  function getItem(k){
    if(!file) return localStorage.getItem(k);
    return Object.hasOwn(file.data,k)?JSON.stringify(file.data[k]):null;
  }
  function setItems(entries){
    try{
      if(file) put({...file,data:{...file.data,...entries}});
      else{
        const previous=Object.fromEntries(Object.keys(entries).map(k=>[k,localStorage.getItem(k)]));
        const written=[];
        try{
          for(const [k,v] of Object.entries(entries)){
            localStorage.setItem(k,JSON.stringify(v));
            written.push(k);
          }
        }catch(error){
          for(const k of written.reverse()){
            if(previous[k]==null) localStorage.removeItem(k);
            else localStorage.setItem(k,previous[k]);
          }
          throw error;
        }
      }
    }catch(e){warn();throw e}
  }
  function setItem(k,v){setItems({[k]:JSON.parse(v)});}
  function list(){
    const found=[];
    try{
      for(let i=0;i<localStorage.length;i++){
        const id=localStorage.key(i);
        if(!id.startsWith(prefix))continue;
        const item=JSON.parse(localStorage.getItem(id));
        found.push([id,item.name+' · '+item.rev]);
      }
    }catch{warn()}
    return found;
  }
  function meta(){
    return file || {name:'Local workspace',rev:'A',requirements:'',shared:{}};
  }
  function cpuEstimate(data){
    const s=data[cpuStateKey];
    if(!s) return data['pt.cpu.estimate'];
    const {fmaxMhz,totalMw,totalAreaMm2}=cpuEvaluate(s);
    return {isa:s.isa,targetMhz:s.targetMhz,fmaxMhz,totalMw,totalAreaMm2};
  }
  function capture(){
    const data={...file?.data};
    for(const k of [rtlKey,rtlKey+'.programs',rtlKey+'.runs',synthKey,formalKey,TOOLS_KEY,'pt.library.v1','pt.handoffs.v1','pt.experiments.v1','pt.ana.alternatives.v1']){
      if(!k)continue;
      const raw=getItem(k);
      if(raw!==null) data[k]=JSON.parse(raw);
    }
    for(const [primary,bank,current,projects,activeId,prop] of [
      [icStorage,icProjKey,icState,icProjects,icActiveProjId,'state'],
      [boardKey,boardProjKey,board,boardProjects,boardActiveProjId,'board'],
      [dspKey,dspProjKey,dspState,dspProjects,dspActiveProjId,'state'],
      [antKey,antProjKey,antState,antProjects,antActiveProjId,'state']
    ]){
      data[primary]=current;
      data[bank]={activeId,projects:projects.map(p=>p.id===activeId?{...p,[prop]:current}:p)};
    }
    data['pt.ana.v1']=anaState;
    data[cpuStateKey]=cpuValidateState(cpuState);
    data['pt.cpu.estimate']=cpuEstimate(data);
    data[gpuStateKey]=gpuValidateState(gpuState);
    const sheets=getItem('pt.cpu.sheets.1');
    if(sheets!==null) data['pt.cpu.sheets.1']=JSON.parse(sheets);
    data.ptStudio1=SchematicStudio.snapshot();
    data[SHEET_KEY]=designSheet;
    if(document.querySelector('#tools-view .calc-grid')) data[TOOLS_KEY]=toolsSnapshot();
    return structuredClone({...meta(),format:'WORKBENCH-2',edit:0,data});
  }
  function activate(id){
    if(id && (!id.startsWith(prefix)||!localStorage.getItem(id))) throw Error('Project unavailable');
    sessionStorage.setItem(pointer,id);
    pendingHash=null;pendingEdits=null;
    history.replaceState(null,'',location.pathname+'#t=projects');
    location.reload();
  }
  function create(data){
    const id=prefix+crypto.randomUUID();
    localStorage.setItem(id,JSON.stringify({...data,edit:0}));
    activate(id);
  }
  function parse(text){
    const invalid=()=>{throw Error('Invalid project file. The current workspace is unchanged.')};
    if(text.length>5000000) invalid();
    const source=JSON.parse(text,(k,v)=>{
      if(['__proto__','constructor','prototype'].includes(k))invalid();
      if(typeof v==='number' && !Number.isFinite(v))invalid();
      return v;
    });
    const d=source?.data;
    if(source?.format!=='WORKBENCH-2'||!d||typeof source.name!=='string'||!source.name.trim()||
      typeof source.rev!=='string'||typeof source.requirements!=='string') invalid();
    const data={};
    function check(x){
      if(typeof x==='string' && /[<>"]/.test(x))invalid();
      if(x && typeof x==='object') for(const [k,v] of Object.entries(x)){
        if(/[<>"]/.test(k))invalid();
        check(v);
      }
    }
    for(const [primary,bank,prop,validate] of [
      [icStorage,icProjKey,'state',icValidate],[boardKey,boardProjKey,'board',boardValidate],
      [dspKey,dspProjKey,'state',dspValidate],[antKey,antProjKey,'state',antValidate]
    ]){
      const b=d[bank];
      if(!Array.isArray(b?.projects)||!b.projects.some(p=>p.id===b.activeId)) invalid();
      const {projects,...metadata}=b;
      check(metadata);
      for(const p of projects){
        if(typeof p.id!=='string')invalid();
        const {evidence,...configuration}=p;
        check(configuration);
        if(evidence!=null){
          if(bank!==icProjKey||typeof evidence!=='object'||Array.isArray(evidence))invalid();
          const {design,pvtDesign,pvt,pvtFp,...results}=evidence;
          // These strings hold serialized design identities, including JSON quotes.
          if(![design,pvtDesign,pvtFp].every(value=>value==null||
            (typeof value==='string'&&value.length<=1000000))) invalid();
          if(pvt!=null&&(!Array.isArray(pvt)||!pvt.every(row=>row&&typeof row.corner==='string'&&
            isNum(row.vdd)&&isNum(row.temp)&&Object.keys(icPvtMetrics).map(k=>row[k]).every(value=>value==null||isNum(value))))) invalid();
          check(results);
        }
        p[prop]=validate(p[prop]);
      }
      data[bank]=b;
      data[primary]=b.projects.find(p=>p.id===b.activeId)[prop];
    }
    check(d['pt.ana.v1']);
    data['pt.ana.v1']=anaValidate(d['pt.ana.v1']);
    const studio=d.ptStudio1;
    if(!Array.isArray(studio?.projects)||!Number.isInteger(studio.active)||!studio.projects[studio.active])invalid();
    check(studio);
    for(const s of studio.projects){
      if(!Array.isArray(s.parts)||!Array.isArray(s.probes)||!Array.isArray(s.wires)||
        s.parts.length>2000||!s.parts.every(p=>Object.hasOwn(StudioParts.types,p.t)))invalid();
      StudioParts.connect(s);
    }
    data.ptStudio1=studio;
    if(d['pt.cpu.sheets.1']!=null){
      if(typeof Digital!=='undefined') data['pt.cpu.sheets.1']=Digital.validate(d['pt.cpu.sheets.1']);
    }
    // RTL is plain editor text. Imported copies are never selected or run on load.
    const rtl=rtlKey,copy=d[rtl],programs=d[rtl+'.programs'],runs=d[rtl+'.runs'];
    if(copy!=null){
      if(!['reference','schematic'].includes(copy.origin)||typeof copy.base!=='string'||typeof copy.text!=='string')invalid();
      data[rtl]=copy;
    }
    if(programs!=null){
      if(!Array.isArray(programs)||!programs.every(c=>typeof c?.id==='string'&&/^case-\d+$/.test(c.id)&&
          typeof c.name==='string'&&typeof c.asm==='string'&&['RV32I','RV32IM'].includes(c.isa))||
          new Set(programs.map(c=>c.id)).size!==programs.length)invalid();
      data[rtl+'.programs']=programs;
    }
    if(runs!=null){
      if(!Array.isArray(runs)||runs.length>30||!runs.every(h=>typeof h?.name==='string'&&typeof h.time==='string'&&
          ['reference','schematic','draft'].includes(h.mode)&&['pass','fail','skipped'].includes(h.status)&&
          [h.rtl,h.bench].every(v=>v==null||typeof v==='string')))invalid();
      data[rtl+'.runs']=runs;
    }
    for(const [historyKey,limit,valid] of [
      [synthKey,30,row=>['name','top','library','librarySha256','constraints','yosys','sta'].every(k=>row[k]==null||typeof row[k]==='string')&&
        ['cells','depth','area','wns','fmax','periodNs'].every(k=>row[k]==null||isNum(row[k]))&&
        (row.demo==null||typeof row.demo==='boolean')],
      [formalKey,10,row=>Number.isInteger(row.depth)&&row.depth>0&&typeof row.success==='boolean']
    ]){
      const history=d[historyKey];
      if(history==null) continue;
      if(!Array.isArray(history)||history.length>limit||!history.every(row=>row&&typeof row.time==='string'&&
        (row.rtl==null||typeof row.rtl==='string')&&(row.src==null||typeof row.src==='string')&&valid(row))) invalid();
      data[historyKey]=history;
    }
    const sheet=d[SHEET_KEY];
    if(!Array.isArray(sheet)||sheet.length>200)invalid();
    for(const e of sheet){
      if(!['title','verdict','inputs','notes','cls'].every(k=>typeof e[k]==='string'))invalid();
      if(e.study && (!e.study.values||!isNum(e.study.result)||typeof e.study.name!=='string'))invalid();
    }
    data[SHEET_KEY]=sheet;
    const grades=d['pt.library.v1']||[];
    if(!Array.isArray(grades)||grades.length>100||!grades.every(g=>validGrade(g,true)))invalid();
    data['pt.library.v1']=grades;
    const tools=d[TOOLS_KEY]||{};
    if(typeof tools!=='object'||Array.isArray(tools)||!Object.values(tools).every(v=>typeof v==='string'||isNum(v)))invalid();
    data[TOOLS_KEY]=tools;
    if(d[cpuStateKey]!=null) data[cpuStateKey]=cpuValidateState(d[cpuStateKey]);
    if(d[gpuStateKey]!=null) data[gpuStateKey]=gpuValidateState(d[gpuStateKey]);
    if(d['pt.cpu.estimate']){
      const {isa,targetMhz,fmaxMhz,totalMw,totalAreaMm2}=d['pt.cpu.estimate'];
      if(typeof isa!=='string'||!/^RV[0-9A-Z]{3,20}$/.test(isa)||
        ![targetMhz,fmaxMhz,totalMw,totalAreaMm2].every(v=>isNum(v)&&v>=0)) invalid();
      data['pt.cpu.estimate']={isa,targetMhz,fmaxMhz,totalMw,totalAreaMm2};
    }
    const experiments=d['pt.experiments.v1'];
    if(experiments!=null){
      if(!Array.isArray(experiments)||experiments.length>50||
        !experiments.every(e=>e&&typeof e.id==='string'&&typeof e.name==='string'&&typeof e.kind==='string'&&Array.isArray(e.rows))) invalid();
      data['pt.experiments.v1']=experiments;
    }
    const anaAlts=d['pt.ana.alternatives.v1'];
    if(anaAlts!=null){
      if(!Array.isArray(anaAlts)||anaAlts.length>20||!anaAlts.every(a=>a&&typeof a.id==='string'&&a.state&&typeof a.state==='object')) invalid();
      data['pt.ana.alternatives.v1']=anaAlts.slice(-20);
    }
    const handoffs=d['pt.handoffs.v1'];
    if(handoffs && typeof handoffs==='object' && !Array.isArray(handoffs)){
      data['pt.handoffs.v1']={};
      for(const k of ['rail','gpuRail','smps','trace','dsp','filter']){
        const row=handoffs[k];
        if(!row) continue;
        const {source,input,description,destination,revision,received,location,railId}=row;
        if(![source,description,destination,revision].every(v=>typeof v==='string'&&v.length<=250)||
          !Array.isArray(input)||input.length!==(k==='trace'?5:['dsp','filter'].includes(k)?2:4)||!input.every(isNum)) invalid();
        if(received!=null&&(!Array.isArray(received)||received.length!==({rail:2,gpuRail:2,smps:4,trace:5,dsp:4,filter:1}[k])||
          !received.every(v=>isNum(v)||['buck','boost'].includes(v)))) invalid();
        if(location!=null&&!(typeof location==='string'||Number.isInteger(location))) invalid();
        if(railId!=null&&typeof railId!=='string') invalid();
        const {at,acceptedAt}=row;
        if(at!=null&&typeof at!=='string') invalid();
        if(acceptedAt!=null&&typeof acceptedAt!=='string') invalid();
        data['pt.handoffs.v1'][k]={source,input,description,destination,revision,received,location,railId,at,acceptedAt};
      }
    }
    const shared=source.shared||{};
    for(const k of ['length','area'])if(shared[k]!=null&&!(isNum(shared[k])&&shared[k]>0))invalid();
    if(new Set(grades.map(g=>g[0].toLowerCase())).size!==grades.length)invalid();
    return {format:source.format,name:source.name.slice(0,71)+' (import)',rev:source.rev.slice(0,24),
      requirements:source.requirements.slice(0,4000),scope:validateScope(source.scope,invalid),
      specs:validateSpecs(source.specs,invalid),
      specSequence:Number.isInteger(source.specSequence)&&source.specSequence>=0&&source.specSequence<99999999?source.specSequence:0,shared:{length:shared.length,area:shared.area},data};
  }
  const metrics={
    otaGain:['ic','ota','OTA worst-case gain','dB','gainDb','gain'],
    otaUgf:['ic','ota','OTA worst-case UGF','MHz','gbwMhz','ugf'],
    otaPm:['ic','ota','OTA worst-case phase margin','°','pmDeg','pm'],
    otaPower:['ic','ota','OTA worst-case power','µW','powerUw','power'],
    otaSwing:['ic','ota','OTA worst-case output swing','V','swingV','swing'],
    otaCm:['ic','ota','OTA worst-case input common-mode range','V','cmV','cm'],
    otaPsrr:['ic','ota','OTA worst-case PSRR (3σ)','dB','psrrDb'],
    otaCmrr:['ic','ota','OTA worst-case CMRR (3σ)','dB','cmrrDb'],
    cpuClock:['cpu','dashboard','CPU clock limit','MHz',m=>m.cpu?.fmaxMhz],
    cpuPower:['cpu','dashboard','CPU power','mW',m=>m.cpu?.totalMw],
    cpuArea:['cpu','dashboard','CPU area','mm²',m=>m.cpu?.totalAreaMm2],
    gpuClock:['gpu','dashboard','GPU clock limit','MHz',m=>m.gpu?.fmaxMhz],
    gpuPower:['gpu','dashboard','GPU power','W',m=>m.gpu?.powerW],
    gpuArea:['gpu','dashboard','GPU area','mm²',m=>m.gpu?.areaMm2],
    anaEnob:['ana','budget','Signal-chain ENOB','bits',m=>m.budget?.enob],
    anaNoise:['ana','budget','Input-referred RMS noise','µV',m=>m.budget?.rmsRtiUv],
    pcbZ0:['pcb','impedance','PCB single-ended impedance','Ω',m=>m.pcb&&boardEvaluate('impedance',m.pcb).results[0].value],
    pcbDrop:['pcb','trace','PCB trace voltage drop','mV',m=>m.pcb&&boardEvaluate('trace',m.pcb).results[0].value],
    smpsEff:['ana','smps','SMPS efficiency','%',m=>m.smps?.effPct],
    smpsPm:['ana','smps','SMPS phase margin','°',m=>m.smps?.pmDeg],
    smpsRipple:['ana','smps','SMPS output ripple','mV',m=>m.smps?.vRipTotMv],
    chainRate:['dsp','chain','Pipeline output rate','Hz',m=>m.chain?.fsOut],
    chainDelay:['dsp','chain','Pipeline filter delay','ms',m=>m.chain?.delay],
    chainLoad:['dsp','chain','Pipeline compute load','MMAC/s',m=>m.chain?.load],
    accWidth:['dsp','fixed','FIR required accumulator width','bits',m=>m.dsp?.fix.reqAccBits],
    firStop:['dsp','fir','Quantized FIR stopband attenuation','dB',m=>m.dsp?.fir.minStopQDb],
    firDelay:['dsp','fir','FIR group delay','ms',m=>m.dsp?.fir.groupDelayMs],
    rfGain:['ant','patch','Patch realized gain','dBi',m=>m.rf?.pat.gainDbi],
    rfLink:['ant','link','RF link margin','dB',m=>m.rf?.lnk.marginDb]
  };
  const operators={min:'≥',max:'≤',near:'±'};
  const methods={estimate:'Estimate',pvt:'Imported PVT'};
  const verdicts={invalid:'Invalid',unverified:'Unverified',fail:'Fail',warn:'Marginal',pass:'Pass',excluded:'Out of scope',stale:'Stale',running:'Running'};
  const verdictIcons={pass:'🟢',warn:'🟡',fail:'🔴',unverified:'⚪',stale:'🟠',running:'🔵',invalid:'🔴',excluded:'⚪'};
  function validateScope(scope,invalid){
    if(scope===undefined) return [...allDomains];
    if(!Array.isArray(scope)||new Set(scope).size!==scope.length||
      !scope.every(domain=>allDomains.includes(domain))) invalid();
    return allDomains.filter(domain=>scope.includes(domain));
  }
  function validateSpecs(specs,invalid){
    if(specs===undefined) return [];
    if(!Array.isArray(specs)||specs.length>100) invalid();
    const ids=new Set();
    return specs.map(row=>{
      if(!row) invalid();
      const {id,label,metric,op,target,tolerance,method}=row;
      if(typeof id!=='string'||!/^REQ-[1-9][0-9]{0,7}$/.test(id)||ids.has(id)||
        typeof label!=='string'||label.length>120||!Object.hasOwn(metrics,metric)||
        !Object.hasOwn(operators,op)||!isNum(target)||
        (op==='near'&&(!isNum(tolerance)||tolerance<0))||
        !Object.hasOwn(methods,method)||(method==='pvt'&&!metrics[metric][5])) invalid();
      ids.add(id);
      return {id,label,metric,op,target,tolerance:op==='near'?tolerance:0,method};
    });
  }
  function pvtEvidence(data){
    const s=data[icStorage], bank=data[icProjKey];
    const run=bank?.projects.find(project=>project.id===bank.activeId)?.evidence;
    const unknown={status:'Unverified',detail:'No PVT log recorded',runs:[]};
    if(!s||!run) return unknown;
    const designMatches=run.design===icDesignKey(s);
    const provenance=status=>Object.entries(run.sources||{}).map(([kind,source])=>[
      kind==='Pvt'?'PVT sweep':kind,kind==='Pvt'?status:designMatches?source.stage||'Imported':'Stale',
      [source.name,source.version,source.time,source.sha256].filter(Boolean).join(' · ')
    ]);
    if(!Array.isArray(run.pvt)) return {...unknown,runs:provenance('Unverified')};
    // Attribution comes from the fingerprint embedded in the simulated log,
    // not from a key stamped at import time. Missing or mismatched
    // fingerprints are Unverified and can never produce a Pass.
    const fp=run.pvtFp??icPvtFingerprint(run.pvt);
    if(fp!==icFingerprint(s))
      return {status:'Unverified',detail:fp?'Log fingerprint '+fp+' does not match this design':'Log has no design fingerprint (regenerate the deck)',runs:provenance('Unverified')};
    if(!designMatches||run.pvtDesign!==icPvtDesignKey(s))
      return {status:'Stale',detail:'Design or sweep settings changed',runs:provenance('Stale')};
    const {completed,expected,unexpected,duplicates}=icPvtCoverage(s,run.pvt);
    const detail=completed+'/'+expected+' cases'+(unexpected?' · '+unexpected+' unexpected':'')+
      (duplicates?' · '+duplicates+' duplicate '+(duplicates===1?'record':'records'):'');
    if(completed!==expected||unexpected||duplicates) return {status:'Incomplete',detail,runs:provenance('Incomplete')};
    return {status:'Simulated',detail,runs:provenance('Simulated'),cases:run.pvt};
  }
  function verify(snap){
    const {data}=snap, scope=snap.scope??allDomains;
    const checks=[], model={};
    const addChecks=(tab,result)=>checks.push(...result.checks.map(row=>({
      ...row,tab,calc:row.calc??row.calcText,target:row.target??row.targetText,basis:'Estimated'
    })));
    const ic=data[icStorage], pcb=data[boardKey], dsp=data[dspKey], ant=data[antKey];
    const analog=data['pt.ana.v1'];
    const pvt=scope.includes('ic')?pvtEvidence(data):null;
    if(scope.includes('ic')&&ic){
      const result=icCheckAll(ic);
      addChecks('ic',result);
      model.margins=icOtaMargins(ic,result.otaCorners);
      model.corners=result.otaCorners;
    }
    if(scope.includes('pcb')&&pcb){
      addChecks('pcb',boardCheckAll(pcb));
      model.pcb=pcb;
    }
    if(scope.includes('dsp')&&dsp){
      model.dsp=dspCheckAll(dsp);
      addChecks('dsp',model.dsp);
      const pipeline=dspPipelineChecks(dsp);
      model.chain=pipeline.chain;
      checks.push(...pipeline.checks);
    }
    if(scope.includes('ant')&&ant){
      model.rf=antCheckAll(ant);
      addChecks('ant',model.rf);
    }
    if(scope.includes('cpu')){
      const cpu=model.cpu=cpuEstimate(data);
      if(data[cpuStateKey]) checks.push(...WorkbenchHub.chipChecks('cpu',data[cpuStateKey]));
      else checks.push({tab:'cpu',task:'dashboard',name:'CPU clock limit',calc:cpu?icFmt(cpu.fmaxMhz)+' MHz':'—',
        target:'CPU configuration',status:'unverified',basis:cpu?'Archived estimate':'Missing evidence'});
      const runs=data[rtlKey+'.runs'], synth=data[synthKey], formal=data[formalKey];
      const rtl=data[cpuStateKey]&&cpuRtlStatus(data[cpuStateKey],runs||[]);
      const stale=!rtl?.runs&&runs?.some(r=>r.mode==='reference'&&r.src);
      checks.push({tab:'cpu',task:'rtl',name:'RTL regression',
        calc:stale?'Reference RTL changed':rtl?.simDetail||'No matching reference RTL',
        target:'Every test program passes',status:stale?'stale':!rtl?.runs?'unverified':rtl.simOk?'pass':'fail',
        basis:rtl?.runs?'Recorded reference RTL':'Missing current evidence'});
      // Stored runs include sweeps and drafts. Only the current reference
      // design can satisfy a project check, even when the recorded run passed.
      const src=rtl&&icHash(cpuRtl(data[cpuStateKey]));
      const evidence=(run,timing)=>{
        if(!run||!run.src||!src) return ['unverified',run?'Reference RTL match unknown':'Missing evidence'];
        if(run.src!==src) return ['stale','Different RTL'];
        if(!timing) return [run.success?'pass':'fail','Recorded bounded proof'];
        if(!isNum(run.periodNs)||!isNum(run.wns)) return ['unverified','Missing period or slack'];
        if(Math.abs(run.periodNs-1000/cpu.targetMhz)>1e-6) return ['stale','Different clock period'];
        return [run.wns>=0?'pass':'fail',run.demo?'Illustrative library · recorded STA':'Recorded STA before placement'];
      };
      const latestSynth=synth?.[0], latestFormal=formal?.[0];
      const [timingStatus,timingBasis]=evidence(latestSynth,true), [proofStatus,proofBasis]=evidence(latestFormal,false);
      checks.push({tab:'cpu',task:'rtl',name:'Synthesis timing (recorded STA)',
        calc:isNum(latestSynth?.wns)?'WNS '+icFmt(latestSynth.wns)+' ns':'No recorded slack',
        target:'WNS ≥ 0 ns',status:timingStatus,basis:timingBasis});
      checks.push({tab:'cpu',task:'rtl',name:'Formal properties',
        calc:latestFormal?('depth '+latestFormal.depth+' · '+(latestFormal.success?'proved':'failed')):'No recorded proof',
        target:'Properties proved',status:proofStatus,basis:proofBasis});
    }
    if(scope.includes('gpu')){
      const gpu=data[gpuStateKey];
      if(gpu){
        model.gpu=gpuResult(gpu);
        checks.push(...WorkbenchHub.chipChecks('gpu',gpu));
      }else checks.push({tab:'gpu',task:'dashboard',name:'GPU configuration',calc:'—',
        target:'Saved GPU design',status:'unverified',basis:'Missing configuration'});
    }
    if(scope.includes('ana')&&analog){
      model.budget=anaEvaluateBudget(analog);
      model.smps=anaEvaluateSmps(analog);
      checks.push(...anaVerificationChecks(analog).map(row=>({
        tab:'ana',task:row.t,name:row.t==='smps'?'SMPS efficiency and phase margin':row.name,calc:row.val,target:row.tgt,
        status:row.st,basis:'Estimated'
      })));
    }
    {
      const handoffDest={filter:['ana','filter'],dsp:['dsp','fir'],smps:['ana','smps'],rail:['pcb','power'],gpuRail:['pcb','power'],trace:['pcb','trace']};
      for(const {key,record,states,stale,dependents} of WorkbenchHub.handoffStates(data['pt.handoffs.v1']||{},data)){
        if(!handoffDest[key]||!stale) continue;
        const [tab,task]=handoffDest[key];
        if(!scope.includes(tab)) continue;
        checks.push({tab,task,name:'Transferred input: '+record.description,calc:states.join(' · '),
          target:'Source and destination match',status:'stale',
          basis:'Handoff'+(record.acceptedAt?' · destination accepted':'')+' · downstream: '+dependents.join(', ')});
      }
    }
    if(scope.includes('ana')||scope.includes('pcb')){
      const smps=analog?.smps, records=data['pt.handoffs.v1']||{};
      // The regulator is judged against the chip it was last sized for, the CPU unless the GPU sent its supply.
      const load=WorkbenchHub.chipOf(records.smps), chip=WorkbenchHub.chips[load].label;
      const cpuCfg=data[cpuStateKey], supply=chip==='CPU'&&!cpuCfg?null:WorkbenchHub.chips[load].estimate(data);
      const vdd=supply?.[1]??(chip==='CPU'&&cpuCfg?cpuNodes[cpuCfg.node]?.vdd:null), amps=supply?.[3]??null;
      const missing=parts=>parts.filter(Boolean).join(', ');
      const sys=(tab,task,name,calc,target,status,basis='Estimated · system chain')=>
        scope.includes(tab)&&checks.push({tab,task,name,calc,target,status,basis});
      // 1. SMPS output voltage vs the chip's supply
      if(smps&&vdd) sys('ana','smps','System chain: SMPS voltage matches '+chip+' supply',
        icFmt(smps.voutV)+' V vs '+chip+' '+icFmt(vdd)+' V','Within 2% of '+icFmt(vdd)+' V',
        Math.abs(smps.voutV-vdd)<=0.02*vdd?'pass':'fail');
      else sys('ana','smps','System chain: SMPS voltage matches '+chip+' supply','-',chip+' and SMPS data present','unverified',
        'Missing: '+missing([!smps&&'Analog SMPS',!vdd&&chip+' configuration']));
      // 2. SMPS capacity vs the chip's load
      if(smps&&amps!=null) sys('ana','smps','System chain: SMPS capacity covers '+chip+' load',
        'SMPS '+icFmt(smps.ioutA)+' A vs '+chip+' '+icFmt(amps)+' A','SMPS ≥ '+chip+' load',
        smps.ioutA>=amps?'pass':'fail');
      else sys('ana','smps','System chain: SMPS capacity covers '+chip+' load','-',chip+' estimate and SMPS data present','unverified',
        'Missing: '+missing([!smps&&'Analog SMPS',amps==null&&chip+' estimate']));
      // 3. Each chip's PCB rail vs its supply. The GPU's is checked once it has sent one.
      for(const [id,{label,rail:key,estimate}] of Object.entries(WorkbenchHub.chips)){
        if(id==='gpu'&&!records[key]) continue;
        const rail=pcb&&records[key]?pcb.rails?.find(r=>r.transferId===records[key].location):null;
        const volts=id==='cpu'?cpuCfg&&cpuNodes[cpuCfg.node]?.vdd:estimate(data)?.[1];
        const name='System chain: PCB '+label+' rail matches '+label+' supply';
        if(rail&&volts) sys('pcb','power',name,icFmt(rail.volts)+' V vs '+label+' '+icFmt(volts)+' V','Within 2% of '+icFmt(volts)+' V',
          Math.abs(rail.volts-volts)<=0.02*volts?'pass':'fail');
        else sys('pcb','power',name,'-','Transferred PCB rail and '+label+' data present','unverified',
          'Missing: '+missing([!rail&&label+'-to-PCB rail transfer',!volts&&label+' configuration']));
      }
      // 4. PCB rail power vs SMPS output capacity
      const tree=pcb?boardPowerTree(pcb):null;
      if(tree&&smps) sys('pcb','power','System chain: PCB rail power within SMPS output',
        'Rails draw '+icFmt(tree.totalInputW)+' W vs SMPS '+icFmt(smps.voutV*smps.ioutA)+' W out','Rails ≤ SMPS output',
        tree.totalInputW<=smps.voutV*smps.ioutA?'pass':'fail');
      else sys('pcb','power','System chain: PCB rail power within SMPS output','-','PCB rails and SMPS data present','unverified',
        'Missing: '+missing([!tree&&'PCB rails',!smps&&'Analog SMPS']));
      // 5. ADC reference vs SMPS rail
      if(analog?.adc&&smps) sys('ana','adc','System chain: ADC reference within SMPS rail',
        'Vref '+icFmt(analog.adc.vrefV)+' V vs rail '+icFmt(smps.voutV)+' V','Vref ≤ rail',
        analog.adc.vrefV<=smps.voutV?'pass':'fail');
      else sys('ana','adc','System chain: ADC reference within SMPS rail','-','ADC and SMPS data present','unverified',
        'Missing: '+missing([!analog?.adc&&'ADC configuration',!smps&&'Analog SMPS']));
    }
    const invalidRows=(snap.invalidSpecs||[]).map(row=>({tab:row.tab||'ic',task:row.task||'ota',name:row.name,
      calc:row.calc,target:row.target,status:'invalid',basis:'Invalid requirement'}));
    const specs=(snap.specs||[]).map(spec=>{
      const [tab,task,metric,unit,estimate,pvtKey]=metrics[spec.metric];
      const {id,label,op,target,tolerance,method}=spec;
      const fmt=value=>icFmt(value)+' '+unit;
      const control={gpuPower:'powerW',cpuPower:'powerMw',gpuArea:'areaMm2',cpuArea:'areaMm2'}[spec.metric];
      const row={id,tab,task,name:id+' · '+(label||metric),spec,focus:control?'[data-limit="'+control+'"]':'',
        target:op==='near'?fmt(target)+' ± '+fmt(tolerance):operators[op]+' '+fmt(target)};
      if(!scope.includes(tab)) return {...row,calc:'—',basis:'Out of scope',status:'excluded'};
      const simulated=method==='pvt';
      const basis=simulated?pvt.status:spec.metric==='gpuClock'&&model.gpu?.clockSource==='synthesized'?
        'FMA lane synthesis before placement':spec.metric==='gpuPower'&&model.gpu?'Estimated · '+model.gpu.k.name:'Estimated';
      const margin=value=>op==='near'?tolerance-Math.abs(value-target):op==='min'?value-target:target-value;
      let value, condition;
      if(typeof estimate==='function') value=estimate(model);
      else{
        const cases=simulated?pvt.cases?.map(c=>({value:c[pvtKey],condition:{...c,name:c.corner}})):
          model.corners?.map(({c,r})=>({value:r[estimate],condition:c}));
        const worst=cases?.reduce((a,b)=>margin(b.value)<margin(a.value)?b:a);
        value=worst?.value;
        condition=worst?.condition;
      }
      if(task==='smps'&&['invalid','unverified'].includes(model.smps?.status))
        return {...row,calc:model.smps.message,basis,status:model.smps.status};
      if(!isNum(value)||(tab==='cpu'&&!data[cpuStateKey]))
        return {...row,calc:simulated?pvt.detail:'—',basis,status:'unverified'};
      return {...row,marginText:(margin(value)>0?'+':'')+fmt(margin(value)),key:tab==='ic'?estimate:undefined,calc:fmt(value)+(condition?' · '+icCondition(condition):''),
        basis,status:margin(value)>=0?'pass':'fail'};
    });
    return {checks,specs:[...specs,...invalidRows],pvt,model};
  }
  function evidenceTable(pvt){
    if(!pvt) return '';
    const rows=[['OTA PVT coverage',pvt.status,pvt.detail]];
    if(pvt.cases) for(const [key,[,label,unit]] of Object.entries(icPvtMetrics)){
      const worst=icPvtWorst(pvt.cases,key); if(!worst) continue;
      rows.push(['PVT worst '+label,pvt.status,icFmt(worst[key])+' '+unit+' · '+icCondition({...worst,name:worst.corner})]);
    }
    return icTable(['Simulation evidence','Status','Coverage, result or provenance'],rows.concat(pvt.runs))+
      '<p>Imported PVT logs are associated with the configuration at import. Supported PVT measurements are DC gain, unity-gain frequency, phase margin, power, output swing, input common-mode range, and PSRR and CMRR without mismatch.</p>';
  }
  function verificationTable(checks,links=false,offset=0){
    const rows=checks.map(({tab,name,calc,target,status,basis,marginText,hint},i)=>{
      const label=esc(tabName(tab)+' · '+name);
      const heading=links?'<button data-check="'+(i+offset)+'">'+label+'</button>':label;
      const help=hint&&status!=='pass'?(links?'<button type="button" data-why aria-expanded="false">Why?</button><small hidden>'+esc(hint)+'</small>':'<br><small>'+esc(hint)+'</small>'):'';
      return '<tr'+(links?' data-verify-domain="'+esc(tab)+'" data-verify-status="'+esc(status)+'"':'')+'><th scope="row">'+heading+help+'</th><td>'+esc(target)+'</td><td>'+esc(calc)+'</td><td>'+esc(marginText||'—')+
        '</td><td class="pb-status '+status+'">'+(verdictIcons[status]||'')+' '+verdicts[status]+'</td><td>'+esc(basis)+'</td></tr>';
    });
    return '<div class="scroll-x"><table class="pb-table verify-table"><thead><tr>'+
      ['Check','Requirement','Result','Margin','Status','Basis'].map(label=>'<th scope="col">'+label+'</th>').join('')+
      '</tr></thead><tbody>'+rows.join('')+'</tbody></table></div>';
  }
  function verificationSummary(rows){
    const counts={invalid:0,fail:0,stale:0,unverified:0,warn:0,pass:0};
    for(const {status} of rows) if(Object.hasOwn(counts,status)) counts[status]++;
    const overall=['invalid','fail','stale','unverified','warn','pass'].find(status=>counts[status]);
    if(!overall) return 'No in-scope checks';
    return [verdicts[overall],counts.fail+' failed',counts.warn+' marginal',counts.invalid+' invalid',
      counts.stale+' stale',counts.unverified+' unverified',counts.pass+' passed'].join(' · ');
  }
  // Compare actual inputs consumed by each discipline, including connections
  // activated by a handoff. Reviewing a change never accepts a stale transfer.
  const reviewed=new Map();
  function affectedInputs(snap){
    const d=snap.data, records=d['pt.handoffs.v1']||{}, groups=configurationGroups(d);
    const dependencies={
      ic:[d[icStorage],d[icProjKey]?.projects.find(p=>p.id===d[icProjKey].activeId)?.evidence],
      cpu:[d[rtlKey+'.runs'],d[synthKey],d[formalKey]],
      ana:[WorkbenchHub.chips[WorkbenchHub.chipOf(records.smps)].estimate(d),records.smps,
        records.filter&&[records.filter,d[dspProjKey]?.activeId,d[dspKey]?.fir.fp,d[dspKey]?.fs]],
      pcb:[d['pt.ana.v1']?.smps,records.rail,records.gpuRail,records.trace,
        records.rail&&WorkbenchHub.chips.cpu.estimate(d),records.gpuRail&&WorkbenchHub.chips.gpu.estimate(d),
        records.trace&&d[TOOLS_KEY]],
      dsp:[d[dspProjKey]?.activeId,d[dspKey]?.rtos,d[dspKey]?.sandbox?.round,d[dspKey]?.sandbox?.sat,records.dsp&&[records.dsp,d['pt.ana.v1']?.filter.f0Hz,d['pt.ana.v1']?.budget]]
    };
    return (snap.scope??allDomains).map(tab=>[tab,JSON.stringify([groups[tab],dependencies[tab],
      snap.specs?.filter(r=>metrics[r.metric][0]===tab),snap.invalidSpecs?.filter(r=>r.tab===tab)])]);
  }
  function displayVerification(view,snapshot=capture(),reset=false){
    const old=view.querySelector('.project-verify');
    const {checks,specs,pvt}=verify(snapshot);
    const inputs=affectedInputs(snapshot);
    const changed=inputs.filter(([tab,value])=>reviewed.has(tab)&&reviewed.get(tab)!==value);
    for(const [tab,value] of inputs)if(reset||!reviewed.has(tab))reviewed.set(tab,value);
    const affected=reset?[]:[...new Set([...changed.map(([tab])=>tab),
      ...checks.filter(r=>r.status==='stale').map(r=>r.tab)])];
    const rank={invalid:0,fail:1,stale:2,unverified:3,warn:4,pass:5};
    const summary=allDomains.map(tab=>{
      const rows=[...specs,...checks].filter(r=>r.tab===tab&&r.status!=='excluded');
      if(!rows.length) return '';
      const issues=rows.filter(r=>r.status!=='pass').sort((a,b)=>rank[a.status]-rank[b.status]);
      const worst=issues[0]?.status||'pass';
      return '<button type="button" data-review-tab="'+tab+'" aria-pressed="false"><strong>'+esc(scopeLabels[tab])+
        '</strong><span class="pb-status '+worst+'">'+(issues.length?issues.length+' to review · '+verdicts[worst]:rows.length+' passed')+'</span></button>';
    }).join('');
    checks.sort((a,b)=>rank[a.status]-rank[b.status]);
    const panel=document.createElement('details');
    panel.className='project-verify';
    panel.open=old?.open??false;
    panel.innerHTML='<summary>Project verification · '+verificationSummary([...specs,...checks])+'</summary>'+
      '<div class="verify-overview">'+summary+'</div>'+
      '<div class="pj-line" data-affected aria-live="polite">'+(affected.length?
        '<strong>Changed inputs or stale evidence · '+esc(affected.map(tab=>scopeLabels[tab]).join(' · '))+'</strong>'+
        '<button type="button" data-recheck-affected>Recheck affected disciplines</button>':'')+'</div>'+
      '<p class="pj-line">Revision '+esc(snapshot.rev||'A')+' · checked '+esc(new Date().toLocaleTimeString())+
      ' · Select a check to inspect its source. Rechecking uses saved evidence and recalculates local models.</p>'+
      '<div class="pj-line"><label>Discipline <select data-verify-domain-filter><option value="">All disciplines</option>'+
      allDomains.map(tab=>'<option value="'+tab+'">'+esc(scopeLabels[tab])+'</option>').join('')+'</select></label>'+
      '<label>Status <select data-verify-status-filter><option value="">All statuses</option>'+
      '<option value="issues">Needs review</option>'+
      Object.entries(verdicts).map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join('')+'</select></label>'+
      '<button type="button" data-reset-review>Clear filters</button><button type="button" data-recheck>Recheck design</button>'+
      '<span data-shown aria-live="polite"></span></div>'+
      WorkbenchHub.handoffNotes(snapshot.data['pt.handoffs.v1']||{},snapshot.data)+
      (specs.length?'<h3>Project requirements</h3>'+verificationTable(specs,true):'')+
      (checks.length?'<h3>Built-in checks</h3>'+verificationTable(checks,true,specs.length):'')+evidenceTable(pvt);
    const all=[...specs,...checks];
    const domain=panel.querySelector('[data-verify-domain-filter]'), status=panel.querySelector('[data-verify-status-filter]');
    domain.value=old?.querySelector('[data-verify-domain-filter]')?.value||'';
    status.value=old?.querySelector('[data-verify-status-filter]')?.value||'';
    const filter=()=>{
      let count=0;
      panel.querySelectorAll('[data-verify-status]').forEach(row=>{
        const {verifyDomain:tab,verifyStatus:result}=row.dataset;
        row.hidden=!!((domain.value&&tab!==domain.value)||(status.value==='issues'?
          ['pass','excluded'].includes(result):status.value&&result!==status.value));
        if(!row.hidden)count++;
      });
      panel.querySelectorAll('[data-review-tab]').forEach(btn=>
        btn.setAttribute('aria-pressed',String(btn.dataset.reviewTab===domain.value)));
      panel.querySelector('[data-shown]').textContent=count+' of '+all.length+' checks shown';
    };
    domain.onchange=status.onchange=filter;
    filter();
    panel.onclick=e=>{
      const tabButton=e.target.closest('[data-review-tab]');
      if(tabButton||e.target.hasAttribute('data-reset-review')){
        const selected=tabButton?.dataset.reviewTab;
        domain.value=selected&&domain.value!==selected?selected:'';
        status.value=domain.value&&all.some(r=>r.tab===domain.value&&!['pass','excluded'].includes(r.status))?'issues':'';
        filter();return;
      }
      if(e.target.hasAttribute('data-recheck-affected')){
        const report=verify({...snapshot,scope:affected});
        const rows=[...report.specs,...report.checks].filter(r=>affected.includes(r.tab));
        for(const [tab,value] of changed)reviewed.set(tab,value);
        panel.querySelector('[data-affected]').textContent='Rechecked '+affected.map(tab=>scopeLabels[tab]).join(' · ')+
          ' · '+verificationSummary(rows);
        domain.value=affected.length===1?affected[0]:'';
        status.value='';
        filter();
        return;
      }
      if(e.target.hasAttribute('data-recheck')){
        view.querySelector('.project-panel')?.dispatchEvent(new Event('recheck'));
        return;
      }
      if(e.target.hasAttribute('data-why')){
        const note=e.target.nextElementSibling;
        note.hidden=!note.hidden;
        e.target.setAttribute('aria-expanded',String(!note.hidden));
        return;
      }
      const row=all[e.target.dataset.check];
      if(!row) return;
      const {tab,task}=row;
      if(typeof WorkbenchHub!=='undefined'&&WorkbenchHub.gotoProblem){ WorkbenchHub.gotoProblem(tab,task,row.focus||WorkbenchHub.problemFocusFor(tab,task,row.name),row.key); return; }
      if(tab==='cpu') cpuGo(task);
      else if(benches[tab]&&Object.hasOwn(benches[tab].tasks,task)) benches[tab].go(task);
      else switchTab(tab);
    };
    if(old) old.replaceWith(panel);
    else view.append(panel);
  }
  function reportVisuals(data,model){
    const figure=(name,svg)=>svg?'<figure class="visual"><figcaption>'+esc(name)+'</figcaption>'+svg+'</figure>':'';
    // Extract the SVG from the shared schematic generator's controls using a detached template.
    const svgOnly=markup=>{
      const template=document.createElement('template');
      template.innerHTML=markup;
      return template.content.querySelector('svg')?.outerHTML||'';
    };
    const ic=data[icStorage], power=data['pt.ana.v1'], dsp=data[dspKey];
    const studio=data.ptStudio1, circuit=studio?.projects[studio.active];
    let schematic='';
    if(circuit){
      const points=[...circuit.parts,...(circuit.notes||[])];
      const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
      const x=Math.min(0,...xs)-100,y=Math.min(0,...ys)-90;
      const bounds=[x,y,Math.max(480,...xs)+190-x,Math.max(260,...ys)+125-y];
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('role','img');
      svg.setAttribute('aria-label','Schematic Studio circuit');
      StudioDrawing.draw(svg,circuit,StudioParts.connect(circuit),null,null,null,null,bounds);
      svg.querySelectorAll('[tabindex]').forEach(node=>{
        node.removeAttribute('tabindex');
        node.removeAttribute('role');
      });
      schematic=figure('Schematic Studio · '+circuit.name,svg.outerHTML);
    }
    return [
      model.margins&&figure('OTA schematic',svgOnly(icOtaSchematicSvg(ic))),
      data[cpuStateKey]&&model.cpu&&figure('CPU pipeline timing',cpuStageSvg(cpuEvaluate(data[cpuStateKey]))),
      model.pcb&&figure('PCB power tree',boardPowerTreeSvg(model.pcb,true)),
      model.dsp&&figure('DSP FIR magnitude response',dspMagSvg(model.dsp.fir.resp,model.dsp.fir.respQ,dsp.fs,dsp.fir.attenDb)),
      model.rf&&figure('RF patch geometry',antPatchSvg(model.rf.pat)),
      model.smps?.fcKhz&&figure('SMPS power stage',svgOnly(anaSmpsSchematicSvg(power.smps,model.smps))),
      model.smps?.fcKhz&&figure('SMPS estimated loop response',anaLoopBodeSvg(anaSmpsLoopPoints(power.smps,model.smps),'SMPS estimated loop response')),
      schematic
    ].filter(Boolean).join('');
  }
  function configurationGroups(data){
    const ic=data[icStorage], cpu=data[cpuStateKey], pcb=data[boardKey], analog=data['pt.ana.v1'], dsp=data[dspKey], rf=data[antKey];
    return {
      ic:ic&&{process:ic.kit?.name||ic.node,ota:ic.ota,processInputs:ic.values,corners:ic.corners,interconnect:ic.em},
      cpu:cpu&&Object.fromEntries(Object.entries(cpu).filter(([key])=>!['meta','exportFmt'].includes(key))),
      pcb:pcb&&{unit:pcb.unit,layer:pcb.layer,stack:pcb.stack,rails:pcb.rails.map(({transferId,...rail})=>rail),values:pcb.values,
        fabrication:pcb.fabRules},
      gpu:data[gpuStateKey]&&Object.fromEntries(Object.entries(data[gpuStateKey]).filter(([k])=>k!=='review')),
      ana:analog&&Object.fromEntries(Object.entries(analog).filter(([k])=>k!=='meta')),
      dsp:dsp&&{sampleRateHz:dsp.fs,bitsIn:dsp.bitsIn,bitsCoef:dsp.bitsCoef,bitsAcc:dsp.bitsAcc,fir:dsp.fir,iir:dsp.iir,
        fixed:dsp.fixed,multirate:dsp.multi,fft:dsp.fft,chain:dsp.chain,resamp:dsp.resamp,clockMHz:dsp.clkMhz,dmaFrame:dsp.rtos?.frameN,channels:dsp.rtos?.channels},
      ant:rf&&{frequencyMHz:rf.fMhz,z0:rf.z0,patch:rf.patch,smith:rf.smith,link:rf.link,array:rf.array}
    };
  }
  function parameters(value,path='',flat={}){
    if(value&&typeof value==='object'){
      for(const [key,child] of Object.entries(value)) parameters(child,path?path+'.'+key:key,flat);
    } else if(value!==undefined) flat[path]=value===null?'—':String(value);
    return flat;
  }
  function rtlEvidence(data){
    const synth=data[synthKey]?.[0], formal=data[formalKey]?.[0];
    const rows=[];
    if(synth) rows.push(['Synthesis',synth.name||synth.top||'Recorded run',synth.time,synth.rtl||'—',
      [synth.library||'Library unspecified',synth.demo?'Illustrative library':'',synth.yosys,synth.sta,synth.area!=null?synth.area+' µm²':'',
        synth.wns!=null?synth.wns+' ns WNS':'',synth.fmax!=null?synth.fmax+' MHz':''].filter(Boolean).join(' · ')]);
    if(formal) rows.push(['Formal','Bounded check',formal.time,formal.rtl||'—',
      'Depth '+formal.depth+' · '+(formal.success?'Success':'Failure')]);
    return rows.length?'<h3>Recorded RTL runs</h3>'+icTable(['Analysis','Run','Time','RTL hash','Recorded result'],rows):'';
  }
  function buildReport(snap=capture()){
    const scope=snap.scope??allDomains, {data}=snap;
    const {checks,specs,pvt,model}=verify(snap);
    const cpu=model.cpu, pcb=model.pcb, smps=model.smps, analog=data['pt.ana.v1'];
    const summary=[
      model.margins?['Analog IC',data[icStorage].ota.topo,data[icStorage].kit?.name||data[icStorage].node]:null,
      cpu?['CPU core',cpu.isa+' · '+cpu.targetMhz+' MHz',icFmt(cpu.totalMw)+' mW · '+icFmt(cpu.totalAreaMm2)+' mm²']:null,
      model.gpu?['GPU',data[gpuStateKey].cus+' CUs · '+model.gpu.k.name,
        icFmt(model.gpu.powerW)+' W · '+icFmt(model.gpu.areaMm2)+' mm² estimated']:null,
      pcb?['PCB',pcb.stack.length+' layers',pcb.meta.name]:null,
      smps?['Analog SMPS',analog.smps.voutV+' V · '+analog.smps.ioutA+' A',smps.message||icFmt(smps.effPct)+'% estimated efficiency']:null,
      model.dsp?['DSP','Quantized FIR',(model.dsp.fir.minStopQDb===null?'Stopband not measured':icFmt(model.dsp.fir.minStopQDb)+' dB stopband')]:null,
      model.rf?['RF patch',data[antKey].fMhz+' MHz',icFmt(model.rf.pat.gainDbi)+' dBi estimated realized gain']:null
    ].filter(Boolean);
    const visuals=reportVisuals(data,model);
    const inputs=configurationGroups(data);
    const settings=scope.filter(tab=>inputs[tab]).map(tab=>'<details><summary>'+esc(scopeLabels[tab])+
      '</summary>'+icTable(['Parameter','Value'],Object.entries(parameters(inputs[tab])))+'</details>').join('');
    const margins=model.margins?'<h3>Estimated limiting OTA corners</h3>'+
      icTable(['Metric','Result','Limit','Corner'],model.margins.map(({label,worst,key,unit,target})=>
        [label,icFmt(worst.r[key])+' '+unit,icFmt(target)+' '+unit,icCondition(worst.c)])):'';
    const records=(data[SHEET_KEY]||[]).map(e=>[e.title,e.inputs,e.verdict,e.notes]);
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
      '<title>Design Review · '+esc(snap.name)+'</title>'+
      '<style>body{font:15px system-ui,sans-serif;max-width:1000px;margin:24px auto;padding:0 16px;color:#111}'+
      'table{width:100%;border-collapse:collapse;margin:12px 0}th,td{border:1px solid #ccc;padding:7px;text-align:left;overflow-wrap:anywhere}'+
      'th{background:#f4f4f6}.scroll-x,.visual{overflow:auto}p{white-space:pre-wrap}'+
      '.visual{margin:12px 0;background:#101622;padding:12px;color:#e2e8f0;--text:#e2e8f0;--muted:#b8c8d8;--cyan:#67e8f9;--orange:#ffc481;--border:#485e70}'+
      '.visual svg{display:block;width:100%;max-width:100%;height:auto}figcaption{margin-bottom:8px}details{margin:10px 0}'+
      '.pb-status.pass{color:#166534}.pb-status.fail,.pb-status.invalid{color:#991b1b}.pb-status.warn{color:#854d0e}'+
      '@media print{figure,tr{break-inside:avoid}figure{print-color-adjust:exact}}</style></head><body>'+
      '<h1>Engineering Design Review · '+esc(snap.name)+' ('+esc(snap.rev)+')</h1>'+
      '<p>'+modelVersion+' · '+esc(scope.map(tab=>scopeLabels[tab]).join(' · ')||'No domains in scope')+'</p>'+
      (snap.requirements?'<h2>Requirements notes</h2><p>'+esc(snap.requirements)+'</p>':'')+
      '<h2>Design summary</h2>'+icTable(['Workspace','Configuration','Result'],summary)+
      '<p>Analytical checks use the saved workbench inputs and model approximations.'+
        (model.smps?' The SMPS loop assumes averaged continuous conduction (CCM).':'')+
        (model.gpu?' GPU clock synthesis covers the FMA lane before placement only. Warp simulation models one CU and scales throughput to the chip.':'')+
      (model.margins?' OTA built-in checks use the analytical corner model. The generated SPICE testbench uses Level 1 device models.':'')+
        (model.cpu?' CPU timing, power and area use a technology profile estimate.':'')+'</p>'+
      (settings?'<h2>Configuration</h2>'+settings:'')+
      '<h2>Verification</h2><p>'+verificationSummary([...specs,...checks])+'</p>'+
      WorkbenchHub.handoffNotes(data['pt.handoffs.v1']||{},data)+
      (specs.length?'<h3>Project requirements</h3>'+verificationTable(specs):'')+
      (checks.length?'<h3>Built-in checks</h3>'+verificationTable(checks):'')+margins+evidenceTable(pvt)+
      (scope.includes('cpu')?rtlEvidence(data):'')+
      (records.length?'<h2>Design Sheet Log</h2>'+icTable(['Item','Inputs','Verdict','Notes'],records):'')+
      (visuals?'<h2>Workspace visuals</h2>'+visuals:'')+'</body></html>';
  }
  let pinned=null, undo=null;
  function compareRows(o,cur,preview=false){
    if(!o?.data)return '';
    const a=cur.data,b=o.data;
    const icProcess=s=>s?.kit?.name||icNodePresets[s?.node]?.name||(s&&icProfile(s)?.name)||'—';
    const layers=s=>s?.stack?.length??'—';
    const smps=s=>s?.smps?icFmt(s.smps.voutV)+' V · '+icFmt(s.smps.ioutA)+' A':'—';
    const rows=[
      ['IC process',icProcess(a[icStorage]),icProcess(b[icStorage])],
      ['PCB layers',layers(a[boardKey]),layers(b[boardKey])],
      ['Analog SMPS',smps(a['pt.ana.v1']),smps(b['pt.ana.v1'])],
      ['CPU Sheets',String((a['pt.cpu.sheets.1']||[]).length),String((b['pt.cpu.sheets.1']||[]).length)],
      ['Studio Projects',String((a.ptStudio1?.projects||[]).length),String((b.ptStudio1?.projects||[]).length)],
      ['Design Sheet',String((a[SHEET_KEY]||[]).length),String((b[SHEET_KEY]||[]).length)]
    ];
    if(a[gpuStateKey]&&b[gpuStateKey]){
      const now=gpuResult(a[gpuStateKey]), prev=gpuResult(b[gpuStateKey]);
      rows.push(['GPU kernel',now.k.name,prev.k.name]);
      for(const [name,k,unit] of [['Clock limit','fmaxMhz','MHz'],['Power','powerW','W'],['Area','areaMm2','mm²']]){
        const fmt=n=>icFmt(n)+' '+unit;
        const basis=x=>k==='fmaxMhz'&&x.clockSource==='synthesized'?'FMA lane synthesis before placement':'estimated';
        const matched=basis(now)===basis(prev)&&(k!=='powerW'||a[gpuStateKey].kernel===b[gpuStateKey].kernel);
        rows.push(['GPU '+name,fmt(now[k])+' · '+basis(now),fmt(prev[k])+' · '+basis(prev),matched?fmt(now[k]-prev[k]):'Different kernel or evidence']);
      }
    }
    const cpuNow=cpuEstimate(a), cpuThen=cpuEstimate(b);
    if(cpuNow&&cpuThen){
      const basis=data=>data[cpuStateKey]?'':' (archived estimate)';
      rows.push(['CPU ISA',cpuNow.isa+basis(a),cpuThen.isa+basis(b)]);
      for(const [name,key,unit] of [['Target clock','targetMhz','MHz'],['Clock limit','fmaxMhz','MHz'],
        ['Power','totalMw','mW'],['Area','totalAreaMm2','mm²']]){
        const fmt=n=>icFmt(n)+' '+unit;
        rows.push(['CPU '+name+' · estimated',fmt(cpuNow[key])+basis(a),fmt(cpuThen[key])+basis(b),fmt(cpuNow[key]-cpuThen[key])]);
      }
    }
    if(a[icStorage]&&b[icStorage]){
      const margins=s=>icOtaMargins(s,icCheckAll(s).otaCorners);
      const baseline=margins(b[icStorage]);
      for(const [i,current] of margins(a[icStorage]).entries()){
        const previous=baseline[i], value=current.worst.r[current.key], before=previous.worst.r[previous.key];
        const fmt=n=>icFmt(n)+' '+current.unit;
        rows.push(['OTA '+current.label+' · estimated worst',
          fmt(value)+' (target '+fmt(current.target)+') · '+icCondition(current.worst.c),
          fmt(before)+' (target '+fmt(previous.target)+') · '+icCondition(previous.worst.c),fmt(value-before)]);
      }
    }
    const after=verify(cur), before=verify(o);
    if(after.model.dsp&&before.model.dsp){
      for(const [name,metric,unit] of [['Output rate','fsOut','Hz'],['Filter delay','delay','ms'],['Compute load','load','MMAC/s']]){
        const now=after.model.chain?.[metric], was=before.model.chain?.[metric];
        const fmt=n=>isNum(n)?icFmt(n)+' '+unit:'Unverified';
        rows.push(['DSP pipeline '+name+' · estimated',fmt(now),fmt(was),isNum(now)&&isNum(was)?fmt(now-was):'—']);
      }
    }
    if(after.pvt||before.pvt){
      const coverage=pvt=>pvt?pvt.status+' · '+pvt.detail:'Out of scope';
      rows.push(['OTA PVT coverage',coverage(after.pvt),coverage(before.pvt)]);
    }
    const currentSynth=a[synthKey]?.[0], previousSynth=b[synthKey]?.[0];
    if(currentSynth||previousSynth){
      const run=row=>row?[row.name,row.top,row.library,row.rtl].filter(Boolean).join(' · '):'—';
      rows.push(['Latest recorded synthesis',run(currentSynth),run(previousSynth)]);
      const matches=keys=>keys.every(key=>currentSynth?.[key]!=null&&currentSynth[key]===previousSynth?.[key]);
      const comparableArea=matches(['top','librarySha256','yosys','periodNs']);
      const comparableTiming=comparableArea&&matches(['constraints','sta']);
      for(const [label,key,unit] of [['Cell area','area','µm²'],['Setup WNS','wns','ns'],['Fmax','fmax','MHz']]){
        const x=currentSynth?.[key], y=previousSynth?.[key];
        const fmt=value=>isNum(value)?icFmt(value)+' '+unit:'—';
        rows.push(['Recorded synthesis '+label,fmt(x),fmt(y),isNum(x)&&isNum(y)?
          (key==='area'?comparableArea:comparableTiming)?fmt(x-y):'Different or unknown run settings':'—']);
      }
    }
    const history=data=>[data[rtlKey+'.runs']?.length||0,data[synthKey]?.length||0,data[formalKey]?.length||0].join(' / ');
    rows.push(['Saved simulation / synthesis / formal runs',history(a),history(b)]);
    const columns=preview?['Proposed','Current']:[cur.name+' · '+cur.rev,o.name+' · '+o.rev];
    const keys=report=>Object.fromEntries([...report.checks,...report.specs].map(row=>[row.id||row.tab+' / '+row.name,row]));
    const latest=keys(after), original=keys(before);
    const describe=row=>row?[(verdictIcons[row.status]||'')+' '+verdicts[row.status],row.calc,row.target,row.basis].join(' · '):'—';
    const changedChecks=[...new Set([...Object.keys(latest),...Object.keys(original)])].flatMap(id=>{
      const current=latest[id], previous=original[id];
      if(describe(current)===describe(previous)&&current?.name===previous?.name) return [];
      const failure=['fail','invalid'].includes(current?.status)&&!['fail','invalid'].includes(previous?.status);
      const change=failure?'New failure':current?.status==='stale'&&previous?.status!=='stale'?'Stale':
        previous?.status==='pass'&&current&&current.status!=='pass'?'Lost pass':'';
      return [[current?.name||previous?.name,describe(current),describe(previous),change]];
    });
    const left=configurationGroups(a), right=configurationGroups(b);
    const changes=allDomains.flatMap(tab=>{
      const current=parameters(left[tab]), previous=parameters(right[tab]);
      return [...new Set([...Object.keys(current),...Object.keys(previous)])].sort().flatMap(key=>
        current[key]===previous[key]?[]:[[scopeLabels[tab]+' · '+key,current[key]??'—',previous[key]??'—']]);
    });
    const regressions=changedChecks.filter(row=>row[3]).length;
    const highlights=changedChecks.sort((a,b)=>Number(!!b[3])-Number(!!a[3])).map(([label,now,then,change])=>
      [label,now,then,change?{html:'<strong class="pb-status fail">'+esc(change)+'</strong>'}:'']);
    const metricsTable=icTable(['Metric',...columns,'Change'],rows.map(row=>row.length===3?[...row,'—']:row));
    return '<details'+(preview||regressions?' open':'')+'><summary>Verification changes · '+changedChecks.length+
      ' · '+regressions+' need review</summary>'+
      (highlights.length?icTable(['Check',...columns,'Change'],highlights):'<p>No verification differences.</p>')+'</details>'+
      (preview?'<details><summary>All metrics</summary>'+metricsTable+'</details>':metricsTable)+
      '<details><summary>Parameter changes · '+changes.length+'</summary>'+
      (changes.length?icTable(['Parameter',...columns],changes):'<p>No configuration differences.</p>')+'</details>';
  }

  // Trials change one design input at a time. Keep evidence, review notes and
  // active design identities intact. The pinned snapshot lives in this page.
  function trialFields(){
    return [
      ['ic',icStorage,'ota','cc','OTA compensation (pF)',0.001,10000],
      ['ic',icStorage,'ota','itail','OTA tail current (µA)',0.001,100000],
      ['cpu',cpuStateKey,'','targetMhz','CPU clock (MHz)',1,4000],
      ['cpu',cpuStateKey,'','icacheKb','CPU instruction cache (KB)',0,256,1],
      ['cpu',cpuStateKey,'','dcacheKb','CPU data cache (KB)',0,256,1],
      ['gpu',gpuStateKey,'','cus','GPU compute units',...gpuRanges.cus],
      ['gpu',gpuStateKey,'','targetMhz','GPU clock (MHz)',...gpuRanges.targetMhz],
      ['gpu',gpuStateKey,'','channels','GPU memory channels',...gpuRanges.channels],
      ['ana','pt.ana.v1','budget','gain','Analog gain (V/V)',1,1e6],
      ['ana','pt.ana.v1','filter','f0Hz','Analog filter cutoff (Hz)',1,1e9],
      ['ana','pt.ana.v1','smps','ioutA','SMPS output current (A)',1e-6,1e5],
      ['dsp',dspKey,'','fs','DSP sample rate (Hz)',1,1e10],
      ['dsp',dspKey,'fir','taps','DSP FIR tap count (odd)',5,255,1],
      ['dsp',dspKey,'','bitsIn','DSP input width (bits)',4,32,1],
      ['dsp',dspKey,'','bitsCoef','DSP coefficient width (bits)',6,32,1],
      ['dsp',dspKey,'','bitsAcc','DSP accumulator width (bits)',16,64,1],
      ['dsp',dspKey,'multi','r','DSP CIC decimation',2,1024,1]
    ];
  }
  function saveTrial(change,reverse){
    const {tab,storage,before,after,active}=change;
    const current=capture().data, next=structuredClone(reverse?before:after);
    if((tab==='ic'&&active!==icActiveProjId)||(tab==='dsp'&&active!==dspActiveProjId)||
        JSON.stringify(current[storage])!==JSON.stringify(reverse?after:before))
      throw Error('Design changed. Preview again to avoid overwriting edits.');
    const writes={[storage]:next};
    if(tab==='ic'||tab==='dsp'){
      const bankKey=tab==='ic'?icProjKey:dspProjKey, bank=current[bankKey];
      const design=bank.projects.find(p=>p.id===active);
      if(design) design.state=structuredClone(next);
      writes[bankKey]=bank;
    }
    if(tab==='cpu') writes['pt.cpu.estimate']=cpuEstimate(writes);
    setItems(structuredClone(writes));
    if(tab==='ic'){icState=next;icProjects=writes[icProjKey].projects;}
    if(tab==='dsp'){dspState=next;dspProjects=writes[dspProjKey].projects;}
    if(tab==='gpu') gpuState=next;
    if(tab==='cpu') cpuState=next;
    if(tab==='ana') anaState=next;
    undo=reverse?null:change;
    startDesign(tab);
    WorkbenchHub.statusChanged();
  }
  function scopeEditor(scope){
    return '<fieldset class="project-scope"><legend>Verification scope</legend>'+
      '<label><input type="checkbox" data-all-scope>Complete system</label>'+
      allDomains.map(tab=>'<label><input type="checkbox" data-scope="'+tab+'"'+
        (scope.includes(tab)?' checked':'')+'>'+scopeLabels[tab]+'</label>').join('')+'</fieldset>';
  }
  function specEditor(spec){
    const {id,label,metric,op,target,tolerance,method}=spec;
    const [, , ,unit,,pvt]=metrics[metric];
    const select=(field,options,value)=>'<select data-spec-field="'+field+'">'+options.map(([key,text,disabled])=>
      '<option value="'+key+'"'+(key===value?' selected':'')+(disabled?' disabled':'')+'>'+esc(text)+'</option>').join('')+'</select>';
    return '<fieldset class="project-spec" data-spec-row="'+id+'"><legend>'+id+'</legend>'+
      '<label>Metric '+select('metric',Object.entries(metrics).map(([key,info])=>[key,info[2]]),metric)+'</label>'+
      '<label>Label <input data-spec-field="label" maxlength="120" value="'+esc(label)+'"></label>'+
      '<label>Limit '+select('op',[['min','At least (≥)'],['max','At most (≤)'],['near','Within (±)']],op)+'</label>'+
      '<label>Target <input data-spec-field="target" type="text" inputmode="decimal" value="'+(target??'')+'" placeholder="e.g. 50MHz"> <small data-spec-unit>'+unit+'</small></label>'+
      '<label data-tolerance'+(op==='near'?'':' hidden')+'>Tolerance <input data-spec-field="tolerance" type="text" inputmode="decimal" min="0" value="'+tolerance+'"></label>'+
      '<label>Verification method '+select('method',[['estimate',methods.estimate],['pvt',methods.pvt,!pvt]],method)+'</label>'+
      '<button type="button" data-act="remove-spec" aria-label="Remove '+id+'">Remove</button></fieldset>';
  }
  function display(host){
    const saved=meta();
    const m=pendingEdits?{...saved,...pendingEdits.meta,specs:pendingEdits.specsRaw,scope:pendingEdits.scope,requirements:pendingEdits.requirements}:saved;
    host.innerHTML='<div class="pj-line"><b>'+esc(m.name)+'</b><span>'+esc(m.rev)+'</span>'+
      '<button data-act="export">Export JSON</button><button data-act="report">Review HTML</button><button data-act="import">Import copy</button>'+
      '<input hidden type="file" aria-label="Project archive" accept=".json" data-archive></div>'+
      '<div class="pj-line"><label>Open project <select aria-label="Open project" data-open>'+
      [['','Local workspace'],...list()].map(([k,n])=>'<option value="'+esc(k)+'" '+(k===key?'selected':'')+'>'+esc(n)+'</option>').join('')+
      '</select></label><button data-act="open">Open</button></div>'+
      '<div class="pj-line"><label>Project name <input aria-label="Project name" maxlength="80" data-name value="'+esc(file?m.name:'')+'" placeholder="New project"></label>'+
      '<label>Revision <input aria-label="Revision" maxlength="24" data-rev value="'+esc(m.rev)+'"></label></div>'+
      scopeEditor(m.scope??allDomains)+
      '<details><summary>Project requirements</summary>'+
      '<div data-specs>'+((m.specs||[]).map(specEditor).join(''))+'</div>'+
      '<button type="button" data-act="add-spec">Add requirement</button></details>'+
      '<label>Requirements<textarea aria-label="Requirements" maxlength="4000" data-notes rows="2">'+esc(m.requirements)+'</textarea></label>'+
      '<details><summary>Shared geometry · optional</summary><p>Apply length and area to material studies, wire length and heat loss. Saved results stay unchanged.</p>'+
      '<div class="pj-line">'+['length','area'].map(k=>'<label>'+(k==='length'?'Length (mm)':'Area (mm²)')+' <input data-param="'+k+'" aria-label="Shared '+k+'" inputmode="decimal" value="'+(m.shared[k]??'')+'"></label>').join('')+'</div></details>'+
      '<div class="pj-line"><button data-act="copy" class="primary">Create from current</button>'+
      (file?'<button data-act="save">Apply changes</button>':'')+'<span role="status"></span></div>'+
      '<div class="pj-line"><button data-act="pin">Pin current baseline</button>'+
      '<label>Compare with <select data-cmp><option value="">Choose a baseline…</option>'+
      list().map(([k,n])=>'<option value="'+esc(k)+'">'+esc(n)+'</option>').join('')+'</select></label>'+
      '<button data-act="unpin" hidden>Unpin</button></div>'+
      '<details data-trial><summary>Preview a design change</summary>'+
      '<p>Change one input and recheck the selected disciplines. Recorded runs are not rerun. Baseline and undo last until reload.</p>'+
      '<div class="pj-line"><label>Parameter <select data-trial-field>'+
      trialFields().map((r,i)=>'<option value="'+i+'">'+esc(r[4])+'</option>').join('')+'</select></label>'+
      '<span data-current></span><label>Proposed <input type="number" step="any" data-trial-value required></label>'+
      '<button data-act="preview">Preview</button><button data-act="apply-trial" class="primary" hidden>Apply preview</button>'+
      '<button data-act="undo-trial" hidden>Undo last change</button></div><p data-trial-msg aria-live="polite"></p><div data-diff></div></details>'+
      '<div data-cmpout></div>'+
      '<p>Creating a copy includes all seven design workspaces, CPU sheets, calculator inputs, the design sheet and custom grades. Imports open separately.</p><div data-exp-mount></div>';
    if(typeof EngAnalysis!=='undefined')EngAnalysis.mountProjectLibrary(host.querySelector('[data-exp-mount]'));
    const q=selector=>host.querySelector(selector);
    const status=msg=>q('[role=status]').textContent=msg;
    let dirty=!!pendingEdits;
    let specSequence=Math.max(m.specSequence||0,0,...(m.specs||[]).map(spec=>Number(spec.id.slice(4))));
    const readScope=()=>allDomains.filter(domain=>q('[data-scope="'+domain+'"]').checked);
    // Convert an engineering-unit entry (50MHz, 350uW, 90°) into the metric's
    // display unit. Plain numbers are already in that unit.
    const unitValue=(text,metric)=>{
      let t=String(text??'').trim();if(t==='')return NaN;
      const unit=metrics[metric][3];
      if(unit==='°'&&t.endsWith('°'))t=t.slice(0,-1);
      if(unit==='mm²')t=t.replace(/mm[²2]$/,'');
      if(typeof EngUnit==='undefined'||/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(t))return Number(t);
      try{
        const p=EngUnit.parse(t);
        if(p.dim==='multiplier')return p.value;
        const f=(EngUnit.table[String(unit).toLowerCase()]||[])[1];
        return f==null?p.value:p.value/f;
      }catch{return NaN}
    };
    const rawSpecs=()=>[...host.querySelectorAll('[data-spec-row]')].map(row=>{
      const field=key=>row.querySelector('[data-spec-field="'+key+'"]');
      return {id:row.dataset.specRow,label:field('label').value.trim(),metric:field('metric').value,
        op:field('op').value,target:field('target').value.trim(),tolerance:field('tolerance').value.trim(),
        method:field('method').value,_targetText:field('target').value,_toleranceText:field('tolerance').value};
    });
    const readSpecs=()=>validateSpecs(rawSpecs().map(row=>({...row,target:unitValue(row._targetText,row.metric),tolerance:unitValue(row._toleranceText,row.metric)})),
      ()=>{throw Error('Enter a finite target and a nonnegative tolerance for each requirement (plain numbers or units like 50MHz, 350uW).');});
    // Keep raw (possibly invalid) editor state so navigation never discards it.
    function stash(){
      pendingEdits={meta:{name:q('[data-name]').value,rev:q('[data-rev]').value},scope:readScope(),
        requirements:q('[data-notes]').value,specsRaw:rawSpecs().map(r=>({id:r.id,label:r.label,metric:r.metric,op:r.op,target:r._targetText,tolerance:r._toleranceText,method:r.method}))};
      dirty=true;
    }
    function redrawVerification(reset=false){
      clearPreview();
      stash();
      refreshComparison();
      const snapshot={...capture(),scope:readScope()};
      // Invalid rows stay visible as Invalid (and block any Pass verdict)
      // instead of silently dropping every requirement.
      const valid=[],invalid=[];
      for(const row of rawSpecs()){
        try{valid.push(...validateSpecs([{...row,target:unitValue(row._targetText,row.metric),tolerance:unitValue(row._toleranceText,row.metric)}],()=>{throw Error('invalid')}))}
        catch{
          const info=metrics[row.metric];
          invalid.push({tab:info?info[0]:'ic',task:info?info[1]:'ota',name:row.id+' · '+(row.label||'Invalid requirement'),
            calc:'Enter a finite target'+(row.op==='near'?' and nonnegative tolerance':''),target:'—'});
        }
      }
      snapshot.specs=valid;snapshot.invalidSpecs=invalid;
      status(invalid.length?'Invalid requirement - fix it before saving. Unapplied changes':'Unapplied changes');
      displayVerification(host.parentElement,snapshot,reset);
    }
    const syncAll=()=>{q('[data-all-scope]').checked=readScope().length===allDomains.length;};
    syncAll();
    host.oninput=e=>{
      if(e.target.matches('[data-open],[data-archive],[data-cmp]'))return;
      clearPreview();
      if(e.target.closest('[data-trial]')) return;
      q('[data-cmpout]').replaceChildren();
      stash();
      status('Unapplied changes');
    };
    host.onchange=e=>{
      if(e.target.matches('[data-all-scope]')){
        host.querySelectorAll('[data-scope]').forEach(input=>{input.checked=e.target.checked;});
      }
      if(e.target.matches('[data-scope],[data-all-scope]')){
        dirty=true;
        syncAll();
        redrawVerification();
      }
      const row=e.target.closest('[data-spec-row]');
      if(row){
        const field=key=>row.querySelector('[data-spec-field="'+key+'"]');
        const [, , ,unit,,pvt]=metrics[field('metric').value];
        field('method').options[1].disabled=!pvt;
        if(!pvt) field('method').value='estimate';
        row.querySelector('[data-tolerance]').hidden=field('op').value!=='near';
        row.querySelector('[data-spec-unit]').textContent=unit;
        redrawVerification();
      }
    };
    const read=(requireName=true)=>{
      const name=q('[data-name]').value.trim(),rev=q('[data-rev]').value.trim();
      if((requireName&&!name)||!rev) throw Error('Enter a name and revision.');
      const next={...capture(),name:name||m.name,rev,requirements:q('[data-notes]').value,shared:{},
        scope:readScope(),specs:readSpecs(),specSequence};
      for(const el of host.querySelectorAll('[data-param]')){
        if(!el.value.trim())continue;
        const n=Number(el.value);
        if(!isNum(n)||n<=0||n>1e9) throw Error('Use positive dimensions up to 10⁹.');
        next.shared[el.dataset.param]=n;
      }
      const t=next.data[TOOLS_KEY]||={};
      const {length,area}=next.shared;
      if(length)Object.assign(t,{wireL:String(length/1000),insD:String(length)});
      if(area)t.insA=String(area/1e6);
      return next;
    };
    const cmpSel=q('[data-cmp]'), field=q('[data-trial-field]'), input=q('[data-trial-value]');
    const message=q('[data-trial-msg]'), apply=q('[data-act="apply-trial"]');
    let trial=null;
    const snapshot=()=>dirty?read(false):capture();
    function refreshComparison(){
      try{
        const base=cmpSel.value==='pin'?pinned:cmpSel.value?JSON.parse(localStorage.getItem(cmpSel.value)):null;
        q('[data-cmpout]').innerHTML=base?compareRows(base,snapshot()):'';
      }catch(error){status(error.message);q('[data-cmpout]').replaceChildren();}
    }
    function showPin(){
      cmpSel.querySelector('[value="pin"]')?.remove();
      if(pinned) cmpSel.add(new Option('Pinned · '+pinned.name+' · '+pinned.rev,'pin',false,true),1);
      q('[data-act="unpin"]').hidden=!pinned;
      refreshComparison();
    }
    function clearPreview(){
      trial=null;apply.hidden=true;message.textContent='';
      q('[data-diff]').replaceChildren();
    }
    function selectField(){
      clearPreview();
      const [,storage,group,k,,min,max]=trialFields()[field.value];
      const design=capture().data[storage], value=(group?design[group]:design)[k];
      input.min=min;input.max=max;input.value=value;
      q('[data-current]').textContent='Current '+value;
      q('[data-act="undo-trial"]').hidden=!undo;
    }
    function preview(){
      clearPreview();
      const [tab,storage,group,k,label,min,max,integer]=trialFields()[field.value];
      if(!readScope().includes(tab)) throw Error('Include '+scopeLabels[tab]+' in verification scope first.');
      const base=snapshot(), proposed=structuredClone(base), before=base.data[storage], after=proposed.data[storage];
      const target=group?after[group]:after,value=input.valueAsNumber;
      if(!isNum(value)||value<min||value>max) throw Error('Enter a value from '+min+' to '+max+'.');
      if(integer&&!Number.isInteger(value)) throw Error('Use a whole number.');
      if(k==='taps'&&value%2===0) throw Error('Use an odd FIR tap count.');
      if(value===target[k]) throw Error('Enter a different value.');
      const from=target[k];
      target[k]=value;
      ({ic:icValidate,cpu:cpuValidateState,gpu:gpuValidateState,ana:anaValidate,dsp:dspValidate})[tab](structuredClone(after));
      q('[data-diff]').innerHTML=compareRows(base,proposed,true);
      trial={tab,storage,before,after,active:tab==='dsp'?dspActiveProjId:icActiveProjId,label:label+' · '+from+' → '+value};
      message.textContent=trial.label+' · preview only';
      apply.hidden=false;
    }
    host.addEventListener('recheck',()=>{
      clearPreview();
      if(dirty) redrawVerification(true);
      else {displayVerification(host.parentElement,capture(),true);refreshComparison();}
      host.parentElement.querySelector('[data-recheck]')?.focus();
    });
    cmpSel.onchange=refreshComparison;
    field.onchange=selectField;
    selectField();
    showPin();
    host.onclick=e=>{
      const act=e.target.dataset.act;
      try{
        if(act==='pin'){pinned=snapshot();showPin();return;}
        if(act==='unpin'){pinned=null;showPin();return;}
        if(act==='preview'){preview();return;}
        if(act==='apply-trial'||act==='undo-trial'){
          const reverse=act==='undo-trial', change=reverse?undo:trial;
          if(!change) return;
          saveTrial(change,reverse);
          selectField();
          message.textContent=(reverse?'Undone · ':'Applied · ')+change.label;
          displayVerification(host.parentElement,snapshot());
          refreshComparison();
          return;
        }
        if(act==='add-spec'){
          if(host.querySelectorAll('[data-spec-row]').length>=100) throw Error('A project supports up to 100 requirements.');
          const active=readScope();
          const metric=Object.keys(metrics).find(key=>active.includes(metrics[key][0]))||'otaGain';
          q('[data-specs]').insertAdjacentHTML('beforeend',specEditor({
            id:'REQ-'+(++specSequence),label:'',metric,op:'min',target:null,tolerance:0,method:'estimate'
          }));
          dirty=true;
          redrawVerification();
          q('[data-specs] [data-spec-row]:last-child [data-spec-field="metric"]').focus();
          return;
        }
        if(act==='remove-spec'){
          e.target.closest('[data-spec-row]').remove();
          dirty=true;
          q('[data-act="add-spec"]').focus();
          redrawVerification();
          return;
        }
        if(act==='open')activate(q('[data-open]').value);
        if(act==='copy'){const next=read();pendingEdits=null;create(next)}
        if(act==='save'){
          const next=read();pendingEdits=null;
          put(next);
          clearTimeout(toolsSaveTimer);
          window.removeEventListener('pagehide',saveToolsState);
          activate(key);
        }
        if(act==='export') downloadText('workbench-project.json',JSON.stringify(dirty?read(false):capture(),null,2),'application/json');
        if(act==='report') downloadText('design-review.html',buildReport(dirty?read(false):capture()),'text/html');
        if(act==='import') q('[data-archive]').click();
      }catch(err){if(e.target.closest('[data-trial]'))message.textContent=err.message;else status(err.message)}
    };
    q('[data-archive]').onchange=async e=>{
      const input=e.target,upload=input.files[0];
      if(!upload)return;
      try{create(parse(await upload.text()))}catch(err){status(err.message)}
      input.value='';
    };
    if(pendingEdits) redrawVerification();
    else displayVerification(host.parentElement);
  }
  const verifyRows=()=>{const {checks,specs}=verify(capture());return [...specs,...checks]};
  return {getItem,setItem,setItems,display,displayVerification,verifyRows,meta,parse,capture,report:buildReport,active:()=>!!key};
})();
