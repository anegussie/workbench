// Frequency-mask checks and an independent integer reference for streaming DSP.
function dspPipelineChecks(s){
  const plan=dspStreamPlan(s), {issues,stages}=plan, checks=[];
  const ready=stages.length>0&&!issues.length;
  const chain=ready?{fsOut:plan.fsOut,load:stages.reduce((n,r)=>n+r.macsM,0),
    delay:stages.every(r=>Number.isFinite(r.delayMs))?stages.reduce((n,r)=>n+r.delayMs,0):null}:null;
  const issue=issues[0]||'';
  const task=issue.startsWith('FIR')?'fir':issue.includes('IIR')?'iir':plan.resampleError?'resamp':'chain';
  checks.push({tab:'dsp',task,name:'Pipeline configuration',
    target:'Active stages with valid rates and stable filters',
    calc:issues.join(' ')||(!ready?'No stages enabled':icFmt(plan.fsOut)+' Hz output · '+icFmt(chain.load)+' MMAC/s'),
    status:issues.length?'invalid':ready?'pass':'unverified',basis:'Estimated · design sample rate',
    focus:task==='fir'?'[data-fir="fp"]':task==='iir'?'[data-iir="fc"]':'',
    hint:ready?'':issues.length?'Check each stage’s input rate, filter edges and quantized stability.':'Enable a stage in Pipeline Chain.'});
  if(s.rtos?.benchmark){
    const row={tab:'dsp',task:'rtos',name:'DMA deadline',target:'Observed block + ISR ≤ frame period',
      basis:'Imported benchmark',focus:'[data-rt="frameN"]'};
    try{
      const report=dspBenchRead(s,s.rtos.benchmark), t=dspBenchTiming(s,report);
      const mcu=report.targetKind==='mcu';
      const valid=mcu&&t.channelMatch&&ready&&Number.isFinite(t.headroomMs);
      checks.push({...row,basis:(mcu?'MCU cycles':'Host timing')+' · '+report.target,
        calc:icFmt(t.totalMs)+' / '+icFmt(t.deadlineMs)+' ms',
        marginText:valid?icFmt(t.headroomMs)+' ms':'—',
        status:!valid?'unverified':t.headroomMs<0?'fail':'pass',
        hint:!mcu?'Measure on the target MCU.':!t.channelMatch?'The measured run covers one channel.':
          !ready?'Resolve pipeline configuration issues.':'Review block size and ISR time.'});
    }catch(error){
      checks.push({...row,status:'stale',calc:error.message,hint:'Restore matching settings or import a new benchmark.'});
    }
  }
  return {chain,checks};
}

function dspVerifyMask(s,plan=dspStreamPlan(s)){
  const cic = plan.stages.find(stage=>stage.kind==='cic');
  const fir = plan.stages.find(stage=>stage.kind==='fir');
  const nyquist = plan.fsOut/2;
  const issues = [...plan.issues];
  if(plan.stages.some(stage=>stage.kind==='resamp')) issues.push('Use the polyphase mask for a resampling pipeline.');
  const edge = cic ? s.multi.fpCic : s.fir.fp;
  if(!(edge>0 && edge<nyquist)) issues.push('The mask passband edge must be between DC and output Nyquist.');
  if(issues.length) return {issues};
  const aliasLimit = s.chain.aliasDb, rippleLimit = s.chain.rippleDb, stopLimit = s.fir.attenDb;
  const stopStart = fir && ['lpf','ciccomp','equiripple','halfband'].includes(s.fir.type) &&
    s.fir.fsb>edge && s.fir.fsb<nyquist ? s.fir.fsb : null;
  const db = gain=>20*Math.log10(Math.max(1e-14,gain));
  const scan = (start,end,intervals,score)=>{
    const worst = [null,null];
    for(let i=0;i<=intervals;i++){
      const inputHz = i===intervals ? end : start+(end-start)*i/intervals;
      for(const mode of [0,1]){
        const value = score(db(dspStreamGain(plan,inputHz,mode===1)));
        if(!worst[mode] || value>worst[mode].db) worst[mode] = {db:value,inputHz};
      }
    }
    return worst;
  };
  const intervals = 256, stopIntervals = 1024;
  const pass = scan(0,edge,intervals,Math.abs);
  const stop = stopStart==null ? null : scan(stopStart,nyquist,stopIntervals,value=>value)
    .map(value=>({...value,db:-value.db}));
  const bands = [], worst = [null,null];
  if(cic){
    // Post-decimation stages see only |f − k·fsOut|, so reuse their responses across images.
    const downstream = {stages:plan.stages.filter(stage=>stage.kind!=='cic')};
    const frontEnd = {stages:[cic]};
    const frequencies = Array.from({length:intervals+1},(_,i)=>i*edge/intervals);
    const base = frequencies.map(f=>[dspStreamGain(downstream,f),dspStreamGain(downstream,f,true)]);
    for(let k=1;k<=Math.floor(cic.r/2);k++){
      const center = k*plan.fsOut, end = Math.min(center+edge,s.fs/2);
      const highSide = k*2<cic.r;
      const pair = [null,null];
      for(let i=0;i<=intervals;i++){
        const foldedHz = frequencies[i];
        for(const side of highSide && i>0 ? [-1,1] : [-1]){
          const inputHz = center+side*foldedHz;
          const frontGain = dspStreamGain(frontEnd,inputHz);
          for(const mode of [0,1]){
            const attenuation = -db(frontGain*base[i][mode]);
            if(!pair[mode] || attenuation<pair[mode].db) pair[mode] = {db:attenuation,inputHz,foldedHz};
          }
        }
      }
      bands.push({start:center-edge,end,worst:pair});
      for(const mode of [0,1]){
        if(!worst[mode] || pair[mode].db<worst[mode].db) worst[mode]=pair[mode];
      }
    }
  }
  return {issues,edge,stopStart,pass,stop,bands,worst,intervals,stopIntervals,aliasLimit,rippleLimit,stopLimit};
}

function dspReferenceStream(s,plan,input){
  const rounding = s.sandbox.round, sat = s.sandbox.sat;
  const divide = (value,divisor)=>{
    const magnitude = value<0n ? -value : value;
    let quotient = magnitude/divisor;
    const rem = magnitude-quotient*divisor;
    if(rounding==='trunc'){
      if(value<0n && rem) quotient++;
    }else if(rem*2n>divisor || (rem*2n===divisor && quotient%2n===1n)){
      quotient++;
    }
    return value<0n ? -quotient : quotient;
  };
  const cast = (value,bits)=>{
    const bound = 2n**BigInt(bits-1);
    if(value>=-bound && value<bound) return value;
    if(sat) return value<0n ? -bound : bound-1n;
    const modulus = 2n*bound;
    return ((value+bound)%modulus+modulus)%modulus-bound;
  };
  let data = Array.from(input,value=>cast(BigInt(value),s.bitsIn));
  for(const stage of plan.stages){
    if(stage.kind==='cic'){
      // Build the finite impulse response from the polynomial (1 + z⁻¹ + ...)^N.
      // This uses neither integrator states nor modular arithmetic.
      const span = stage.r*stage.delay;
      let response = [1n];
      for(let section=0;section<stage.n;section++){
        const prefix = [0n];
        for(const coefficient of response) prefix.push(prefix.at(-1)+coefficient);
        response = Array.from({length:response.length+span-1},(_,i)=>
          prefix[Math.min(response.length,i+1)]-prefix[Math.max(0,i+1-span)]);
      }
      const divisor = BigInt(span)**BigInt(stage.n);
      data = Array.from({length:Math.floor(data.length/stage.r)},(_,i)=>{
        const at = (i+1)*stage.r-1;
        let sum = 0n;
        for(let k=0;k<response.length && k<=at;k++) sum += data[at-k]*response[k];
        return cast(divide(sum,divisor),s.bitsIn);
      });
    }else if(stage.kind==='fir'){
      const taps = stage.fir.hInt.map(BigInt), divisor = 2n**BigInt(s.bitsCoef-1);
      data = data.map((_,i)=>{
        const history = data.slice(Math.max(0,i-taps.length+1),i+1).reverse();
        const sum = history.reduce((acc,value,k)=>cast(acc+value*taps[k],s.bitsAcc),0n);
        return cast(divide(sum,divisor),s.bitsIn);
      });
    }else if(stage.kind==='resamp'){
      const {P,Q,scale,integers} = stage;
      const zeroStuffed = new Float64Array(data.length*P);
      for(let i=0;i<data.length;i++) zeroStuffed[i*P]=Number(data[i]);
      const taps=Array.from(integers,BigInt), divisor=BigInt(scale);
      data=Array.from({length:Math.ceil(zeroStuffed.length/Q)},(_,i)=>{
        const tick=i*Q;
        let sum=0n;
        for(let delay=0;delay<taps.length && delay<=tick;delay++){
          const value=zeroStuffed[tick-delay];
          if(value) sum=cast(sum+BigInt(value)*taps[delay],s.bitsAcc);
        }
        return cast(divide(sum,divisor),s.bitsIn);
      });
    }else{
      const divisor = BigInt(stage.scale);
      for(const [b0,b1,b2,a1,a2] of stage.sos){
        // Reconstruct the two delayed terms from sample history.
        const result = [];
        for(let i=0;i<data.length;i++){
          const delayed = lag=>[data[i-lag]??0n,result[i-lag]??0n];
          const [x1,y1] = delayed(1), [x2,y2] = delayed(2);
          const second = cast(b2*x2-a2*y2,s.bitsAcc);
          const first = cast(b1*x1-a1*y1+second,s.bitsAcc);
          result.push(cast(divide(cast(b0*data[i]+first,s.bitsAcc),divisor),s.bitsIn));
        }
        data = result;
      }
    }
  }
  return data.map(Number);
}

function dspAliasReference(s,plan,mask=dspVerifyMask(s,plan)){
  const peak = mask.worst?.[1];
  if(!peak) return null;
  const cic = plan.stages.find(stage=>stage.kind==='cic');
  const scale = 2**(s.bitsIn-1);
  const outputs = Math.min(512,Math.floor(131072/cic.r));
  const stimulus = Array.from({length:outputs*cic.r},(_,i)=>
    Math.round(0.8*scale*Math.cos(2*Math.PI*(peak.inputHz/s.fs)*i)));
  const gold = dspReferenceStream(s,plan,stimulus);
  const tested = dspStreamRun(s,plan,stimulus.map(value=>value/scale),true).samples;
  let maxLsb = 0, firstMismatch = null;
  for(let i=0;i<gold.length;i++){
    const error = Math.abs(gold[i]-tested[i]*scale);
    maxLsb = Math.max(maxLsb,error);
    if(error && firstMismatch==null) firstMismatch = i;
  }
  const match = tested.length===gold.length && firstMismatch==null;
  return {stimulus,gold,match,maxLsb,firstMismatch};
}

function dspMaskRows(mask){
  const row = (metric,result,limit,minimum)=>({
    metric,result,limit,op:minimum?'≥':'≤',margins:result?.map(value=>minimum ? value.db-limit : limit-value.db)
  });
  return [
    row('Passband deviation',mask.pass,mask.rippleLimit,false),
    row('Output stopband attenuation',mask.stop,mask.stopLimit,true),
    row('Alias attenuation',mask.bands.length ? mask.worst : null,mask.aliasLimit,true)
  ];
}

function dspMaskValue(row,index){
  const point = row.result?.[index];
  if(!point) return 'Unchecked';
  const folded = point.foldedHz==null ? '' : ' → '+icFmt(point.foldedHz)+' Hz';
  return icFmt(point.db)+' dB at '+icFmt(point.inputHz)+' Hz'+folded+' · '+
    (row.margins[index]>=0?'Pass':'Fail')+' ('+icFmt(Math.abs(row.margins[index]))+' dB '+(row.margins[index]>=0?'margin':'shortfall')+')';
}

function dspMaskCoverage(mask){
  return 'Passband DC–'+icFmt(mask.edge)+' Hz'+
    (mask.stopStart==null?'':', stopband starts at '+icFmt(mask.stopStart)+' Hz')+
    '. '+mask.bands.length+' folding bands, with '+(mask.intervals+1)+' sample points per half-band'+
    ' and '+(mask.stopIntervals+1)+' stopband points when enabled. Alias attenuation is relative to the input tone.';
}

function dspMaskReferenceText(ref){
  if(!ref) return 'No CIC alias tone to cross-check.';
  return ref.match ?
    'Independent integer reference matched all '+ref.gold.length+' output samples at the worst quantized alias frequency (0 LSB error).':
    'Independent integer reference failed at the worst quantized alias frequency. First differing output: '+
      (ref.firstMismatch??'output count')+' · maximum error '+icFmt(ref.maxLsb)+' LSB.';
}

function dspMaskMarkdown(mask,ref){
  const heading = '\n## Frequency mask\n\n';
  if(mask.issues.length) return heading+'Unchecked. '+mask.issues.join(' ')+'\n';
  const rows = dspMaskRows(mask).map(row=>
    '| '+row.metric+' | '+row.op+' '+icFmt(row.limit)+' dB | '+dspMaskValue(row,0)+' | '+dspMaskValue(row,1)+' |').join('\n');
  return heading+dspMaskCoverage(mask)+' The results are sampled frequency-response estimates.\n\n'+
    '| Metric | Limit | Floating-point coefficients | Quantized coefficients |\n|---|---:|---|---|\n'+rows+
    '\n\n'+dspMaskReferenceText(ref)+'\n';
}

function dspMaskHtml(mask,ref){
  const heading = '<section class="ic-box"><h3>Frequency mask verification</h3>';
  if(mask.issues.length) return heading+'<p>'+esc(mask.issues.join(' '))+'</p></section>';
  const rows = dspMaskRows(mask).map(row=>'<tr><td>'+esc(row.metric)+'</td><td>'+row.op+' '+icFmt(row.limit)+' dB</td>'+
    [0,1].map(i=>'<td>'+esc(dspMaskValue(row,i))+'</td>').join('')+'</tr>').join('');
  const bands = mask.bands.length ? '<details><summary>All '+mask.bands.length+' folding bands</summary>'+
    '<div class="scroll-x"><table class="pb-table"><thead><tr><th>Input band (Hz)</th><th>Floating-point worst</th><th>Quantized worst</th></tr></thead><tbody>'+
    mask.bands.map(band=>'<tr><td>'+icFmt(band.start)+'–'+icFmt(band.end)+'</td>'+
      band.worst.map(value=>'<td>'+icFmt(value.db)+' dB · '+icFmt(value.inputHz)+' → '+icFmt(value.foldedHz)+' Hz</td>').join('')+
      '</tr>').join('')+'</tbody></table></div></details>' : '';
  return heading+'<p>'+esc(dspMaskCoverage(mask))+' Sampled frequency-response estimates.</p>'+
    '<div class="scroll-x"><table class="pb-table"><thead><tr><th>Metric</th><th>Limit</th><th>Floating-point coefficients</th>'+
    '<th>Quantized coefficients</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    '<p>'+esc(dspMaskReferenceText(ref))+'</p>'+bands+'</section>';
}
