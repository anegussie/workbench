const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
for(const z of [26,79,47]){
  await p.evaluate(z=>{document.querySelector('.cell[data-z="'+z+'"]').dispatchEvent(new MouseEvent('click',{shiftKey:true,bubbles:true}));},z);
}
await new Promise(r=>setTimeout(r,300));
console.log(await p.evaluate(()=>({cmp:state.compare, cpActive:document.getElementById('cp').classList.contains('active'), rows:document.querySelectorAll('#cp table tbody tr').length, bodyClass:document.body.classList.contains('comparing')})));
// save filter through real button
await p.evaluate(()=>{document.getElementById('search').value='halogen'; applyState&&applyState(); document.getElementById('saveFilter').click();});
await new Promise(r=>setTimeout(r,200));
console.log(await p.evaluate(()=>({chips:[...document.querySelectorAll('#savedChips .chip')].map(c=>c.textContent.trim()), stored:JSON.parse(localStorage.getItem('ptSavedFilters')||'[]')})));
console.log('errors:',errs);
await b.close();})()
