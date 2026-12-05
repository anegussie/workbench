const fs=require("fs");
const src=fs.readFileSync("elements.js","utf8");
const ctx={};
new Function("ctx", src.replace(/^\/\/[^\n]*\n/,"")+"\nctx.ELEMENTS=ELEMENTS;")(ctx);
const E=ctx.ELEMENTS, g=s=>E.find(e=>e.s===s);
const eff=e=>1000*Math.sqrt(e.tc*e.rho*e.hc/e.m);
const td=e=>e.tc*e.m/(e.rho*e.hc);
for(const s of ['Cu','Al','W','Fe','Si','Ti','Pb','C','Mo','Ag']){const e=g(s);console.log(s,'eff',Math.round(eff(e)),'tdiff',td(e).toFixed(0),'tc',e.tc);}
console.log('F ar',g('F').ar,'Cs ar',g('Cs').ar);
console.log('F en',g('F').en,'O en',g('O').en);
console.log('lowest mp metal:',E.filter(e=>e.mp!=null&&e.cat!=='nonmetal'&&e.cat!=='noble').sort((a,b)=>a.mp-b.mp).slice(0,3).map(e=>e.s+' '+e.mp));
console.log('top dt:',E.filter(e=>e.dt==null).length);
console.log('stable count',E.filter(e=>e.stable).length,'nonnatural',E.filter(e=>!e.natural).length);
console.log('sound C',g('C').sound,'young C',g('C').young,'bulk C',g('C').bulk);
console.log('epot Li',g('Li').epot,'Mg',g('Mg').epot,'Al',g('Al').epot,'Zn',g('Zn').epot,'Fe',g('Fe').epot,'Ni',g('Ni').epot,'Cu',g('Cu').epot,'Ag',g('Ag').epot,'Au',g('Au').epot);
