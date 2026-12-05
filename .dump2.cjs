const fs=require('fs');eval(fs.readFileSync('elements.js','utf8').replace(/^const /gm,'var '));
for (const s of ['Po','Rn','Ra','Ta','C','Kr','Fe','Cu','Al','W','Ag','Pd','Pt']) {
  const e=ELEMENTS.find(x=>x.s===s);
  console.log(s, JSON.stringify({cat:e.cat,ec:e.ec,shells:e.shells,half:e.half,half_y:e.half_y,spin:e.spin,sound:e.sound,mohs:e.mohs,tc:e.tc,res:e.res,ve_note:null}));
}
console.log('halogen cat:', ELEMENTS.filter(e=>e.cat==='halogen').map(e=>e.s));
console.log('nonmetal cat:', ELEMENTS.filter(e=>e.cat==='nonmetal').map(e=>e.s));
