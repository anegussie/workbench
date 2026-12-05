const fs = require('fs');
const src = fs.readFileSync('periodic-table.html','utf8');
const cssStart = src.indexOf('<style>'); const cssEnd = src.indexOf('</style>');
const css = src.slice(cssStart+7, cssEnd);
// count top-level selector occurrences
const sels = [...css.matchAll(/([^\n{]*)\{\s*\n?([^}]*)\}/g)].map(m=>({sel:m[1].trim(), body:m[2].trim()}));
const seen = {};
sels.forEach(s => { if(s.sel) seen[s.sel] = (seen[s.sel]||0)+1; });
const dup = Object.entries(seen).filter(([k,v])=>v>1);
console.log('Total rules:', sels.length);
console.log('Duplicate selectors:', dup.map(d=>d[0]+' x'+d[1]).join('\n  '));
