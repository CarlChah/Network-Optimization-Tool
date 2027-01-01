const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const MODEL = require('../src/model.js');
const DECISION = require('../src/decision.js');
const ANALYSIS = require('../src/analysis.js');
const CHARTS = require('../src/charts.js');
const SAMPLES = require('../src/samples.js');
const { always } = require('./helpers.js');

test('the answer in docs/details.md is what the tool says about its first sample', () => {
  const text = fs.readFileSync(path.join(__dirname, '../docs/details.md'), 'utf8');
  const table = text.slice(text.indexOf('## What an answer looks like'), text.indexOf('These figures are worked out'));
  const says = (words, what) => assert.ok(table.includes(words), `${what}: the tool says ${words}`);
  const { money, percent } = CHARTS;

  const scenario = {
    net: SAMPLES.templates.northAmerica(),
    goals: { ...MODEL.GOALS },
    scope: 'all',
    sites: {},
    blocked: [],
    events: [{ id: 'f', kind: 'fuel', size: 20, target: '', ...always }],
  };
  const plan = MODEL.solve(scenario);
  const r = DECISION.decide(scenario, plan, { ...DECISION.LONG_TERM });
  const pick = r.rows.find(x => x.id === r.pick);
  const last = r.stay[r.stay.length - 1];
  says(`${money(r.stay[0].cost)} a year now and ${money(last.cost)} by year ${last.year}`, 'doing nothing');
  says(`full from year ${r.stay.find(s => s.over > 0.002).year}`, 'space');
  says(
    `${money(pick.invest)}, back after ${pick.payback} months, and worth ${money(pick.value)} over 5 years`,
    'money',
  );
  says(`${percent(pick.end.fast)} of demand arrives within two days, where today's network would manage ${percent(last.fast)}`, 'service'); // prettier-ignore
  says(`${money(r.wrong.find(w => w.id === 'all').value)} is still left`, 'all wrong');
  says(`Every month costs ${money((pick.value - r.late.value) / 12)}`, 'waiting');
  const opened = pick.steps.flatMap(s => s.moves.map(([, id]) => [s.year, id.replace('DC ', '')])).sort();
  assert.deepEqual(opened, [[1, 'Dallas'], [1, 'Harrisburg'], [2, 'Toronto']]); // prettier-ignore
  says('Open Harrisburg and Dallas now, and Toronto in year 2', 'what to do first');
  const right = ANALYSIS.inPlace(scenario, plan, { without: [] });
  says(`${money(right.today.cost - right.run.cost)} a year, by delivering`, 'without building');
});

test('switching suppliers takes as much off a tariff as docs/details.md says', () => {
  const off = (sample, countries) => {
    const events = countries.map(target => ({ id: target, kind: 'tariff', size: 25, target, ...always }));
    const scenario = { net: SAMPLES.templates[sample](), goals: {}, sites: {}, blocked: [], events };
    const r = ANALYSIS.tariffs(scenario, MODEL.solve(scenario));
    return 1 - r.same / r.pay;
  };
  const share = off('northAmerica', ['MX', 'CN']);
  assert.ok(share > 0.2 && share < 0.3, `a quarter: ${share}`);
  assert.ok(off('europe', ['CN', 'TR']) > 0.5);
});
