const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const DECISION = require('../src/decision.js');
const SAMPLES = require('../src/samples.js');
const { sample, close, always } = require('./helpers.js');

const decide = (options = {}, more = {}) => {
  const scenario = sample(more);
  return DECISION.decide(scenario, MODEL.solve(scenario), options);
};
const best = r => r.rows.find(x => x.id === r.pick);

test('the roadmap keeps to the yearly pace and beats keeping everything as it is', () => {
  const r = DECISION.roadmap(sample(), { years: 4, growth: 8, pace: 1 });
  assert.equal(r.steps.length, 4);
  for (const s of r.steps) assert.ok(s.opened.length + s.closed.length + s.extended.length <= 1);
  // demand that comes back does not reopen what was closed on the way
  const long = DECISION.roadmap(sample(), { years: 7, growth: 5, pace: 3 });
  const closed = long.steps.flatMap(s => s.closed);
  assert.ok(!long.steps.some(s => s.opened.some(id => closed.includes(id))));
  assert.ok(r.total <= r.stay.total * 1.0001);
  const quick = DECISION.roadmap(sample(), { years: 4, growth: 8, pace: 99 });
  assert.ok(quick.total <= r.total * 1.0001); // more freedom cannot cost more
});

test('every option is measured against changing nothing, and the one recommended keeps to the pace', () => {
  const r = decide();
  const stay = r.rows.find(x => x.id === 'stay');
  assert.equal(stay.value, 0);
  assert.equal(stay.invest, 0);
  assert.ok(stay.cash.every(v => Math.abs(v) < 1e-6));
  const own = r.rows.filter(x => x.allowed);
  assert.ok(best(r).value >= Math.max(...own.map(x => x.value)) * 0.96);
  assert.ok(best(r).moves <= r.options.pace);
  for (const x of r.rows) {
    assert.equal(x.cash.length, 12 * r.options.years + 1);
    // without discounting, what comes in and goes out over the years is the end of the curve
    const paid = x.steps.reduce((t, s, i) => t + r.stay[i].cost - s.run - s.cost, 0);
    close(x.cash[x.cash.length - 1], paid, 1e-6);
    if (x.payback) assert.ok(x.cash[x.payback] >= -1 && x.cash[x.payback - 1] < 0);
  }
});

test('waiting, dearer moves and slower building all make a good plan worth less', () => {
  const r = decide();
  assert.ok(best(r).value > 0);
  assert.ok(r.late.value < best(r).value);
  const at = Object.fromEntries(r.wrong.map(w => [w.id, w.value]));
  assert.ok(at.all < Math.min(at.demand, at.freight, at.once, at.late));
  close(best(r).value - at.once, best(r).spent, 1e-6);
  const slow = decide({ lead: 12 });
  assert.ok(best(slow).value < best(decide({ lead: 0, overlap: 0 })).value);
  for (const l of r.limits) assert.ok(l.most >= l.cost);
});

test('a site that is full rents space next door instead of turning orders away', () => {
  const cheap = decide({ growth: 8, overflow: 0 });
  const dear = decide({ growth: 8, overflow: 100 });
  const [a, b] = [cheap, dear].map(r => r.stay[r.stay.length - 1]);
  assert.ok(a.over > 0.1 && a.unmet < 1e-6 && b.unmet < 1e-6);
  assert.ok(b.cost > a.cost * 1.01);
  assert.ok(cheap.stay[0].over < 1e-6); // everything fits in the first year
  // what is on the map keeps the names of the network
  const known = new Set(sample().net.nodes.map(n => n.id));
  for (const r of dear.rows)
    assert.ok(r.plan.lanes.every(l => known.has(l.from) && known.has(l.to)) && r.plan.open.every(id => known.has(id)));
});

test('today’s customers stay with their site in the option that changes nothing', () => {
  const net = SAMPLES.templates.east();
  const from = net.facilities.filter(f => +f.existing).map(f => f.id);
  const far = net.nodes.filter(n => n.type === 'C').map((c, i) => ({ customer: c.id, site: from[i % from.length] }));
  const free = decide({}, { net });
  const tied = decide({}, { net: { ...net, current: far } });
  assert.ok(tied.stay[0].cost > free.stay[0].cost * 1.01);
  assert.ok(best(tied).value > best(free).value);
});

test('what an event adds to today’s bill is kept apart from what the plan saves', () => {
  const calm = decide();
  assert.equal(calm.trouble, null);
  const r = decide({}, { events: [{ id: 'f', kind: 'fuel', size: 20, target: '', ...always }] });
  close(r.trouble.before, calm.stay[0].cost, 1e-3);
  assert.ok(r.trouble.after > r.trouble.before * 1.03);
});

test('a company without sites has nothing to compare with', () => {
  const net = SAMPLES.templates.east();
  for (const f of net.facilities) f.existing = 0;
  assert.equal(decide({}, { net }), null);
  assert.ok(DECISION.roadmap(sample({ net }), { years: 3 }).steps[0].opened.length > 0);
});

test('trouble with a tariff also knows the bill of buying as before', () => {
  const tariff = { kind: 'tariff', target: 'CN', size: 25, from: 1, to: 12, on: true };
  const r = DECISION.trouble(sample({ events: [tariff] }));
  assert.ok(r.paid > r.after && r.after > r.before);
  assert.ok(r.moved.find(m => m[0] === 'Plant Columbus')[1] > 0);
  assert.ok(Math.abs(r.moved.reduce((t, m) => t + m[1], 0)) < 1);
  // with other things going on, the difference is not the tariff alone
  assert.equal(DECISION.trouble(sample({ events: [tariff], goals: { freight: 1.2 } })).paid, undefined);
});

test('trouble is what the events and the market add to the cost of today', () => {
  assert.equal(DECISION.trouble(sample()), null);
  const dear = DECISION.trouble(sample({ goals: { freight: 1.2 } }));
  const today = MODEL.today(sample());
  close(dear.before, today.cost, 1e-9);
  // a fifth of the freight bill, less what choosing other lanes and modes takes off
  const most = 0.2 * today.lanes.reduce((t, l) => t + l.freight * l.qty, 0);
  assert.ok(dear.after - dear.before <= most * 1.0001 && dear.after - dear.before > most * 0.9);
});

test('a goal that costs money is worth its price: the plan that meets it is recommended, not the cheapest', () => {
  const r = decide({}, { goals: { fastDays: 1.5, fastShare: 90 } });
  const stay = r.rows.find(x => x.id === 'stay');
  assert.ok(best(r).value < 0); // dearer than changing nothing
  assert.ok(best(r).end.fast >= 0.895 && stay.end.fast < 0.6);
});

test('a limit on the number of sites holds for the steps and for what is recommended', () => {
  const count = sites => Object.keys(sites).length;
  // three sites run today: no fourth may come, even though the demand asks for one
  const most = decide({}, { goals: { maxSites: 3 } });
  for (const x of most.rows) if (x.id !== 'rent') assert.ok(count(x.sites) <= 3, `${x.name} ends with too many sites`);
  // fewer than today: the steps get there as soon as the pace allows
  const fewer = DECISION.roadmap(sample({ goals: { maxSites: 1 } }), { years: 4, growth: 0, pace: 1 });
  assert.deepEqual(
    fewer.steps.map(s => count(s.sites)),
    [2, 1, 1, 1],
  );
  const more = decide({ growth: 0 }, { goals: { minSites: 5 } });
  assert.equal(count(best(more).sites), 5);
});

test('a site under lease closes when the lease ends, in every option', () => {
  const plan = lease => {
    const net = SAMPLES.list.find(s => s.id === 'growing').make();
    const old = net.facilities.find(f => +f.existing);
    old.lease = lease;
    const scenario = { net, goals: {}, sites: {}, blocked: [], events: [] };
    const r = DECISION.decide(scenario, MODEL.solve(scenario));
    return { r, id: old.id };
  };
  const closes = ({ r, id }) =>
    r.rows.flatMap(x => x.steps.filter(s => s.moves.some(m => m[0] === 'close' && m[1] === id)).map(s => s.year));
  assert.equal(Math.min(...closes(plan(0))), 1);
  const three = plan(3);
  assert.ok(closes(three).length && closes(three).every(year => year === 4));
  assert.deepEqual(closes(plan(9)), []);
  // being bound to it never makes the change worth more
  assert.ok(best(three.r).value <= best(plan(0).r).value + 1);
});

test('pricing only what may be on the cheapest path finds the same path as pricing everything', () => {
  for (const [options, goals] of [
    [{ years: 5, growth: 8, pace: 2 }, {}],
    [{ years: 4, growth: -5, pace: 1, inflation: 6 }, { sizes: 1 }],
    [
      { years: 5, growth: 5, pace: 2 },
      { fastShare: 90, rent: 1 },
    ],
  ]) {
    const scenario = sample({ goals });
    const [quick, all] = [undefined, 9].map(doubt => DECISION.roadmap(scenario, { ...options, doubt }));
    assert.deepEqual(
      quick.steps.map(s => s.sites),
      all.steps.map(s => s.sites),
    );
    close(quick.total, all.total, 1);
  }
});

test('what customers notice, and what sits in stock, follow from the two networks', () => {
  const scenario = sample();
  const [today, plan] = [MODEL.today(scenario), MODEL.solve(scenario)];
  const n = DECISION.noticed(today, plan);
  assert.equal(n.rows.length, Object.values(plan.customers).filter(c => c.served > 0).length);
  const all = n.rows.reduce((s, c) => s + c.qty, 0);
  const share = test => n.rows.filter(test).reduce((s, c) => s + c.qty, 0) / all;
  close(
    n.moved,
    share(c => today.customers[c.id].from[0] !== plan.customers[c.id].from[0]),
  );
  close(
    n.sooner,
    share(c => today.customers[c.id].days - plan.customers[c.id].days >= 0.5),
  );
  assert.ok(n.moved > 0 && n.sooner + n.later <= 1);
  // nothing changes: nobody notices
  const same = DECISION.noticed(plan, plan);
  assert.deepEqual([same.moved, same.sooner, same.later], [0, 0, 0]);

  // stock is worth what holding it for a year costs, over the rate; the rate itself does not change the worth of a unit
  const at = p => p.terms.find(t => t.label === 'Stock at the sites').cost;
  const on = p => p.terms.find(t => t.label === 'Stock in transit').cost;
  close(DECISION.goods(plan, {}), (at(plan) + on(plan)) / (MODEL.GOALS.holding / 100));
  assert.equal(DECISION.goods(plan, { holding: 0 }), null);
});

test('a limit on what one site may carry is kept, also when no change pays', () => {
  const dear = goals => {
    const s = sample({ goals });
    for (const f of s.net.facilities) f.open_cost *= 6;
    return DECISION.decide(s, MODEL.solve(s), { years: 3, growth: 0 });
  };
  assert.equal(dear({}).pick, 'stay');
  const r = dear({ maxShare: 25 });
  assert.notEqual(r.pick, 'stay');
  assert.ok(best(r).largest < 0.255 && best(r).value < 0);
});
