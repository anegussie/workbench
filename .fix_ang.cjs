const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
const old = "  let s = String(q).normalize('NFKD').toLowerCase().replace(/[° ]/g, ' ').replace(/\\s+/g, ' ').trim(), m;";
if(!t.includes(old)){ console.log('anchor not found'); process.exit(1); }
t = t.replace(old, "  let s = String(q).normalize('NFKD').toLowerCase().replace(/[° ]/g, ' ').replace(/\\s+/g, ' ').trim(), m;\n  s = s.replace(/\\b(?:angstroms|ångströms)\\b/g, 'a');");
fs.writeFileSync('periodic-table.html', t);
console.log('normalized angstrom');
