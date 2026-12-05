const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  const out=w.eval(`(function(){
    const keys=['cas','uses','processes','compounds','reactivity','safety','supply','recycle','material','gold','disc','disc_by','iso_notes','cs','mag','ov','ec','half','summary','name_why','discovery'];
    return keys.map(k=>k+': '+ELEMENTS.filter(e=>e[k]&&String(e[k]).length>1).length+'/118').join('\\n');
  })()`);
  console.log(out);
  console.log(w.eval("(function(){const n=ELEMENTS.filter(e=>!e.cas).map(e=>e.s);return 'no cas: '+n.slice(0,60).join(', ')+' ... total '+n.length})()"));
},900);
