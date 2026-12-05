const fs = require('fs');
const html = fs.readFileSync('periodic-table.html', 'utf8');
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
const rules = [...css.matchAll(/([^\n{}]+)\{([^}]*)\}/g)].map(r => r[1].trim());
const selectors = {};
rules.forEach(sel => { if(!sel.startsWith('@')) selectors[sel] = (selectors[sel]||0)+1; });
const dup = Object.entries(selectors).filter(([k,n]) => n>1);
console.log('duplicate selectors:', dup.map(([k,n])=>k+' x'+n).join(', ') || 'none');

// find leaf classes declared in CSS
const declared = new Set();
Object.keys(selectors).forEach(sel => sel.split(/[,\s>+]+/).forEach(tok => {
  const m = tok.match(/\.([a-zA-Z][a-zA-Z0-9_-]*)/g);
  if(m) m.forEach(x => declared.add(x.slice(1)));
}));
const outside = html.replace(/<style>[\s\S]*?<\/style>/, '');
const unused = [...declared].filter(c => !outside.includes(c) && !outside.includes('.' + c));
console.log('declared classes:', declared.size);
console.log('never referenced outside CSS:', unused.join(', ') || 'none');
