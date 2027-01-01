const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const DECISION = require('../src/decision.js');
const SAMPLES = require('../src/samples.js');
const STUDY = require('../src/study.js');

const copy = x => JSON.parse(JSON.stringify(x));
const scenario = net => ({
  net,
  goals: { ...MODEL.GOALS, stops: 4 },
  scope: 'all',
  sites: { 'DC Dallas': 'open' },
  blocked: ['DC Dallas|Chicago'],
  events: [{ id: 'e1', kind: 'storm', target: 'Chicago', size: 40, radius: 600, from: 2, to: 5, on: true }],
  longTerm: { ...DECISION.LONG_TERM },
});
const study = () => {
  const now = scenario(SAMPLES.templates.growing());
  now.net.assumed = ['Handling: $7 a unit'];
  now.net.offers = [{ site: 'DC Dallas', name: 'Provider A', price: 18.5, fee: 90000, once: 0, capacity: 0 }];
  const plan = MODEL.solve(now);
  const { cost, served, days, fast, co2, unmet, demand, open, terms } = plan;
  const summary = { cost, served, days, fast, co2, unmet, demand, open, terms, invest: 5, keep: MODEL.keep(plan) };
  return copy({ scenario: now, saved: [{ id: 'p1', name: '1. Lowest cost', scenario: now, summary }] });
};
// the same value with f applied to every text and number in it
const change = (v, f) =>
  Array.isArray(v)
    ? v.map(x => change(x, f))
    : v && typeof v === 'object'
      ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, change(x, f)]))
      : f(v);

test('a study comes back as it was saved', () => {
  const saved = study();
  assert.deepEqual(copy(STUDY.read(copy(saved))), saved);
  for (const net of [...SAMPLES.list.map(s => s.make()), SAMPLES.templates.blank()]) {
    const s = copy({ scenario: { ...scenario(net), problem: 'speed', asked: ['best', 'where'] }, saved: [] });
    assert.deepEqual(copy(STUDY.read(s)), s);
  }
});

test('text never gets in where a number belongs, nor anything the tool does not know', () => {
  const markup = '"><img src=x onerror=alert(1)>';
  const clean = STUDY.read(study());
  const evil = change(study(), v => (typeof v === 'number' || typeof v === 'boolean' ? markup : v));
  evil.scenario.net.nodes = study().scenario.net.nodes; // without a position there would be no place left to look at
  evil.saved[0].scenario.net.nodes = study().scenario.net.nodes;
  evil.saved[0].id = evil.scenario.events[0].id = evil.scenario.scope = evil.scenario.extra = markup;
  const got = STUDY.read(evil);
  const shape = v => JSON.stringify(change(v, x => typeof x));
  assert.equal(shape(got), shape(clean));
  assert.ok(!JSON.stringify(got).includes('onerror'));
});

test('a damaged study loses what is damaged, or is refused', () => {
  for (const x of [null, 5, 'text', [], {}, { scenario: 1 }, { scenario: { net: { nodes: [] } } }])
    assert.equal(STUDY.read(x), null);
  const s = study();
  const { net } = s.scenario;
  net.nodes.push(
    null,
    { id: 'Nowhere', type: 'C' },
    { ...net.nodes[0] },
    { id: 'DC Ghost', type: 'W', lat: 1, lon: 1 },
  );
  net.facilities.push({ id: 'DC Unknown', capacity: 5 });
  net.demand.push({ customer: 'Nobody', product: 'Packaged', qty: 9 });
  s.scenario.events.push({ kind: 'meteor' }, 7);
  s.saved.push({ name: 'no plan' });
  assert.deepEqual(copy(STUDY.read(s)), study());
});
