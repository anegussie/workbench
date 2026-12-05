const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();

  // Listen for console messages
  page.on('console', msg => {
    console.log('BROWSER LOG:', msg.type(), msg.text());
  });
  page.on('pageerror', err => {
    console.log('PAGE ERROR:', err.message);
  });

  await page.goto('http://localhost:8766/periodic-table.html');
  await page.waitForSelector('.cell', { timeout: 10000 });

  console.log('=== Initial state ===');
  const initialVisible = await page.$$eval('.cell', cells =>
    cells.filter(c => !c.hidden).length
  );
  console.log('Initial visible cells:', initialVisible);

  // Check state filter buttons
  const stateButtons = await page.$$('#state-filters .filter-btn');
  console.log('State filter buttons found:', stateButtons.length);
  for (const btn of stateButtons) {
    const filter = await btn.getAttribute('data-filter');
    const text = await btn.textContent();
    const active = await btn.evaluate(el => el.classList.contains('active'));
    console.log(`  Button: "${text}" data-filter="${filter}" active=${active}`);
  }

  // Check block filter buttons
  const blockButtons = await page.$$('#block-filters .filter-btn');
  console.log('Block filter buttons found:', blockButtons.length);
  for (const btn of blockButtons) {
    const filter = await btn.getAttribute('data-filter');
    const text = await btn.textContent();
    const active = await btn.evaluate(el => el.classList.contains('active'));
    console.log(`  Button: "${text}" data-filter="${filter}" active=${active}`);
  }

  // Check if click handlers are attached
  const hasStateHandler = await page.evaluate(() => {
    const btns = document.querySelectorAll('#state-filters .filter-btn');
    return btns.length > 0;
  });
  console.log('State filter buttons exist:', hasStateHandler);

  // Click the "Solid" button
  console.log('\n=== Clicking Solid button ===');
  const solidBtn = await page.$('#state-filters .filter-btn[data-filter="solid"]');
  if (solidBtn) {
    console.log('Found solid button, clicking...');
    await solidBtn.click();
    await page.waitForTimeout(200);

    const solidVisible = await page.$$eval('.cell', cells =>
      cells.filter(c => !c.hidden).length
    );
    console.log('Visible cells after clicking Solid:', solidVisible);

    const resultsText = await page.$eval('#filter-results', el => el.textContent);
    console.log('Filter results text:', resultsText);
  } else {
    console.log('Solid button NOT FOUND!');
    // Try to find what's in state-filters
    const stateFilterContent = await page.$eval('#state-filters', el => el.innerHTML);
    console.log('state-filters innerHTML:', stateFilterContent);
  }

  // Click the "Gas" button
  console.log('\n=== Clicking Gas button ===');
  const gasBtn = await page.$('#state-filters .filter-btn[data-filter="gas"]');
  if (gasBtn) {
    console.log('Found gas button, clicking...');
    await gasBtn.click();
    await page.waitForTimeout(200);

    const gasVisible = await page.$$eval('.cell', cells =>
      cells.filter(c => !c.hidden).length
    );
    console.log('Visible cells after clicking Gas:', gasVisible);

    const resultsText = await page.$eval('#filter-results', el => el.textContent);
    console.log('Filter results text:', resultsText);
  } else {
    console.log('Gas button NOT FOUND!');
  }

  // Click the "Liquid" button
  console.log('\n=== Clicking Liquid button ===');
  const liquidBtn = await page.$('#state-filters .filter-btn[data-filter="liquid"]');
  if (liquidBtn) {
    console.log('Found liquid button, clicking...');
    await liquidBtn.click();
    await page.waitForTimeout(200);

    const liquidVisible = await page.$$eval('.cell', cells =>
      cells.filter(c => !c.hidden).length
    );
    console.log('Visible cells after clicking Liquid:', liquidVisible);

    const resultsText = await page.$eval('#filter-results', el => el.textContent);
    console.log('Filter results text:', resultsText);
  } else {
    console.log('Liquid button NOT FOUND!');
  }

  // Also test block filter to compare
  console.log('\n=== Clicking p-block button (for comparison) ===');
  const pBtn = await page.$('#block-filters .filter-btn[data-filter="p"]');
  if (pBtn) {
    console.log('Found p-block button, clicking...');
    await pBtn.click();
    await page.waitForTimeout(200);

    const pVisible = await page.$$eval('.cell', cells =>
      cells.filter(c => !c.hidden).length
    );
    console.log('Visible cells after clicking p-block:', pVisible);

    const resultsText = await page.$eval('#filter-results', el => el.textContent);
    console.log('Filter results text:', resultsText);
  }

  // Reset to all
  console.log('\n=== Clicking All state button ===');
  const allStateBtn = await page.$('#state-filters .filter-btn[data-filter="all"]');
  if (allStateBtn) {
    await allStateBtn.click();
    await page.waitForTimeout(200);
    const allVisible = await page.$$eval('.cell', cells =>
      cells.filter(c => !c.hidden).length
    );
    console.log('Visible cells after clicking All state:', allVisible);
  }

  // Check if the state-filters div is visible
  const stateFiltersRect = await page.$eval('#state-filters', el => {
    const rect = el.getBoundingClientRect();
    return { width: rect.width, height: rect.height, top: rect.top, left: rect.left };
  });
  console.log('\nState filters rect:', stateFiltersRect);

  // Check if any element is overlapping the state filters
  const overlapCheck = await page.evaluate(() => {
    const stateFilters = document.getElementById('state-filters');
    const rect = stateFilters.getBoundingClientRect();
    const elements = document.elementsFromPoint(rect.left + 10, rect.top + 10);
    return elements.map(el => el.tagName + (el.id ? '#' + el.id : '') + (el.className ? '.' + el.className.split(' ')[0] : '')).join(' | ');
  });
  console.log('Elements overlapping state filters:', overlapCheck);

  // Check if the detail-panel is covering the buttons
  const detailPanel = await page.$('#detail-panel');
  if (detailPanel) {
    const dpRect = await detailPanel.boundingBox();
    console.log('Detail panel bounding box:', dpRect);
  }

  await browser.close();
})();
