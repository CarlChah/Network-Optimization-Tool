// The setup, the answers to what was asked in it, and the walkthrough.
const test = require('node:test');
const assert = require('node:assert/strict');
const { FILE, NONSENSE, DESK, visit, solved, settled, answered, setup, start, ask } = require('./page.js');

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

test('a later visit starts with the setup too, and can go on with the last scenario', () =>
  visit(DESK, async page => {
    const context = page.context();
    const later = async () => {
      const tab = await context.newPage();
      await tab.route(/^https?:/, r => (r.request().url() === SITE ? r.fulfill({ path: FILE }) : r.abort()));
      await tab.goto(SITE);
      return tab;
    };
    const SITE = 'http://tool.test/'; // pages opened from a file do not share what they keep in every browser
    const first = await later();
    await start(first, 'speed', 'canada');
    await first.waitForFunction(() => localStorage.length > 0);
    const second = await later();
    assert.ok(await second.$eval('#start', d => d.open));
    assert.match(await second.innerText('.resume'), /Canada, customers want it faster/);
    await second.click('.resume');
    await answered(second);
    assert.match(await second.innerText('#recap'), /Canada/);
    await second.waitForFunction(() => sessionStorage.length > 0);
    await second.reload();
    assert.ok(!(await second.$eval('#start', d => d.open))); // the same visit
    const third = await later();
    await start(third, 'freight', 'mexico');
    await third.click('#undo');
    assert.match(await third.innerText('#recap'), /Canada/);
  }));

test('closing the dialog for own data leads back to the setup', () =>
  visit(DESK, async page => {
    await setup(page, 'cost', 'own');
    await page.click('#start footer [data-go]');
    await page.click('#data [data-close]');
    await page.waitForSelector('#start .setup-in');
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
