const src = require('fs').readFileSync('/Users/mymac/tt/periodic-table.html','utf8');
// extract script
const m = src.match(/<script>([\s\S]*?)<\/script>/);
const code = m[1];
try {
  new Function(code)();
  console.log('JS executed without error');
} catch (err) {
  console.log('JS ERROR:');
  console.log(err.message);
  console.log('Stack:', err.stack);
}
