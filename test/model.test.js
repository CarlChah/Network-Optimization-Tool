// node --test      (no packages needed)
const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const SAMPLES = require('../src/samples.js');
const { sample, always, close, flow } = require('./helpers.js');

test('the chosen sites are the cheapest of every possible combination', () => {
  for (const goals of [{ service: 0 }, { service: 0, demand: 1.2, freight: 2, spare: 0 }, {}, { articles: 150 }]) {
    const scenario = sample({ goals });
    const ids = scenario.net.facilities.map(f => f.id);
    const capacity = Object.fromEntries(scenario.net.facilities.map(f => [f.id, +f.capacity]));
    const best = MODEL.solve(scenario);
    let lowest = Infinity;
    for (let mask = 1; mask < 2 ** ids.length; mask++) {
      const open = ids.filter((_, i) => (mask >> i) & 1);
      if (open.reduce((t, id) => t + capacity[id], 0) < best.demand) continue; // too small to carry this demand
      const sites = Object.fromEntries(ids.map(id => [id, open.includes(id) ? 'open' : 'closed']));
      lowest = Math.min(lowest, MODEL.solve({ ...scenario, sites }).cost);
    }
    close(best.cost, lowest);
  }
});

test('goods are conserved, capacity holds and every customer is served', () => {
  const scenario = sample({ goals: { spare: 15 } });
  const plan = MODEL.solve(scenario);
  assert.equal(plan.status, 'optimal');
  assert.equal(plan.unmet, 0);
  for (const f of scenario.net.facilities) {
    for (const p of scenario.net.products) {
      const into = flow(plan, l => l.to === f.id && l.product === p.id);
      close(
        into,
        flow(plan, l => l.from === f.id && l.product === p.id),
        1e-6,
      );
    }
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
  const free = MODEL.solve(sample());
  const unused = Object.keys(free.sites).find(id => !free.sites[id].open);
  const used = free.open[0];
  const plan = MODEL.solve(sample({ sites: { [unused]: 'open', [used]: 'closed' } }));
  assert.ok(plan.sites[unused].open && !plan.sites[used].open);
  assert.ok(plan.cost > free.cost);
  const lane = free.lanes.find(l => l.kind === 'out');
  const blocked = MODEL.solve(sample({ blocked: [`${lane.from}|${lane.to}`] }));
  assert.equal(
    flow(blocked, l => l.from === lane.from && l.to === lane.to),
    0,
  );
  assert.equal(MODEL.solve(sample({ goals: { minSites: 5, maxSites: 5 } })).open.length, 5);
});

test('the scope of the study limits what may change', () => {
  const now = sample()
    .net.facilities.filter(f => f.existing)
    .map(f => f.id);
  const add = MODEL.solve(sample({ scope: 'add' }));
  assert.ok(now.every(id => add.sites[id].open));
  const fewer = MODEL.solve(sample({ scope: 'fewer' }));
  assert.ok(fewer.open.every(id => now.includes(id)));
  assert.ok(MODEL.solve(sample()).cost <= Math.min(add.cost, fewer.cost) * 1.0002);
});

test('goals steer the plan', () => {
  const base = MODEL.solve(sample());
  assert.ok(MODEL.solve(sample({ goals: { fastDays: 1, fastShare: 80 } })).fast >= 0.7999);
  assert.ok(MODEL.solve(sample({ goals: { carbonPrice: 600 } })).co2 < base.co2);
  assert.ok(MODEL.solve(sample({ goals: { maxShare: 30 } })).topShare <= 0.3001);
});

test('one site per customer means one site per customer', () => {
  const split = MODEL.solve(sample({ goals: { spare: 0, demand: 1.3 } }));
  const single = MODEL.solve(sample({ goals: { spare: 0, demand: 1.3, single: 1 } }));
  assert.ok(Object.values(single.customers).every(c => c.from.length <= 1));
  assert.ok(single.cost >= split.cost * 0.9995);
});

test('building sizes only help, and direct shipping stays within its share', () => {
  const base = MODEL.solve(sample());
  const sized = MODEL.solve(sample({ goals: { sizes: 1 } }));
  assert.ok(sized.cost <= base.cost * 1.0002);
  const direct = MODEL.solve(sample({ goals: { direct: 40 } }));
  assert.ok(direct.cost <= base.cost * 1.0002);
  for (const [id, c] of Object.entries(direct.customers))
    assert.ok(flow(direct, l => l.kind === 'direct' && l.to === id) <= c.demand * 0.4 + 1);
});

test('automation and contract space are used where they pay, and priced as promised', () => {
  const scenario = sample();
  const plain = MODEL.solve(scenario);
  const mixed = MODEL.solve(sample({ goals: { automate: 1, rent: 1 } }));
  assert.ok(mixed.steered <= plain.steered + 1);
  const ways = new Set(mixed.open.map(id => mixed.sites[id].way));
  assert.ok(ways.has('contract') && ways.has('automated'));
  for (const id of mixed.open) if (mixed.sites[id].way === 'contract') assert.ok(!mixed.sites[id].existing);
  // the cost of a site is its yearly part and its units, whichever way it is run
  const term = label => mixed.terms.find(t => t.label === label).cost;
  const units = part => mixed.open.reduce((t, id) => t + mixed.sites[id].units * mixed.sites[id][part], 0);
  close(term('Handling'), units('labor'));
  close(term('Contract space'), units('rent'));
  // keeping the plan as it is, also when the goals no longer allow it, gives the same plan
  for (const goals of [{ automate: 1, rent: 1 }, {}])
    close(MODEL.solve(sample({ goals }), { fixed: MODEL.keep(mixed) }).steered, mixed.steered);
  // dearer labor makes automation worth more
  const saved = labor => {
    const at = more => MODEL.solve(sample({ goals: { labor, ...more } })).steered;
    return at({}) - at({ automate: 1 });
  };
  assert.ok(saved(2) > saved(1));
});

test('small orders cost more to deliver than full trucks, and more stock costs more', () => {
  const often = MODEL.solve(sample({ goals: { deliveries: 7 } }));
  const rarely = MODEL.solve(sample({ goals: { deliveries: 1 } }));
  assert.ok(often.cost > rarely.cost);
  assert.ok(
    MODEL.solve(sample({ goals: { service: 99 } })).stock > MODEL.solve(sample({ goals: { service: 80 } })).stock,
  );
});

test('stock follows the articles, how often they are reordered, and the number of sites', () => {
  const plan = goals => MODEL.solve(sample({ goals }));
  const usual = plan({});
  const days = (usual.stock / usual.served) * 365;
  assert.ok(days > 25 && days < 50, `${days} days of stock`);
  assert.ok(plan({ reorder: 8 }).stock > usual.stock);
  // each article needs a safety stock of its own at every site: a wide range pulls the network together
  const small = articles => MODEL.solve({ net: SAMPLES.templates.growing(), goals: { articles } });
  assert.ok(small(40).stock > small(1).stock);
  assert.ok(small(40).open.length < small(1).open.length);
  // what a product says about itself wins over Setup
  const scenario = sample({ goals: { articles: 7 } });
  for (const p of scenario.net.products) p.articles = 40;
  close(MODEL.solve(scenario).cost, usual.cost, 1e-6);
  // a plan that is kept as it is costs the same, whatever its first guess at the stock
  const kept = MODEL.solve(sample(), { fixed: MODEL.keep(usual) });
  close(kept.cost, usual.cost, 1e-6);
});

test('every sample can plan its delivery rounds', () => {
  for (const { id, make, goals } of SAMPLES.list.filter(s => s.id !== 'retailer')) {
    const plan = MODEL.solve({ net: make(), goals: { ...goals, stops: 4 } });
    assert.ok(plan.lanes && plan.sharing, id);
    assert.ok(plan.steered <= MODEL.solve({ net: make(), goals }).steered * (1 + 1e-6), id);
  }
});

test('contracts, promises and agreed rates are kept', () => {
  const scenario = sample();
  const base = MODEL.solve(scenario);
  const idle = scenario.net.nodes
    .filter(n => n.type === 'S')
    .map(n => n.id)
    .sort((a, b) => base.sources[a].units - base.sources[b].units)[0];
  const can = scenario.net.supply.filter(s => s.supplier === idle).reduce((t, s) => t + s.qty, 0);
  const share = Math.min(95, Math.ceil((100 * base.sources[idle].units) / can) + 5);
  const bound = structuredClone(scenario);
  bound.net.sources = [{ id: idle, fixed_cost: 0, min_share: share }];
  const kept = MODEL.solve(bound);
  assert.ok(kept.sources[idle].units >= (can * share) / 100 - 1 || !kept.sources[idle].used);

  const [slow] = Object.entries(base.customers).sort((a, b) => b[1].days - a[1].days)[0];
  const promised = structuredClone(scenario);
  promised.net.nodes.find(n => n.id === slow).max_days = 1;
  const quick = MODEL.solve(promised);
  assert.ok(quick.lanes.filter(l => l.to === slow).every(l => l.days <= 1 + 1e-9));

  const lane = base.lanes.find(l => l.kind === 'out');
  const quoted = structuredClone(scenario);
  quoted.net.rates = [{ from: lane.from, to: lane.to, cost_per_unit: 1 }];
  close(MODEL.solve(quoted).lanes.find(l => l.from === lane.from && l.to === lane.to).freight, 1, 1e-9);
});

test('holes in the numbers count as zero and spoil nothing else', () => {
  const scenario = sample();
  const full = MODEL.solve(scenario);
  const [gone] = scenario.net.demand;
  const lost = gone.qty;
  gone.qty = undefined;
  scenario.net.supply[0].qty = '';
  const plan = MODEL.solve(scenario);
  assert.equal(plan.status, 'optimal');
  close(plan.demand, full.demand - lost);
  assert.ok(Number.isFinite(plan.cost));
});

test('events change the period they cover', () => {
  const base = MODEL.solve(sample());
  const site = base.open[0];
  const down = MODEL.solve(sample({ events: [{ ...always, kind: 'outage', target: site, size: 100 }] }));
  assert.ok(!down.sites[site].open && down.cost > base.cost);
  close(
    MODEL.solve(sample({ events: [{ ...always, kind: 'demand', target: '', size: 20 }] })).demand,
    base.demand * 1.2,
    1e-9,
  );
  assert.ok(MODEL.solve(sample({ events: [{ ...always, kind: 'tariff', target: 'CN', size: 30 }] })).cost > base.cost);
  const summer = { ...always, kind: 'fuel', target: '', size: 50, from: 6, to: 8 };
  close(MODEL.solve(sample({ events: [summer] })).cost, base.cost, 1e-9); // a short event leaves the yearly plan alone
  const calm = MODEL.year(sample(), base);
  const fuel = MODEL.year(sample({ events: [summer] }), base);
  assert.ok(fuel[6].cost > calm[6].cost);
  close(fuel[0].cost, calm[0].cost, 1e-9);
});

test('an own demand profile shapes the months', () => {
  const scenario = sample();
  scenario.net.season = [2, ...Array(10).fill(1), 0];
  const months = MODEL.year(scenario, MODEL.solve(scenario));
  close(months[0].demand, 2 * months[1].demand, 1e-6);
  close(months[11].demand, 0, 1e-6);
});

test('demand that cannot be met is reported with the reason', () => {
  const plan = MODEL.solve(sample({ goals: { demand: 3 } }));
  assert.ok(plan.unmet > 0);
  assert.match(plan.notes[0].text, /short at the source/);
  assert.deepEqual(MODEL.solve({ net: SAMPLES.templates.blank() }).need, ['a source', 'a warehouse', 'a customer']);
});

test('every sample network solves to a proven plan that beats today', () => {
  for (const { id, make } of SAMPLES.list) {
    const scenario = { net: make(), goals: {} };
    const plan = MODEL.solve(scenario);
    const today = MODEL.today(scenario);
    assert.equal(plan.status, 'optimal', id);
    assert.equal(plan.unmet, 0, id);
    assert.ok(plan.cost < today.cost, id);
  }
});

// Germany after buying a competitor: a third more volume and three more warehouses, next to the three largest cities
function bought() {
  const net = SAMPLES.list.find(s => s.id === 'germany').make();
  const { capacity, fixed_cost, handling_cost } = net.facilities.reduce((a, b) => (+b.capacity > +a.capacity ? b : a));
  const room = Math.round(((net.demand.reduce((t, d) => t + d.qty, 0) * 0.35) / 3) * 1.5);
  for (const name of ['Dortmund', 'Berlin', 'Munich']) {
    const { lat, lon, country } = net.nodes.find(n => n.id === name);
    net.nodes.push({ id: `DC ${name} (bought)`, type: 'W', country, lat: lat - 0.35, lon: lon - 0.35 });
    const running = Math.round((room * fixed_cost) / capacity);
    net.facilities.push(SAMPLES.newSite(`DC ${name} (bought)`, 1, room, running, handling_cost));
  }
  for (const x of [...net.demand, ...net.supply]) x.qty = Math.round(x.qty * 1.35);
  return { net, goals: {}, sites: {}, blocked: [], events: [] };
}

test('no other number of warehouses is cheaper than the plan', () => {
  const scenario = bought();
  const plan = MODEL.solve(scenario, { sure: true });
  const points = MODEL.curve(scenario).filter(p => !p.unmet);
  for (const p of points) assert.ok(p.cost > plan.cost * (1 - 2e-4), `${p.n} warehouses cost ${p.cost}, ${plan.cost}`);
  assert.ok(MODEL.solve(scenario).cost > plan.cost * 1.001); // this is a network where one search is not enough
  assert.ok(points.some(p => p.n === plan.open.length));
});

test('the numbers of warehouses go on for as long as more of them cost less', () => {
  const net = SAMPLES.list.find(s => s.id === 'global').make();
  for (const f of net.facilities) f.fixed_cost /= 4;
  const points = MODEL.curve({ net, goals: {}, sites: {}, blocked: [], events: [] });
  const best = points.reduce((a, b) => (b.cost < a.cost ? b : a));
  assert.ok(best.n > 9 && points.at(-1).n > best.n, `${best.n} of ${points.at(-1).n}`);
});

test('a search that takes long shows its best plan so far', () => {
  const { make, goals } = SAMPLES.list.find(s => s.id === 'online');
  const drafts = [];
  const scenario = { net: make(), goals: { ...goals, automate: 1, rent: 1 } };
  const plan = MODEL.solve(scenario, { timeLimit: 2500, onDraft: p => drafts.push(p) });
  assert.equal(drafts.length, 1);
  assert.equal(drafts[0].status, 'feasible');
  assert.equal(drafts[0].unmet, 0);
  assert.ok(drafts[0].gap > 0 && drafts[0].steered >= plan.steered * (1 - 1e-9));
  structuredClone(drafts[0]); // it has to fit through a message between threads
});

test('a parcel costs what its distance zone says, whatever the volume', () => {
  const online = SAMPLES.list.find(s => s.id === 'online');
  const net = online.make();
  const ground = net.modes.find(m => m.id === 'ground parcel');
  assert.equal(MODEL.zonePrice(ground, 0), 7.9);
  assert.equal(MODEL.zonePrice(ground, 240), 7.9);
  assert.equal(MODEL.zonePrice(ground, 241), 8.4);
  assert.equal(MODEL.zonePrice(ground, 20000), 13.6); // beyond the last zone its price holds
  assert.deepEqual(MODEL.zonesOf('480 = $8.40; 240: 7.9'), [
    [240, 7.9],
    [480, 8.4],
  ]);
  const plan = MODEL.solve({ net, goals: online.goals, sites: {}, blocked: [], events: [] });
  assert.equal(plan.status, 'optimal');
  assert.equal(plan.unmet, 0);
  const factor = Object.fromEntries(net.products.map(p => [p.id, p.cost_factor]));
  const parcels = plan.lanes.filter(l => l.mode === 'ground parcel');
  assert.ok(parcels.length > 0);
  for (const l of parcels) close(l.freight, MODEL.zonePrice(ground, l.km) * factor[l.product], 1e-9);
});

test("the new network's rules and goals do not make today's network look dearer", () => {
  const plain = MODEL.today({ net: SAMPLES.templates.east(), goals: {}, sites: {}, blocked: [], events: [] });
  const strict = { maxShare: 25, maxCountry: 30, spare: 15, fastShare: 95, dayValue: 5, carbonPrice: 200, automate: 1 };
  const same = MODEL.today({ net: SAMPLES.templates.east(), goals: strict, sites: {}, blocked: [], events: [] });
  close(same.cost, plain.cost, 1e-9);
  assert.equal(same.unmet, 0);
});

test('nobody is left out for being dear to serve, unless that is allowed', () => {
  // so little demand that no site is worth its running cost
  const plan = goals => MODEL.solve(sample({ goals: { demand: 0.01, lostSale: 200, ...goals } }));
  const [all, some] = [plan({}), plan({ everyone: 0 })];
  assert.equal(all.unmet, 0);
  assert.ok(some.unmet > 0 && some.cost < all.cost);
  assert.match(some.notes[0].text, /cost more than the lost sale/);
});
