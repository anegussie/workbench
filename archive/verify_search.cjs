const puppeteer=require('puppeteer');
(async()=>{
  const b=await puppeteer.launch({headless:'new',args:['--no-sandbox --disable-gpu']});
  const p=await b.newPage();
  const errs=[];
  p.on('pageerror',e=>errs.push('PAGEERROR: '+e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html',{waitUntil:'domcontentloaded'});
  const qs=['Fe Ni Cu','iron nickel copper','bandgap around 1.1','bandgap 1.1','density about 8','mp above 1500','melting point over 1500','boiling below 300','recycle high','supply scarce','safety toxic','discovered 1900','work function 4.5','liquid at room temperature','gas','noble gas','group 17','refractory fe','mp between 500 and 1000','cas 7440-42-9','ferromagnetic','cond>10','high density','abundance 1000','hardness 7','radius 150','superconducting','alkali metal','halogen','stable','radioactive','z 26','steel'];
  const res=await p.evaluate((qs)=>{
    const seen={};
    for(const q of qs){ state.search=q; renderTable();
      const syms=ELEMENTS.filter(e=>matches(e)).map(e=>e.s);
      seen[q]=[syms.length, syms.slice(0,12).join(' ')];
    }
    return seen;
  },qs);
  for(const [q,r] of Object.entries(res)) console.log(q.padEnd(28), String(r[0]).padStart(3), r[1]);
  const mv=await p.evaluate(()=>({H:ELEMENTS.find(e=>e.s==='H').mvol,O:ELEMENTS.find(e=>e.s==='O').mvol,Cu:ELEMENTS.find(e=>e.s==='Cu').mvol,Hdisc:ELEMENTS.find(e=>e.s==='H').disc_year}));
  console.log('molar volumes:',mv);
  await p.evaluate(()=>{state.search='';renderTable();openDetail(ELEMENTS[25]);const inp=document.getElementById('vpTd');if(inp)inp.focus();});
  const before=await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim());
  await p.keyboard.press('ArrowRight');
  const after=await p.evaluate(()=>document.querySelector('#dc h2 span').textContent.trim());
  console.log('arrow while input focused:',before,'->',after);
  console.log('errors:',errs);
  await b.close();
})().catch(e=>console.error('ERR',e.message));
