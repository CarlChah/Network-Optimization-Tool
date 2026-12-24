const test = require('node:test');
const assert = require('node:assert/strict');
const MONEY = require('../src/money.js');
const TEMPLATE = require('../src/template.js');
const CHECK = require('../src/validate.js');
const CHARTS = require('../src/charts.js');
const PAPER = require('../src/paper.js');
const STUDY = require('../src/study.js');
const { close } = require('./helpers.js');

const rows = list => ({ headers: Object.keys(list[0]), rows: list });
const tables = (site = {}) => ({
  customers: rows([
    { customer: 'Leeds', demand: 6000, lat: 53.8, lon: -1.55, country: 'GB' },
    { customer: 'London', demand: 14000, lat: 51.5, lon: -0.12, country: 'GB' },
  ]),
  sites: rows([
    { site: 'Warrington', capacity: 30000, lat: 53.39, lon: -2.59, country: 'GB', runs_today: 'yes', ...site },
  ]),
  sources: rows([{ source: 'Felixstowe', lat: 51.96, lon: 1.35, country: 'GB' }]),
});

test('the currency is told by what the file says, and then by the country', () => {
  const cases = [
    ['Ship date | Charges (GBP)', 'US', 'GBP'],
    ['Amount | € 1.250,00', 'US', 'EUR'],
    ['Freight cost CAD', 'US', 'CAD'],
    ['Freight | C$125.50', 'US', 'CAD'],
    ['Total USD', 'CA', 'USD'],
    ['Freight cost', 'CA', 'CAD'],
    ['Freight cost', 'EU', 'EUR'],
    ['Freight cost | $125.50', 'US', 'USD'],
    ['Freight cost', 'BR', 'USD'],
    ['Eurovan Ltd | Cadillac', 'US', 'USD'],
  ];
  for (const [text, home, is] of cases) assert.equal(MONEY.guess(text, home), is, text);
});

test('planning values are converted, and figures from the data are not', () => {
  const read = (currency, site) => TEMPLATE.read(tables(site), { currency }).net;
  const [usd, gbp] = [read('USD'), read('GBP')];
  const by = MONEY.rate('GBP');
  assert.equal(usd.currency, undefined);
  assert.equal(gbp.currency, 'GBP');
  for (const k of ['fixed_cost', 'close_cost', 'handling_cost'])
    close(gbp.facilities[0][k], usd.facilities[0][k] * by, 5e-3);
  close(gbp.products[0].value, usd.products[0].value * by, 5e-3);
  usd.modes.forEach((m, i) => {
    for (const k of ['cost_per_km', 'cost_per_trip', 'cost_per_unit', 'cost_per_unit_km', 'min_charge'])
      close(gbp.modes[i][k] || 0, (m[k] || 0) * by, 1e-3);
    assert.equal(gbp.modes[i].speed_km_per_day, m.speed_km_per_day);
  });
  assert.equal(read('GBP', { running_cost: 500000 }).facilities[0].fixed_cost, 500000);
  assert.match(
    TEMPLATE.read(tables(), { currency: 'GBP' }).defaults.join(),
    /£274,000 a year.*converted from US dollars at £0\.78/,
  );
});

test('what a unit is worth is asked for only where the data does not say it', () => {
  const guess = TEMPLATE.read(tables());
  assert.equal(guess.unvalued, true);
  assert.equal(guess.net.products[0].value, 500);
  assert.match(guess.defaults.join(), /Value of the product: \$500/);
  const told = TEMPLATE.read(tables(), { worth: 1200, currency: 'GBP' });
  assert.equal(told.net.products[0].value, 1200);
  assert.doesNotMatch(told.defaults.join(), /Value of the product/);
  const listed = { ...tables(), products: rows([{ product: 'Tea', value: 800 }]) };
  assert.equal(TEMPLATE.read(listed, { worth: 1200 }).unvalued, false);
  assert.equal(TEMPLATE.read(listed, { worth: 1200 }).net.products[0].value, 800);
});

test('every figure and file carries the sign of the network', () => {
  MONEY.speak(() => 'EUR');
  try {
    assert.equal(CHARTS.money(-1.25e6), '−€1.3M');
    assert.equal(CHARTS.price(4.5, 2), '€4.50');
    assert.equal(CHARTS.axis([0, 5e5])(5e5), '€500k');
    assert.equal(MONEY.words('Running cost ($)'), 'Running cost (€)');
    assert.equal(MONEY.words('$ per vehicle trip'), '€ per vehicle trip');
    assert.equal(MONEY.format(), '"€"');
    const page = PAPER.page(100, 100);
    page.text(0, 10, CHARTS.money(2000));
    assert.match(PAPER.svg(page), /€2k/);
  } finally {
    MONEY.speak(() => 'USD');
  }
  assert.equal(CHARTS.money(2000), '$2k');
});

test('amounts are read with any of the signs', () => {
  for (const v of ['C$1,250.50', '$1,250.50', '£1,250.50', 'US$1,250.50', 'CHF 1250.50', '€1250,50'])
    assert.equal(CHECK.num(v), 1250.5, v);
  for (const v of ['A12', 'CA90001', 'US']) assert.ok(Number.isNaN(CHECK.num(v)), v);
});

test('a saved study keeps its currency, and only one that is known', () => {
  const net = TEMPLATE.read(tables(), { currency: 'GBP' }).net;
  const again = currency => STUDY.read({ scenario: { net: { ...net, currency } } }).scenario.net.currency; // prettier-ignore
  assert.equal(again('GBP'), 'GBP');
  assert.equal(again('<b>'), undefined);
  assert.equal(again('constructor'), undefined);
});
