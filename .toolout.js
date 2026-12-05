() => {
  const ids = ['formulaOut','solOut','gasOut','phaseOut','heatOut','actOut','htOut','phOut','pctOut','cellOut','alloyOut','vpOut','galOut','subOut','partOut','selOut'];
  return ids.map(i => { const el = document.getElementById(i); return i + ': ' + (el ? (el.innerText||'').replace(/\n/g,' | ').slice(0,220) : 'MISSING'); }).join('\n');
}
