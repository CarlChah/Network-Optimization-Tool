const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const ROUNDS = require('../src/rounds.js');
const ANALYSIS = require('../src/analysis.js');
const SAMPLES = require('../src/samples.js');
const { close } = require('./helpers.js');

const growing = (stops, more = {}) => ({
  net: SAMPLES.templates.growing(),
  goals: { stops, ...more },
  sites: {},
  blocked: [],
  events: [],
});
const built = scenario => {
  const plan = MODEL.solve(scenario);
  const D = MODEL.prepare(scenario);
  return { plan, D, trucks: ROUNDS.build(D, plan) };
};
const lastLeg = plan => plan.lanes.filter(l => l.kind === 'out').reduce((t, l) => t + l.qty * l.freight, 0);

test('every round fits the truck, keeps to the limit and is cheaper than its customers alone', () => {
  for (const stops of [2, 3, 5]) {
    const { plan, D, trucks } = built(growing(stops));
    assert.ok(trucks.list.length > 0);
    const seen = new Set();
    for (const r of trucks.list) {
      assert.ok(r.stops.length >= 2 && r.stops.length <= stops);
      assert.ok(r.full <= 1 + 1e-9);
      assert.ok(r.cost < r.alone);
      let km = 0;
      r.stops.forEach((id, i) => (km += D.between(i ? r.stops[i - 1] : r.site, id)));
      close(km, r.km, 1e-9);
      for (const id of r.stops) {
        assert.ok(plan.customers[id].from.includes(r.site));
        assert.ok(!seen.has(r.site + id));
        seen.add(r.site + id);
      }
    }
  }
});

test('the plan books exactly what its rounds cost', () => {
  for (const id of ['growing', 'northAmerica']) {
    const { plan, trucks } = built({ ...growing(4), net: SAMPLES.templates[id]() });
    close(lastLeg(plan), trucks.after, 2e-3);
    close(
      plan.terms.reduce((t, x) => t + x.cost, 0),
      plan.cost,
      1e-9,
    );
  }
});

test('stops come in the shortest order', () => {
  const { D, trucks } = built(growing(5));
  const orders = list =>
    list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map(o => [x, ...o]));
  for (const r of trucks.list) {
    const length = o => o.reduce((t, id, i) => t + D.between(i ? o[i - 1] : r.site, id), 0);
    assert.ok(r.km <= Math.min(...orders(r.stops).map(length)) + 1e-6);
  }
});

test('longer rounds never cost more, and one customer per truck changes nothing', () => {
  const costs = [1, 2, 3, 5].map(stops => MODEL.solve(growing(stops)).cost);
  for (let i = 1; i < costs.length; i++) assert.ok(costs[i] <= costs[i - 1] * 1.001, costs.join());
  close(costs[0], MODEL.solve({ ...growing(1), goals: {} }).cost, 1e-9);
});

test('sharing trucks never comes out dearer than the plan without it', () => {
  for (const id of ['india', 'asia', 'canada']) {
    const net = SAMPLES.list.find(s => s.id === id).make();
    const scenario = { net, goals: {}, sites: {}, blocked: [], events: [] };
    const plan = MODEL.solve(scenario, { sure: true });
    const r = ANALYSIS.rounds(scenario, plan, 4);
    assert.ok(r.gain > 0 && r.list.length, `${id}: ${r.gain}`);
    const shared = MODEL.solve({ ...scenario, goals: { stops: 4 } }, { sure: true });
    assert.ok(shared.cost <= plan.cost, `${id}: ${shared.cost}, ${plan.cost}`);
  }
});

test('a promise to a customer also holds on a round', () => {
  const scenario = growing(5);
  const { trucks } = built(scenario);
  const last = trucks.list[0].stops.at(-1);
  const at = trucks.list[0].days.at(-1);
  scenario.net.nodes.find(n => n.id === last).max_days = at - 0.2;
  const plan = MODEL.solve(scenario);
  for (const l of plan.lanes) if (l.to === last) assert.ok(l.days <= at - 0.2 + 1e-6);
});

test('a saved network keeps its rounds when the year turns out differently', () => {
  const scenario = growing(4);
  const plan = MODEL.solve(scenario);
  const fixed = MODEL.keep(plan);
  close(MODEL.solve(scenario, { fixed }).cost, plan.cost, 5e-3);
  const dear = MODEL.solve({ ...scenario, goals: { stops: 4, freight: 1.5 } }, { fixed });
  assert.ok(dear.cost > plan.cost && lastLeg(dear) < lastLeg(plan) * 1.51);
});

test('the answer compares the number of customers per truck', () => {
  const scenario = growing(1);
  const r = ANALYSIS.rounds(scenario, MODEL.solve(scenario), 4);
  assert.equal(r.stops, 4);
  assert.equal(r.points[0].n, 1);
  close(r.gain, r.points[0].cost - r.points.find(p => p.n === 4).cost, 1e-9);
  assert.ok(r.gain > 0);
});
