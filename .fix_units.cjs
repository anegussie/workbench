const fs = require('fs');
let t = fs.readFileSync('periodic-table.html', 'utf8');
const before = t;

const localUnitsStart = "  /* units people type next to a number, scaled to the unit the data is stored in */\n  const YEAR = 365.25";
const i = t.indexOf(localUnitsStart);
if(i >= 0){
  const end = t.indexOf("'s':SECOND};", i);
  if(end >= 0) t = t.slice(0, i) + t.slice(end + "'s':SECOND};".length);
}

const approxOld = [
  "    let v = parseFloat(m[2]);",
  "    const u = m[3];",
  "    /* \"mp 1500 C\" means 1500 degrees Celsius, not 1500 kelvin */",
  "    if(u === 'c' && TEMP_KEYS.includes(k.key)) v += 273.15;",
  "    else if(u === 'f' && TEMP_KEYS.includes(k.key)) v = (v - 32) / 1.8 + 273.15;",
  "    else if(u && UNIT_SCALE[u]) v *= UNIT_SCALE[u];"
].join('\n');
if(t.includes(approxOld)) t = t.replace(approxOld, "    const v = unitConvert(k.key, parseFloat(m[2]), m[3]);");
else console.log('approx block not found');

fs.writeFileSync('periodic-table.html', t);
console.log('delta chars:', before.length - t.length, '| local units gone:', !t.includes('  const YEAR = 365.25'), '| helper used:', t.includes("unitConvert(k.key, parseFloat(m[2]), m[3])"));
