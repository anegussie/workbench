const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
const queries=[
 "mp > 1000 C","mp>1500","density 8","not metal","group 17","period 2","block d","cas 7440-42-9","z 26","spin 1/2",
 "mp between 500 and 1000","19th century","except mercury","Fe Ni Cu","mp 1500K","resistivity below 1e-6 ohm m",
 "hardness above 5 mohs","young 200 GPa","half life 4.5 billion years","lattice 5.43 A","superconductor",
 "densest","melting point above 1200 C","about 8 g/cm3","work function 4.5","boiling point under 300 C","bcc iron",
 "ionic radius 100 pm","tensile strength > 200 MPa","produced more than 1 million tonnes","price under 5 $/kg",
 "discovered 1900","radius 150 pm","atomic mass 200","curie point above 800","phonon","battery","alkaline earth","rare earth"
];
setTimeout(()=>{
  for(const q of queries){
    try{
      const res=w.eval(`(function(q){const p=parseQueryCached(q);const hits=ELEMENTS.filter(e=>matches(e,q)).map(e=>e.s);return JSON.stringify({q:q,conds:p.conds,words:p.words,n:hits.length,syms:hits.slice(0,14).join(',')});})(${JSON.stringify(q)})`);
      console.log(res);
    }catch(e){console.log('ERROR',q,e.message);}
  }
},900);
