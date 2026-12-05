const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
const anchor = "  const rangeRe = new RegExp(";
const i=t.indexOf(anchor);
t = t.slice(0,i) + "  console.log('DBG s=', JSON.stringify(s));\n" + t.slice(i);
fs.writeFileSync('periodic-table.html', t);
