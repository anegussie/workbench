const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  console.log(w.eval("(function(){return ELEMENTS.slice(0,6).map(e=>e.s+': '+JSON.stringify(e.cas)).join('\\n')})()"));
  console.log(w.eval("(function(){return JSON.stringify(ELEMENTS.filter(e=>String(e.cas||'').replace(/[^0-9]/g,'').startsWith('7440429')).map(e=>e.s))})()"));
},900);
