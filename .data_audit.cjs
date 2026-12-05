const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  const r=w.eval(`(function(){
    const out={};
    out.phaseConflicts = ELEMENTS.filter(e=>{
      if(e.phase==='solid' && isNum(e.mp) && e.mp < 273) return true;
      if(e.phase==='gas' && isNum(e.bp) && e.bp > 300) return true;
      if(e.phase==='liquid' && isNum(e.mp) && isNum(e.bp) && !(e.mp < 298 && 298 < e.bp)) return true;
      return false;
    }).map(e=>e.s+' '+e.phase+' mp='+e.mp+' bp='+e.bp);
    out.mpGtBp = ELEMENTS.filter(e=>isNum(e.mp)&&isNum(e.bp)&&e.mp>=e.bp).map(e=>e.s+' mp '+e.mp+' bp '+e.bp);
    out.badConfig = ELEMENTS.filter(e=>{
      const s=(e.ec||'').replace(/\\[\\s*[A-Za-z]+\\]\\s*/g,'');
      let n=0; for(const m of s.matchAll(/(\\d)([sdfp])(\\d*)/g)) n += (m[3]?+m[3]:0);
      const core = /\\[([A-Za-z]+)\\]/.exec(e.ec||'');
      let cn=0; if(core) cn = BY_S.get(core[1]) ? BY_S.get(core[1]).z : 0;
      return n + cn !== e.z;
    }).map(e=>e.s+' ec='+e.ec);
    out.badShells = ELEMENTS.filter(e=>Array.isArray(e.shells) && e.shells.reduce((a,b)=>a+b,0)!==e.z).map(e=>e.s+' shells='+e.shells.join(','));
    out.nonMonoIE = ELEMENTS.filter(e=>Array.isArray(e.ies) && e.ies.some((v,i)=>i>0&&isNum(v)&&isNum(e.ies[i-1])&&v<=e.ies[i-1])).map(e=>e.s+' '+e.ies.slice(0,5).join(','));
    out.rhoOdd = ELEMENTS.filter(e=>isNum(e.rho)&&(e.rho<=0||e.rho>23)).map(e=>e.s+' '+e.rho);
    out.enOdd = ELEMENTS.filter(e=>isNum(e.en)&&(e.en<0.5||e.en>4.2)).map(e=>e.s+' '+e.en);
    out.tcOdd = ELEMENTS.filter(e=>isNum(e.tc)&&(e.tc<=0||e.tc>600)).map(e=>e.s+' '+e.tc);
    out.missingPhase = ELEMENTS.filter(e=>!e.phase).map(e=>e.s);
    out.noPos = ELEMENTS.filter(e=>!POS[e.z]).map(e=>e.s);
    out.count = ELEMENTS.length;
    out.props = Object.keys(PROPS).length;
    out.propsWithNaNRange = Object.keys(PROPS).filter(k=>!(isNum(PROPS[k].min)&&isNum(PROPS[k].max)));
    return JSON.stringify(out,null,1);
  })()`);
  console.log(r);
},900);
