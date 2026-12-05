const fs=require('fs');
const src=fs.readFileSync('elements.js','utf8');
const m=[...src.matchAll(/"s":"([A-Za-z]+)"[^{}]*?"cas":"([^"]+)"/g)];
console.log(m.length);
console.log(m.map(x=>x[1]+' '+x[2]).join('\n'));
