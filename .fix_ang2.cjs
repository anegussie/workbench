const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
t=t.replace("s = s.replace(/\\b(?:angstroms|ångströms)\\b/g, 'a');", "s = s.replace(/\\b(?:angstrom|ångström)s?\\b/g, 'a');");
fs.writeFileSync('periodic-table.html',t);
console.log(t.match(/s = s.replace\(.{0,60}/g).find(x=>x.includes('angstrom')));
