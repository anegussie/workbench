const fs=require("fs");
const src=fs.readFileSync("elements.js","utf8");
const ctx={};
new Function("ctx", src.replace(/^\/\/[^\n]*\n/,"")+"\nctx.ELEMENTS=ELEMENTS;")(ctx);
const E=ctx.ELEMENTS;
const g=s=>E.find(e=>e.s===s);
const list=['Be','Si','Mo','Fe','Ti','Al','Cu','Au','W','C','Ta','Re','Mo','Hg','Zn','Mg','Sn','Li','Nb','Os','Ir','Pt','Ag','Pb','Ni','Cr','Mn','Sr','Ba'];
for(const s of list){const e=g(s);console.log(s, 'mp',e.mp,'bp',e.bp,'dt',(e.bp!=null&&e.mp!=null)?e.bp-e.mp:null,'young',e.young,'rho',e.rho,'spec',(e.young&&e.rho)?(e.young/e.rho).toFixed(1):null,'tc',e.tc,'hc',e.hc,'vickers',e.vickers,'epot',e.epot,'ar',e.ar,'mohs',e.mohs);}
