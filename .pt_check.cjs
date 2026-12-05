const fs=require('fs');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync('periodic-table.html','utf8');
const data=fs.readFileSync('elements.js','utf8');
const inline=html.replace('<script src="elements.js"></script>', '<script>'+data+'</script>');
const dom=new JSDOM(inline,{runScripts:'dangerously'});
const w=dom.window;
w.addEventListener('error', e=>console.log('WINDOW ERROR:', e.message));
setTimeout(()=>{
  const d=w.document;
  console.log('cells:', d.querySelectorAll('.cell').length);
  console.log('count text:', d.getElementById('count').textContent);
  console.log('legend:', d.querySelectorAll('.legend-item').length);
  console.log('colorBy options:', d.getElementById('colorBy').options.length);
  // open Fe detail
  const fe=[...d.querySelectorAll('.cell')].find(c=>c.querySelector('.sym').textContent==='Fe');
  fe.click();
  const db=d.querySelector('#db').textContent.replace(/\s+/g,' ');
  console.log('DETAIL Fe:', db.slice(0,2000));
  console.log('VP out:', d.getElementById('vpOut').textContent);
  // tabs
  for(const t of ['trends','chem','eng','phys','data']){
    d.querySelector('[data-tab="'+t+'"]').click();
    const view=d.getElementById(t+'-view');
    console.log('tab',t,'html length',view.innerHTML.length, 'tables', view.querySelectorAll('table').length);
  }
  // compare
  d.querySelector('[data-tab="table"]').click();
  const cells=[...d.querySelectorAll('.cell')];
  const click=(sym)=>{const c=cells.find(x=>x.querySelector('.sym').textContent===sym); c.dispatchEvent(new w.Event('click',{shiftKey:true}));};
  // jsdom dispatchEvent with shiftKey? set property manually
  const c1=cells.find(x=>x.querySelector('.sym').textContent==='C');
  const mk=(el)=>{const ev=new w.MouseEvent('click',{shiftKey:true}); el.dispatchEvent(ev);};
  mk(c1); mk(cells.find(x=>x.querySelector('.sym').textContent==='O'));
  console.log('compare panel:', d.getElementById('cc').textContent.replace(/\s+/g,' ').slice(0,400));
}, 400);
