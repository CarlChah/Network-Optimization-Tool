const test = require('node:test');
const assert = require('node:assert/strict');
const MODEL = require('../src/model.js');
const QUOTES = require('../src/quotes.js');
const TEMPLATE = require('../src/template.js');
const XLSX = require('../src/xlsx.js');
const { sample, close } = require('./helpers.js');

const scenario = sample();
const { net } = scenario;
const plan = MODEL.solve(scenario);
const fresh = plan.open.filter(id => !plan.sites[id].existing);
const request = () =>
  QUOTES.sheets({ net, plan, goals: {}, months: MODEL.year(scenario, plan), sites: fresh, unit: 'pallets' });
// a filled-in copy of the request: fill(sheet name, title of the column, row number) gives what is typed there
const answer = async fill => {
  const sheets = request();
  for (const s of sheets.filter(s => ['Offers', 'Rates'].includes(s.name)))
    s.grid.slice(1).forEach((row, y) =>
      row.forEach((cell, x) => {
        const v = cell.s && /^input/.test(cell.s) ? fill(s.name, s.grid[0][x].v, y) : undefined;
        if (v !== undefined) cell.v = v;
      }),
    );
  const read = await XLSX.read(XLSX.write(sheets).buffer);
  return Object.fromEntries(Object.entries(read).map(([k, v]) => [TEMPLATE.identify(k, v.headers) || k, v]));
};

test('the request names every new site and all the freight of the plan', () => {
  const [, space, offers, rates] = request();
  assert.deepEqual(
    space.grid[0].slice(1).map(c => c.v),
    fresh,
  );
  assert.equal(offers.grid.length, fresh.length + 1);
  const at = rates.grid[0].findIndex(c => c.v === 'units a year');
  const moved = rates.grid.slice(1).reduce((t, r) => t + r[at].v, 0);
  close(moved, plan.lanes.reduce((t, l) => t + l.qty, 0), 1e-3); // prettier-ignore
});

test('a request that comes back filled in becomes offers and rates, and an empty one is refused', async () => {
  const tables = await answer((sheet, title, y) =>
    y ? undefined : { price: sheet === 'Offers' ? 14.5 : 900, provider: 'Provider A', carrier: 'Carrier A' }[title],
  );
  delete tables.Space;
  assert.equal(QUOTES.only({ ...tables }), true);
  assert.equal(QUOTES.only({ ...tables, customers: {} }), false);
  const { report, offers, rates } = QUOTES.read(tables, net);
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(offers, [{ site: fresh[0], name: 'Provider A', price: 14.5, fee: 0, once: 0, capacity: 0 }]);
  // a truck costs $900, so a pallet its share of that
  const first = QUOTES.lanes({ net, plan, goals: {} })[0];
  assert.equal(rates.length, 1);
  assert.equal(rates[0].carrier, 'Carrier A');
  close(rates[0].cost_per_unit, (900 * first.loads) / first.units, 1e-3);
  const none = QUOTES.read(await answer(() => undefined), net);
  assert.equal(none.report.ok, false);
});

test('quotes at the prices the tool assumes leave the cost of the plan where it was', () => {
  const rates = QUOTES.lanes({ net, plan, goals: {} }).map(l => ({ from: l.from, to: l.to, mode: l.mode, cost_per_unit: l.cost / l.units })); // prettier-ignore
  const again = MODEL.solve({ ...scenario, net: { ...net, rates } });
  close(again.cost, plan.cost, 0.02); // one price a lane, whatever the product, so not to the dollar
});

test('of several rates on a lane the cheapest counts, and a new offer replaces the old one of the same provider', () => {
  const lane = { from: 'A', to: 'B', mode: 'truck' };
  const old = {
    offers: [
      { site: 'DC 1', name: 'Provider A', price: 20 },
      { site: 'DC 1', name: 'Provider B', price: 21 },
    ],
    rates: [{ ...lane, cost_per_unit: 30 }],
  };
  const r = QUOTES.add(old, {
    offers: [{ site: 'DC 1', name: 'Provider A', price: 18 }],
    rates: [
      { ...lane, cost_per_unit: 35, carrier: 'X' },
      { ...lane, cost_per_unit: 28, carrier: 'Y' },
      { ...lane, cost_per_unit: 29, carrier: 'Z' },
    ],
  });
  assert.deepEqual(
    r.offers.map(o => o.price),
    [18, 21],
  );
  assert.deepEqual(
    r.rates.map(x => x.carrier),
    ['Y'],
  );
});
