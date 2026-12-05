const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole(); const errs=[];
vc.on('error',e=>errs.push(String(e)));
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc,url:'http://localhost/periodic-table.html'});
const w=dom.window;
setTimeout(()=>{
  ['trends','chem','eng','mats','phys','tools','data'].forEach(t=>{
    try{ w.eval('switchTab("'+t+'")'); }catch(e){ console.log('TAB ERROR',t,e.message); }
  });
  ['trends-view','chem-view','eng-view','mats-view','phys-view','tools-view','data-view'].forEach(id=>{
    const txt=w.document.getElementById(id).textContent;
    const hits=txt.match(/NaN|undefined|\bnull\b|-0\b|\d{20}/g);
    console.log(id,'hits:',hits?hits.slice(0,6):'none');
  });
  // exercise some calculators
  console.log('\ncalc probes:');
  console.log(w.eval(`typeof renderTools, typeof exportCSV, typeof toKelvinRaw, typeof convertUnit, typeof parseFormula, typeof alloyMix || 'missing'`));
  console.log('errors:',errs.slice(0,10));
},1500);
