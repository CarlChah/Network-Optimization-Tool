// node --test      (no packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const SAMPLES = require('../src/samples.js');
const TEMPLATE = require('../src/template.js');

const sample = (more = {}) => ({
  net: SAMPLES.templates.east(),
  goals: {},
  sites: {},
  blocked: [],
  events: [],
  ...more,
});
const all = { from: 1, to: 12, on: true, radius: 600 };
const close = (a, b, tolerance = 2e-4) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
const flow = (plan, test) => plan.lanes.filter(test).reduce((t, l) => t + l.qty, 0);

test('the chosen sites are the cheapest of every possible combination', () => {
  for (const goals of [{}, { demand: 1.3 }, { freight: 2, spare: 0 }]) {
    const scenario = sample({ goals }),
      ids = scenario.net.facilities.map(f => f.id);
    let best = Infinity;
    for (let mask = 1; mask < 2 ** ids.length; mask++) {
      const open = ids.filter((_, i) => (mask >> i) & 1);
      if (open.length < 3) continue; // too small to carry this demand
      best = Math.min(
        best,
        MODEL.solve({
          ...scenario,
          sites: Object.fromEntries(ids.map(id => [id, open.includes(id) ? 'open' : 'closed'])),
        }).cost,
      );
    }
    close(MODEL.solve(scenario).cost, best);
  }
});

test('goods are conserved, capacity holds and every customer is served', () => {
  const scenario = sample({ goals: { spare: 15 } }),
    plan = MODEL.solve(scenario);
  assert.equal(plan.status, 'optimal');
  assert.equal(plan.unmet, 0);
  for (const f of scenario.net.facilities) {
    for (const p of scenario.net.products)
      close(
        flow(plan, l => l.to === f.id && l.product === p.id),
        flow(plan, l => l.from === f.id && l.product === p.id),
        1e-6,
      );
    assert.ok(plan.sites[f.id].load <= f.capacity * 0.85 + 1);
    if (!plan.sites[f.id].open) assert.equal(plan.sites[f.id].units, 0);
  }
  for (const c of Object.values(plan.customers)) close(c.served, c.demand, 1e-6);
  close(
    plan.terms.reduce((t, x) => t + x.cost, 0),
    plan.cost,
    1e-9,
  );
});

test('sites and lanes follow what the user decides', () => {
  const free = MODEL.solve(sample()),
    unused = Object.keys(free.sites).find(id => !free.sites[id].open),
    used = free.open[0];
  const plan = MODEL.solve(sample({ sites: { [unused]: 'open', [used]: 'closed' } }));
  assert.ok(plan.sites[unused].open && !plan.sites[used].open);
  assert.ok(plan.cost > free.cost);
  const lane = free.lanes.find(l => l.kind === 'out'),
    blocked = MODEL.solve(sample({ blocked: [`${lane.from}|${lane.to}`] }));
  assert.equal(
    flow(blocked, l => l.from === lane.from && l.to === lane.to),
    0,
  );
  assert.equal(MODEL.solve(sample({ goals: { minSites: 5, maxSites: 5 } })).open.length, 5);
});

test('goals steer the plan', () => {
  const base = MODEL.solve(sample());
  assert.ok(MODEL.solve(sample({ goals: { fastDays: 1, fastShare: 80 } })).fast >= 0.7999);
  assert.ok(MODEL.solve(sample({ goals: { carbonPrice: 600 } })).co2 < base.co2);
  assert.ok(MODEL.solve(sample({ goals: { maxShare: 30 } })).topShare <= 0.3001);
});

test('events change the year they cover', () => {
  const base = MODEL.solve(sample()),
    site = base.open[0];
  const down = MODEL.solve(sample({ events: [{ ...all, kind: 'outage', target: site, size: 100 }] }));
  assert.ok(!down.sites[site].open && down.cost > base.cost);
  close(
    MODEL.solve(sample({ events: [{ ...all, kind: 'demand', target: '', size: 20 }] })).demand,
    base.demand * 1.2,
    1e-9,
  );
  assert.ok(MODEL.solve(sample({ events: [{ ...all, kind: 'tariff', target: 'CN', size: 30 }] })).cost > base.cost);
  const summer = { ...all, kind: 'fuel', target: '', size: 50, from: 6, to: 8 };
  close(MODEL.solve(sample({ events: [summer] })).cost, base.cost, 1e-9); // a short event leaves the yearly plan alone
  const calm = MODEL.year(sample(), base.open),
    fuel = MODEL.year(sample({ events: [summer] }), base.open);
  assert.ok(fuel[6].cost > calm[6].cost);
  close(fuel[0].cost, calm[0].cost, 1e-9);
});

test('demand that cannot be met is reported with the reason', () => {
  const plan = MODEL.solve(sample({ goals: { demand: 3 } }));
  assert.ok(plan.unmet > 0);
  assert.match(plan.notes[0].text, /short at the source/);
  assert.deepEqual(MODEL.solve({ net: SAMPLES.templates.blank() }).need, ['a source', 'a site', 'a customer']);
});

test('a network survives the trip through the workbook, and mistakes are named', () => {
  const net = SAMPLES.templates.northAmerica();
  const book = () =>
    Object.fromEntries(
      TEMPLATE.sheets(net).map(s => [
        s.name,
        { headers: s.headers, rows: s.rows.map(r => Object.fromEntries(s.headers.map((h, i) => [h, r[i]]))) },
      ]),
    );
  const back = TEMPLATE.read(book(), 'test');
  assert.ok(back.report.ok);
  close(MODEL.solve({ net: back.net }).cost, MODEL.solve({ net }).cost, 1e-9);
  const errors = spoil => {
    const wrong = book();
    spoil(wrong);
    const { report } = TEMPLATE.read(wrong, 'test');
    assert.ok(!report.ok);
    return report.errors.map(e => e.text).join(' ');
  };
  assert.match(
    errors(b => {
      b.nodes.rows[1].lat = 'north';
    }),
    /"lat".*row 3/,
  );
  assert.match(
    errors(b => {
      b.demand.rows[2].customer = 'Atlantis';
    }),
    /"customer".*row 4/,
  );
  assert.match(
    errors(b => {
      delete b.supply;
    }),
    /No "supply" sheet/,
  );
});
