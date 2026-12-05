const fs=require('fs');
const src=fs.readFileSync('elements.js','utf8');
const sandbox={};
new Function(src + '\nthis.ELEMENTS=ELEMENTS;this.PROPS=PROPS;this.POS=POS;').call(sandbox);
const {ELEMENTS,PROPS,POS}=sandbox;
console.log('ELEMENTS count:', ELEMENTS.length);
const zs=ELEMENTS.map(e=>e.z);
const missing=[...Array(118).keys()].map(i=>i+1).filter(z=>!zs.includes(z));
console.log('missing z:', missing.join(','));
const dup=zs.filter((z,i)=>zs.indexOf(z)!==i); console.log('dup z:', dup);
// field coverage
const keys=new Set(); ELEMENTS.forEach(e=>Object.keys(e).forEach(k=>keys.add(k)));
console.log('total fields:', keys.size);
const cov=[...keys].map(k=>[k, ELEMENTS.filter(e=>e[k]===undefined).length, ELEMENTS.filter(e=>e[k]===null).length]);
const gaps=cov.filter(([k,u,n])=>n>0||u>0).sort((a,b)=>b[1]+b[2]-a[1]-a[2]);
console.log('fields with null/undefined:', gaps.length);
console.log(gaps.slice(0,25).map(g=>`${g[0]}: null=${g[2]} undef=${g[1]}`).join('\n'));
// sanity checks
const bad=[];
for(const e of ELEMENTS){
  if(e.mp!=null && e.bp!=null && e.bp<e.mp) bad.push(`${e.s}: bp ${e.bp} < mp ${e.mp}`);
  if(e.mp!=null && e.mp<1) bad.push(`${e.s}: mp ${e.mp} K suspiciously low`);
  if(e.bp!=null && e.bp>10000) bad.push(`${e.s}: bp ${e.bp} K too high`);
  if(e.m!=null && (e.m<1||e.m>300)) bad.push(`${e.s}: mass ${e.m}`);
  if(e.en!=null && (e.en<0.5||e.en>4)) bad.push(`${e.s}: en ${e.en}`);
  if(e.grp!=null && (e.grp<1||e.grp>18)) bad.push(`${e.s}: grp ${e.grp}`);
  if(e.per!=null && (e.per<1||e.per>7)) bad.push(`${e.s}: per ${e.per}`);
  if(e.shells){ const s=e.shells.reduce((a,b)=>a+b,0); if(s!==e.z) bad.push(`${e.s}: shells sum ${s} != Z ${e.z}`); }
  if(e.ec){ const core=e.ec.match(/\[([A-Za-z]+)\]/); if(core){ const ze=ELEMENTS.find(x=>x.n.toLowerCase()===core[1].toLowerCase()); if(ze){ const outer=e.ec.replace(/\[[A-Za-z]+\]/,'').match(/\d+s\d+/g); } } }
  if(e.rho!=null && e.phase==='solid' && e.rho>23) bad.push(`${e.s}: rho ${e.rho} g/cm3 > Os(22.6)`);
  if(e.rho!=null && e.phase==='gas' && e.rho>10) bad.push(`${e.s}: gas rho ${e.rho}`);
  if(e.mohs!=null && (e.mohs<0||e.mohs>10)) bad.push(`${e.s}: mohs ${e.mohs}`);
  if(e.young!=null && e.young>1000) bad.push(`${e.s}: young ${e.young} GPa`);
  if(e.i1!=null && (e.i1<3||e.i1>25)) bad.push(`${e.s}: i1 ${e.i1}`);
  if(e.cas && /null|undefined/.test(e.cas)) bad.push(`${e.s}: cas "${e.cas}"`);
  if(e.vp && e.vp.length){ for(const [p,t] of e.vp){ if(t<100||t>10000) bad.push(`${e.s}: vp point ${p}Pa at ${t}K out of range`); } }
  if(e.hf!=null && e.hf>100) bad.push(`${e.s}: hf ${e.hf} kJ/mol`);
}
console.log('\nSanity issues ('+bad.length+'):'); console.log(bad.join('\n'));
// category counts
const cats={}; ELEMENTS.forEach(e=>cats[e.cat]=(cats[e.cat]||0)+1); console.log('\ncategories:', cats);
// POS coverage
const posKeys=Object.keys(POS); console.log('POS entries:', posKeys.length);
