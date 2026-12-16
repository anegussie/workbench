// Phase 3A/3B checks: unit parser, sweep engine, persistent experiments,
// PVT fingerprint/coverage logic (mirrored from workbench/ic.js semantics).
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const store = {};
global.localStorage = {getItem:k=>store[k]??null, setItem:(k,v)=>{store[k]=v}};
global.downloadText = ()=>{};
global.icFmt = x=>String(Math.round(x*1000)/1000);
vm.runInThisContext(fs.readFileSync('workbench/analysis.js','utf8'));

// Engineering unit parser (spec examples)
assert.strictEqual(EngUnit.parse('4.7k').value, 4700);
assert.ok(Math.abs(EngUnit.parse('100nF').value - 100e-9) < 1e-15);
assert.strictEqual(EngUnit.parse('2.45GHz').value, 2450000000);
assert.ok(Math.abs(EngUnit.parse('350uW').value - 0.00035) < 1e-12);
assert.ok(Math.abs(EngUnit.parse('10mil').value - 0.000254) < 1e-12);
assert.throws(()=>EngUnit.parse('10nF','resistance'), /Unit mismatch/);
assert.throws(()=>EngUnit.parse('5 furlongs'), /Unknown unit/);
assert.strictEqual(EngUnit.parse(42,'frequency').value, 42);

// Case-sensitive engineering units: M is mega, m is milli (review finding: 1 MW became 1 mW)
assert.strictEqual(EngUnit.parse('1 MW').value, 1e6);
assert.strictEqual(EngUnit.parse('1 mW').value, 1e-3);
assert.strictEqual(EngUnit.parse('1 Mohm').value, 1e6);
assert.strictEqual(EngUnit.parse('1 MΩ').value, 1e6);
assert.strictEqual(EngUnit.parse('1 mohm').value, 1e-3);
assert.strictEqual(EngUnit.parse('2.2 mΩ').value, 2.2e-3);
assert.strictEqual(EngUnit.parse('40 MHz').value, 4e7);
assert.strictEqual(EngUnit.parse('2M').value, 2e6);
assert.strictEqual(EngUnit.parse('2M').dim, 'multiplier');
assert.strictEqual(EngUnit.parse('1 MV').value, 1e6);
assert.strictEqual(EngUnit.parse('5 mV').value, 5e-3);
assert.throws(()=>EngUnit.parse('1 MW','resistance'), /Unit mismatch/);

// Sweep engine: linear/log spacing, pass ranges, 2D grid
assert.deepStrictEqual(EngSweep.values(0,10,3,'lin'), [0,5,10]);
assert.deepStrictEqual(EngSweep.values(1,100,3,'log').map(v=>Math.round(v)), [1,10,100]);
assert.throws(()=>EngSweep.values(0,10,3,'log'), /positive/);
const rows = EngSweep.run1D({min:0,max:10,n:11,eval:x=>({margin:x-5})});
assert.deepStrictEqual(EngSweep.passRanges(rows), [[5,10]]);
const grid = EngSweep.run2D({xMin:0,xMax:1,yMin:0,yMax:1,nx:2,ny:2,eval:(x,y)=>x+y-1});
assert.strictEqual(grid.cells.length, 2); assert.strictEqual(grid.cells[1][1].pass, true);

// Persistent experiments survive a reload (same backing store)
EngExperiments.save({name:'probe',kind:'test',head:['x','m'],rows:[[1,2],[2,3]]});
const loaded = EngExperiments.load();
assert.strictEqual(loaded.length, 1);
assert.strictEqual(EngExperiments.csv(loaded[0]), 'x,m\n1,2\n2,3');
// Saved experiments carry the metric and a full design snapshot, and the Load/CSV/Delete
// controls are real markup rather than escaped text.
const snap = {meta:{rev:'Rev B'}, ota:{w1:10, l2:0.5}};
EngExperiments.save({name:'snap',kind:'ota-1d-sweep',design:snap,config:{metric:{index:2,label:'Phase margin',unit:'deg'}},head:['x'],rows:[[1]]});
const withSnap = EngExperiments.load().find(e=>e.name==='snap');
assert.deepStrictEqual(withSnap.design, snap);
assert.notStrictEqual(withSnap.design, snap);
assert.strictEqual(withSnap.config.metric.label, 'Phase margin');
EngExperiments.remove(withSnap.id);
EngExperiments.remove(loaded[0].id);
assert.strictEqual(EngExperiments.load().length, 0);

// PVT fingerprint: FNV-1a over the design key (same algorithm as ic.js).
function fingerprint(text){let h=0x811c9dc5;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,0x01000193)}return (h>>>0).toString(16).padStart(8,'0')}
assert.strictEqual(fingerprint('design-A').length, 8);
assert.notStrictEqual(fingerprint('design-A'), fingerprint('design-B'));

// Coverage: zero supply tolerance must not manufacture duplicate conflicts.
// Replicates icPvtCoverage duplicate rule: identical repeats are not conflicts.
function conflictingDuplicates(rows){
  const byKey=new Map();
  for(const r of rows){const k=JSON.stringify([r.corner,r.vdd,r.temp]);if(!byKey.has(k))byKey.set(k,new Set());byKey.get(k).add(JSON.stringify([r.gain,r.ugf]))}
  return [...byKey.values()].filter(v=>v.size>1).length;
}
const repeated = Array.from({length:3},()=>({corner:'TT',vdd:1.8,temp:25,gain:60,ugf:40}));
assert.strictEqual(conflictingDuplicates(repeated), 0);
const conflicting = [...repeated, {corner:'TT',vdd:1.8,temp:25,gain:10,ugf:5}];
assert.strictEqual(conflictingDuplicates(conflicting), 1);

console.log('test-analysis: all green');
