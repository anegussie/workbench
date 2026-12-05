const fs = require('fs');
let t = fs.readFileSync('periodic-table.html', 'utf8');
if(t.includes('function unitConvert')){ console.log('helper already present'); process.exit(0); }
const anchor = "const UNIT_WORDS = new Set([";
const helper = `/* units people type next to a number, scaled to the unit the data is stored in */
const YEAR = 365.25, DAY = 1/YEAR, HOUR = DAY/24, MINUTE = HOUR/60, SECOND = MINUTE/60;
const UNIT_SCALE = {'kg/m3':1e-3,'g/cm3':1,'g/ml':1,'kj/mol':1,'j/mol k':1,'j/mol':1e-3,'w/m k':1,
                    'ohm m':1,'ohm cm':1e-2,'ohm':1,'t/yr':1,'ppm':1,'tonnes':1,'kpa':1e3,'mpa':1e6,
                    'pa':1,'bar':1e5,'atm':101325,'ev':1,'kj':1e3,'j':1,'nm':10,'pm':1,'a':100,
                    'years':1,'year':1,'yrs':1,'yr':1,'y':1,'days':DAY,'day':DAY,'d':DAY,
                    'hours':HOUR,'hour':HOUR,'hrs':HOUR,'hr':HOUR,
                    'minutes':MINUTE,'minute':MINUTE,'min':MINUTE,'sec':SECOND,'second':SECOND};
/* "mp 1500 C" means 1500 degrees Celsius, not 1500 kelvin */
function unitConvert(key, v, u){
  if(!u || !isFinite(v)) return v;
  if(TEMP_KEYS.includes(key)){
    if(u === 'c') return v + 273.15;
    if(u === 'f') return (v - 32) / 1.8 + 273.15;
  }
  const scale = UNIT_SCALE[u];
  return scale ? v * scale : v;
}
`;
t = t.replace(anchor, helper + anchor);
fs.writeFileSync('periodic-table.html', t);
console.log('helper inserted at line', t.slice(0, t.indexOf('function unitConvert')).split('\n').length);
