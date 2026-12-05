const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'domcontentloaded'});
  await new Promise(r=>setTimeout(r,900));
  const res = await p.evaluate(() => {
    const hits=[];
    switchTab('chem');
    const h=document.getElementById('chem-view').textContent;
    let i=h.indexOf('NaN'); while(i>=0){hits.push('chem: '+h.slice(Math.max(0,i-120),i+40).replace(/\s+/g,' ')); i=h.indexOf('NaN',i+1);}
    switchTab('table'); showDetail(ELEMENTS.find(e=>e.z===7));
    const d=document.getElementById('db').textContent;
    ['undefined','NaN','Infinity'].forEach(t=>{let j=d.indexOf(t); while(j>=0){hits.push('N dossier: '+d.slice(Math.max(0,j-120),j+40).replace(/\s+/g,' ')); j=d.indexOf(t,j+1);}});
    // full dossier scan across all elements, list each occurrence
    const perEl=[];
    for(const el of ELEMENTS){showDetail(el);const t=document.getElementById('db').textContent;for(const t2 of ['undefined','NaN','Infinity']){let k=t.indexOf(t2);while(k>=0){perEl.push(el.s+' '+t2+': '+t.slice(Math.max(0,k-100),k+30).replace(/\s+/g,' '));k=t.indexOf(t2,k+1);}}}
    return {hits, perEl: perEl.slice(0,80), perElCount: perEl.length};
  });
  console.log(JSON.stringify(res,null,1));
  await b.close();
})();
