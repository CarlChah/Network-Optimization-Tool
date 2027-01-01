const test = require('node:test');
const assert = require('node:assert/strict');
const SAMPLES = require('../src/samples.js');
const OCEANS = require('../src/oceans.js');
const MODEL = require('../src/model.js');
const MAP = require('../src/map.js');
const basemap = require('../data/basemap.json');

const offered = SAMPLES.list.filter(s => s.kind === 'region' || s.kind === 'country');
const city = name => SAMPLES.CITIES.find(c => c.name === name);

test('every part of the world is offered, and no company', () => {
  const names = kind => offered.filter(s => s.kind === kind).map(s => s.name);
  assert.deepEqual(names('region'), ['Global', 'Asia', 'Europe', 'North America', 'South America']);
  assert.equal(names('country').length, 10);
  assert.deepEqual(names('country'), [...names('country')].sort());
});

test('the sea is as wide as it is for a ship', () => {
  const sea = (a, b) => OCEANS.route(city(a), city(b)).sea;
  const about = (km, want) => assert.ok(Math.abs(km / want - 1) < 0.08, `${Math.round(km)} km instead of ${want}`);
  about(sea('Shanghai', 'Rotterdam'), 19500); // through Suez
  about(sea('Shanghai', 'Los Angeles'), 10600);
  about(sea('Santos', 'Rotterdam'), 10000);
  about(sea('Singapore', 'Mumbai'), 4500);
  assert.ok(OCEANS.apart(city('Tokyo'), city('Seoul')) && OCEANS.apart(city('Mumbai'), city('Shanghai')));
  assert.ok(!OCEANS.apart(city('London'), city('Paris')) && !OCEANS.apart(city('Chicago'), city('Mexico City')));
});

for (const s of offered)
  test(`${s.name}: a network of its own places that delivers everything, and can be made better`, () => {
    const net = s.make();
    const goals = { ...MODEL.GOALS, ...s.goals, fastDays: net.promise || MODEL.GOALS.fastDays };
    const scenario = { net, goals, sites: {}, blocked: [], events: [], scope: 'all' };
    // goods that come in through a port carry the country they were made in, and a city state is too small for the map
    for (const n of net.nodes)
      if (n.type !== 'S' && !['SG', 'HK'].includes(n.country))
        assert.ok([n.country, ''].includes(MAP.countryAt(basemap, n.lat, n.lon)), n.id);
    const lands = new Set(net.nodes.filter(n => n.type !== 'S').map(n => n.country));
    if (s.kind === 'country') assert.equal(lands.size, 1, [...lands].join());
    else assert.ok(lands.size > 1 || lands.has('EU'));

    const [best, now] = [MODEL.solve(scenario), MODEL.today(scenario)];
    for (const p of [best, now]) assert.ok(p.unmet < 1e-3 * p.demand, `${p.unmet} not delivered`);
    assert.ok(best.cost < now.cost * 0.99, `${best.cost} against ${now.cost}`);

    // nothing drives over water
    const at = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const sails = Object.fromEntries(net.modes.map(m => [m.id, m.over]));
    for (const l of best.lanes)
      if (sails[l.mode] === 'land') assert.ok(!OCEANS.apart(at[l.from], at[l.to]), `${l.from} to ${l.to} by ${l.mode}`);
      else if (sails[l.mode] === 'sea') assert.ok(OCEANS.apart(at[l.from], at[l.to]), `${l.from} to ${l.to} by ship`);
  });
