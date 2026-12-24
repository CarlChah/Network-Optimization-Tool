const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const SIMULATE = require('../src/simulate.js');
const { sample, close } = require('./helpers.js');

const scenario = sample();
const plan = MODEL.solve(scenario);
const play = (seed, during = () => {}) => {
  const run = SIMULATE.create(scenario, plan, { seed });
  do during(run);
  while (run.step());
  return run;
};

test('a year of random orders delivers what was ordered, mostly on time', () => {
  const run = play(1);
  assert.equal(run.history.length, 364);
  const { delivered, lost, onTime } = run.totals;
  close(delivered + lost, plan.demand, 0.06);
  assert.ok(onTime / (delivered + lost) > 0.9);
  for (const day of run.history) assert.ok(day.stock >= -1e-6 && day.waiting >= -1e-6);
  // the sites hold about as much as the plan expects
  close(SIMULATE.result(run).stock, plan.stock, 0.08);
});

test('the same seed gives the same year', () => {
  assert.deepEqual(play(3).totals, play(3).totals);
  assert.notDeepEqual(play(3).totals, play(4).totals);
});

test('taking the largest site down hurts, and bringing it back ends that', () => {
  const [largest] = Object.entries(plan.sites).sort((a, b) => b[1].units - a[1].units)[0];
  const share = r => r.totals.onTime / (r.totals.delivered + r.totals.lost);
  const hit = play(1, run => {
    if (run.day === 100) run.disturb(largest, true);
    if (run.day === 130) run.disturb(largest, false);
  });
  assert.ok(share(hit) < share(play(1)));
  assert.equal(hit.broken.size, 0);
  assert.ok(hit.history[363].waiting < plan.demand / 364);
});
