const test = require('node:test');
const assert = require('node:assert/strict');
const LOCAL = require('../src/local.js');
const MODEL = require('../src/model.js');
const SAMPLES = require('../src/samples.js');
const TEMPLATE = require('../src/template.js');
const US_STATES = require('../src/states.js');
const XLSX = require('../src/xlsx.js');
const { close } = require('./helpers.js');

const tables = sheets =>
  Object.fromEntries(
    sheets.map(s => [
      s.name,
      { headers: s.headers, rows: s.rows.map(r => Object.fromEntries(s.headers.map((h, i) => [h, r[i]]))) },
    ]),
  );
const small = {
  customers: 'customer,demand\nDallas,12000\nChicago,9000\n"Montréal, QC",3000',
  sites: 'site,capacity,runs_today\nDC Memphis,20000,yes\nDC Toronto,15000,no',
  sources: 'source\nMonterrey',
};
const read = (more = {}, options) => {
  const all = { ...small, ...more };
  return TEMPLATE.read(
    Object.fromEntries(
      Object.entries(all)
        .filter(([, v]) => v)
        .map(([k, v]) => [k, TEMPLATE.csv(v)]),
    ),
    options,
  );
};
const wrong = more => {
  const { report, net } = read(more);
  assert.ok(!report.ok && !net);
  return report.errors.map(e => e.text).join(' ');
};

test('every sample survives the trip through a real workbook', async () => {
  for (const { id, make } of SAMPLES.list) {
    const net = make();
    const file = XLSX.write(TEMPLATE.sheets(net));
    const bytes =
      file instanceof Uint8Array ? file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) : file;
    const { report, net: back } = TEMPLATE.read(await XLSX.read(bytes));
    assert.ok(report.ok, JSON.stringify(report.errors));
    close(MODEL.solve({ net: back }).cost, MODEL.solve({ net }).cost, 1e-9);
    assert.equal(back.nodes.length, net.nodes.length, id);
  }
});

test('the empty workbook loads as it is', () => {
  const { report, net } = TEMPLATE.read(tables(TEMPLATE.blank()));
  assert.deepEqual(report.errors, []);
  assert.equal(MODEL.solve({ net }).unmet, 0);
});

test('names and a few numbers are enough, and what was filled in is listed', () => {
  const { report, net, defaults } = read();
  assert.deepEqual(report.errors, []);
  assert.equal(net.nodes.find(n => n.id === 'Montréal, QC').country, 'CA');
  assert.equal(net.facilities[1].fixed_cost, 350000 + 7 * 15000);
  assert.equal(net.facilities[1].handling_cost, 7);
  assert.ok(defaults.some(d => /Running cost: \$350,000 a year and \$7 per unit/.test(d)));
  assert.equal(MODEL.solve({ net }).unmet, 0);
});

test('a building size may bring its own cost to handle a unit', () => {
  const sizes = rows => read({ sizes: `site,size,capacity,fixed_cost,open_cost,handling_cost\n${rows}` }).net;
  const cheap = MODEL.solve({ net: sizes('DC Memphis,With robots,30000,400000,0,1') });
  const same = MODEL.solve({ net: sizes('DC Memphis,With robots,30000,400000,0,') });
  assert.equal(cheap.sites['DC Memphis'].size, 'With robots');
  assert.equal(cheap.sites['DC Memphis'].labor, 1);
  assert.equal(same.sites['DC Memphis'].labor, 6.64);
});

test('in the US a site costs what space and people cost there, and nowhere else is made up', () => {
  const at = (site, more = '') => read({ sites: `site,capacity,runs_today\n${site},100000,yes${more}` });
  const cost = site => at(site).net.facilities[0].fixed_cost;
  assert.ok(cost('Memphis') < 0.7 * cost('Los Angeles'));
  assert.equal(cost('Toronto'), cost('Lyon'));
  assert.ok(at('Memphis', '\nRiverside,100000,no').defaults.some(d => /\$4\.13 in Memphis to \$12\.43 in Riverside a square/.test(d))); // prettier-ignore
  const here = LOCAL.at({ lat: 35.15, lon: -90.05, country: 'US' });
  assert.deepEqual([here.market, here.state], ['Memphis', 'TN']);
  // away from every market the ones of the state count, and across a border nothing is known
  const away = LOCAL.at({ lat: 31.99, lon: -102.08, country: 'US' });
  assert.ok(!away.market && away.state === 'TX' && away.perFoot > 7 && away.perFoot < 11);
  assert.equal(LOCAL.at({ lat: 43.65, lon: -79.38, country: 'CA' }), null);
  assert.equal(LOCAL.running({ lat: 43.65, lon: -79.38, country: 'CA' }), 1);
});

test('default costs follow how many units fit on a truck', () => {
  const pallets = read();
  const cases = read({}, { perVehicle: 2600 });
  assert.equal(cases.net.modes.find(m => m.id === 'truck').vehicle_units, 2600);
  close(cases.net.facilities[0].handling_cost * 100, pallets.net.facilities[0].handling_cost, 1e-9);
});

test('other column names, separators and number formats are understood', () => {
  const { report, net } = read({
    customers: 'Market;Annual Demand;Latitude;Longitude\nNorth;"12,000";45.1;-93.2\nSouth;$8000;30.2;-97.7',
    sites: 'warehouse\tannual capacity\texisting\tcity\nHub A\t30 000\tY\tMemphis',
    sources: null,
    suppliers: 'Supplier,Annual volume,Location\nMill,50000,Atlanta',
  });
  assert.deepEqual(
    report.errors.filter(e => !/supply|volume/.test(e.text)),
    [],
  );
  assert.equal(net.demand[0].qty, 12000);
  assert.equal(net.facilities[0].capacity, 30000);
});

test('mistakes are named with their table, column and row', () => {
  assert.match(wrong({ sources: null }), /no sources table/);
  assert.match(
    wrong({ customers: 'customer,demand\nDallas,many' }),
    /customers, column "demand": not a number on row 2/,
  );
  assert.match(wrong({ customers: 'customer,demand\nDallas,-5' }), /below zero on row 2/);
  assert.match(wrong({ customers: 'customer,demand\nAtlantis,5' }), /No position for one place: “Atlantis”/);
  assert.match(wrong({ customers: 'customer,demand,lat,lon\nX,5,120,10' }), /not a position on the map on row 2/);
  assert.match(wrong({ customers: 'customer\nDallas' }), /missing the column "demand"/);
  assert.match(wrong({ sites: 'site,capacity,runs_today\nDC Memphis,20000,maybe' }), /neither yes nor no/);
  assert.match(wrong({ sites: 'site,capacity\nDC Memphis,2\nDC Memphis,3' }), /a name used further up on row 3/);
  assert.match(wrong({ rates: 'from,to,cost_per_unit\nDC Memphis,Boston,3' }), /rates, column "to"/);
  assert.match(wrong({ months: 'month,demand\nJuli,3\nSmarch,4' }), /not a month on row 3/);
  assert.match(
    wrong({ customers: 'customer,demand,current_site\nDallas,5,DC Nowhere' }),
    /not in the sites table on row 2/,
  );
});

test('junk does not crash the reader', () => {
  for (const text of ['', '\n\n', ',,,\n,,,', '"', 'a,b\n"unclosed', '\u0000\u0001', '<html></html>']) {
    const { report } = TEMPLATE.read({
      customers: TEMPLATE.csv(text),
      sites: TEMPLATE.csv(text),
      sources: TEMPLATE.csv(text),
    });
    assert.ok(!report.ok);
  }
});

test('places without a column of names go by their city', () => {
  const table = text => {
    const [headers, ...rows] = text.split('\n').map(l => l.split(','));
    return { headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) };
  };
  const { report, net } = TEMPLATE.read({
    customers: table('city,country,demand,served by\nDallas,US,5000,Dallas\nBoston,US,4000,Dallas'),
    sites: table('city,country,capacity,status\nDallas,US,20000,existing\nAtlanta,US,20000,proposed'),
    sources: table('city,country,capacity\nSavannah,US,50000'),
  });
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(
    net.nodes.map(n => n.id),
    ['Dallas', 'Boston', 'DC Dallas', 'DC Atlanta', 'Source Savannah'],
  );
  assert.deepEqual(
    net.facilities.map(f => !!f.existing),
    [true, false],
  );
  assert.match(report.notes.join(' '), /called after its city/);
});

test('quotes of warehouse providers become offers the plan can take', () => {
  const heads = 'Warehouse,Bidder,Unit price,Management fee,Setup,Max units';
  const { report, net } = read({ offers: `${heads}\nDC Toronto,Provider A,$9.50,"120,000",,` });
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(net.offers, [
    { site: 'DC Toronto', name: 'Provider A', price: 9.5, fee: 120000, once: 0, capacity: 0 },
  ]);
  assert.equal(TEMPLATE.read(tables(TEMPLATE.sheets(net))).net.offers[0].price, 9.5);
  assert.equal(read({ offers: 'site,price\nDC Nowhere,9' }).report.ok, false);
});

test('a site with the name of a customer is told apart, wherever it is named', () => {
  const rows = (...list) => ({ headers: Object.keys(list[0]), rows: list });
  const { report, net } = TEMPLATE.read({
    customers: rows({ customer: 'Dallas', demand: 5000, current_site: 'Dallas' }),
    sites: rows({ site: 'Dallas', capacity: 20000 }, { site: 'Reno', capacity: 9000 }),
    sources: rows({ source: 'Savannah', supply: 50000 }),
    rates: rows(
      { from: 'Dallas', to: 'Dallas', cost_per_unit: 9 },
      { from: 'Savannah', to: 'Dallas', cost_per_unit: 20 },
    ),
    sizes: rows({ site: 'Dallas', size: 'large', capacity: 30000, running_cost: 400000 }),
  });
  assert.equal(report.ok, true, JSON.stringify(report.errors));
  assert.deepEqual(
    net.nodes.map(n => n.id),
    ['Dallas', 'DC Dallas', 'Reno', 'Savannah'],
  );
  assert.deepEqual(
    net.rates.map(r => [r.from, r.to]),
    [
      ['DC Dallas', 'Dallas'],
      ['Savannah', 'DC Dallas'],
    ],
  );
  assert.equal(net.sizes[0].site, 'DC Dallas');
});

test('without a country, a name is looked for where the others are', () => {
  const countries = (cities, more) => {
    const { net } = TEMPLATE.read({
      customers: { headers: ['customer', 'demand'], rows: cities.map(customer => ({ customer, demand: 5 })) },
      sites: { headers: ['site', 'capacity'], rows: [{ site: more, capacity: 99 }] },
      sources: { headers: ['source', 'supply'], rows: [{ source: 'Bristol', supply: 99 }] },
    });
    return [...new Set(net.nodes.map(n => n.country))];
  };
  assert.deepEqual(countries(['Leeds', 'Birmingham', 'Sheffield', 'Glasgow'], 'Manchester'), ['GB']);
  assert.deepEqual(countries(['Dallas', 'Birmingham', 'Omaha', 'Chicago'], 'Memphis'), ['US']);
});

test('the state decides between two cities of one name', () => {
  const at = (place, column = 'city') => {
    const [customer, state = ''] = place.split('/');
    const { net } = TEMPLATE.read({
      customers: { headers: [column, 'state', 'demand'], rows: [{ [column]: customer, state, demand: 5 }] },
      sites: { headers: ['site', 'capacity'], rows: [{ site: 'Dallas', capacity: 9 }] },
      sources: { headers: ['source', 'supply'], rows: [{ source: 'Savannah', supply: 9 }] },
    });
    return net && Math.round(net.nodes[0].lon);
  };
  assert.equal(at('Portland'), -123);
  assert.equal(at('Portland/ME'), -70);
  assert.equal(at('Portland/Oregon'), -123);
  assert.equal(at('Portland, ME', 'customer'), -70);
  assert.equal(at('Columbus, OH'), -83);
  assert.equal(at('Columbus (GA)'), -85); // the metro area is the one in Ohio
  assert.equal(at('Columbus (ME)'), undefined); // there is none, so it asks
  assert.equal(at('Waco, TX'), -97); // not a metro area
  assert.equal(at('Toronto, CA'), -79); // Canada, not California
  assert.equal(at('Berlin, Germany'), 13);
  const states = SAMPLES.CITIES.filter(c => c.country === 'US').map(c =>
    US_STATES.list.filter(s => US_STATES.holds(s, c)),
  );
  assert.ok(states.every(s => s.length > 0));
});
