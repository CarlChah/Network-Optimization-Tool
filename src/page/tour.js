// "Show me around": a short tour that teaches by doing. Each stop points at one part of the page, says what it is for
// and asks for one small action, or shows it when asked to. Whatever is tried on the way is put back.
APP.tour = (() => {
  const { $, S, change, clone, facility, modeOf, ready, short, unit } = APP;
  const { escape, money, number, percent } = CHARTS;
  const { dashboard, panels, place, questions } = APP;

  const box = document.body.appendChild(document.createElement('aside'));
  box.className = 'tour';
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Tour');
  // everything but the parts a stop is about goes darker, and those get a ring
  const [shade, ...rings] = ['tour-shade', 'tour-ring', 'tour-ring'].map(name => {
    const el = document.body.appendChild(document.createElement('div'));
    el.className = name;
    el.hidden = true;
    return el;
  });

  let at = -1; // the stop on screen
  let done = false; // whether its action was carried out
  let settled = true; // whether the plan on screen belongs to the latest change
  let home = null; // the scenario to go back to at the end
  let start = null; // the scenario every stop starts from
  let past = []; // the undo steps from before the tour
  let view = 'strategy';
  let moving = false; // the tour itself is changing the scenario
  let waiting = false;
  let timer = 0;

  const text = x => JSON.stringify(x);
  const changed = () => settled && text(S.scenario) !== text(start);
  const isSite = id => !!id && !!facility(id);
  // the warehouse the tour talks about: the selected one, or else the busiest new one
  const aSite = () => {
    const { sites = {}, open = [] } = S.plan || {};
    if (isSite(S.selected) && sites[S.selected] && sites[S.selected].open) return S.selected;
    const by = open.filter(isSite).sort((a, b) => sites[b].units - sites[a].units);
    const any = S.scenario.net.facilities[0];
    return by.find(id => !sites[id].existing) || by[0] || (any ? any.id : null);
  };
  const told = () => escape(S.told || 'The plan was worked out again.');

  const STOPS = [
    {
      at: '#answer',
      title: 'The answer comes first',
      text: () =>
        `The best plan for this network in one sentence: which warehouses to open and close, and what that saves against today. Everything you change on this page updates it, usually in under a second.`,
    },
    {
      at: '#mapBox',
      title: 'The map is the plan',
      text: () =>
        'Houses are warehouses, and the ring shows how full each one is. Amber lanes bring goods in, blue lanes go out to customers. “Today” and “Best plan” switch between what runs now and what the tool suggests. Drag to move around, scroll to zoom.',
      task: 'Click a warehouse on the map.',
      show: () => place.select(aSite()),
      done: () => isSite(S.selected),
      after() {
        if (!isSite(S.selected)) return 'A click opens its card, with its costs and size. You can change them there.';
        const s = S.plan && S.plan.sites && S.plan.sites[S.selected];
        const name = escape(short(S.selected));
        return s && s.open
          ? `${name} handles ${number(s.units)} ${escape(unit())} a year and is ${percent(s.used)} full. Its costs and size are in the card, and you can change them there. “Why?” shows what the plan would cost without it.`
          : `${name} is not used, because the plan is cheaper without it. Its costs and size are in the card, and you can change them there. “Why not?” shows what would have to change.`;
      },
    },
    {
      at: '#inspector',
      title: 'Overrule it',
      go: () => place.select(aSite()),
      text: () =>
        'You know things the model does not, such as a lease you cannot leave. Keep a warehouse open or close it, and the plan is worked out around your decision.',
      task: () => `Press “Close” for ${escape(short(S.selected || aSite() || 'a warehouse'))}.`,
      show() {
        const id = aSite();
        place.setMode(id, 'closed');
        place.select(id);
      },
      then: '#answer',
      done: () => settled && Object.keys(S.scenario.sites).some(id => modeOf(id) !== 'auto' && !(id in start.sites)),
      after: () => `${told()} Now you know what that decision costs.`,
    },
    {
      at: '#side-questions',
      side: 'questions',
      title: 'Ask what you have to decide',
      text: () =>
        'Is it worth doing, how many warehouses, where the next one goes, own or rent, and does it all hold up in a bad year. The first one is what a boss asks.',
      task: 'Click “Is it worth doing?”',
      show: () => questions.ask('decide'),
      then: '#dock',
      done: () => dashboard.isSpecial(),
      after: () =>
        `The answer is under the map: ${questions.asked() === 'decide' ? 'what to do, what it takes, when it pays back and what each month of waiting costs. The table compares the options' : 'one sentence, and the numbers behind it'}. “Back to the dashboard” closes it.`,
    },
    {
      at: '#side-goals',
      side: 'goals',
      title: 'Say what matters to you',
      text: () =>
        'The cheapest plan is not always the best one. Ask for faster delivery, fewer sites, less carbon or less risk, or let the plan automate and rent.',
      task: 'Move a slider, or pick a style.',
      show: () =>
        change('90% of demand within 2 days', s => Object.assign(s.goals, { fastShare: 90, fastDays: 2 }), {
          panels: true,
        }),
      then: '#answer',
      done: changed,
      after: () => `${told()} The line under the answer always says what your last change did.`,
    },
    {
      at: '#side-events',
      side: 'events',
      title: 'Try a bad year',
      text: () =>
        'New tariffs, a fuel shock, a storm in peak season, a source that stops. One click shows what the best plan would be then, and what it would cost.',
      task: 'Click one of the situations.',
      show: () => panels.situation((panels.SITUATIONS.find(x => /^Fuel/.test(x.name)) || panels.SITUATIONS[0]).name),
      then: '#answer',
      done: changed,
      after: () => `${told()} “Undo” takes any change back.`,
    },
    {
      at: () => (APP.live.on() ? '#mapBox' : '#startLive'),
      title: 'Watch it run',
      text: () =>
        'The plan is made of yearly totals. The live run plays it day by day, with random orders, late trucks and stock that runs out.',
      task: 'Press “Live run”.',
      show: () => questions.ask('daily'),
      done: () => APP.live.on(),
      after: () =>
        'Trucks and orders move on the map, results build up below it. Click a warehouse and take it down to see what breaks.',
    },
    {
      at: '#dock',
      title: 'Only the numbers you need',
      go: () => dashboard.show('strategy'),
      text: () =>
        'The tabs hold cost, service, risk and carbon, all compared with today. “Save plan” keeps a plan to compare the next one with, and “Export plan” presents the decision full screen, or writes an email to the boss, a brief, slides and a business case.',
      task: 'Open “My view”.',
      show: () => dashboard.show('mine'),
      done: () => S.view === 'mine',
      after: () => 'Tick the few numbers and charts you want to follow, and this tab shows just those.',
    },
    {
      at: '#openData',
      title: 'Now your own network',
      text: () =>
        '“Your data” lists what is needed, with an example for every column. Last year’s shipments are enough to start, newer ones later show whether the plan still holds, and the files stay in your browser. For quick changes, type in the bar at the top, such as “demand +20%”. What you tried on this tour has been put back.',
    },
  ];
  const stop = () => STOPS[at];
  const value = x => (typeof x === 'function' ? x() : x);

  /* ---------------- the card and the ring ---------------- */
  function draw() {
    const s = stop();
    const last = at === STOPS.length - 1;
    const held = box.contains(document.activeElement);
    box.innerHTML = `<button class="x" data-tour="end" aria-label="Close the tour">×</button><h2>${s.title}</h2><p>${s.text()}</p>
      ${s.task ? `<p class="try${done ? ' did' : ''}" aria-live="polite">${done ? `<b>✓</b> ${s.after()}` : `<b>Try it</b> ${value(s.task)}`}</p>` : ''}
      <footer><span>${at + 1} of ${STOPS.length}</span>${at ? '<button class="btn small" data-tour="back">Back</button>' : ''}${s.task && !done ? '<button class="btn small" data-tour="show">Show me</button>' : ''}<button class="btn small primary" data-tour="${last ? 'end' : 'next'}">${last ? 'Done' : s.task && !done ? 'Skip' : 'Next'}</button></footer>`;
    if (held) box.querySelector('.primary').focus({ preventScroll: true });
  }
  // the part of the window a piece of the page takes up, with a little room around it
  function frame(selector) {
    const el = selector && $(selector);
    const r = el && !el.hidden && el.getBoundingClientRect();
    if (!r || !r.width) return null;
    const [x0, y0] = [Math.max(3, r.left - 4), Math.max(3, r.top - 4)];
    const [x1, y1] = [Math.min(innerWidth - 3, r.right + 4), Math.min(innerHeight - 3, r.bottom + 4)];
    return y1 > y0 && x1 > x0 ? { el, x0, y0, x1, y1 } : null;
  }
  // keeps the card and the rings next to the parts they are about, wherever those scroll or grow to
  function follow() {
    if (at < 0) return;
    requestAnimationFrame(follow);
    const [W, H] = [innerWidth, innerHeight];
    const frames = [frame(value(stop().at)), frame(done && stop().then)];
    rings.forEach((ring, i) => {
      const f = frames[i];
      ring.hidden = !f;
      if (f)
        Object.assign(ring.style, {
          left: f.x0 + 'px',
          top: f.y0 + 'px',
          width: f.x1 - f.x0 + 'px',
          height: f.y1 - f.y0 + 'px',
        });
    });
    const holes = frames.filter(Boolean).map(f => `M${f.x0} ${f.y0}H${f.x1}V${f.y1}H${f.x0}Z`);
    shade.style.clipPath = `path(evenodd,"M0 0H${W}V${H}H0Z${holes.join('')}")`;
    const f = frames[0];
    const phone = W <= 940;
    const inStage = f && $('.stage').contains(f.el);
    box.style.width = (phone ? W - 24 : inStage ? Math.max(260, $('.side').clientWidth - 18) : 340) + 'px';
    if (!f && !phone) return;
    const [wide, tall] = [box.offsetWidth, box.offsetHeight];
    const top = $('.top').offsetHeight + 10;
    const inside = (v, most) => Math.max(10, Math.min(most, v));
    const [x, y] = phone
      ? [12, H - tall - 12]
      : inStage
        ? [9, Math.max(top, inside((f.y0 + f.y1 - tall) / 2, H - tall - 10))] // over the controls, not needed there
        : $('.side').contains(f.el)
          ? [f.x1 + 14, inside(f.y0 + 40, H - tall - 10)]
          : [inside(f.x1 - wide, W - wide - 10), f.y1 + 12];
    box.style.left = x + 'px';
    box.style.top = y + 'px';
  }
  function look() {
    if (at < 0 || done || !stop().task || !ready()) return;
    if (!stop().done()) return;
    done = true;
    draw();
  }

  /* ---------------- moving along ---------------- */
  function putBack(to) {
    if (text(S.scenario) === text(to)) return;
    moving = true;
    S.past = [...past, clone(to)];
    APP.undo();
    moving = false;
  }
  function goTo(i) {
    putBack(start);
    if (dashboard.isSpecial() || S.view !== view) dashboard.show(view);
    if (i !== 2) place.select(null);
    at = i;
    done = false;
    const s = stop();
    panels.showSide(s.side || 'questions');
    if (s.go) s.go();
    draw();
    const el = $(value(s.at));
    if (innerWidth <= 940 && el) el.scrollIntoView({ block: 'start' });
  }
  function begin() {
    if (at >= 0) return;
    APP.today.finish();
    const { facilities, nodes } = S.scenario.net;
    const bare = !facilities.length || !nodes.some(n => n.type === 'C');
    waiting = bare || !ready();
    if (waiting) {
      home ||= clone(S.scenario);
      // an empty map has nothing to show, so borrow a network for the tour
      if (bare) {
        moving = true;
        APP.load(APP.fresh(SAMPLES.templates.northAmerica()), 'A network to look around in');
        moving = false;
      }
      return;
    }
    home ||= clone(S.scenario);
    start = clone(S.scenario);
    past = S.past.slice();
    view = S.view;
    settled = true;
    place.setTool('move');
    document.body.classList.add('touring');
    box.hidden = shade.hidden = false;
    timer = setInterval(look, 200);
    goTo(0);
    follow();
    box.querySelector('.primary').focus({ preventScroll: true });
  }
  function end() {
    if (at < 0) return;
    at = -1;
    clearInterval(timer);
    box.hidden = shade.hidden = rings[0].hidden = rings[1].hidden = true;
    document.body.classList.remove('touring');
    place.select(null);
    panels.showSide('questions');
    dashboard.show(view);
    putBack(home);
    home = null;
    $('#openTour').focus({ preventScroll: true });
  }

  $('#openTour').addEventListener('click', begin);
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-tour]');
    if (!b) return;
    const what = b.dataset.tour;
    if (what === 'end') end();
    if (what === 'show') stop().show();
    if (what === 'next' || what === 'back') goTo(at + (what === 'next' ? 1 : -1));
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && at >= 0 && !document.querySelector('dialog[open]')) end();
  });
  APP.on('scenario', () => (settled = false));
  APP.on('plan', ({ quick }) => {
    settled = !quick;
    if (waiting && ready()) begin();
    else if (at >= 0 && done && settled && ready()) draw();
  });
  // another network was opened on the way: that is the one to keep
  APP.on('load', () => {
    if (moving || at < 0) return;
    home = clone(S.scenario);
    start = clone(S.scenario);
    past = S.past.slice();
  });
  return { begin, end, on: () => at >= 0 };
})();
