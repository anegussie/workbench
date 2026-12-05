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

  // Take a screenshot
  await page.screenshot({ path: '/Users/mymac/tt/screenshot-before.png', fullPage: true });

  // Check the computed styles of the state filter buttons
  console.log('=== State filter button styles ===');
  const btnStyles = await page.$$eval('#state-filters .filter-btn', btns => {
    return btns.map(btn => {
      const cs = window.getComputedStyle(btn);
      return {
        text: btn.textContent,
        filter: btn.getAttribute('data-filter'),
        active: btn.classList.contains('active'),
        display: cs.display,
        visibility: cs.visibility,
        opacity: cs.opacity,
        width: cs.width,
        height: cs.height,
        position: cs.position,
        zIndex: cs.zIndex,
        pointerEvents: cs.pointerEvents,
        backgroundColor: cs.backgroundColor,
        color: cs.color,
        fontSize: cs.fontSize,
        padding: cs.padding,
        margin: cs.margin,
        top: cs.top,
        left: cs.left,
      };
    });
  });
  console.log('Button styles:', JSON.stringify(btnStyles, null, 2));

  // Check the state-filters div styles
  console.log('\n=== State-filters div styles ===');
  const sfStyles = await page.$eval('#state-filters', el => {
    const cs = window.getComputedStyle(el);
    return {
      display: cs.display,
      visibility: cs.visibility,
      opacity: cs.opacity,
      width: cs.width,
      height: cs.height,
      position: cs.position,
      zIndex: cs.zIndex,
      pointerEvents: cs.pointerEvents,
      backgroundColor: cs.backgroundColor,
      overflow: cs.overflow,
      top: cs.top,
      left: cs.left,
    };
  });
  console.log('State-filters div styles:', JSON.stringify(sfStyles, null, 2));

  // Check if the state-filters div is inside or outside #controls
  const stateFilters = await page.$('#state-filters');
  const controls = await page.$('#controls');
  const isInsideControls = await stateFilters.evaluate(el => el.closest('#controls') !== null);
  console.log('\nState-filters inside #controls:', isInsideControls);

  // Check the parent chain of state-filters
  const parentChain = await page.$eval('#state-filters', el => {
    const parents = [];
    let p = el.parentElement;
    while (p) {
      parents.push(p.tagName + (p.id ? '#' + p.id : '') + (p.className ? '.' + p.className.split(' ')[0] : ''));
      p = p.parentElement;
    }
    return parents;
  });
  console.log('Parent chain of state-filters:', parentChain);

  // Check the parent chain of block-filters for comparison
  const blockParentChain = await page.$eval('#block-filters', el => {
    const parents = [];
    let p = el.parentElement;
    while (p) {
      parents.push(p.tagName + (p.id ? '#' + p.id : '') + (p.className ? '.' + p.className.split(' ')[0] : ''));
      p = p.parentElement;
    }
    return parents;
  });
  console.log('Parent chain of block-filters:', blockParentChain);

  // Check if the filter-results div is interfering
  const filterResults = await page.$('#filter-results');
  const filterResultsRect = await filterResults.boundingBox();
  console.log('\nFilter-results bounding box:', JSON.stringify(filterResultsRect));

  // Check if the state-filters div is overlapping with anything
  const stateFiltersRect = await stateFilters.boundingBox();
  console.log('State-filters bounding box:', JSON.stringify(stateFiltersRect));

  // Check the controls div
  const controlsRect = await controls.boundingBox();
  console.log('Controls bounding box:', JSON.stringify(controlsRect));

  // Now let's check if the detail-panel is covering the buttons
  const detailPanel = await page.$('#detail-panel');
  if (detailPanel) {
    const dpRect = await detailPanel.boundingBox();
    console.log('Detail-panel bounding box:', JSON.stringify(dpRect));
    const dpOpacity = await detailPanel.evaluate(el => window.getComputedStyle(el).opacity);
    console.log('Detail-panel opacity:', dpOpacity);
  }

  // Click the solid button and take screenshot
  await page.$eval('#state-filters .filter-btn[data-filter="solid"]', el => el.click());
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/Users/mymac/tt/screenshot-solid.png', fullPage: true });

  // Check what changed
  const solidBtnStyle = await page.$eval('#state-filters .filter-btn[data-filter="solid"]', el => {
    const cs = window.getComputedStyle(el);
    return {
      backgroundColor: cs.backgroundColor,
      color: cs.color,
      borderColor: cs.borderColor,
    };
  });
  console.log('\nSolid button style after click:', JSON.stringify(solidBtnStyle));

  // Check if the active class was added
  const solidBtnClass = await page.$eval('#state-filters .filter-btn[data-filter="solid"]', el => el.className);
  console.log('Solid button className after click:', solidBtnClass);

  // Check the "All" state button class
  const allBtnClass = await page.$eval('#state-filters .filter-btn[data-filter="all"]', el => el.className);
  console.log('All button className after clicking Solid:', allBtnClass);

  // Check the visible cells count
  const visCount = await page.$$eval('.cell', cells => cells.filter(c => !c.hidden).length);
  console.log('Visible cells after clicking Solid:', visCount);

  // Check the filter-results text
  const resultsText = await page.$eval('#filter-results', el => el.textContent);
  console.log('Filter-results text:', resultsText);

  // Check if the state-filters div has any overflow:hidden that might hide the buttons
  const sfOverflow = await page.$eval('#state-filters', el => window.getComputedStyle(el).overflow);
  console.log('State-filters overflow:', sfOverflow);

  await browser.close();
})();
