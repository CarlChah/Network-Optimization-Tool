const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const MODEL = require('../src/model.js');
const ANALYSIS = require('../src/analysis.js');
const DECISION = require('../src/decision.js');
global.NetworkMap = require('../src/map.js');
global.CHARTS = require('../src/charts.js');
const PAPER = (global.PAPER = require('../src/paper.js'));
const BRIEF = require('../src/brief.js');
const { sample } = require('./helpers.js');

const basemap = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/basemap.json'), 'utf8'));
const words = page =>
  page.marks
    .filter(m => m.t === 'text')
    .map(m => m.s)
    .join(' ');
function brief(goals, more = {}) {
  const scenario = sample({ goals });
  const plan = MODEL.solve(scenario);
  const longTerm = { ...DECISION.LONG_TERM, years: 3 };
  const data = {
    name: 'Poznań & Co (test)',
    date: 'January 2, 2027',
    unit: 'pallets',
    plan,
    today: MODEL.today(scenario),
    net: scenario.net,
    basemap,
    invest: 6.8e6,
    payback: '9 months',
    fastDays: 2,
    points: MODEL.curve(scenario),
    knock: ANALYSIS.knockouts(scenario, plan),
    roadmap: DECISION.roadmap(scenario, longTerm),
    longTerm,
    futures: ANALYSIS.futures(scenario, [{ name: 'This plan', keep: MODEL.keep(plan) }], { count: 10 }),
    sensitivity: ANALYSIS.sensitivity(scenario, plan),
    basis: ['One line about where it comes from.'],
    ...more,
  };
  return { plan, pages: BRIEF.pages(data) };
}

test('the brief names every move and stays on its two pages', () => {
  for (const goals of [{}, { automate: 1, rent: 1 }]) {
    const { plan, pages } = brief(goals);
    assert.equal(pages.length, 2);
    const first = words(pages[0]);
    for (const id of plan.open.filter(id => !plan.sites[id].existing)) assert.ok(first.includes(CHARTS.short(id)), id);
    for (const page of pages) {
      assert.ok(!/NaN|undefined|Infinity|null/.test(words(page)));
      for (const m of page.marks.filter(m => m.t === 'text')) {
        assert.ok(m.x >= 0 && m.x + PAPER.width(m.s, m.size, m.heavy) <= page.W, m.s);
        assert.ok(m.y > 0 && m.y < page.H, m.s);
      }
    }
  }
});

test('the brief leaves out what was not worked out', () => {
  const nothing = { today: null, roadmap: null, futures: null, sensitivity: null, knock: null, points: null };
  const { pages } = brief({}, { ...nothing, invest: 0, payback: null });
  assert.equal(pages.length, 2);
  assert.ok(!/NaN|undefined|null/.test(pages.map(words).join(' ')));
});

test('the PDF is a sound file: every object is where its table says', () => {
  const { pages } = brief({});
  const file = Buffer.from(PAPER.pdf(pages, 'Poznań (1)')).toString('latin1');
  assert.ok(file.startsWith('%PDF-1.4') && file.endsWith('%%EOF\n'));
  const table = +/startxref\n(\d+)/.exec(file)[1];
  assert.equal(file.slice(table, table + 4), 'xref');
  const starts = [...file.slice(table).matchAll(/(\d{10}) 00000 n/g)].map(m => +m[1]);
  assert.ok(starts.length > 6);
  starts.forEach((at, i) => assert.ok(file.startsWith(`${i + 1} 0 obj`, at)));
  for (const m of file.matchAll(/<<\/Length (\d+)>>\nstream\n/g))
    assert.equal(file.substr(m.index + m[0].length + +m[1], 10), '\nendstream');
  assert.ok(file.includes('/Title(Poznan \\(1\\))'));
});
