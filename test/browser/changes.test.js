// What people do with a plan: change it, bring their own data, take it along.
const test = require('node:test');
const assert = require('node:assert/strict');
const { NONSENSE, DESK, visit, solved, answered, setup, start, sound } = require('./page.js');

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
    await answered(page); // until then the answers below still change the height of the map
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
