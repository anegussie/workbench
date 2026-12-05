const fs=require('fs');
let t=fs.readFileSync('periodic-table.html','utf8');
t=t.replace("'pa':1,'bar':1e5,'atm':101325,'ev':1,'kj':1e3,'j':1,'nm':10,'pm':1,'a':100,",
           "'pa':1,'bar':1e5,'atm':101325,'ev':1,'kj':1e3,'j':1,\n                    'pm':1,'a':100,'angstrom':100,'angstroms':100,'nm':1000,'micrometre':1e6,'micrometer':1e6,");
fs.writeFileSync('periodic-table.html',t);
console.log(t.includes("'angstrom':100"));
