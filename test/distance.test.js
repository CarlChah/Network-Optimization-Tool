const test = require('node:test');
const assert = require('node:assert/strict');
const { close } = require('./helpers.js');
const DISTANCE = require('../src/distance.js');
const TEMPLATE = require('../src/template.js');
const SAMPLES = require('../src/samples.js');
const STUDY = require('../src/study.js');

test('a network speaks the unit of its customers until someone picks another', () => {
  const us = SAMPLES.templates.northAmerica();
  assert.equal(DISTANCE.of(us).unit, 'miles');
  assert.equal(DISTANCE.of(SAMPLES.templates.europe()).unit, 'km');
  assert.equal(DISTANCE.of({ ...us, distance: 'km' }).unit, 'km');
  // the choice is kept with a study, and nothing else gets through
  const kept = distance => STUDY.read({ scenario: { net: { ...us, distance } } }).scenario.net.distance;
  assert.equal(kept('km'), 'km');
  assert.equal(kept('<b>'), undefined);
});

test('what is shown in miles reads back as the same kilometres', () => {
  const { show, read } = DISTANCE.speak('miles');
  close(show.far(1609.344), 1000);
  close(show.per(1), 1.6093, 0.001);
  for (const how of ['far', 'per']) close(read[how](show[how](123.4)), 123.4, 0.01);
  assert.equal(show.zones('240: 7.9, 480: 8.4'), '149.1: 7.9, 298.3: 8.4');
  assert.equal(DISTANCE.speak('km').show.zones('240: 7.9'), '240: 7.9');
});

test('a workbook in miles is the same network as one in kilometres', () => {
  const net = SAMPLES.templates.online();
  const read = unit => {
    const tables = Object.fromEntries(
      TEMPLATE.sheets(net, unit)
        .slice(1)
        .map(s => [
          s.name,
          { headers: s.headers, rows: s.rows.map(r => Object.fromEntries(s.headers.map((h, i) => [h, r[i]]))) },
        ]),
    );
    const { report, net: back } = TEMPLATE.read(tables);
    assert.deepEqual(report.errors, []);
    return { headers: tables.transport.headers, modes: back.modes };
  };
  const [km, miles] = [read('km'), read('miles')];
  assert.ok(km.headers.includes('cost_per_km') && !km.headers.some(h => /mile/.test(h)));
  assert.ok(miles.headers.includes('cost_per_mile') && !miles.headers.some(h => /_km|km_/.test(h)));
  for (const [i, m] of km.modes.entries())
    for (const [k, v] of Object.entries(m))
      if (k === 'zones')
        assert.deepEqual(
          miles.modes[i].zones.match(/[\d.]+/g).map(x => Math.round(+x)),
          v.match(/[\d.]+/g).map(x => Math.round(+x)),
        );
      else if (typeof v === 'number') close(miles.modes[i][k], v, Math.abs(v) * 1e-3 + 1e-9);
      else assert.equal(miles.modes[i][k], v);
});
