const fs=require('fs'), vm=require('vm');
const ctx={};
vm.runInNewContext(fs.readFileSync('elements.js','utf8')+'\n;globalThis.E=ELEMENTS;globalThis.P=PROPS;',ctx);
const E=ctx.E, P=ctx.P;
let bad=[];
for(const k of Object.keys(P)){
  const vs=E.map(e=>e[k]).filter(v=>typeof v==='number'&&isFinite(v));
  if(!vs.length){ if(P[k].min!==null) bad.push([k,'no data but min/max set',P[k].min,P[k].max]); continue; }
  const mn=Math.min(...vs), mx=Math.max(...vs);
  if(P[k].min!==mn||P[k].max!==mx) bad.push([k,'declared '+P[k].min+'..'+P[k].max+'  actual '+mn+'..'+mx+'  n='+vs.length]);
}
console.log('PROPS min/max mismatches ('+bad.length+'):');
bad.forEach(b=>console.log('  '+b[0]+': '+b[1]));
console.log('\nprops missing from PROPS but present in data:');
const allKeys=new Set(); E.forEach(e=>Object.keys(e).forEach(k=>allKeys.add(k)));
console.log([...allKeys].filter(k=>!P[k]).join(', '));
