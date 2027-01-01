// The built page in a real browser, used the way a person would. Needs Playwright: see the README.
// BROWSER=firefox or BROWSER=webkit (the engine of Safari) picks another one than Chromium.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const engine = require('playwright')[process.env.BROWSER || 'chromium'];

const PAGE = 'file://' + path.join(__dirname, '../../index.html');
const NONSENSE = /.{0,40}(NaN|undefined|Infinity|\[object).{0,20}/s;
const DESK = { width: 1440, height: 860 };
const PHONE = { width: 390, height: 844 };

let browser;
test.before(async () => (browser = await engine.launch()));
test.after(() => browser.close());

// a page of its own, and at its end the errors it met
async function visit(size, use) {
  const context = await browser.newContext({ viewport: size, reducedMotion: 'reduce' });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, r => r.abort()); // it has to work without a connection
  await page.goto(PAGE);
  await use(page);
  await context.close();
  assert.deepEqual(errors, []);
}
const solved = page => page.waitForFunction(() => APP.ready() && !APP.S.behind);
const settled = page => page.waitForFunction(() => !document.querySelector('#dockBody .wait, #dockBody .progress'));
const answered = page =>
  page.waitForFunction(
    () => APP.current() && document.querySelector('.reply') && !document.querySelector('.reply.old'),
  );

// through the four steps of the setup; "more" changes something on the last two
async function setup(page, problem, network, more = async () => {}) {
  const next = () => page.click('#start [data-next]');
  await page.click(`#start [data-net=${network}]`);
  await next();
  await page.click(`#start [data-problem=${problem}]`);
  await next();
  await more('ask');
  await next();
  await more('goal');
}
async function start(page, problem, network, more) {
  await setup(page, problem, network, more);
  await page.click('#start footer [data-go]');
  await solved(page);
  await page.keyboard.press('Escape'); // skips the opening
}
// one question in full, whether or not it is among those of the setup
const ask = (page, id) => page.evaluate(q => APP.questions.ask(q), id);
// what a reader would notice: words that are no words, and a page wider than its window
async function sound(page, where) {
  const text = await page.evaluate(() => document.querySelector('.app, main, body').innerText);
  assert.doesNotMatch(text, NONSENSE, where);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(over <= 1, `${where} is ${over} px wider than the window`);
}
const all = page => page.evaluate(() => APP.questions.QUESTIONS.map(q => q[0]));

test('nothing is worked out before the setup is done, and the setup has to be done', () =>
  visit(DESK, async page => {
    const plan = () => page.evaluate(() => !!APP.S.plan);
    assert.ok(await page.isDisabled('#start [data-next]')); // no network is picked for the user
    await page.keyboard.press('Escape');
    assert.ok(await page.isVisible('#start .setup-in'));
    assert.deepEqual(await page.$$eval('#start .nets.five b', list => list.map(b => b.textContent)), [
      'Global',
      'Asia',
      'Europe',
      'North America',
      'South America',
    ]);
    assert.equal(await page.locator('#start .nets.ten .net').count(), 10);
    await setup(page, 'tariffs', 'asia');
    assert.equal(await plan(), false);
    const said = await page.innerText('#start .setup-side');
    assert.match(said, /Asia[^]*Tariffs are up 25 points[^]*5 questions[^]*Lowest cost, 5 years ahead/);
    await page.click('#start footer [data-go]');
    await solved(page);
    // the same four lines stay next to the results
    assert.match(
      await page.innerText('#recap'),
      /Asia[^]*Tariffs are up 25 points[^]*5 questions[^]*Lowest cost, 5 years ahead/,
    );
  }));

test('the questions of the setup are answered side by side, and a change says which answers it turned', () =>
  visit(DESK, async page => {
    await start(page, 'cost', 'mexico');
    await answered(page);
    const cards = () => page.$$eval('.reply[data-q]', list => list.map(c => c.dataset.q));
    const asked = await cards();
    assert.deepEqual(asked, ['best', 'decide', 'inplace', 'count', 'rounds']);
    for (const text of await page.$$eval('.reply[data-q]', list => list.map(c => c.innerText)))
      assert.doesNotMatch(text, NONSENSE);
    assert.equal(await page.locator('.figure.changed').count(), 0);

    await page.click('#sideTabs [data-side=goals]');
    await page.click('#side-goals [data-style="Fast delivery"]');
    await answered(page);
    assert.deepEqual(await cards(), asked); // they stay where they are
    assert.ok((await page.locator('.figure.changed').count()) >= 3);
    assert.match(await page.innerText('#impact'), /Fast delivery\.[^]*of your answers (is|are) different now/);
    assert.match(await page.innerText('.reply.changed'), /Before your change: /);
    await page.click('[data-impact=before]');
    assert.equal(await page.getAttribute('#showBefore', 'aria-pressed'), 'true');
    await page.click('#showBest');

    // another question is added without working the plan out again
    await page.click('#recap [data-step=ask]');
    await page.click('#start [data-ask=where]');
    const version = await page.evaluate(() => APP.S.plan.id || APP.S.plan.cost);
    await page.click('#start footer [data-go]');
    await answered(page);
    assert.equal(await page.evaluate(() => APP.S.plan.id || APP.S.plan.cost), version);
    assert.deepEqual((await cards()).sort(), [...asked, 'where'].sort());

    await page.click('[data-impact=undo]');
    await answered(page);
    assert.match(await page.innerText('#recap [data-step=goal] b'), /^Lowest cost, 5 years ahead/);
    assert.deepEqual((await cards()).sort(), [...asked, 'where'].sort()); // the questions are no step to take back
  }));

test('the setup can be changed from the results, and another network starts afresh', () =>
  visit(DESK, async page => {
    await start(page, 'look', 'japan');
    await page.click('#recap [data-step=goal]');
    await page.click('#start [data-years="7"]');
    await page.click('#start [data-style="Low risk"]');
    await page.click('#start footer [data-go]');
    await solved(page);
    assert.match(await page.innerText('#recap'), /Low risk, 7 years ahead/);
    await page.click('#recap [data-step=where]');
    await page.click('#start [data-net=canada]');
    assert.match(await page.innerText('#start footer'), /starts a fresh network/);
    await page.click('#start footer [data-go]');
    await answered(page);
    assert.match(await page.innerText('#recap'), /Canada[^]*Low risk, 7 years ahead/);
    assert.match(await page.innerText('#answer'), /Montréal|Vancouver|Toronto|Calgary/);
    await page.evaluate(() => APP.undo());
    await solved(page);
    assert.match(await page.innerText('#recap'), /Japan/);
  }));

test('closing the dialog for own data leads back to the setup', () =>
  visit(DESK, async page => {
    await setup(page, 'cost', 'own');
    await page.click('#start footer [data-go]');
    await page.click('#data [data-close]');
    await page.waitForSelector('#start .setup-in');
  }));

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

test('every situation can be tried and undone', () =>
  visit(DESK, async page => {
    await start(page, 'look', 'europe');
    await page.click('[data-side=events]');
    const before = await page.evaluate(() => JSON.stringify(APP.S.scenario));
    const count = await page.locator('#side-events [data-situation]').count();
    assert.ok(count > 5);
    for (let i = 0; i < count; i++) {
      await page.locator('#side-events [data-situation]').nth(i).click();
      await solved(page);
      await sound(page, `situation ${i + 1}`);
      await page.evaluate(() => APP.undo());
      await solved(page);
    }
    assert.equal(await page.evaluate(() => JSON.stringify(APP.S.scenario)), before);
  }));

test('a site can be dragged to another place, and back with undo', () =>
  visit(DESK, async page => {
    await start(page, 'look', 'northAmerica');
    const place = () => page.evaluate(() => [APP.node('DC Dallas').lat, APP.node('DC Dallas').lon]);
    const from = await place();
    const [x, y] = await page.evaluate(() => {
      const box = document.querySelector('#map').getBoundingClientRect();
      const [left, top] = APP.place.map.screen('DC Dallas');
      return [box.left + left, box.top + top];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(x + i * 6, y - i * 4);
    await page.mouse.up();
    const to = await place();
    assert.ok(to[0] > from[0] && to[1] > from[1], `${from} to ${to}`);
    await solved(page);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await place(), from);
  }));

test('a list of shipments leads to a decision', () =>
  visit(DESK, async page => {
    await setup(page, 'tariffs', 'own');
    await page.click('#start footer [data-go]');
    await page.click('#data [data-try]');
    await page.fill('[data-ship=inbound]', 'Long Beach, CA from China; Savannah, GA');
    await page.click('#data [data-use]');
    await solved(page);
    await answered(page);
    assert.ok((await page.locator('.reply[data-q]').count()) >= 5);
    assert.match(await page.innerText('#answer'), /tariff.*China/is);
    await sound(page, 'own data');
  }));

test('the plan can be presented and taken along', () =>
  visit(DESK, async page => {
    await start(page, 'freight', 'mexico');
    const pick = async what => {
      await page.click('#saveResults');
      await page.click(`[data-export=${what}]`);
    };
    await pick('present');
    await page.waitForSelector('.tale-bar');
    const scenes = await page.locator('.tale-bar i').count();
    assert.ok(scenes >= 5);
    for (let i = 0; i < scenes; i++) {
      assert.doesNotMatch(await page.innerText('#tale'), NONSENSE);
      await page.keyboard.press('ArrowRight');
    }
    await page.keyboard.press('Escape');

    const file = async (go, ending) => {
      const [download] = await Promise.all([page.waitForEvent('download'), go()]);
      assert.match(download.suggestedFilename(), ending);
      const { size } = require('node:fs').statSync(await download.path());
      assert.ok(size > 5000, `${download.suggestedFilename()} holds ${size} bytes`);
    };
    for (const what of ['case', 'quotes', 'workbook']) await file(() => pick(what), /\.xlsx$/);
    await pick('letter');
    const letter = page.locator('#letter textarea');
    assert.match(await letter.inputValue(), /My proposal: open .*go-ahead/s);
    assert.doesNotMatch(await letter.inputValue(), NONSENSE);
    await page.click('#letter [data-letter=close]');
    await pick('brief');
    await file(() => page.click('#brief button:has-text("PDF")'), /\.pdf$/);
    await file(() => page.click('#brief button:has-text("lides")'), /\.pptx$/);
  }));

test('the walkthrough leaves everything as it was', () =>
  visit(DESK, async page => {
    await page.click('#start [data-tour]');
    await page.waitForSelector('.tour:not([hidden])');
    await solved(page);
    const before = await page.evaluate(() => JSON.stringify(APP.S.scenario));
    const stops = +(await page.innerText('.tour footer span')).match(/\d+$/)[0];
    for (let i = 0; i < stops; i++) {
      const show = page.locator('.tour [data-tour=show]');
      if (await show.count()) {
        await show.click();
        await page.waitForSelector('.tour :text("✓")');
      }
      await page.click('.tour .primary');
      await page.waitForTimeout(500);
    }
    assert.ok(await page.locator('.tour').isHidden());
    assert.equal(await page.evaluate(() => JSON.stringify(APP.S.scenario)), before);
  }));

test('a button that is redrawn while it is held down still counts as pressed, once', () =>
  visit(DESK, async page => {
    const hold = async (button, meanwhile) => {
      await button.scrollIntoViewIfNeeded();
      const { x, y, width, height } = await button.boundingBox();
      await page.mouse.move(x + width / 2, y + height / 2);
      await page.mouse.down();
      await page.evaluate(meanwhile);
      await page.mouse.up();
    };
    await page.click('#start [data-tour]');
    await page.waitForSelector('.tour:not([hidden])');
    await solved(page);
    await hold(page.locator('.tour .primary'), () => {
      const card = document.querySelector('.tour');
      card.innerHTML = String(card.innerHTML);
    });
    assert.match(await page.innerText('.tour footer span'), /^2 of/);
    await page.keyboard.press('Escape');

    await page.click('.reply[data-q=decide]');
    await settled(page);
    const option = page.locator('#dockBody [data-option][aria-pressed=false]').first();
    const id = await option.getAttribute('data-option');
    await hold(option, () => APP.dashboard.render());
    await page.waitForSelector(`#dockBody [data-option="${id}"][aria-pressed=true]`);
  }));

test('the examples for typing name places of the network on screen, and work', () =>
  visit(DESK, async page => {
    await start(page, 'look', 'europe');
    const example = /: (close .+?), demand/.exec(await page.getAttribute('#command', 'placeholder'))[1];
    const id = await page.evaluate(() => APP.S.scenario.net.facilities.find(f => +f.existing).id);
    await page.fill('#command', 'no such thing');
    assert.match(await page.innerText('#commandList'), new RegExp(`Try “${example}”, “demand \\+20% in `));
    await page.fill('#command', example);
    await page.press('#command', 'Enter');
    await solved(page);
    assert.equal(await page.evaluate(x => APP.modeOf(x), id), 'closed');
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

test('a file asked for right after a change waits for the plan of that change', () =>
  visit(DESK, async page => {
    await start(page, 'freight', 'northAmerica');
    for (const file of ['quotes', 'workbook']) {
      const wait = page.waitForEvent('download');
      await page.evaluate(what => {
        const id = APP.S.plan.lanes[0].to;
        APP.change('One place less', s => {
          s.net.nodes = s.net.nodes.filter(n => n.id !== id);
          s.net.demand = s.net.demand.filter(d => d.customer !== id);
          s.net.facilities = s.net.facilities.filter(f => f.id !== id);
        });
        document.querySelector(`[data-export=${what}]`).click();
      }, file);
      assert.match((await wait).suggestedFilename(), /xlsx$/);
    }
  }));
