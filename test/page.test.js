const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const CHARTS = require('../src/charts.js');

const folder = path.join(__dirname, '../src/page');
const files = fs.readdirSync(folder).filter(f => f.endsWith('.js'));
const text = Object.fromEntries(files.map(f => [f, fs.readFileSync(path.join(folder, f), 'utf8')]));

test('no part of the page takes the name of another, and none calls a name that is not there', () => {
  const core = text['app.js'].slice(text['app.js'].lastIndexOf('\n  return {'));
  const names = [...core.matchAll(/^ {4}(?:async )?([\w$]+)(?=[,:(])/gm)].map(m => m[1]);
  assert.ok(names.includes('change') && names.includes('ask') && names.length > 25);
  for (const f of files) for (const m of text[f].matchAll(/^APP\.(\w+) = /gm)) names.push(m[1]);
  assert.deepEqual(
    names.filter((n, i) => names.indexOf(n) !== i),
    [],
  );
  for (const f of files)
    for (const m of text[f].matchAll(/\bAPP\.([\w$]+)/g)) assert.ok(names.includes(m[1]), `${f} uses APP.${m[1]}`);
});

test('an axis has round numbers, also between values that are all but equal', () => {
  assert.deepEqual(CHARTS.ticks(0, 100, 4), [0, 25, 50, 75, 100]);
  assert.deepEqual(CHARTS.ticks(-3.2, 5, 4), [-2.5, 0, 2.5, 5]);
  assert.deepEqual(CHARTS.ticks(7, 7, 4), [7]);
  for (const v of [1, 93.8e6, 4e12]) assert.ok(CHARTS.ticks(v, v * (1 + 1e-15), 3).length < 12);
  // two and a half million is not three
  const said = marks => marks.map(CHARTS.axis(marks));
  assert.deepEqual(said([0, 2.5e6, 5e6]), ['$0.0M', '$2.5M', '$5.0M']);
  assert.deepEqual(said([-2e4, 0, 2e4]), ['−$20k', '$0k', '$20k']);
  assert.deepEqual(said([93.75e6, 94e6]), ['$93.75M', '$94.00M']);
});

test('names with a comma of their own are listed whole', () => {
  assert.equal(CHARTS.listed(['Savannah, GA']), 'Savannah, GA');
  assert.equal(CHARTS.listed(['Reno', 'Dallas, TX', 'Newark, NJ']), 'Reno, Dallas, TX and Newark, NJ');
});
