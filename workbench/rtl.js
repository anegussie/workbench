// Active design, generated files and immutable verification snapshots.
const RtlStudio=(()=>{
  const key='pt.cpu.rtl.1',historyKey=key+'.runs';
  const sources={reference:'Reference core',schematic:'Schematic CPU',draft:'Working copy'};
  const casesKey=key+'.programs';
  let cases=[],mode='reference',draft,history=[],runs=[],busy=false,redraw,chosen=0,view='tests';
  const synthKey=key+'.synth';
  let synth=null,synthBusy=false,libs=null,libErr='',synthSdc='',synthPath=0,synthLib='',synthTiming=true,synthHistory=[],synthRev=-1,sweepBusy=false,sweepDim='adder';
  const formalKey=key+'.formal';
  let formal=null,formalBusy=false,formalDepth=6,formalHistory=[],formalPerProp=false;
  let fsm=null,fsmBusy=false;
  let signoff=null,signoffBusy=false;
  let snaps=null,snapDiff=null,snapA='',snapB='',revDiff='',revDiffSha='';
  try{formalHistory=JSON.parse(projectFiles.getItem(formalKey))||[];}catch{}
  try{synthHistory=JSON.parse(projectFiles.getItem(synthKey))||[];}catch{}
  try{
    cases=JSON.parse(projectFiles.getItem(casesKey))||[];
    draft=JSON.parse(projectFiles.getItem(key));
    history=JSON.parse(projectFiles.getItem(historyKey))||[];
  }catch{}
  // The local tools each action needs (workbench/bridge.js dims the button while one is missing).
  const needs={Verify:'iverilog',Suite:'iverilog',SignoffRun:'iverilog',Retry:'iverilog',RunSynth:'yosys sta',RunDse:'yosys sta',RunFormal:'yosys',RunFsm:'bridge',RevDiff:'bridge',ReviewExp:'bridge'};
  const btn=(id,label)=>'<button id="rt'+id+'"'+(needs[id]?' data-needs="'+needs[id]+'"':'')+'>'+label+'</button>';
  const down=e=>e instanceof TypeError?WbBridge.offline():e.message;
  const el=id=>ui('rt'+id);
  const on=(id,f)=>{if(el(id))el(id).onclick=f;};
  const generate=(s,id)=>id==='schematic'?CpuDraw.rtl(s):cpuExportCode(s,'sv_core');
  const options=(o,val)=>Object.entries(o).map(([k,v])=>icOption(k,v,val)).join('');
  const fileName=k=>k==='bench'?'bench.sv':'design.sv';
  async function verify(sv,tb){
    const r=await fetch('http://127.0.0.1:8765/verify-sv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv,tb,activity:true})});
    const data=await r.json();
    if(!r.ok||!data.stages)throw Error(data.error||'Update the local bridge');
    return data;
  }
  function highlight(src){
    const re=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\])*"|\b(?:module|endmodule|function|endfunction|input|output|wire|reg|logic|always(?:_ff|_comb)?|posedge|negedge|begin|end|assign|integer|generate|endgenerate|genvar|initial|if|else|casez?|endcase|default|localparam|parameter|for|assert)\b|\b\d+(?:'[bhd][0-9a-fA-F_?xz]+)?/g;
    let i=0,out='';
    for(const m of src.matchAll(re)){
      const token=m[0],k=token[0]==='/'?'comment':/^\w/.test(token)&&!/^\d/.test(token)?'kw':'lit';
      out+=esc(src.slice(i,m.index))+'<span class="rt-'+k+'">'+esc(token)+'</span>';
      i=m.index+token.length;
    }
    return out+esc(src.slice(i))+'\n';
  }
  // Align nearby unchanged lines without building an unbounded diff matrix.
  function changes(base,text){
    const a=base.split('\n'),b=text.split('\n'),out=[];
    let i=0,j=0;
    const line=(k,n,v)=>out.push('<span class="rt-'+k+'">'+(k==='add'?'+':'−')+String(n).padStart(5)+'  '+esc(v)+'</span>');
    while(i<a.length||j<b.length){
      if(a[i]===b[j]){i++;j++;continue;}
      const left=a.indexOf(b[j],i),right=b.indexOf(a[i],j);
      if(i<a.length&&(j===b.length||right<0||left>=0&&left-i<=right-j))line('del',i+1,a[i++]);
      else line('add',j+1,b[j++]);
    }
    return out.join('\n')||'No changed lines';
  }
  function diagnostics(stages){
    const rows=[];
    for(const stage of Object.values(stages)){
      for(const line of (stage.log||'').split('\n')){
        const m=line.match(/(?:^|[\s/])(design|bench)\.sv:(\d+)(?::(\d+))?/);
        if(m)rows.push({file:m[1],line:+m[2],col:+m[3]||1,text:line,tool:stage.tool});
      }
    }
    return rows;
  }
  function trace(log){
    return log.split('\n').filter(x=>x.startsWith('WBTRACE ')).map(line=>{
      const [,c,...bus]=line.trim().split(/\s+/);
      return {cycle:+c,bus};
    });
  }
  function replay(row){
    const frames=row.frames,slider=el('Step');
    function show(){
      const {cycle,bus}=frames[+slider.value],ref=row.audit[cycle-1];
      const names=['Commit valid','Commit PC','Destination','Write data','Trap','Store','Address','Store data','Byte enables'];
      el('Signals').innerHTML='<b>C'+cycle+' · '+esc(ref?.op||'bubble')+'</b>'+
        '<table><thead><tr><th>Bus</th><th>Expected</th><th>RTL</th></tr></thead><tbody>'+
        names.map((n,i)=>{
          const v=ref?.values[i],actual=bus[i]||'?',bad=v!=null&&(!/^[\da-f]+$/i.test(actual)||(v>>>0)!==parseInt(actual,16));
          return '<tr class="'+(bad?'rt-del':'')+'"><td>'+n+'</td><td>'+(v==null?'—':(v>>>0).toString(16))+'</td><td>'+esc(actual)+'</td></tr>';
        }).join('')+'</tbody></table>';
      el('Earlier').disabled=+slider.value===0;
      el('Later').disabled=+slider.value===frames.length-1;
    }
    slider.oninput=show;
    on('Earlier',()=>{slider.stepDown();show();});
    on('Later',()=>{slider.stepUp();show();});
    show();
  }
  function summarize(row){
    const {lint,simulation:sim}=row.stages;
    if(sim?.status==='fail'||lint?.status==='fail')return 'fail';
    if(sim?.status!=='pass')return 'skipped';
    return 'pass';
  }
  async function check(row){
    try{
      row.data=await verify(row.sv,row.tb);
      row.activityId=row.data.stages?.simulation?.activityId||null;
      row.activity=row.data.stages?.simulation?.activity||null;
      row.stages=row.data.stages;
      row.frames=trace(row.stages.simulation?.log||'');
      row.status=summarize(row);
      const log=row.stages.simulation?.log||'';
      if(row.status==='fail')row.error=log.match(/^FATAL:.*$/m)?.[0]||'See Problems and stage logs';
      if(row.status==='skipped')row.error='Icarus Verilog or vvp unavailable';
      if(row.status==='pass'&&row.frames.at(-1)?.cycle!==row.audit.length){
        row.status='fail';row.error='Incomplete RTL trace';
      }
    }catch(e){
      row.status='skipped';row.error=down(e);
    }
    const prev=row.data?.benchSha256&&history.find(p=>p.mode===row.mode&&p.bench===row.data.benchSha256&&p.status==='pass');
    row.baseline=prev?.rtl;
    row.before=prev?.status;
    const simStage=row.data?.stages?.simulation;
    if(simStage?.traceId){
      try{
        const id=simStage.traceId,total=simStage.traceFrames||0,frames=[];
        for(let from=0;from<total&&frames.length<50000;from+=1000){
          const page=await(await fetch('http://127.0.0.1:8765/trace?id='+encodeURIComponent(id)+'&from='+from+'&to='+(from+1000))).json();
          if(!page.frames?.length)break;
          frames.push(...page.frames);
        }
        if(frames.length)row.frames=frames;
        row.traceTotal=total;
      }catch{}
    }
    // src and lint let the CPU review find the runs of exactly this RTL.
    history.unshift({name:row.name,mode:row.mode,status:row.status,time:new Date().toISOString(),src:icHash(row.sv),lint:row.stages?.lint?.status||null,
      rtl:row.data?.rtlSha256,bench:row.data?.benchSha256});
    history.length=Math.min(history.length,30);
    try{projectFiles.setItem(historyKey,JSON.stringify(history));}catch{row.warning='History is session only';}
  }
  const directedTemplates={
    branch:{name:'Directed: branch taken',asm:'ADDI x1,x0,1\nBEQ x1,x1,taken\nADDI x2,x0,99\nEBREAK\ntaken: ADDI x2,x0,42\nSW x2,0(x0)\nEBREAK'},
    loaduse:{name:'Directed: load-use hazard',asm:'.mem 512 00000007\nADDI x1,x0,512\nLW x2,0(x1)\nADD x3,x2,x2\nSW x3,4(x1)\nEBREAK'},
    stores:{name:'Directed: SB/SH/SW sizes',asm:'ADDI x1,x0,512\nADDI x2,x0,-1\nSB x2,0(x1)\nSH x2,2(x1)\nSW x2,4(x1)\nEBREAK'},
    operands:{name:'Directed: negative and max operands',asm:'ADDI x1,x0,-1\nADD x2,x1,x1\nSW x2,0(x0)\nEBREAK'}
  };
  function coverage(items,s){
    const passed=items.filter(r=>r.status==='pass'),ops=new Set();
    let cycles=0,stores=0,traps=0,brTaken=0,brNot=0,stallN=0,flushN=0,misaligned=0;
    const operand={zero:0,negative:0,max:0},mem={SB:0,SH:0,SW:0},exc={ILLEGAL:0,ECALL:0,EBREAK:0,'Data alignment':0,'Data range':0};
    const branchOps=new Set(['BEQ','BNE','BLT','BGE','BLTU','BGEU']);
    const trapNames=['','ILLEGAL','ECALL','EBREAK','','Data alignment','Data range'];
    for(const row of passed){
      let pendingBranch=null;
      for(const x of row.audit){
        if(x.op)ops.add(x.op);
        cycles++;stores+=x.values[5];if(x.values[4])traps++;
        if(x.stall)stallN++;if(x.flush)flushN++;
        const v=x.values[3];
        if(v!=null){if(v===0)operand.zero++;if(v>>>31)operand.negative++;if(v===0xffffffff)operand.max++;}
        if(x.values[5]){const bits=String(x.values[8]>>>0).split('1').length-1;mem[bits<=1?'SB':bits===2?'SH':'SW']++;}
        if(trapNames[x.values[4]]){exc[trapNames[x.values[4]]]++;if(x.values[4]===5)misaligned++;}
        if(pendingBranch!=null&&x.values[1]!=null){(x.values[1]!==pendingBranch?brTaken++:brNot++);pendingBranch=null;}
        if(x.op&&branchOps.has(x.op)&&x.values[1]!=null)pendingBranch=x.values[1]+4;
      }
    }
    const list=cpuInstructions(items[0]?.isa||s.isa).map(x=>x.op);
    const missing=list.filter(k=>!ops.has(k));
    const cats=[
      ['Branch taken',brTaken,'branch'],['Branch not taken',brNot,null],
      ['Load-use / structural stalls',stallN,'loaduse'],['Flushes (redirect recovery)',flushN,'branch'],
      ['Operand zero',operand.zero,null],['Operand negative',operand.negative,'operands'],['Operand max (2^32-1)',operand.max,'operands'],
      ['Store SB',mem.SB,'stores'],['Store SH',mem.SH,'stores'],['Store SW',mem.SW,'stores'],
      ['Misaligned data access (trap)',misaligned,null],
      ['Illegal instruction trap',exc.ILLEGAL,null],['ECALL trap',exc.ECALL,null],['EBREAK trap',exc.EBREAK,null]
    ];
    const catRows=cats.map(([label,n,tpl])=>'<tr><td>'+esc(label)+'</td><td>'+n+'</td><td>'+(n?'<span class="rt-pass">covered</span>':tpl?'<button data-directed="'+tpl+'">Create directed test</button>':'<span class="rt-fail">uncovered</span>')+'</td></tr>').join('');
    const allTpl=[...new Set(cats.filter(c=>!c[1]&&c[2]).map(c=>c[2]))];
    return '<h4>Instruction coverage · '+(list.length-missing.length)+' / '+list.length+'</h4>'+
      '<progress value="'+(list.length-missing.length)+'" max="'+list.length+'"></progress>'+
      '<p>Golden traces for passing simulations · '+cycles+' cycles · '+stores+' stores · '+traps+' traps</p>'+
      '<p>Missing · '+esc(missing.join(' ')||'None')+'</p>'+
      '<h4>Functional coverage</h4><div class="scroll-x"><table class="pb-table"><thead><tr><th>Category</th><th>Count</th><th>Status</th></tr></thead><tbody>'+catRows+'</tbody></table></div>'+
      (allTpl.length?'<p><button data-directed-all="'+esc(allTpl.join(','))+'">Create tests for all uncovered categories ('+allTpl.length+')</button></p>':'')+
      '<p><small>Stalls/flushes are recorded per cycle in the golden trace. Misalignment counts trap 5 (Data alignment).</small></p>'+
      '<h4>Runtime assertions</h4><p>x0 stays zero · aligned instruction address · no retirement on trap</p>'+
      '<p>'+cycles+' passing samples per assertion. Formal proof is separate.</p>'+
      items.filter(r=>r.error?.includes('Assertion ')).map(r=>'<p class="rt-fail">'+esc(r.name+' · '+r.error)+'</p>').join('');
  }
  function open(body,s,files){
    const tests={current:'Current program',...Object.fromEntries(Object.entries(cpuSimPrograms).map(([k,v])=>[k,v.name]))};
    for(const c of cases)tests[c.id]=c.name;
    let file=s.exportFmt||'sv_core',snapshot=null,sv='',error='',compare=false;
    body.innerHTML='<section id="rtStudio" class="ic-box"><div class="ic-actions rt-top">'+
      '<select id="rtSource" aria-label="Active RTL source">'+options(sources,mode)+'</select>'+
      btn('Edit','Create working copy')+btn('Diff','Compare')+
      '<small id="rtState"></small><span class="rt-run">'+btn('Verify','Verify SV')+
      '<details class="menu"><summary aria-label="More runs" title="More runs"><span aria-hidden="true">▾</span></summary><div>'+
      btn('Suite','Run suite')+'<small>Each program ticked under Tests, in Icarus and Verilator</small>'+
      btn('SignoffRun',signoffBusy?'Signing off…':'Signoff run')+'<small>Tests, synthesis with timing and bounded formal in one pass</small></div></details></span></div>'+
      '<div class="rt-split"><div class="rt-code"><div class="ic-actions">'+
      '<select id="cpuExpFmt" aria-label="CPU export format">'+options(files,file)+'</select>'+
      '<button id="cpuExpCopy">Copy</button><button id="cpuExpDl">Download</button>'+btn('Return','Back to active file')+'</div>'+
      '<div class="rt-editor"><pre id="rtLines" aria-hidden="true"></pre><pre id="rtInk" aria-hidden="true"></pre>'+
      '<textarea id="cpuExpOut" wrap="off" spellcheck="false" autocorrect="off" autocapitalize="off" aria-label="RTL source"></textarea></div>'+
      '<pre id="rtCompare" hidden></pre><div class="rt-foot"><small id="rtPosition"></small><output id="cpuExpError" role="alert"></output></div></div>'+
      '<aside><div class="ic-actions rt-tabs">'+Object.entries({tests:'Tests',issues:'Problems',coverage:'Coverage',history:'History',synth:'Synthesis',formal:'Formal',fsm:'FSM'}).map(([k,v])=>btn(k,v)).join('')+'</div>'+
      '<div id="rtPanel"></div></aside></div>'+
      '<details><summary>Local tools &amp; export commands</summary><p>Verify SV runs the active RTL and current program. Run suite checks selected programs against that same RTL. Start the local bridge with <code>node scripts/wb-bridge.cjs</code>. Only simulate trusted code.</p>'+
      '<pre class="scroll-x">iverilog -g2012 -o cpu.vvp rv32i_core.sv tb_rv32i.sv &amp;&amp; vvp cpu.vvp</pre>'+
      '<p>Reference core only · save program.s and run from the repository.</p><pre class="scroll-x" id="cpuCmd"></pre></details></section>';
    const ed=ui('cpuExpOut'),fmt=ui('cpuExpFmt'),source=el('Source'),panel=el('Panel'),warn=ui('cpuExpError');
    const copy=ui('cpuExpCopy'),dl=ui('cpuExpDl');
    const selected=new Set(Object.keys(tests).filter(k=>k!=='dot'||s.isa==='RV32IM'));
    function saveCases(){
      try{projectFiles.setItem(casesKey,JSON.stringify(cases));}
      catch{warn.textContent='Test changes are session only';}
      render();
    }
    function sync(){
      el('Ink').scrollTop=el('Lines').scrollTop=ed.scrollTop;
      el('Ink').scrollLeft=ed.scrollLeft;
    }
    function position(){
      const lines=ed.value.slice(0,ed.selectionStart).split('\n');
      el('Position').textContent='Ln '+lines.length+' · Col '+(lines.at(-1).length+1)+(ed.readOnly?' · Read only':' · Editing');
    }
    function paint(){
      const text=ed.value;
      el('Ink').innerHTML=highlight(text);
      el('Lines').textContent=Array.from({length:text.split('\n').length},(_,i)=>i+1).join('\n')+'\n';
      sync();position();
    }
    ed.onscroll=sync;ed.onkeyup=ed.onclick=ed.onselect=position;
    function saveDraft(){
      try{projectFiles.setItem(key,JSON.stringify(draft));warn.textContent='';}
      catch{warn.textContent='Working copy in memory only · download to save';}
    }
    function load(){
      error='';
      try{
        sv=mode==='draft'?draft.text:generate(s,mode);
      }catch(e){error=e.message;sv='';}
      source.value=mode;
      source.querySelector('[value="draft"]').disabled=!draft;
      el('Edit').hidden=mode==='draft';
      el('Edit').disabled=!!error;
      el('Diff').hidden=mode!=='draft';
      let label=s.isa+' · '+s.stages+' stage';
      if(mode==='draft'){
        label+=' · from '+sources[draft.origin];
        try{if(draft.base!==generate(s,draft.origin))label+=' · generator changed';}
        catch{label+=' · generator unavailable';}
      }
      el('State').textContent=label;
      showFile();
      render();
    }
    function showFile(){
      fmt.value=file;
      fmt.disabled=!!snapshot;
      el('Return').hidden=!snapshot;
      hideBusy();
      ed.readOnly=!!snapshot||mode!=='draft'||file!=='sv_core';
      const name=snapshot?fileName(snapshot.kind):files[file];
      warn.textContent='';
      let text='';
      try{
        if(snapshot)text=snapshot.kind==='bench'?snapshot.row.tb:snapshot.row.sv;
        else if(file==='sv_core'){if(error)throw Error(error);text=sv;}
        else if(file==='sv_tb')text=cpuBench(s,cpuSource(s),[]);
        else text=cpuExportCode(s,file);
      }catch(e){warn.textContent=e.message;}
      if(snapshot)warn.textContent='Recorded '+name+' · '+snapshot.row.name;
      ed.value=text;ed.scrollTop=ed.scrollLeft=0;paint();
      el('Compare').hidden=!compare||file!=='sv_core'||!!snapshot;
      if(!el('Compare').hidden)el('Compare').innerHTML=changes(draft.base,sv);
      el('Diff').textContent=compare?'Hide changes':'Compare';
      copy.disabled=dl.disabled=!text;
      dl.textContent='Download '+name;
      dl.onclick=()=>downloadText(name,ed.value,'text/plain');
      copy.textContent='Copy';
      copy.onclick=async()=>{
        try{await navigator.clipboard.writeText(ed.value);copy.textContent='Copied';}
        catch{ed.select();copy.textContent='Select & copy';}
      };
    }
    ed.oninput=()=>{
      if(ed.readOnly)return;
      draft.text=sv=ed.value;
      paint();saveDraft();
      if(compare)el('Compare').innerHTML=changes(draft.base,sv);
      copy.disabled=dl.disabled=!sv;
      render();
    };
    ed.onkeydown=e=>{
      if(e.key==='Tab'&&!ed.readOnly&&!e.shiftKey){
        e.preventDefault();ed.setRangeText('  ',ed.selectionStart,ed.selectionEnd,'end');ed.oninput();
      }
      if((e.metaKey||e.ctrlKey)&&e.key==='Enter'){e.preventDefault();el('Verify').click();}
    };
    fmt.onchange=()=>{file=s.exportFmt=fmt.value;showFile();};
    source.onchange=()=>{
      mode=source.value;file=s.exportFmt='sv_core';snapshot=null;compare=false;load();
    };
    on('Edit',()=>{
      if(draft&&draft.text!==sv&&!confirm('Replace your saved working copy with this generated RTL?'))return;
      draft={origin:mode,base:sv,text:sv};
      mode='draft';file=s.exportFmt='sv_core';snapshot=null;load();saveDraft();ed.focus();
    });
    on('Diff',()=>{compare=!compare;file='sv_core';snapshot=null;showFile();});
    on('Return',()=>{snapshot=null;showFile();});
    function locate(row,p){
      const isLive=p.file==='design'&&sv===row.sv;
      snapshot=isLive?null:{kind:p.file,row};
      if(isLive)file='sv_core';
      showFile();
      const lines=ed.value.split('\n'),line=Math.min(lines.length,Math.max(1,p.line))-1;
      const start=lines.slice(0,line).reduce((n,l)=>n+l.length+1,0);
      ed.focus();ed.setSelectionRange(start+Math.min(lines[line].length,p.col-1),start+lines[line].length);
      ed.scrollTop=Math.max(0,line*20-ed.clientHeight/3);sync();position();
    }
    function hideBusy(){
      el('Verify').disabled=el('Suite').disabled=busy||!sv.trim()||!!snapshot;
      el('Suite').textContent=busy?'Checking…':'Run suite';
    }
    function render(){
      if(!body.isConnected)return;
      hideBusy();
      const row=runs[chosen],issues=runs.flatMap((r,i)=>diagnostics(r.stages).map(p=>({...p,i})));
      el('issues').textContent='Problems · '+issues.length;
      for(const id of ['tests','issues','coverage','history','synth','formal','fsm'])el(id).setAttribute('aria-pressed',id===view);
      const bar=el(view).parentNode,tab=el(view);
      if(tab.offsetLeft<bar.scrollLeft||tab.offsetLeft+tab.offsetWidth>bar.scrollLeft+bar.clientWidth)bar.scrollLeft=tab.offsetLeft-bar.offsetLeft-(bar.clientWidth-tab.offsetWidth)/2;
      const stale=row&&(sv!==row.sv||mode!==row.mode||row.config!==config(s));
      let out=stale?'<p class="rt-del">Stale · source or configuration changed</p>':'';
      if(signoff){
        const det=d=>d.error?esc(d.error):d.cells!=null?('cells '+d.cells+(d.wns!=null?' · WNS '+Number(d.wns).toFixed(2)+' ns':'')+(d.fmaxMhz!=null?' · Fmax '+Number(d.fmaxMhz).toFixed(1)+' MHz':'')):
          d.passed!=null?('depth '+d.depth+' · '+d.passed+'/'+d.total+' properties pass'):d.simulation?('lint '+d.lint+' · sim '+d.simulation+(d.simCached?' · cached':'')+' · frames '+(d.traceFrames||0)):'';
        out+='<h4>Signoff run · '+(signoff.ok?'<span class="rt-pass">PASS</span>':'<span class="rt-fail">FAIL</span>')+'</h4>'+
          rawTable(['Stage','Status','Detail'],(signoff.stages||[]).map(s2=>[esc(s2.label),s2.status==='pass'?'<span class="rt-pass">PASS</span>':s2.status==='fail'?'<span class="rt-fail">FAIL</span>':'SKIPPED',det(s2.detail||{})]))+
          '<div class="ic-actions">'+btn('SignoffEvidence','Signoff evidence JSON')+'</div>';
      }
      if(view==='tests'){
        out+='<div class="rt-checks">'+Object.entries(tests).map(([k,name])=>'<div><label><input type="checkbox" value="'+esc(k)+'" '+(selected.has(k)?'checked':'')+'> '+esc(name)+'</label>'+
          (k.startsWith('case-')?'<button data-remove="'+esc(k)+'" aria-label="Remove test">×</button>':'')+'</div>').join('')+'</div>'+
          btn('Add','Save current program as test')+'<br>'+
          '<small>Requires local wb-bridge · Icarus simulation and Verilator lint</small>';
        if(row){
          out+='<h4>'+esc(sources[row.mode])+' · '+runs.filter(r=>r.status==='pass').length+' / '+runs.length+' passed</h4>'+
            runs.map((r,i)=>'<button class="rt-row" data-test="'+i+'" aria-pressed="'+(chosen===i)+'"><span>'+esc(r.name)+'</span><b class="rt-'+r.status+'">'+(r.before&&r.before!==r.status?esc(r.before)+' → ':'')+r.status.toUpperCase()+'</b></button>').join('')+
            '<div class="ic-actions">'+(row.frames.length?btn('Replay','Replay C'+row.frames.at(-1).cycle):'')+(row.tb?btn('Retry','Rerun snapshot'):'')+btn('Evidence','Evidence')+'</div>'+
            '<div id="rtTrace"></div><p role="status">'+esc(row.error||row.warning||'')+'</p>'+
            (row.baseline?'<small>Previous pass · RTL '+esc(row.baseline.slice(0,12))+'</small>':'')+
            Object.entries(row.stages).map(([k,v])=>'<details><summary>'+esc(k+' · '+v.status.toUpperCase()+' · '+v.tool+(v.cached?' · cached':''))+'</summary><pre>'+esc((v.log||'Tool unavailable').replace(/^WBTRACE .*\n?/gm,''))+'</pre></details>').join('');
        }
      }else if(view==='issues'){
        out+=issues.map((p,i)=>'<button class="rt-issue" data-issue="'+i+'"><small>'+esc(runs[p.i].name+' · '+p.tool)+'</small><br>'+esc(p.text)+'</button>').join('')||'<p>No source diagnostics recorded.</p>';
      }else if(view==='fsm')out+=fsmPanel();
      else if(view==='formal')out+=formalPanel();
      else if(view==='synth')out+=synthPanel();
      else if(view==='coverage')out+=coverage(runs,s);
      else{
        out+=history.map(h=>'<p><b>'+esc(h.status.toUpperCase()+' · '+h.name)+'</b><br>'+esc(sources[h.mode]+' · '+new Date(h.time).toLocaleString())+'<br><small>RTL '+esc(h.rtl?.slice(0,12)||'—')+' · TB '+esc(h.bench?.slice(0,12)||'—')+'</small></p>').join('')||'<p>No checks yet.</p>';
        if(snaps&&snaps.length){
          const dfltA=snaps[1]?.id||snaps[0].id,dfltB=snaps[0].id;
          const opts=sel=>snaps.map(s2=>'<option value="'+esc(s2.id)+'"'+((sel||dfltB)===s2.id?' selected':'')+'>'+esc(new Date(s2.time).toLocaleString())+' · '+(s2.ok?'PASS':'FAIL')+' · '+s2.stages+' stages</option>').join('');
          out+='<h4>Baseline diff</h4><div class="ic-actions"><label>Baseline A<select id="rtSnapA">'+opts(snapA||dfltA)+'</select></label><label>Current B<select id="rtSnapB">'+opts(snapB||dfltB)+'</select></label>'+btn('DiffSnaps','Compare snapshots')+'</div>';
          if(snapDiff)out+=rawTable(['Program / stage','A','B','Frames Δ'],snapDiff.rows.map(r=>[esc(r.label),esc(r.aStatus),esc(r.bStatus),r.frameDelta==null?'—':(r.frameDelta>0?'+':'')+r.frameDelta]))+
            '<p><small>'+snapDiff.regressions+' regressions · '+snapDiff.improvements+' improvements</small></p>';
        }else out+='<h4>Baseline diff</h4><p><small>'+(snaps?'No signoff snapshots yet - run Signoff run first.':'Loading snapshots from bridge…')+'</small></p>';
      }
      panel.innerHTML=out;
      if(view==='synth')bindSynth();
      if(view==='formal')bindFormal();
      if(view==='fsm')bindFsm();
      on('SignoffEvidence',()=>downloadText('signoff.json',JSON.stringify(signoff),'application/json'));
      if(view==='history'&&!snaps){
        snaps=[];
        fetch('http://127.0.0.1:8765/snapshots').then(r=>r.json()).then(d=>{snaps=d.snapshots||[];render();}).catch(()=>render());
      }
      on('DiffSnaps',async()=>{
        const a=ui('rtSnapA')?.value,b=ui('rtSnapB')?.value;
        if(!a||!b)return;
        snapA=a;snapB=b;
        try{
          const r=await fetch('http://127.0.0.1:8765/diff-snapshots',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({a,b})});
          snapDiff=await r.json();
          if(!r.ok)snapDiff=null;
        }catch{snapDiff=null;}
        render();
      });
      panel.querySelectorAll('[data-directed-all]').forEach(b=>b.onclick=()=>{
        for(const k of b.dataset.directedAll.split(',')){
          const tpl=directedTemplates[k];if(!tpl||cases.some(c=>c.name===tpl.name))continue;
          const id='case-'+Date.now()+'-'+k;
          cases.push({id,name:tpl.name,asm:tpl.asm,isa:s.isa});
          tests[id]=tpl.name;selected.add(id);
        }
        view='tests';saveCases();
      });
      panel.querySelectorAll('[data-directed]').forEach(b=>b.onclick=()=>{
        const tpl=directedTemplates[b.dataset.directed];if(!tpl)return;
        const id='case-'+Date.now();
        cases.push({id,name:tpl.name,asm:tpl.asm,isa:s.isa});
        tests[id]=tpl.name;selected.add(id);view='tests';saveCases();
      });
      on('Add',()=>{
        const name=prompt('Test name')?.trim();
        if(!name)return;
        const id='case-'+Date.now();
        cases.push({id,name,asm:cpuSource(s),isa:s.isa});
        tests[id]=name;selected.add(id);saveCases();
      });
      panel.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>{
        const id=b.dataset.remove;
        if(!confirm('Remove '+tests[id]+'?'))return;
        cases=cases.filter(c=>c.id!==id);delete tests[id];selected.delete(id);saveCases();
      });
      panel.querySelectorAll('input[type=checkbox]').forEach(b=>b.onchange=()=>{if(b.checked)selected.add(b.value);else selected.delete(b.value);});
      panel.querySelectorAll('[data-test]').forEach(b=>b.onclick=()=>{chosen=+b.dataset.test;render();});
      panel.querySelectorAll('[data-issue]').forEach(b=>b.onclick=()=>{
        const p=issues[+b.dataset.issue];locate(runs[p.i],p);hideBusy();
      });
      on('Replay',()=>{
        const last=row.frames.length-1;
        el('Trace').innerHTML='<p>Recorded RTL · hex · last '+(last+1)+' cycles'+(row.traceTotal>frames.length?' · loaded '+frames.length+' of '+row.traceTotal+' frames':'')+'</p><div class="ic-actions">'+btn('Earlier','◀')+
          '<input id="rtStep" type="range" aria-label="Recorded RTL cycle" min="0" max="'+last+'" value="'+last+'">'+btn('Later','▶')+'</div><div id="rtSignals"></div>';
        replay(row);el('Trace').scrollIntoView({block:'nearest'});
      });
      on('Retry',()=>run([row]));
      on('Evidence',()=>downloadText('rtl-results.json',JSON.stringify(runs),'application/json'));
    }
    const num=v=>v==null?'—':(+v).toPrecision(4).replace(/\.0+$|\.(\d*?)0+$/,'$1');
    const delta=(a,b)=>a==null||b==null||!b?'—':((a-b)/Math.abs(b)*100).toFixed(1)+'%';
    const rawTable=(head,rows)=>'<div class="scroll-x"><table class="pb-table"><thead><tr>'+head.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
    function loadLibs(){
      if(libs)return;
      fetch('http://127.0.0.1:8765/health').then(r=>r.json()).then(h=>{libs=h;render();}).catch(()=>{libErr=WbBridge.offline();render();});
    }
    function defaultSdc(){
      try{return cpuExportCode(s,'sdc');}catch(e){return 'create_clock -name clk -period '+(1000/Math.max(1,s.targetMhz)).toFixed(2)+' [get_ports clk]\n';}
    }
    function synthPanel(){
      if(!synthSdc)synthSdc=defaultSdc();
      const periodNs=1000/Math.max(1,s.targetMhz);
      let out='<h4>Synthesis &amp; static timing · Yosys + OpenSTA via local bridge</h4>';
      if(libErr)out+='<p class="rt-fail">'+esc(libErr)+'</p>';
      const tools=libs?('Yosys '+(libs.yosys?'available':'missing')+' · OpenSTA '+(libs.sta?'available':'missing')):'Bridge status unknown';
      out+='<p><small>'+esc(tools)+' · Active source: '+esc(sources[mode])+' · Clock '+(1000/periodNs).toFixed(0)+' MHz ('+periodNs.toFixed(2)+' ns)</small></p>';
      out+='<div class="ic-grid"><label>Library<select id="rtLib"><option value="">Generic (no mapping)</option>'+(libs?.libraries||[]).map(l=>'<option value="'+esc(l.id)+'"'+(synthLib===l.id?' selected':'')+'>'+esc(l.name)+(l.demo?' (synthetic delays, workflow only)':'')+'</option>').join('')+'</select></label>'+
        '<label>Paths reported<input id="rtPaths" type="number" min="1" max="50" value="'+synthPathCount+'"></label></div>'+
        '<label style="display:inline-flex;gap:6px"><input id="rtTiming" type="checkbox"'+(synthTiming?' checked':'')+'> Run OpenSTA timing</label>'+
        (()=>{const a=[...runs].reverse().find(r=>r.activityId);return '<label style="display:inline-flex;gap:6px"><input id="rtActivity" type="checkbox"'+(a?' checked':'')+(a?'':' disabled')+'> Use VCD activity from last simulation</label>'+(a?'<small>VCD · '+esc(a.activity?.transitions??'—')+' transitions · '+esc(a.activity?.signals??'—')+' signals</small>':'<small>No VCD captured yet - run Verify (activity is captured automatically)</small>');})()+

        '<details'+(synthTiming?' open':'')+'><summary>SDC constraints</summary><textarea id="rtSdc" rows="7" spellcheck="false" aria-label="SDC constraints" style="width:100%">'+esc(synthSdc)+'</textarea></details>'+
        '<div class="ic-actions">'+btn('RunSynth',synthBusy?'Synthesizing…':'Synthesize active RTL')+
        '<label>Sweep<select id="rtSweepDim"><option value="adder"'+(sweepDim==='adder'?' selected':'')+'>Adder architecture</option><option value="library"'+(sweepDim==='library'?' selected':'')+'>Library</option><option value="both"'+(sweepDim==='both'?' selected':'')+'>Adder × library</option></select></label>'+
        btn('RunDse',sweepBusy?'Sweeping…':'Run DSE sweep')+'</div>'+
        '<p><small>Sweep results land as named revisions below and on the Pareto chart. Activity/VCD is not applied to sweep runs.</small></p>';
      if(synthBusy)out+='<p>Running Yosys'+(synthTiming&&synthLib?' and OpenSTA':'')+' on the local bridge…</p>';
      if(synth&&!synth.ok)out+='<p class="rt-fail">'+esc(synth.error||'Synthesis failed')+'</p>';
      if(synth?.ok){
        const g=synth.generic||{},m=synth.mapped,t=synth.timing;
        out+='<p><b>'+esc(synth.top)+'</b> · '+esc(synth.mapping==='technology'?'Technology-mapped':'Generic synthesis')+(synth.library?' · '+esc(synth.library.name):'')+'<br><small>RTL '+esc((synth.rtlSha256||'').slice(0,12))+' · '+esc(synth.tools?.yosys||'')+(synth.tools?.sta?' · OpenSTA '+esc(synth.tools.sta):'')+'</small></p>';
        out+='<h4>Utilization</h4>'+icTable(['Metric','Generic','Mapped'],[
          ['Cells',g.cells??'—',m?m.cells:'—'],['Flip-flops',g.flops??'—',m?m.flops:'—'],['Multiplexers',g.muxes??'—',m?m.muxes:'—'],
          ['Wires / logic depth',g.wires??'—',g.logicDepth==null?'—':g.logicDepth+' levels'],['Mapped area (µm²)',m?(m.areaUm2==null?'library has no area':num(m.areaUm2)):'—',''],
          ['Memories',g.modules?g.modules.reduce((n,x)=>n+(x.memories||0),0):'—',synth.inferred?(synth.inferred.memoryBits+' bits'):'']
        ]);
        const inf=synth.inferred;
        if(inf)out+='<h4>Inferred resources (word level)</h4><p>adders '+inf.adders+' · multipliers '+inf.multipliers+' · dividers '+inf.dividers+' · shifters '+inf.shifters+' · comparators '+inf.comparators+' · muxes '+inf.muxes+' · registers '+inf.registers+' · memories '+inf.memories+'</p>';
        const types=Object.entries((m?m.types:g.types)||{}).sort((a,b)=>b[1]-a[1]).slice(0,12);
        if(types.length)out+='<details><summary>Cell types (top '+types.length+')</summary>'+icTable(['Cell','Count'],types)+'</details>';
        const xs=Object.entries(synth.xref?.lines||{}).sort((a,b)=>b[1].n-a[1].n).slice(0,10);
        if(xs.length)out+='<h4>RTL cross-probe · busiest lines</h4><p>'+xs.map(([ln,v])=>'<button data-synthline="'+ln+'">L'+ln+' · '+v.n+' cells</button>').join(' ')+'</p>';
        const fan=synth.xref?.fanout||[];
        if(fan.length)out+='<details><summary>Highest-fanout nets</summary>'+rawTable(['Net','Fanout','RTL line'],fan.slice(0,8).map(f=>[esc(f.net),f.fanout,f.line==null?'—':'<button data-synthline="'+f.line+'">L'+f.line+'</button>']))+'</details>';
        if(synth.diagnostics?.length)out+='<h4>Synthesis diagnostics</h4>'+synth.diagnostics.slice(0,20).map(d=>'<button class="rt-issue" data-synthdiag="'+esc(JSON.stringify([d.line||0,d.col||1]))+'">'+esc(d.kind)+' · L'+(d.line??'—')+' · '+esc(d.text)+'</button>').join('');
        if(synth.activityError)out+='<p>Activity unavailable · '+esc(synth.activityError)+' · power uses OpenSTA default activity.</p>';
        if(t){
          const slack=v=>v==null?'—':(v>0?'+':'')+v.toFixed(2)+' ns';
          out+='<h4>Static timing · pre-layout</h4>'+icTable(['Metric','Value'],[
            ['Clock period',periodNs.toFixed(2)+' ns ('+(1000/periodNs).toFixed(0)+' MHz)'],
            ['Worst setup slack (WNS)',slack(t.wns)+' '+(t.wns!=null&&t.wns>=0?'PASS':'FAIL')],
            ['Worst hold slack (WHS)',slack(t.whs)+(t.whs!=null&&t.whs<0?' FAIL':'')],
            ['Total negative slack',slack(t.tns)],['Violating endpoints',t.violating+' setup · '+t.holdViolating+' hold'],
            ['Endpoints / unconstrained',t.endpoints+' / '+t.unconstrained],['Limit violations (slew/cap/fanout)',t.limitViolations],
            ['Implied fmax',t.fmaxMhz==null?'—':t.fmaxMhz.toFixed(1)+' MHz'],
            ['Power',t.power?num(t.power.total)+' W · '+esc(t.power.basis):'—']
          ]);
          const paths=t.setup||[];
          if(paths.length){
            out+='<label>Critical path<select id="rtPathSel">'+paths.map((p,i)=>'<option value="'+i+'"'+(i===synthPath?' selected':'')+'>#'+(i+1)+' '+esc(p.slack==null?'':p.slack.toFixed(2)+' ns ')+esc(p.start)+' → '+esc(p.end)+'</option>').join('')+'</select></label>';
            const p=paths[Math.min(synthPath,paths.length-1)];
            out+=rawTable(['Pin / cell','Delay','Arrival','Slew','RTL'],p.points.map(pt=>[esc(pt.pin)+' ('+esc(pt.cell)+')'+(pt.net?' · '+esc(pt.net):''),pt.incr==null?'—':pt.incr.toFixed(3),pt.time==null?'—':pt.time.toFixed(3),pt.slew==null?'—':pt.slew.toFixed(3),pt.line==null?'—':'<button data-synthline="'+pt.line+'">L'+pt.line+'</button>']));
            out+='<p><small>Arrival '+num(p.arrival)+' ns · required '+num(p.required)+' ns · slack '+slack(p.slack)+' · setup '+num(p.setup)+' ns · uncertainty '+num(p.uncertainty)+' ns</small></p>';
          }
          if(t.issues?.length)out+='<p class="rt-fail">'+t.issues.map(i=>esc(i.text)).join('<br>')+'</p>';
        }else if(synth.timingError)out+='<p class="rt-fail">'+esc(synth.timingError)+'</p>';
        const prev=synthHistory.find(h2=>h2.rtl!==synth.rtlSha256);
        if(prev)out+='<h4>vs previous revision</h4>'+icTable(['Metric','Previous','Current','Change'],[
          ['Generic cells',prev.cells??'—',g.cells??'—',delta(g.cells,prev.cells)],['Mapped area µm²',prev.area??'—',m?num(m.areaUm2):'—',delta(m?.areaUm2,prev.area)],
          ['Logic depth',prev.depth??'—',g.logicDepth??'—',delta(g.logicDepth,prev.depth)],['WNS ns',prev.wns??'—',t?num(t.wns):'—',delta(t?.wns,prev.wns)],
          ['fmax MHz',prev.fmax==null?'—':num(prev.fmax),t?.fmaxMhz==null?'—':num(t.fmaxMhz),delta(t?.fmaxMhz,prev.fmax)]
        ])+'<p><small>Previous RTL '+esc(prev.rtl.slice(0,12))+' · '+esc(new Date(prev.time).toLocaleString())+'</small></p>';
        out+='<div class="ic-actions">'+btn('SynthEvidence','Evidence JSON')+(synth.reports?.['generic.v']?btn('DlGen','generic.v'):'')+(synth.reports?.['mapped.v']?btn('DlMapped','mapped.v'):'')+(synth.reports?.['synthesis.log']?btn('DlLog','synthesis.log'):'')+btn('NameRev','Name this revision')+'</div>';
      }
      if(synthHistory.length){
        const pts=synthHistory.map((h2,i)=>({h2,i})).filter(({h2})=>h2.fmax!=null&&(h2.area!=null||h2.cells!=null));
        out+='<h4>Design revisions · area vs Fmax (Pareto)</h4>';
        if(pts.length>=2){
          const xs=pts.map(({h2})=>h2.area??h2.cells),ys=pts.map(({h2})=>h2.fmax);
          const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
          const px=v=>60+(x1>x0?(v-x0)/(x1-x0):0.5)*470,py=v=>205-(y1>y0?(v-y0)/(y1-y0):0.5)*170;
          const dots=pts.map(({h2,i})=>'<g data-revdots="'+i+'" style="cursor:pointer"><circle cx="'+px(h2.area??h2.cells).toFixed(1)+'" cy="'+py(h2.fmax).toFixed(1)+'" r="'+(synthRev===i?7:5)+'" fill="'+(synthRev===i?'#f59e0b':'var(--cyan)')+'" opacity="0.9"><title>'+esc(h2.name||'Unnamed')+' · '+(h2.area!=null?'area '+num(h2.area)+' µm²':'cells '+h2.cells)+' · Fmax '+num(h2.fmax)+' MHz · WNS '+(h2.wns==null?'—':h2.wns.toFixed(2))+' ns · RTL '+esc((h2.rtl||'').slice(0,12))+'</title></circle><text x="'+(px(h2.area??h2.cells)+8).toFixed(1)+'" y="'+(py(h2.fmax)-6).toFixed(1)+'" fill="var(--text)" font-size="11">'+esc(h2.name||('#'+(i+1)))+'</text></g>').join('');
          out+='<svg viewBox="0 0 560 240" role="img" aria-label="Area versus Fmax Pareto chart" style="width:100%;max-width:640px">'+dots+
            '<line x1="60" y1="35" x2="60" y2="205" stroke="var(--muted)"/><line x1="60" y1="205" x2="530" y2="205" stroke="var(--muted)"/>'+
            '<text x="60" y="228" fill="var(--muted)" font-size="11">'+(pts[0].h2.area!=null?'Mapped area (µm²) →':'Generic cells →')+' · min '+num(x0)+'</text>'+
            '<text x="465" y="228" fill="var(--muted)" font-size="11">max '+num(x1)+'</text>'+
            '<text x="4" y="40" fill="var(--muted)" font-size="11">Fmax '+num(y1)+' MHz ↑</text><text x="4" y="202" fill="var(--muted)" font-size="11">'+num(y0)+'</text></svg>'+
            '<p><small>Up-left is better. Points mix mapped area where recorded, otherwise generic cells - check labels before comparing unlike conditions.</small></p>';
        }else out+='<p><small>Run synthesis with timing at least twice to plot the Pareto front.</small></p>';
        out+='<div>'+synthHistory.map((h2,i)=>'<button data-revbtn="'+i+'" aria-pressed="'+(synthRev===i)+'">'+esc(h2.name||('Revision '+(i+1)))+'</button>').join(' ')+'</div>';
        const sel=synthHistory[synthRev<0?0:Math.min(synthRev,synthHistory.length-1)];
        if(sel)out+=icTable(['Revision','Cells','Mapped area µm²','Depth','WNS ns','Fmax MHz','RTL'],[[sel.name||('Revision '+(synthRev<0?1:synthRev+1)),sel.cells??'—',sel.area==null?'—':num(sel.area),sel.depth??'—',sel.wns==null?'—':sel.wns.toFixed(2),sel.fmax==null?'—':num(sel.fmax),(sel.rtl||'').slice(0,12)]]);
        const trend=synthHistory.filter(h2=>h2.wns!=null).slice().reverse();
        if(trend.length>=3){
          const lo=Math.min(0,...trend.map(h2=>h2.wns)),hi=Math.max(0,...trend.map(h2=>h2.wns));
          const pts=trend.map((h2,i)=>((20+i*(520/Math.max(1,trend.length-1))).toFixed(1))+','+(58-(hi>lo?(h2.wns-lo)/(hi-lo):0.5)*48).toFixed(1)).join(' ');
          out+='<h4>WNS trend · oldest → newest</h4><svg viewBox="0 0 560 70" role="img" aria-label="Worst setup slack trend" style="width:100%;max-width:640px"><polyline points="'+pts+'" fill="none" stroke="var(--cyan)" stroke-width="2"/>'+
            trend.map((h2,i)=>'<circle cx="'+(20+i*(520/Math.max(1,trend.length-1))).toFixed(1)+'" cy="'+(58-(hi>lo?(h2.wns-lo)/(hi-lo):0.5)*48).toFixed(1)+'" r="3" fill="var(--cyan)"><title>'+esc(h2.name||'Unnamed')+' · WNS '+h2.wns.toFixed(2)+' ns</title></circle>').join('')+
            '<line x1="20" x2="540" y1="'+(58-(hi>lo?(0-lo)/(hi-lo):0.5)*48).toFixed(1)+'" y2="'+(58-(hi>lo?(0-lo)/(hi-lo):0.5)*48).toFixed(1)+'" stroke="#ef4444" stroke-width="1" stroke-dasharray="4 3"/></svg><p><small>Dashed line = 0 ns (timing closure). Hover points for revision WNS.</small></p>';
        }
        out+='<div class="ic-actions">'+btn('RevDiff','View RTL diff vs current')+btn('ReviewExp','Review export')+'</div>'+(revDiff&&revDiffSha===sel.rtl?'<details open><summary>RTL diff · revision → current</summary><pre>'+revDiff+'</pre></details>':'')+
        '<details><summary>Synthesis history ('+synthHistory.length+')</summary>'+synthHistory.map(h2=>'<p><small>'+esc(new Date(h2.time).toLocaleString())+' · '+esc(h2.name||'Unnamed')+' · '+esc(h2.top||'')+' · cells '+(h2.cells??'—')+' · WNS '+(h2.wns==null?'—':h2.wns.toFixed(2))+' · RTL '+esc((h2.rtl||'').slice(0,12))+'</small></p>').join('')+'</details>';
      }
      return out;
    }
    function bindSynth(){
      const lib=el('Lib'),tm=el('Timing'),run=el('RunSynth'),sdcEl=el('Sdc'),act=el('Activity');
      if(lib)lib.onchange=()=>{synthLib=lib.value;};
      if(tm)tm.onchange=()=>{synthTiming=tm.checked;};
      if(sdcEl)sdcEl.onchange=()=>{synthSdc=sdcEl.value;};
      const pc=el('Paths');if(pc)pc.onchange=()=>{synthPathCount=Math.max(1,Math.min(50,pc.valueAsNumber||10));};
      const sel=el('PathSel');if(sel)sel.onchange=()=>{synthPath=+sel.value;render();};
      panel.querySelectorAll('[data-synthline]').forEach(b=>b.onclick=()=>locate({sv,name:'Synthesis'}, {file:'design',line:+b.dataset.synthline,col:1}));
      panel.querySelectorAll('[data-synthdiag]').forEach(b=>b.onclick=()=>{const [line,col]=JSON.parse(b.dataset.synthdiag);locate({sv,name:'Synthesis'},{file:'design',line,col});});
      if(run)run.onclick=async()=>{
        if(synthBusy||!sv.trim())return;
        synthBusy=true;render();
        const actRow=act?.checked?[...runs].reverse().find(r=>r.activityId):null;
        const body={sv,library:synthLib||undefined,timing:synthTiming&&!!synthLib,periodNs:1000/Math.max(1,s.targetMhz),sdc:synthSdc,paths:synthPathCount,activityId:actRow?.activityId||undefined};
        try{
          const r=await fetch('http://127.0.0.1:8765/synth',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
          synth=await r.json();
          if(!r.ok)synth={ok:false,error:synth.error||'Bridge error'};
        }catch(e){synth={ok:false,error:down(e)};}
        synthBusy=false;synthPath=0;
        if(synth.ok){
          synthHistory.unshift({time:new Date().toISOString(),src:icHash(body.sv),rtl:synth.rtlSha256,top:synth.top,
            cells:synth.generic?.cells,depth:synth.generic?.logicDepth,area:synth.mapped?.areaUm2,
            wns:synth.timing?.wns,fmax:synth.timing?.fmaxMhz,library:synth.library?.file||synth.library?.name,
            librarySha256:synth.library?.sha256,yosys:synth.tools?.yosys,sta:synth.tools?.sta,
            demo:synth.library?.demo,constraints:synth.sdcSha256,periodNs:synth.periodNs??body.periodNs});
          synthHistory.length=Math.min(synthHistory.length,30);
          try{projectFiles.setItem(synthKey,JSON.stringify(synthHistory));}catch{}
        }
        render();
      };
      const sdim=el('SweepDim');if(sdim)sdim.onchange=()=>{sweepDim=sdim.value;};
      on('RunDse',async()=>{
        if(sweepBusy)return;
        const periodNs=1000/Math.max(1,s.targetMhz);
        const adders=sweepDim==='library'?[s.adder||'native']:['native','ripple','prefix'];
        const libIds=sweepDim==='adder'?[synthLib||null]:(libs?.libraries||[]).map(l=>l.id);
        const runs=[];
        for(const adder of adders){
          let svv=sv;
          if(sweepDim!=='library'&&adder!==(s.adder||'native')){
            try{svv=cpuExportCode({...s,adder},'sv_core');}catch{continue;}
          }
          for(const lib of libIds){
            const libName=lib?(libs.libraries.find(l=>l.id===lib)?.name||lib):'generic';
            runs.push({name:'adder:'+adder+' · '+libName,sv:svv,library:lib||undefined,
              timing:synthTiming&&!!lib,periodNs,sdc:synthSdc,paths:synthPathCount});
            if(runs.length>=12)break;
          }
          if(runs.length>=12)break;
        }
        if(!runs.length||!libs?.yosys){render();return;}
        sweepBusy=true;render();
        try{
          const r=await fetch('http://127.0.0.1:8765/dse',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({runs})});
          const data=await r.json();
          if(!r.ok)throw Error(data.error||'Bridge error');
          for(const res of data.results||[]){
            if(!res.ok)continue;
            const request=runs.find(row=>row.name===res.name);
            synthHistory.unshift({name:res.name,src:request&&icHash(request.sv),time:new Date().toISOString(),rtl:res.rtlSha256,top:res.top,
              cells:res.cells,depth:res.depth,area:res.areaUm2,wns:res.wns,fmax:res.fmaxMhz,
              library:res.library,librarySha256:res.librarySha256,yosys:res.tools?.yosys,sta:res.tools?.sta,
              demo:res.demo,constraints:res.sdcSha256,periodNs:res.periodNs});
          }
          synthHistory.length=Math.min(synthHistory.length,30);
          try{projectFiles.setItem(synthKey,JSON.stringify(synthHistory));}catch{}
          synthRev=0;
        }catch(e){libErr=down(e);}
        sweepBusy=false;render();
      });
      on('SynthEvidence',()=>downloadText('synthesis.json',JSON.stringify(synth),'application/json'));
      on('NameRev',()=>{
        const entry=synthHistory.find(h2=>h2.rtl===synth.rtlSha256);
        const name=prompt('Revision name',entry?.name||'')?.trim();
        if(!entry||!name)return;
        entry.name=name;
        try{projectFiles.setItem(synthKey,JSON.stringify(synthHistory));}catch{}
        render();
      });
      on('RevDiff',async()=>{
        const sel2=synthHistory[synthRev<0?0:Math.min(synthRev,synthHistory.length-1)];
        if(!sel2?.rtl)return;
        try{
          const r=await fetch('http://127.0.0.1:8765/rtl/'+sel2.rtl);
          const d=await r.json();
          revDiff=d.sv?changes(d.sv,sv):'<span class="rt-fail">'+esc(d.error||'Source expired')+'</span>';
        }catch(e){revDiff='<span class="rt-fail">Bridge unreachable</span>';}
        revDiffSha=sel2.rtl;render();
      });
      on('ReviewExp',async()=>{
        const r2=synthHistory[synthRev<0?0:Math.min(synthRev,synthHistory.length-1)];
        if(!r2)return;
        let cs=null;
        try{const h=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sv));cs=[...new Uint8Array(h)].map(b=>b.toString(16).padStart(2,'0')).join('');}catch{}
        const body={revision:{name:r2.name,rtlSha256:r2.rtl,cells:r2.cells,area:r2.area,depth:r2.depth,wns:r2.wns,fmax:r2.fmax},currentRtlSha256:cs,
          formal:formal&&formalSentSv===sv?{depth:formal.depth,perProperty:formalPerProp,properties:formal.properties}:null};
        try{
          const r=await fetch('http://127.0.0.1:8765/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
          const d=await r.json();
          if(!r.ok||!d.markdown)throw Error(d.error||'review failed');
          downloadText('review.md',d.markdown,'text/markdown');
        }catch(e){warn.textContent=e.message;}
      });
      panel.querySelectorAll('[data-revbtn],[data-revdots]').forEach(b=>b.onclick=()=>{synthRev=+(b.dataset.revbtn??b.dataset.revdots);render();});
      on('DlGen',()=>downloadText('generic.v',synth.reports['generic.v'],'text/plain'));
      on('DlMapped',()=>downloadText('mapped.v',synth.reports['mapped.v'],'text/plain'));
      on('DlLog',()=>downloadText('synthesis.log',synth.reports['synthesis.log'],'text/plain'));
    }
    function formalPanel(){
      let out='<h4>Formal verification · bounded Yosys SAT</h4>';
      if(libErr)out+='<p class="rt-fail">'+esc(libErr)+'</p>';
      out+='<p><small>Yosys '+(libs?(libs.yosys?'available':'missing'):'status unknown')+' · proves the `ifdef FORMAL assertions in the active RTL to a bounded depth. A pass is a bounded result, not a complete proof.</small></p>'+
        '<div class="ic-grid"><label>Proof depth (cycles)<input id="rtDepth" type="number" min="1" max="12" value="'+formalDepth+'"></label></div>'+
        '<label style="display:inline-flex;gap:6px"><input id="rtPerProp" type="checkbox"'+(formalPerProp?' checked':'')+'> Prove each property separately (slower, no UNKNOWN masking)</label>'+

        '<div class="ic-actions">'+btn('RunFormal',formalBusy?'Proving…':'Run formal')+'</div>';
      if(formalBusy)out+='<p>Running Yosys SAT on the local bridge…</p>';
      if(formal&&!formal.ok)out+='<p class="rt-fail">'+esc(formal.error||'Formal run failed')+'</p>';
      if(formal?.ok){
        const stale=formalSentSv&&formalSentSv!==sv;
        out+='<p><b>'+esc(formal.top)+'</b> · depth '+formal.depth+' · '+(formal.success?'<span class="rt-pass">SUCCESS</span>':'<span class="rt-fail">FAILURE</span>')+'<br><small>'+esc(formal.summary)+' · RTL '+esc((formal.rtlSha256||'').slice(0,12))+(stale?' · <span class="rt-del">stale - RTL changed since this run</span>':'')+'</small></p>';
        out+=rawTable(['Property','Assertion','RTL','Result'],(formal.properties||[]).map(p=>['<strong>'+esc(p.label)+'</strong>','<code>'+esc(p.expr)+'</code>','<button data-formalline="'+p.line+'">L'+p.line+'</button>',p.status==='pass'?'<span class="rt-pass">PASS</span>':p.status==='fail'?'<span class="rt-fail">FAIL</span>':(formal.perProperty?'UNKNOWN (solver inconclusive)':'UNKNOWN (proof stopped earlier)')]));
        const steps=formal.counterexample||[];
        if(steps.length)out+='<h4>Counterexample</h4>'+rawTable(['Cycle','Signals'],steps.map(s2=>[s2.cycle,'<code>'+esc(s2.text)+'</code>']));
        else if(!formal.success)out+='<p class="rt-fail">'+esc(formal.summary)+'</p>';
        out+='<div class="ic-actions">'+btn('FormalEvidence','Evidence JSON')+'</div>'+
          '<details><summary>formal.log</summary><pre>'+esc(formal.reports?.['formal.log']||'')+'</pre></details>';
      }
      if(formalHistory.length)out+='<details><summary>Formal history ('+formalHistory.length+')</summary>'+formalHistory.map(h2=>'<p><small>'+esc(new Date(h2.time).toLocaleString())+' · depth '+h2.depth+' · '+(h2.success?'SUCCESS':'FAILURE')+' · RTL '+esc((h2.rtl||'').slice(0,12))+'</small></p>').join('')+'</details>';
      return out;
    }
    let formalSentSv='';
    function bindFormal(){
      const d=el('Depth');if(d)d.onchange=()=>{formalDepth=Math.max(1,Math.min(12,d.valueAsNumber||6));};
      const pp=el('PerProp');if(pp)pp.addEventListener('change',()=>{formalPerProp=pp.checked;});
      panel.querySelectorAll('[data-formalline]').forEach(b=>b.onclick=()=>locate({sv,name:'Formal'},{file:'design',line:+b.dataset.formalline,col:1}));
      const run=el('RunFormal');
      if(run)run.onclick=async()=>{
        if(formalBusy||!sv.trim())return;
        const submitted=sv;
        formalBusy=true;render();
        try{
          const r=await fetch('http://127.0.0.1:8765/formal',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv:submitted,depth:formalDepth,perProperty:formalPerProp})});
          formal=await r.json();
          if(!r.ok)formal={ok:false,error:formal.error||'Bridge error'};
        }catch(e){formal={ok:false,error:down(e)};}
        formalBusy=false;
        if(formal.ok){
          formalSentSv=submitted;
          formalHistory.unshift({time:new Date().toISOString(),src:icHash(submitted),rtl:formal.rtlSha256,depth:formal.depth,success:formal.success});
          formalHistory.length=Math.min(formalHistory.length,10);
          try{projectFiles.setItem(formalKey,JSON.stringify(formalHistory));}catch{}
        }
        render();
      };
      on('FormalEvidence',()=>downloadText('formal.json',JSON.stringify(formal),'application/json'));
    }
    function fsmSvg(m) {
      const W=560,H=270,cx=280,cy=135,rx=215,ry=95,n=m.states.length;
      const pos={};
      m.states.forEach((st,i)=>{const a=-Math.PI/2+2*Math.PI*i/Math.max(1,n);pos[st.name]={x:cx+rx*Math.cos(a),y:cy+ry*Math.sin(a),st};});
      const edges=m.transitions.map(tr=>{
        const a=pos[tr.from],b=pos[tr.to];if(!a||!b)return '';
        if(tr.from===tr.to)return '<circle cx="'+a.x.toFixed(1)+'" cy="'+(a.y-38).toFixed(1)+'" r="11" fill="none" stroke="var(--muted)" stroke-width="1.6" marker-end="url(#rtArr)"/>';
        const mx=(a.x+b.x)/2,my=(a.y+b.y)/2,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy)||1;
        const bend=18,ox=-dy/len*bend,oy=dx/len*bend;
        return '<path d="M'+a.x.toFixed(1)+' '+a.y.toFixed(1)+' Q'+(mx+ox).toFixed(1)+' '+(my+oy).toFixed(1)+' '+b.x.toFixed(1)+' '+b.y.toFixed(1)+'" fill="none" stroke="var(--muted)" stroke-width="1.6" marker-end="url(#rtArr)"/>';
      }).join('');
      const nodes=m.states.map(st=>{const p=pos[st.name];
        return '<g data-fsmline="'+st.line+'" style="cursor:pointer"><ellipse cx="'+p.x.toFixed(1)+'" cy="'+p.y.toFixed(1)+'" rx="'+Math.max(34,st.name.length*4.2)+'" ry="17" fill="'+(st.unreachable?'#3a1717':'var(--bg)')+'" stroke="'+(st.unreachable?'#ef4444':st.name===m.initial?'var(--cyan)':'var(--muted)')+'" stroke-width="'+(st.name===m.initial?2.6:1.4)+'"/><text x="'+p.x.toFixed(1)+'" y="'+(p.y+4).toFixed(1)+'" text-anchor="middle" fill="var(--text)" font-size="12">'+esc(st.name)+'</text><title>'+esc(st.name+' · line '+st.line+(st.unreachable?' · unreachable':''))+'</title></g>';}).join('');
      return '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="State machine graph" style="width:100%;max-width:640px"><defs><marker id="rtArr" markerWidth="7" markerHeight="7" refX="6" refY="2.5" orient="auto"><path d="M0 0L6 2.5L0 5z" fill="var(--muted)"/></marker></defs>'+edges+nodes+'</svg>';
    }
    function fsmPanel() {
      let out='<h4>Control FSM · parsed from active RTL</h4>'+
        '<p><small>Explicit state registers (case-driven) are extracted bridge-side from the active source. Click a state to jump to its RTL line.</small></p>'+
        '<div class="ic-actions">'+btn('RunFsm',fsmBusy?'Analyzing…':'Analyze FSM')+'</div>';
      if(fsmBusy)out+='<p>Parsing active RTL…</p>';
      if(fsm?.error)out+='<p class="rt-fail">'+esc(fsm.error)+'</p>';
      if(fsm?.ok){
        if(!fsm.machines?.length){
          out+='<p>No explicit state register found in the active RTL. The generated core is a valid-bit pipeline, not a case-driven FSM - derived flow:</p>';
          const stages=s.stages===1?[['EX','xv']]:[['IF','pc'],['ID','dv'],['EX','xv'],['MEM','mv'],['WB','wv']];
          out+='<svg viewBox="0 0 560 90" role="img" aria-label="Pipeline valid flow" style="width:100%;max-width:640px">'+stages.map((st,i)=>{
            const x=10+i*138;
            return (i?'<path d="M'+(x-16)+' 45h12" stroke="var(--muted)" stroke-width="2" marker-end="url(#rtArr)"/>':'')+
              '<g><defs><marker id="rtArr" markerWidth="7" markerHeight="7" refX="6" refY="2.5" orient="auto"><path d="M0 0L6 2.5L0 5z" fill="var(--muted)"/></marker></defs><rect x="'+x+'" y="22" width="112" height="46" rx="8" stroke="var(--muted)" fill="var(--bg)"/><text x="'+(x+56)+'" y="42" text-anchor="middle" fill="var(--text)" font-size="13">'+st[0]+'</text><text x="'+(x+56)+'" y="60" text-anchor="middle" fill="var(--muted)" font-size="11">valid: '+st[1]+'</text></g>';}).join('')+'</svg>'+
            '<p><small>Stalls hold ID/EX back; redirects flush younger stages. Use the Waveforms tab to watch valid bits per cycle.</small></p>';
        }
        for(const m of fsm.machines){
          const unreach=m.states.filter(x=>x.unreachable);
          out+='<h4>'+esc(m.reg)+' · initial '+esc(m.initial||'—')+'</h4>'+fsmSvg(m)+
            (unreach.length?'<p class="rt-fail">Unreachable: '+esc(unreach.map(x=>x.name).join(', '))+'</p>':'<p><small>All states reachable from reset.</small></p>')+
            rawTable(['State','RTL line','Value','Reachable'],m.states.map(st=>[esc(st.name),'<button data-fsmline="'+st.line+'">L'+st.line+'</button>',st.value||'—',st.unreachable?'No':'Yes']))+
            rawTable(['Transition','RTL line'],m.transitions.map(tr=>[esc(tr.from+' → '+tr.to),'<button data-fsmline="'+tr.line+'">L'+tr.line+'</button>']));
        }
      }
      return out;
    }
    function bindFsm() {
      panel.querySelectorAll('[data-fsmline]').forEach(b=>b.onclick=()=>locate({sv,name:'FSM'},{file:'design',line:+b.getAttribute('data-fsmline'),col:1}));
      on('RunFsm',async()=>{
        if(fsmBusy||!sv.trim())return;
        fsmBusy=true;render();
        try{
          const r=await fetch('http://127.0.0.1:8765/fsm',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv})});
          fsm=await r.json();
          if(!r.ok)fsm={ok:false,error:fsm.error||'Bridge error'};
        }catch(e){fsm={ok:false,error:down(e)};}
        fsmBusy=false;render();
      });
    }
    let synthPathCount=10;
    function config(s){
      return JSON.stringify([s.isa,s.stages,s.forwarding,s.targetMhz,cpuSource(s)]);
    }
    async function run(rows){
      if(busy)return;
      if(!rows.length){warn.textContent='Select a program first';return;}
      busy=true;chosen=0;view='tests';snapshot=null;showFile();
      runs=rows.map(r=>({...r,status:'queued',stages:{},frames:[],data:null,error:r.tb?'':r.error}));
      try{
        for(const row of runs){
          if(!row.tb){row.status=row.skip?'skipped':'fail';continue;}
          row.status='running';redraw();
          await check(row);
          redraw();
        }
        const bad=runs.findIndex(r=>r.status!=='pass');
        if(bad>=0)chosen=bad;
      }finally{busy=false;redraw();}
    }
    function start(names){
      const rows=names.map(k=>{
        const saved=cases.find(c=>c.id===k);
        const asm=k==='current'?cpuSource(s):saved?.asm??cpuSimPrograms[k].asm;
        const r={name:tests[k],mode,config:config(s),isa:s.isa,sv,asm,audit:[]};
        if((k==='dot'||saved?.isa==='RV32IM')&&s.isa!=='RV32IM'){
          r.skip=true;r.error='Select RV32IM for this test';
        }
        else try{r.tb=cpuBench(s,asm,r.audit);}catch(e){r.error=e.message;}
        return r;
      });
      run(rows);
    }
    on('Verify',()=>start(['current']));
    on('Suite',()=>start([...selected]));
    on('SignoffRun',async()=>{
      if(signoffBusy||!sv.trim())return;
      let tb;
      try{tb=cpuBench(s,cpuSource(s),[]);}catch(e){warn.textContent=e.message;return;}
      const programs=[];
      for(const k of selected){
        if(k==='current')continue;
        const saved=cases.find(c=>c.id===k);
        if((k==='dot'||saved?.isa==='RV32IM')&&s.isa!=='RV32IM')continue;
        const asm=k==='current'?cpuSource(s):saved?.asm??cpuSimPrograms[k].asm;
        try{programs.push({name:tests[k],sv,tb:cpuBench(s,asm,[])});}catch{}
      }
      const actRow=[...runs].reverse().find(r=>r.activityId);
      const body={sv,tb,activity:true,programs,
        synth:{library:synthLib||undefined,timing:synthTiming&&!!synthLib,periodNs:1000/Math.max(1,s.targetMhz),sdc:synthSdc||defaultSdc(),paths:synthPathCount,activityId:actRow?.activityId||undefined},
        formal:{depth:formalDepth,perProperty:formalPerProp}};
      signoffBusy=true;view='tests';render();
      try{
        const r=await fetch('http://127.0.0.1:8765/signoff-run',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
        signoff=await r.json();
        if(!r.ok)signoff={ok:false,stages:[{id:'signoff',label:'Signoff run',status:'fail',detail:{error:signoff.error||'Bridge error'}}]};
      }catch(e){
        signoff={ok:false,stages:[{id:'signoff',label:'Signoff run',status:'fail',detail:{error:down(e)}}]};
      }
      signoffBusy=false;render();
    });
    for(const id of ['tests','issues','coverage','history','synth','formal','fsm'])on(id,()=>{view=id;render();if(view==='synth'||view==='formal')loadLibs();});
    redraw=render;load();
  }
  return {open,verify,schematic(){mode='schematic';cpuState.exportFmt='sv_core';cpuGo('rtl');}};
})();
