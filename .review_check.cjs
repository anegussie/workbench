const fs = require('fs');
const { JSDOM } = require('/opt/homebrew/lib/node_modules/jsdom');
const html = fs.readFileSync('periodic-table.html','utf8');
const errors = [];
const dom = new JSDOM(html, { runScripts: 'dangerously', resources: undefined, url: 'http://localhost/periodic-table.html' });
const doc = dom.window.document;
// duplicate ids
const ids = {};
doc.querySelectorAll('[id]').forEach(el => { ids[el.id] = (ids[el.id]||0)+1; });
console.log('duplicate ids:', Object.entries(ids).filter(([k,v])=>v>1));
// console errors captured via window.onerror? Not needed
setTimeout(()=>{
  try {
    const pt = doc.getElementById('pt');
    console.log('pt cells:', pt ? pt.children.length : 'none');
    console.log('count text:', doc.getElementById('count').textContent);
    console.log('legend items:', doc.getElementById('legend').children.length);
  } catch(e){ console.log('error', e.message); }
}, 500);
