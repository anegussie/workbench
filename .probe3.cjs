const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole(); const errs=[];
vc.on('error',e=>errs.push(String(e)));
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc});
const w=dom.window;
setTimeout(()=>{
  ['trends','chem','eng','mats','phys','tools','data'].forEach(t=>{
    try{ w.eval('switchTab("'+t+'")'); }catch(e){ console.log('TAB ERROR',t,e.message); }
  });
  // scan rendered text for suspicious tokens
  ['trends-view','chem-view','eng-view','mats-view','phys-view','tools-view','data-view'].forEach(id=>{
    const el=w.document.getElementById(id);
    const txt=el.textContent;
    const bad=(txt.match(/NaN|undefined|null|Infinity/g)||[]).length;
    console.log(id, 'chars:', txt.length, 'bad tokens:', bad);
    if(bad) console.log('   sample:', txt.slice(0,300).replace(/\s+/g,' '));
    const m=txt.match(/.{0,60}(NaN|undefined).{0,60}/g);
    if(m) console.log('   ', m.slice(0,3));
  });
  console.log('errors so far:', errs.slice(0,10));
},1500);
