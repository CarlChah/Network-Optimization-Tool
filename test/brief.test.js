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
const SLIDES = require('../src/slides.js');
const XLSX = require('../src/xlsx.js');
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
  return { plan, data, pages: BRIEF.pages(data) };
}

// nothing broken in the words, and nothing outside the paper
function sound(pages) {
  for (const page of pages) {
    assert.ok(!/NaN|undefined|Infinity|null/.test(words(page)));
    for (const m of page.marks.filter(m => m.t === 'text')) {
      assert.ok(m.x >= 0 && m.x + PAPER.width(m.s, m.size, m.heavy) <= page.W, m.s);
      assert.ok(m.y > 0 && m.y < page.H, m.s);
      // the last lines are the footer; nothing else comes near it
      assert.ok(m.y < page.H - 40 || m.y === page.H - 26, m.s);
    }
  }
}

// a decision with so many years and next steps
const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const decision = (years, moves) => ({
  years,
  title: 'Open Harrisburg now, open Indianapolis and close Chicago in year 2',
  problem: 'Freight price +20% adds $6.6M a year to the cost of today’s network.',
  text: 'It takes $3.8M, pays back in 22 months and is worth $8.8M over 5 years in today’s money.',
  nothing: 'If nothing changes, the network costs $62.7M in year 1 and $75.0M in year 5.',
  figures: many(4, i => ['$1.2M', 'figure ' + i]),
  options: many(5, i => ({ name: 'Option ' + i, note: i ? '' : 'recommended', invest: '$1M', pays: '9 months', value: '+$8M', cost: '$60M', fast: '90%', mine: !i })), // prettier-ignore
  hint: 'Renting the same places deserves a quote.',
  cash: many(4, i => ({ name: 'Option ' + i, values: many(12 * years + 1, m => (m - 9) * 1e5 * (i + 1)), mine: !i, back: !i && 9 })), // prettier-ignore
  steps: many(years, i => ({ year: i + 1, moves: i ? [] : [['open', 'DC Harrisburg']], cost: 1e6, run: 5e7, stay: 6e7 })), // prettier-ignore
  agenda: many(moves, i => ['January 2027', 'Do this first ' + i, 'because it takes the longest']),
  limits: many(Math.min(8, moves), i => ({ id: 'DC ' + i, cost: 1e6, most: 2e6 })),
  wrong: many(6, i => ({ name: 'World ' + i, value: 1e6 * (3 - i), pays: '12 months' })),
});

test('the brief names every move and stays on its two pages', () => {
  for (const goals of [{}, { automate: 1, rent: 1 }]) {
    const { plan, pages } = brief(goals);
    assert.equal(pages.length, 2);
    const first = words(pages[0]);
    for (const id of plan.open.filter(id => !plan.sites[id].existing)) assert.ok(first.includes(CHARTS.short(id)), id);
    sound(pages);
  }
});

test('with a decision to make, it is on the first page and the rest backs it up', () => {
  const { pages } = brief({}, { decision: decision(5, 6) });
  assert.equal(pages.length, 3);
  sound(pages);
  const first = words(pages[0]);
  for (const s of ['Open Harrisburg now', 'adds $6.6M', 'pays back in 22 months', 'Option 4', 'back after 9 months'])
    assert.ok(first.includes(s), s);
  assert.ok(words(pages[2]).includes('Page 3 of 3'));
  // nothing to do fits on one page, and the second says how sure that is
  const calm = { ...decision(5, 1), figures: [], options: [], cash: [], limits: [], wrong: [] };
  calm.steps = calm.steps.map(s => ({ ...s, moves: [] }));
  const none = brief({}, { decision: calm }).pages;
  assert.equal(none.length, 2);
  sound(none);
  // what a plan with many steps leaves of its last page is used
  for (const steps of [12, 20]) {
    const some = brief({}, { decision: decision(5, steps) }).pages;
    assert.equal(some.length, 3);
    sound(some);
    assert.match(words(some[2]), /Year by year.*If we are wrong.*What this rests on/);
  }
  // a long plan takes more pages instead of running off them
  const long = brief({}, { decision: decision(10, 24) }).pages;
  assert.ok(long.length > 3);
  sound(long);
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

test('the slides are a sound file: all parts are there, well formed, and say what the brief says', async () => {
  for (const [years, moves] of [
    [5, 6],
    [10, 24],
  ]) {
    const { data } = brief({}, { decision: { ...decision(years, moves), title: 'Open <Harrisburg> & "Dallas"' } });
    const file = SLIDES.file({ ...data, map: (page, ...at) => BRIEF.map(page, data, ...at) });
    const parts = await XLSX.unzip(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    const names = Object.keys(parts);
    const read = name => new TextDecoder().decode(parts[name].data);
    const slides = names.filter(n => /^ppt\/slides\/slide\d+\.xml$/.test(n));
    assert.equal(slides.length, 5 + Math.ceil(moves / 10));
    for (const name of names.filter(n => /\.(xml|rels)$/.test(n))) {
      const xml = read(name);
      assert.ok(!/NaN|undefined|Infinity|&(?!(amp|lt|gt|quot);)/.test(xml), name);
      // every element that opens is closed again
      const open = [];
      for (const [, end, tag, alone] of xml.matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g))
        if (end) assert.equal(open.pop(), tag, name);
        else if (!alone) open.push(tag);
      assert.deepEqual(open, [], name);
      // and every part it points at exists
      const home = name.replace(/_rels\/[^/]*$/, '');
      if (/\.rels$/.test(name))
        for (const [, to] of xml.matchAll(/Target="([^"]+)"/g))
          assert.ok(parts[new URL(to, 'file:///' + home).pathname.slice(1)], `${name}: ${to}`);
    }
    const said = slides.map(n => read(n).replace(/<[^>]+>/g, ' ')).join(' ');
    for (const s of [
      'Open &lt;Harrisburg&gt; &amp; &quot;Dallas&quot;',
      'Option 4',
      'World 5',
      `Do this first ${moves - 1}`,
    ])
      assert.ok(said.includes(s), s);
    // the numbers behind a chart come with it
    const book = await XLSX.read(parts['ppt/embeddings/numbers1.xlsx'].data.slice().buffer);
    assert.equal(book.Sheet1.rows.length, years);
  }
});

test('names are written as they were given, on paper and on slides', async () => {
  const { data } = brief({}, { decision: decision(5, 6) });
  const name = data.plan.open[0];
  const other = 'DC Smith & Søns <東京>';
  // the same plan with one site called something else
  const renamed = JSON.parse(JSON.stringify(data).replaceAll(JSON.stringify(name), JSON.stringify(other)));
  const drawn = PAPER.page(600, 400);
  BRIEF.map(drawn, { ...data, ...renamed }, 0, 0, 600, 400);
  const label = drawn.marks.find(m => m.said && m.said.startsWith('Smith'));
  assert.equal(label.said, 'Smith & Søns <東京>');
  assert.equal(label.s, 'Smith & Søns <??>'); // the letters every PDF reader has
  const file = SLIDES.file({ ...renamed, map: (page, ...at) => BRIEF.map(page, { ...data, ...renamed }, ...at) });
  const parts = await XLSX.unzip(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  const first = new TextDecoder().decode(parts['ppt/slides/slide1.xml'].data);
  assert.ok(first.includes('<a:t>Smith &amp; Søns &lt;東京&gt;</a:t>'));
});
