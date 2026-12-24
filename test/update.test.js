const test = require('node:test');
const assert = require('node:assert/strict');
const SHIPMENTS = require('../src/shipments.js');
const TEMPLATE = require('../src/template.js');
const SAMPLES = require('../src/samples.js');
const BOOKS = require('../src/books.js');
const MODEL = require('../src/model.js');
const ANALYSIS = require('../src/analysis.js');
const UPDATE = require('../src/update.js');
const { close } = require('./helpers.js');

const { headers, rows } = SHIPMENTS.example(ANALYSIS.random(7).uniform);
const table = (list = rows) => ({ headers, rows: list.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) });
const inbound = 'Los Angeles, CA; Savannah, GA';
const read = (list, options = {}) => {
  const made = SHIPMENTS.read(list, { inbound, ...options });
  assert.ok(made.tables, made.report.errors.map(e => e.text).join(' '));
  return { ...made, ...TEMPLATE.read(made.tables, { name: 'Test', unit: made.unit, perVehicle: made.perVehicle }) };
};
const first = read(table());
const total = net => net.demand.reduce((s, d) => s + d.qty, 0);
const month = r => +r[0].slice(5, 7);
const newer = (made, old = first.net) =>
  UPDATE.merge(old, made.net, made.facts, !!(made.net.current && made.net.current.length));

test('the same shipments again change nothing', () => {
  const m = newer(read(table()));
  const c = UPDATE.compare(first.net, m.net);
  close(c.total[1] / c.total[0], 1, 0.001);
  assert.equal(m.share, 1);
  assert.deepEqual([m.added, m.opened, m.closed, m.grown], [[], [], [], []]);
  assert.ok(c.customers.every(x => Math.abs(x.to - x.from) <= 1));
  assert.equal(m.net.nodes.length, first.net.nodes.length);
});

test('a quiet quarter stands for the same year', () => {
  const made = read(table(rows.filter(r => month(r) <= 3)));
  const m = newer(made);
  assert.ok(m.covered < 0.95, `the first months are quiet: ${m.covered}`);
  close(total(m.net) / total(first.net), 1, 0.06);
  // without the season it would look like a loss of customers
  assert.ok(total(made.net) / total(first.net) < 0.93);
});

test('new customers, a site that opened and one that closed', () => {
  const at = Object.fromEntries(headers.map((h, i) => [h, i]));
  const site = first.net.facilities.find(f => !f.existing && /Los Angeles|Riverside|Phoenix/.test(f.id));
  assert.ok(site, first.net.facilities.map(f => f.id).join());
  const city = site.id.replace(/^DC /, '');
  const moved = rows.map(r => {
    const s = [...r];
    if (s[at['Origin City']] === 'Chicago') Object.assign(s, { 1: city + ' DC', 2: city, 3: city === 'Phoenix' ? 'AZ' : 'CA', 4: '' }); // prettier-ignore
    return s;
  });
  const far = Array.from({ length: 40 }, (_, i) => {
    const s = [...rows[i * 9]];
    [s[5], s[6], s[7]] = ['Anchorage', 'AK', '99501'];
    return s;
  });
  const m = newer(read(table([...moved, ...far])));
  assert.deepEqual(m.opened, [site.id]);
  assert.deepEqual(m.closed, ['Chicago DC']);
  assert.equal(m.added.length, 1);
  assert.match(m.added[0], /Anchorage/);
  assert.ok(m.share < 1 && m.share > 0.9);
  // what the new network says has to be solvable, with the same sites, sources and costs
  const p = MODEL.solve({ net: m.net, goals: {}, sites: {}, blocked: [], events: [] });
  assert.ok(p.lanes && p.unmet < 1);
  assert.deepEqual(m.net.supply, first.net.supply);
});

test('a file without origins, or with codes for the sites on screen, still finds them', () => {
  const sites = first.net.facilities
    .filter(f => f.existing)
    .map(f => ({ name: f.id, ...first.net.nodes.find(n => n.id === f.id) }))
    .map(({ name, lat, lon, country }) => ({ name, lat, lon, nation: country }));
  const bare = table().rows.map(r => Object.fromEntries(Object.entries(r).filter(([k]) => !/^Origin/.test(k))));
  const none = read({ headers: headers.filter(h => !/^Origin/.test(h)), rows: bare }, { sites });
  assert.equal(none.facts.origins, 2);
  const coded = table().rows.map(({ 'Origin City': a, 'Origin State': b, 'Origin Zip': c, ...r }) => r);
  const m = newer(read({ headers: headers.filter(h => !/^Origin /.test(h)), rows: coded }, { sites }));
  assert.deepEqual([m.opened, m.closed], [[], []]);
});

test('what was paid tells dearer freight from more freight', () => {
  const at = headers.indexOf('Freight Cost');
  const old = { ...BOOKS.fit(first.net, { freight: first.facts.bill }).net, paid: first.facts.paid };
  // 10% dearer, and customers in California buy twice as much, which makes the average trip longer
  const more = rows.flatMap(r => (r[6] === 'CA' ? [r, r] : [r]));
  const dear = read(table(more.map(r => r.map((v, i) => (i === at ? v * 1.1 : v)))));
  const m = UPDATE.merge(old, dear.net, dear.facts, true);
  const by = UPDATE.dearer(old.paid, m.net.paid);
  close(by, 1.1, 0.001);
  close(UPDATE.compare(old, BOOKS.dearer(m.net, { freight: by })).freight, 1.1, 0.01);
  assert.equal(UPDATE.dearer(old.paid, []), null);
  assert.equal(UPDATE.dearer(undefined, m.net.paid), null);
});

test('a plan is held against newer numbers, and says when to look again', () => {
  const net = SAMPLES.templates.growing();
  const was = { net, goals: {}, sites: {}, blocked: [], events: [] };
  const plan = MODEL.solve(was);
  const before = { sites: plan.open, cost: plan.cost, demand: plan.demand, scenario: was };
  // nothing changed: it holds, and costs what it did
  const same = ANALYSIS.hold(was, plan, { before });
  assert.ok(same.then.holds);
  close(same.then.extra, 0, 1);
  close(same.then.stay.cost, plan.cost, 1);

  const grown = { ...was, net: { ...net, demand: net.demand.map(d => ({ ...d, qty: d.qty * 3 })) } };
  const best = MODEL.solve(grown);
  const r = ANALYSIS.hold(grown, best, { before });
  assert.ok(!r.then.holds);
  const stay = MODEL.solve(grown, { fixed: { sites: Object.fromEntries(plan.open.map(id => [id, null])) } });
  assert.ok(stay.unmet > best.unmet + 1 || stay.steered > best.steered * 1.01);

  // every limit is true: just inside it the sites are still good enough, at the next step they are not
  const { rows: list } = ANALYSIS.hold(was, plan);
  assert.equal(list.length, 2);
  for (const [i, key] of ['demand', 'freight'].entries())
    for (const side of [list[i].low, list[i].high]) {
      const gap = by => {
        const s = { ...was, goals: { [key]: 1 + by / 100 } };
        const b = MODEL.solve(s);
        const f = MODEL.solve(s, { fixed: { sites: Object.fromEntries(plan.open.map(id => [id, null])) } });
        return f.unmet > b.unmet + 1 ? Infinity : f.steered / b.steered - 1;
      };
      if (side.until) assert.ok(gap(side.until) <= 0.011, `${key} ${side.until}`);
      if (side.then) assert.ok(gap(side.then.to) > 0.009, `${key} ${side.then.to}`);
    }
});
