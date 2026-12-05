const fs = require('fs');
let t = fs.readFileSync('periodic-table.html', 'utf8');
const oldBlockStart = "  /* a range: \"mp between 500 and 1000\", \"mp 500 to 1000\", \"atomic number 20-30\" */";
const i = t.indexOf(oldBlockStart);
if(i < 0){ console.log('range block not found'); process.exit(1); }
const endMarker = "  s = s.replace(dashRe, ' ');";
const j = t.indexOf(endMarker, i);
const newBlock = `  /* a range: "mp between 500 and 1000 K", "mp 500 to 1000", "atomic number 20-30" */
  const N = '(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)';
  const rangeRe = new RegExp('([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+between\\s+' + N + '\\s+and\\s+' + N + '\\s*([a-z][a-z0-9/]*)?', 'g');
  while((m = rangeRe.exec(s)) !== null){
    const k = keyInParts(m[1].trim().split(/\\s+/));
    if(!k.key || !isNumKey(k.key)){ words.push(...m[1].trim().split(/\\s+/)); continue; }
    const lo = unitConvert(k.key, parseFloat(m[2]), m[4]), hi = unitConvert(k.key, parseFloat(m[3]), m[4]);
    conds.push([k.key, '>=', Math.min(lo, hi)], [k.key, '<=', Math.max(lo, hi)]);
  }
  s = s.replace(rangeRe, ' ');
  const dashRe = new RegExp('([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+(' + N + ')\\s*(?:to\\s+|-\\s*)(' + N + ')\\s*([a-z][a-z0-9/]*)?', 'g');
  while((m = dashRe.exec(s)) !== null){
    const k = keyInParts(m[1].trim().split(/\\s+/));
    if(!k.key || !isNumKey(k.key)){ words.push(...m[1].trim().split(/\\s+/)); continue; }
    const lo = unitConvert(k.key, parseFloat(m[2]), m[4]), hi = unitConvert(k.key, parseFloat(m[3]), m[4]);
    conds.push([k.key, '>=', Math.min(lo, hi)], [k.key, '<=', Math.max(lo, hi)]);
  }
`;
t = t.slice(0, i) + newBlock + "  s = s.replace(dashRe, ' ');\n" + t.slice(j + endMarker.length);
fs.writeFileSync('periodic-table.html', t);
console.log('range block rewritten');
