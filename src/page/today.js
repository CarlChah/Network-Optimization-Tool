// Today's network, the plan before the last change and the best plan: a switch on the map, and the opening of a new network. While the best plan is
// worked out the map shows what runs today, and then turns it into the best plan while the cost counts along.
APP.today = (() => {
  const { $, S, ready, place } = APP;
  const { money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const STAY = 1700; // ms that today's network is on the map, at least
  const CHANGE = 1300; // ms in which it becomes the best plan
  const READ = 2600; // ms the result stays in the middle of the map
  let stay = STAY;
  let act = ''; // the opening: 'wait' for today's network, 'today' is on the map, 'best' takes over
  let shown = null; // the network of the second act
  let since = 0;
  let timer = 0;
  let frame = 0;
  let hurry = false;

  const known = () => !!(ready() && !S.behind && S.today && S.today.lanes && S.today.open.length);
  const words = (name, p, cost = p.cost) =>
    `<span><b>${name}</b> ${count(p.open.length, 'warehouse')}, <b class="count">${money(cost)}</b> a year, ` +
    `${percent(p.fast)} within ${count(+S.scenario.goals.fastDays, 'day')}</span>`;

  function render() {
    const at = place.lookingAt();
    const old = before();
    const now = act ? act : !at ? 'best' : at === S.today ? 'today' : at === old ? 'before' : '';
    $('#between').hidden = !(known() || old) || APP.live.on();
    $('#showToday').hidden = !known();
    $('#showBefore').hidden = !old;
    $('#showToday').setAttribute('aria-pressed', now === 'today');
    $('#showBefore').setAttribute('aria-pressed', now === 'before');
    $('#showBest').setAttribute('aria-pressed', now === 'best');
  }
  // the plan that the last change replaced
  const before = () =>
    ready() && S.was && S.was.plan && S.was.plan !== S.plan && S.was.plan.lanes ? S.was.plan : null;
  function show(what) {
    if (what === 'today' && known()) return place.look(S.today, words('Today', S.today), { back: false, slow: true });
    if (what === 'before' && before()) return place.look(before(), words('Before your change', before()), { back: false, slow: true }); // prettier-ignore
    if (what !== 'best') return;
    APP.emit('look', null);
    place.look(null, '', { slow: true });
  }

  /* ---------------- the opening ---------------- */
  // call it right before a network is loaded
  function open() {
    finish();
    if (calm.matches) return;
    act = 'wait';
    hurry = false;
    place.hold({ plan: null });
  }
  function showToday(plan, trouble) {
    act = 'today';
    shown = plan;
    since = performance.now();
    document.body.classList.add('is-opening');
    place.hold({ plan }, true);
    const why = APP.decision.trouble({ trouble, today: plan });
    stay = why ? 1.9 * STAY : STAY; // more to read
    place.note(words('Today', plan) + (why ? `<span class="why">${CHARTS.escape(why)}</span>` : ''));
  }
  function change() {
    act = 'best';
    render();
    place.hold({ plan: S.plan }, true);
    const from = shown.cost;
    const began = performance.now();
    const tick = now => {
      const t = Math.min(1, Math.max(0, (now - began) / CHANGE));
      place.note(words('Best plan', S.plan, S.plan.cost + (from - S.plan.cost) * (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(tick);
      else timer = setTimeout(finish, READ);
    };
    tick(began);
  }
  // the plan as it is, without the rest of the show
  function finish() {
    if (!act) return;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    act = '';
    document.body.classList.remove('is-opening');
    place.note('');
    place.hold(null);
    render();
  }

  $('#showToday').addEventListener('click', () => show('today'));
  $('#showBefore').addEventListener('click', () => show('before'));
  $('#showBest').addEventListener('click', () => show('best'));
  // whoever starts working does not have to wait for the end, only for the plan
  const skip = () => (ready() ? finish() : (hurry = true));
  for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, skip, { capture: true, passive: true });

  APP.on('first', ({ first: plan, trouble }) => {
    if (act === 'wait' && plan && plan.lanes && plan.open.length) showToday(plan, trouble);
  });
  APP.on('plan', ({ complete, draft }) => {
    if (act === 'best') finish();
    clearTimeout(timer);
    if (act && (complete || draft || !ready())) {
      const changes = known() && Math.abs(S.today.cost - S.plan.cost) > S.plan.cost * 1e-3;
      if (!changes || hurry) finish();
      else {
        if (act === 'wait') showToday(S.today, S.trouble);
        timer = setTimeout(change, Math.max(0, stay - (performance.now() - since)));
      }
    }
    render();
  });
  APP.on('looking', render);
  APP.on('load', render);
  return { open, finish, render, show };
})();
