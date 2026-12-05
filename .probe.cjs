const fs=require('fs');
const { JSDOM, VirtualConsole } = require('/opt/homebrew/lib/node_modules/jsdom');
const vc=new VirtualConsole(); const errs=[];
vc.on('error',e=>errs.push(String(e)));
const html=fs.readFileSync('periodic-table.html','utf8').replace('<script src="elements.js"></script>','<script>'+fs.readFileSync('elements.js','utf8')+'</script>');
const dom=new JSDOM(html,{runScripts:'dangerously',virtualConsole:vc});
const w=dom.window;
setTimeout(()=>{
  const q=['mp>1500','density < 5','refractory','Fe Ni Cu','about 8','mp between 500 and 1000','group 17','period 2','cas 7440-42-9','half life 5000 years','densest','liquid at 25 C','ferromagnetic','bandgap about 1.1 eV','z 26','not transition metal','work function 4.5','lattice 5.43','mp 1000 C','atomic number 20-30','third ionization energy','everything except mercury'];
  for(const query of q){
    try{
      const n=ELEMENTS.filter(e=>matches(e,query)).length;
      console.log(query.padEnd(28),'->',n);
    }catch(e){console.log('QUERY ERROR',query,e.message);}
  }
  console.log('\n--- unit conversions ---');
  console.log('mp 1000 C ->', unitConvert('mp',1000,'C'));
  console.log('res 1.7e-8 ohm m ->', unitConvert('res',1.7e-8,'ohm m'));
  console.log('ie 500 kJ/mol ->', unitConvert('i1',500,'kJ/mol'));
  console.log('rho 8 g/cm3 ->', unitConvert('rho',8,'g/cm3'));
  console.log('half life 5000 yr ->', unitConvert('half_y',5000,'yr'));
  console.log('\n--- element sanity checks ---');
  const check=[['W','mp'],['C','mp'],['He','bp'],['Hg','mp'],['Au','dens'],['Fe','rho']];
  ELEMENTS.slice(0,3).forEach(e=>{});
  console.log('keys sample:', Object.keys(ELEMENTS[0]).join(','));
  console.log('PROPS count:', Object.keys(PROPS).length);
},900);
