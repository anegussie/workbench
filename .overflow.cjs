const puppeteer = require('puppeteer');

const CHECK_FN = function(){
  const bad = [];
  const hasScrollAncestor = el => {
    for(let p = el.parentElement; p && p !== document.body; p = p.parentElement){
      const o = getComputedStyle(p).overflowX;
      if(o === 'auto' || o === 'scroll') return true;
    }
    return false;
  };
  document.querySelectorAll('body *').forEach(el => {
    if(!el.offsetParent) return;
    const r = el.getBoundingClientRect();
    if(r.width === 0) return;
    if(hasScrollAncestor(el)) return;              // intentionally scrollable
    if(r.right > window.innerWidth + 1) bad.push([el.tagName + '.' + (el.className||'').split(' ')[0], +(r.right - window.innerWidth).toFixed(0)]);
  });
  // scroll containers themselves must fit the page
  document.querySelectorAll('.scroll-x').forEach(el => {
    const r = el.getBoundingClientRect();
    if(r.right > window.innerWidth + 1) bad.push(['scroll-x', +(r.right - window.innerWidth).toFixed(0)]);
  });
  return {docScroll: document.documentElement.scrollWidth, viewport: window.innerWidth, bad: bad.slice(0,15)};
};

(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  for(const w of [1440, 1100, 900, 720, 480]){
    const p = await b.newPage();
    await p.setViewport({width:w, height:900});
    await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
    for(const tab of ['table','trends','chem','eng','phys','tools','data']){
      const r = await p.evaluate((t, fn) => { switchTab(t); return eval('(' + fn + ')')(); }, tab, CHECK_FN.toString());
      console.log('w='+w, tab.padEnd(6), r.bad.length ? 'ISSUES ' + JSON.stringify(r.bad) : 'clean (docScroll ' + r.docScroll + ')');
    }
    const d = await p.evaluate((fn) => { showDetail(ELEMENTS.find(e=>e.z===26)); return eval('(' + fn + ')')(); }, CHECK_FN.toString());
    console.log('w='+w, 'dossier', d.bad.length ? 'ISSUES ' + JSON.stringify(d.bad) : 'clean');
    const c = await p.evaluate((fn) => { [3,26,79].forEach(z=>onElementClick(ELEMENTS.find(e=>e.z===z), {shiftKey:true})); return eval('(' + fn + ')')(); }, CHECK_FN.toString());
    console.log('w='+w, 'compare', c.bad.length ? 'ISSUES ' + JSON.stringify(c.bad) : 'clean');
    await p.close();
  }
  await b.close();
})();
