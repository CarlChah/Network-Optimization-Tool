// Today's network next to the best plan: a switch on the map, and the opening of a new network. While the best plan is
// worked out the map shows what runs today, and then turns it into the best plan while the cost counts along.
APP.today = (() => {
  const { $, S, ready, place } = APP;
  const { money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const STAY = 1700; // ms that today's network is on the map, at least
  const CHANGE = 1300; // ms in which it becomes the best plan
  const READ = 2600; // ms the result stays in the middle of the map
  let act = ''; // the opening: 'wait' for today's network, 'today' is on the map, 'best' takes over
  let shown = null; // the network of the second act
  let since = 0;
  let timer = 0;
  let frame = 0;
  let hurry = false;

  const known = () => !!(ready() && !S.behind && S.today && S.today.lanes && S.today.open.length);
  const words = (name, p, cost = p.cost) =>
    `<span><b>${name}</b> ${count(p.open.length, 'site')}, <b class="count">${money(cost)}</b> a year, ` +
    `${percent(p.fast)} within ${+S.scenario.goals.fastDays} days</span>`;

  function render() {
    const at = place.lookingAt();
    const now = act ? act : at === S.today ? 'today' : at ? '' : 'best';
    $('#between').hidden = !known() || APP.live.on();
    $('#showToday').setAttribute('aria-pressed', now === 'today');
    $('#showBest').setAttribute('aria-pressed', now === 'best');
  }
  function show(today) {
    if (today && !known()) return;
    if (today) return place.look(S.today, words('Today', S.today), { back: false });
    APP.emit('look', null);
    place.look(null);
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
  function showToday(plan) {
    act = 'today';
    shown = plan;
    since = performance.now();
    document.body.classList.add('is-opening');
    place.hold({ plan }, true);
    place.note(words('Today', plan));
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

  $('#showToday').addEventListener('click', () => show(true));
  $('#showBest').addEventListener('click', () => show(false));
  // whoever starts working does not have to wait for the end, only for the plan
  const skip = () => (ready() ? finish() : (hurry = true));
  for (const e of ['pointerdown', 'keydown', 'wheel']) addEventListener(e, skip, { capture: true, passive: true });

  APP.on('first', plan => {
    if (act === 'wait' && plan.lanes && plan.open.length) showToday(plan);
  });
  APP.on('plan', ({ complete, draft }) => {
    if (act === 'best') finish();
    clearTimeout(timer);
    if (act && (complete || draft || !ready())) {
      const changes = known() && Math.abs(S.today.cost - S.plan.cost) > S.plan.cost * 1e-3;
      if (!changes || hurry) finish();
      else {
        if (act === 'wait') showToday(S.today);
        timer = setTimeout(change, Math.max(0, STAY - (performance.now() - since)));
      }
    }
    render();
  });
  APP.on('looking', render);
  APP.on('load', render);
  return { open, finish, render };
})();
