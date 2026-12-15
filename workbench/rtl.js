// Active design, generated files and immutable verification snapshots.
const RtlStudio=(()=>{
  const key='pt.cpu.rtl.1',historyKey=key+'.runs';
  const sources={reference:'Reference core',schematic:'Schematic CPU',draft:'Working copy'};
  const casesKey=key+'.programs';
  let cases=[],mode='reference',draft,history=[],runs=[],busy=false,redraw,chosen=0,view='tests';
  try{
    cases=JSON.parse(projectFiles.getItem(casesKey))||[];
    draft=JSON.parse(projectFiles.getItem(key));
    history=JSON.parse(projectFiles.getItem(historyKey))||[];
  }catch{}
  const btn=(id,label)=>'<button id="rt'+id+'">'+label+'</button>';
  const el=id=>ui('rt'+id);
  const on=(id,f)=>{if(el(id))el(id).onclick=f;};
  const generate=(s,id)=>id==='schematic'?CpuDraw.rtl(s):cpuExportCode(s,'sv_core');
  const options=(o,val)=>Object.entries(o).map(([k,v])=>icOption(k,v,val)).join('');
  const fileName=k=>k==='bench'?'bench.sv':'design.sv';
  async function verify(sv,tb){
    const r=await fetch('http://127.0.0.1:8765/verify-sv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sv,tb})});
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
      row.status='skipped';row.error=e.message+' · Start node scripts/wb-bridge.cjs to run local tools.';
    }
    const prev=row.data?.benchSha256&&history.find(p=>p.mode===row.mode&&p.bench===row.data.benchSha256&&p.status==='pass');
    row.baseline=prev?.rtl;
    row.before=prev?.status;
    history.unshift({name:row.name,mode:row.mode,status:row.status,time:new Date().toISOString(),
      rtl:row.data?.rtlSha256,bench:row.data?.benchSha256});
    history.length=Math.min(history.length,30);
    try{projectFiles.setItem(historyKey,JSON.stringify(history));}catch{row.warning='History is session only';}
  }
  function coverage(items,s){
    const passed=items.filter(r=>r.status==='pass'),ops=new Set();
    let cycles=0,stores=0,traps=0;
    for(const row of passed)for(const x of row.audit){
      if(x.op)ops.add(x.op);
      cycles++;stores+=x.values[5];if(x.values[4])traps++;
    }
    const list=cpuInstructions(items[0]?.isa||s.isa).map(x=>x.op);
    const missing=list.filter(k=>!ops.has(k));
    return '<h4>Instruction coverage · '+(list.length-missing.length)+' / '+list.length+'</h4>'+
      '<progress value="'+(list.length-missing.length)+'" max="'+list.length+'"></progress>'+
      '<p>Golden traces for passing simulations · '+cycles+' cycles · '+stores+' stores · '+traps+' traps</p>'+
      '<p>Missing · '+esc(missing.join(' ')||'None')+'</p>'+
      '<h4>Runtime assertions</h4><p>x0 stays zero · aligned instruction address · no retirement on trap</p>'+
      '<p>'+cycles+' passing samples per assertion. Formal proof is separate.</p>'+
      items.filter(r=>r.error?.includes('Assertion ')).map(r=>'<p class="rt-fail">'+esc(r.name+' · '+r.error)+'</p>').join('');
  }
  function open(body,s,files){
    const tests={current:'Current program',...Object.fromEntries(Object.entries(cpuSimPrograms).map(([k,v])=>[k,v.name]))};
    for(const c of cases)tests[c.id]=c.name;
    let file=s.exportFmt||'sv_core',snapshot=null,sv='',error='',compare=false;
    body.innerHTML='<section id="rtStudio" class="ic-box"><div class="ic-actions rt-top"><b>RTL &amp; Verification</b>'+
      '<select id="rtSource" aria-label="Active RTL source">'+options(sources,mode)+'</select>'+
      btn('Edit','Create working copy')+btn('Diff','Compare')+
      '<small id="rtState"></small>'+btn('Verify','Verify SV')+btn('Suite','Run suite')+'</div>'+
      '<div class="rt-split"><div class="rt-code"><div class="ic-actions">'+
      '<select id="cpuExpFmt" aria-label="CPU export format">'+options(files,file)+'</select>'+
      '<button id="cpuExpCopy">Copy</button><button id="cpuExpDl">Download</button>'+btn('Return','Back to active file')+'</div>'+
      '<div class="rt-editor"><pre id="rtLines" aria-hidden="true"></pre><pre id="rtInk" aria-hidden="true"></pre>'+
      '<textarea id="cpuExpOut" wrap="off" spellcheck="false" autocorrect="off" autocapitalize="off" aria-label="RTL source"></textarea></div>'+
      '<pre id="rtCompare" hidden></pre><div class="rt-foot"><small id="rtPosition"></small><output id="cpuExpError" role="alert"></output></div></div>'+
      '<aside><div class="ic-actions rt-tabs">'+Object.entries({tests:'Tests',issues:'Problems',coverage:'Coverage',history:'History'}).map(([k,v])=>btn(k,v)).join('')+'</div>'+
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
      for(const id of ['tests','issues','coverage','history'])el(id).setAttribute('aria-pressed',id===view);
      const stale=row&&(sv!==row.sv||mode!==row.mode||row.config!==config(s));
      let out=stale?'<p class="rt-del">Stale · source or configuration changed</p>':'';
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
            Object.entries(row.stages).map(([k,v])=>'<details><summary>'+esc(k+' · '+v.status.toUpperCase()+' · '+v.tool)+'</summary><pre>'+esc((v.log||'Tool unavailable').replace(/^WBTRACE .*\n?/gm,''))+'</pre></details>').join('');
        }
      }else if(view==='issues'){
        out+=issues.map((p,i)=>'<button class="rt-issue" data-issue="'+i+'"><small>'+esc(runs[p.i].name+' · '+p.tool)+'</small><br>'+esc(p.text)+'</button>').join('')||'<p>No source diagnostics recorded.</p>';
      }else if(view==='coverage')out+=coverage(runs,s);
      else out+=history.map(h=>'<p><b>'+esc(h.status.toUpperCase()+' · '+h.name)+'</b><br>'+esc(sources[h.mode]+' · '+new Date(h.time).toLocaleString())+'<br><small>RTL '+esc(h.rtl?.slice(0,12)||'—')+' · TB '+esc(h.bench?.slice(0,12)||'—')+'</small></p>').join('')||'<p>No checks yet.</p>';
      panel.innerHTML=out;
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
        el('Trace').innerHTML='<p>Recorded RTL · hex · last '+(last+1)+' cycles</p><div class="ic-actions">'+btn('Earlier','◀')+
          '<input id="rtStep" type="range" aria-label="Recorded RTL cycle" min="0" max="'+last+'" value="'+last+'">'+btn('Later','▶')+'</div><div id="rtSignals"></div>';
        replay(row);el('Trace').scrollIntoView({block:'nearest'});
      });
      on('Retry',()=>run([row]));
      on('Evidence',()=>downloadText('rtl-results.json',JSON.stringify(runs),'application/json'));
    }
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
    for(const id of ['tests','issues','coverage','history'])on(id,()=>{view=id;render();});
    redraw=render;load();
  }
  return {open,verify,schematic(){mode='schematic';cpuState.exportFmt='sv_core';cpuGo('rtl');}};
})();
