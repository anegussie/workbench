const fs = require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const html = fs.readFileSync('periodic-table.html','utf8')
  .replace('<script src="elements.js"></script>', '<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const vc = new VirtualConsole();
const logs=[];
vc.on('error', e=>logs.push('ERROR: '+e));
vc.on('log', m=>logs.push('LOG: '+m));
const dom = new JSDOM(html, { runScripts: 'dangerously', virtualConsole: vc });
const doc = dom.window.document;
setTimeout(()=>{
  const pt = doc.getElementById('pt');
  console.log('cells:', pt.children.length);
  console.log('count:', doc.getElementById('count').textContent);
  console.log('legend:', doc.getElementById('legend').children.length);
  console.log('colorBy options:', doc.getElementById('colorBy').children.length);
  logs.slice(0,20).forEach(l=>console.log(l));
  // check tab views render
  const tabs=['table','trends','chem','eng','mats','phys','tools','data'];
  tabs.forEach(t=>{
    try { dom.window.state.tab=t; dom.window.renderAll?.(); } catch(e){}
  });
}, 800);
