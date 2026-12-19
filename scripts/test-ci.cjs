// CI checks: a failure becomes a readable annotation, and the parts of the browser suite and the AI tests cover every suite once.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { report } = require('./ci-run.cjs');
const root = path.join(__dirname, '..'), run = (...args) => spawnSync(process.execPath, [path.join(__dirname, 'ci-run.cjs'), ...args], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });

const log = ['CPU limits', '  ok   a beam is flagged FAIL on stress', '  FAIL the bar: fits, 100%', '         got 2 rows', '  ok   next', '', 'failures:', '  - the bar'];
const { annotations, summary } = report('Browser 1/4', log, 1);
assert.deepEqual(annotations, ['::error title=Browser 1/4%3A CPU limits::the bar: fits, 100%25%0Agot 2 rows']);
assert.match(summary, /\*\*CPU limits\*\*: the bar: fits, 100%/);
assert.match(report('AI', ['TypeError: x is not a function'], 1).annotations[0], /exit code 1::TypeError: x is not a function/);
const many = report('B', Array.from({ length: 14 }, (_, i) => '  FAIL check ' + i), 1);
assert.equal(many.annotations.length, 10); assert.match(many.annotations[9], /5 more failures/); assert.equal(many.summary.match(/check \d+/g).length, 14);

const good = run('T', process.execPath, '-e', 'console.log("fine")'), bad = run('T', process.execPath, '-e', 'console.log("  FAIL it broke"); process.exit(3)');
assert.equal(good.status, 0); assert.equal(good.stdout, 'fine\n');
assert.equal(bad.status, 3); assert.match(bad.stdout, /^ {2}FAIL it broke\n::error title=T%3A ::it broke/);

// The workflow runs each part of the browser suite exactly once.
const ci = fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'), parts = JSON.parse('[' + /part: \[([^\]]+)\]/.exec(ci)[1] + ']');
const of = +/browser \$\{\{ matrix\.part \}\}\/(\d+)/.exec(ci)[1];
assert.deepEqual(parts, Array.from({ length: of }, (_, i) => i + 1));
assert.equal(spawnSync(process.execPath, [path.join(root, 'test-table.cjs'), '--shard', '5/4']).status, 2);
// And each part of the AI tests.
const ai = [...ci.matchAll(/check\.sh ai (\d+)\/(\d+)/g)].map(m => [+m[1], +m[2]]);
assert.ok(ai.length > 1 && ai.every(([part, count], i) => part === i + 1 && count === ai.length), 'AI test parts: ' + JSON.stringify(ai));
assert.equal(spawnSync(process.execPath, [path.join(__dirname, 'test-ai.cjs'), '--shard', '4/3']).status, 2);
console.log('CI checks passed');
