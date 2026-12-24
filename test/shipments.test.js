const test = require('node:test');
const assert = require('node:assert/strict');
const PLACES = require('../src/places.js');
const SHIPMENTS = require('../src/shipments.js');
const TEMPLATE = require('../src/template.js');
const BOOKS = require('../src/books.js');
const MODEL = require('../src/model.js');
const ANALYSIS = require('../src/analysis.js');
const { close } = require('./helpers.js');

const example = () => {
  const { headers, rows } = SHIPMENTS.example(ANALYSIS.random(7).uniform);
  return { headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) };
};
const errors = r => r.report.errors.map(e => e.text).join(' ');
const at = text => {
  const p = PLACES.find(PLACES.line(text));
  return p && [Math.round(p.lat), Math.round(p.lon)];
};

test('places are found by ZIP code, postal code and city', () => {
  assert.deepEqual(at('Dallas, TX 75201'), [33, -97]);
  assert.deepEqual(at('02139'), [42, -71]);
  assert.deepEqual(at('Portland, ME'), [44, -70]);
  assert.deepEqual(at('Portland'), [46, -123]); // the metro area
  assert.deepEqual(at('St. Louis, MO'), at('Saint Louis MO'));
  assert.deepEqual(at('Toronto ON M5V 2T6'), [44, -79]);
  assert.deepEqual(at('Köln, Germany'), at('Cologne, DE')); // not Delaware
  assert.equal(at('Nowhereville, TX'), null);
  // a spreadsheet drops the zeros in front
  assert.deepEqual(PLACES.find({ zip: 2139, state: 'MA' }), PLACES.find({ zip: '02139', state: 'MA' }));
});

test('British postcodes are placed by their area, whatever the spacing', () => {
  assert.deepEqual(at('LS1 4AP'), [54, -2]);
  assert.deepEqual(at('10 Downing Street, London SW1A 1AA'), at('SW1A1AA'));
  assert.deepEqual(at('M17 1WS, UK'), at('Manchester, UK'));
  assert.deepEqual(at('Hull, UK'), at('HU1 1AA'));
  // the half that names the district needs the country, since B3S is also a place in Halifax
  assert.deepEqual(PLACES.find({ zip: 'B33', country: 'GB' }), PLACES.find({ zip: 'B33 8TH' }));
  assert.equal(PLACES.find({ zip: 'B3S 1A1' }).nation, 'CA');
  // of two towns with one name the one in that area
  const newport = zip => Math.round(PLACES.find({ city: 'Newport', zip }).lon);
  assert.notEqual(newport('NP20 1AA'), newport('PO30 1AA'));
});

test('a name that exists in several countries is looked for where the other customers are', () => {
  const file = (from, to) => {
    const rows = to.map((t, i) => ({ Origin: from, Destination: t, Pallets: 20 + i }));
    return SHIPMENTS.read({ headers: ['Origin', 'Destination', 'Pallets'], rows }, { inbound: 'Bristol; Boston' });
  };
  const british = file('Manchester', ['London', 'Leeds', 'Birmingham', 'Glasgow', 'Cardiff', 'Sheffield']);
  const american = file('Manchester', ['Dallas', 'Birmingham', 'Chicago', 'Denver', 'Seattle', 'Omaha']);
  const nations = (r, table) => new Set(r.tables[table].rows.map(x => x.country));
  for (const table of ['customers', 'sources']) {
    assert.deepEqual([...nations(british, table)], ['GB'], table);
    assert.deepEqual([...nations(american, table)], ['US'], table);
  }
  assert.equal(british.tables.sites.rows.find(s => s.runs_today === 'yes').country, 'GB');
  // whoever names the state means it
  const p = PLACES.find({ ...PLACES.line('Birmingham, AL'), home: 'GB' });
  assert.equal(p.nation, 'US');
  // and a file for both sides of a border keeps Toronto in Canada
  assert.equal(PLACES.find({ city: 'Toronto', home: 'US' }).nation, 'CA');
});

test('a city and its state in one column, and where a file says depot', () => {
  const table = TEMPLATE.csv(
    'Shipper Name,Shipper City/State,Consignee City/State,Skids\nAcme East,"Allentown, PA","Newark, NJ",4\nAcme East,"Allentown, PA","Dallas, TX",6',
  );
  const r = SHIPMENTS.read(table);
  assert.deepEqual(errors(r), '');
  assert.equal(r.tables.sites.rows[0].site, 'Acme East');
  assert.equal(Math.round(r.tables.sites.rows[0].lat), 41);
  assert.deepEqual(r.tables.customers.rows.map(c => c.customer).sort(), ['Dallas TX', 'Newark NJ']);
  assert.equal(SHIPMENTS.match(['Date', 'Depot', 'Delivery postcode', 'Pallets']).from, 'Depot');
  assert.equal(SHIPMENTS.match(['Origin DC', 'Destination DC City', 'Pallets']).city, 'Destination DC City');
});

test('the columns of common exports are recognized', () => {
  const m = SHIPMENTS.match(['Shipment ID', 'Actual Ship Date', 'Shipper City', 'Shipper State', 'Shipper Postal Code', 'Consignee Name', 'Consignee City', 'Consignee State', 'Consignee Postal Code', 'Handling Units', 'Gross Weight (lbs)', 'Fuel Surcharge', 'Total Freight Charges']); // prettier-ignore
  assert.equal(m.date, 'Actual Ship Date');
  assert.equal(m.fromZip, 'Shipper Postal Code');
  assert.equal(m.city, 'Consignee City');
  assert.equal(m.units, 'Handling Units');
  assert.equal(m.weight, 'Gross Weight (lbs)');
  assert.equal(m.cost, 'Total Freight Charges');
  // the same names twice: first where it left, then where it went
  const twice = SHIPMENTS.match(['Date', 'City', 'State', 'Zip', 'City', 'State', 'Zip', 'Pallets']);
  assert.deepEqual([twice.fromCity, twice.city, twice.zip], ['City', 'City #2', 'Zip #2']);
  const table = TEMPLATE.csv('Date,City,State,City,State,Pallets\n2026-01-01,Chicago,IL,Dallas,TX,4');
  const read = SHIPMENTS.read(table);
  assert.equal(read.tables.sites.rows[0].site, 'DC Chicago');
  assert.equal(read.tables.customers.rows[0].customer, 'Dallas TX');
  const short = SHIPMENTS.match(['order_date', 'warehouse', 'ship_to_zip', 'qty', 'freight_cost']);
  assert.deepEqual(short, { zip: 'ship_to_zip', date: 'order_date', units: 'qty', cost: 'freight_cost', from: 'warehouse' }); // prettier-ignore
  // the tables of the workbook are no shipments
  for (const t of Object.keys(TEMPLATE.TABLES)) assert.ok(!SHIPMENTS.looks(TEMPLATE.TABLES[t].columns.map(c => c[0])), t); // prettier-ignore
});

test('a year of shipments becomes a network that costs what the carriers charged', () => {
  const r = SHIPMENTS.read(example());
  assert.deepEqual(r.report.errors, []);
  assert.equal(r.facts.origins, 2);
  assert.equal(r.facts.span, 365);
  const volume = example().rows.reduce((t, x) => t + x.Pallets, 0);
  close(
    r.tables.customers.rows.reduce((t, x) => t + x.demand, 0),
    volume,
    1e-3,
  );
  const { net, report } = TEMPLATE.read(r.tables, { unit: r.unit, perVehicle: r.perVehicle });
  assert.deepEqual(report.errors, []);
  assert.equal(net.season.length, 12);
  const paid = example().rows.reduce((t, x) => t + +x['Freight Cost'], 0);
  close(r.facts.bill, paid, 1e-6);
  const fit = BOOKS.fit(net, { freight: paid, warehouses: 3e6 });
  close(fit.after.freight, paid, 0.003);
  close(fit.after.warehouses, 3e6, 0.003);
  assert.equal(fit.after.unmet, 0);
  assert.equal(MODEL.solve({ net: fit.net }).unmet, 0);
});

test('weight in pounds, part of a year, returns and unknown places', () => {
  const rows = [];
  for (let d = 1; d <= 28; d++)
    rows.push(`2/${d}/2026,60608,75201,11023`, `2/${d}/2026,60608,"30303",22046`, `2/${d}/2026,60608,99999x,1000`);
  rows.push('2/3/2026,60608,75201,-500');
  const r = SHIPMENTS.read(TEMPLATE.csv(`Ship Date,Origin Zip,Dest Zip,Weight (lbs)\n${rows.join('\n')}`));
  assert.deepEqual(r.report.errors, []);
  assert.equal(r.unit, 'pallets');
  assert.equal(r.facts.span, 28);
  // 10 and 20 pallets of 500 kg a day, over the year, with the 3% that went nowhere spread over the rest
  const total = r.tables.customers.rows.reduce((t, x) => t + x.demand, 0);
  close(total, (((28 * 34069 * 0.4536) / 500) * 365) / 28, 2e-3);
  assert.ok(r.report.warnings.some(w => /28 rows .*not found/.test(w.text)));
  assert.ok(r.report.warnings.some(w => /1 rows without a quantity/.test(w.text)));
  assert.ok(r.assumed.some(a => /28 days/.test(a)));
  // one drop a day in each of the two places
  assert.ok(r.tables.customers.rows.every(c => Math.abs(c.orders_per_week - 7) < 0.1));
});

test('what is missing is asked for', () => {
  const none = SHIPMENTS.read(TEMPLATE.csv('Date,Amount\n2026-01-01,5'));
  assert.match(errors(none), /where the shipments went.*how much/);
  const table = TEMPLATE.csv('Date,Zip,Pallets\n2026-01-01,75201,5\n2026-03-01,98101,3');
  const open = SHIPMENTS.read(table);
  assert.ok(open.needsFrom);
  const said = SHIPMENTS.read(table, { from: 'Chicago, IL; Reno, NV', inbound: 'Port of Savannah; Los Angeles, CA' });
  // where the goods were made decides the duties, not the port they come through
  const made = SHIPMENTS.read(table, { from: 'Chicago, IL; Reno, NV', inbound: 'Long Beach, CA from China; Savannah, GA (Vietnam)' }); // prettier-ignore
  assert.deepEqual(made.tables.sources.rows.map(s => [s.source, TEMPLATE.country(s.country)]), [['Long Beach, CA', 'CN'], ['Savannah, GA', 'VN']]); // prettier-ignore
  assert.deepEqual(['Cambodia', 'Hong Kong', 'Atlantis', 'fr'].map(TEMPLATE.country), ['KH', 'HK', 'Atlantis', 'EU']);
  assert.deepEqual(said.report.errors, []);
  assert.deepEqual(said.tables.sites.rows.filter(s => s.runs_today === 'yes').map(s => s.site).sort(), ['DC Chicago', 'DC Reno']); // prettier-ignore
  assert.equal(said.tables.sources.rows.length, 2);
  const lost = SHIPMENTS.read(TEMPLATE.csv('Date,Origin,Destination,Pallets\n2026-01-01,Chicago,Atlantis,5'));
  assert.match(errors(lost), /None of the 1 destinations/);
});

test('many addresses become a manageable number of markets, close to where they are', () => {
  const rnd = ANALYSIS.random(3).uniform;
  const points = Array.from({ length: 700 }, () => ({
    lat: 30 + rnd() * 17,
    lon: -120 + rnd() * 45,
    nation: rnd() < 0.9 ? 'US' : 'CA',
    units: 1 + rnd() ** 4 * 500,
  }));
  const markets = SHIPMENTS.group(points, 60);
  assert.equal(markets.length, 60);
  const units = list => list.reduce((t, p) => t + p.units, 0);
  close(units(markets), units(points), 1e-9);
  assert.equal(new Set(markets.flatMap(m => m.parts)).size, 700);
  assert.ok(markets.every(m => m.parts.every(p => p.nation === m.nation)));
  const far = markets.reduce((t, m) => t + m.parts.reduce((s, p) => s + p.units * Math.hypot(p.lat - m.lat, p.lon - m.lon), 0), 0) / units(points); // prettier-ignore
  assert.ok(far < 1.6, String(far)); // degrees, on a map 17 by 45 degrees large
});

/* files as real systems write them */
const file = (head, line, count = 40) =>
  TEMPLATE.csv(head + Array.from({ length: count }, (_, i) => line(i)).join('\n'));
const two = i => (i % 2 ? ['Dallas', 'TX', '75201'] : ['Denver', 'CO', '80202']);
const day = i => `2026-${String((i % 12) + 1).padStart(2, '0')}-15`;

test('a report with a title above and a total below is read', () => {
  const head = 'Shipment Detail\nPrinted 01/05/2026\n\nLoad #,Ship From City,Ship From State,Ship To City,Ship To State,Ship Date,Pallets,Total Charge\n'; // prettier-ignore
  const table = file(head, i => `L${i},Memphis,TN,${two(i)[0]},${two(i)[1]},${day(i)},4,"$1,250.50"`);
  table.rows.push({ 'Load #': 'Total', Pallets: '160', 'Total Charge': '$50,020.00' });
  assert.ok(SHIPMENTS.looks(table.headers));
  const r = SHIPMENTS.read(table);
  assert.deepEqual([errors(r), r.report.warnings, r.facts.used], ['', [], 40]);
  close(r.facts.bill / r.facts.volume, 1250.5 / 4, 1e-6);
});

test('column names in one word, and numbers with a comma for the cents, are read', () => {
  const table = file('WhseID;ShipDate;ShipToCity;ShipToPostalCode;TotalCartons;GrossWeight;WUn;FreightAmt\n', i => `DC-RENO;${day(i)};${two(i)[0]};${two(i)[2]};1.200;4.800,5;KG;1.312,40`); // prettier-ignore
  const r = SHIPMENTS.read(table);
  assert.equal(r.map.zip, 'ShipToPostalCode');
  assert.equal(r.map.from, 'WhseID');
  assert.equal(r.tables.sites.rows[0].site, 'DC-Reno');
  close(r.facts.volume, 40 * 1200, 0.1); // a few days short of a year
  close(r.facts.bill / r.facts.volume, 1312.4 / 1200, 1e-6);
  assert.equal(r.perVehicle, Math.round(20000 / (4800.5 / 1200))); // kilos, as the column next to it says
});

test('warehouses that only have a code are placed by it or asked for', () => {
  const codes = ['ATL1', 'WEST', 'CENTRAL'];
  const table = file(
    'WH,Dest City,Dest ST,Ship Dt,Plts\n',
    i => `${codes[i % 3]},${two(i)[0]},${two(i)[1]},${day(i)},3`,
  );
  const r = SHIPMENTS.read(table);
  assert.deepEqual(r.facts.unplaced.map(x => [x.name, x.as]).sort(), [['ATL1', 'Atlanta GA'], ['CENTRAL', ''], ['WEST', '']]); // prettier-ignore
  const told = SHIPMENTS.read(table, { where: { WEST: 'Reno, NV', CENTRAL: 'Chicago' } });
  assert.deepEqual(told.tables.sites.rows.filter(s => s.runs_today === 'yes').map(s => s.site).sort(), ['ATL1', 'Central', 'West']); // prettier-ignore
  assert.equal(told.facts.unplaced.length, 3); // the answers stay on the page, to be changed
  // nothing but unknown codes: that is the one thing to ask
  const none = SHIPMENTS.read(file('WH,Dest City,Dest ST,Ship Dt,Plts\n', i => `WEST,Dallas,TX,${day(i)},3`));
  assert.match(errors(none), /“WEST”, which is not on the map/);
});

test('letters such as é survive every way a file may be stored', () => {
  const text = 'Montréal';
  const utf16 = Uint8Array.from([0xff, 0xfe, ...[...text].flatMap(c => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])]);
  for (const bytes of [Buffer.from(text), Buffer.from(text, 'latin1'), utf16])
    assert.equal(TEMPLATE.decode(bytes).replace('\uFEFF', ''), text);
});

test('it is known whether anyone said where the goods come from', () => {
  const net = options => {
    const made = SHIPMENTS.read(example(), options);
    return TEMPLATE.read(made.tables, { unit: made.unit, perVehicle: made.perVehicle }).net;
  };
  assert.ok(SHIPMENTS.guessed(net({})));
  assert.ok(!SHIPMENTS.guessed(net({ inbound: 'Los Angeles, CA; Savannah, GA' })));
});

test('an answer on the same file gives what a fresh reading gives', () => {
  const options = [
    {},
    { full: 60 },
    { inbound: 'Savannah, GA' },
    { most: 20, extra: 2 },
    { from: 'Reno, NV' },
    { where: { Nowhere: 'Dallas, TX' } },
    {},
  ];
  const table = example();
  const said = (t, o) => JSON.stringify(SHIPMENTS.read(t, o));
  for (const o of options) assert.equal(said(table, o), said({ ...table }, o), JSON.stringify(o));
  assert.ok(said(table, {}).length > 5000);
});
