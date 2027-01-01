// What is under the map: the answers to the questions of the setup, charts for one kind of decision at a time, saved
// plans, and the tables. "My view" lets the user pick their own charts. One answer on its own ("special") takes the
// space next to the map instead, so that what is under the map stays as it was.
APP.dashboard = (() => {
  const { $, S, change, net, goals, facility, ofType, demandOf, modeOf, unit, short, sum, ready, shown, reference } =
    APP;
  const { escape, number, money, percent, MONTHS, price } = CHARTS;
  const place = APP.place;
  const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

  /* ---------------- the numbers ---------------- */
  const vs = (now, then, name, lowIsGood, text) =>
    Math.abs(now - then) <= Math.abs(then) * 1e-6
      ? `same as ${escape(name)}`
      : `<span class="${now < then === lowIsGood ? 'better' : 'worse'}">${text}</span> vs ${escape(name)}`;
  const signed = (v, digits = 0) => (v > 0 ? '+' : v < 0 ? '−' : '') + number(Math.abs(v), digits);
  const term = (p, ...labels) =>
    sum(
      p.terms.filter(t => labels.includes(t.label)),
      t => t.cost,
    );
  const perUnit = (p, v) => price(v / Math.max(1, p.served), v / Math.max(1, p.served) < 100 ? 2 : 0);
  // one-off money the plan needs: opening, extending and closing
  function investment(p) {
    let cost = 0;
    for (const [id, s] of Object.entries(p.sites)) {
      const f = facility(id);
      if (!f) continue;
      const size = MODEL.sizesOf(net(), f, { ...MODEL.GOALS, ...goals() }).find(x => x.name === s.size);
      if (s.open && !s.existing) cost += size ? size.open : +f.open_cost || 0;
      if (s.open && s.existing && size && size.name !== 'as listed') cost += size.open;
      if (s.open && s.existing && s.way === 'contract') cost += +f.close_cost || 0;
      if (!s.open && s.existing && !s.offline) cost += +f.close_cost || 0;
    }
    return cost;
  }
  // how long the yearly saving against today takes to earn the investment back, or null if it does not. It starts when
  // the sites are ready.
  function payback(p) {
    const cost = investment(p);
    const saved = S.today && S.today.lanes ? running(S.today) - running(p) : 0;
    if (!cost || saved <= 0) return null;
    const months = Math.ceil((12 * cost) / saved + S.scenario.longTerm.lead);
    return months <= 24 ? count(months, 'month') : `${number(months / 12, 1)} years`;
  }
  const running = p => p.cost - term(p, 'Opening and closing');
  // id: [name, function of (plan, reference) -> [value, note]]
  const NUMBERS = {
    cost: [
      'Cost a year',
      (p, ref) => [
        money(p.cost),
        ref
          ? vs(p.cost, ref.plan.cost, ref.name, true, money(p.cost - ref.plan.cost, true))
          : p.unmet
            ? 'including lost sales'
            : '',
      ],
    ],
    sites: [
      'Warehouses',
      p => {
        const opens = p.open.filter(id => !p.sites[id].existing).length;
        const closes = Object.values(p.sites).filter(s => s.existing && !s.open).length;
        return [
          `${p.open.length} of ${ofType('W').length}`,
          opens || closes
            ? [opens && `${opens} open`, closes && `${closes} close`].filter(Boolean).join(', ')
            : 'no change from today',
        ];
      },
    ],
    invest: [
      'One-off investment',
      p => {
        const cost = investment(p);
        if (!cost) return ['none', 'nothing opens or closes'];
        const back = payback(p);
        return [money(cost), back ? `pays back in ${back}` : 'does not pay back in cost'];
      },
    ],
    fast: [
      'Demand on time',
      (p, ref) => [
        percent(p.fast),
        `within ${APP.inDays()}${ref && ref.plan.fast != null && Math.abs(p.fast - ref.plan.fast) > 0.005 ? `, ${escape(ref.name)} ${percent(ref.plan.fast)}` : ''}`,
      ],
    ],
    days: [
      'Time to customers',
      (p, ref) => [
        `${number(p.days, 1)} days`,
        ref ? vs(p.days, ref.plan.days, ref.name, true, signed(p.days - ref.plan.days, 1)) : 'on average',
      ],
    ],
    delivered: [
      'Demand delivered',
      p => [percent(p.demand ? p.served / p.demand : 1, p.unmet ? 1 : 0), `${number(p.served)} ${escape(unit())}`],
    ],
    risk: [
      'Risk score',
      () =>
        S.knock
          ? [
              `${S.knock.risk.score}<small> of 100</small>`,
              `most from ${S.knock.risk.parts.reduce((a, b) => (b.value > a.value ? b : a)).label.toLowerCase()}`,
            ]
          : ['…', ''],
    ],
    exposure: [
      'Costliest loss',
      () => {
        const r = S.knock && S.knock.rows[0];
        return r ? [`${money(r.week)}<small> a week</small>`, `if ${escape(short(r.id))} goes down`] : ['…', ''];
      },
    ],
    top: [
      'Largest warehouse',
      p => {
        const [id, s] = Object.entries(p.sites).sort((a, b) => b[1].units - a[1].units)[0] || ['', { units: 0 }];
        return [
          percent(p.topShare),
          `of demand runs through ${escape(short(id))}${s.used ? `, ${percent(s.used)} full` : ''}`,
        ];
      },
    ],
    used: [
      'Capacity used',
      p => {
        const open = p.open.map(id => p.sites[id]);
        return [
          percent(
            sum(open, s => s.load) /
              Math.max(
                1,
                sum(open, s => s.capacity),
              ),
          ),
          'across the open warehouses',
        ];
      },
    ],
    each: [
      'Cost per unit',
      (p, ref) => [
        perUnit(p, p.cost),
        ref
          ? vs(
              p.cost / p.served,
              ref.plan.cost / ref.plan.served,
              ref.name,
              true,
              signed(p.cost / p.served - ref.plan.cost / ref.plan.served, 2),
            )
          : '',
      ],
    ],
    freight: [
      'Freight',
      p => [
        money(term(p, 'Freight in', 'Freight out')),
        `${percent(term(p, 'Freight in', 'Freight out') / p.cost)} of the cost, ${perUnit(p, term(p, 'Freight in', 'Freight out'))} a unit`,
      ],
    ],
    building: [
      'Warehouses and handling',
      p => [
        money(term(p, 'Warehouse costs', 'Handling', 'Contract space')),
        `${percent(term(p, 'Warehouse costs', 'Handling', 'Contract space') / p.cost)} of the cost`,
      ],
    ],
    duty: [
      'Duties',
      p => [
        money(term(p, 'Duties and border fees')),
        `${percent(term(p, 'Duties and border fees') / p.cost)} of the cost`,
      ],
    ],
    stock: [
      'Stock on hand',
      p => [
        number(p.stock),
        `${escape(unit())}, ${number((p.stock / Math.max(1, p.served)) * (S.month ? 30 : 365), 1)} days of demand`,
      ],
    ],
    co2: [
      'Freight CO₂',
      (p, ref) => [
        `${number(p.co2)}<small> t</small>`,
        ref && ref.plan.co2
          ? vs(p.co2, ref.plan.co2, ref.name, true, signed((p.co2 / ref.plan.co2 - 1) * 100) + '%')
          : place.span(),
      ],
    ],
  };

  // what a plan changes about the sites of today
  function turns(p) {
    const ids = test => Object.keys(p.sites).filter(id => test(p.sites[id]));
    return {
      opens: ids(s => s.open && !s.existing),
      closes: ids(s => !s.open && s.existing && !s.offline),
      hands: ids(s => s.open && s.existing && s.way === 'contract'),
    };
  }

  /* ---------------- the charts ---------------- */
  const moves = p => {
    const rows = Object.entries(p.sites);
    const units = id => `${number(p.sites[id].units)} ${escape(unit())}, ${percent(p.sites[id].used)} full`;
    const line = (tone, what, id, text) =>
      `<li><button class="link" data-pick="${escape(id)}"><em class="${tone}">${what}</em> ${escape(short(id))}</button><span>${text}</span></li>`;
    const opens = rows.filter(([, s]) => s.open && !s.existing).sort((a, b) => b[1].units - a[1].units);
    const closes = rows.filter(([, s]) => !s.open && s.existing && !s.offline);
    const grows = rows.filter(([, s]) => s.open && s.existing && s.size !== 'as listed');
    const first = s => (s.way === 'contract' ? 'Rent' : 'Open');
    const what = s => (s.size === 'as listed' || s.size === 'contract' ? '' : escape(s.size) + ', ');
    const stays = rows
      .filter(([, s]) => s.open && s.existing && s.size === 'as listed')
      .sort((a, b) => b[1].units - a[1].units);
    return [
      ...opens.map(([id, s]) => line('open', first(s), id, what(s) + units(id))),
      ...grows.map(([id, s]) =>
        line('open', { automated: 'Automate', contract: 'Hand over' }[s.way] || 'Extend', id, units(id)),
      ),
      ...closes.map(([id]) => line('close', 'Close', id, `costs ${money(+(facility(id) || {}).close_cost || 0)} once`)),
      ...stays.map(([id]) => line('keep', 'Keep', id, units(id))),
    ].join('');
  };
  function reach(p) {
    const steps = [...APP.daySteps(), Infinity];
    const last = p.lanes.filter(l => l.kind !== 'in');
    const limit = goals().fastDays;
    return steps.map((to, i) => {
      const from = i ? steps[i - 1] : 0;
      const mine = last.filter(l => l.days > from + 1e-9 && l.days <= to + 1e-9);
      const value = sum(mine, l => l.qty) / Math.max(1, p.demand);
      const label = to === Infinity ? `over ${from} days` : i ? `${from} to ${to}` : `up to ${count(to, 'day')}`;
      const to3 = [...new Set(mine.map(l => l.to))];
      return {
        label,
        value,
        faint: from >= limit,
        tip: `<b>${percent(value, 1)}</b> of demand takes ${label.includes('day') ? label : label + ' days'}<br>${count(to3.length, 'customer')}${to3.length ? `: ${to3.slice(0, 5).map(escape).join(', ')}${to3.length > 5 ? '…' : ''}` : ''}`,
      };
    });
  }
  // id: [title, draw(element, plan, reference), note, wide]
  const CHART = {
    curve: [
      'How many warehouses?',
      el => {
        if (!S.points) return wait(el);
        const fine = S.points.filter(p => !p.unmet);
        const points = fine.length > 1 ? fine : S.points;
        if (points.length) CHARTS.curve(el, points, S.plan.open.length, p => APP.panels.setCount(p.n));
        el.classList.toggle('stale', S.stale);
      },
      () => (S.stale ? 'Updating…' : 'Click a point to plan with that many'),
    ],
    moves: ['What to do', (el, p) => (el.innerHTML = `<ul class="moves">${moves(p)}</ul>`), ''],
    money: [
      'Where the money goes',
      (el, p, ref) => {
        const then = label => (ref ? (ref.plan.terms.find(t => t.label === label) || { cost: 0 }).cost : null);
        const rows = p.terms
          .filter(t => Math.abs(t.cost) > 0.5 || then(t.label) > 0.5)
          .map(t => ({
            label: t.label,
            value: t.cost,
            mark: ref ? then(t.label) : null,
            text: money(t.cost),
            note: ref ? money(t.cost - then(t.label), true) : null,
            tip: `<b>${t.label}</b><br>${money(t.cost)}${ref ? `, ${escape(ref.name)} ${money(then(t.label))}` : ''}${t.label.startsWith('Paying more') ? '<br>The extra purchase price of the sources used.<br>The rest of the product cost is the same in every plan.' : ''}`,
          }));
        CHARTS.bars(el, rows);
      },
      ref => (ref ? `Mark and change: ${escape(ref.name)}` : ''),
    ],
    serve: [
      'Most expensive customers to serve',
      (el, p) => {
        const rows = ANALYSIS.costToServe(p);
        const average =
          sum(rows, r => r.cost) /
          Math.max(
            1,
            sum(rows, r => r.qty),
          );
        CHARTS.bars(
          el,
          rows.slice(0, 12).map(r => ({
            label: r.id,
            value: r.each,
            mark: average,
            text: `${price(r.each)}`,
            note: number(r.qty),
            id: r.id,
            tip: `<b>${escape(r.id)}</b><br>${price(r.each)} a unit: ${price(r.delivery / r.qty)} delivery, ${price(r.supply / r.qty)} getting goods to the warehouse, ${price(r.site / r.qty)} warehouse and stock<br>Average: ${price(average)}`,
          })),
          { pick: r => place.select(r.id) },
        );
      },
      () => 'Mark: average. Last column: units a year',
    ],
    reach: [
      'How fast demand is reached',
      (el, p) => CHARTS.columns(el, reach(p)),
      () => `Faint: outside ${APP.inDays()}`,
    ],
    speed: ['What faster delivery costs', el => frontier(el, 'speed'), 'Click a point to aim for it'],
    carbon: ['What lower carbon costs', el => frontier(el, 'carbon'), 'Click a point to aim for it'],
    year: [
      'The year by month',
      el => {
        if (!S.months) return wait(el);
        const bands = S.scenario.events
          .filter(e => e.on && !MODEL.allYear(e))
          .map(e => ({ from: e.from, to: e.to, label: APP.panels.eventName(e) }));
        CHARTS.year(el, S.months, bands, S.month, m => setMonth(m === S.month ? 0 : m));
      },
      () => {
        const bad = (S.months || []).map((m, i) => (m.unmet ? MONTHS[i] : null)).filter(Boolean);
        return bad.length
          ? `Orders missed in ${bad.length > 3 ? bad.length + ' months' : bad.join(', ')}`
          : 'Click a month to see it';
      },
    ],
    knock: [
      'If one of them goes down',
      el => {
        if (!S.knock) return wait(el);
        CHARTS.bars(
          el,
          S.knock.rows.slice(0, 10).map(r => ({
            label: short(r.id),
            value: Math.max(0, r.week),
            text: money(r.week),
            note: r.lost > 0.0005 ? percent(r.lost, r.lost < 0.1 ? 1 : 0) + ' lost' : '',
            id: r.id,
            color: r.type === 'S' ? NetworkMap.COLORS.in : undefined,
            tip: `<b>${escape(r.id)}</b><br>Carries ${percent(r.share)} of demand<br>${money(r.week)} extra for every week it is down${r.lost > 0.0005 ? `<br>${percent(r.lost, 1)} of demand cannot be served without it` : '<br>The others can take over'}`,
          })),
          { pick: r => place.select(r.id) },
        );
      },
      'Extra cost per week',
    ],
    risk: [
      'What makes it fragile',
      el => {
        if (!S.knock) return wait(el);
        CHARTS.bars(
          el,
          S.knock.risk.parts.map(r => ({
            label: r.label,
            value: r.value,
            text: String(r.value),
            tip: `<b>${r.label}</b><br>${r.text}`,
            color: r.value >= 60 ? CHARTS.ORANGE : undefined,
          })),
          { most: 100 },
        );
      },
      '0 is safe, 100 is exposed',
    ],
    futures: ['200 random futures', el => futures(el), '9 in 10 fall in the bar'],
  };
  const wait = (el, text = 'Working…') => (el.innerHTML = `<p class="wait">${text}</p>`);
  function frontier(el, kind) {
    const a = APP.ask('frontier-' + kind, { kind: 'frontier', options: { kind } });
    const raw = a.result;
    if (!raw || raw.length < 2)
      return wait(el, a.state === 'busy' ? 'Working…' : a.error || 'Every plan comes out the same here.');
    const speed = kind === 'speed';
    const reach = raw.map(p => (speed ? p.fast : p.co2));
    const [least, most] = [Math.min(...reach), Math.max(...reach)];
    if (a.state === 'done' && most - least < (speed ? 0.01 : most * 0.01))
      return (el.innerHTML = `<p class="hint">${speed ? `No choice of warehouses changes much here: ${percent(least)} to ${percent(most)} arrives within ${APP.inDays()}.` : `The cheapest network is already about as green as it gets: no other emits more than ${percent(1 - least / most, 1)} less.`}</p>`);
    const points = [...raw]
      .sort((x, y) => (speed ? x.fast - y.fast : x.co2 - y.co2))
      .map(p => ({
        ...p,
        x: speed ? p.fast : p.co2,
        y: p.cost,
        tip: `<b>${speed ? `${percent(p.fast)} within ${APP.inDays()}` : `${number(p.co2)} t of CO₂`}</b><br>${money(p.cost)} a year with ${count(p.n, 'warehouse')}<br>${p.open.map(CHARTS.short).join(', ')}`,
      }));
    const near = points.reduce(
      (a, b, i) => (Math.abs(b.y - S.plan.cost) < Math.abs(points[a].y - S.plan.cost) ? i : a),
      0,
    );
    const current = Math.abs(points[near].y - S.plan.cost) < S.plan.cost * 2e-3 ? near : -1;
    CHARTS.tradeoff(el, points, {
      label: speed ? `Demand delivered within ${APP.inDays()}` : 'Freight CO₂ in tonnes a year',
      format: (v, digits) => (speed ? percent(v, digits) : number(v, digits)),
      current,
      pick: p =>
        change(
          speed
            ? `Aim for ${percent(p.set.fastShare / 100)} on time`
            : `Carbon price ${MONEY.sign()}${p.set.carbonPrice}`,
          s => Object.assign(s.goals, p.set),
          { panels: true },
        ),
    });
  }
  // the networks worth testing: the plan, today, one site fewer and more, and the saved ones
  function contenders() {
    const out = [{ name: 'This plan', keep: MODEL.keep(S.plan) }];
    if (S.today && S.today.lanes) out.push({ name: 'Today', keep: MODEL.keep(S.today), today: true });
    for (const p of S.points || [])
      if (!p.unmet && Math.abs(p.n - S.plan.open.length) === 1)
        out.push({ name: count(p.n, 'warehouse'), keep: p.keep, use: { count: p.n } });
    for (const s of S.saved)
      if (s.summary.keep && Object.keys(s.summary.keep.sites).every(facility))
        out.push({ name: s.name, keep: s.summary.keep, use: { saved: s.id } });
    // and the same goals with more room, which is what usually helps in a bad year
    const spare = Math.min(50, (+goals().spare || 0) + 15);
    return [...out.slice(0, 6), { name: `${spare}% kept free`, goals: { spare }, use: { spare } }];
  }
  function futures(el) {
    const known = APP.answerTo('futures');
    if (!known) {
      el.innerHTML =
        '<p class="wait">Does the plan still win when demand, freight prices and outages turn out differently?</p><button class="btn small" data-futures>Run 200 futures</button>';
      return;
    }
    const rows = known.state === 'done' ? known.result : known.result && known.result.rows;
    if (!rows) return wait(el, known.error || 'Running the futures…');
    CHARTS.ranges(
      el,
      rows.map((r, i) => ({
        name: r.name,
        low: r.low,
        median: r.median,
        high: r.high,
        strong: !i,
        tip: `<b>${escape(r.name)}</b><br>Half of the futures cost less than ${money(r.median)}, 9 in 10 fall between ${money(r.low)} and ${money(r.high)}<br>Cheapest in ${percent(r.wins)} of them<br>${r.misses ? `Misses orders in ${percent(r.misses)} of them` : 'Never misses orders'}`,
      })),
    );
  }
  const runFutures = () => APP.ask('futures', { kind: 'futures', networks: contenders(), options: {} });

  /* ---------------- the views ---------------- */
  const VIEWS = {
    strategy: ['Overview', [], ['moves', 'money', 'curve']],
    cost: ['Cost', ['each', 'freight', 'building', 'duty'], ['money', 'serve']],
    service: ['Service', ['days', 'delivered', 'stock', 'used'], ['reach', 'speed', 'year']],
    risk: ['Risk and carbon', ['risk', 'exposure', 'top', 'co2'], ['knock', 'futures', 'carbon']],
    mine: ['My view', null, null],
  };
  const TABS = { answers: 'Your answers', charts: 'Charts', plans: 'Saved plans', tables: 'Data' };
  let chart = 'strategy'; // the charts looked at last
  const isCharts = () => !!VIEWS[S.view];
  const mine = () => S.mine || { numbers: ['cost', 'sites', 'fast', 'co2'], charts: ['curve', 'reach'] };
  let picking = false;
  let special = null; // a question's answer fills the dashboard while it is open: { title, draw(el) }

  function renderHead() {
    const now = isCharts() ? 'charts' : S.view;
    $('#views').innerHTML = Object.entries(TABS)
      .map(([k, t]) => `<button role="tab" data-view="${k}" aria-selected="${now === k}">${t}</button>`)
      .join('');
    $('#chartViews').innerHTML = Object.entries(VIEWS)
      .map(([k, [t]]) => `<button role="tab" data-view="${k}" aria-selected="${S.view === k}">${t}</button>`)
      .join('');
    $('#dockTitle').innerHTML = special
      ? `<button class="btn small" id="leave">← All answers</button><h2>${escape(special.title)}</h2>`
      : '';
    $('#views').hidden = !!special;
    $('#chartViews').hidden = !!special || now !== 'charts';
    $('#savePlan').hidden = !!special || S.view === 'tables';
    $('#grow').hidden = !!special;
    $('#moreAnswers').hidden = !special || APP.live.on();
    if (special && !$('#moreAnswers').hidden) APP.answers.tabs($('#moreAnswers'));
    const old = $('#compare');
    old.innerHTML = `<option value="today">today</option>${S.saved.map(s => `<option value="${escape(s.id)}">${escape(s.name)}</option>`).join('')}`;
    old.value = S.compare;
    if (!old.value) old.value = S.compare = 'today';
    old.parentElement.hidden = !!special || !isCharts();
  }
  function render() {
    renderHead();
    const body = $('#dockBody');
    $('#dock').dataset.view = special ? 'special' : S.view;
    if (special) return special.draw(body);
    if (S.view === 'answers') return APP.answers.draw(body);
    if (S.view === 'tables') return APP.tables.render(body);
    if (S.view === 'plans') return renderPlans(body);
    const p = shown();
    if (!p) {
      body.innerHTML = `<p class="wait">${S.plan && S.plan.need ? 'The numbers appear once the map has a source, a warehouse and a customer.' : ready() ? '' : S.plan ? '' : 'Working out the best plan…'}</p>`;
      return;
    }
    const [, numbers, charts] =
      S.view === 'mine' ? [0, mine().numbers, mine().charts] : VIEWS[S.view] || VIEWS.strategy;
    if (S.view === 'mine' && picking) return renderPicker(body);
    const ref = S.month ? null : reference();
    const tiles = numbers
      .filter(k => NUMBERS[k])
      .map(k => {
        const [value, note] = NUMBERS[k][1](p, ref);
        return `<div class="tile"><span class="label">${NUMBERS[k][0]}${S.month && ['cost'].includes(k) ? ` in ${MONTHS[S.month - 1]}`.replace('a year', '') : ''}</span><span class="value">${value}</span><span class="sub">${note}</span></div>`;
      });
    body.innerHTML = `<div class="tiles">${tiles.join('')}${S.month ? '<button class="btn small" id="wholeYear">Back to the whole year</button>' : ''}${S.view === 'mine' ? '<button class="btn small" id="pick">Choose what to show</button>' : ''}</div>`;
    addCharts(body, charts);
  }
  function addCharts(body, keys) {
    const ref = S.month ? null : reference();
    const cards = keys
      .filter(k => CHART[k])
      .map(k => {
        const note = CHART[k][2];
        return `<section class="chart" data-chart="${k}"><header><h3>${CHART[k][0]}</h3><span class="hint">${typeof note === 'function' ? note(ref) : note}</span></header><div class="plot"></div></section>`;
      });
    body.insertAdjacentHTML('beforeend', `<div class="charts n${cards.length}">${cards.join('')}</div>`);
    drawCharts();
  }
  function drawCharts(only) {
    const p = shown();
    if (!p) return;
    const ref = S.month ? null : reference();
    for (const el of document.querySelectorAll('#dockBody [data-chart]')) {
      if (only && !only.includes(el.dataset.chart)) continue;
      const [, draw, note] = CHART[el.dataset.chart];
      draw(el.querySelector('.plot'), p, ref);
      if (typeof note === 'function') el.querySelector('.hint').innerHTML = note(ref);
    }
  }
  function renderPicker(body) {
    const { numbers, charts } = mine();
    const box = (group, k, name, on) =>
      `<label class="switch"><input type="checkbox" data-mine="${group}" value="${k}" ${on ? 'checked' : ''}><span>${name}</span></label>`;
    body.innerHTML = `<div class="picker"><div><h3>Numbers, up to 6</h3><div class="options">${Object.entries(NUMBERS)
      .map(([k, n]) => box('numbers', k, n[0], numbers.includes(k)))
      .join('')}</div></div>
      <div><h3>Charts, up to 3</h3><div class="options">${Object.entries(CHART)
        .map(([k, c]) => box('charts', k, c[0], charts.includes(k)))
        .join('')}</div></div>
      <button class="btn primary" id="picked">Done</button></div>`;
  }

  /* ---------------- saved plans side by side ---------------- */
  function renderPlans(body) {
    if (!ready()) return wait(body, 'Save a plan to compare it with the next one.');
    const p = S.plan;
    const all = [
      { id: '', name: 'On screen', s: summary(p) },
      ...(S.today && S.today.lanes ? [{ id: 'today', name: 'Today', s: summary(S.today) }] : []),
      ...S.saved.map(x => ({ id: x.id, name: x.name, s: x.summary })),
    ];
    const low = Math.min(...all.map(a => a.s.cost));
    const rows = all.map(
      ({ id, name, s }) => `<tr${id ? '' : ' class="now"'}>
      <td>${id && id !== 'today' ? `<input type="text" data-name="${escape(id)}" value="${escape(name)}" aria-label="Plan name">` : `<b>${name}</b>`}</td>
      <td class="num">${money(s.cost)}</td><td class="num">${s.cost > low + 1 ? money(s.cost - low, true) : 'lowest'}</td><td class="num">${s.open.length}</td><td class="where">${s.open.map(CHARTS.short).join(', ')}</td>
      <td class="num">${money(s.invest)}</td><td class="num">${percent(s.fast)}</td><td class="num">${number(s.days, 1)}</td><td class="num">${number(s.co2)}</td><td class="num">${s.unmet ? number(s.unmet) : '0'}</td>
      <td class="acts">${id && id !== 'today' ? `<button class="btn small" data-open="${escape(id)}">Open</button> <button class="x" data-drop="${escape(id)}" aria-label="Delete ${escape(name)}">×</button>` : id ? '' : '<button class="btn small" data-save>Save this plan</button>'}</td></tr>`,
    );
    body.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Plan</th><th class="num">Cost a year</th><th class="num">Above the lowest</th><th class="num">Warehouses</th><th>Where</th><th class="num">Investment</th><th class="num">On time</th><th class="num">Days</th><th class="num">CO₂ (t)</th><th class="num">Not delivered</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table></div>
      <p class="hint">Each plan keeps its own network, goals and events. Opening one brings all of it back. “Today” runs only the warehouses you have now.</p>`;
  }
  const summary = p => ({
    cost: p.cost,
    served: p.served,
    days: p.days,
    fast: p.fast,
    co2: p.co2,
    unmet: p.unmet,
    demand: p.demand,
    open: p.open,
    terms: p.terms,
    invest: investment(p),
    keep: MODEL.keep(p),
  });
  function savePlan(given = '') {
    if (!ready()) return null;
    const events = [
      ...new Set(S.scenario.events.filter(e => e.on).map(e => APP.panels.EVENTS[e.kind].name.toLowerCase())),
    ];
    const name = `${S.saved.length + 1}. ${APP.panels.styleName()}${events.length ? ', ' + events.join(', ') : ''}`;
    const plan = {
      id: 'p' + Date.now().toString(36),
      name: given || name,
      scenario: APP.clone(S.scenario),
      summary: summary(S.plan),
    };
    S.saved.push(plan);
    APP.keep();
    if (!given) show('plans');
    return plan;
  }

  /* ---------------- the sentence above the map ---------------- */
  function headline() {
    const el = $('#answer');
    const p = S.plan;
    if (!p) return (el.innerHTML = '<p><b>Working out the best plan…</b></p>');
    if (p.need) {
      const need = CHARTS.listed(p.need);
      return (el.innerHTML = `<p><b>Add ${need} to get a plan.</b> Pick a tool on the map, then click where it goes.</p>`);
    }
    if (!p.lanes)
      return (el.innerHTML = `<p><b>No plan was found${p.error ? `: ${escape(p.error)}` : ' in time'}.</b> Undo the last change, or use fewer candidate warehouses.</p>`);
    const { opens, closes, hands } = turns(p);
    const t = S.today && S.today.lanes && !S.behind ? S.today : null;
    const bound = closes.filter(id => +(facility(id) || {}).lease > 0);
    const act = [
      opens.length && `open ${APP.list(opens)}`,
      hands.length && `hand ${APP.list(hands)} to a provider`,
      closes.length && `close ${APP.list(closes)}`,
    ]
      .filter(Boolean)
      .join(', ');
    const saving = t ? t.cost - p.cost : 0;
    const misses = t && t.unmet && !p.unmet ? `, and stops missing ${percent(t.unmet / t.demand)} of demand` : '';
    const near = Math.abs(saving) < (saving > 0 ? 0.001 : 0.005) * (t ? t.cost : 0); // nobody moves warehouses for that
    const sooner =
      t && +goals().fastShare > 0 && p.fast - t.fast > 0.01
        ? ` For that, ${percent(p.fast)} of demand arrives within ${APP.inDays()} instead of ${percent(t.fast)}.`
        : '';
    const worth = !t
      ? S.today && S.behind
        ? ' <span class="hint">Comparing with today…</span>'
        : ''
      : near
        ? ` That costs about as much as today${misses}.${sooner.replace('For that, ', '')}`
        : saving > 0
          ? ` That saves <em>${money(saving)} a year</em> against today (${percent(saving / t.cost, 1)})${misses}.`
          : ` That costs ${money(-saving)} a year more than today${sooner ? `.${sooner}` : ', because of the goals you set.'}`;
    const what = act ? act[0].toUpperCase() + act.slice(1) : `Keep the ${count(p.open.length, 'warehouse')} you have`;
    const proof = p.draft
      ? 'The best plan so far. Checking whether there is a better one…'
      : p.sharing
        ? `Found in ${number(Math.max(0.1, p.time / 1000), 1)} s, together with the rounds of every warehouse.`
        : p.status === 'optimal'
          ? `Solved to the best plan in ${number(Math.max(0.1, p.time / 1000), 1)} s.`
          : `Best found in ${number(p.time / 1000)} s, at most ${number(p.gap * 100, 1)}% above the best possible.`;
    const option = special && APP.decision.headline();
    el.innerHTML =
      `<p class="main">${option ? option.main : `<b>${escape(what)}.</b>${act ? ` That makes ${count(p.open.length, 'warehouse')}.` : ''}${worth}`}</p>` +
      `<p class="last">${S.trouble && t ? escape(APP.decision.trouble(S)) + ' ' : ''}<span class="hint">${escape(option ? option.hint : proof)}</span></p>` +
      (bound.length && !option
        ? `<p class="note info">The lease of ${escape(APP.list(bound))} still runs${bound.length === 1 ? ` for ${count(+facility(bound[0]).lease, 'year')}` : ''}. “Is it worth the money?” plans the closing around it.</p>`
        : '') +
      shown()
        .notes.map(n => `<p class="note ${n.level}">${escape(n.text)}</p>`)
        .join('');
  }

  /* ---------------- moving around ---------------- */
  // next to the map while there is one answer to look into, under it otherwise
  function room() {
    document.body.classList.toggle('is-detail', !!special);
  }
  function show(view) {
    special = null;
    if (view === 'charts') view = chart;
    if (VIEWS[view]) chart = view;
    S.view = view;
    room();
    picking = view === 'mine' && !S.mine;
    place.map.ghosts([]);
    APP.emit('leave');
    APP.keep();
    render();
    headline();
  }
  function open(answer) {
    const same = special && special.title === answer.title;
    special = answer;
    room();
    render();
    headline();
    if (!same) down();
  }
  // where everything is in one column, whoever opens an answer is taken to it
  const down = () => innerWidth <= 940 && $('#dock').scrollIntoView({ block: 'start' });
  function setMonth(m) {
    S.month = m;
    APP.emit('month');
    render();
    headline();
  }
  function openSaved(id) {
    const s = S.saved.find(x => x.id === id);
    if (s) APP.load(APP.clone(s.scenario), `Opened “${s.name}”`);
  }
  for (const id of ['#views', '#chartViews'])
    $(id).addEventListener('click', e => e.target.dataset.view && show(e.target.dataset.view));
  $('#compare').addEventListener('change', e => {
    S.compare = e.target.value;
    render();
  });
  $('#savePlan').addEventListener('click', () => savePlan());
  $('#grow').addEventListener('click', e => {
    const big = e.target.getAttribute('aria-pressed') !== 'true';
    e.target.setAttribute('aria-pressed', big);
    e.target.textContent = big ? 'Shrink' : 'Expand';
    document.body.classList.toggle('big-dock', big);
    render();
  });
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'leave') {
      show('answers');
      down();
    }
    if (b.id === 'wholeYear') setMonth(0);
    if (b.id === 'pick' || b.id === 'picked') {
      picking = b.id === 'pick';
      render();
    }
    if (b.dataset.pick) place.select(b.dataset.pick);
    if (b.dataset.futures != null) {
      runFutures();
      drawCharts(['futures']);
    }
    if (b.dataset.save != null) savePlan();
    if (b.dataset.open) openSaved(b.dataset.open);
    if (b.dataset.drop) {
      S.saved = S.saved.filter(s => s.id !== b.dataset.drop);
      if (S.compare === b.dataset.drop) S.compare = 'today';
      APP.keep();
      render();
    }
  });
  $('#dock').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.name) {
      S.saved.find(s => s.id === t.dataset.name).name = t.value.trim() || 'Plan';
      APP.keep();
      renderHead();
    }
    if (t.dataset.mine) {
      const now = APP.clone(mine());
      const list = now[t.dataset.mine];
      const most = t.dataset.mine === 'numbers' ? 6 : 3;
      if (t.checked && list.length >= most) return (t.checked = false);
      now[t.dataset.mine] = t.checked ? [...list, t.value] : list.filter(x => x !== t.value);
      S.mine = now;
      APP.keep();
    }
  });
  let later = 0;
  APP.on('plan', ({ quick, complete, draft }) => {
    clearTimeout(later);
    const draw = () => {
      headline();
      if (!APP.live.on()) render();
    };
    // the plan comes first and its months right after: draw them together unless that takes a while
    if (complete || quick || draft || !S.today) draw();
    else later = setTimeout(draw, 500);
  });
  APP.on('curve', () => !APP.live.on() && drawCharts(['curve']));
  APP.on('answer', name => {
    if (name === 'futures') drawCharts(['futures']);
    if (name === 'frontier-speed') drawCharts(['speed']);
    if (name === 'frontier-carbon') drawCharts(['carbon']);
  });
  APP.on('load', () => {
    special = null;
    room();
    headline();
    render();
  });
  APP.on('busy', is => $('#answer').classList.toggle('busy', is));
  let timer = 0;
  addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(render, 150);
  });

  return {
    show,
    open,
    render,
    headline,
    setMonth,
    savePlan,
    openSaved,
    runFutures,
    frontier,
    investment,
    payback,
    turns,
    charts: addCharts,
    wait,
    count,
    isSpecial: () => !!special,
  };
})();
