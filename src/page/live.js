// The live run: plays the plan day by day on the map, with the numbers that matter while it runs.
APP.live = (() => {
  const { $, S, unit, short, sum, ready } = APP;
  const { escape, number, percent, MONTHS } = CHARTS;
  const SPEEDS = [
    [2, '1×'],
    [7, '3×'],
    [21, '10×'],
  ]; // days per second
  const L = {
    run: null,
    time: 0,
    speed: 7,
    playing: false,
    frame: 0,
    last: 0,
    broken: new Map(),
    again: null,
    seed: 1,
    due: false, // asked for while the plan is being worked out
  };
  const on = () => !!L.run;

  function begin() {
    L.due = !APP.current();
    if (L.due) return;
    if (S.month) APP.dashboard.setMonth(0);
    L.run = SIMULATE.create(S.scenario, S.plan, { seed: L.seed });
    L.time = 0;
    L.broken.clear();
    L.again = null;
    APP.place.look(null);
    document.body.classList.add('is-live');
    $('#liveBar').hidden = false;
    $('#startLive').hidden = true;
    APP.dashboard.open({ title: 'Live run', draw: drawDock });
    renderBar();
    APP.place.renderInspector();
    APP.today.render();
    play(true);
  }
  function stop() {
    L.due = false;
    if (!on()) return;
    play(false);
    L.run = null;
    document.body.classList.remove('is-live');
    $('#liveBar').hidden = true;
    $('#startLive').hidden = false;
    APP.place.map.live(null);
    APP.place.renderInspector();
    APP.today.render();
  }
  function play(yes) {
    L.playing = yes;
    cancelAnimationFrame(L.frame);
    if (yes) {
      if (L.run.day >= L.run.days) return restart();
      L.last = performance.now();
      L.frame = requestAnimationFrame(tick);
    }
    const b = $('#livePlay');
    if (b) b.textContent = yes ? 'Pause' : L.run && L.run.day >= L.run.days ? 'Run again' : 'Play';
  }
  function restart() {
    L.seed++;
    begin();
  }
  function tick(now) {
    if (!on() || !L.playing) return;
    const dt = Math.min(0.1, (now - L.last) / 1000);
    L.last = now;
    L.time += dt * L.speed;
    let more = true;
    let stepped = false;
    while (L.run.day <= L.time && more) {
      more = L.run.step();
      stepped = true;
    }
    draw(stepped);
    if (!more) {
      L.time = L.run.days;
      play(false);
      finish();
      return;
    }
    L.frame = requestAnimationFrame(tick);
  }

  /* ---------------- the map while it runs ---------------- */
  function draw(stepped) {
    const { run } = L;
    const sites = {};
    for (const [id, s] of Object.entries(run.sites)) {
      const stock = Object.values(s.stock);
      const full = sum(stock, k => k.full);
      sites[id] = {
        level: full ? sum(stock, k => k.have) / full : 0,
        behind: !!s.behind,
        down: s.down || run.broken.has(id),
      };
    }
    APP.place.map.live({ trucks: run.trucks, time: L.time, sites, broken: run.broken });
    if (!stepped) return;
    updateBar();
    if (performance.now() - (L.drawn || 0) > 180) {
      L.drawn = performance.now();
      APP.dashboard.render();
      APP.place.liveInspector();
    }
  }
  const date = day => {
    const d = new Date(2025, 0, 1 + Math.min(day, 363));
    return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  };
  function renderBar() {
    const bands = eventBands();
    $('#liveBar').innerHTML = `<button class="btn primary" id="livePlay">Pause</button>
      <div class="seg" role="group" aria-label="Speed">${SPEEDS.map(([v, t]) => `<button data-speed="${v}" aria-pressed="${L.speed === v}">${t}</button>`).join('')}</div>
      <span class="live-date" id="liveDate"></span>
      <div class="live-track" title="The year so far"><i id="liveDone"></i>${bands.map(b => `<u style="left:${(100 * b.from) / L.run.days}%;width:${(100 * (b.to - b.from)) / L.run.days}%" title="${escape(b.label)}"></u>`).join('')}</div>
      <span class="hint">Click a warehouse to take it down</span>
      <button class="btn" id="liveSkip">Skip to the end</button><button class="btn" id="liveStop">Leave</button>`;
    updateBar();
  }
  function updateBar() {
    $('#liveDate').textContent = date(L.run.day);
    $('#liveDone').style.width = (100 * L.run.day) / L.run.days + '%';
  }
  const eventBands = () => {
    const perMonth = L.run.days / 12;
    const planned = S.scenario.events
      .filter(e => e.on && !MODEL.allYear(e))
      .map(e => ({ from: (e.from - 1) * perMonth, to: e.to * perMonth, label: APP.panels.eventName(e) }));
    const taken = [...L.broken.values()]
      .flat()
      .map(b => ({ from: b.from, to: b.to ?? L.run.day, label: `${short(b.id)} down` }));
    return [...planned, ...taken];
  };

  /* ---------------- the dashboard while it runs ---------------- */
  function drawDock(body) {
    const { run } = L;
    if (!run) return;
    const h = run.history;
    const T = run.totals;
    const settled = T.delivered + T.lost;
    const now = h[h.length - 1] || { waiting: 0, stock: 0, trucks: 0 };
    const slow = Object.values(run.sites).filter(s => s.behind || s.down);
    const tiles = [
      [
        'Arrived on the planned day',
        settled ? percent(T.onTime / settled, 1) : '–',
        `${number(T.late)} late, ${number(T.lost)} lost`,
      ],
      [
        'Orders waiting',
        number(now.waiting),
        slow.length
          ? `at ${slow
              .map(s => escape(short(s.id)))
              .slice(0, 3)
              .join(', ')}`
          : now.waiting > 1
            ? 'a few articles are out of stock'
            : 'every warehouse keeps up',
      ],
      ['Stock on hand', number(now.stock), `${escape(unit())}, plan expects ${number(S.plan.stock)}`],
      ['Shipments on the road', number(now.trucks), `${number(T.trips)} sent so far`],
      ['Delivered', number(T.delivered), escape(unit())],
    ];
    if (!body.querySelector('[data-live-chart]'))
      body.innerHTML = `<div class="tiles"></div><div class="charts n3">${[
        ['time', 'On the planned day, by week', 'share of what arrived'],
        ['stock', 'Stock on hand', unit()],
        ['waiting', 'Orders waiting for stock', unit()],
      ]
        .map(
          ([k, t, n]) =>
            `<section class="chart" data-live-chart="${k}"><header><h3>${t}</h3><span class="hint">${escape(n)}</span></header><div class="plot"></div></section>`,
        )
        .join('')}</div>`;
    body.querySelector('.tiles').innerHTML =
      tiles
        .map(
          ([l, v, s]) =>
            `<div class="tile"><span class="label">${l}</span><span class="value">${v}</span><span class="sub">${s}</span></div>`,
        )
        .join('') + (L.again ? `<div class="tile say-tile">${L.again}</div>` : '');
    const chart = k => body.querySelector(`[data-live-chart="${k}"] .plot`);
    const bands = eventBands();
    const rolling = f => h.map((_, i) => f(h.slice(Math.max(0, i - 6), i + 1)));
    const share = rolling(d => {
      const all = sum(d, x => x.onTime + x.late + x.lost);
      return all ? sum(d, x => x.onTime) / all : 1;
    });
    CHARTS.timeline(chart('time'), share, {
      days: run.days,
      low: 0.5,
      high: 1,
      format: v => percent(v),
      label: 'Share on time',
      bands,
    });
    CHARTS.timeline(
      chart('stock'),
      h.map(d => d.stock),
      {
        days: run.days,
        high: Math.max(S.plan.stock * 1.6, ...h.map(d => d.stock)) * 1.05,
        format: v => number(v),
        label: 'Stock',
        bands,
      },
    );
    CHARTS.timeline(
      chart('waiting'),
      h.map(d => d.waiting),
      {
        days: run.days,
        high: Math.max(S.plan.demand / 364, ...h.map(d => d.waiting)) * 1.05,
        format: v => number(v),
        label: 'Orders waiting',
        bands,
      },
    );
  }
  // one year is one roll of the dice: run twenty in the background and say how typical this one was
  function finish() {
    const mine = SIMULATE.result(L.run);
    APP.dashboard.render();
    if (L.broken.size) return;
    const a = APP.ask('simulate', { kind: 'simulate', options: { runs: 20 } });
    const tell = () => {
      if (a.state !== 'done' || !on()) return;
      const r = a.result;
      L.again = `<b>${percent(mine.onTime, 1)} arrived on the planned day.</b> Over 20 different years: ${percent(r.onTime.mean, 1)} on average, between ${percent(r.onTime.low, 1)} and ${percent(r.onTime.high, 1)}. ${r.onTime.mean < 0.93 ? 'More safety stock or a closer warehouse would help.' : 'The stock and spare capacity in the plan are enough.'}`;
      APP.dashboard.render();
    };
    if (a.state === 'done') return tell();
    const wait = name => name === 'simulate' && a.state === 'done' && tell();
    APP.on('answer', wait);
  }

  /* ---------------- taking places down by hand ---------------- */
  function disturb(id) {
    const list = L.broken.get(id) || [];
    const active = list.find(b => b.to == null);
    if (active) active.to = L.run.day;
    else list.push({ id, from: L.run.day, to: null });
    L.broken.set(id, list);
    L.run.disturb(id, !active);
    renderBar();
    if (!L.playing) draw(true);
    else $('#livePlay').textContent = 'Pause';
  }
  function about(n) {
    if (!on()) return null;
    const s = L.run.sites[n.id];
    const u = escape(unit());
    if (n.type === 'W') {
      if (!s) return 'Not part of this plan';
      const rows = Object.entries(s.stock).map(
        ([k, st]) => `${escape(k)}: ${number(st.have)} in stock, ${number(st.coming)} coming`,
      );
      return `${s.down ? '<b>Down</b><br>' : ''}${rows.join('<br>')}<br>${s.owed > 1 ? `${number(s.owed)} ${u} of orders waiting` : 'No orders waiting'}`;
    }
    if (n.type === 'S')
      return L.run.broken.has(n.id)
        ? '<b>Down</b>'
        : `${number(
            sum(
              L.run.trucks.filter(t => t.from === n.id),
              t => t.qty,
            ),
          )} ${u} on the road`;
    const coming = L.run.trucks.filter(t => t.to === n.id);
    return coming.length ? `${number(sum(coming, t => t.qty))} ${u} on the way` : 'Nothing on the way';
  }

  $('#startLive').addEventListener('click', () => APP.questions.ask('daily'));
  $('#liveBar').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.speed) {
      L.speed = +b.dataset.speed;
      for (const x of $('#liveBar').querySelectorAll('[data-speed]')) x.setAttribute('aria-pressed', x === b);
    }
    if (b.id === 'livePlay') play(!L.playing);
    if (b.id === 'liveStop') APP.dashboard.show('answers');
    if (b.id === 'liveSkip') {
      play(false);
      while (L.run.step());
      L.time = L.run.days;
      draw(true);
      play(false);
      finish();
    }
  });
  APP.on('leave', stop); // the dashboard moved on to something else
  APP.on('load', stop);
  // a change to the plan while it runs starts the year again with the new plan
  APP.on('plan', ({ complete }) => {
    if (L.due && APP.current()) return begin();
    if (!ready()) L.due = false;
    if (!on() || !complete) return;
    if (!ready()) return APP.dashboard.show('answers');
    if (!APP.current()) return; // a newer one is on its way
    const { playing, time } = L;
    begin();
    while (L.run.day < time && L.run.step());
    L.time = Math.min(time, L.run.days);
    play(playing);
    draw(true);
  });

  return { on, begin, stop, disturb, about, isBroken: id => on() && L.run.broken.has(id) };
})();
