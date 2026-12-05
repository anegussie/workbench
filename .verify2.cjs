const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
const errs=[]; p.on('pageerror',e=>errs.push(e.message));
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded',timeout:30000});
const r = await p.evaluate(()=>{
  showDetail(ELEMENTS.find(e=>e.s==='C'));
  const hint = [...document.querySelectorAll('#db .hint')].map(h=>h.textContent.trim()).filter(t=>/triple/i.test(t));
  closeDetail();
  state.trendProp='en'; state.trendMode='grid'; renderTrends();
  const empties = document.querySelectorAll('.mini-cell.empty').length;
  const filled = document.querySelectorAll('.mini-cell:not(.empty)').length;
  return {carbonHint: hint, empties, filled};
});
console.log(JSON.stringify(r), 'ERRORS', errs);
await b.close();})().catch(e=>console.error('FAIL',e.message));
