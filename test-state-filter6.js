const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({ headless: false }); // Open visible browser
  const page = await browser.newPage();

  page.on('console', msg => {
    console.log('BROWSER LOG:', msg.type(), msg.text());
  });
  page.on('pageerror', err => {
    console.log('PAGE ERROR:', err.message);
  });

  await page.goto('http://localhost:8766/periodic-table.html');
  await page.waitForSelector('.cell', { timeout: 10000 });

  // Set viewport to a reasonable size
  await page.setViewportSize({ width: 1200, height: 900 });

  // Wait for user to observe
  console.log('Browser opened. Check the page visually.');
  console.log('Click the state buttons (Solid, Liquid, Gas) and observe what happens.');
  console.log('Then check the console for results.');
  
  // Wait for user interaction
  await page.waitForTimeout(5000);

  // Check the current state
  const state = await page.evaluate(() => {
    const solidBtn = document.querySelector('#state-filters .filter-btn[data-filter="solid"]');
    const solidActive = solidBtn.classList.contains('active');
    const visibleCells = document.querySelectorAll('.cell:not([hidden])');
    return {
      solidActive,
      visibleCount: visibleCells.length,
      solidBtnColor: window.getComputedStyle(solidBtn).color,
      solidBtnBg: window.getComputedStyle(solidBtn).backgroundColor,
    };
  });
  console.log('Current state:', JSON.stringify(state, null, 2));

  // Wait more for user to click
  console.log('Waiting 30 seconds for user to click buttons...');
  await page.waitForTimeout(30000);

  // Check after user interaction
  const stateAfter = await page.evaluate(() => {
    const solidBtn = document.querySelector('#state-filters .filter-btn[data-filter="solid"]');
    const liquidBtn = document.querySelector('#state-filters .filter-btn[data-filter="liquid"]');
    const gasBtn = document.querySelector('#state-filters .filter-btn[data-filter="gas"]');
    return {
      solidActive: solidBtn.classList.contains('active'),
      liquidActive: liquidBtn.classList.contains('active'),
      gasActive: gasBtn.classList.contains('active'),
      visibleCount: document.querySelectorAll('.cell:not([hidden])').length,
      filterResultsText: document.getElementById('filter-results').textContent,
    };
  });
  console.log('After user interaction:', JSON.stringify(stateAfter, null, 2));

  await browser.close();
})();
