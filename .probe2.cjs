const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole(); const errs=[];
vc.on('error',e=>errs.push(String(e)));
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc});
const w=dom.window;
setTimeout(()=>{
  const out=w.eval(`
    const q=['mp>1500','density < 5','refractory','Fe Ni Cu','about 8','mp between 500 and 1000','group 17','period 2','cas 7440-42-9','half life 5000 years','densest','liquid at 25 C','ferromagnetic','bandgap about 1.1 eV','z 26','not transition metal','work function 4.5','lattice 5.43','mp 1000 C','atomic number 20-30','third ionization energy','everything except mercury','melting point above 1000','rare earth','supercapacitor','steel'];
    let res=q.map(x=>x+' -> '+ELEMENTS.filter(e=>matches(e,x)).length);
    res.join('\\n');
  `);
  console.log(out);
  console.log('\n--- unit conversion ---');
  console.log(w.eval(`['mp 1000C='+unitConvert('mp',1000,'C'),'res 1.7e-8 ohmm='+unitConvert('res',1.7e-8,'ohm m'),'i1 500 kJ/mol ->ev='+unitConvert('i1',500,'kJ/mol'),'rho 8 g/cm3='+unitConvert('rho',8,'g/cm3'),'half_y 5000yr='+unitConvert('half_y',5000,'yr')].join(', ')`));
  console.log('\n--- data spot checks ---');
  console.log(w.eval(`ELEMENTS.filter(e=>['W','C','He','Hg','Au','Fe','Li','U','Tc','Pg'].includes(e.s)).map(e=>JSON.stringify({s:e.s,mp:e.mp,bp:e.bp,rho:e.rho,en:e.en,i1:e.i1,cat:e.cat,grp:e.grp,blk:e.blk,phase:e.phase,natural:e.natural,stable:e.stable,half_y:e.half_y})).join('\\n')`));
  console.log('\nerrors:',errs.slice(0,5));
},900);
