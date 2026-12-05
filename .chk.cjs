const fs=require("fs");
const src=fs.readFileSync("elements.js","utf8");
const ctx={};
const code=src.replace(/^\/\/[^\n]*\n/,"")+"\nctx.ELEMENTS=ELEMENTS;ctx.PROPS=PROPS;ctx.POS=POS;";
new Function("ctx", code)(ctx);
const ELEMENTS=ctx.ELEMENTS;
const pairs=["Cu²⁺ + 2 e⁻ = Cu(s)","Zn²⁺ + 2 e⁻ = Zn(s)","MnO₂(s) + 4 H⁺ + 2 e⁻ = Mn²⁺ + 2 H₂O","α-PbO₂(s) + 4 H⁺ + 2 e⁻ = Pb²⁺ + 2 H₂O","Pb²⁺ + 2 e⁻ = Pb(s)","O₂(g) + 4 H⁺ + 4 e⁻ = 2 H₂O","Fe²⁺ + 2 e⁻ = Fe(s)","2 H₂O + 2 e⁻ = H₂(g) + 2 OH⁻","Li⁺ + e⁻ = Li(s)","AgCl(s) + e⁻ = Ag(s) + Cl⁻"];
const all=[];for(const e of ELEMENTS)for(const r of (e.redox||[]))all.push(r[0]);
for(const p of pairs) console.log(p, all.includes(p)?"OK":"MISSING");
console.log("half reactions:", all.length);
let missingN=0; for(const e of ELEMENTS) for(const r of (e.redox||[])) if(typeof r[2]!=="number") missingN++;
console.log("entries without electron count:", missingN);
console.log("elements count:", ELEMENTS.length);
// check some data sanity
const bad=[];
for(const e of ELEMENTS){
  if(e.mp!=null && e.bp!=null && e.mp>e.bp) bad.push(e.s+" mp>bp");
  if(e.m!=null && (e.m<1||e.m>300)) bad.push(e.s+" mass "+e.m);
  if(e.grp!=null && (e.grp<1||e.grp>18)) bad.push(e.s+" grp "+e.grp);
}
console.log("data sanity:", bad.join(" | ")||"ok");
