const puppeteer = require('puppeteer');
(async () => {
  const b = await puppeteer.launch({headless:'new', args:['--no-sandbox']});
  const p = await b.newPage();
  const errs=[]; p.on('pageerror', e=>errs.push(e.message));
  await p.goto('file:///Users/mymac/tt/periodic-table.html', {waitUntil:'networkidle0'});
  const info = await p.evaluate(() => {
    const fe = elByZ(26), cu = elByZ(29), si = elByZ(14), w = elByZ(74), h = elByZ(1);
    return {
      Fe: {hc: fe.hc, cp_g: fe.cp_g, m: fe.m, stdMass: (typeof stdMass==='function'? stdMass(fe): undefined)},
      Cu: {res: cu.res, cond: cu.cond, tc: cu.tc, tdiff: cu.tdiff, rho: cu.rho, spec: cu.spec, wf: cu.wf, wf_lo: cu.wf_lo, wf_hi: cu.wf_hi, ve: cu.ve, unpaired: cu.unpaired, mu_eff: cu.mu_eff, plasma: cu.plasma, skin1k: cu.skin1k, rws: cu.rws, edens: cu.edens, fermi: cu.fermi, kalpha: cu.kalpha, rion: cu.rion, effus: cu.effus, mvol: cu.mvol, vhc: cu.vhc, meltfrac: cu.meltfrac, accimp: cu.accimp, specact: cu.specact, half: cu.half, disc_by: cu.disc_by, susceptibility: cu.susceptibility},
      Si: {tdiff: si.tdiff, cond: si.cond, tc: si.tc, rho: si.rho, cp_g: si.cp_g},
      W: {mp: w.mp, bp: w.bp, wf: w.wf, tc: w.tc, ve: w.ve, unpaired: w.unpaired},
      H: {ve: h.ve, unpaired: h.unpaired, mu_eff: h.mu_eff, kalpha: h.kalpha, rion: h.rion, half: h.half, mvol: h.mvol, cp_g: h.cp_g},
      numProps: numProps().length,
      propKeysSample: Object.keys(PROPS).length
    };
  });
  console.log(JSON.stringify(info, null, 1));
  console.log('errs', errs);
  await b.close();
})();
