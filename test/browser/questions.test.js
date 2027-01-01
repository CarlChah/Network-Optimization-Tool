// Every question, and what the larger answers say and offer.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DESK, PHONE, visit, solved, settled, start, ask, sound, all } = require('./page.js');

for (const [device, size, network] of [
  ['a desktop', DESK, 'northAmerica'],
  ['a phone', PHONE, 'brazil'],
])
  test(`every question has an answer on ${device}`, () =>
    visit(size, async page => {
      await start(page, 'freight', network);
      const list = await all(page);
      assert.ok(list.length > 12, list.join());
      for (const q of list) {
        await ask(page, q);
        await page.waitForTimeout(150);
        await settled(page);
        await sound(page, q);
        if (q === 'daily') await page.click('#liveStop');
      }
    }));

test('the limit on moves a year has a price, and can be lifted next to it', () =>
  visit(DESK, async page => {
    await start(page, 'speed', 'northAmerica');
    await page.click('.reply[data-q=decide]');
    await page.waitForSelector('#dockBody [data-pace]');
    const worth = () =>
      page.evaluate(() => {
        const { result: r } = APP.answerTo('decide');
        return r.rows.find(x => x.id === r.pick).value;
      });
    const before = await worth();
    assert.match(
      await page.innerText('#dockBody'),
      /The limit of 2 moves a year costs \$[\d.]+M: all \d moves in year 1/,
    );
    assert.match(await page.innerText('#dockBody'), /% of the volume goes by express to keep the promise/);
    await page.click('#dockBody [data-pace]');
    await page.waitForFunction(() => {
      const { state, result } = APP.answerTo('decide') || {};
      return state === 'done' && result.options.pace === 3;
    });
    assert.ok((await worth()) > before);
    assert.equal(await page.inputValue('#dockBody [data-long=pace]'), '3');
  }));

test('the question about speed and carbon answers with prices', () =>
  visit(DESK, async page => {
    await start(page, 'speed', 'northAmerica');
    await page.click('.reply[data-q=trade]');
    await page.waitForFunction(() => ['speed', 'carbon'].every(k => APP.answerTo('frontier-' + k)?.state === 'done'));
    const say = await page.innerText('#dockBody .say');
    assert.match(say, /% of demand within 1\.5 days instead of 90% costs \$/);
    assert.match(say, /Without the promise of 90%, the network would cost \$[\d.]+M less/);
    assert.match(say, /Freight can emit \d+% less CO₂/);
    // no two marks of an axis read the same
    for (const plot of await page.$$('#dockBody .plot')) {
      const marks = await plot.$$eval('text[text-anchor=middle]', list => list.map(t => t.textContent));
      assert.equal(new Set(marks).size, marks.length, marks.join(' '));
    }
  }));

test('growth that the sources cannot keep up with ends in a step to take', () =>
  visit(DESK, async page => {
    await start(page, 'space', 'northAmerica');
    await ask(page, 'decide');
    await settled(page);
    assert.match(await page.innerText('#dockBody .say'), /From year 5 the sources cannot keep up/);
    await page.click('[data-decide=next]');
    const steps = await page.innerText('#dockBody .agenda');
    // year 1 starts next month, so year 5 starts four years after that
    const today = new Date();
    const year5 = new Date(today.getFullYear(), today.getMonth() + 1 + 48, 1);
    const from = year5.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    assert.match(
      steps,
      new RegExp(`Line up more supply today’s sources fall short from ${from} on, in year 5 by about [\\d,]+ pallets`),
    );
  }));

test('a new tariff shows what paying, switching and moving cost, also as an example', () =>
  visit(DESK, async page => {
    await start(page, 'tariffs', 'europe');
    const again = async () => {
      await ask(page, 'tariffs');
      await page.waitForFunction(() => APP.answerTo('tariffs')?.state === 'done');
      return page.innerText('#dockBody');
    };
    assert.match(await again(), /Switch suppliers first[^]*Pay it[^]*And move warehouses/);
    // without the tariff it is played as an example, and one press plans with it
    await page.evaluate(() => APP.change('No tariffs', s => (s.events = [])));
    await solved(page);
    assert.match(await again(), /would cost/);
    await page.click('button[data-tariff=use]');
    await solved(page);
    assert.equal(await page.evaluate(() => APP.S.scenario.events.filter(e => e.kind === 'tariff').length), 2);
    assert.match(await again(), /costs \$/);
  }));

test('without purchase prices, switching suppliers says up to what price it pays', () =>
  visit(DESK, async page => {
    await start(page, 'tariffs', 'europe');
    await page.evaluate(() =>
      APP.change('No prices', s => s.net.supply.forEach(x => delete x.purchase_price), { panels: true }),
    );
    await page.waitForFunction(() =>
      /if you switch suppliers at the same price/.test(document.querySelector('#answer').innerText),
    );
    await ask(page, 'tariffs');
    await page.waitForFunction(() => APP.answerTo('tariffs')?.state === 'done');
    assert.match(
      await page.innerText('#dockBody .say'),
      /if they sell at the same price.*no more than \$\d+ a unit extra/,
    );
    await page.click('button[data-tariff=prices]');
    assert.ok(await page.isVisible('#dockBody [data-edit=purchase_price]'));
  }));

test('a plan that costs more says what it buys, and what that has to be worth', () =>
  visit(DESK, async page => {
    await start(page, 'speed', 'northAmerica');
    await page.click('.reply[data-q=decide]');
    await settled(page);
    assert.match(
      await page.innerText('#answer'),
      /costs \$.* more than changing nothing[^]*arrives within .* instead of/,
    );
    assert.match(
      await page.innerText('#dockBody .say'),
      /It pays if that is worth \$[\d.]+ on every one of the pallets/,
    );
  }));
