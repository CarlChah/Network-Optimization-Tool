const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const MAP = require('../src/map.js');
const basemap = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/basemap.json'), 'utf8'));

const room = [45, 66, 44];
const nodes = [
  { id: 'Chicago', type: 'W', lat: 41.9, lon: -87.6 },
  { id: 'Dallas', type: 'C', lat: 32.8, lon: -96.8, size: 60 },
  { id: 'Boston', type: 'C', lat: 42.4, lon: -71.1, size: 38 },
  { id: 'Guam', type: 'C', lat: 13.5, lon: 144.8, size: 1 },
  { id: 'Honolulu', type: 'C', lat: 21.3, lon: -157.9, size: 1 },
];
const ids = list => list.map(n => n.id);

test('a few customers far away do not make the rest of the map tiny', () => {
  const units = n => n.size || 0;
  assert.deepEqual(ids(MAP.core(nodes, 1100, 500, room, units)), ['Chicago', 'Dallas', 'Boston']);
  // but a place that matters stays in the picture, and so does any site
  const large = nodes.map(n => ({ ...n, size: n.size && 25 }));
  assert.equal(MAP.core(large, 1100, 500, room, units).length, 5);
  const site = nodes.map(n => (n.id === 'Honolulu' ? { ...n, type: 'W', size: 0 } : n));
  assert.ok(ids(MAP.core(site, 1100, 500, room, units)).includes('Honolulu'));
});

test('no outline runs across the whole map, and every place is in its country', () => {
  for (const c of basemap.countries)
    for (const r of c.rings) for (let i = 2; i < r.length; i += 2) assert.ok(Math.abs(r[i] - r[i - 2]) < 180, c.code);
  for (const [lat, lon, code] of [
    [66, 177, 'Russia'],
    [67, -175, 'Russia'],
    [40, -100, 'US'],
    [48.9, 2.4, 'EU'],
  ])
    assert.equal(MAP.countryAt(basemap, lat, lon), code);
});
