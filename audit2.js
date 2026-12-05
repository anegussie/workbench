const fs=require('fs'), vm=require('vm');
const ctx={};
vm.runInNewContext(fs.readFileSync('elements.js','utf8')+'\n;globalThis.E=ELEMENTS;',ctx);
const E=ctx.E;
const withVdw=E.filter(e=>e.vdw!=null);
console.log('vdw coverage', withVdw.length);
const bad=[];
for(const e of E){
  if(e.vdw==null||e.cov==null) continue;
  if(e.vdw < e.cov) bad.push([e.s,e.cov,e.vdw,e.cat,e.cs]);
}
console.log('vdw < cov count', bad.length);
bad.slice(0,70).forEach(b=>console.log('  '+b.join('\t')));
