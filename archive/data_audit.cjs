const puppeteer=require('puppeteer');
(async()=>{
 const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
 const p=await b.newPage(); await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
 const out=await p.evaluate(()=>{
   const bad=[];
   ELEMENTS.forEach(e=>{
     const f=(c,msg)=>{ if(c) bad.push(e.s+': '+msg); };
     if(isNum(e.mp)&&isNum(e.bp)&&e.mp>e.bp) f(1,'mp('+e.mp+') > bp('+e.bp+')');
     if(isNum(e.bp)&&isNum(e.crit_k)&&e.crit_k<e.bp) f(1,'crit_k('+e.crit_k+') < bp('+e.bp+')');
     if(isNum(e.triple_k)&&isNum(e.mp)&&e.triple_k<e.mp-50) f(1,'triple_k('+e.triple_k+') < mp('+e.mp+')');
     if(isNum(e.sub)&&isNum(e.bp)&&e.sub<e.bp&&e.phase==='solid') f(1,'sub('+e.sub+') < bp('+e.bp+')');
     if(e.phase==='gas'&&(!isNum(e.bp))) f(1,'gas with no boiling point');
     if(isNum(e.hf)&&e.hf<0) f(1,'negative heat of fusion '+e.hf);
     if(isNum(e.hv)&&e.hv<0) f(1,'negative hv '+e.hv);
     if(isNum(e.tc)&&e.tc<=0) f(1,'tc <= 0');
     if(isNum(e.rho)&&e.rho<=0) f(1,'rho <= 0');
     if(isNum(e.rho_gas)&&isNum(e.rho)&&e.phase==='solid'&&e.rho_gas>e.rho) f(1,'rho_gas('+e.rho_gas+') > rho('+e.rho+')');
     if(isNum(e.bandgap)&&e.cat!=='nonmetal'&&e.cat!=='metalloid'&&e.cat!=='halogen') f(1,'bandgap '+e.bandgap+' on '+e.cat+' '+e.s);
     if(isNum(e.lat)&&e.lat<50) f(1,'lattice constant '+e.lat+' pm suspiciously small');
     if(isNum(e.young)&&isNum(e.shear)&&e.shear>e.young) f(1,'shear('+e.shear+') > young('+e.young+')');
     if(isNum(e.young)&&isNum(e.bulk)&&e.bulk>e.young) f(1,'bulk('+e.bulk+') > young('+e.young+')');
     if(isNum(e.poisson)&&(e.poisson<0||e.poisson>0.5)) f(1,'poisson '+e.poisson);
     if(isNum(e.sound)&&isNum(e.bulk)&&isNum(e.shear)){const v=Math.sqrt((e.bulk+4*e.shear/3)/(e.rho*1000));if(v>3*e.sound||v<e.sound/3)f(1,'sound '+e.sound+' vs elastic estimate '+Math.round(v));}
     if(isNum(e.i1)&&e.i1<3.5) f(1,'i1 '+e.i1+' low');
     if(isNum(e.wf)&&isNum(e.i1)&&e.wf>e.i1) f(1,'work function '+e.wf+' > i1 '+e.i1);
     if(e.grp===0) f(1,'group 0 assignment');
     if(isNum(e.m)&&e.m<1) f(1,'mass '+e.m);
     if(!e.natural && e.stable===false && !isNum(e.half_y)) f(1,'synthetic without half-life');
     if(isNum(e.en)&&e.en>3.5) f(1,'en '+e.en);
     if(isNum(e.mohs)&&e.mohs>10) f(1,'mohs '+e.mohs);
   });
   return {count:bad.length, bad};
 });
 console.log(out.bad.join('\n')); console.log('total anomalies:',out.count);
 await b.close();
})().catch(e=>console.error('ERR',e.message));
