const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/periodic-table.html'});
const w=dom.window;
setTimeout(()=>{
  w.eval('switchTab("data")');
  const txt=w.document.getElementById('data-view').textContent;
  let i=txt.indexOf('NaN');
  while(i>=0){ console.log(JSON.stringify(txt.slice(i-40,i+40))); i=txt.indexOf('NaN',i+1); }
},1200);
