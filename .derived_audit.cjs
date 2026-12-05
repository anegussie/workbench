const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  const out=w.eval(`(function(){
    const probes=['Cu','Al','Fe','Si','W','Hg','C'];
    return probes.map(s=>{const e=BY_S.get(s);return [s,'res='+e.res,'cond='+(e.cond!==undefined?e.cond:'undef'),'tdiff='+e.tdiff,'effus='+e.effus,'accimp='+e.accimp,'skin1k='+e.skin1k,'kalpha='+e.kalpha,'nneu='+e.nneu,'ve='+e.ve,'ie_tot='+e.ie_tot].join(' | ');}).join('\\n');
  })()`);
  console.log(out);
},900);
