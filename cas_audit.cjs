/* Cross-check every CAS registry number in elements.js against Wikidata (P231),
   which is what the Wikipedia element infoboxes display. */
const fs = require('fs');
const els = new Function(fs.readFileSync('elements.js', 'utf8') + '; return ELEMENTS;')();
const UA = {headers: {'User-Agent': 'periodic-table-data-audit/1.0 (local data validation)'}};

function checksum(cas){
  const d = String(cas).replace(/-/g, '');
  const arr = d.slice(0, -1).split('').map(Number);
  let s = 0;
  for (let i = 0; i < arr.length; i++) s += (arr.length - i) * arr[i];
  return s % 10 === +d[d.length - 1];
}

async function qids(titles){
  const url = 'https://en.wikipedia.org/w/api.php?action=query&prop=pageprops&ppprop=wikibase_item&format=json&redirects=1&titles=' + encodeURIComponent(titles.join('|'));
  const j = await (await fetch(url, UA)).json();
  const map = {};
  for (const pg of Object.values(j.query.pages)) map[pg.title] = pg.pageprops.wikibase_item;
  return map;
}

(async () => {
  const out = {};
  for (let i = 0; i < els.length; i += 25) {
    const batch = els.slice(i, i + 25);
    const titles = batch.map(e => e.s === 'Al' ? 'Aluminium' : e.n);
    try {
      const ids = await qids(titles);
      for (const e of batch) {
        const q = ids[e.s === 'Al' ? 'Aluminium' : e.n];
        if (!q) { out[e.s] = null; continue; }
        const ent = await (await fetch('https://www.wikidata.org/wiki/Special:EntityData/' + q + '.json', UA)).json();
        const claims = (ent.entities[q].claims || {})['P231'] || [];
        out[e.s] = claims.map(c => c.mainsnak.datavalue.value).filter(x => typeof x === 'string');
      }
      process.stdout.write('batch ' + (i / 25 + 1) + ': ok\n');
    } catch (err) {
      process.stdout.write('batch ' + (i / 25 + 1) + ': ' + err.message + '\n');
    }
    await new Promise(r => setTimeout(r, 300));
  }
  fs.writeFileSync('cas_wikidata.json', JSON.stringify(out, null, 1));
  console.log('\n--- app vs Wikidata P231 ---');
  let n = 0;
  for (const e of els) {
    const wd = out[e.s] || [];
    const app = e.cas || '';
    if (!wd.includes(app)) {
      n++;
      console.log(`  ${e.s} ${e.n}: app=${app || '(missing)'}  wikidata=${wd.length ? wd.join(', ') : '(none)'}  appChecksum=${app ? (checksum(app) ? 'valid' : 'INVALID') : '-'}`);
    }
  }
  console.log(n + ' of 118 differ from Wikidata');
})();
