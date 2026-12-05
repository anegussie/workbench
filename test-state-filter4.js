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

  // Check the computed styles of ALL state filter buttons BEFORE and AFTER clicking
  console.log('=== BEFORE clicking Solid ===');
  const beforeStyles = await page.$$eval('#state-filters .filter-btn', btns => {
    return btns.map(btn => {
      const cs = window.getComputedStyle(btn);
      return {
        text: btn.textContent,
        filter: btn.getAttribute('data-filter'),
        active: btn.classList.contains('active'),
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderColor: cs.borderColor,
        allColor: cs.all,
      };
    });
  });
  console.log('Before styles:', JSON.stringify(beforeStyles, null, 2));

  // Click the solid button
  await page.$eval('#state-filters .filter-btn[data-filter="solid"]', el => el.click());
  await page.waitForTimeout(200);

  console.log('\n=== AFTER clicking Solid ===');
  const afterStyles = await page.$$eval('#state-filters .filter-btn', btns => {
    return btns.map(btn => {
      const cs = window.getComputedStyle(btn);
      return {
        text: btn.textContent,
        filter: btn.getAttribute('data-filter'),
        active: btn.classList.contains('active'),
        color: cs.color,
        backgroundColor: cs.backgroundColor,
        borderColor: cs.borderColor,
      };
    });
  });
  console.log('After styles:', JSON.stringify(afterStyles, null, 2));

  // Check if the CSS rule .filter-btn.active is being applied
  console.log('\n=== Checking CSS rules ===');
  const cssRules = await page.evaluate(() => {
    const rules = [];
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule.selectorText && rule.selectorText.includes('filter-btn')) {
            rules.push({
              selector: rule.selectorText,
              style: Array.from(rule.style).map(prop => ({ property: prop, value: rule.style.getPropertyValue(prop) })),
            });
          }
        }
      } catch (e) {
        // Cross-origin stylesheet
      }
    }
    return rules;
  });
  console.log('CSS rules for filter-btn:', JSON.stringify(cssRules, null, 2));

  // Check the actual element's classList
  const solidClassName = await page.evaluate(() => {
    const btn = document.querySelector('#state-filters .filter-btn[data-filter="solid"]');
    return {
      className: btn.className,
      classList: Array.from(btn.classList),
      hasActive: btn.classList.contains('active'),
    };
  });
  console.log('Solid button class info:', JSON.stringify(solidClassName, null, 2));

  // Check if there's a CSS variable issue
  console.log('\n=== CSS Variables ===');
  const cssVars = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement);
    return {
      bgFilterActive: root.getPropertyValue('--bg-filter-active').trim(),
      bgBtnActive: root.getPropertyValue('--bg-btn-active').trim(),
      textCellLight: root.getPropertyValue('--text-cell-light').trim(),
    };
  });
  console.log('CSS variables:', JSON.stringify(cssVars, null, 2));

  // Check if the page is in light or dark mode
  const prefersColorScheme = await page.evaluate(() => {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    return mq.matches ? 'light' : 'dark';
  });
  console.log('Preferred color scheme:', prefersColorScheme);

  await browser.close();
})();
