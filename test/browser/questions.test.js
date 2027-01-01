// Every question of the tool, on a desktop and on a phone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { DESK, PHONE, visit, settled, start, ask, sound, all } = require('./page.js');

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
