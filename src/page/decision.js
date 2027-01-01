// "Is it worth the money?": the options next to each other with their money in and out, what waiting costs, what happens if
// the assumptions are wrong, and what to do next. The numbers come from decision.js; the brief uses the same words.
APP.decision = (() => {
  const { $, S, short, unit, facility, sum, list: names } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const place = APP.place;
  let tab = 'options'; // what the right half shows
  let shown = ''; // the option on the map
  let seen = null; // the answer whose recommendation was put on the map

  const ask = again => APP.ask('decide', { kind: 'decide', options: { ...S.scenario.longTerm } }, { again });
  const PACES = [1, 2, 3, 4, 99]; // moves a year; the last means no limit
  const VERBS = {
    open: 'open',
    rent: 'rent space in',
    build: 'build in',
    automate: 'automate',
    extend: 'extend',
    hand: 'hand to a provider',
    close: 'close',
  };
  const later = months => new Date(new Date().getFullYear(), new Date().getMonth() + 1 + months, 1);
  const month = months => later(months).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  /* ---------------- in words, for the screen and the brief ---------------- */
  const verbs = moves =>
    Object.entries(VERBS)
      .map(([kind, verb]) => [verb, moves.filter(m => m[0] === kind).map(m => m[1])])
      .filter(([, ids]) => ids.length)
      .map(([verb, ids]) => `${verb} ${names(ids)}`)
      .join(' and ');
  const capital = s => s && s[0].toUpperCase() + s.slice(1);
  // "Open Dallas now, open Toronto in year 2"
  function moves(row) {
    const parts = row.steps
      .filter(s => s.moves.length)
      .map(s => `${verbs(s.moves)} ${s.year === 1 ? 'now' : `in year ${s.year}`}`);
    return capital(parts.join(', '));
  }
  // only the first of them: "First open Dallas, then 3 more moves until year 4"
  function first(row) {
    const steps = row.steps.filter(s => s.moves.length);
    if (steps.length < 2) return moves(row);
    const later = steps.slice(1).reduce((n, s) => n + s.moves.length, 0);
    const [{ year, moves: list }] = steps;
    return `${year === 1 ? 'First' : `In year ${year}`} ${verbs(list)}, then ${later} more move${later > 1 ? 's' : ''} until year ${steps.at(-1).year}`;
  }
  function name(row) {
    if (row.id === 'stay') return 'Change nothing';
    if (row.id === 'steps') return 'Step by step';
    if (row.id === 'once')
      return row.steps.slice(1).some(s => s.moves.length) ? 'As early as possible' : 'All in year 1';
    if (row.id === 'rent') return 'Rented instead';
    const m = row.steps[0].moves;
    const to = m.filter(x => x[0] !== 'close').map(x => x[1]);
    const from = m.filter(x => x[0] === 'close').map(x => x[1]);
    return !to.length
      ? `Only close ${names(from)}`
      : from.length
        ? `${names(to)} for ${names(from)}`
        : `Only ${names(to)}`;
  }
  const pays = m => (m == null ? 'not in time' : m === 0 ? 'at once' : count(m, 'month'));
  const best = r => r.rows.find(x => x.id === r.pick);
  // what the events in effect do to today's bill
  function cause() {
    const { events, goals } = S.scenario;
    const on = events.filter(e => e.on !== false && MODEL.allYear(e));
    const read = e => APP.panels.EVENTS[e.kind].read(e.size);
    const alike = on.length && on.every(e => e.kind === on[0].kind && e.size === on[0].size);
    const market = ['demand', 'freight', 'fixed', 'labor'].some(k => (goals[k] ?? 1) !== 1);
    if (market || !alike) return on.length ? 'What you switched on under What if' : 'The market you set';
    if (on[0].kind === 'tariff')
      return `A tariff of ${read(on[0])} on goods from ${
        on.length > 3 ? `${on.length} countries` : CHARTS.listed(on.map(e => APP.nation(e.target)))
      }`;
    return on.length > 1 ? 'What you switched on under What if' : `${APP.panels.eventName(on[0])} ${read(on[0])}`;
  }
  // the sources in use, largest first, when none of them is in a country with a new tariff
  function spared(plan) {
    const by = {};
    for (const l of plan ? plan.lanes : []) if (APP.node(l.from)?.type === 'S') by[l.from] = (by[l.from] || 0) + l.qty;
    const on = S.scenario.events.filter(e => e.on !== false && MODEL.allYear(e));
    const hit = id => on.some(e => e.kind !== 'tariff' || e.target === APP.node(id).country);
    const from = Object.keys(by).sort((a, b) => by[b] - by[a]);
    return on.length && !from.some(hit) ? from : [];
  }
  // a tariff is a share of the value of the goods, which the data may not have told
  function guessed() {
    const { events, net } = S.scenario;
    const taxed = events.some(e => e.on !== false && e.kind === 'tariff');
    const [p, ...more] = net.products;
    return taxed &&
      !more.length &&
      (net.assumed || []).some(t => +(/^Value of the product: \D*([\d.]+) a unit/.exec(t) || [])[1] === +p.value)
      ? `, if a unit is worth the assumed ${CHARTS.price(p.value)}`
      : '';
  }
  // whether the data says nothing about what one of these sources asks: they then all sell at the value of the goods
  const unpriced = ids =>
    S.scenario.net.supply.some(s => ids.includes(s.supplier) && (s.purchase_price == null || s.purchase_price === ''));
  // what buying elsewhere saves against paying a new tariff: every cost under that tariff counts on it
  function switched(t = S.trouble) {
    const saves = t && t.paid ? t.paid - t.after : 0;
    if (!(saves > 0.05 * (t?.paid - t?.before)) || !(saves > 1e-3 * t.before)) return null;
    const more = t.moved.filter(m => m[1] > 0).sort((a, b) => b[1] - a[1]);
    const less = t.moved.filter(m => m[1] < 0).sort((a, b) => a[1] - b[1]);
    if (!more.length || !less.length) return null;
    const units = more.reduce((n, m) => n + m[1], 0);
    const guess = unpriced([...more, ...less].map(m => m[0]));
    return {
      saves,
      guess,
      how: `buy ${number(+units.toPrecision(3))} ${unit()} from ${names(more.map(m => m[0]))} instead of ${names(less.map(m => m[0]))}${guess ? `, as long as they ask no more than ${CHARTS.price(saves / units)} a unit extra` : ''}`,
    };
  }
  function trouble({ trouble: t, today = S.today }) {
    if (!t) return '';
    const by = t.after - t.before;
    if (Math.abs(by) >= t.before * 1e-3)
      return `${cause()} ${by > 0 ? 'adds' : 'takes'} ${money(Math.abs(by))} a year ${by > 0 ? 'to' : 'off'} the cost of today’s network${switched(t) ? ` if you switch suppliers${switched(t).guess ? ' at the same price' : ''}, and ${money(t.paid - t.before)} if you keep buying as before` : ''}${guessed()}.`;
    const from = spared(today);
    return `${cause()} hardly changes the cost of today’s network${from.length ? `, since its goods come from ${names(from)}` : ''}.`;
  }
  // more demand than the sources can deliver, which no change of sites cures: from when, and how much in the last year
  function shortage(r) {
    const from = r.stay.find(y => y.unmet > 0.002);
    const left = best(r).end.unmet;
    const { years, growth } = r.options;
    return from && left > 0.002
      ? { year: from.year, left, units: S.plan.demand * (1 + growth / 100) ** (years - 1) * left }
      : null;
  }
  function dry(r) {
    const gap = shortage(r);
    return gap
      ? `From year ${gap.year} the sources cannot keep up, whatever the warehouses: ${percent(gap.left)} of demand goes undelivered in year ${r.options.years}.`
      : '';
  }
  function verdict(r) {
    const p = best(r);
    const years = r.options.years;
    if (p.id === 'stay' && dry(r))
      return ['Find more supply first.', `${dry(r)} With what they deliver, no change of warehouses pays for itself.`];
    if (p.id === 'stay')
      return [
        'Not now: today’s network is the right one.',
        `No change pays for itself within ${years} years at the pace you set.`,
      ];
    const gains = aims(r);
    if (p.value < 0)
      return [
        `${moves(p)}.`,
        `It takes ${money(p.invest)} and costs ${money(-p.value)} more than changing nothing over ${years} years in today’s money.${gains ? ` For that, ${gains}. It pays if that is worth ${CHARTS.price(each(r), each(r) < 10 ? 2 : 0)} on every one of the ${unit()} you deliver.` : ''}${alone(r)}`,
      ];
    const more = aims(r, { fast: false });
    return [
      `${moves(p)}.`,
      `It takes ${money(p.invest)}, ${p.payback == null ? `does not pay back within ${years} years` : `pays back in ${pays(p.payback)}`} and is worth ${money(p.value)} over ${years} years in today’s money.${more ? ` ${more[0].toUpperCase()}${more.slice(1)}.` : ''}${dry(r) ? ` ${dry(r)}` : ''}`,
    ];
  }
  // what a network that costs more has to bring in on every unit, over the same years and in the same money
  function each(r) {
    const { years, growth, discount } = r.options;
    const yearly = i => ((1 + growth / 100) / (1 + discount / 100)) ** i;
    const units = Array.from({ length: years }, (_, i) => S.plan.demand * yearly(i)).reduce((a, b) => a + b, 0);
    return -best(r).value / Math.max(1, units);
  }
  // what the goals asked for, and what the plan makes of it, measured in the last year
  function aims(r, { fast = true } = {}) {
    const G = { ...MODEL.GOALS, ...S.scenario.goals };
    const [p, old] = [best(r), r.rows[0]];
    const parts = [
      fast &&
        p.end.fast - old.end.fast > 0.01 &&
        `${percent(p.end.fast)} of demand arrives within ${APP.inDays()} instead of ${percent(old.end.fast)}`,
      G.maxShare < 100 &&
        old.largest - p.largest > 0.01 &&
        `the largest warehouse carries ${percent(p.largest)} of the volume instead of ${percent(old.largest)}`,
      G.carbonPrice > 0 &&
        old.end.co2 - p.end.co2 > old.end.co2 * 0.01 &&
        `freight emits ${percent(1 - p.end.co2 / old.end.co2)} less CO₂`,
    ].filter(Boolean);
    return parts.join(' and ');
  }
  // only a change that pays loses something by coming later
  const waiting = r => (r.late && best(r).value > 0 ? (best(r).value - r.late.value) / 12 : 0);
  function nothing(r) {
    const [first, last] = [r.stay[0], r.stay[r.stay.length - 1]];
    const full = r.stay.find(y => y.over > 0.002);
    const dry = r.stay.find(y => y.unmet > 0.002);
    return (
      `If nothing changes, the network costs ${money(first.cost)} in year 1 and ${money(last.cost)} in year ${last.year}.` +
      (full
        ? ` Today’s warehouses are full from year ${full.year}${last.over > 0.002 ? `; by year ${last.year}, ${percent(last.over)} of the volume goes through rented space next door, which costs ${r.options.overflow}% more a unit` : ''}.`
        : '') +
      (dry
        ? ` From year ${dry.year} the sources run short, whatever the warehouses: ${percent(last.unmet)} of demand cannot be delivered in year ${last.year}.`
        : '')
    );
  }
  // for the people who sell: who gets their orders later, and how many get them sooner
  const late = r =>
    DECISION.noticed(r.rows[0].plan, best(r).plan)
      .rows.filter(c => c.is - c.was >= DECISION.NOTICED)
      .sort((a, b) => b.qty - a.qty);
  // for the people who pay: the money that goes into more stock, or comes out of it
  function goods(r) {
    const p = best(r);
    const [was, is] = [r.rows[0].plan, p.plan].map(x => DECISION.goods(x, S.scenario.goals));
    const by = is - was;
    if (p.id === 'stay' || was == null || Math.abs(by) < Math.max(5e4, 0.02 * was)) return '';
    return by > 0
      ? `More warehouses hold more stock: goods worth about ${money(by)} more than today. That money is not in the one-off costs; what it costs to have it tied up is in every year, at ${+S.scenario.goals.holding}% of its value.`
      : `Fewer goods are tied up in stock: worth about ${money(-by)} less than today. That money comes free once and is not counted as a saving.`;
  }
  const WRONG = {
    demand: ['Demand 20% lower', 'Every year brings a fifth fewer orders than planned'],
    freight: ['Freight 20% cheaper', 'Trucks, rail and parcels cost a fifth less than planned'],
    once: ['One-off costs double', 'Opening and closing cost twice what was planned'],
    late: ['Everything a year late', 'The first move happens in year 2'],
    all: ['All four together', 'The worst case of the ones above'],
  };
  const ASK = 'Ask for quotes';
  const CHECK = 'Check that the plan still holds';
  // what has to happen, in order: [when, what, detail]
  function next(r) {
    const p = best(r);
    const o = r.options;
    const list = []; // [months from now, what, detail]
    const add = (at, ...what) => list.push([at, ...what]);
    const limit = id => (r.limits || []).find(l => l.id === id);
    const first = p.steps.find(s => s.moves.length);
    const quick = APP.inplace.summary();
    const run = quick
      ? [['Run today’s warehouses better', `worth ${money(quick.won)} a year without moving one: ${quick.how}`]]
      : [];
    const buy = switched(r.trouble);
    if (buy) run.unshift(['Switch suppliers', `worth ${money(buy.saves)} a year: ${buy.how}`]);
    // a new supplier takes about a year to find, test and sign
    const gap = shortage(r);
    const supply = gap && [
      Math.max(0, (gap.year - 2) * 12),
      'Line up more supply',
      `today’s sources fall short from ${month((gap.year - 1) * 12)} on, in year ${o.years} by about ${number(+gap.units.toPrecision(2))} ${unit()}`,
    ];
    if (!first)
      return [
        ...run.map(what => [month(0), ...what]),
        ...(supply ? [[month(supply[0]), ...supply.slice(1)]] : []),
        [month(12), CHECK, 'with the shipments of the year, or sooner if freight, duties or demand change a lot'],
      ];
    const closing = p.steps
      .flatMap(s => s.moves)
      .filter(m => m[0] === 'close')
      .map(m => m[1]);
    const fresh = [...new Set(p.steps.flatMap(s => s.moves).filter(m => ['open', 'rent'].includes(m[0])).map(m => m[1]))]; // prettier-ignore
    for (const what of run) add(0, ...what);
    if (supply) add(...supply);
    add(0, ASK, `${fresh.length ? `for space in ${names(fresh)}, and ` : ''}for freight on the largest lanes`);
    if (closing.length)
      add(
        0,
        `Check what leaving ${names(closing)} costs`,
        `${money(closing.reduce((t, id) => t + (+(facility(id) || {}).close_cost || 0), 0))} is planned`,
      );
    for (const id of closing) {
      const lease = +(facility(id) || {}).lease || 0;
      if (lease)
        add(Math.max(0, lease * 12 - 6), `Do not renew the lease of ${short(id)}`, `it ends in ${month(lease * 12)}`);
    }
    // those who will wait longer hear it a month before: when their site closes, or when the new one takes over
    const moving = (test, c) => p.steps.find(s => s.moves.some(m => test(m[0]) && m[1] === c));
    const told = {};
    for (const c of late(r)) {
      const s = moving(m => m === 'close', c.from) || moving(m => m !== 'close', c.to) || first;
      (told[(s.year - 1) * 12 + Math.max(0, o.lead - 1)] ||= []).push(c);
    }
    for (const [at, slow] of Object.entries(told)) {
      const longer = Math.max(...slow.map(c => c.is - c.was));
      add(
        +at,
        `Tell ${names(slow.map(c => c.id))}`,
        slow.length > 1
          ? `their orders will take up to ${number(longer, 1)} days longer`
          : `orders there will take about ${number(longer, 1)} days longer`,
      );
    }
    for (const s of p.steps.filter(x => x.moves.length)) {
      const at = (s.year - 1) * 12;
      const fresh = s.moves.filter(m => m[0] === 'open' || m[0] === 'rent').map(m => m[1]);
      for (const id of fresh) {
        const l = limit(id);
        add(
          at + (s.year === first.year ? 1 : 0),
          `Sign ${short(id)}`,
          l
            ? `${money(l.cost)} a year to run is planned${l.most > l.cost * 1.02 ? `; up to ${money(l.most)} it is still the best choice` : ', and there is no room above that'}`
            : 'at the running cost in the plan',
        );
      }
      const other = s.moves.filter(m => m[0] !== 'open' && m[0] !== 'rent' && m[0] !== 'close');
      if (other.length) add(at + 1, `Start to ${verbs(other)}`, `${money(s.cost)} one-off this year`);
      const taken = Object.values(p.plan.customers).filter(c => fresh.includes(c.from[0])).length;
      if (fresh.length)
        add(at + o.lead, `Move customers to ${names(fresh)}`, `${count(taken, 'customer')} mainly served from there`);
      const ends = s.moves.filter(m => m[0] === 'close').map(m => m[1]);
      if (ends.length)
        add(
          at + Math.min(12, o.lead + o.overlap),
          `Close ${names(ends)}`,
          o.overlap ? `after ${count(o.overlap, 'month')} side by side` : 'as soon as the others have taken over',
        );
    }
    add(3, CHECK, 'with the newest shipments, and every quarter from then on');
    return list.sort((a, b) => a[0] - b[0]).map(([at, ...what]) => [month(at), ...what]);
  }

  // everything the first pages of the brief need, already in words
  function forBrief(r) {
    const p = best(r);
    const { years } = r.options;
    const [bold, rest] = verdict(r);
    const wait = waiting(r);
    const paying = p.value >= 0;
    return {
      years,
      title: bold.replace(/\.$/, ''),
      problem: trouble(r),
      text: (trouble(r) ? rest.replace(/^It takes/, 'The change takes') : rest) + (p.id === 'stay' || (!paying && aims(r)) ? '' : ` ${percent(p.end.fast)} of demand arrives within ${+S.scenario.goals.fastDays} days, against ${percent(r.rows[0].end.fast)} if nothing changes.`), // prettier-ignore
      nothing: nothing(r),
      figures:
        p.id === 'stay'
          ? []
          : [
              [money(p.invest), 'to invest, once'],
              ...(paying ? [[pays(p.payback), 'until the money is back']] : []),
              [money(Math.abs(p.value)), `${paying ? 'worth' : 'more'} over ${years} years`],
              ...(wait > 1000 ? [[money(wait), 'lost with every month of waiting']] : []),
            ],
      options: r.rows.map(x => ({
        mine: x === p,
        name: name(x),
        note: x === p ? 'recommended' : x.id !== 'rent' && x.moves > r.options.pace ? `${x.moves} moves a year` : '',
        invest: x.invest ? money(x.invest) : '–',
        pays: x.id === 'stay' ? '–' : pays(x.payback),
        value: x.id === 'stay' ? '–' : money(x.value, true),
        cost: money(x.end.cost),
        fast: percent(x.end.fast),
      })),
      hint: renting(r),
      cash: r.rows
        .filter(x => x.id !== 'stay')
        .map(x => ({ name: name(x), values: x.cash, mine: x === p, back: x === p && x.payback })),
      steps: p.steps.map((s, i) => ({ ...s, stay: r.stay[i].cost })),
      agenda: next(r),
      limits: (r.limits || []).filter(l => l.most > l.cost * 1.02),
      wrong:
        r.wrong && paying
          ? [
              { name: 'As planned', value: p.value, pays: pays(p.payback) },
              ...r.wrong.map(w => ({ name: WRONG[w.id][0], value: w.value, pays: pays(w.payback) })),
            ]
          : [],
    };
  }

  /* ---------------- for finance ---------------- */
  let wanted = false; // the workbook was asked for before the answer was there
  let pointless = false; // it was asked for, but changing nothing is best
  function excel() {
    const { state, result: r } = ask();
    wanted = state === 'busy';
    pointless = !wanted && !!r && !!r.rows && best(r).id === 'stay';
    if (wanted || pointless || !r || !r.rows) {
      if (APP.questions.asked() !== 'decide') APP.questions.ask('decide');
      else APP.dashboard.render();
      return;
    }
    const p = best(r);
    const { title, problem, text, agenda } = forBrief(r);
    APP.data.workbook(
      'business-case.xlsx',
      CASE.sheets({
        net: APP.net().name || 'My network',
        title,
        text: `${problem} ${text}`.trim(),
        steps: p.steps,
        rows: r.rows.map(x => ({ ...x, name: name(x), mine: x === p })),
        options: r.options,
        basis: APP.brief.basis(r),
        agenda,
      }),
    );
  }
  APP.on('answer', () => wanted && ask().state !== 'busy' && excel());

  /* ---------------- on the dashboard ---------------- */
  const TABS = {
    options: 'Options',
    stay: 'If nothing changes',
    wrong: 'If we are wrong',
    who: 'Customers',
    next: 'Next steps',
  };
  function draw(body) {
    const a = ask();
    const r = a.result;
    if (!r || !r.rows) {
      if (a.state === 'done')
        return (body.innerHTML =
          '<p class="wait">Nothing runs today, so there is nothing to compare with. Mark the warehouses you have as “runs today” first, or ask when to make each move.</p>');
      if (a.state === 'error') return (body.innerHTML = `<p class="wait">This one stopped: ${escape(a.error)}</p>`);
      return (body.innerHTML = `<p class="wait">Playing every option through the years… ${a.progress ? percent(a.progress) : ''}</p><div class="progress"><i style="width:${(a.progress || 0.04) * 100}%"></i></div>`);
    }
    const p = best(r);
    const o = r.options;
    const [bold, rest] = verdict(r);
    const wait = waiting(r);
    const choice = (k, text, options, read) =>
      `<label>${text} <select data-long="${k}">${[...new Set([...options, o[k]])]
        .sort((x, y) => x - y)
        .map(v => `<option value="${v}"${v === o[k] ? ' selected' : ''}>${read(v)}</option>`)
        .join('')}</select></label>`;
    body.innerHTML = `${pointless && p.id === 'stay' ? '<p class="warn">There is no business case to write: no option beats changing nothing. The brief shows what was compared.</p>' : ''}<p class="say"><b>${escape(bold)}</b> ${escape(rest)} ${
      wait > 1000
        ? `<b>Every month of waiting costs ${money(wait)}.</b>`
        : a.state === 'busy' && p.id !== 'stay'
          ? 'Pricing the wait…'
          : ''
    }</p>
      <div class="knobs">${choice('growth', 'Demand grows', [-5, 0, 3, 5, 10, 15, 20, 30], v => `${v}% a year`)}${choice('lead', 'A new warehouse runs after', [1, 3, 6, 9, 12], v => count(v, 'month'))}${choice('pace', 'Most moves a year', PACES, v => (v > 6 ? 'no limit' : v))}${choice('years', 'Look ahead', [3, 5, 7, 10], v => `${v} years`)}<span class="pair"><button class="btn small" data-present title="A short show of this decision on the full screen: today, each step, the money and the risk">▶ Present it</button><button class="btn small" data-memo>Put it in a brief</button>${p.id === 'stay' ? '' : '<button class="btn small" data-finance title="Year by year in Excel, with live formulas">For finance</button>'}</span></div>
      <div class="finding right"><div class="plot stack"><h3>Money in and out against changing nothing, added up</h3><div class="plot"></div></div>
      <div class="facts"><div class="seg small" role="tablist" aria-label="Details">${Object.entries(TABS)
        .map(([k, text]) => `<button role="tab" data-decide="${k}" aria-selected="${tab === k}">${text}</button>`)
        .join('')}</div><div data-part></div></div></div>`;
    if (a.state === 'done' && APP.inplace.can()) APP.inplace.ask();
    const lines = r.rows
      .filter(x => x.id !== 'stay')
      .map(x => ({ id: x.id, name: name(x), values: x.cash, strong: x === p, back: x.payback }));
    const plot = body.querySelector('.stack > .plot');
    if (lines.length) CHARTS.cash(plot, lines, { start: later(0) });
    else plot.innerHTML = '<p class="wait">There is no other network that would be better in any of these years.</p>';
    PART[tab](body.querySelector('[data-part]'), r, a);
    // the map shows the recommended network as soon as it is known
    if (seen !== r.rows[0].plan) {
      seen = r.rows[0].plan;
      put(p);
    }
  }
  function put(row) {
    if (row)
      place.look(
        row.plan,
        `<span><b>${escape(name(row))}</b>, ${count(row.plan.open.length, 'warehouse')}${row.id === 'stay' ? '' : ' once done'}</span>`,
      );
    else place.look(null);
    shown = row ? row.id : '';
    for (const x of document.querySelectorAll('[data-option]'))
      x.setAttribute('aria-pressed', x.dataset.option === shown);
    APP.dashboard.headline();
  }
  // the map shows the cheapest network for a year; what of it does not pay off in time gets a word
  function leftOut(r) {
    const once = r.rows.find(x => x.id === 'once');
    const p = best(r);
    if (!once || p === once) return '';
    const opens = Object.keys(once.sites).filter(id => !(id in p.sites));
    const lease = id => +(facility(id) || {}).lease || 0;
    const stays = Object.keys(p.sites).filter(id => !(id in once.sites) && p.plan.sites[id].existing);
    const closes = stays.filter(id => !lease(id));
    const bound = stays.filter(id => lease(id));
    const { years } = r.options;
    const held = bound.length
      ? ` The lease of ${names(bound)} still runs, and once it ends, too little of the ${years} years is left to earn back what closing costs.`
      : '';
    const what = [opens.length && `opening ${names(opens)}`, closes.length && `closing ${names(closes)}`].filter(
      Boolean,
    );
    return what.length
      ? `The best network for a single year also has you ${what.join(' and ')}. With the months a move takes and at most ${count(r.options.pace, 'move')} a year, that does not earn its money back within ${years} years.${held}`
      : held.trim();
  }
  // the sentence above the map while an option is shown on it: that option, and how it differs from the best single year
  function headline() {
    const { result: r } = APP.answerTo('decide') || {};
    const x = shown && r && r.rows && APP.questions.asked() === 'decide' && r.rows.find(row => row.id === shown);
    if (!x) return null;
    const years = `over ${r.options.years} years`;
    const { today, plan } = S;
    const saves = today && today.lanes ? today.cost - plan.cost : 0;
    // what was asked for besides low cost comes first, so that a price is never named without what it buys
    const G = { ...MODEL.GOALS, ...S.scenario.goals };
    const asked = x === best(r) && (x.value < 0 || G.maxShare < 100 || G.carbonPrice > 0 || G.fastShare > 0);
    const gains = asked && x.id !== 'stay' ? aims(r) : '';
    // where something closes, the others want to know too
    const old = today && today.lanes ? today.open : [];
    const stay = old.filter(id => x.plan.open.includes(id));
    const safe = stay.length && stay.length < old.length ? `${CHARTS.listed(stay.length > 5 ? [...stay.slice(0, 4).map(short), `${stay.length - 4} more`] : stay.map(short))} ${stay.length > 1 ? 'stay' : 'stays'}. ` : ''; // prettier-ignore
    const alike = x.plan.open.length === plan.open.length && x.plan.open.every(id => plan.open.includes(id));
    return {
      main:
        x.id === 'stay'
          ? `<b>Keep the warehouses you run today.</b> ${x === best(r) ? (dry(r) ? 'The sources run short before they do.' : `No change pays for itself ${years}.`) : `They cost ${money(x.end.cost)} in year ${r.options.years}.`}`
          : `<b>${escape(moves(x))}.</b> ${x.value >= 0 ? `That is worth <em>${money(x.value)}</em> ${years}.` : `That costs ${money(-x.value)} more than changing nothing ${years}, for the goals you set.`}`,
      hint: `${gains ? `${gains[0].toUpperCase()}${gains.slice(1)}. ` : ''}${safe}${
        alike
          ? 'It is the best network for a single year as well.'
          : `For a single year ${count(plan.open.length, 'warehouse')} would be best${saves > plan.cost * 0.001 ? `, saving ${money(saves)}` : ''}. This also counts the cost and delay of each move, and growth.`
      }`,
    };
  }
  // what the limit on moves a year costs, and the faster freight that has to keep a delivery promise until the sites run
  function hurry(r) {
    const once = r.rows.find(x => x.id === 'once');
    const p = best(r);
    const { pace } = r.options;
    if (!once || once.moves <= pace) return null;
    const more = once.value - p.value;
    if (more < Math.abs(p.value) * 0.05 || more < r.stay[0].cost * 0.005) return null;
    const all = `all ${count(once.moves, 'move')} in year 1 would ${
      once.value >= 0
        ? `be worth ${money(once.value)}`
        : `cost ${money(-once.value)} more than changing nothing instead of ${money(-p.value)}`
    }`;
    const quickest = APP.net()
      .modes.filter(m => +m.outbound !== 0)
      .reduce((a, b) => (a && +a.speed_km_per_day >= +b.speed_km_per_day ? a : b), null);
    const share = plan => {
      const out = plan.lanes.filter(l => l.kind !== 'in');
      return sum(out.filter(l => l.mode === quickest.id).map(l => l.qty)) / Math.max(1, sum(out.map(l => l.qty)));
    };
    const [first, last] = r.way && r.way[0] && quickest && p.id !== 'stay' ? [share(r.way[0]), share(p.plan)] : [0, 0];
    const meanwhile =
      +S.scenario.goals.fastShare > 0 && first - last > 0.02
        ? ` At first ${percent(first)} of the volume goes by ${quickest.id} to keep the promise; once all new warehouses run, ${percent(last)}.`
        : '';
    return {
      more,
      text: `The limit of ${count(pace, 'move')} a year costs ${money(more)}: ${all}, if your people can handle that.${meanwhile}`,
    };
  }
  // the same in one sentence, for a plan that costs money largely because of that limit
  function alone(r) {
    const late = best(r).value < 0 && hurry(r);
    return late && late.more > -best(r).value * 0.25
      ? ` The limit of ${count(r.options.pace, 'move')} a year alone costs ${money(late.more)}.`
      : '';
  }
  // contract space in the same places, where that is as good for much less money up front
  function renting(r) {
    const p = best(r);
    const rent = r.rows.find(x => x.id === 'rent');
    return rent && p.id !== 'stay' && rent.value > p.value * 0.95 && rent.invest < p.invest * 0.6
      ? `Renting the same places needs ${money(rent.invest)} instead of ${money(p.invest)} and is worth ${rent.value > p.value * 1.03 ? 'more' : 'about as much'}, at an assumed price. Real quotes would settle it.`
      : '';
  }
  const quotes = `<button class="btn small" data-ask title="An Excel file for warehouse providers and carriers to fill in. Drop their answers on this page to compare them">Get the file to send</button>`;
  const PART = {
    options(el, r) {
      const p = best(r);
      const { years, pace } = r.options;
      const cheap = renting(r);
      const late = hurry(r);
      const more = PACES.find(v => v > pace);
      const why = x =>
        x === p
          ? 'recommended'
          : x.id === 'rent'
            ? 'at an assumed price'
            : x.moves > pace
              ? `${x.moves} moves in one year`
              : '';
      const quick = APP.inplace.summary();
      el.innerHTML = `<table class="pick"><thead><tr><th>Option</th><th class="num">One-off</th><th class="num">Pays back</th><th class="num">Worth over ${years} years</th><th class="num">Cost in year ${years}</th><th class="num">On time</th></tr></thead><tbody>${r.rows
        .map(
          x =>
            `<tr${x === p ? ' class="now"' : ''}><td><button class="link" data-option="${x.id}" aria-pressed="${shown === x.id}" title="Show it on the map">${escape(name(x))}</button>${why(x) ? ` <small class="hint">${why(x)}</small>` : ''}</td><td class="num">${x.invest ? money(x.invest) : '–'}</td><td class="num">${x.id === 'stay' ? '–' : pays(x.payback)}</td><td class="num">${x.id === 'stay' ? '–' : money(x.value, true)}</td><td class="num">${money(x.end.cost)}</td><td class="num">${percent(x.end.fast)}</td></tr>`,
        )
        .join('')}</tbody></table>
        ${switched(r.trouble) ? `<p class="hint">This counts on switching suppliers, worth <b>${money(switched(r.trouble).saves)} a year</b> against paying the tariff. <button class="btn small" data-switch>See how</button></p>` : ''}
        ${quick ? `<p class="hint">Before anyone moves: <b>${money(quick.won)} a year</b> can be won with the warehouses of today. <button class="btn small" data-quick>See how</button></p>` : ''}
        ${SHIPMENTS.guessed(APP.net()) ? `<p class="hint">The goods are taken to arrive at today’s warehouses, which holds back new ones. ${APP.data.asks() ? '<button class="btn small" data-inbound>Say where they come from</button>' : 'Put your ports, plants or suppliers on the map to change that.'}</p>` : ''}
        ${cheap ? `<p class="hint">${escape(cheap)} ${quotes} <button class="btn small" data-allow-rent>Let the plan rent</button></p>` : ''}
        ${late ? `<p class="hint">${escape(late.text)} <button class="btn small" data-pace="${more}">${more > 6 ? 'Lift the limit' : `Try ${more} a year`}</button></p>` : ''}
        ${leftOut(r) ? `<p class="hint">${escape(leftOut(r))}</p>` : ''}
        ${goods(r) ? `<p class="hint">${escape(goods(r))}</p>` : ''}
        <p class="hint">Worth is the saving against changing nothing, less the one-off costs, in today’s money at ${r.options.discount}% a year. Costs rise ${r.options.inflation}% a year. On time: within ${+S.scenario.goals.fastDays} days.</p>`;
    },
    stay(el, r) {
      const p = best(r);
      const top = Math.max(...r.stay.map(y => y.cost)) * 1.02;
      el.innerHTML = `<p class="hint">${escape(nothing(r))}</p><div data-bars></div><p class="hint">${p.id === 'stay' ? '' : 'Bar: today’s network. Mark: the recommended option in that year, without one-off costs.'}</p>`;
      CHARTS.bars(
        el.querySelector('[data-bars]'),
        r.stay.map((y, i) => ({
          label: `Year ${y.year}`,
          value: y.cost,
          mark: p.id === 'stay' ? null : p.steps[i].run,
          text: money(y.cost),
          note: y.over > 0.002 ? `${percent(y.over)} next door` : 'fits',
          tip: `<b>Year ${y.year}</b><br>Today’s network: ${money(y.cost)}<br>Recommended: ${money(p.steps[i].run)}${y.over > 0.002 ? `<br>${percent(y.over, 1)} of the ${escape(unit())} do not fit and go through rented space` : ''}`,
        })),
        { most: top },
      );
    },
    wrong(el, r, a) {
      const p = best(r);
      if (!r.wrong)
        return (el.innerHTML = `<p class="wait">${a.state === 'busy' ? 'Trying it in worse worlds…' : 'There is nothing to test: no change is recommended.'}</p>`);
      const paying = p.value >= 0;
      const bad = r.wrong.filter(w => w.value < 0);
      el.innerHTML = `<p class="hint">${
        !paying
          ? 'What the goals you set cost over the years, in other worlds.'
          : !bad.length
            ? 'It is still worth doing in every one of these, even when all four come together.'
            : bad.length === 1 && bad[0].id === 'all'
              ? 'It survives each of these on its own, but not all four together.'
              : `It would not be worth it with ${bad
                  .filter(w => w.id !== 'all')
                  .map(w => WRONG[w.id][0].toLowerCase())
                  .join(' or ')}.`
      }</p><div data-bars></div>${paying ? `<p class="hint">What it is still worth over ${r.options.years} years, and the months until the money is back.</p>` : ''}`;
      const rows = [{ id: 'plan', value: p.value, payback: p.payback }, ...r.wrong];
      CHARTS.bars(
        el.querySelector('[data-bars]'),
        rows.map(w => ({
          label: w.id === 'plan' ? 'As planned' : WRONG[w.id][0],
          value: paying ? Math.max(0, w.value) : Math.max(0, -w.value),
          color: w.id === 'plan' ? CHARTS.GREEN : undefined,
          text: money(paying ? w.value : -w.value),
          note: !paying ? '' : w.payback == null ? 'not back' : `${w.payback} mo`,
          tip: `<b>${w.id === 'plan' ? 'As planned' : WRONG[w.id][0]}</b><br>${w.id === 'plan' ? 'Demand, prices and dates as set' : WRONG[w.id][1]}<br>Worth ${money(w.value)} over ${r.options.years} years`,
        })),
      );
    },
    who(el, r) {
      const p = best(r);
      if (p.id === 'stay')
        return (el.innerHTML = '<p class="wait">Nobody notices anything: no change is recommended.</p>');
      const n = DECISION.noticed(r.rows[0].plan, p.plan);
      const by = c => c.is - c.was;
      const slow = late(r);
      const most = 7;
      // whoever has to wait longer first, then those with the most to gain
      const rest = n.rows
        .filter(c => (c.moved || Math.abs(by(c)) >= 0.1) && !slow.includes(c))
        .sort((a, b) => a.qty * by(a) - b.qty * by(b));
      const shown = [...slow.slice(0, most - 2), ...rest].slice(0, most);
      const moved = n.rows.filter(c => c.moved).length;
      el.innerHTML = `<p class="hint">${count(moved, 'customer')} (${percent(n.moved)} of the volume) will mainly be served from another warehouse. ${percent(n.sooner)} of the volume arrives at least half a day sooner, ${n.later > 0.0005 ? `${percent(n.later, n.later < 0.01 ? 1 : 0)} at least half a day later: tell ${slow.length > 1 ? 'them' : escape(short(slow[0].id))} before you switch` : 'and nobody has to wait half a day longer'}. <button class="btn small" data-paint aria-pressed="${$('#paint').value === 'change'}">${$('#paint').value === 'change' ? 'Clear the map' : 'Show on the map'}</button></p>
        <table><thead><tr><th>Customer</th><th class="num">Days</th><th></th><th>From today</th><th>In the plan</th><th class="num">${escape(unit()[0].toUpperCase() + unit().slice(1))} a year</th></tr></thead><tbody>${shown
          .map(
            c =>
              `<tr><td>${escape(short(c.id))}</td><td class="num">${number(c.was, 1)} → ${number(c.is, 1)}</td><td>${by(c) >= DECISION.NOTICED ? '<span class="worse">later</span>' : by(c) <= -DECISION.NOTICED ? '<span class="better">sooner</span>' : ''}</td><td>${escape(short(c.from))}</td><td>${c.moved ? escape(short(c.to)) : '<span class="hint">same</span>'}</td><td class="num">${number(c.qty)}</td></tr>`,
          )
          .join(
            '',
          )}</tbody></table>${slow.length + rest.length > shown.length ? `<p class="hint">And ${slow.length + rest.length - shown.length} more.</p>` : ''}`;
    },
    next(el, r, a) {
      if (a.state === 'busy' && r.pick !== 'stay')
        return (el.innerHTML = '<p class="wait">Working out what each warehouse may cost…</p>');
      el.innerHTML = `<ol class="agenda">${next(r)
        .map(
          ([when, what, more]) =>
            `<li><span>${escape(when)}</span><div><b>${escape(what)}</b> ${escape(more)}${what === ASK ? ` ${quotes}` : what === CHECK ? ' <button class="btn small" data-watch>When to look again</button>' : ''}</div></li>`,
        )
        .join('')}</ol>`;
    },
  };
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.decide) {
      tab = b.dataset.decide;
      APP.dashboard.render();
    }
    if (b.dataset.memo !== undefined) APP.brief.open();
    if (b.dataset.present !== undefined) return APP.present.open();
    if (b.dataset.finance !== undefined) excel();
    if (b.dataset.paint !== undefined) {
      const by = $('#paint');
      by.value = by.value === 'change' ? '' : 'change';
      by.dispatchEvent(new Event('change'));
      APP.dashboard.render();
    }
    if (b.dataset.pace) {
      const limit = document.querySelector('#dock [data-long=pace]');
      limit.value = b.dataset.pace;
      return limit.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (b.dataset.quick !== undefined) return APP.questions.ask('inplace');
    if (b.dataset.switch !== undefined) return APP.questions.ask('tariffs');
    if (b.dataset.watch !== undefined) return APP.questions.ask('hold');
    if (b.dataset.inbound !== undefined) return APP.data.again('inbound');
    if (b.dataset.ask !== undefined) {
      const { result: r } = ask();
      if (r && r.rows) APP.data.askForQuotes({ plan: best(r).plan });
    }
    if (b.dataset.allowRent !== undefined)
      APP.change('The plan may rent space', s => (s.goals.rent = 1), { panels: true });
    if (b.dataset.option) {
      const { result } = ask(); // gone if the network changed since the table was drawn
      const row = result && result.rows && result.rows.find(x => x.id === b.dataset.option);
      if (row) put(shown === row.id ? null : row);
    }
  });
  APP.on('look', () => {
    shown = '';
    APP.dashboard.headline();
    for (const x of document.querySelectorAll('[data-option]')) x.setAttribute('aria-pressed', false);
  });
  function leave() {
    seen = null;
    if (shown) put(null);
  }
  APP.on('leave', leave);

  return {
    draw,
    ask,
    trouble,
    switched,
    unpriced,
    guessed,
    goods,
    alone,
    forBrief,
    name,
    moves,
    first,
    best,
    verdict,
    verbs,
    next,
    month,
    later,
    WRONG,
    ASK,
    headline,
    leave,
    excel,
  };
})();
