// Builds data/basemap.json (country outlines plus US state lines) from the public-domain
// Natural Earth and US Census shapes packaged as world-atlas and us-atlas.
// Only needed to redraw the map:
//   npm i --no-save world-atlas us-atlas topojson-client topojson-simplify && node scripts/make-basemap.js
const fs = require('fs');
const path = require('path');
const { feature, mesh } = require('topojson-client');
const { presimplify, simplify } = require('topojson-simplify');

const load = (topology, minWeight) => simplify(presimplify(topology), minWeight);
const detailed = new Set(['840', '124', '484']); // United States, Canada, Mexico: drawn at 1:50m, the rest at 1:110m
const ISO2 = { 840: 'US', 124: 'CA', 484: 'MX' };
const flat = ring => ring.flatMap(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]);
const area = ring =>
  Math.abs(
    ring.reduce((sum, p, i) => {
      const q = ring[(i + 1) % ring.length];
      return sum + p[0] * q[1] - q[0] * p[1];
    }, 0) / 2,
  );
const polygons = geometry =>
  !geometry ? [] : geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;

const outlines = (file, minWeight, keep, minArea) => {
  const world = load(require(file), minWeight);
  return feature(world, world.objects.countries)
    .features.filter(keep)
    .map(f => ({
      code: ISO2[f.id] || f.properties.name,
      rings: polygons(f.geometry)
        .flatMap(p => p.filter((ring, i) => (i === 0 ? area(ring) > minArea : area(ring) > 0.2)))
        .map(flat),
    }))
    .filter(c => c.rings.length);
};

const states = load(require('us-atlas/states-10m.json'), 0.004);
const lines = mesh(states, states.objects.states, (a, b) => a !== b).coordinates.map(flat);
const basemap = {
  source: 'Natural Earth (world-atlas) and US Census Bureau (us-atlas), public domain',
  countries: [
    ...outlines('world-atlas/countries-50m.json', 0.01, f => detailed.has(f.id), 0.05),
    ...outlines(
      'world-atlas/countries-110m.json',
      0.1,
      f => !detailed.has(f.id) && f.properties.name !== 'Antarctica',
      0.3,
    ),
  ],
  stateLines: lines,
};
const out = path.join(__dirname, '..', 'data', 'basemap.json');
fs.writeFileSync(out, JSON.stringify(basemap));
console.log(`${out}: ${Math.round(fs.statSync(out).size / 1024)} KB, ${basemap.countries.length} countries`);
