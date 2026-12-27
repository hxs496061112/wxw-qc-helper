// Run from repo root: node tests/bench-orders.cjs [path/to/content.js]
const fs = require('node:fs');
const assert = require('node:assert/strict');
const src = fs.readFileSync(process.argv[2] || 'extension/content.js', 'utf8');
const start = src.indexOf('function scanCodes(');
const end = src.indexOf('function resumeCard', start);
assert.ok(start >= 0 && end > start);
// Load only the pure helpers, leaving Edge's content script bootstrap untouched.
const { scan, productKey } = new Function([
  src.match(/^const tokens=.*$/m)[0],
  src.match(/^const productKey=.*$/m)[0],
  'let renderedKey, shownCodes;',
  src.slice(start, end),
  'return { productKey, scan(data, key, known, accepted) {',
  '  renderedKey = key; shownCodes = known; return scanCodes(data, accepted);',
  '} };',
].join('\n'))();

const base = {
  items: [{ name: 'item', spec: 's', qty: 1, size: '38' }], total: 1,
  order: 'A，B A；C', codes: ['carrier track', 'new'], remarks: { ready: false },
};
const key = productKey(base);
const known = ['A', 'B', 'A', 'C', 'track', 'missing'];
const ids = known.slice(0, 4);
assert.deepEqual(scan(base, key, known), [...ids, 'track']);
assert.deepEqual(scan(base, 'stale', known), ids);
assert.deepEqual(scan(base, key, known, 'new'), [...ids, 'new']);
assert.deepEqual(scan(base, key, known, 'B'), ids);
assert.deepEqual(scan(base, key, ['track', 'track']), [...ids, 'track', 'track']);
assert.deepEqual(scan({ ...base, remarks: { ready: true } }, key, known), ids);
assert.deepEqual(scan({ ...base, remarks: { tracking: 'other' } }, key, known), [...ids, 'other']);

for (const n of [1, 10, 100, 500, 2000, 10000]) {
  const orders = Array.from({ length: n }, (_, i) => 'G' + (100000000 + i));
  const data = { ...base, order: orders.join(', ') };
  const rendered = productKey(data);
  const previous = [...orders, 'track'];
  const times = [];
  for (let i = 0; i < 18; i++) {
    const t = performance.now();
    const out = scan(data, rendered, previous);
    if (i >= 3) times.push(performance.now() - t);
    assert.deepEqual(out, previous);
  }
  console.log(n, times.sort((x, y) => x - y)[7]);
}
