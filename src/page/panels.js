// The controls on the left: goals, events and the setup of the study.
APP.panels = (() => {
  const { $, S, change, net, goals, node, ofType, demandOf, short, sum, ready } = APP;
  const { escape, number, MONTHS, price } = CHARTS;
  const signed = (v, unit) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit;
  const off = (v, text, none = 'off') => (+v ? text : none);

  /* ---------------- sliders ---------------- */
  // key, label, min, max, step, how the value reads, what it means
  const TARGETS = [
    [
      'fastShare',
      'Demand delivered on time',
      0,
      100,
      5,
      v => off(v, v + '%'),
      'The plan opens closer warehouses or pays for faster freight to reach this.',
    ],
    ['fastDays', '“On time” means within', 1, 10, 0.5, v => v + (v === 1 ? ' day' : ' days')],
    [
      'maxShare',
      'Most through one warehouse',
      10,
      100,
      5,
      v => (v >= 100 ? 'no limit' : v + '%'),
      'Spreads the risk of losing a warehouse.',
    ],
    [
      'maxCountry',
      'Most bought in one foreign country',
      0,
      100,
      5,
      v => (v >= 100 ? 'no limit' : v + '%'),
      'Spreads the risk of a trade war or a closed port.',
    ],
    ['spare', 'Capacity kept free', 0, 50, 5, v => v + '%', 'Room for busy months and growth.'],
    [
      'carbonPrice',
      'Carbon price',
      0,
      600,
      20,
      v => off(v, `${MONEY.sign()}${v} a tonne`),
      'Steers the plan; not booked as a cost.',
    ],
    [
      'dayValue',
      'Worth of a day faster',
      0,
      60,
      2,
      v => off(v, `${price(v, v < 10 ? 1 : 0)} a unit`),
      'Steers the plan; not booked as a cost.',
    ],
  ];
  const MARKET = [
    ['demand', 'Demand', 0.3, 2.5, 0.05, v => number(v * 100) + '%'],
    ['freight', 'Freight rates', 0.4, 2.5, 0.05, v => number(v * 100) + '%'],
    ['fixed', 'Warehouse running costs', 0.2, 3, 0.05, v => number(v * 100) + '%'],
    ['labor', 'Labor to handle a unit', 0.2, 3, 0.05, v => number(v * 100) + '%'],
    ['season', 'Seasonal swing', 0, 2.5, 0.1, v => off(v, number(v * 100) + '%')],
  ];
  const OPERATIONS = [
    ['deliveries', 'Deliveries per customer', 1, 7, 1, v => v + ' a week', 'Fewer, larger deliveries fill the trucks.'],
    ['fill', 'How full a full truck is', 50, 100, 5, v => v + '%'],
    [
      'stops',
      'Customers one truck may visit',
      1,
      8,
      1,
      v => (v > 1 ? 'up to ' + v : 'one'),
      'Trucks that are not full go on a round.',
    ],
    ['stopCharge', 'Charge for every extra stop', 0, 300, 10, v => price(v)],
    [
      'reorder',
      'An article is reordered',
      1,
      13,
      1,
      v => (v > 1 ? `every ${v} weeks` : 'every week'),
      'Half of an order lies in stock on average, plus the safety stock.',
    ],
    [
      'articles',
      'Articles in one product',
      1,
      300,
      1,
      v => number(v),
      'Each keeps a safety stock of its own at every warehouse, so many articles make many warehouses expensive. 1 if every product in your data is a single article.',
    ],
    ['service', 'Weeks the safety stock covers', 0, 99, 1, v => off(v, v + '%', 'leave stock out')],
    ['variability', 'Weekly swing in demand', 0, 100, 5, v => v + '%'],
    ['holding', 'Yearly cost of holding stock', 0, 50, 1, v => v + '% of value'],
    ['lostSale', 'Cost of a lost sale', 0, 5000, 50, v => `${price(v)} a unit`],
    ['years', 'Years to spread one-off costs', 1, 15, 1, v => v + (v > 1 ? ' years' : ' year')],
    ['road', 'Road distance vs straight line', 1, 1.6, 0.05, v => number(v, 2) + '×'],
  ];
  const RUNNING = [
    [
      'autoYears',
      'What automating a warehouse takes',
      0.5,
      6,
      0.25,
      v => `${v} year${v === 1 ? '' : 's'} of running cost`,
      'One-off. 2 means a warehouse that costs 1 million a year to run takes 2 million to automate.',
    ],
    ['autoSaves', 'Handling cost it saves', 10, 90, 5, v => v + '%'],
    [
      'rentExtra',
      'What a contract warehouse asks on top',
      0,
      80,
      5,
      v => v + '%',
      'On top of the cost per unit in a full warehouse of your own.',
    ],
  ];
  const LONG = [
    ['years', 'Years to plan', 2, 10, 1, v => v + ' years'],
    ['growth', 'Demand growth a year', -10, 40, 1, v => signed(v, '%')],
    ['inflation', 'Cost inflation a year', 0, 12, 0.5, v => v + '%'],
    ['pace', 'Most moves in one year', 1, 7, 1, v => (v > 6 ? 'no limit' : `${v} warehouse${v > 1 ? 's' : ''}`)],
    ['discount', 'Discount rate', 0, 20, 1, v => v + '%'],
    [
      'lead',
      'Until a new warehouse runs',
      0,
      12,
      1,
      v => (v ? `${v} month${v > 1 ? 's' : ''}` : 'at once'),
      'Months from the decision until a new or closed warehouse takes effect. Until then the old network does the work.',
    ],
    [
      'overlap',
      'Old and new side by side',
      0,
      6,
      1,
      v => (v ? `${v} month${v > 1 ? 's' : ''}` : 'no'),
      'A closing warehouse keeps costing money while the customers move.',
    ],
    [
      'overflow',
      'Space next to a full warehouse costs',
      0,
      200,
      10,
      v => v + '% more',
      'When a warehouse is full in a later year, the rest goes through rented space next door. This is what that asks on top of the cost per unit in your own warehouse.',
    ],
  ];
  const ALL = Object.fromEntries([...TARGETS, ...MARKET, ...RUNNING, ...OPERATIONS].map(g => [g[0], g]));
  // Amounts per unit are set for pallets worth about $900. For anything much smaller or larger the sliders and styles
  // that count in $ per unit are scaled along: 0.05 for a $45 parcel, 20 for a $20,000 machine.
  function unitScale(n = net()) {
    const qty = sum(n.demand, d => +d.qty || 0);
    const value = Object.fromEntries(n.products.map(p => [p.id, +p.value || 0]));
    const by = sum(n.demand, d => (+d.qty || 0) * (value[d.product] || 0)) / Math.max(1, qty) / 900;
    if (!(by > 0) || (by > 0.4 && by < 2.5)) return 1;
    const ten = 10 ** Math.floor(Math.log10(by));
    return +(
      [1, 2, 5, 10].reduce((a, b) => (Math.abs(Math.log(by / ten / b)) < Math.abs(Math.log(by / ten / a)) ? b : a)) *
      ten
    ).toPrecision(1);
  }
  const PER_UNIT = ['dayValue', 'lostSale'];
  const scaled = ([key, text, min, max, step, ...more]) => {
    const by = PER_UNIT.includes(key) ? unitScale() : 1;
    return [key, text, ...[min, max, step].map(v => +(v * by).toPrecision(3)), ...more];
  };
  const slider = (spec, value, attr = 'goal') => sliderOf(scaled(spec), value, attr);
  const sliderOf = ([key, text, min, max, step, read, help], value, attr) =>
    `<label class="control"${help ? ` title="${escape(help)}"` : ''}>${text}<output>${read(value)}</output><input type="range" data-${attr}="${key}" min="${min}" max="${max}" step="${step}" value="${value}"></label>`;

  /* ---------------- goals ---------------- */
  const STYLES = [
    ['Lowest cost', 'The cheapest network that delivers everything', {}],
    ['Fast delivery', n => `90% of demand within ${quick(n)}`, { fastDays: 1.5, fastShare: 90, dayValue: 10 }],
    ['Low carbon', 'Pays up to 400 to avoid a tonne of CO₂', { carbonPrice: 400 }],
    ['Low risk', 'No warehouse carries more than 25%, a quarter stays free', { maxShare: 25, spare: 25 }],
  ];
  const STEERING = [
    'minSites',
    'maxSites',
    'fastDays',
    'fastShare',
    'dayValue',
    'carbonPrice',
    'maxShare',
    'maxCountry',
    'spare',
  ];
  // fast is a quarter less than what counts as on time in this network
  const fastIn = n => Math.max(1, Math.round((+(n || {}).promise || 2) * 1.45) / 2);
  const quick = n => (fastIn(n) === 1 ? 'a day' : fastIn(n) === 1.5 ? 'a day and a half' : `${fastIn(n)} days`);
  // the goals behind a style, for what a unit is worth in this network, and how far apart its places are
  const goalsOf = (set, n = net()) => ({
    ...set,
    ...(set.dayValue && { dayValue: +(set.dayValue * unitScale(n)).toPrecision(3) }),
    ...(set.fastDays && { fastDays: fastIn(n) }),
  });
  const textOf = (text, n = net()) => (typeof text === 'function' ? text(n) : text);
  const isStyle = set => STEERING.every(k => goals()[k] === (goalsOf(set)[k] ?? APP.usual(net())[k]));
  const styleName = () => (STYLES.find(([, , set]) => isStyle(set)) || ['My mix'])[0];
  const setStyle = name => {
    const set = goalsOf(STYLES.find(s => s[0] === name)[2]);
    change(name, s => STEERING.forEach(k => (s.goals[k] = set[k] ?? APP.usual(s.net)[k])), { panels: true });
  };
  const setCount = (n, exactly = true) => {
    const text = !n
      ? 'The model decides how many warehouses'
      : exactly
        ? `Exactly ${n} warehouse${n > 1 ? 's' : ''}`
        : `At most ${n} warehouse${n > 1 ? 's' : ''}`;
    change(text, s => Object.assign(s.goals, { maxSites: n, minSites: exactly ? n : 0 }), { panels: true });
  };
  const dragging = root => root.contains(document.activeElement) && document.activeElement.type === 'range';
  function styles() {
    return `<div class="cards" id="styles">${STYLES.map(([name, text, set]) => `<button class="card" data-style="${name}" aria-pressed="${isStyle(set)}"><b>${name}</b><span>${textOf(text)}</span></button>`).join('')}</div>`;
  }
  function renderGoals() {
    const root = $('#side-goals');
    if (dragging(root)) {
      root.querySelectorAll('[data-style]').forEach((b, i) => b.setAttribute('aria-pressed', isStyle(STYLES[i][2])));
      return;
    }
    const G = goals();
    const options = [0, ...ofType('W').map((_, i) => i + 1)];
    root.innerHTML =
      `<h2>What matters most?</h2>${styles()}<h2>Fine-tune</h2>
      <label class="control">Number of warehouses<select data-count>${options.map(n => `<option value="${n}" ${G.maxSites === n ? 'selected' : ''}>${n ? (G.minSites || G.maxSites !== n ? 'exactly ' : 'at most ') + n : 'model decides'}</option>`).join('')}</select></label>` +
      TARGETS.map(g => slider(g, G[g[0]])).join('');
  }

  /* ---------------- setup: the study, the rules, the market ---------------- */
  const SCOPES = [
    ['all', 'Redesign everything', 'Any warehouse may open or close'],
    ['add', 'Keep what we have', 'Only add new warehouses where they pay'],
    ['fewer', 'Consolidate', 'Only choose which of today’s warehouses to keep'],
  ];
  const setScope = scope => change(SCOPES.find(s => s[0] === scope)[1], s => (s.scope = scope), { panels: true });
  const scopes = () =>
    `<div class="cards one" role="group">${SCOPES.map(([id, name, text]) => `<button class="card" data-scope="${id}" aria-pressed="${S.scenario.scope === id}"><b>${name}</b><span>${text}</span></button>`).join('')}</div>`;
  const RULES = [
    [
      'everyone',
      'Serve every customer',
      'Switch it off to see whom you could leave out: anyone who costs more to serve than the lost sale. That cost is under “Operations and costs”.',
    ],
    [
      'sizes',
      'Let the model pick building sizes',
      'Small, as listed or large for new warehouses; an extension for today’s. Twice the size costs about 1.6 times as much.',
    ],
    [
      'automate',
      'Let the model automate warehouses',
      'Takes money up front, then handling costs less and the building holds a quarter more. The amounts are under “Automation and contract space”.',
    ],
    [
      'rent',
      'Let the model use contract warehouses',
      'A yearly fee and a price per unit instead of a building of your own: cheap to start and for small volumes. Only for new warehouses.',
    ],
    [
      'single',
      'Serve each customer from one warehouse',
      'No customer is split between warehouses. Takes a little longer to solve.',
    ],
  ];
  function renderSetup() {
    const root = $('#side-setup');
    if (dragging(root)) return;
    const G = goals();
    const wasOpen = [...root.querySelectorAll('details')].map(d => d.open);
    root.innerHTML = `<h2>What may change?</h2>${scopes()}
      ${RULES.map(([k, name, text]) => `<label class="switch" title="${escape(text)}"><input type="checkbox" data-rule="${k}" ${G[k] ? 'checked' : ''}><span>${name}</span></label>`).join('')}
      ${slider(['direct', 'Share a source may ship straight to a customer', 0, 100, 10, v => off(v, v + '%', 'none')], G.direct)}
      <details open><summary>Long-term plan</summary><p class="hint">Used by “Is it worth the money?” and “When should we make each move?”</p>${LONG.map(g => slider(g, S.scenario.longTerm[g[0]], 'long')).join('')}</details>
      <details><summary>Market</summary>${MARKET.map(g => slider(g, G[g[0]])).join('')}</details>
      <details><summary>Automation and contract space</summary>${RUNNING.map(g => slider(g, G[g[0]])).join('')}</details>
      <details><summary>Operations and costs</summary>${OPERATIONS.map(g => slider(g, G[g[0]])).join('')}</details>
      <p class="hint">Products, transport, duties and every warehouse and customer can be edited in <button class="link" data-tables>the tables</button>.</p>`;
    wasOpen.forEach((is, i) => (root.querySelectorAll('details')[i].open = is));
  }

  for (const root of ['#side-goals', '#side-setup']) {
    $(root).addEventListener('input', e => {
      const { goal, long } = e.target.dataset;
      const v = +e.target.value;
      const out = e.target.parentElement.querySelector('output');
      if (goal) {
        const [, text, , , , read] = ALL[goal] || [
          0,
          'Straight from the source',
          0,
          0,
          0,
          x => off(x, x + '%', 'none'),
        ];
        out.textContent = read(v);
        change(`${text}: ${read(v)}`, s => (s.goals[goal] = v), { key: 'goal ' + goal });
        renderGoals();
      }
      if (long) {
        out.textContent = LONG.find(g => g[0] === long)[5](v);
        S.scenario.longTerm[long] = long === 'pace' && v > 6 ? 99 : v;
        APP.keep();
        APP.emit('long');
      }
    });
    $(root).addEventListener('change', e => {
      if (e.target.dataset.count != null) setCount(+e.target.value);
      const rule = e.target.dataset.rule;
      if (rule)
        change(
          `${RULES.find(r => r[0] === rule)[1]}: ${e.target.checked ? 'on' : 'off'}`,
          s => (s.goals[rule] = e.target.checked ? 1 : 0),
        );
    });
    $(root).addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.style) setStyle(b.dataset.style);
      if (b.dataset.scope) setScope(b.dataset.scope);
      if (b.dataset.tables != null) APP.dashboard.show('tables');
    });
  }

  /* ---------------- events ---------------- */
  const EVENTS = {
    demand: {
      name: 'Demand change',
      min: -80,
      max: 200,
      step: 5,
      size: 30,
      read: v => signed(v, '%'),
      targets: () => [['', 'Everywhere'], ...ofType('C').map(n => [n.id, 'Around ' + n.id])],
    },
    fuel: { name: 'Freight price', min: -50, max: 150, step: 5, size: 30, read: v => signed(v, '%') },
    labor: { name: 'Labor cost', min: -30, max: 150, step: 5, size: 25, read: v => signed(v, '%') },
    outage: {
      name: 'Warehouse or source down',
      min: 10,
      max: 100,
      step: 5,
      size: 100,
      read: v => v + '% lost',
      targets: () => [...ofType('W'), ...ofType('S')].map(n => [n.id, n.id]),
    },
    storm: {
      name: 'Storm',
      min: 0,
      max: 200,
      step: 10,
      size: 50,
      read: v => `+${v}% freight, +1 day`,
      targets: () => net().nodes.map(n => [n.id, 'Around ' + n.id]),
    },
    tariff: {
      name: 'New tariff',
      min: -10,
      max: 100,
      step: 5,
      size: 25,
      read: v => signed(v, ' pts'),
      targets: () =>
        [
          ...new Set(
            net()
              .nodes.map(n => n.country)
              .filter(Boolean),
          ),
        ].map(c => [c, 'Goods from ' + APP.nation(c)]),
    },
  };
  function defaultTarget(kind) {
    if (kind === 'outage') {
      const busiest =
        ready() &&
        Object.entries(S.plan.sites)
          .filter(([, s]) => s.open)
          .sort((a, b) => b[1].units - a[1].units)[0];
      return busiest ? busiest[0] : (ofType('W')[0] || ofType('S')[0] || {}).id || '';
    }
    if (kind === 'storm')
      return ([...ofType('C')].sort((a, b) => demandOf(b.id) - demandOf(a.id))[0] || net().nodes[0] || {}).id || '';
    if (kind === 'tariff') {
      const homes = new Set([...ofType('W'), ...ofType('C')].map(n => n.country));
      return (ofType('S').find(n => !homes.has(n.country)) || ofType('S')[0] || {}).country || '';
    }
    return '';
  }
  const eventName = e =>
    `${EVENTS[e.kind].name}${e.target ? ', ' + (e.kind === 'tariff' ? APP.nation(e.target) : short(e.target)) : ''}`;
  function addEvent(kind, target, more = {}) {
    const E = EVENTS[kind];
    if (E.targets && !E.targets().length) return;
    const id = Date.now().toString(36) + Math.floor(Math.random() * 1e4);
    const e = {
      id,
      kind,
      target: target ?? defaultTarget(kind),
      size: E.size,
      radius: 600,
      from: 1,
      to: 12,
      on: true,
      ...more,
    };
    change(`${eventName(e)}, ${E.read(e.size)}`, s => s.events.push(e), { panels: true });
    if (!APP.live.on()) showSide('events');
  }
  function surprise() {
    const pick = a => a[Math.floor(Math.random() * a.length)];
    const kind = pick(Object.keys(EVENTS));
    const E = EVENTS[kind];
    const targets = E.targets ? E.targets().map(t => t[0]) : [''];
    const open = (S.plan && S.plan.open) || [];
    const target =
      kind === 'outage' && open.length
        ? pick([...open, ...ofType('S').map(n => n.id)])
        : kind === 'tariff'
          ? defaultTarget(kind)
          : pick(targets);
    const size = kind === 'outage' ? 100 : Math.max(E.step, 10) + Math.round((Math.random() * 60) / E.step) * E.step;
    const from = 1 + Math.floor(Math.random() * 10);
    addEvent(kind, target, { size, ...(Math.random() < 0.4 ? { from, to: Math.min(12, from + 2) } : {}) });
  }
  /* ---------------- situations companies plan for: each one is a ready-made set of events or changes ---------------- */
  const all = more => ({
    id: Math.random().toString(36).slice(2),
    radius: 600,
    from: 1,
    to: 12,
    on: true,
    target: '',
    ...more,
  });
  // they look at the network they are given, so that they can also be part of a study that is still being set up
  const type = (n, t) => n.nodes.filter(x => x.type === t);
  const total = n => sum(n.demand, d => +d.qty || 0);
  const abroad = n => {
    const homes = new Set(type(n, 'C').map(x => x.country));
    return [...new Set(type(n, 'S').map(x => x.country))].filter(c => c && !homes.has(c));
  };
  const bySize = n => {
    const units = {};
    for (const d of n.demand) units[d.customer] = (units[d.customer] || 0) + (+d.qty || 0);
    return type(n, 'C').sort((x, y) => (units[y.id] || 0) - (units[x.id] || 0));
  };
  const biggestSource = n => {
    const sold = id =>
      ready()
        ? sum(
            S.plan.lanes.filter(l => l.from === id),
            l => l.qty,
          )
        : sum(
            n.supply.filter(x => x.supplier === id),
            x => +x.qty || 0,
          );
    return type(n, 'S').sort((x, y) => sold(y.id) - sold(x.id))[0];
  };
  const newName = (n, name) => {
    let id = name;
    for (let i = 2; n.nodes.some(x => x.id === id); i++) id = `${name} ${i}`;
    return id;
  };
  const SITUATIONS = [
    {
      name: 'New tariffs',
      text: 'Everything made in another country costs 25 points more to import',
      fits: n => new Set(n.nodes.map(x => x.country)).size > 1,
      run: s => {
        const from = abroad(s.net).length ? abroad(s.net) : [...new Set(type(s.net, 'S').map(n => n.country))];
        for (const c of from) s.events.push(all({ kind: 'tariff', target: c, size: 25 }));
      },
    },
    {
      name: 'Bring production closer',
      text: 'A new plant near your largest market, at 10% higher production cost. Does it pay?',
      fits: n => type(n, 'C').length && type(n, 'S').length,
      run: ({ net: n }) => {
        const home = bySize(n)[0];
        const id = newName(n, 'Plant ' + home.id);
        n.nodes.push({ id, type: 'S', country: home.country, lat: home.lat + 0.6, lon: home.lon + 0.6 });
        const [wanted, offers] = [n.demand, [...n.supply]];
        for (const p of n.products) {
          const rows = offers.filter(x => x.product === p.id);
          const units = sum(
            wanted.filter(d => d.product === p.id),
            d => d.qty,
          );
          const price = rows.length ? sum(rows, x => x.purchase_price ?? p.value) / rows.length : +p.value;
          if (units)
            n.supply.push({
              supplier: id,
              product: p.id,
              qty: Math.round(units * 0.4),
              purchase_price: Math.round(price * 1.1),
            });
        }
        (n.sources ||= []).push({ id, fixed_cost: Math.round(total(n) * 3), min_share: 0 });
      },
    },
    {
      name: 'Main source stops',
      text: 'The busiest plant or port is down from May to July',
      fits: n => type(n, 'S').length > 1,
      run: s => s.events.push(all({ kind: 'outage', target: biggestSource(s.net).id, size: 100, from: 5, to: 7 })),
    },
    {
      name: 'Fuel shock',
      text: 'Freight costs 40% more all year',
      fits: () => true,
      run: s => s.events.push(all({ kind: 'fuel', size: 40 })),
    },
    {
      name: 'Labor gets scarce',
      text: 'Handling costs 40% more. Is it time to automate or rent?',
      fits: n => type(n, 'W').length,
      run: s => {
        s.events.push(all({ kind: 'labor', size: 40 }));
        Object.assign(s.goals, { automate: 1, rent: 1 });
      },
    },
    {
      name: 'Peak-season storm',
      text: 'Freight doubles around the largest market in November and December',
      fits: n => type(n, 'C').length,
      run: s => s.events.push(all({ kind: 'storm', target: bySize(s.net)[0].id, size: 100, from: 11, to: 12 })),
    },
    {
      name: 'Demand falls',
      text: '20% fewer orders everywhere. Which warehouses still pay?',
      fits: () => true,
      run: s => s.events.push(all({ kind: 'demand', size: -20 })),
    },
    {
      name: 'Buy a competitor',
      text: '35% more demand and three more warehouses. Which of them stay?',
      fits: n => type(n, 'C').length > 5 && type(n, 'W').length,
      run: s => {
        const n = s.net;
        const typical = n.facilities.reduce((a, b) => (+b.capacity > +a.capacity ? b : a));
        const picked = [];
        // the largest markets, each away from the ones picked before it
        const gap = (a, b) => MODEL.straight(a, b);
        for (const c of bySize(n)) if (picked.length < 3 && picked.every(p => gap(p, c) > 400)) picked.push(c);
        const capacity = Math.round(((total(n) * 0.35) / 3) * 1.5);
        for (const c of picked) {
          const id = newName(n, `DC ${c.id} (bought)`);
          n.nodes.push({ id, type: 'W', country: c.country, lat: c.lat - 0.35, lon: c.lon - 0.35 });
          n.facilities.push({
            ...SAMPLES.newSite(
              id,
              1,
              capacity,
              Math.round((capacity * typical.fixed_cost) / typical.capacity),
              typical.handling_cost,
            ),
          });
        }
        for (const d of n.demand) d.qty = Math.round(d.qty * 1.35);
        for (const x of n.supply) x.qty = Math.round(x.qty * 1.35);
        if (s.scope === 'add') s.scope = 'all';
      },
    },
    {
      name: 'Carbon gets a price',
      text: 'Every tonne of freight CO₂ weighs 300 in the plan',
      fits: () => true,
      run: s => (s.goals.carbonPrice = 300),
    },
  ];
  function situation(name) {
    const it = SITUATIONS.find(x => x.name === name);
    if (it && it.fits(net())) change(it.name, it.run, { panels: true });
  }
  function renderEvents() {
    const root = $('#side-events');
    if (dragging(root)) return;
    const months = v =>
      MONTHS.map((m, i) => `<option value="${i + 1}" ${v === i + 1 ? 'selected' : ''}>${m}</option>`).join('');
    const card = e => {
      const E = EVENTS[e.kind];
      const where = E.targets
        ? `<select data-e="target" aria-label="Where">${E.targets()
            .map(([v, t]) => `<option value="${escape(v)}" ${v === e.target ? 'selected' : ''}>${escape(t)}</option>`)
            .join('')}</select>`
        : '';
      return `<div class="event${e.on ? '' : ' off'}" data-id="${escape(e.id)}">
        <div class="event-head"><label><input type="checkbox" data-e="on" ${e.on ? 'checked' : ''}>${E.name}</label><button class="x" data-e="remove" aria-label="Remove this event">×</button></div>
        ${where}<label class="control">Size<output>${E.read(e.size)}</output><input type="range" data-e="size" min="${E.min}" max="${E.max}" step="${E.step}" value="${e.size}"></label>
        <div class="row">From <select data-e="from" aria-label="From">${months(e.from)}</select> to <select data-e="to" aria-label="To">${months(e.to)}</select></div></div>`;
    };
    const list = S.scenario.events;
    root.innerHTML = `${list.length ? `<h2>In effect now</h2>${list.map(card).join('')}<h2>And what if…</h2>` : ''}<div class="cards" id="situations">${SITUATIONS.map(x => `<button class="card" data-situation="${x.name}" ${x.fits(net()) ? '' : 'disabled'}><b>${x.name}</b><span>${x.text}</span></button>`).join('')}</div>
      <h2>Or build your own</h2><p class="hint">All-year events change the plan. Shorter ones hit the monthly costs and the live run.</p>
      <div class="chips" id="addEvent">${Object.entries(EVENTS)
        .map(([k, e]) => `<button class="chip" data-kind="${k}">+ ${e.name}</button>`)
        .join('')}<button class="chip" data-kind="surprise">Surprise me</button></div>`;
  }
  const events = $('#side-events');
  const eventOf = el => S.scenario.events.find(x => x.id === el.closest('.event').dataset.id);
  events.addEventListener('input', e => {
    if (e.target.dataset.e !== 'size') return;
    const ev = eventOf(e.target);
    const v = +e.target.value;
    const text = EVENTS[ev.kind].read(v);
    e.target.parentElement.querySelector('output').textContent = text;
    change(`${eventName(ev)}, ${text}`, () => (ev.size = v), { key: 'event ' + ev.id });
  });
  events.addEventListener('change', e => {
    const t = e.target;
    const k = t.dataset.e;
    if (!k || k === 'size') return;
    const ev = eventOf(t);
    const edit = () => {
      if (k === 'on') ev.on = t.checked;
      else if (k === 'target') ev.target = t.value;
      else {
        ev[k] = +t.value;
        if (ev.to < ev.from) ev[k === 'from' ? 'to' : 'from'] = +t.value;
      }
    };
    change(k === 'on' ? `${eventName(ev)} ${t.checked ? 'on' : 'off'}` : `Changed the event`, edit, { panels: true });
  });
  events.addEventListener('click', e => {
    const ready = e.target.closest('[data-situation]');
    if (ready) return situation(ready.dataset.situation);
    const { kind, e: act } = e.target.dataset;
    if (kind === 'surprise') return net().nodes.length ? surprise() : undefined;
    if (kind) return addEvent(kind);
    if (act !== 'remove') return;
    const ev = eventOf(e.target);
    change(`Removed the event ${eventName(ev)}`, s => (s.events = s.events.filter(x => x !== ev)), { panels: true });
  });

  /* ---------------- tabs ---------------- */
  function showSide(name) {
    for (const b of document.querySelectorAll('#sideTabs button'))
      b.setAttribute('aria-selected', b.dataset.side === name);
    for (const el of document.querySelectorAll('.side-body')) el.hidden = el.id !== 'side-' + name;
  }
  $('#sideTabs').addEventListener('click', e => e.target.dataset.side && showSide(e.target.dataset.side));

  const render = () => {
    renderGoals();
    renderSetup();
    renderEvents();
  };
  APP.on('panels', render);
  return {
    render,
    showSide,
    addEvent,
    eventName,
    EVENTS,
    STYLES,
    STEERING,
    textOf,
    SCOPES,
    SITUATIONS,
    situation,
    styleName,
    setStyle,
    goalsOf,
    setScope,
    setCount,
    event: all,
    settings: () => Object.values(ALL).map(([k, t, , , , read]) => [t, String(read(goals()[k]))]),
  };
})();
