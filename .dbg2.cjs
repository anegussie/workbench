const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
const anchor = "  while((m = rangeRe.exec(s)) !== null){";
t = t.replace(anchor, "  console.log('DBG re test:', rangeRe.test(s));\n" + anchor);
fs.writeFileSync('periodic-table.html', t);
