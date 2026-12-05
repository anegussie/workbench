const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  page.on('console', msg => {
    console.log('BROWSER LOG:', msg.type(), msg.text());
  });
  page.on('pageerror', err => {
    console.log('PAGE ERROR:', err.message);
  });

  await page.goto('http://localhost:8766/periodic-table.html');
  await page.waitForSelector('.cell', { timeout: 10000 });

  // First, let's check what data attributes the cells have
  console.log('=== Checking cell data attributes ===');
  const sampleCells = await page.$$eval('.cell', cells => {
    return cells.slice(0, 20).map(c => ({
      hidden: c.hidden,
      dataState: c.getAttribute('data-state'),
      dataBlk: c.getAttribute('data-blk'),
      num: c.querySelector('.num')?.textContent,
      sym: c.querySelector('.sym')?.textContent,
    }));
  });
  console.log('Sample cells:', JSON.stringify(sampleCells, null, 2));

  // Count elements by state
  console.log('\n=== Count by state ===');
  const stateCounts = await page.$$eval('.cell', cells => {
    const counts = {};
    cells.forEach(c => {
      const st = c.getAttribute('data-state') || 'unknown';
      counts[st] = (counts[st] || 0) + 1;
    });
    return counts;
  });
  console.log('State counts:', stateCounts);

  // Count elements by block
  console.log('\n=== Count by block ===');
  const blkCounts = await page.$$eval('.cell', cells => {
    const counts = {};
    cells.forEach(c => {
      const b = c.getAttribute('data-blk') || 'unknown';
      counts[b] = (counts[b] || 0) + 1;
    });
    return counts;
  });
  console.log('Block counts:', blkCounts);

  // Now test state filters independently - reset everything first
  console.log('\n=== Test state filters independently ===');
  
  // Click All state (reset)
  await page.$eval('#state-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.waitForTimeout(100);
  let vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After All state: visible =', vis);

  // Click All block (reset)
  await page.$eval('#block-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After All block: visible =', vis);

  // Now click Solid state only
  await page.$eval('#state-filters .filter-btn[data-filter="solid"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After Solid state only: visible =', vis);

  // Click All state again
  await page.$eval('#state-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After All state again: visible =', vis);

  // Now test block filters independently
  console.log('\n=== Test block filters independently ===');
  
  // Click s-block
  await page.$eval('#block-filters .filter-btn[data-filter="s"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After s-block only: visible =', vis);

  // Click All state
  await page.$eval('#state-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After s-block + All state: visible =', vis);

  // Click p-block
  await page.$eval('#block-filters .filter-btn[data-filter="p"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After p-block only: visible =', vis);

  // Check the actual hidden cells for p-block
  const pHidden = await page.$$eval('.cell', cells => {
    const hidden = cells.filter(c => c.hidden);
    return hidden.slice(0, 5).map(c => ({
      sym: c.querySelector('.sym')?.textContent,
      dataBlk: c.getAttribute('data-blk'),
      dataState: c.getAttribute('data-state'),
      hidden: c.hidden
    }));
  });
  console.log('Sample hidden cells during p-block filter:', JSON.stringify(pHidden, null, 2));

  // Now test: click gas state after p-block
  await page.$eval('#state-filters .filter-btn[data-filter="gas"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After p-block + gas state: visible =', vis);

  // Check visible cells for p-block + gas
  const pGasVisible = await page.$$eval('.cell', cells => {
    const visible = cells.filter(c => !c.hidden);
    return visible.slice(0, 10).map(c => ({
      sym: c.querySelector('.sym')?.textContent,
      dataBlk: c.getAttribute('data-blk'),
      dataState: c.getAttribute('data-state'),
      num: c.querySelector('.num')?.textContent
    }));
  });
  console.log('Sample visible cells for p-block + gas:', JSON.stringify(pGasVisible, null, 2));

  // Reset everything
  await page.$eval('#block-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.$eval('#state-filters .filter-btn[data-filter="all"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After reset: visible =', vis);

  // Now test gas state independently
  console.log('\n=== Test gas state independently ===');
  await page.$eval('#state-filters .filter-btn[data-filter="gas"]', el => el.click());
  await page.waitForTimeout(100);
  vis = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('After gas state only: visible =', vis);

  // Check what the visible cells are
  const gasVisible = await page.$$eval('.cell', cells => {
    const visible = cells.filter(c => !c.hidden);
    return visible.map(c => ({
      sym: c.querySelector('.sym')?.textContent,
      dataBlk: c.getAttribute('data-blk'),
      dataState: c.getAttribute('data-state'),
      num: c.querySelector('.num')?.textContent
    }));
  });
  console.log('All visible cells for gas state:', JSON.stringify(gasVisible, null, 2));

  await browser.close();
})();
