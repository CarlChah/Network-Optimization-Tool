// "Present it": the decision as a short show for a room. The map fills the screen and walks from today's network through
// every step to the result, one sentence at a time, with the money next to it. Made from the answer to "Is it worth
// the money?", so it tells the story of whatever network is on screen.
APP.present = (() => {
  const { $, S, ready, place, unit, node } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const box = $('#tale');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let scenes = null; // null while the answer is worked out
  let on = false;
  let at = 0;
  let playing = true;
  let timer = 0;
  let frame = 0;
  let last = {}; // the figures on screen, to count on from
  let from = null; // what had the focus

  /* ---------------- the scenes ---------------- */
  // each one: { eyebrow, title, text, plan, look: places to move the map to, figures: { cost, fast, cash } or draw(el) }
  function story() {
    const { result: r } = APP.decision.ask();
    return r && r.rows ? change(r) : fresh();
  }
  const capital = s => s && s[0].toUpperCase() + s.slice(1);
  const inTime = () => `within ${count(+S.scenario.goals.fastDays, 'day')}`;
  function change(r) {
    const D = APP.decision;
    const p = D.best(r);
    const { years, growth, inflation, lead, overlap } = r.options;
    const { today } = S;
    const out = [];
    const name = APP.net().name || 'My network';
    out.push({
      eyebrow: `${name}, today`,
      title: `${count(today.open.length, 'warehouse')} for ${count(Object.keys(today.customers).length, 'customer')}`,
      text: `${number(today.demand)} ${unit()} a year. ${D.trouble(r)}`,
      plan: today,
      figures: { cost: today.cost, fast: today.fast },
    });
    const end = r.stay[r.stay.length - 1];
    const full = r.stay.find(y => y.over > 0.002);
    const dry = r.stay.find(y => y.unmet > 0.002);
    const why = [growth > 0 && `orders growing ${growth}%`, inflation > 0 && `prices rising ${inflation}%`].filter(Boolean); // prettier-ignore
    if (end.cost > r.stay[0].cost)
      out.push({
        eyebrow: 'If nothing changes',
        title: `${money(end.cost)} a year by year ${years}`,
        text: `${why.length ? `With ${why.join(' and ')} a year. ` : ''}${full ? `Today’s warehouses are full from year ${full.year}, and the rest goes through rented space next door. ` : ''}${dry ? `From year ${dry.year} the sources run short.` : ''}`,
        plan: today,
        figures: { cost: end.cost, fast: end.fast },
      });
    const buy = D.switched(r.trouble);
    if (buy)
      out.push({
        eyebrow: 'First, the buying',
        title: `${money(buy.saves)} a year from switching suppliers`,
        text: `${capital(buy.how)}. That is what it saves against paying the tariff.`,
        plan: today,
        figures: { cost: today.cost, fast: today.fast },
      });
    const quick = APP.inplace.summary();
    if (quick)
      out.push({
        eyebrow: buy ? 'Then, without moving a warehouse' : 'First, without moving a warehouse',
        title: `${money(quick.won)} a year from running these better`,
        text: `${capital(quick.how)}.`,
        plan: today,
        figures: { cost: today.cost - quick.won, fast: today.fast },
      });
    for (const s of p.steps) {
      if (!s.moves.length) continue;
      const plan = r.way[s.year - 1];
      const begin = (s.year - 1) * 12;
      const comes = s.moves.filter(m => m[0] !== 'close').map(m => m[1]);
      const goes = s.moves.filter(m => m[0] === 'close').map(m => m[1]);
      const before = [...p.steps].reverse().find(x => x.year < s.year && x.moves.length);
      const old = before ? r.way[before.year - 1] : today;
      const served = Object.entries(plan.customers).filter(([, c]) => comes.includes(c.from[0]));
      const left = Object.entries(old.customers).filter(([, c]) => goes.includes(c.from[0]));
      const cash = p.cash[Math.min(p.cash.length - 1, s.year * 12)];
      out.push({
        eyebrow: `Year ${s.year}, from ${D.month(begin)}`,
        title: capital(D.verbs(s.moves)),
        text: [
          s.cost > 0 && `${money(s.cost)} once.`,
          served.length && `${count(served.length, 'customer')} ${served.length === 1 ? 'is' : 'are'} served from there from ${D.month(begin + lead)}.`, // prettier-ignore
          goes.length &&
            `${APP.list(goes)} close${goes.length === 1 ? 's' : ''} in ${D.month(begin + Math.min(12, lead + overlap))}.`,
        ]
          .filter(Boolean)
          .join(' '),
        plan,
        pulse: [...comes, ...goes],
        look: [...comes, ...goes, ...[...served, ...left].map(([id]) => id)],
        figures: { cost: s.run, fast: plan.fast, cash },
      });
    }
    if (p.id === 'stay') {
      const [bold, rest] = D.verdict(r);
      out.push({ eyebrow: 'New warehouses', title: bold.replace(/\.$/, ''), text: rest, plan: today, figures: { cost: today.cost, fast: today.fast } }); // prettier-ignore
    } else
      out.push({
        eyebrow: `After ${years} years, in today’s money`,
        title: p.value >= 0 ? `${money(p.value)} better off` : `It costs ${money(-p.value)} more`,
        text: [
          `${money(p.invest)} spent${p.payback == null ? '' : p.payback ? `, back after ${count(p.payback, 'month')}` : ''}.`, // prettier-ignore
          Math.abs(p.end.fast - end.fast) > 0.005 && `${percent(p.end.fast)} of demand arrives ${inTime()}, against ${percent(end.fast)} if nothing changes.`, // prettier-ignore
          D.alone(r).trim(),
        ]
          .filter(Boolean)
          .join(' '),
        plan: r.way[r.way.length - 1],
        draw: el => CHARTS.cash(el, [{ name: p.value >= 0 ? 'Better off' : 'Against today', values: p.cash, strong: true, back: p.payback }], { start: D.later(0) }), // prettier-ignore
      });
    if (r.wrong && p.value > 0) {
      const bad = r.wrong.filter(w => w.value < 0);
      const all = r.wrong.find(w => w.id === 'all');
      const single = bad.filter(w => w !== all);
      const names = single.map(w => D.WRONG[w.id][0].toLowerCase());
      out.push({
        eyebrow: 'And if we are wrong?',
        title: !bad.length
          ? `Still worth ${money(all.value)} if everything goes against it`
          : !single.length
            ? 'No single surprise turns it into a loss'
            : `${capital(names.join(' or '))} would turn it into a loss`,
        text: `Four things that could come out worse, one at a time and all together.${bad.includes(all) ? ` All four at once would cost ${money(-all.value)}.` : ''}`,
        plan: r.way[r.way.length - 1],
        draw: el =>
          CHARTS.bars(
            el,
            [{ id: '', value: p.value }, ...r.wrong].map(w => ({
              label: w.id ? D.WRONG[w.id][0] : 'As planned',
              value: Math.abs(w.value),
              text: money(w.value, true),
              color: w.value < 0 ? 'var(--bad)' : '',
            })),
          ),
      });
    }
    out.push(ending(D.next(r).slice(0, 5), p.id === 'stay' ? today : r.way[r.way.length - 1]));
    return out;
  }
  // nothing runs today: only where to start
  function fresh() {
    const p = S.plan;
    return [
      {
        eyebrow: APP.net().name || 'My network',
        title: `${count(Object.keys(p.customers).length, 'customer')}, and no warehouse yet`,
        text: `${number(p.demand)} ${unit()} a year.`,
        plan: null,
        figures: {},
      },
      {
        eyebrow: 'The best network',
        title: `Open ${APP.list(p.open)}`,
        text: `${percent(p.fast)} of demand arrives ${inTime()}.`,
        plan: p,
        figures: { cost: p.cost, fast: p.fast },
      },
      ending([['Now', 'Ask for quotes', `for space in ${APP.list(p.open)}`]], p),
    ];
  }
  const ending = (steps, plan) => ({
    eyebrow: 'What happens next',
    title: capital(steps[0][1]),
    text: capital(steps[0][2]) + (/[.!]$/.test(steps[0][2]) ? '' : '.'),
    plan,
    draw: el =>
      (el.innerHTML = `<ol class="agenda">${steps.map(([when, what]) => `<li><span>${escape(when)}</span><b>${escape(what)}</b></li>`).join('')}</ol>`),
  });

  /* ---------------- on screen ---------------- */
  const FIGURES = {
    cost: [v => money(v), () => 'a year'],
    fast: [v => percent(v), () => inTime()],
    cash: [
      v => money(Math.abs(v)),
      v => (v >= 0 ? 'ahead at the end of the year' : 'still out at the end of the year'),
    ],
  };
  function render() {
    const s = scenes && scenes[at];
    if (!s) {
      const a = APP.decision.ask();
      box.innerHTML = `<div class="tale-text"><p class="eyebrow">One moment</p><h2>Working out the story…</h2><p>Every option is played through the coming years${a.progress ? `: ${percent(a.progress)}` : ''}.</p></div><div class="tale-keys"><button class="btn" data-tale="leave">Leave</button></div>`;
      return;
    }
    clearTimeout(timer);
    const wait = 4200 + 48 * (s.title.length + s.text.length); // ms: long enough to read it aloud
    const more = at < scenes.length - 1;
    const go = playing && more;
    box.innerHTML = `<div class="tale-bar" aria-hidden="true">${scenes.map((_, i) => `<i class="${i < at ? 'past' : i === at ? (go ? 'now' : 'past') : ''}"></i>`).join('')}</div>
      <div class="tale-text"><p class="eyebrow">${escape(s.eyebrow)}</p><h2>${escape(s.title)}</h2><p>${escape(s.text.trim())}</p></div>
      <div class="tale-side">${
        s.draw
          ? '<div class="plot"></div>'
          : `<dl>${Object.entries(s.figures)
              .map(
                ([k, v]) =>
                  `<div class="${k === 'cash' && v < 0 ? 'out' : ''}"><dt data-figure="${k}">${FIGURES[k][0](v)}</dt><dd>${FIGURES[k][1](v)}</dd></div>`,
              )
              .join('')}</dl>`
      }</div>
      <div class="tale-keys"><button class="btn" data-tale="back"${at ? '' : ' disabled'} aria-label="Back">‹</button><button class="btn" data-tale="play">${!more ? 'Again' : playing ? 'Pause' : 'Play'}</button><button class="btn" data-tale="next"${more ? '' : ' disabled'} aria-label="Next">›</button><span class="hint">${at + 1} of ${scenes.length}<span class="by-key">, arrow keys work too</span></span><button class="btn" data-tale="leave">Leave</button></div>`;
    box.style.setProperty('--wait', wait + 'ms');
    if (s.draw) s.draw(box.querySelector('.plot'));
    else roll(s.figures);
    place.hold({ plan: s.plan }, true);
    place.map.pulse(s.pulse);
    place.map.move(s.look && s.look.map(node).filter(Boolean), calm.matches ? 0 : 1100);
    if (go) timer = setTimeout(() => step(1), wait);
  }
  // the numbers count from the last scene to this one
  function roll(goal) {
    cancelAnimationFrame(frame);
    const start = { ...last };
    last = { ...last, ...goal };
    if (calm.matches) return;
    const began = performance.now();
    const tick = now => {
      const t = Math.min(1, Math.max(0, (now - began) / 1100));
      for (const [k, v] of Object.entries(goal)) {
        const el = box.querySelector(`[data-figure="${k}"]`);
        if (el) el.textContent = FIGURES[k][0](t < 1 ? v + ((start[k] ?? 0) - v) * (1 - t) ** 3 : v);
      }
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    tick(began);
  }
  function step(by) {
    if (!scenes) return;
    at = Math.max(0, Math.min(scenes.length - 1, at + by));
    render();
  }
  const settled = a => a && a.state !== 'busy';
  // the answer comes in parts; the show starts when all of it is there
  function prepare() {
    if (!on || scenes || !ready() || S.behind) return;
    const known = settled(APP.decision.ask());
    if (!(APP.inplace.can() ? settled(APP.inplace.ask()) && known : known)) return render();
    scenes = story();
    at = 0;
    last = {};
    render();
  }
  function open() {
    if (on || !ready()) return;
    on = true;
    from = document.activeElement;
    [scenes, playing] = [null, !calm.matches];
    APP.live.stop();
    place.select(null);
    document.body.classList.add('is-telling');
    box.hidden = false;
    place.hold({ plan: S.today && S.today.lanes ? S.today : S.plan });
    render();
    prepare();
    box.focus();
  }
  function leave() {
    if (!on) return;
    on = false;
    scenes = null;
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    document.body.classList.remove('is-telling');
    box.hidden = true;
    box.innerHTML = '';
    place.hold(null);
    place.map.pulse(null);
    place.map.move(null, 0);
    if (from && from.isConnected) from.focus();
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-tale]');
    if (!b) return;
    const what = b.dataset.tale;
    if (what === 'leave') return leave();
    if (what === 'play') {
      const again = scenes && at === scenes.length - 1;
      playing = again || !playing;
      if (again) [at, last] = [0, {}];
      render();
    } else {
      playing = false; // whoever clicks has the pace in hand
      step(what === 'next' ? 1 : -1);
    }
    const same = box.querySelector(`[data-tale="${what}"]:not(:disabled)`);
    (same || box).focus();
  });
  // before the page's own keys; a clicker for slides sends PageUp and PageDown
  addEventListener(
    'keydown',
    e => {
      if (!on) return;
      e.stopPropagation(); // the page behind it is not listening
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const by = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[e.key];
      if (e.key === 'Escape') leave();
      else if (by) {
        playing = false;
        step(by);
      } else if (e.key === ' ' && !e.target.closest('[data-tale]')) box.querySelector('[data-tale=play]')?.click();
      else return;
      e.preventDefault();
    },
    true,
  );
  for (const event of ['answer', 'plan']) APP.on(event, prepare);
  APP.on('load', leave);
  return { open, leave, on: () => on };
})();
