const fs = require('fs');
const vm = require('vm');
const html = fs.readFileSync('/Users/mymac/tt/periodic-table.html', 'utf8');
const m = html.match(/<script>([\s\S]*?)<\/script>/);
const js = m[1];
const start = js.indexOf('const posMap = [');
const end = js.indexOf('posMap.forEach');
let posMapSrc = js.slice(start, end).replace(/^const/, 'var');
const context = {};
vm.runInNewContext(posMapSrc + '\n; posMap', context);
const posMap = context.posMap;

// Now run full script with a minimal DOM stub to simulate createCell
const domSrc = `
  document.addEventListener = function(){};
  document.getElementById = function(id){
    if (id === 'periodic-table') return tableEl;
    throw new Error('unknown id');
  };
  document.createElement = function(tag){
    return {
      tagName: tag,
      className: '',
      style: { display: 'block' },
      children: [],
      appendChild: function(c){ this.children.push(c); return c; },
      setAttribute: function(){},
      addEventListener: function(t, fn){ this._listeners = this._listeners || {}; (this._listeners[t] = this._listeners[t] || []).push(fn); },
    };
  };
  window = window || {};
  window.document = document;
`;
const tableEl = {
  tagName: 'DIV',
  id: 'periodic-table',
  children: [],
  appendChild: function(c){ this.children.push(c); return c; },
  _className: null,
};
vm.runInNewContext(domSrc + '\n' + js, { document: vm.createContext({}) }, { filename: 'verify2', lineBreaker: '\n' });
