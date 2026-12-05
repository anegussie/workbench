const puppeteer=require('puppeteer');
(async()=>{const b=await puppeteer.launch({headless:'new',args:['--no-sandbox']});const p=await b.newPage();
const errs=[];p.on('pageerror',e=>errs.push(e.message));
await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'networkidle0'});
// real UI: type in search box
await p.click('#search'); await p.type('#search','transition metal mp > 1000 K');
await new Promise(r=>setTimeout(r,400));
const count=await p.evaluate(()=>document.getElementById('count').textContent);
console.log('live search count:',count,'hash:',await p.evaluate(()=>location.hash));
// click an element to open dossier
await p.click('.cell[data-z="26"]');
await new Promise(r=>setTimeout(r,300));
const dt=await p.evaluate(()=>document.getElementById('dp').classList.contains('active')?'open':'closed');
console.log('dossier:',dt);
// shift-click for compare
await p.evaluate(()=>{const c=document.querySelector('.cell[data-z="79"]');c.dispatchEvent(new MouseEvent('click',{shiftKey:true}));});
await new Promise(r=>setTimeout(r,200));
console.log('compare active:',await p.evaluate(()=>document.getElementById('cp').classList.contains('active')));
// save filter button
await p.evaluate(()=>{const s=document.getElementById('saveFilterBtn')||document.querySelector('[id*=save]');if(s)s.click();});
console.log('saved chips:',await p.evaluate(()=>document.querySelectorAll('#savedChips .chip').length));
// trends tab render check
await p.evaluate(()=>switchTab('trends'));
await new Promise(r=>setTimeout(r,300));
const tr=await p.evaluate(()=>({dots:document.querySelectorAll('#trendPlot circle').length, svg:(document.querySelector('#trendPlot svg')||{}).getAttribute&&document.querySelector('#trendPlot svg').getAttribute('viewBox')}));
console.log('trends:',JSON.stringify(tr));
// data tab filtering follows search
await p.evaluate(()=>switchTab('data'));
console.log('data rows under filter:',await p.evaluate(()=>document.querySelectorAll('#dataTable tbody tr').length));
console.log('errors:',errs);
await b.close();})()
