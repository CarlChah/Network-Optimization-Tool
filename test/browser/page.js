// The built page in a real browser, used the way a person would. Needs Playwright: see the README.
// BROWSER=firefox or BROWSER=webkit (the engine of Safari) picks another one than Chromium.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const engine = require('playwright')[process.env.BROWSER || 'chromium'];

const FILE = path.join(__dirname, '../../index.html');
const PAGE = 'file://' + FILE;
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

module.exports = { FILE, NONSENSE, DESK, PHONE, visit, solved, settled, answered, setup, start, ask, sound, all };
