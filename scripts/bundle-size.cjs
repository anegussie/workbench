#!/usr/bin/env node
// Size of each part of the standalone bundle against bundle-budget.json.
// Usage: node scripts/bundle-size.cjs [bundle.html]   (exit 1 when over a budget)
// The build keeps one script block per <script> tag of periodic-table.html, in order,
// so each minified block is charged to the source file it came from.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function measure(bundleFile = path.join(ROOT, 'dist', 'periodic-table-standalone.html')) {
  const source = fs.readFileSync(path.join(ROOT, 'periodic-table.html'), 'utf8');
  const bundle = fs.readFileSync(bundleFile, 'utf8');
  const names = [...source.matchAll(/<script(?: src="([^"]+)")?>/g)].map(m => m[1] || 'periodic-table.html');
  const blocks = [...bundle.matchAll(/<script>\n([\s\S]*?)\n<\/script>/g)].map(m => Buffer.byteLength(m[1]));
  if (names.length !== blocks.length) throw Error('bundle has ' + blocks.length + ' script blocks, source has ' + names.length);
  const parts = {};
  names.forEach((name, i) => {
    // elements.js becomes the packed data: element rows and the pooled UI text of every script.
    const key = name === 'elements.js' ? 'data: elements and UI text' : name;
    parts[key] = (parts[key] || 0) + blocks[i];
  });
  const css = bundle.match(/<style data-gzip="([^"]+)"/);
  parts['data: stylesheet'] = css ? Buffer.byteLength(css[1]) : 0;
  const total = Buffer.byteLength(bundle);
  parts['html'] = total - Object.values(parts).reduce((a, b) => a + b, 0);
  return { total, parts };
}

function check(bundleFile) {
  const budget = JSON.parse(fs.readFileSync(path.join(ROOT, 'bundle-budget.json'), 'utf8'));
  const { total, parts } = measure(bundleFile);
  const over = [];
  if (total > budget.total) over.push('total ' + total + ' > ' + budget.total);
  for (const [name, size] of Object.entries(parts)) {
    if (!(name in budget.parts)) over.push(name + ' has no budget');
    else if (size > budget.parts[name]) over.push(name + ' ' + size + ' > ' + budget.parts[name]);
  }
  const assigned = Object.values(budget.parts).reduce((a, b) => a + b, 0);
  if (assigned > budget.total) over.push('part budgets add up to ' + assigned + ', more than the total ' + budget.total);
  return { total, parts, budget, over };
}

if (require.main === module) {
  const { total, parts, budget, over } = check(process.argv[2]);
  const pad = (s, n) => String(s).padStart(n);
  console.log('part'.padEnd(34) + pad('bytes', 10) + pad('budget', 10) + pad('left', 9));
  for (const [name, size] of Object.entries(parts).sort((a, b) => b[1] - a[1]))
    console.log(name.padEnd(34) + pad(size, 10) + pad(budget.parts[name] ?? '-', 10) + pad(budget.parts[name] != null ? budget.parts[name] - size : '-', 9));
  const assigned = Object.values(budget.parts).reduce((a, b) => a + b, 0);
  console.log('total'.padEnd(34) + pad(total, 10) + pad(budget.total, 10) + pad(budget.total - total, 9));
  console.log('not yet given to any part: ' + (budget.total - assigned) + ' bytes');
  if (over.length) { console.error('over budget:\n  ' + over.join('\n  ')); process.exit(1); }
}

module.exports = { measure, check };
