const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const hits = await p.evaluate(() => {
    const out = [];
    const walk = (node, path) => {
      if (node.children && node.children.length === 0) {
        const t = node.textContent;
        if (/undefined|NaN|Infinity/.test(t)) out.push({tag: node.tagName, path, text: t.slice(0,120)});
      }
      if (node.children) for (const c of node.children) walk(c, path + '>' + c.tagName + (c.id ? '#'+c.id : ''));
    };
    walk(document.body, 'body');
    return out;
  });
  console.log(JSON.stringify(hits, null, 1));
  const vp = await p.evaluate(() => {
    const rows = [];
    for (const el of ELEMENTS) {
      const pts = (el.vp_list||[]).map(x => x.join('/'));
      rows.push(el.s + ' pts[' + pts.join(' , ') + '] fit ' + (el.vp_fit ? 'A='+el.vp_fit.A.toFixed(3)+' B='+el.vp_fit.B.toFixed(0) : 'none') + ' vp298=' + vpAt(el, 298.15) + ' vp@mp=' + (isNum(el.mp)? vpAt(el, el.mp) : '-'));
    }
    return rows;
  });
  console.log(vp.join('\n'));
  await b.close();
})();
