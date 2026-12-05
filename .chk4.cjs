const fs=require("fs");
const src=fs.readFileSync("elements.js","utf8");
const ctx={};
new Function("ctx", src.replace(/^\/\/[^\n]*\n/,"")+"\nctx.ELEMENTS=ELEMENTS;")(ctx);
const E=ctx.ELEMENTS;
let issues=[];
for(const e of E){
  if(e.redox) for(const r of e.redox){ if(typeof r[1]!=='number'||typeof r[2]!=='number') issues.push(e.s+' redox '+JSON.stringify(r)); }
  if(e.vp) for(const v of e.vp){ if(!isFinite(v[0])||!isFinite(v[1])||v[0]<=0||v[1]<=0) issues.push(e.s+' vp '+JSON.stringify(v)); }
  if(e.ies) for(const v of e.ies){ if(typeof v!=='number'||v<=0) issues.push(e.s+' ies '+v); }
  if(e.xs) for(const x of e.xs){ if(x.length!==8) issues.push(e.s+' xs len '+x.length+' '+JSON.stringify(x)); }
  if(e.ov && e.ov.some(v=>typeof v!=='number')) issues.push(e.s+' ov '+JSON.stringify(e.ov));
  if(e.m==null||typeof e.m!=='number') issues.push(e.s+' missing mass');
  if(!e.blk) issues.push(e.s+' missing block');
  if(e.per==null||e.grp==null) issues.push(e.s+' missing period/group');
}
console.log(issues.length?issues.join('\n'):'data clean');
const tops=[];
for(const e of E){ if(e.mp&&e.bp) tops.push([e.s,e.bp-e.mp]); }
tops.sort((a,b)=>b[1]-a[1]);
console.log('widest liquid windows:', tops.slice(0,8).map(t=>t[0]+' '+t[1]).join(', '));
console.log('highest mp:', E.filter(e=>e.mp).sort((a,b)=>b.mp-a.mp).slice(0,6).map(e=>e.s+' '+e.mp).join(', '));
console.log('highest wf:', E.filter(e=>e.wf).sort((a,b)=>b.wf-a.wf).slice(0,3).map(e=>e.s+' '+e.wf).join(', '));
console.log('F radius fields:', JSON.stringify(E.find(e=>e.s==='F')));
