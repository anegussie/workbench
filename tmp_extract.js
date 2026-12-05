const s = require('fs').readFileSync('/Users/mymac/tt/periodic-table.html','utf8');
const i = s.indexOf('#periodic-table{');
let depth = 0, start = s.indexOf('{', i);
for (let p = start; p < s.length; p++) {
  if (s[p] === '{') depth++;
  if (s[p] === '}') depth--;
  if (depth === 0) { console.log(s.slice(i, p + 1)); break; }
}
