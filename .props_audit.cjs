const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  const out=w.eval(`Object.entries(PROPS).map(([k,p])=>k+' | '+p.label+' | '+(p.unit||'')+' | min='+p.min+' max='+p.max).join('\\n')`);
  console.log(out);
},900);
