const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole();
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc,url:'http://localhost/periodic-table.html'});
const w=dom.window;
setTimeout(()=>{
  w.eval('switchTab("data")');
  w.document.querySelectorAll('#data-view td').forEach(td=>{ if(/NaN/.test(td.textContent)) console.log('cell:',td.textContent, 'row z:', td.closest('tr').children[0].textContent); });
  // also check exported CSV headers/cols count
  console.log(w.eval('typeof exportCSV'));
  const out=w.eval(`(function(){const cols=dataColumns ? dataColumns() : null; return cols?cols.length:'no dataColumns fn';})()`);
  console.log('data columns fn:', out);
},1200);
