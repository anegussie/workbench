// The same stage plan drives the pipeline, sandbox and generated implementations.
function dspCicConfiguration(m){
  const read = (value,fallback,min,max)=>Number.isFinite(value) ? Math.max(min,Math.min(max,Math.round(value))) : fallback;
  return {r:read(m.r,8,2,1024),n:read(m.nStages,3,1,8),delay:read(m.mDelay,1,1,2)};
}

function dspStreamPlan(s, target='chain'){
  const stages = [];
  let fs = s.fs, timeOffset = 0, resampleError;
  const chain = target==='chain', m = s.multi;
  if(target==='cic' || (chain && s.chain.useCic)){
    const {r,n,delay} = dspCicConfiguration(m);
    const span = r*delay, gain = BigInt(span)**BigInt(n);
    stages.push({kind:'cic',name:'CIC Decimator (R='+r+', N='+n+')',r,n,delay,gain,
      fsIn:fs,fsOut:fs/r,bits:s.bitsIn+Math.ceil(n*Math.log2(span)),
      delayMs:500*n*(span-1)/fs,macsM:0});
    timeOffset += (r-1)/fs;
    fs /= r;
  }
  const issues = [];
  if((chain && s.chain.useFir) || target==='fir' || target==='both'){
    const cic = stages[0]?.kind==='cic' ? stages[0] : null;
    const fir = dspEvaluateFir(cic ? {...s,fs,multi:{...m,r:cic.r,nStages:cic.n,mDelay:cic.delay}} : s,cic?.fsIn);
    if(Math.max(s.fir.fp,s.fir.fsb)>=fs/2) issues.push('FIR edges must be below '+fs/2+' Hz at this stage.');
    stages.push({kind:'fir',name:'FIR ('+fir.N+' taps)',fir,fsIn:fs,fsOut:fs,bits:s.bitsIn,
      delayMs:fir.groupDelayMs,macsM:fir.nonZeroTaps*fs/1e6});
  }
  if((chain && s.chain.useIir) || target==='iir' || target==='both'){
    const iir = dspEvaluateIir({...s,fs}), scale = 2**iir.fracQ;
    if(s.iir.fc>=fs/2) issues.push('IIR cutoff must be below '+fs/2+' Hz at this stage.');
    if(!iir.stableQ) issues.push('The quantized IIR has a pole on or outside the unit circle.');
    const bound = 2**(s.bitsCoef-1);
    const q = v=>BigInt(Math.max(-bound,Math.min(bound-1,Math.round(v*scale))));
    const sos = iir.sections.map(({b,a})=>[...b,...a.slice(1)].map(q));
    // IIR group delay at the normalization frequency, in samples at this stage.
    const refHz = s.iir.type==='hpf' ? fs/2 : s.iir.type==='bpf' ? s.iir.fc : 0;
    const gd = c=>{
      let re=0,im=0,dr=0,di=0;
      c.forEach((v,k)=>{
        const phase=2*Math.PI*k*refHz/fs, x=v*Math.cos(phase), y=v*Math.sin(phase);
        re+=x; im+=y; dr+=k*x; di+=k*y;
      });
      return (dr*re+di*im)/(re*re+im*im);
    };
    const delay = iir.sections.reduce((sum,c)=>sum+gd(c.b)-gd(c.a),0);
    stages.push({kind:'iir',name:'IIR SOS ('+sos.length+' biquads)',iir,sos,scale,fsIn:fs,fsOut:fs,bits:s.bitsIn,
      refHz,delayMs:Number.isFinite(delay)?1000*delay/fs:null,macsM:sos.length*5*fs/1e6});
  }
  if(chain && s.chain.useResamp){
    try{
      const stage=dspResampleDesign(s,fs);
      stages.push(stage);
      fs=stage.fsOut;
    }catch(err){
      resampleError=err.message;
      issues.push(resampleError);
    }
  }
  return {stages,fsOut:fs,issues,timeOffset,resampleError};
}

function dspDivide(value, divisor, mode){
  let q = value/divisor, rem = value%divisor;
  if(rem<0n){ q--; rem += divisor; }
  return mode!=='trunc' && (2n*rem>divisor || (2n*rem===divisor && (q&1n)!==0n)) ? q+1n : q;
}

function dspStreamRun(s, plan, samples, fixed, blocks, warmup=0, observe){
  if(plan.resampleError) throw Error(plan.resampleError);
  const scale = 2**(s.bitsIn-1), overflows = [];
  let count = 0, values = samples;
  const limit = (v,bits,stage,index)=>{
    const wrapped = BigInt.asIntN(bits,v);
    if(wrapped===v) return v;
    if(index>=warmup){
      count++;
      if(!overflows.some(event=>event.stage===stage)) overflows.push({stage,index:index-warmup});
    }
    const max = 1n<<BigInt(bits-1);
    return s.sandbox.sat ? (v<0n ? -max : max-1n) : wrapped;
  };
  const round = s.sandbox.round;
  const sample = (v,stage,i)=>limit(v,s.bitsIn,stage,i);
  if(fixed) values = Array.from(values,(v,i)=>{
    const scaled = v*scale, lo = Math.floor(scaled);
    const integer = round==='trunc' || scaled-lo<0.5 || (scaled-lo===0.5 && lo%2===0) ? lo : lo+1;
    return sample(BigInt(integer),'Input',i);
  });
  // Observe the actual stream after quantization and each rate change.
  const probe=stage=>{
    if(observe) observe(stage,Float64Array.from(values,v=>fixed?Number(v)/scale:v).subarray(warmup));
  };
  probe(null);
  for(const stage of plan.stages){
    if(stage.kind==='cic'){
      const {r,n,delay,gain,bits} = stage;
      const out = [];
      if(fixed){
        const integrators = Array(n).fill(0n);
        const comb = Array.from({length:n},()=>Array(delay).fill(0n));
        for(let i=0;i<values.length;i++){
          let v = values[i];
          for(let k=0;k<n;k++) v = integrators[k] = BigInt.asIntN(bits,integrators[k]+v);
          if(i%r!==r-1) continue;
          const slot = out.length%delay;
          for(let k=0;k<n;k++){
            const old = comb[k][slot];
            comb[k][slot] = v;
            v = BigInt.asIntN(bits,v-old);
          }
          out.push(sample(dspDivide(v,gain,round),stage.name,out.length));
        }
      }else{
        // Cascaded moving sums give the finite impulse response without integrator cancellation.
        const span = r*delay;
        for(let k=0;k<n;k++){
          const filtered = new Float64Array(values.length);
          let sum = 0;
          for(let i=0;i<values.length;i++){
            sum += values[i]-(i>=span ? values[i-span] : 0);
            filtered[i] = sum/span;
          }
          values = filtered;
        }
        for(let i=r-1;i<values.length;i+=r) out.push(values[i]);
      }
      values = out;
    }else if(stage.kind==='fir'){
      const weights = fixed ? stage.fir.hInt.map(BigInt) : stage.fir.h;
      const divisor = 1n<<BigInt(s.bitsCoef-1);
      values = Array.from(values,(_,i)=>{
        let acc = fixed ? 0n : 0;
        for(let k=0;k<weights.length && k<=i;k++){
          const next = acc+weights[k]*values[i-k];
          acc = fixed ? limit(next,s.bitsAcc,stage.name,i) : next;
        }
        return fixed ? sample(dspDivide(acc,divisor,round),stage.name,i) : acc;
      });
    }else if(stage.kind==='resamp'){
      if(Math.ceil(values.length*stage.P/stage.Q)>131072)
        throw Error('Reduce the input record to keep polyphase output at or below 131,072 samples.');
      const divisor=BigInt(stage.scale);
      const processor=dspResampleStream(stage,fixed,
        (value,i)=>limit(value,s.bitsAcc,stage.name,i),
        (value,i)=>sample(dspDivide(value,divisor,round),stage.name,i));
      if(blocks?.length){
        const out=[];
        for(let i=0,b=0;i<values.length;b++){
          const size=blocks[b%blocks.length];
          if(!Number.isSafeInteger(size) || size<1) throw Error('Block lengths must be positive integers.');
          for(const value of processor.process(values.slice(i,i+size)).samples) out.push(value);
          i+=size;
        }
        values=out;
      }else values=processor.process(values).samples;
      processor.flush();
    }else{
      const sections = fixed ? stage.sos : stage.iir.sections.map(({b,a})=>[...b,...a.slice(1)]);
      const divisor = BigInt(stage.scale);
      for(const [b0,b1,b2,a1,a2] of sections){
        let z1 = fixed ? 0n : 0, z2 = z1;
        values = Array.from(values,(x,i)=>{
          const acc = x*b0+z1;
          const y = fixed ? sample(dspDivide(limit(acc,s.bitsAcc,stage.name,i),divisor,round),stage.name,i) : acc;
          const next1 = x*b1-y*a1+z2, next2 = x*b2-y*a2;
          z1 = fixed ? limit(next1,s.bitsAcc,stage.name,i) : next1;
          z2 = fixed ? limit(next2,s.bitsAcc,stage.name,i) : next2;
          return y;
        });
      }
    }
    probe(stage);
  }
  return {samples:Float64Array.from(values,v=>fixed ? Number(v)/scale : v),count,overflows};
}

function dspStreamGain(plan, freq, quantized=false){
  let gain = 1;
  for(const stage of plan.stages){
    const w = 2*Math.PI*freq/stage.fsIn;
    if(stage.kind==='cic'){
      const d = Math.sin(w/2);
      gain *= Math.abs(d)<1e-12 ? 1 : Math.abs(Math.sin(w*stage.r*stage.delay/2)/(d*stage.r*stage.delay))**stage.n;
    }else if(stage.kind==='fir'){
      const taps = quantized ? stage.fir.hq : stage.fir.h;
      let re = 0, im = 0;
      for(let k=0;k<taps.length;k++){ re += taps[k]*Math.cos(w*k); im += taps[k]*Math.sin(w*k); }
      gain *= Math.hypot(re,im);
    }else if(stage.kind==='resamp'){
      gain *= dspResampleGain(stage,freq,quantized);
    }else{
      const sections = quantized ? stage.sos.map(([b0,b1,b2,a1,a2])=>({
        b:[b0,b1,b2].map(v=>Number(v)/stage.scale),a:[1,Number(a1)/stage.scale,Number(a2)/stage.scale]
      })) : stage.iir.sections;
      const mag = c=>Math.hypot(c[0]+c[1]*Math.cos(w)+c[2]*Math.cos(2*w),c[1]*Math.sin(w)+c[2]*Math.sin(2*w));
      for(const {b,a} of sections) gain *= mag(b)/Math.max(1e-15,mag(a));
    }
  }
  return gain;
}

function dspMeasureSpectrum(samples, fs, fft, beta, tones=[], impulse=false){
  const count = Math.min(samples.length,Math.max(16,Math.min(65536,Math.round(fft.n)||2048)));
  const empty = {spec:[],analysis:null,snrMeas:null,sinadMeas:null,enobMeas:null,sfdrMeas:null,thdMeas:null,peakMag:null};
  if(count<16) return empty;
  const n = 2**Math.ceil(Math.log2(count));
  const re = new Float64Array(n), im = new Float64Array(n);
  const win = impulse ? 'rect' : dspWindows[fft.win] ? fft.win : 'hann';
  let sum = 0, squares = 0;
  for(let i=0;i<count;i++){
    const w = dspWinVal(win,i,count,beta);
    sum += w;
    squares += w*w;
    re[i] = w*samples[i];
  }
  dspFftRadix2(re,im);
  const binHz = fs/n, spec = [];
  let peak = 1;
  for(let k=0;k<=n/2;k++){
    const mag = Math.hypot(re[k],im[k])*(impulse ? 1/0.9 : (k>0 && k<n/2 ? 2 : 1)/sum);
    spec.push({freq:k*binHz,mag,db:20*Math.log10(Math.max(1e-14,mag))});
    if(k>0 && mag>spec[peak].mag) peak = k;
  }
  const lobes = {rect:1,hann:2,hamming:2,blackman:3,bh4:4,flattop:5,kaiser:Math.ceil(Math.hypot(1,beta/Math.PI))};
  const lobe = Math.ceil(lobes[win]*n/count);
  const analysis = {win,n,count,binHz,bandwidthHz:fs/2,enbwHz:fs*squares/(sum*sum),lobe,peakHz:peak*binHz,impulse};
  const peakMag = spec[peak].mag;
  if(peakMag<=1e-12) return {...empty,spec,analysis,peakMag};
  const harmonicBins = [2,3,4,5].map(h=>{
    const k = (h*peak)%n;
    return Math.min(k,n-k);
  });
  const signalPeaks = [peak];
  for(const tone of tones){
    const center = Math.round(tone/binHz), lo = Math.max(1,center-lobe), hi = Math.min(n/2,center+lobe);
    let local = lo;
    for(let k=lo+1;k<=hi;k++) if(spec[k].mag>spec[local].mag) local=k;
    if(local>0 && signalPeaks.every(k=>Math.abs(k-local)>2*lobe)) signalPeaks.push(local);
  }
  let signal = 0, remainder = 0, harmonic = 0, spur = 0;
  for(let k=1;k<=n/2;k++){
    const mag = spec[k].mag, power = mag*mag*(k===n/2 ? 2 : 1);
    if(signalPeaks.some(center=>Math.abs(k-center)<=lobe)) signal += power;
    else{
      remainder += power;
      spur = Math.max(spur,mag);
      if(harmonicBins.some(h=>h>0 && Math.abs(k-h)<=lobe)) harmonic += power;
    }
  }
  const db = (a,b)=>10*Math.log10(Math.max(1e-28,a)/Math.max(1e-28,b));
  const sinadMeas = db(signal,remainder);
  return {spec,analysis,peakMag,sinadMeas,enobMeas:(sinadMeas-1.76)/6.0206,
    snrMeas:db(signal,remainder-harmonic),sfdrMeas:db(peakMag**2,spur**2),thdMeas:db(harmonic,signal)};
}

// Measure known generated tones by least-squares projection so non-coherent FFT leakage is not counted as signal noise.
function dspToneSinad(samples, fs, tones){
  const count=samples.length, cols=[()=>1];
  for(const freq of tones){
    const w=2*Math.PI*freq/fs;
    cols.push(i=>Math.cos(w*i),i=>Math.sin(w*i));
  }
  const n=cols.length, matrix=Array.from({length:n},()=>Array(n+1).fill(0));
  for(let i=0;i<count;i++){
    const x=cols.map(fn=>fn(i)), y=samples[i];
    for(let a=0;a<n;a++){
      matrix[a][n]+=x[a]*y;
      for(let b=0;b<n;b++) matrix[a][b]+=x[a]*x[b];
    }
  }
  for(let c=0;c<n;c++){
    let pivot=c;
    for(let r=c+1;r<n;r++) if(Math.abs(matrix[r][c])>Math.abs(matrix[pivot][c])) pivot=r;
    if(Math.abs(matrix[pivot][c])<1e-12) return null;
    [matrix[c],matrix[pivot]]=[matrix[pivot],matrix[c]];
    const scale=matrix[c][c];
    for(let j=c;j<=n;j++) matrix[c][j]/=scale;
    for(let r=0;r<n;r++) if(r!==c){
      const f=matrix[r][c];
      for(let j=c;j<=n;j++) matrix[r][j]-=f*matrix[c][j];
    }
  }
  const coeff=matrix.map(row=>row[n]);
  let signal=0,error=0;
  for(let t=0;t<tones.length;t++) signal+=(coeff[1+2*t]**2+coeff[2+2*t]**2)/2;
  for(let i=0;i<count;i++){
    const fit=coeff.reduce((sum,c,j)=>sum+c*cols[j](i),0), d=samples[i]-fit;
    error+=d*d;
  }
  return 10*Math.log10(Math.max(1e-30,signal)/Math.max(1e-30,error/count));
}

function dspReadWav(buffer){
  const view = new DataView(buffer);
  const tag = i=>String.fromCharCode(...new Uint8Array(buffer,i,4));
  if(view.byteLength<12 || tag(0)!=='RIFF' || tag(8)!=='WAVE') throw Error('Expected a little-endian RIFF/WAVE file.');
  let fmt, data;
  const end = 8+view.getUint32(4,true);
  if(end>view.byteLength) throw Error('The WAV file is truncated.');
  for(let i=12;i+8<=end;){
    const id = tag(i), size = view.getUint32(i+4,true), offset = i+8;
    if(offset+size>end) throw Error('The WAV file has a truncated chunk.');
    if(id==='fmt ' && size>=16) fmt = offset;
    if(id==='data' && !data) data = {offset,size};
    i = offset+size+(size%2);
  }
  if(!fmt || !data) throw Error('The WAV file needs format and audio data chunks.');
  const format = view.getUint16(fmt,true), channels = view.getUint16(fmt+2,true);
  const fs = view.getUint32(fmt+4,true), stride = view.getUint16(fmt+12,true);
  const bits = view.getUint16(fmt+14,true), bytes = bits/8;
  const encoding = format===1 && [8,16,24,32].includes(bits) ? 'PCM' : format===3 && [32,64].includes(bits) ? 'Float' : '';
  if(!encoding || !fs || !channels || stride!==channels*bytes || data.size%stride) throw Error('Expected complete PCM or IEEE float WAV frames.');
  const length = data.size/stride;
  if(length<16) throw Error('At least 16 audio frames are required.');
  return {fs,channels,length,encoding:encoding+' '+bits+'-bit',read(channel,start,count){
    return Float64Array.from({length:count},(_,i)=>{
      const offset = data.offset+(start+i)*stride+channel*bytes;
      if(format===3){
        const v = bits===32 ? view.getFloat32(offset,true) : view.getFloat64(offset,true);
        if(!Number.isFinite(v)) throw Error('WAV contains a non-finite sample.');
        return v;
      }
      if(bits===8) return (view.getUint8(offset)-128)/128;
      if(bits===16) return view.getInt16(offset,true)/32768;
      if(bits===32) return view.getInt32(offset,true)/2147483648;
      return (view.getUint16(offset,true)+65536*view.getInt8(offset+2))/8388608;
    });
  }};
}

function dspReadCsv(text){
  const lines = text.replace(/^\uFEFF/,'').trim().split(/\r?\n/).filter(line=>line.trim() && !line.trimStart().startsWith('#'));
  const split = (line,delimiter)=>line.trim().split(delimiter).map(field=>field.trim().replace(/^"(.*)"$/,'$1'));
  const delimiter = lines[0]?.includes(',') ? ',' : lines[0]?.includes(';') ? ';' : /\s+/;
  const rows = lines.map(line=>split(line,delimiter));
  const first = rows[0]||[];
  const hasHeader = first.some(field=>field!=='' && !Number.isFinite(Number(field)));
  const fields = hasHeader ? rows.shift() : first.map((_,i)=>'Column '+(i+1));
  if(fields.length===0 || rows.length<16) throw Error('Expected at least 16 CSV samples or rows.');
  return {fields,length:rows.length,encoding:'CSV',read(column,timeColumn,manualRate,start,count){
    const cell = (row,index)=>{
      const value = row[index];
      if(value==null || value==='' || !Number.isFinite(Number(value))) throw Error('Selected CSV columns must contain finite numbers.');
      return Number(value);
    };
    const samples = Float64Array.from({length:count},(_,i)=>cell(rows[start+i],column));
    let fs = manualRate;
    if(timeColumn>=0 && count>1){
      const dt = (cell(rows[start+count-1],timeColumn)-cell(rows[start],timeColumn))/(count-1);
      if(!(dt>0)) throw Error('CSV timestamps must increase in seconds.');
      for(let i=start+1;i<start+count;i++){
        if(Math.abs(cell(rows[i],timeColumn)-cell(rows[i-1],timeColumn)-dt)>dt*0.001)
          throw Error('CSV timestamps must be uniformly spaced within 0.1%.');
      }
      fs = 1/dt;
    }
    return {samples,fs};
  }};
}

function dspCaptureSelection(source,s){
  if(!source) return null;
  const start = Math.min(source.length-16,Math.max(0,Math.floor(s.sandbox.start)||0));
  const count = Math.max(16,Math.min(65536,Math.floor(s.sandbox.nSamp)||512,source.length-start));
  const result = source.fields ? source.read(source.column,source.timeColumn,s.fs,start,count) :
    {samples:source.read(source.column,start,count),fs:source.fs};
  return {...result,name:source.name,start:(source.origin||0)+start,encoding:source.encoding,
    channel:source.fields ? source.fields[source.column] : source.label||'Channel '+(source.column+1),
    timeColumn:source.fields?.[source.timeColumn]};
}

function dspStreamSettings(s,source){
  return source ? {...s,fs:dspCaptureSelection(source,s).fs} : s;
}

function dspWavOutput(samples,fs){
  const n = samples.length, buf = new ArrayBuffer(44+2*n), view = new DataView(buf);
  const tag = (offset,str)=>{ for(let i=0;i<str.length;i++) view.setUint8(offset+i,str.charCodeAt(i)); };
  const rate = Math.round(fs);
  if(rate<1 || rate>2147483647) throw Error('Output sample rate is outside the WAV format range.');
  tag(0,'RIFF'); view.setUint32(4,36+2*n,true); tag(8,'WAVE'); tag(12,'fmt ');
  view.setUint32(16,16,true); view.setUint16(20,1,true); view.setUint16(22,1,true);
  view.setUint32(24,rate,true); view.setUint32(28,2*rate,true);
  view.setUint16(32,2,true); view.setUint16(34,16,true);
  tag(36,'data'); view.setUint32(40,n*2,true);
  for(let i=0;i<n;i++) view.setInt16(44+i*2,Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768))),true);
  return buf;
}

function dspChainMeasurements(s,plan){
  const cic = plan.stages.find(stage=>stage.kind==='cic');
  const fir = plan.stages.find(stage=>stage.kind==='fir');
  const fp = Math.min(cic ? s.multi.fpCic : s.fir.fp,plan.fsOut*0.49);
  const db = gain=>20*Math.log10(Math.max(1e-14,gain));
  const ripple = Math.max(...Array.from({length:257},(_,i)=>Math.abs(db(dspStreamGain(plan,fp*i/256,true)))));
  const stopSamples = fir?.fir.respQ.filter(row=>row.freq>=s.fir.fsb);
  const stop = stopSamples?.length && ['lpf','ciccomp','equiripple','halfband'].includes(s.fir.type) ?
    -Math.max(...stopSamples.map(row=>row.db)) : null;
  if(!cic || fp<=0) return {fp,ripple,stop,alias:null};
  // Compare steady-state output at the same folded bin for two separate input tones.
  const length = 512, bin = Math.max(1,Math.round(0.75*fp*length/plan.fsOut));
  const frequency = bin*plan.fsOut/length;
  const aliasInput = plan.fsOut-frequency;
  if(cic.r>64) return {fp,ripple,stop,alias:null,aliasEstimate:db(dspStreamGain(plan,frequency,true))-
    db(dspStreamGain(plan,aliasInput,true)),frequency,aliasInput};
  const warmup = (fir?.fir.N||0)+Math.ceil(cic.n*cic.delay)+512;
  const amplitude = inputHz=>{
    const inputBin = Math.round(inputHz*length/plan.fsOut)%length;
    const input = Float64Array.from({length:(warmup+length)*cic.r},(_,i)=>0.8*Math.sin(2*Math.PI*inputHz*i/s.fs));
    const out = dspStreamRun(s,plan,input,true).samples;
    let re = 0, im = 0;
    for(let i=0;i<length;i++){
      const w = 2*Math.PI*inputBin*i/length;
      re += out[warmup+i]*Math.cos(w);
      im += out[warmup+i]*Math.sin(w);
    }
    return 2*Math.hypot(re,im)/length;
  };
  const inBand = amplitude(frequency), folded = amplitude(aliasInput);
  const alias = inBand>0 && folded>0 ? db(inBand/folded) : null;
  const edgeBin = Math.floor(fp*length/plan.fsOut);
  const lowBin = Math.max(1,Math.round(edgeBin/8));
  const edgeHz = edgeBin*plan.fsOut/length, referenceHz = lowBin*plan.fsOut/length;
  const edge = edgeBin>lowBin ? amplitude(edgeHz) : 0;
  const reference = edge>0 ? amplitude(referenceHz) : 0;
  const droop = reference>0 ? db(reference/edge) : null;
  return {fp,ripple,stop,alias,frequency,aliasInput,droop,edgeHz,referenceHz};
}

function dspRtlArithmetic(width,s){
  const sat = s.sandbox.sat ? 'if (value < -bound) value = -bound;\n    else if (value >= bound) value = bound-1;' : '';
  const nearest = s.sandbox.round==='trunc' ? '' :
    'if (2*rem > divisor || (2*rem == divisor && quotient[0])) quotient = quotient+1;';
  return `
  localparam integer WORK = ${width};
  typedef logic signed [WORK-1:0] wide_t;
  function automatic wide_t narrow(input wide_t value, input integer bits);
    wide_t bound;
    bound = wide_t'(1) <<< (bits-1);
    ${sat}
    narrow = (value <<< (WORK-bits)) >>> (WORK-bits);
  endfunction
  function automatic wide_t quantize(input wide_t value, input wide_t divisor);
    wide_t quotient, rem;
    quotient = value / divisor;
    rem = value % divisor;
    if (rem < 0) begin quotient = quotient-1; rem = rem+divisor; end
    ${nearest}
    quantize = quotient;
  endfunction
`;
}

function dspStreamRtl(s,target,plan=dspStreamPlan(s,target)){
  if(target==='chain' && (s.chain.useResamp || plan.stages.some(stage=>stage.kind==='resamp')))
    throw Error('Pipeline RTL supports CIC, FIR and IIR stages. Use the sandbox for polyphase resampling.');
  const w = s.bitsIn, b = s.bitsCoef, a = s.bitsAcc;
  const literal = value=>value<0 ? '-'+Math.abs(Number(value)) : String(value);
  const head = (name,input='x_in',output='y_out',validIn='valid_in',validOut='valid_out')=>`
module ${name} (
  input logic clk, rst_n, ${validIn},
  input logic signed [${w-1}:0] ${input},
  output logic ${validOut},
  output logic signed [${w-1}:0] ${output}
);
`;
  const names = {fir:'fir_axis_sym',iir:'iir_biquad_df2t',cic:'cic_decimator'};
  const parts = plan.stages.map(stage=>{
    const width = Math.max(a+3,w+b+4,stage.bits+3);
    const arithmetic = dspRtlArithmetic(width,s);
    if(stage.kind==='fir'){
      const {N,hInt} = stage.fir;
      return head(names.fir,'s_axis_tdata','m_axis_tdata','s_axis_tvalid','m_axis_tvalid')+arithmetic+`
  localparam integer N_TAPS = ${N};
  wire signed [${b-1}:0] H [0:N_TAPS-1];
${hInt.map((v,i)=>'  assign H['+i+'] = '+literal(v)+';').join('\n')}
  logic signed [${w-1}:0] history [0:N_TAPS-2];
  always @(posedge clk or negedge rst_n) begin : filter
    wide_t acc;
    if (!rst_n) begin
      m_axis_tvalid <= 0; m_axis_tdata <= 0;
      for (integer k=0; k<N_TAPS-1; k=k+1) history[k] <= 0;
    end else begin
      m_axis_tvalid <= s_axis_tvalid;
      if (s_axis_tvalid) begin
        acc = narrow(wide_t'(s_axis_tdata)*wide_t'(H[0]),${a});
        for (integer k=1; k<N_TAPS; k=k+1)
          acc = narrow(acc+wide_t'(history[k-1])*wide_t'(H[k]),${a});
        m_axis_tdata <= ${w}'(narrow(quantize(acc,wide_t'(1) <<< ${b-1}),${w}));
        history[0] <= s_axis_tdata;
        for (integer k=1; k<N_TAPS-1; k=k+1) history[k] <= history[k-1];
      end
    end
  end
endmodule
`;
    }
    if(stage.kind==='iir'){
      const coefs = stage.sos.map(([b0,b1,b2,a1,a2],i)=>`
        previous = signal_in;
        acc = narrow(previous*(${literal(b0)})+wide_t'(z1[${i}]),${a});
        signal_in = narrow(quantize(acc,wide_t'(${stage.scale})),${w});
        z1[${i}] <= ${a}'(narrow(previous*(${literal(b1)})-signal_in*(${literal(a1)})+wide_t'(z2[${i}]),${a}));
        z2[${i}] <= ${a}'(narrow(previous*(${literal(b2)})-signal_in*(${literal(a2)}),${a}));`).join('');
      return head(names.iir)+arithmetic+`
  logic signed [${a-1}:0] z1 [0:${stage.sos.length-1}], z2 [0:${stage.sos.length-1}];
  always @(posedge clk or negedge rst_n) begin : cascade
    wide_t acc, previous, signal_in;
    if (!rst_n) begin
      valid_out <= 0; y_out <= 0;
      for (integer k=0; k<${stage.sos.length}; k=k+1) begin z1[k] <= 0; z2[k] <= 0; end
    end else begin
      valid_out <= valid_in;
      if (valid_in) begin
        signal_in = wide_t'(x_in);${coefs}
        y_out <= ${w}'(signal_in);
      end
    end
  end
endmodule
`;
    }
    return head(names.cic)+arithmetic+`
  localparam integer R = ${stage.r}, N = ${stage.n}, M = ${stage.delay}, B = ${stage.bits};
  localparam wide_t GAIN = ${width}'sd${stage.gain};
  typedef logic signed [B-1:0] cic_t;
  cic_t integ [0:N-1], comb [0:N-1][0:M-1];
  logic [$clog2(R)-1:0] phase;
  always @(posedge clk or negedge rst_n) begin : decimator
    cic_t value, prior;
    if (!rst_n) begin
      phase <= 0; valid_out <= 0; y_out <= 0;
      for (integer k=0; k<N; k=k+1) begin
        integ[k] <= 0;
        for (integer j=0; j<M; j=j+1) comb[k][j] <= 0;
      end
    end else begin
      valid_out <= 0;
      if (valid_in) begin
        value = cic_t'(x_in);
        for (integer k=0; k<N; k=k+1) begin
          value = integ[k]+value;
          integ[k] <= value;
        end
        if (phase == ${Math.ceil(Math.log2(stage.r))}'d${stage.r-1}) begin
          phase <= 0;
          for (integer k=0; k<N; k=k+1) begin
            prior = value;
            value = value-comb[k][M-1];
            comb[k][0] <= prior;
            for (integer j=1; j<M; j=j+1) comb[k][j] <= comb[k][j-1];
          end
          valid_out <= 1;
          y_out <= ${w}'(narrow(quantize(wide_t'(value),GAIN),${w}));
        end else phase <= phase+1'b1;
      end
    end
  end
endmodule
`;
  });
  if(target!=='chain') return parts.join('');
  const wires = plan.stages.map((_,i)=>'  logic valid_'+i+'; logic signed ['+(w-1)+':0] data_'+i+';').join('\n');
  const instances = plan.stages.map(({kind},i)=>{
    const inValid = i ? 'valid_'+(i-1) : 'valid_in', data = i ? 'data_'+(i-1) : 'x_in';
    return '  '+names[kind]+' stage_'+i+'(clk,rst_n,'+inValid+','+data+',valid_'+i+',data_'+i+');';
  }).join('\n');
  const last = plan.stages.length-1;
  return parts.join('')+head('dsp_pipeline')+wires+'\n'+instances+'\n  assign valid_out = '+
    (last<0 ? 'rst_n && valid_in' : 'valid_'+last)+';\n  assign y_out = '+(last<0 ? 'x_in' : 'data_'+last)+';\nendmodule\n';
}

function dspRegressionVectors(s,target){
  if(target==='chain' && s.chain.useResamp)
    throw Error('Use polyphase verification for a chain with a resampling stage.');
  const plan = dspStreamPlan(s,target);
  const r = plan.stages.find(stage=>stage.kind==='cic')?.r || 1;
  const taps = plan.stages.find(stage=>stage.kind==='fir')?.fir.N || 16;
  const scale = 2**(s.bitsIn-1);
  const length = Math.min(16384,Math.max(64,(taps+16)*r,target==='chain' ? s.sandbox.nSamp : 0));
  let seed = 1337;
  const stimulus = Array.from({length},(_,i)=>{
    if(i===0) return scale-1;
    if(i<taps*r) return 0;
    if(i%7===0) return scale-1;
    if(i%7===1) return -scale;
    if(i%7===2) return 1;
    if(i%7===3) return -1;
    seed = (Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed% (2*scale))-scale;
  });
  const output = dspStreamRun(s,plan,stimulus.map(v=>v/scale),true).samples;
  return {stimulus,gold:Array.from(output,v=>v*scale),r};
}

// Standalone folded/direct RTL sums the previous delay line, rounds ties up
// and saturates the output. Flush the last input with one more valid cycle.
function dspStandaloneFirTb(s,fir){
  const {stimulus}=dspRegressionVectors(s,'fir');
  const q=BigInt(s.bitsCoef-1), bound=2**(s.bitsIn-1);
  const taps=fir.hInt.map(BigInt);
  const gold=stimulus.map((_,n)=>{
    let acc=0n;
    for(let k=0;k<taps.length && k<=n;k++) acc+=taps[k]*BigInt(stimulus[n-k]);
    const biased=BigInt.asIntN(Math.max(32,s.bitsAcc),BigInt.asIntN(s.bitsAcc,acc)+(1n<<(q-1n)));
    return Math.max(-bound,Math.min(bound-1,Number(biased>>q)));
  });
  return dspRtlTestbench(s,'fir',{stimulus:[...stimulus,0],gold:[0,...gold]},fir.sym?'fir_axis_sym':'fir_axis');
}

function dspRtlTestbench(s,target,{stimulus,gold}=dspRegressionVectors(s,target),firModule='fir_axis_sym'){
  const chain = target==='chain';
  const w = s.bitsIn, length = stimulus.length, outLength = gold.length;
  if(!outLength) return '// Reduce the decimation ratio to generate an output vector.\n';
  const assign = (name,values)=>values.map((v,i)=>'    '+name+'['+i+'] = '+v+';').join('\n');
  return `// Compile with the matching generated RTL. Stimulus includes valid gaps and reset.
\`timescale 1ns/1ps
module ${chain?'pipeline_tb':'fir_tb'};
  logic clk=0, rst_n=0, valid_in=0, valid_out;
  logic signed [${w-1}:0] x_in=0, y_out;
  logic signed [${w-1}:0] STIM [0:${length-1}], GOLD [0:${outLength-1}];
  integer got=0;
  ${chain?'dsp_pipeline':firModule} dut(clk,rst_n,valid_in,x_in,valid_out,y_out);
  always #5 clk = ~clk;
  always @(posedge clk) begin
    #1;
    if (!rst_n) begin
      if (valid_out !== 1'b0) $fatal(1,"valid during reset");
      got=0;
    end else if (valid_out) begin
      if (got>=${outLength} || y_out !== GOLD[got])
        $fatal(1,"output %0d got %0d expected %0d",got,y_out,GOLD[got]);
      got=got+1;
    end
  end
  initial begin
${assign('STIM',stimulus)}
${assign('GOLD',gold)}
    repeat (2) @(negedge clk);
    for (integer run=0; run<2; run=run+1) begin
      rst_n=1;
      for (integer i=0; i<${length}; i=i+1) begin
        if (i%5==2) begin valid_in=0; @(negedge clk); end
        valid_in=1; x_in=STIM[i]; @(negedge clk);
      end
      valid_in=0;
      repeat (5) @(negedge clk);
      if (got!=${outLength}) $fatal(1,"wrong number of outputs: %0d",got);
      rst_n=0;
      @(negedge clk);
    end
    $display("PASS: generated ${target} matches %0d golden samples per run",${outLength});
    $finish;
  end
endmodule
`;
}

function dspFirC(s,fir){
  const b = s.bitsCoef-1, w = s.bitsIn, a = s.bitsAcc;
  const bound = 2n**BigInt(a-1);
  const add = s.sandbox.sat ? `
    if (term>0 && acc>ACC_MAX-term) acc=ACC_MAX;
    else if (term<0 && acc<ACC_MIN-term) acc=ACC_MIN;
    else acc+=term;` : `
    uint64_t raw=((uint64_t)acc+(uint64_t)term)&ACC_MASK;
    acc=raw>(uint64_t)ACC_MAX ? -1-(int64_t)(ACC_MASK-raw) : (int64_t)raw;`;
  const round = s.sandbox.round==='trunc' ? '' :
    '  if (2*rem>divisor || (2*rem==divisor && q%2!=0)) ++q;\n';
  const normalize = s.sandbox.sat ? `  if (q>=limit) q=limit-1;
  if (q<-limit) q=-limit;` : `  uint64_t raw=(uint64_t)q & (uint64_t)(2*limit-1);
  q=raw>=(uint64_t)limit ? (int64_t)raw-2*limit : (int64_t)raw;`;
  return `/* Streaming fixed-point FIR. Each sample advances filter history once. */
#include <stdint.h>
#include <string.h>
#define FIR_TAPS ${fir.N}
#define ACC_MAX INT64_C(${bound-1n})
${s.sandbox.sat ? '#define ACC_MIN (-ACC_MAX-1)' : '#define ACC_MASK UINT64_C('+String(2n*bound-1n)+')'}
static const int32_t taps[FIR_TAPS]={${fir.hInt.join(', ')}};
static int32_t history[FIR_TAPS];
void dsp_fir_reset(void){ memset(history,0,sizeof(history)); }
int32_t dsp_fir_process(int32_t x){
  for (unsigned k=FIR_TAPS-1;k>0;--k) history[k]=history[k-1];
  history[0]=x;
  int64_t acc=0;
  for (unsigned k=0;k<FIR_TAPS;++k){
    int64_t term=(int64_t)taps[k]*history[k];${add}
  }
  const int64_t divisor=INT64_C(1)<<${b}, limit=INT64_C(1)<<${w-1};
  int64_t q=acc/divisor, rem=acc%divisor;
  if (rem<0){ --q; rem+=divisor; }
${round}${normalize}
  return (int32_t)q;
}
`;
}

function dspFirCTest(s,{stimulus,gold}=dspRegressionVectors(s,'fir')){
  return `/* Compile with the generated dsp-fir.c. */
#include <stdio.h>
#include <stdint.h>
#include <inttypes.h>
void dsp_fir_reset(void);
int32_t dsp_fir_process(int32_t x);
static const int32_t STIM[]={${stimulus.join(', ')}};
static const int32_t GOLD[]={${gold.join(', ')}};
int main(void){
  for (int reset=0;reset<2;++reset){
    dsp_fir_reset();
    for (unsigned i=0;i<sizeof(STIM)/sizeof(*STIM);++i){
      int32_t value=dsp_fir_process(STIM[i]);
      if (value!=GOLD[i]){ fprintf(stderr,"sample %u: %" PRId32 " != %" PRId32 "\\n",i,value,GOLD[i]); return 1; }
    }
  }
  puts("PASS: generated C FIR matches golden vectors");
  return 0;
}
`;
}

function dspReplayCapture(capture){
  const {samples,fs} = capture;
  return {name:String(capture.name||'Saved capture'),encoding:String(capture.encoding||'Saved samples'),
    origin:Number.isSafeInteger(capture.start)?capture.start:0,label:String(capture.channel||'Channel 1'),
    fs,channels:1,column:0,length:samples.length,read:(_,start,count)=>Float64Array.from(samples.slice(start,start+count))};
}
