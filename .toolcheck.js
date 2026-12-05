() => {
  const v = document.getElementById('tools-view');
  const problems = [];
  const inputs = [...v.querySelectorAll('input[type=number]')];
  for (const inp of inputs) {
    const orig = inp.value;
    inp.value = '';
    try { inp.dispatchEvent(new Event('input')); } catch (e) { problems.push(inp.id + ': THREW ' + e.message); }
    const t = v.innerText;
    if (t.indexOf('NaN') >= 0 || t.indexOf('Infinity') >= 0 || t.indexOf('undefined') >= 0) {
      const i = Math.max(t.indexOf('NaN'), t.indexOf('undefined'), t.indexOf('Infinity'));
      problems.push(inp.id + ' -> ...' + t.slice(Math.max(0, i - 60), i + 40).replace(/\n/g, ' '));
    }
    inp.value = orig;
    inp.dispatchEvent(new Event('input'));
  }
  return 'inputs=' + inputs.length + '\n' + (problems.length ? problems.join('\n') : 'clean');
}
