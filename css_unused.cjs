/* Find CSS rules whose selectors never appear in the markup or JS-generated HTML. */
const fs = require('fs');
const html = fs.readFileSync('periodic-table.html', 'utf8');
const styleBlocks = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]);
const css = styleBlocks.join('\n');
const rest = html.replace(/<style>[\s\S]*?<\/style>/g, '');

// collect every class token used in the rest of the document (markup + JS strings)
const usedClasses = new Set();
for (const m of rest.matchAll(/class(?:Name)?\s*=\s*(?:"([^")"]*"|'[^']*')/g)) for (const c of m[1].split(/\s+/)) if (c) usedClasses.add(c);
for (const m of rest.matchAll(/classList\.(?:add|remove|toggle|contains)\(\s*["']([^"']+)["']/g)) usedClasses.add(m[1]);
for (const m of rest.matchAll(/\.\(([a-z]+)\)\.[a-z]/gi)) {} // noop
// also treat any bare word appearing in a string literal as potentially a class
const wordsInStrings = new Set();
for (const m of rest.matchAll(/"([^"]{0,400})"/g)) m[1].split(/[^A-Za-z0-9-]+/).forEach(w => wordsInStrings.add(w));

const ruleRe = /([^\{}]+)\{([^{}]*)\}/g;
let count = 0;
const unused = [];
for (const m of css.matchAll(ruleRe)) {
  const sel = m[0].split('{')[0].trim();
  if (!sel || sel.startsWith('@') || /^\/\*/.test(sel)) continue;
  count++;
  const tokens = [...sel.matchAll(/\.([A-Za-z][A-Za-z0-9_-]*)|#([A-Za-z][A-Za-z0-9_-]*)|\[([A-Za-z-]+)=/g)];
  if (!tokens.length) continue;
  const allMissing = tokens.every(t => {
    if (t[1]) return !usedClasses.has(t[1]) && !wordsInStrings.has(t[1]);
    if (t[2]) return !rest.includes('id="' + t[2] + '"') && !rest.includes("'#" + t[2] + "'") && !rest.includes('#' + t[2]);
    return !rest.includes('[' + t[3]);
  });
  if (allMissing) unused.push({sel: sel.slice(0, 60), body: m[2].trim().slice(0, 80)});
}
console.log('total rules parsed:', count);
console.log('selectors with no matching element/class in the document: ' + unused.length);
unused.forEach(u => console.log('  UNUSED: ' + u.sel + ' { ' + u.body + ' }'));
