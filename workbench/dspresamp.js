// Causal rational resampling. Output m is the filtered sample at clock tick m*Q.
function dspResampleRatio(fsIn,fsOut){
  const exactRate = fs=>Number.isSafeInteger(Math.round(fs)) && fs>0 &&
    Math.abs(fs-Math.round(fs))<=Math.max(1e-9,Math.abs(fs)*1e-10) && Math.round(fs)>0;
  if(!exactRate(fsIn) || !exactRate(fsOut)) throw Error('Polyphase conversion requires whole-Hz input and output rates.');
  let a = Math.round(fsOut), b = Math.round(fsIn);
  const output = a, input = b;
  while(b){ const remainder = a%b; a=b; b=remainder; }
  return {P:output/a,Q:input/a,fsIn:input,fsOut:output};
}

function dspResampleDesign(s,fsIn){
  const {P,Q,fsOut} = dspResampleRatio(fsIn,s.resamp.fOut);
  const {passHz,stopHz,tapsPerPhase,beta} = s.resamp;
  const nyquist = Math.min(fsIn,fsOut)/2;
  const stop = stopHz===0 ? nyquist : stopHz;
  if(!(passHz>0 && passHz<stop && stop<=nyquist))
    throw Error('The resampler requires 0 < passband edge < stopband edge ≤ lower Nyquist.');
  if(!Number.isInteger(tapsPerPhase) || tapsPerPhase<4 || tapsPerPhase>128 || P>1024 || Q>1024 ||
    P*tapsPerPhase>32768 || !Number.isFinite(beta) || beta<0 || beta>20)
    throw Error('Use a reduced ratio up to 1024 per side, 4–128 taps per phase, at most 32,768 coefficients and Kaiser β from 0 to 20.');
  const highRate = Math.round(fsIn)*P, length=P*tapsPerPhase, mid=(length-1)/2;
  if(!Number.isSafeInteger(highRate)) throw Error('The internal interpolation clock exceeds the exact integer range.');
  const cutoff = (passHz+stop)/2, normalized = cutoff/highRate;
  const denominator = dspBesselI0(beta);
  const prototype = Float64Array.from({length},(_,i)=>{
    const k = i-mid, phase = 2*Math.PI*normalized*k;
    const position = k/mid, window = dspBesselI0(beta*Math.sqrt(Math.max(0,1-position*position)))/denominator;
    return (k===0 ? 2*normalized : Math.sin(phase)/(Math.PI*k))*window;
  });
  const dc = prototype.reduce((sum,h)=>sum+h,0)/P;
  const scale = 2**(s.bitsCoef-1);
  const integers = new Int32Array(length);
  for(let i=0;i<length;i++){
    prototype[i] /= dc;
    integers[i] = Math.min(scale-1,Math.max(-scale,Math.round(prototype[i]*scale)));
  }
  return {kind:'resamp',name:'Polyphase Resampler ('+P+'/'+Q+')',P,Q,fsIn,fsOut,highRate,passHz,
    stopHz:stop,prototype,integers,scale,tapsPerPhase,bits:s.bitsIn,
    delayMs:1000*mid/highRate,macsM:tapsPerPhase*fsOut/1e6};
}

function dspResampleStream(stage,fixed,accumulate,finishSample){
  const {P,Q,tapsPerPhase,prototype,integers,fsOut} = stage;
  const taps = fixed ? Array.from(integers,BigInt) : prototype;
  const zero = fixed ? 0n : 0;
  const history = Array(tapsPerPhase).fill(zero);
  let consumed=0, index=0, tick=0, closed=false;
  const insert = (sample,limit,output)=>{
    history[consumed%tapsPerPhase]=sample;
    consumed++;
    const end = Math.min(consumed*P,limit);
    for(;tick<end;tick+=Q,index++){
      const phase = tick%P;
      let h = (consumed-1)%tapsPerPhase, sum = zero;
      for(let k=phase;k<taps.length;k+=P){
        const next = sum+taps[k]*history[h];
        sum = fixed ? accumulate(next,index) : next;
        h = h===0 ? tapsPerPhase-1 : h-1;
      }
      output.push(fixed ? finishSample(sum,index) : sum);
    }
  };
  return {
    process(samples){
      if(closed) throw Error('Start a new resampler before processing after flush.');
      const firstIndex=index, output=[];
      for(const sample of samples) insert(sample,Infinity,output);
      return {samples:output,firstIndex,startSeconds:firstIndex/fsOut};
    },
    flush(includeTail=false){
      const firstIndex=index, output=[];
      if(!closed && includeTail && consumed){
        const end = (consumed-1)*P+taps.length;
        while(tick<end) insert(zero,end,output);
      }
      closed=true;
      return {samples:output,firstIndex,startSeconds:firstIndex/fsOut};
    }
  };
}

// Evaluate the desired passband branch. The full image and alias mask uses the prototype spectrum.
function dspResampleGain(stage,freq,quantized){
  const taps = quantized ? stage.integers : stage.prototype;
  const angle = 2*Math.PI*freq/stage.highRate;
  const cw=Math.cos(angle), sw=Math.sin(angle);
  let re=0, im=0;
  for(let k=taps.length-1;k>=0;k--){
    const prior=re;
    re=taps[k]+re*cw-im*sw;
    im=prior*sw+im*cw;
  }
  return Math.hypot(re,im)/(stage.P*(quantized?stage.scale:1));
}

function dspResampleVerify(s,stage){
  const count = 2**Math.ceil(Math.log2(Math.max(65536,8*stage.prototype.length)));
  const df = stage.highRate/count, highNyquist = stage.highRate/2;
  const fold = (f,rate)=>{ const wrapped=f%rate; return Math.min(wrapped,rate-wrapped); };
  const metric = (name,limit,minimum,points)=>({name,limit,minimum,points});
  const masks = [false,true].map(quantized=>{
    const re = new Float64Array(count), im = new Float64Array(count);
    for(let k=0;k<stage.prototype.length;k++) re[k]=quantized ? stage.integers[k]/stage.scale : stage.prototype[k];
    dspFftRadix2(re,im);
    const toDb = amplitude=>20*Math.log10(Math.max(1e-14,amplitude));
    const scan = (lo,hi,abs=false)=>{
      if(hi<lo) return null;
      let worst = null, minDb=Infinity, maxDb=-Infinity;
      const keep = (freq,value)=>{
        minDb=Math.min(minDb,value);
        maxDb=Math.max(maxDb,value);
        const db = abs ? Math.abs(value) : value;
        if(!worst || db>worst.db) worst={freq,db};
      };
      for(const end of [lo,hi]) keep(end,toDb(dspResampleGain(stage,end,quantized)));
      for(let i=Math.ceil(lo/df);i<=Math.floor(hi/df);i++)
        keep(i*df,toDb(Math.hypot(re[i],im[i])/stage.P));
      return {...worst,rippleDb:maxDb-minDb};
    };
    const attenuation = point=>point && {...point,db:-point.db,outputHz:fold(point.freq,stage.fsOut)};
    const pass = scan(0,stage.passHz,true);
    const stop = attenuation(scan(stage.stopHz,highNyquist));
    const alias = stage.fsOut<stage.fsIn ? attenuation(scan(stage.fsOut/2,stage.fsIn/2)) : null;
    let image = null;
    for(let k=1;k<=Math.floor((highNyquist+stage.passHz)/stage.fsIn);k++){
      const center=k*stage.fsIn, lo=center-stage.passHz, hi=Math.min(center+stage.passHz,highNyquist);
      const point = attenuation(scan(lo,hi));
      if(point && (!image || point.db<image.db)) image={...point,sourceHz:fold(point.freq,stage.fsIn)};
    }
    return {pass,stop,alias,image};
  });
  const rows = [
    metric('Passband deviation',s.chain.rippleDb,false,masks.map(mask=>mask.pass)),
    metric('Prototype stopband attenuation',s.resamp.attenDb,true,masks.map(mask=>mask.stop)),
    metric('Downsampling alias attenuation',s.resamp.attenDb,true,masks.map(mask=>mask.alias)),
    metric('Interpolation image attenuation',s.resamp.attenDb,true,masks.map(mask=>mask.image))
  ].filter(row=>row.points[0]);
  return {rows,df,highNyquist};
}

function dspResampleCheck(s,stage,sweep=dspResampleVerify(s,stage)){
  const plan = {stages:[stage]};
  const scale=2**(s.bitsIn-1);
  const nearEdge=stage.passHz*0.98;
  const duration=Math.max(256,Math.floor(stage.fsIn/10));
  const record=Float64Array.from({length:Math.min(16384,duration)},(_,i)=>0.75*Math.sin(2*Math.PI*nearEdge*i/stage.fsIn));
  const blocks=[1,7,64,19,2,113,3];
  const runs=[false,true].map(fixed=>{
    const single=dspStreamRun(s,plan,record,fixed).samples;
    const split=dspStreamRun(s,plan,record,fixed,blocks).samples;
    return {length:single.length,match:single.length===split.length && single.every((value,i)=>value===split[i])};
  });
  const frequencies=[nearEdge,...sweep.rows.filter(row=>/alias|image/.test(row.name)).map(row=>{
    const point=row.points[1];
    return point.sourceHz ?? point.freq;
  })];
  const references=frequencies.map(frequency=>{
    const raw=Array.from({length:192},(_,i)=>Math.round(0.75*scale*Math.cos(2*Math.PI*frequency*i/stage.fsIn)));
    const gold=dspReferenceStream(s,plan,raw);
    const fixed=dspStreamRun(s,plan,raw.map(value=>value/scale),true,blocks).samples;
    const firstMismatch=gold.findIndex((value,i)=>value!==fixed[i]*scale);
    return {frequency,count:gold.length,match:gold.length===fixed.length && firstMismatch<0,firstMismatch};
  });
  return {nearEdge,inputs:record.length,outputs:runs[0].length,blocks,
    floatMatch:runs[0].match,fixedMatch:runs[1].match,references,match:references.every(ref=>ref.match)};
}

function dspResampleEvidence(s,stage){
  const sweep=dspResampleVerify(s,stage), check=dspResampleCheck(s,stage,sweep);
  const fmt=(n,unit)=>icFmt(n)+' '+unit;
  const points=sweep.rows.map(row=>[row.name,(row.minimum?'≥ ':'≤ ')+fmt(row.limit,'dB'),...row.points.map(point=>{
    const margin=row.minimum ? point.db-row.limit : row.limit-point.db;
    const tone=point.sourceHz==null ? fmt(point.freq,'Hz') : fmt(point.sourceHz,'Hz')+' input, '+fmt(point.freq,'Hz')+' image';
    return fmt(point.db,'dB')+' at '+tone+(point.outputHz==null?'':' → '+fmt(point.outputHz,'Hz'))+
      ' · '+(margin>=0?'Pass':'Fail')+' · '+fmt(Math.abs(margin),'dB')+(margin>=0?' margin':' shortfall');
  })]);
  const details=[
    'The '+stage.P+'/'+stage.Q+' stage converts '+fmt(stage.fsIn,'Hz')+' to '+fmt(stage.fsOut,'Hz')+
      ' with '+fmt(stage.delayMs,'ms')+' of filter delay.',
    'Passband DC–'+fmt(stage.passHz,'Hz')+' showed peak-to-peak ripple of '+fmt(sweep.rows[0].points[0].rippleDb,'dB')+
      ' with floating-point coefficients and '+fmt(sweep.rows[0].points[1].rippleDb,'dB')+' with quantized coefficients.',
    'Sampled prototype response with '+fmt(sweep.df,'Hz')+' bin spacing. Alias and image levels are relative to the input tone.',
    'The stage starts with zero history and emits ⌈input samples × P/Q⌉ samples, with no tail appended. Output sample m has timestamp m/fₒ relative to the stage input.',
    'A '+fmt(check.nearEdge,'Hz')+' tone gave '+check.outputs+' output samples from '+check.inputs+' inputs. Irregular blocks of '+check.blocks.join(', ')+
      ' samples '+(check.floatMatch && check.fixedMatch?'matched the one-block output in floating and fixed point.':'differed from the one-block output.'),
    ...check.references.map(ref=>'At '+fmt(ref.frequency,'Hz')+', the independent zero-stuff, convolve and decimate reference '+
      (ref.match?'matched all '+ref.count+' fixed-point samples.':
        'failed to match at '+(ref.firstMismatch<0?'the output count':'output sample '+ref.firstMismatch)+'.'))
  ];
  const failed=!check.floatMatch||!check.fixedMatch||!check.match||
    sweep.rows.some(row=>row.points.some(p=>row.minimum?p.db<row.limit:p.db>row.limit));
  return {points,details,failed};
}
