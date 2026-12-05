const fs = require('fs');
const src = fs.readFileSync('periodic-table.html', 'utf8');
const fns = [...src.matchAll(/function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)].map(m => m[1]);
const counts = {};
for (const f of new Set(fns)) {
  const refs = (src.match(new RegExp('\\b' + f + '\\b', 'g')) || []).length;
  if (refs <= 1) counts[f] = refs;
}
console.log('Functions defined once (never called):', Object.keys(counts).join(', '));
// consts defined but unused
const consts = [...src.matchAll(/^const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=/gm)].map(m=>m[1]);
const unusedConsts = consts.filter(c => (src.match(new RegExp('\\b'+c+'\\b','g'))||[]).length <= 1);
console.log('Unused consts:', unusedConsts.join(', '));
