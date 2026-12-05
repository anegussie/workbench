const fs = require('fs');
let t = fs.readFileSync('periodic-table.html', 'utf8');
t = t.replace("  console.log('DBG s=', JSON.stringify(s));\n", '');
t = t.replace("  console.log('DBG re test:', rangeRe.test(s));\n", '');

const oldRange = "  const N = '(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)';\n  const rangeRe = new RegExp('([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+between\\s+' + N + '\\s+and\\s+' + N + '\\s*([a-z][a-z0-9/]*)?', 'g');";
const newRange = "  const NUM = '(-?[0-9]+(?:\\\\.[0-9]+)?(?:e-?[0-9]+)?)';\n  const rangeRe = /([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+between\\s+(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)\\s+and\\s+(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)\\s*([a-z][a-z0-9\/]*)?/g;";
if(!t.includes(oldRange)){ console.log('old range not found'); process.exit(1); }
t = t.replace(oldRange, newRange);

const oldDash = "  const dashRe = new RegExp('([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+(' + N + ')\\s*(?:to\\s+|-\\s*)(' + N + ')\\s*([a-z][a-z0-9/]*)?', 'g');";
const newDash = "  const dashRe = /([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\\s+(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)\\s*(?:to\\s+|-\\s*)(-?[0-9]+(?:\\.[0-9]+)?(?:e-?[0-9]+)?)\\s*([a-z][a-z0-9\/]*)?/g;";
if(!t.includes(oldDash)){ console.log('old dash not found'); process.exit(1); }
t = t.replace(oldDash, newDash);

fs.writeFileSync('periodic-table.html', t);
console.log('regexes replaced');
