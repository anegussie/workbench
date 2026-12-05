const fs=require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',url:'http://localhost/p.html'});
const w=dom.window;
setTimeout(()=>{
  const out=w.eval(`(function(){
    const f=(k,n)=>ELEMENTS.filter(e=>isNum(e[k])).sort((a,b)=>b[k]-a[k]).slice(0,n).map(e=>e.s+' '+e[k]+' ('+e[k]+')').join(', ');
    return ['neel: '+f('neel',8),
      'specact top: '+f('specact',6),
      'rws top: '+f('rws',5),
      'mvol top: '+f('mvol',5),
      'rich top: '+f('rich',4),
      'fermi top: '+f('fermi',3),
      'mu_chi top:'+f('mu_chi',3),
      'photo_l top:'+f('photo_l',3),
      'wfk top:'+f('wfk',3),
      'sound top:'+f('sound',3),
      'tensile top:'+f('tensile',3),
      'cost max:'+f('cost',3),
      'prod max:'+f('prod',3)].join('\\n');
  })()`);
  console.log(out);
},900);
