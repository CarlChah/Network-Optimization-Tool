const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const DECISION = require('../src/decision.js');
const CASE = require('../src/case.js');
const { sample } = require('./helpers.js');

const scenario = sample();
const r = DECISION.decide(scenario, MODEL.solve(scenario), {});
const p = r.rows.find(x => x.id === r.pick);
const workbook = (steps = p.steps) =>
  CASE.sheets({
    net: 'A network',
    title: 'Do it',
    text: 'It pays.',
    steps,
    rows: r.rows.map(x => ({ ...x, name: x.id, mine: x === p })),
    options: r.options,
    basis: ['One sentence.'],
    agenda: [['Now', 'Sign the lease', 'Before the rent goes up.']],
  });

// works the formulas out the way a spreadsheet does, from the cells they point at
function calculate(sheets) {
  const done = new Map();
  const at = (sheet, ref) => {
    const [, c, row] = ref.replace(/\$/g, '').match(/^([A-Z])(\d+)$/);
    const key = `${sheet}!${c}${row}`;
    if (done.has(key)) return done.get(key);
    const cell = sheets.find(s => s.name === sheet).grid[row - 1][c.charCodeAt(0) - 65];
    const v = cell.f ? work(sheet, cell.f) : cell.v;
    done.set(key, v);
    return v;
  };
  const area = (sheet, a, b) => {
    const [, c0, r0] = a.replace(/\$/g, '').match(/([A-Z])(\d+)/);
    const [, c1, r1] = b.replace(/\$/g, '').match(/([A-Z])(\d+)/);
    const out = [];
    for (let y = +r0; y <= +r1; y++)
      for (let x = c0.charCodeAt(0); x <= c1.charCodeAt(0); x++) out.push(at(sheet, String.fromCharCode(x) + y));
    return out;
  };
  const SUM = list => list.reduce((a, b) => a + b, 0);
  const tools = {
    at,
    area,
    SUM,
    MAX: (...l) => Math.max(...l.flat()),
    MIN: (...l) => Math.min(...l.flat()),
    IF: (test, a, b) => (test ? a : b),
    SUMPRODUCT: (a, b) => SUM(a.map((v, i) => v * b[i])),
  };
  function work(sheet, formula) {
    const js = formula
      .replace(/(?:'([^']+)'!)?(\$?[A-Z]\$?\d+)(?::(\$?[A-Z]\$?\d+))?/g, (_, other, a, b) =>
        b ? `area(${JSON.stringify(other || sheet)},"${a}","${b}")` : `at(${JSON.stringify(other || sheet)},"${a}")`,
      )
      .replace(/\^/g, '**')
      .replace(/([^<>])=/g, '$1===');
    return new Function(...Object.keys(tools), `return ${js}`)(...Object.values(tools));
  }
  return at;
}
const row = (sheet, name) => sheet.grid.findIndex(r => r[0] && r[0].v === name) + 1;
const result = (sheets, name) => calculate(sheets)('Business case', `B${row(sheets[0], name)}`);

test('the formulas of the business case come to what the tool says', () => {
  const sheets = workbook();
  assert.ok(Math.abs(result(sheets, 'Worth in today’s money') - p.value) < 5);
  assert.equal(result(sheets, 'Money back after, in months'), p.payback);
  assert.ok(Math.abs(result(sheets, 'Most money tied up') + Math.min(...p.cash)) < 5);
  // and every value written beside a formula, for programs that do not calculate, is the same
  const at = calculate(sheets);
  for (const s of sheets)
    s.grid.forEach((cells, y) =>
      (cells || []).forEach((c, x) => {
        if (!c || !c.f) return;
        const v = at(s.name, String.fromCharCode(65 + x) + (y + 1));
        if (typeof v === 'number') assert.ok(Math.abs(v - c.v) < 5, `${s.name} ${x} ${y}: ${v} ${c.v}`);
        else assert.equal(v, c.v);
      }),
    );
});

test('the parts of a year add up to what the options were compared with', () => {
  const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
  p.steps.forEach((s, i) => {
    const [was, is, once] = [0, 1, 2].map(k => s.flow.reduce((a, m) => a + m[k], 0));
    assert.ok(Math.abs(sum(s.old) - was) < 5 && Math.abs(sum(s.old) - r.stay[i].cost) < 5);
    assert.ok(Math.abs(sum(s.parts) - is) < 5 && Math.abs(once - s.cost) < 5);
  });
});

test('the inputs of the business case change its results', () => {
  const change = (name, v) => {
    const sheets = workbook();
    sheets[0].grid[row(sheets[0], name) - 1][1].v = v;
    return sheets;
  };
  const worth = sheets => result(sheets, 'Worth in today’s money');
  const base = worth(workbook());
  const spent = p.steps.reduce((a, s, i) => a + s.cost / (1 + r.options.discount / 100) ** i, 0);
  assert.ok(Math.abs(worth(change('One-off costs against the plan', 1.5)) - (base - spent / 2)) < 5);
  assert.ok(Math.abs(worth(change('Share of the savings that comes true', 0.5)) - ((base + spent) / 2 - spent)) < 5);
  assert.ok(Math.abs(worth(change('Tax rate', 0.25)) - base * 0.75) < 5);
  assert.ok(result(change('Share of the savings that comes true', 0.5), 'Money back after, in months') > p.payback);
  assert.equal(result(change('Share of the savings that comes true', 0), 'Money back after, in months'), 'not in time');
});

test('a cautious share of the savings never makes a year that costs more look better', () => {
  // the same plan with a first year that costs two million more than changing nothing
  const by = 2e6 + r.stay[0].cost - p.steps[0].run;
  const steps = p.steps.map((s, i) => {
    if (i) return s;
    const [first] = Object.keys(s.parts);
    return {
      ...s,
      parts: { ...s.parts, [first]: s.parts[first] + by },
      flow: s.flow.map(([was, is, once]) => [was, is + by / 12, once]),
    };
  });
  const cautious = workbook(steps);
  cautious[0].grid[row(cautious[0], 'Share of the savings that comes true') - 1][1].v = 0.5;
  const [at, before] = [calculate(cautious), calculate(workbook(steps))];
  const saving = row(cautious[0], 'Saving');
  assert.ok(before('Business case', `B${saving}`) < -1e6);
  assert.equal(at('Business case', `B${saving}`), before('Business case', `B${saving}`));
  assert.ok(Math.abs(at('Business case', `C${saving}`) - before('Business case', `C${saving}`) / 2) < 1);
  // the months still add up to the years
  const last = String.fromCharCode(65 + steps.length);
  const added = at('Business case', `${last}${row(cautious[0], 'Added up')}`);
  assert.ok(Math.abs(at('Month by month', `F${12 * steps.length + 1}`) - added) < 5);
});
