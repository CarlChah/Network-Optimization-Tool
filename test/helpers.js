const assert = require('node:assert/strict');
const SAMPLES = require('../src/samples.js');
require('../src/places.js').use(require('../data/places.json'));
require('../src/local.js').use(require('../data/site-costs.json'));

exports.sample = (more = {}) => ({
  net: SAMPLES.templates.east(),
  goals: {},
  sites: {},
  blocked: [],
  events: [],
  ...more,
});
exports.always = { from: 1, to: 12, on: true, radius: 600 };
exports.close = (a, b, tolerance = 2e-4) =>
  assert.ok(Math.abs(a - b) <= tolerance * Math.max(1, Math.abs(b)), `${a} is not ${b}`);
exports.flow = (plan, test) => plan.lanes.filter(test).reduce((t, l) => t + l.qty, 0);
