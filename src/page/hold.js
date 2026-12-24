// "Does the plan still hold?": an earlier plan against newer numbers, what changed in between, and how far volume and
// freight prices may move until it is time to look again.
APP.hold = (() => {
  const { $, S, change, net, unit, short, ready } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { count } = APP.dashboard;
  let base = null; // id of the plan to hold against; null: the latest one made with other numbers
  let last = '';
  const FREIGHT = 'Freight prices';

  const numbers = n => JSON.stringify([n.demand, n.modes, n.facilities.map(f => [f.id, +f.existing || 0])]);
  // plans of this network: at least half of their sites are still on the map
  const here = s => s.summary.open.filter(id => APP.facility(id)).length * 2 >= s.summary.open.length;
  function earlier() {
    const list = S.saved.filter(here);
    if (base !== null) return list.find(s => s.id === base) || null;
    const now = numbers(net());
    return [...list].reverse().find(s => numbers(s.scenario.net) !== now) || null;
  }
  // the plan on screen, saved so that it can be held against later numbers; one that is saved already is used again
  function remember() {
    const now = JSON.stringify(S.scenario);
    const same = S.saved.find(s => JSON.stringify(s.scenario) === now);
    if (same) return same.id;
    const day = new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    return APP.dashboard.savePlan(`Plan of ${day}`).id;
  }
  // newer numbers for the network on screen, and straight on to what they change
  function bring(fresh, what) {
    base = ready() ? remember() : '';
    change(what, s => (s.net = fresh), { panels: true });
    APP.place.map.fit();
    APP.questions.ask('hold');
  }
  const nextYear = () => bring(UPDATE.drift(net(), ANALYSIS.random(S.saved.length + 5).uniform), 'A made-up next year');

  /* ---------------- the answer in words ---------------- */
  const names = ids => escape(APP.list(ids));
  const by = v => `${number(Math.abs(v))}%`;
  // what another plan does that this one does not; sites that run today are kept or closed, the others opened or not
  function moves(opens, closes, s = 's') {
    const runs = id => +(APP.facility(id) || {}).existing;
    const said = [
      [`open${s}`, opens.filter(id => !runs(id))],
      [`keep${s}`, opens.filter(runs)],
      [`close${s}`, closes.filter(runs)],
      [s ? 'does without' : 'do without', closes.filter(id => !runs(id))],
    ]
      .filter(([, ids]) => ids.length)
      .map(([verb, ids]) => `${verb} ${names(ids)}`);
    return said.length > 1 ? `${said.slice(0, -1).join(', ')} and ${said[said.length - 1]}` : said.join('');
  }
  function volume(a, b) {
    const v = b / a - 1;
    return Math.abs(v) < 0.005 ? 'the same volume' : `${percent(Math.abs(v))} ${v > 0 ? 'more' : 'less'} volume`;
  }
  function verdict(r, b) {
    const { then, now } = r;
    if (!then) return '';
    const sites = `the sites of “${escape(b.name)}”`;
    const opens = now.open.filter(id => !b.summary.open.includes(id));
    const closes = b.summary.open.filter(id => !now.open.includes(id));
    const better = moves(opens, closes);
    const lead = `With ${volume(then.demand, now.served + now.unmet)}`;
    const gain = then.extra > 1e3 ? `, and saves ${money(then.extra)} a year` : '';
    if (!then.stay || (!then.holds && then.stay.unmet > now.unmet + 1))
      return `<b>No, its sites are too full now.</b> ${lead}, ${then.stay ? `${number(then.stay.unmet - now.unmet)} ${escape(unit())} a year would not be delivered from ${sites}` : `${sites} cannot do the job`}. The best plan now ${better || 'runs them in another way'}.`;
    if (!then.holds)
      return `<b>No, it is time to change it.</b> ${lead}, keeping ${sites} costs ${money(then.extra)} a year more than the best plan now${better ? `, which ${better}` : ''}.`;
    return `<b>Yes, the plan still holds.</b> ${lead}, ${sites} are still ${better && gain ? `within ${number(r.enough)}% of the best. Another plan ${better}${gain}: too little to act on yet` : 'the best ones'}.`;
  }
  // rows of the watch list: [when, what then]
  function triggers(r) {
    const out = [];
    for (const row of r.rows)
      for (const k of ['high', 'low']) {
        const t = row[k].then;
        if (!t) continue;
        const what = row.label === FREIGHT ? 'Freight prices' : 'Volume';
        const then = moves(t.opens, t.closes, '');
        out.push([
          `${what} ${k === 'high' ? 'up' : 'down'} ${by(t.to)}`,
          `${then ? then[0].toUpperCase() + then.slice(1) : 'Look at it again'}${t.full ? ', the sites are full' : t.saves > 1e3 ? `, saves ${money(t.saves)} a year` : ''}`,
        ]);
      }
    return out;
  }
  function watch(r) {
    const at = (label, k) => (r.rows.find(x => x.label === label) || {})[k];
    const say = (what, high, low) => {
      const [h, l] = [high && high.then, low && low.then];
      if (h && l) return `${what} is up ${by(h.to)} or down ${by(l.to)}`;
      return h ? `${what} is up ${by(h.to)}` : l ? `${what} is down ${by(l.to)}` : '';
    };
    const vol = say('volume', at('Demand', 'high'), at('Demand', 'low'));
    const fr = say('freight', at(FREIGHT, 'high'), at(FREIGHT, 'low'));
    if (!vol && !fr)
      return 'Volume and freight prices may each move by 50%, up or down, before other sites are worth it.';
    return `Look at ${r.then && !r.then.holds ? 'the plan now on screen' : 'it'} again when ${[vol, fr].filter(Boolean).join(', or when ')}.`;
  }

  /* ---------------- what changed ---------------- */
  function changed(r, b) {
    const { then, now } = r;
    const diff = UPDATE.compare(b.scenario.net, net());
    const each = (cost, units) => `$${number(cost / Math.max(1, units), 2)}`;
    const served = b.summary.served || b.summary.demand;
    const line = (name, was, is, note = '') =>
      `<tr><td>${name}</td><td class="num">${was}</td><td class="num">${is}</td><td class="num hint">${note}</td></tr>`;
    const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${percent(Math.abs(v))}`;
    const big = (diff.total[1] || 1) * 0.002;
    const movers = diff.customers.filter(c => c.from && c.to && Math.abs(c.to - c.from) > big);
    const top = (list, n = 3) => list.slice(0, n).map(c => `${escape(short(c.id))} (${signed(c.to / c.from - 1)})`);
    const told = [
      ['Grew most', top(movers.filter(c => c.to > c.from))],
      ['Shrank most', top(movers.filter(c => c.to < c.from))],
      ['New', diff.added.slice(0, 4).map(id => escape(short(id)))],
      ['Gone', diff.gone.slice(0, 4).map(id => escape(short(id)))],
    ].filter(([, list]) => list.length);
    const planned = new Set(b.summary.open);
    const steps = [
      ...diff.opened.map(id => `${escape(short(id))} opened${planned.has(id) ? ', as planned' : ', which was not planned'}`),
      ...diff.closed.map(id => `${escape(short(id))} closed${planned.has(id) ? ', which was not planned' : ', as planned'}`),
    ]; // prettier-ignore
    const { stay } = then;
    const full = stay && stay.unmet > now.unmet + 1; // what a lost sale costs would drown the comparison
    return `<table><thead><tr><th></th><th class="num">Then</th><th class="num">Now</th><th></th></tr></thead><tbody>
      ${line('Volume a year', number(diff.total[0]), number(diff.total[1]), signed(diff.total[1] / Math.max(1, diff.total[0]) - 1))}
      ${Math.abs(diff.freight - 1) > 0.004 ? line(FREIGHT, '', '', signed(diff.freight - 1)) : ''}
      ${full ? line('Not delivered, same sites', number(b.summary.unmet), number(stay.unmet)) : ''}
      ${stay && !full ? line('Cost a year, same sites', money(then.cost), money(stay.cost), signed(stay.cost / then.cost - 1)) : ''}
      ${stay && !full ? line(`Cost a ${escape(unit().replace(/s$/, ''))}`, each(then.cost, served), each(stay.cost, stay.served)) : ''}
      ${line('Cost a year, best plan now', '', money(now.cost))}</tbody></table>
      ${told.length || steps.length ? `<p class="hint">${[...told.map(([k, list]) => `${k}: ${list.join(', ')}`), ...steps].join('. ')}.</p>` : ''}`;
  }

  function draw(body) {
    if (!ready())
      return (body.innerHTML = '<p class="wait">This needs a plan with a source, a site and a customer.</p>');
    const b = earlier();
    const options = b
      ? {
          before: {
            sites: b.summary.open,
            cost: b.summary.cost,
            demand: b.summary.demand,
            scenario: { net: b.scenario.net, goals: b.scenario.goals, events: b.scenario.events },
          },
        }
      : {};
    const a = APP.ask('hold', { kind: 'hold', options }, { again: last !== (b ? b.id : '') });
    last = b ? b.id : '';
    const r = a.result;
    const list = S.saved.filter(here);
    const knobs = `<div class="knobs">${
      list.length
        ? `<label>Hold against <select data-hold-base><option value="">no earlier plan</option>${list
            .map(s => `<option value="${escape(s.id)}"${b && s.id === b.id ? ' selected' : ''}>${escape(s.name)}</option>`)
            .join('')}</select></label>`
        : ''
    }<button class="btn small${b ? '' : ' primary'}" data-hold="newer">Load newer shipments</button><button class="btn small" data-hold="next" title="Keeps this plan and gives you a next year with other volumes, to see how this works">Try a made-up next year</button></div>`; // prettier-ignore
    if (!r || (b && !r.then))
      return (body.innerHTML =
        a.state === 'error'
          ? `<p class="wait">This one stopped: ${escape(a.error)}</p>`
          : `<p class="say"><b>${b ? `Holding “${escape(b.name)}” against the numbers of now…` : 'Moving volume and freight prices until the plan changes…'}</b></p>${knobs}`);
    const done = a.state === 'done';
    const all = triggers(r);
    body.innerHTML = `<p class="say">${b ? verdict(r, b) : '<b>This is what to keep an eye on.</b>'} ${done ? watch(r) : 'Finding out when to look again…'}</p>${knobs}
      <div class="finding right"><div class="plot stack"><h3>How far things may move before other sites are better</h3><div class="plot"></div></div>
      <div class="facts">${b ? changed(r, b) : ''}
      ${all.length ? `<table class="limits"><thead><tr><th>When</th><th>Then the best plan is to</th></tr></thead><tbody>${all.map(([when, what]) => `<tr><td>${when}</td><td>${what}</td></tr>`).join('')}</tbody></table>` : ''}
      <p class="hint">“Better” means that other sites would save at least ${number(r.enough)}% a year, one-off costs included, or that these cannot serve everybody. Steps of 5 to 10%, up to 50%. ${b ? '' : 'Every quarter, load the newest shipments here to see whether the plan still holds.'}</p></div></div>`;
    if (r.rows.length)
      CHARTS.holds(
        body.querySelector('.plot .plot'),
        r.rows.map(row => ({
          label: row.label === FREIGHT ? FREIGHT : 'Volume',
          low: row.low.until,
          high: row.high.until,
          ends: [!!row.low.then, !!row.high.then],
        })),
      );
  }

  $('#dock').addEventListener('change', e => {
    if (e.target.dataset.holdBase === undefined) return;
    base = e.target.value;
    APP.dashboard.render();
  });
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('[data-hold]');
    if (!b) return;
    if (b.dataset.hold === 'newer') APP.data.open({ newer: true });
    else nextYear();
  });
  APP.on('load', () => (base = null));
  return { draw, bring };
})();
