const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole(); const errs=[];
vc.on('error',e=>errs.push(String(e)));
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc,url:'http://localhost/periodic-table.html'});
const w=dom.window;
setTimeout(()=>{
  w.eval('switchTab("data")');
  const txt=w.document.getElementById('data-view').textContent;
  const m=txt.match(/.{0,120}NaN.{0,120}/g);
  console.log(m);
  // element dossiers for a few tricky elements
  ['H','He','Fe','C','U','Og','Tc','Fr','La','Ac'].forEach(s=>{
    try{
      const el=w.eval('BY_S.get("'+s+'")');
      w.eval('showDetail(elByZ('+el.z+'))');
      const t=w.document.getElementById('db').textContent;
      const bad=t.match(/.{0,60}(NaN|undefined|null).{0,60}/g);
      console.log(s, bad?('BAD '+bad.slice(0,2)):'ok', '| len', t.length);
    }catch(e){console.log(s,'ERR',e.message);}
  });
},1200);
