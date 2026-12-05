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

  // Get ALL CSS rules that affect filter-btn
  const allRules = await page.evaluate(() => {
    const rules = [];
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule.selectorText && rule.selectorText.includes('filter-btn')) {
            rules.push({
              selector: rule.selectorText,
              properties: Array.from(rule.style).map(prop => ({
                property: prop,
                value: rule.style.getPropertyValue(prop),
                priority: rule.style.getPropertyPriority(prop),
              })),
              media: rule.media ? Array.from(rule.media) : null,
              sourceIndex: rule.sourceIndex,
            });
          }
        }
      } catch (e) {}
    }
    return rules;
  });
  console.log('All filter-btn CSS rules:');
  console.log(JSON.stringify(allRules, null, 2));

  // Now check the computed styles with inheritance info
  console.log('\n=== Detailed computed styles for Solid button ===');
  const detailedStyles = await page.evaluate(() => {
    const btn = document.querySelector('#state-filters .filter-btn[data-filter="solid"]');
    const cs = window.getComputedStyle(btn);
    
    // Get all CSS rules that contribute to color
    const colorRules = [];
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules) {
          if (rule.selectorText) {
            try {
              const match = btn.matches(rule.selectorText);
              if (match && rule.style.getPropertyValue('color')) {
                colorRules.push({
                  selector: rule.selectorText,
                  color: rule.style.getPropertyValue('color'),
                  priority: rule.style.getPropertyPriority('color'),
                  media: rule.media ? Array.from(rule.media) : null,
                });
              }
            } catch (e) {}
          }
        }
      } catch (e) {}
    }
    
    return {
      computedColor: cs.color,
      colorRules: colorRules,
    };
  });
  console.log('Detailed styles:', JSON.stringify(detailedStyles, null, 2));

  // Check if the page prefers light or dark
  const mqResult = await page.evaluate(() => {
    const darkMq = window.matchMedia('(prefers-color-scheme: dark)');
    const lightMq = window.matchMedia('(prefers-color-scheme: light)');
    return {
      dark: darkMq.matches,
      light: lightMq.matches,
      darkMediaQuery: darkMq.media,
      lightMediaQuery: lightMq.media,
    };
  });
  console.log('\nMedia queries:', JSON.stringify(mqResult, null, 2));

  await browser.close();
})();
