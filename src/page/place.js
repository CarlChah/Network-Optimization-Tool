// The map on the page: dragging, adding and removing places, the panel that edits the selected one, and the legend.
APP.place = (() => {
  const { $, S, change, net, node, facility, ofType, demandOf, modeOf, unit, short, sum, shown } = APP;
  const { escape, number, money, MONTHS, percent, price } = CHARTS;
  const COLORS = NetworkMap.COLORS;

  /* ---------------- adding, removing, renaming ---------------- */
  function uniqueName(name) {
    let id = name;
    for (let i = 2; node(id); i++) id = `${name} ${i}`;
    return id;
  }
  const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];
  function nameFor(type, lat, lon) {
    const near = SAMPLES.CITIES.map(c => ({ c, d: MODEL.straight(c, { lat, lon }) })).sort((a, b) => a.d - b.d)[0];
    const at = `${number(Math.abs(lat), 1)}${lat < 0 ? 'S' : 'N'} ${number(Math.abs(lon), 1)}${lon < 0 ? 'W' : 'E'}`;
    const name = near.d < 90 ? near.c.name : near.d < 420 ? 'near ' + near.c.name : at;
    return { id: uniqueName({ W: 'DC ', S: 'Plant ', C: '' }[type] + name), city: near.d < 90 ? near.c : null };
  }
  // a new site costs what the usual one costs, in the US at the rents and wages of its own place
  const newCost = (sites, at) => {
    const usual = middle(sites.map(f => +f.fixed_cost / LOCAL.running(node(f.id) || at)));
    return usual ? Math.round((usual * LOCAL.running(at)) / 1000) * 1000 : undefined;
  };
  function add(type, lat, lon, name) {
    const { id: near, city } = nameFor(type, lat, lon);
    const id = name ? uniqueName(name) : near;
    const nearest = [...net().nodes].sort(
      (a, b) => MODEL.straight(a, { lat, lon }) - MODEL.straight(b, { lat, lon }),
    )[0];
    const country = NetworkMap.countryAt(APP.BASEMAP, lat, lon) || (nearest ? nearest.country : '');
    change(`Added ${id}`, s => {
      const { net } = s;
      net.nodes.push({ id, type, country, lat, lon });
      if (type === 'W') {
        const sites = net.facilities;
        net.facilities.push(
          SAMPLES.newSite(id, 0, middle(sites.map(f => +f.capacity)), newCost(sites, { lat, lon, country })),
        );
      }
      if (type === 'C') {
        const others = ofType('C')
          .filter(n => n.id !== id)
          .map(n => demandOf(n.id));
        const perPerson =
          sum(net.demand, d => d.qty) /
          Math.max(
            1,
            sum(ofType('C'), n => (SAMPLES.CITIES.find(c => c.name === n.id) || { pop: 0 }).pop),
          );
        const typical = middle(others) || 10000;
        const size = city && others.length ? Math.max(100, Math.round((city.pop * perPerson) / 100) * 100) : typical;
        net.demand.push(...SAMPLES.newDemand(id, Number.isFinite(size) ? size : typical, net.products));
      }
      if (type === 'S')
        for (const p of net.products) {
          const prices = net.supply
            .filter(x => x.product === p.id && x.purchase_price != null)
            .map(x => +x.purchase_price);
          const wanted =
            sum(
              net.demand.filter(d => d.product === p.id),
              d => d.qty,
            ) || 100000;
          net.supply.push({
            supplier: id,
            product: p.id,
            qty: Math.max(100, Math.round(wanted / 200) * 100),
            purchase_price: Math.round(prices.length ? sum(prices) / prices.length : (+p.value || 0) * 0.9),
          });
        }
    });
    setTool('move');
    select(id);
    return id;
  }
  function remove(id) {
    change(
      `Removed ${id}`,
      s => {
        const n = s.net;
        n.nodes = n.nodes.filter(x => x.id !== id);
        n.facilities = n.facilities.filter(x => x.id !== id);
        n.demand = n.demand.filter(x => x.customer !== id);
        n.supply = n.supply.filter(x => x.supplier !== id);
        for (const k of ['sizes', 'offers', 'rates', 'sources', 'current'])
          if (n[k]) n[k] = n[k].filter(r => ![r.site, r.from, r.to, r.id, r.customer].includes(id));
        s.blocked = s.blocked.filter(b => !b.split('|').includes(id));
        s.events = s.events.filter(e => e.target !== id);
        delete s.sites[id];
      },
      { panels: true },
    );
    select(null);
  }
  function rename(id, to) {
    to = to.trim().replace(/\|/g, '/');
    if (!to || to === id || node(to)) return renderInspector();
    change(
      `Renamed ${id} to ${to}`,
      s => {
        const swap = (rows, ...keys) => (rows || []).forEach(r => keys.forEach(k => r[k] === id && (r[k] = to)));
        const n = s.net;
        swap(n.nodes, 'id');
        swap(n.facilities, 'id');
        swap(n.demand, 'customer');
        swap(n.supply, 'supplier');
        swap(n.sizes, 'site');
        swap(n.offers, 'site');
        swap(n.rates, 'from', 'to');
        swap(n.sources, 'id');
        swap(n.current, 'customer', 'site');
        swap(s.events, 'target');
        s.blocked = s.blocked.map(b =>
          b
            .split('|')
            .map(x => (x === id ? to : x))
            .join('|'),
        );
        if (s.sites[id]) {
          s.sites[to] = s.sites[id];
          delete s.sites[id];
        }
      },
      { panels: true },
    );
    select(to);
  }
  const MODE_TEXT = {
    auto: id => `${short(id)} is up to the model again`,
    open: id => `Kept ${short(id)} open`,
    closed: id => `Closed ${short(id)}`,
  };
  const setMode = (id, mode) =>
    change(MODE_TEXT[mode](id), s => {
      if (mode === 'auto') delete s.sites[id];
      else s.sites[id] = mode;
    });
  function setDemand(id, total) {
    const rows = net().demand.filter(d => d.customer === id);
    const now = sum(rows, d => d.qty);
    if (now > 0) return rows.forEach(d => (d.qty = Math.round((d.qty * total) / now)));
    for (const n of SAMPLES.newDemand(id, total, net().products)) {
      const row = rows.find(d => d.product === n.product);
      if (row) row.qty = n.qty;
      else net().demand.push(n);
    }
  }
  const toggleLane = key => {
    const closed = S.scenario.blocked.includes(key);
    const name = key.split('|').map(short).join(' to ');
    change(`${closed ? 'Reopened' : 'Closed'} the lane ${name}`, s => {
      s.blocked = closed ? s.blocked.filter(b => b !== key) : [...s.blocked, key];
    });
  };

  /* ---------------- the map itself ---------------- */
  let beyond = 0; // customers far from all others, left out of the picture until Fit is pressed again
  const map = NetworkMap.create($('#map'), APP.BASEMAP, {
    beyond(count) {
      beyond = count;
      renderLegend();
    },
    drag(id, lat, lon) {
      const move = () => Object.assign(node(id), { lat, lon });
      change(`Moved ${short(id)}`, move, { key: 'drag ' + id, quick: true });
      APP.dragging();
    },
    drop(id) {
      const n = node(id);
      if (!n) return;
      const country = NetworkMap.countryAt(APP.BASEMAP, n.lat, n.lon);
      if (country && n.type !== 'S') n.country = country;
      APP.release(`Moved ${short(id)}`);
      renderInspector();
    },
    add,
    select: id => select(id),
    hover(hit, x, y) {
      const tip = $('#tip');
      tip.hidden = !hit;
      if (!hit) return;
      tip.innerHTML = hit.node
        ? `<b>${escape(hit.node.id)}</b><br>${about(hit.node)}`
        : `<b>${escape(short(hit.lane.from))} to ${escape(short(hit.lane.to))}</b><br>${aboutLane(hit.lane.key)}`;
      const box = $('#map');
      tip.style.left = Math.min(x + 14, box.clientWidth - tip.offsetWidth - 6) + 'px';
      tip.style.top = Math.min(y + 14, box.clientHeight - tip.offsetHeight - 6) + 'px';
    },
  });
  const span = () => (S.month ? `in ${MONTHS[S.month - 1]}` : 'a year');
  function sync() {
    const most = Math.max(1, ...ofType('C').map(n => demandOf(n.id)));
    const now = e => (S.month ? S.month >= e.from && S.month <= e.to : MODEL.allYear(e));
    const down = new Set(
      S.scenario.events.filter(e => e.on !== false && e.kind === 'outage' && e.size >= 99 && now(e)).map(e => e.target),
    );
    const nodes = net().nodes.map(n => ({
      ...n,
      size: n.type === 'C' ? demandOf(n.id) / most : 0,
      locked: n.type !== 'C' && modeOf(n.id) !== 'auto',
      down: down.has(n.id),
    }));
    map.setNodes(nodes, S.scenario.blocked);
  }

  let looking = null;
  let held = null; // { plan }: what the opening of a new network shows, whatever else happens
  const seen = () => (held ? held.plan : looking ? looking.plan : shown()); // the plan on the map

  /* ---------------- coloring the customers ---------------- */
  const TURN_STEPS = ['over a day sooner', 'sooner', 'about the same', 'later', 'over a day later'];
  function paint() {
    const by = $('#paint').value;
    const p = seen();
    if (!by || !p) {
      map.paint(null);
      return null;
    }
    if (by === 'days') {
      const of = {};
      const steps = APP.daySteps();
      for (const [id, c] of Object.entries(p.customers))
        if (c.days != null) of[id] = steps.filter(s => c.days > s + 1e-9).length;
      map.paint({ of });
      return [`up to ${steps[0]} day${steps[0] > 1 ? 's' : ''}`, ...steps.slice(1).map((s, i) => `${steps[i]} to ${s}`), `over ${steps[3]} days`]; // prettier-ignore
    }
    if (by === 'change') {
      if (!S.today || !S.today.lanes) {
        map.paint(null);
        return null;
      }
      const step = d => (d <= -1 ? 0 : d <= -DECISION.NOTICED ? 1 : d < DECISION.NOTICED ? 2 : d < 1 ? 3 : 4);
      const { rows } = DECISION.noticed(S.today, p);
      map.paint({ of: Object.fromEntries(rows.map(c => [c.id, step(c.is - c.was)])), colors: COLORS.turn });
      return TURN_STEPS;
    }
    const rows = ANALYSIS.costToServe(p);
    const sorted = rows.map(r => r.each).sort((a, b) => a - b);
    const cut = [0.2, 0.4, 0.6, 0.8].map(q => sorted[Math.floor(q * sorted.length)]);
    map.paint({ of: Object.fromEntries(rows.map(r => [r.id, cut.filter(c => r.each >= c).length])) });
    return [`under ${money(cut[0])}`, money(cut[0]), money(cut[1]), money(cut[2]), `over ${money(cut[3])} a unit`];
  }
  $('#paint').addEventListener('change', () => renderLegend());
  function renderLegend() {
    const steps = paint();
    const colors = $('#paint').value === 'change' ? COLORS.turn : COLORS.scale;
    const mark = body => `<svg viewBox="0 0 16 16" width="15" height="15">${body}</svg>`;
    const house = (fill, line) =>
      mark(`<path d="M8 2l6 4.6V14H2V6.6z" fill="${fill}" stroke="${line}" stroke-width="1.4"/>`);
    const direct = ready() && S.plan.direct > 0;
    const items = [
      [house(COLORS.out, '#dcebfd'), 'Warehouse, ring shows how full'],
      ...(seen() && Object.values(seen().sites || {}).some(s => s.open && s.way === 'contract')
        ? [[house('#12304f', COLORS.out), 'Contract warehouse']]
        : []),
      ...(seen() && Object.values(seen().sites || {}).some(s => s.open && s.way === 'automated')
        ? [
            [
              mark(
                `<path d="M8 2l6 4.6V14H2V6.6z" fill="${COLORS.out}" stroke="#dcebfd" stroke-width="1.4"/><path d="M9 5.5L5.6 9.6h2.2L7 13l3.6-4.4H8.4z" fill="#fff"/>`,
              ),
              'Automated',
            ],
          ]
        : []),
      [house('none', COLORS.muted), 'Not used'],
      [mark(`<path d="M8 2l6 11H2z" fill="${COLORS.in}"/>`), 'Source'],
      ...(steps ? [] : [[mark(`<circle cx="8" cy="8" r="4.5" fill="${COLORS.ink}"/>`), 'Customer']]),
      [mark(`<path d="M0 8h16" stroke="${COLORS.in}" stroke-width="3"/>`), 'Into warehouses'],
      [mark(`<path d="M0 8h16" stroke="${COLORS.out}" stroke-width="3"/>`), 'To customers'],
      ...(direct
        ? [[mark(`<path d="M0 8h16" stroke="${COLORS.direct}" stroke-width="3"/>`), 'Straight from the source']]
        : []),
      ...(steps || []).map((text, i) => [mark(`<circle cx="8" cy="8" r="5" fill="${colors[i]}"/>`), text]),
    ];
    $('#legend').innerHTML =
      items.map(([i, t]) => `<span>${i}${escape(t)}</span>`).join('') +
      (beyond ? `<span>${beyond} customer${beyond > 1 ? 's' : ''} farther out: press Fit</span>` : '');
  }
  const ready = APP.ready;

  /* ---------------- what to say about a place or a lane ---------------- */
  function about(n) {
    const live = APP.live && APP.live.about(n);
    if (live) return live;
    const p = seen();
    const u = escape(unit());
    if (n.type === 'C') {
      const c = p && p.customers[n.id];
      if (!c) return `${number(demandOf(n.id))} ${u} a year`;
      const from = c.from.length
        ? `From ${c.from.map(short).map(escape).join(' and ')}, ${number(c.days, 1)} days`
        : 'Not served';
      const missing = c.served < c.demand * 0.999 ? `<br>${number(c.demand - c.served)} not delivered` : '';
      return `${number(c.demand)} ${u} ${span()}<br>${from}${missing}`;
    }
    if (n.type === 'S') {
      const out = p
        ? sum(
            p.lanes.filter(l => l.from === n.id),
            l => l.qty,
          )
        : 0;
      const can = sum(
        net().supply.filter(s => s.supplier === n.id),
        s => s.qty,
      );
      return `Ships ${number(out)} ${u} ${span()}${S.month ? '' : ` of ${number(can)} available`}`;
    }
    const s = p && p.sites[n.id];
    if (!s) return '';
    if (s.offline) return 'Down because of an event';
    if (s.open) {
      const size =
        s.size === 'as listed'
          ? ''
          : `<br>${s.way === 'contract' ? 'Contract warehouse' : s.size === 'automated' ? 'Automated' : `Size: ${escape(s.size)}`}, room for ${number(s.capacity)} a year`;
      return `Handles ${number(s.units)} ${u} ${span()}, ${percent(s.used)} full<br>Serves ${s.customers} customer${s.customers === 1 ? '' : 's'}${size}`;
    }
    if (modeOf(n.id) === 'closed') return 'Closed by you';
    return S.scenario.scope === 'fewer' && !s.existing
      ? 'New warehouses are not allowed in this setup'
      : 'Not used: the plan is better without it';
  }
  function aboutLane(key) {
    const p = seen();
    const rows = p ? p.lanes.filter(l => l.from + '|' + l.to === key) : [];
    if (!rows.length) return S.scenario.blocked.includes(key) ? 'Closed by you' : 'Not used in this plan';
    const q = sum(rows, l => l.qty);
    const modes = [...new Set(rows.map(l => l.mode))].map(escape).join(' and ');
    const each = sum(rows, l => l.qty * l.freight) / q;
    return `${number(q)} ${escape(unit())} ${span()} by ${modes}<br>${number(APP.far().show.far(rows[0].km))} ${APP.far().unit}, ${number(sum(rows, l => l.qty * l.days) / q, 1)} days, ${price(each, each < 10 ? 2 : 0)} freight each${rows[0].stops ? `<br>On a round with ${rows[0].stops - 1} other${rows[0].stops > 2 ? 's' : ''}` : ''}`;
  }

  /* ---------------- selecting and editing ---------------- */
  function select(id) {
    S.selected = id;
    map.select(id);
    renderInspector();
    const at = id && map.screen(id);
    $('#inspector').classList.toggle('left', !!at && at[0] > $('#map').clientWidth - 330);
  }
  const HINTS = {
    W: 'Click the map to add a warehouse',
    C: 'Click the map to add a customer',
    S: 'Click the map to add a source',
  };
  function setTool(tool) {
    map.tool(tool);
    for (const b of document.querySelectorAll('#tools button')) b.setAttribute('aria-pressed', b.dataset.tool === tool);
    $('#toolHint').hidden = tool === 'move';
    $('#toolHint').textContent = HINTS[tool] || '';
  }

  const CLOSE = '<button class="x" data-do="close" aria-label="Close">×</button>';
  const field = (name, value, label, step = 1) =>
    `<label for="i-${name}">${label}</label><input type="number" id="i-${name}" data-field="${name}" value="${value ?? 0}" min="0" step="${step}">`;
  const choice = (id, names) =>
    `<div class="seg" role="group" aria-label="Status">${Object.entries(names)
      .map(([v, t]) => `<button data-mode="${v}" aria-pressed="${modeOf(id) === v}">${t}</button>`)
      .join('')}</div>`;
  // what space and people cost around a site, to hold its running cost against
  function going(n) {
    const here = LOCAL.at(n);
    if (!here) return '';
    const off = v => `${v < 0.995 ? '−' : '+'}${percent(Math.abs(v - 1))}`;
    const more = `Warehouse rent ${here.market ? 'here' : 'in the markets of this state'}: about ${price(here.perFoot, 2)} a square foot a year (Cushman & Wakefield, 2nd quarter 2026, asking rent). Wages in the state: ${price(here.perHour, 2)} an hour (US Bureau of Labor Statistics, May 2025, median for hand movers).`;
    return `<p class="hint going" title="${escape(more)}">Rent ${off(here.rent)}, wages ${off(here.wage)} against the US</p>`;
  }
  function renderInspector() {
    const box = $('#inspector');
    const id = S.selected;
    box.hidden = !id;
    if (!id) return;
    const n = node(id);
    if (!n) return renderLane(id);
    const head = `<header><input type="text" data-do="rename" value="${escape(id)}" aria-label="Name">${CLOSE}</header><p data-live></p>`;
    const foot = extra =>
      `<div class="actions">${extra}<button class="btn small" data-do="remove">Remove</button></div>`;
    if (APP.live && APP.live.on()) {
      box.innerHTML = `<header><b>${escape(id)}</b>${CLOSE}</header><p data-live></p>${n.type === 'C' ? '' : `<div class="actions"><button class="btn small" data-do="disturb">${APP.live.isBroken(id) ? 'Bring it back' : 'Take it down now'}</button></div>`}`;
      return liveInspector();
    }
    if (n.type === 'W') {
      const f = facility(id);
      const oneOff = +f.existing
        ? field('close_cost', f.close_cost, 'Cost to close ($)', 50000) + field('lease', f.lease, 'Lease left (years)')
        : field('open_cost', f.open_cost, 'Cost to open ($)', 50000);
      box.innerHTML =
        head +
        choice(id, { auto: 'Model decides', open: 'Keep open', closed: 'Close' }) +
        `<div class="grid2">${field('capacity', f.capacity, 'Capacity a year', 5000)}${field('fixed_cost', f.fixed_cost, 'Running cost a year ($)', 50000)}${oneOff}${field('handling_cost', f.handling_cost, 'Handling per unit ($)', 0.1)}
        <label for="i-existing">Runs today</label><input type="checkbox" id="i-existing" data-field="existing" ${+f.existing ? 'checked' : ''}></div>${going(n)}` +
        foot(
          '<button class="btn small" data-do="why"></button><button class="btn small" data-do="outage">Take it down</button>',
        );
    } else if (n.type === 'C') {
      const q = demandOf(id);
      const top = Math.max(q * 3, 1000);
      box.innerHTML =
        head +
        `<label class="control">Demand a year<output data-out>${number(q)}</output><input type="range" data-do="demand" min="0" max="${top}" step="${Math.max(1, Math.round(top / 200))}" value="${q}"></label>
        <div class="grid2"><label for="i-days">Promised within (days, 0 = none)</label><input type="number" id="i-days" data-node="max_days" min="0" step="0.5" value="${n.max_days || 0}">
        <label for="i-orders">Deliveries a week (0 = usual)</label><input type="number" id="i-orders" data-node="orders_per_week" min="0" step="1" value="${n.orders_per_week || 0}"></div>` +
        foot('<button class="btn small" data-do="storm">Storm here</button>');
    } else {
      const terms = (net().sources || []).find(s => s.id === id) || {};
      const rows = net().products.map((p, i) => {
        const s = net().supply.find(x => x.supplier === id && x.product === p.id) || {};
        const input = (key, label, step, value) =>
          `<label for="i-${key}${i}">${escape(p.id)} ${label}</label><input type="number" id="i-${key}${i}" data-supply="${key}" data-product="${escape(p.id)}" min="0" step="${step}" value="${value}">`;
        return (
          input('qty', 'a year', 1000, s.qty || 0) +
          input('purchase_price', MONEY.words('price ($)'), 5, s.purchase_price ?? p.value ?? 0)
        );
      });
      box.innerHTML =
        head +
        choice(id, { auto: 'Model decides', open: 'Always buy', closed: 'Do not use' }) +
        `<div class="grid2">${rows.join('')}
        <label for="i-contract">${MONEY.words('Contract cost a year ($)')}</label><input type="number" id="i-contract" data-terms="fixed_cost" min="0" step="50000" value="${terms.fixed_cost || 0}">
        <label for="i-least">Least we must take (%)</label><input type="number" id="i-least" data-terms="min_share" min="0" max="100" step="5" value="${terms.min_share || 0}">
        <label for="i-country">Goods come from (country)</label><input type="text" id="i-country" data-do="country" maxlength="20" value="${escape(APP.nation(n.country))}"></div>` +
        foot('<button class="btn small" data-do="outage">Take it down</button>');
    }
    liveInspector();
  }
  function renderLane(id) {
    const [a, b] = id.split('|');
    if (!node(a) || !node(b)) return select(null);
    const closed = S.scenario.blocked.includes(id);
    $('#inspector').innerHTML =
      `<header><b>${escape(short(a))} to ${escape(short(b))}</b>${CLOSE}</header><p data-live></p><div class="actions"><button class="btn small" data-do="lane">${closed ? 'Reopen this lane' : 'Close this lane'}</button></div>`;
    liveInspector();
  }
  function liveInspector() {
    const p = $('#inspector [data-live]');
    if (!p || !S.selected) return;
    const n = node(S.selected);
    p.innerHTML = n ? about(n) : aboutLane(S.selected);
    const why = $('#inspector [data-do=why]');
    if (!why) return;
    const site = ready() && S.plan.sites[S.selected];
    why.hidden = !site;
    why.textContent = site && site.open ? 'Why?' : 'Why not?';
  }

  $('#inspector').addEventListener('click', e => {
    const b = e.target.closest('button');
    const id = S.selected;
    if (!b || !id) return;
    if (b.dataset.mode) {
      setMode(id, b.dataset.mode);
      return renderInspector();
    }
    const act = b.dataset.do;
    if (act === 'close') select(null);
    if (act === 'remove') remove(id);
    if (act === 'lane') toggleLane(id);
    if (act === 'outage' || act === 'storm') APP.panels.addEvent(act, id);
    if (act === 'why') APP.questions.why(id);
    if (act === 'disturb') APP.live.disturb(id);
    if (act === 'lane' || act === 'disturb') renderInspector();
  });
  $('#inspector').addEventListener('input', e => {
    if (e.target.dataset.do !== 'demand') return;
    const v = +e.target.value;
    const id = S.selected;
    $('#inspector [data-out]').textContent = number(v);
    change(`${id} demand set to ${number(v)}`, () => setDemand(id, v), { key: 'demand ' + id });
  });
  $('#inspector').addEventListener('change', e => {
    const t = e.target;
    const id = S.selected;
    const v = Math.max(0, +t.value || 0);
    if (t.dataset.do === 'rename') return rename(id, t.value);
    if (t.dataset.do === 'country') {
      const country = TEMPLATE.country(t.value);
      return change(
        `${short(id)} now ships from ${country ? APP.nation(country) : 'an unnamed country'}`,
        () => (node(id).country = country),
        { panels: true },
      );
    }
    if (t.dataset.field === 'existing') {
      change(
        `${short(id)} ${t.checked ? 'runs' : 'does not run'} today`,
        () => (facility(id).existing = t.checked ? 1 : 0),
      );
      return renderInspector();
    }
    if (t.dataset.field) change(`Changed ${short(id)}`, () => (facility(id)[t.dataset.field] = v));
    if (t.dataset.node) change(`Changed ${short(id)}`, () => (node(id)[t.dataset.node] = v || undefined));
    if (t.dataset.terms)
      change(`Changed the contract with ${short(id)}`, s => {
        const list = (s.net.sources ||= []);
        let row = list.find(x => x.id === id);
        if (!row) list.push((row = { id, fixed_cost: 0, min_share: 0 }));
        row[t.dataset.terms] = v;
      });
    if (t.dataset.supply)
      change(`Changed ${short(id)}`, s => {
        const product = t.dataset.product;
        let row = s.net.supply.find(x => x.supplier === id && x.product === product);
        if (!row) {
          const price = +s.net.products.find(p => p.id === product).value || 0;
          s.net.supply.push((row = { supplier: id, product, qty: 0, purchase_price: price }));
        }
        row[t.dataset.supply] = v;
      });
  });

  /* ---------------- buttons around the map ---------------- */
  $('#tools').addEventListener('click', e => {
    const t = e.target.dataset.tool;
    if (!t) return;
    setTool(t);
    if (t !== 'move') select(null);
  });
  $('#zoomIn').addEventListener('click', () => map.zoom(1.4));
  $('#zoomOut').addEventListener('click', () => map.zoom(1 / 1.4));
  $('#zoomFit').addEventListener('click', () => map.fit(beyond > 0));
  const motion = v => $('#flows').setAttribute('aria-pressed', map.motion(v));
  $('#flows').addEventListener('click', () => motion(!map.motion()));
  motion();

  APP.on('scenario', sync);
  APP.on('panels', renderInspector);
  APP.on('load', () => {
    looking = null;
    note('');
    map.setPlan(null);
    map.select(null);
    map.ghosts([]);
    sync();
    map.fit();
  });
  function refresh(slow) {
    map.setPlan(seen(), slow === true);
    sync();
    renderLegend();
    liveInspector();
  }
  // show another plan on the map for a while, such as a year of the long-term plan
  function look(plan, text, { slow = false, back = true } = {}) {
    if (!plan && !looking) return;
    looking = plan ? { plan } : null;
    note(plan ? text + (back ? '<button class="btn small" data-back>Back to the best plan</button>' : '') : '');
    refresh(slow);
    APP.emit('looking');
  }
  // a line in the middle of the map
  function note(html) {
    $('#looking').hidden = !html;
    $('#looking').innerHTML = html;
  }
  function hold(what, slow) {
    held = what;
    refresh(slow);
  }
  $('#looking').addEventListener('click', e => e.target.dataset.back !== undefined && APP.emit('look', null));
  APP.on('plan', () => {
    look(null);
    refresh();
  });
  APP.on('month', refresh);
  setTool('move');

  return {
    map,
    look,
    lookingAt: () => looking && looking.plan,
    note,
    hold,
    add,
    addAt: add,
    remove,
    setMode,
    setDemand,
    toggleLane,
    select,
    setTool,
    uniqueName,
    renderInspector,
    liveInspector,
    span,
  };
})();
