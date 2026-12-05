const q = "ionization energy above 1000 kJ/mol";
let s = q.normalize('NFKD').toLowerCase().replace(/[° ]/g, ' ').replace(/\s+/g, ' ').trim();
s = s.replace(/(\d)e\+([-]?\d+)/g, '$1e$2');
console.log(JSON.stringify(s));
const re = /([a-z_][a-z_0-9-]*(?: [a-z_][a-z_0-9-]*)?)\s*(>=|<=|above|below|over|under|more than|less than|greater than|less|more|higher|lower|>|<)\s*(-?[0-9]+(?:\.[0-9]+)?(?:e-?[0-9]+)?)\s*([a-z][a-z0-9/]*)?/g;
let m;
while ((m = re.exec(s)) !== null) console.log(m[1], '|', m[2], '|', m[3], '|', m[4]);
