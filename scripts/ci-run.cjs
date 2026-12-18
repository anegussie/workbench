#!/usr/bin/env node
// Runs a command for CI and makes a failure readable on the run page. Output passes through unchanged. When the
// command fails, each "FAIL" line, or the last lines if there are none, becomes an annotation and a row in the job
// summary; annotations can be read without signing in, the raw log cannot.
// Usage: node scripts/ci-run.cjs "Browser tests 1/4" sh check.sh browser 1/4
'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');

// Failed checks in a log, each with the detail lines indented under it.
function failuresIn(lines) {
  const out = [];
  let suite = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], m = /^\s*FAIL\s+(.*)/.exec(line);
    if (!m) { if (/^\S/.test(line)) suite = line.trim(); continue; }
    const detail = [];
    while (i + 1 < lines.length && /^ {6,}\S/.test(lines[i + 1]) && detail.length < 6) detail.push(lines[++i].trim());
    out.push({ suite, text: m[1].trim(), detail: detail.join(' ').slice(0, 600) });
  }
  return out;
}
const escapeData = s => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProp = s => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

function report(title, lines, code) {
  const all = failuresIn(lines), tail = lines.filter(l => l.trim()).slice(-25).join('\n');
  // GitHub keeps ten annotations per step, so the last one counts the rest.
  const shown = all.length > 10 ? all.slice(0, 9) : all;
  const notes = all.length ? shown.map(f => [`${title}: ${f.suite}`, f.text + (f.detail ? '\n' + f.detail : '')]) : [[`${title}: exit code ${code}`, tail]];
  if (shown.length < all.length) notes.push([title, `${all.length - shown.length} more failures are in the job summary and log.`]);
  const summary = `### ${title} failed\n\n` + (all.length ? all.map(f => `- **${f.suite}**: ${f.text}${f.detail ? `\n  \`${f.detail.replace(/`/g, "'")}\`` : ''}`).join('\n')
    : '```\n' + tail + '\n```') + '\n';
  return { annotations: notes.map(([t, d]) => `::error title=${escapeProp(t)}::${escapeData(d)}`), summary };
}

if (require.main === module) {
  const [title, cmd, ...args] = process.argv.slice(2);
  if (!cmd) { console.error('Usage: node scripts/ci-run.cjs "title" command [arguments]'); process.exit(2); }
  const child = spawn(cmd, args, { stdio: ['inherit', 'pipe', 'pipe'] });
  let text = '';
  for (const [from, to] of [[child.stdout, process.stdout], [child.stderr, process.stderr]]) { from.setEncoding('utf8'); from.on('data', d => { text += d; to.write(d); }); }
  child.on('error', e => { console.error(e.message); process.exit(2); });
  child.on('close', (code, signal) => {
    if (!code && !signal) return;
    const { annotations, summary } = report(title, text.replace(/\x1b\[[0-9;]*m/g, '').split('\n'), code ?? signal);
    console.log(annotations.join('\n'));
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    process.exitCode = code || 1;
  });
}
module.exports = { failuresIn, report };
