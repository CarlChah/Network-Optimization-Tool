const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const ANALYSIS = require('../src/analysis.js');
const DECISION = require('../src/decision.js');
const SAMPLES = require('../src/samples.js');
const { sample, close } = require('./helpers.js');

test('new sites are only recommended when the full model agrees they pay', () => {
  const r = ANALYSIS.greenfield(sample(), { cities: SAMPLES.CITIES });
  assert.ok(r.proposals.length > 0);
  assert.ok(r.after.cost <= r.before.cost * 1.0002);
  for (const p of r.proposals.filter(p => p.chosen && !p.standing)) assert.ok(p.facility.capacity > 0);
  // more sites never make the freight longer
  const costs = r.byCount.map(x => x.n);
  assert.deepEqual(
    costs,
    [...costs].sort((a, b) => a - b),
  );
});

test('random futures are the same for every network and repeat with the same seed', () => {
  const scenario = sample();
  const keep = MODEL.keep(MODEL.solve(scenario));
  const networks = [
    { name: 'one', keep },
    { name: 'two', keep },
  ];
  const [a, b] = ANALYSIS.futures(scenario, networks, { count: 25 });
  close(a.mean, b.mean, 1e-9);
  assert.ok(a.low <= a.median && a.median <= a.high && a.high <= a.worst + 1e-6);
  close(ANALYSIS.futures(scenario, networks, { count: 25 })[0].mean, a.mean, 1e-9);
});

test('in a random future today does not chase the goals of the new network', () => {
  const plain = sample();
  const strict = sample({ goals: { fastDays: 1, fastShare: 95 } });
  const today = [{ name: 'Today', keep: MODEL.keep(MODEL.today(plain)), today: true }];
  const [a, b] = [plain, strict].map(s => ANALYSIS.futures(s, today, { count: 5 })[0]);
  close(a.mean, b.mean, 1e-9);
  assert.deepEqual(
    [...a.byRun].sort((x, y) => x - y),
    a.costs,
  );
});

test('losing a site or a source never makes the plan cheaper', () => {
  const scenario = sample();
  const { rows, risk } = ANALYSIS.knockouts(scenario, MODEL.solve(scenario));
  assert.ok(rows.length >= 3);
  assert.ok(rows.every(r => r.week > -1 && r.lost >= 0 && r.lost <= 1));
  assert.ok(risk.score >= 0 && risk.score <= 100);
  // a new site is paid for while it is down, so losing it cannot look like a saving
  const three = MODEL.solve(scenario, { fixed: scenario.net.facilities.slice(0, 5).map(f => f.id) });
  assert.ok(ANALYSIS.knockouts(scenario, three).rows.every(r => r.week > -1));
});

test('each way to run a site is cheapest at the volume where the comparison says so', () => {
  const scenario = sample({ goals: { automate: 1, rent: 1 } });
  const plan = MODEL.solve(scenario);
  const r = ANALYSIS.ways(scenario, plan);
  assert.ok(r.free <= r.own);
  assert.equal(r.rows.length, plan.open.length);
  for (const x of r.rows) {
    const cost = (way, units) => {
      const o = x.options.find(y => y.way === way);
      return o ? o.fixed / units + o.each : Infinity;
    };
    if (x.existing) assert.ok(!x.options.some(o => o.way === 'contract'));
    else assert.ok(cost('contract', 1000) < cost('own', 1000) && cost('contract', 1e6) > cost('own', 1e6));
    assert.ok(cost('automated', 1e6) < cost('own', 1e6));
  }
});

test('an offer for warehouse space is worth taking up to the price where the plan costs the same without it', () => {
  const s = sample();
  const plan = MODEL.solve(s);
  const site = plan.open.find(id => !plan.sites[id].existing);
  const asked = { site, name: 'Provider A', price: 5, fee: 150000, once: 50000, capacity: 0 };
  const r = ANALYSIS.offer(s, plan, asked);
  assert.ok(r.saves > 0 && r.limit.price > asked.price);
  assert.ok(r.points.every((p, i, all) => !i || p.saves <= all[i - 1].saves + 1));
  const at = price =>
    MODEL.solve({ ...s, net: { ...s.net, offers: [{ ...asked, price, only: 1 }] }, sites: { [site]: 'open' } });
  close(at(r.limit.price).steered, plan.steered, 3e-4);
  // a plan that may use it does so below that price, and not above it
  const may = price => MODEL.solve({ ...s, net: { ...s.net, offers: [{ ...asked, price }] } });
  assert.equal(may(r.limit.price * 0.9).sites[site].size, 'offer Provider A');
  assert.notEqual((may(r.limit.price * 1.1).sites[site] || {}).size, 'offer Provider A');
});

test('a provider can take over a site that runs today, once it is closed as your own', () => {
  const s = sample();
  const f = s.net.facilities.find(f => +f.existing);
  s.net.offers = [{ site: f.id, name: '', price: 0.5, fee: 0, once: 1000, capacity: 0 }];
  s.sites = { [f.id]: 'open' };
  assert.equal(MODEL.solve(s).sites[f.id].way, 'contract');
  const { steps } = DECISION.roadmap(s, { ...DECISION.LONG_TERM, years: 1, growth: 0, inflation: 0 });
  assert.ok(steps[0].moves.some(([what, id]) => what === 'hand' && id === f.id));
  assert.ok(steps[0].cost >= +f.close_cost + 1000);
});

test('why a site is in the plan, or not: the other way round costs more, and says what would turn it', () => {
  const scenario = sample();
  const plan = MODEL.solve(scenario);
  for (const id of Object.keys(plan.sites)) {
    const r = ANALYSIS.why(scenario, plan, id);
    if (!r) continue;
    assert.equal(r.now, plan.open.includes(id));
    assert.ok(r.extra > -plan.cost * 1e-3, `${id} ${r.extra}`);
    close(
      r.terms.reduce((t, x) => t + x.change, 0),
      r.cost,
      1e-3 * plan.cost,
    );
    // at a running cost a little past the turning point the answer is the other one
    const net = structuredClone(scenario.net);
    const past = r.even + (r.now ? 1 : -1) * plan.cost * 0.002;
    if (r.fixed <= 0 || past < 0) continue;
    const f = net.facilities.find(f => f.id === id);
    f.fixed_cost *= past / r.fixed;
    assert.equal(MODEL.solve({ ...scenario, net }).open.includes(id), !r.now, id);
  }
});

test('buying less in one country costs more a year, and extra stock is priced at what it costs to hold', () => {
  const scenario = { net: SAMPLES.templates.growing(), goals: {}, sites: {}, blocked: [], events: [] };
  const plan = MODEL.solve(scenario);
  const r = ANALYSIS.sourcing(scenario, plan);
  assert.equal(r.country, 'CN');
  assert.equal(r.home, 'US');
  assert.equal(r.products.find(p => p.id === 'Bulk').cover, 0); // nobody else sells it
  for (let i = 1; i < r.rows.length; i++) {
    assert.ok(r.rows[i].cost >= r.rows[i - 1].cost && r.rows[i].month <= r.rows[i - 1].month * 1.001);
    assert.ok(r.rows[i].most <= r.rows[i].cap / 100 + 1e-6 && r.rows[i].unmet < 1);
  }
  const value = Object.fromEntries(scenario.net.products.map(p => [p.id, p.value]));
  const at = Object.fromEntries(scenario.net.nodes.map(n => [n.id, n.country]));
  const bought = plan.lanes.filter(l => at[l.from] === 'CN').reduce((t, l) => t + l.qty * value[l.product], 0);
  close(r.reserve, (bought / 12) * 0.25, 1e-6);
  const home = ANALYSIS.sourcing(sample(), MODEL.solve(sample()));
  assert.ok(home.share > 0 && home.country !== home.home);
});

test('faster and greener plans cost more, step by step', () => {
  for (const kind of ['speed', 'carbon']) {
    const points = ANALYSIS.frontier(sample(), kind);
    assert.ok(points.length >= 2);
    const by = [...points].sort((a, b) => a.cost - b.cost);
    for (let i = 1; i < by.length; i++)
      if (kind === 'speed') assert.ok(by[i].fast >= by[i - 1].fast - 1e-6);
      else assert.ok(by[i].co2 <= by[i - 1].co2 + 1e-6);
  }
});

test('the cost to serve adds up to the cost of the plan', () => {
  const plan = MODEL.solve(sample());
  const served = ANALYSIS.costToServe(plan).reduce((t, r) => t + r.cost, 0);
  assert.ok(served <= plan.cost * 1.001 && served >= plan.cost * 0.95, `${served} of ${plan.cost}`);
});

test('assumptions that matter are ranked by how far they move the cost', () => {
  const { rows } = ANALYSIS.sensitivity(sample(), MODEL.solve(sample()), { by: 20 });
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].swing >= rows[i].swing);
  const demand = rows.find(r => r.label === 'Demand');
  assert.ok(demand.low.cost < 0 && demand.high.cost > 0);
  assert.ok(rows.every(r => r.low.stick > -1e3 && r.high.stick > -1e3)); // sticking to the plan is never better
});

test('what today’s sites can still give adds up, and the network comes on top of it', () => {
  const net = sample().net;
  const sites = net.facilities.filter(f => +f.existing).map(f => f.id);
  // as in a list of shipments: the first customers are served from a site that is not the best one
  const now = MODEL.today(sample()).customers;
  const wrong = Object.keys(now).slice(0, 3);
  const current = Object.keys(now).map(id => ({
    customer: id,
    site: wrong.includes(id) ? sites.find(s => s !== now[id].from[0]) : now[id].from[0],
  }));
  const scenario = sample({ net: { ...net, current } });
  const plan = MODEL.solve(scenario);
  const r = ANALYSIS.inPlace(scenario, plan);
  close(r.today.cost, MODEL.today(scenario).cost);
  close(r.today.cost - r.rows.reduce((t, x) => t + x.saves, 0), r.run.cost);
  const assign = r.rows.find(x => x.id === 'assign');
  assert.ok(assign.saves > 0);
  assert.deepEqual(assign.moved.map(c => c.id).sort(), [...wrong].sort());
  assert.ok(r.rows.every(x => x.saves >= 0 && x.on === x.saves > 0));
  assert.deepEqual(r.run.open, r.today.open);

  // what the user does not count on is left out, but its own worth is known
  const less = ANALYSIS.inPlace(scenario, plan, { without: ['assign', 'share', 'bulk', 'restock', 'range'] });
  close(less.run.cost, r.today.cost);
  close(less.best.cost, plan.cost);
  close(less.rows.find(x => x.id === 'assign').alone, assign.saves);

  // the network on top is the best one for the levers that count
  const ways = ANALYSIS.levers(scenario);
  const all = r.rows.filter(x => x.on).reduce((s, x) => ways[x.id](s), scenario);
  close(r.best.cost, MODEL.solve(all).cost, 2e-3);
});

test('a tariff can be paid, or answered with other suppliers and other sites', () => {
  const tariff = (target, size = 25) => ({ kind: 'tariff', target, size, from: 1, to: 12, on: true });
  const net = SAMPLES.templates.europe();
  const scenario = { net, goals: {}, sites: {}, blocked: [], events: [tariff('CN'), tariff('TR')] };
  const plan = MODEL.solve(scenario);
  const calm = MODEL.today({ ...scenario, events: [] });
  const r = ANALYSIS.tariffs(scenario, plan);
  assert.equal(r.example, false);
  close(r.before, calm.cost);
  // paying: a quarter of the value of everything that comes from there
  const worth = Object.fromEntries(net.products.map(p => [p.id, p.value]));
  const taxed = calm.lanes.filter(l => l.from === 'Port of Rotterdam');
  close(r.pay, 0.25 * taxed.reduce((t, l) => t + l.qty * worth[l.product], 0));
  close(r.before + r.same, MODEL.today(scenario).cost);
  assert.ok(r.same < 0.5 * r.pay);
  close(r.best.cost, plan.cost - calm.cost, 1e-3);
  // what leaves one source is bought from the others
  const at = r.rows.find(x => x.id === 'Port of Rotterdam');
  assert.ok(at.points === 25 && at.after < 0.2 * at.before);
  close(r.rows.reduce((t, x) => t + x.after - x.before, 0) / at.before, 0, 1e-6);
  // a higher tariff never costs less, and never more than paying it
  r.steps.forEach((s, i) => {
    assert.ok(s.same <= s.pay + 1);
    if (i) assert.ok(s.same >= r.steps[i - 1].same - 1 && s.units <= r.steps[i - 1].units + 1);
  });

  // nobody else makes it: there is nothing to do but pay
  const one = { ...scenario, net: SAMPLES.templates.growing(), events: [tariff('CN'), tariff('MX')] };
  const stuck = ANALYSIS.tariffs(one, MODEL.solve(one));
  close(stuck.same, stuck.pay);
  assert.deepEqual(stuck.alone.sort(), ['Bulk', 'Packaged']);

  // a lower duty at the same time is not part of the bill
  const mixed = { ...scenario, events: [tariff('MX'), tariff('CN', -10)] };
  assert.equal(ANALYSIS.tariffs(mixed, MODEL.solve(mixed)).pay, 0);

  // without a tariff it plays one on everything from abroad, and the study stays as it is
  const quiet = { ...scenario, events: [] };
  const example = ANALYSIS.tariffs(quiet, MODEL.solve(quiet), { size: 25 });
  assert.equal(example.example, true);
  close(example.pay, r.pay);
  close(example.same, r.same);
  assert.deepEqual(quiet.events, []);
});
