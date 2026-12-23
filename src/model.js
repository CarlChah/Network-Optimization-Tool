// The one model behind the tool. Whatever is on the map, plus the goals and the events that are switched on,
// becomes a single mixed-integer program: which sites to run, and how every product flows from sources through
// sites to customers. Nothing is ever "infeasible": demand that cannot be met is left over at a stated cost, and
// the plan says why.
//
//   scenario = { net, goals, sites: {id: 'auto'|'open'|'closed'}, blocked: ['from|to'], events: [...] }
//   MODEL.solve(scenario)            the best network for a year
//   MODEL.solve(scenario, { fixed }) the best flows for a given set of open sites
//   MODEL.year(scenario, openIds)    twelve monthly flow plans with those sites, season and events included
//   MODEL.curve(scenario)            the best plan for each number of sites
//   MODEL.lp(scenario)               the same problem as text for a desktop solver
const MODEL = (() => {
  const MILP = typeof NET_MILP !== 'undefined' ? NET_MILP : require('./solver.js');
  const key = (...parts) => parts.join('|');
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const HOLDING_RATE = 0.25; // yearly cost of holding stock, as a share of its value
  const ROAD_FACTOR = 1.2; // road km per straight-line km
  const MISSED_TARGET_COST = 400; // steering cost per unit short of the delivery target (below any lost sale)

  const GOALS = {
    demand: 1,
    freight: 1,
    inbound: 0.65,
    fixed: 1, // multipliers on the data
    maxSites: 0,
    minSites: 0, // 0 = no limit
    fastDays: 2,
    fastShare: 0, // "fastShare % of demand delivered within fastDays"
    dayValue: 0,
    carbonPrice: 0, // $ per unit-day and $ per tonne: steer the plan, not booked as cost
    maxShare: 100,
    spare: 10, // most demand through one site, capacity kept free (%)
    lostSale: 1500,
    years: 5, // $ per unit not delivered, years to spread opening and closing costs
    season: 1, // strength of the seasonal swing in the monthly run
  };
  // share of an average month, a consumer-goods year with a November peak
  const SEASON = [0.86, 0.85, 0.93, 0.95, 0.98, 0.98, 0.96, 1.0, 1.05, 1.12, 1.24, 1.08];

  const km = (a, b) => {
    const rad = Math.PI / 180,
      h =
        Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
        Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
    return ROAD_FACTOR * 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  };

  /* ---------------- events ---------------- */
  // An event is { kind, target, size, radius, from, to, on }. Months run 1 to 12; an event that covers the whole year
  // changes the yearly plan, a shorter one only the months it covers in the monthly run.
  const allYear = e => (e.from || 1) <= 1 && (e.to || 12) >= 12;
  const active = (e, month) => e.on !== false && (month ? month >= (e.from || 1) && month <= (e.to || 12) : allYear(e));
  function conditions(scenario, month) {
    const N = Object.fromEntries(scenario.net.nodes.map(n => [n.id, n]));
    const events = (scenario.events || []).filter(e => active(e, month));
    const of = kind => events.filter(e => e.kind === kind);
    const near = (e, n) => !e.target || (N[e.target] && n && km(N[e.target], n) <= (e.radius || 600) * ROAD_FACTOR);
    const product = (list, f) => list.reduce((p, e) => p * f(e), 1);
    return {
      N,
      demand: customer =>
        product(
          of('demand').filter(e => near(e, N[customer])),
          e => 1 + e.size / 100,
        ),
      freight: (from, to) =>
        product(of('fuel'), e => 1 + e.size / 100) *
        product(
          of('storm').filter(e => near(e, N[from]) || near(e, N[to])),
          e => 1 + e.size / 100,
        ),
      delay: (from, to) => (of('storm').some(e => near(e, N[from]) || near(e, N[to])) ? 1 : 0),
      output: node =>
        product(
          of('outage').filter(e => e.target === node),
          e => 1 - e.size / 100,
        ),
      duty: (from, to) =>
        from === to
          ? 0
          : sum(
              of('tariff').filter(e => e.target === from),
              e => e.size / 100,
            ),
    };
  }

  /* ---------------- scenario -> numbers ---------------- */
  function prepare(scenario, { month = 0, fixed = null } = {}) {
    const { net } = scenario,
      goals = { ...GOALS, ...scenario.goals },
      C = conditions(scenario, month),
      N = C.N;
    const ids = type => net.nodes.filter(n => n.type === type).map(n => n.id);
    const sources = ids('S'),
      customers = ids('C'),
      products = net.products.map(p => p.id),
      P = Object.fromEntries(net.products.map(p => [p.id, p]));
    const period = month ? 1 / 12 : 1,
      season = month ? 1 + (SEASON[month - 1] - 1) * goals.season : 1;
    const F = Object.fromEntries(net.facilities.map(f => [f.id, f])),
      mode = scenario.sites || {},
      blocked = new Set(scenario.blocked || []);
    const value = k => +P[k].value || 0,
      use = k => +P[k].capacity_use || 1,
      factor = k => +P[k].cost_factor || 1;

    const demand = {};
    for (const d of net.demand)
      if (N[d.customer] && P[d.product])
        demand[key(d.customer, d.product)] =
          (demand[key(d.customer, d.product)] || 0) + d.qty * goals.demand * C.demand(d.customer) * period * season;
    const supply = {},
      price = {},
      cheapest = {};
    for (const s of net.supply)
      if (N[s.supplier] && P[s.product]) {
        const at = key(s.supplier, s.product);
        supply[at] = (supply[at] || 0) + s.qty * C.output(s.supplier) * period * (month ? 1.25 : 1); // sources can run up to 25% above their average month
        price[at] = s.purchase_price != null && s.purchase_price !== '' ? +s.purchase_price : value(s.product);
        cheapest[s.product] = Math.min(cheapest[s.product] ?? Infinity, price[at]);
      }

    const sites = ids('W')
      .filter(l => F[l])
      .map(l => {
        const f = F[l],
          offline = C.output(l) <= 0.01,
          existing = +f.existing ? 1 : 0;
        const state = fixed ? (fixed.includes(l) ? 'open' : 'closed') : mode[l] || 'auto';
        return {
          id: l,
          existing,
          offline,
          state: offline ? 'closed' : state,
          capacity: +f.capacity * C.output(l) * period,
          usable: +f.capacity * C.output(l) * period * (month ? 1 : 1 - goals.spare / 100), // the spare is there to absorb the months above average
          fixed: (+f.fixed_cost || 0) * goals.fixed * period,
          change: ((existing ? -(+f.close_cost || 0) : +f.open_cost || 0) / goals.years) * period,
          handling: +f.handling_cost || 0,
        };
      });

    // the best way to run each lane: the mode with the lowest freight + time + carbon cost
    const carbon = goals.carbonPrice / 1000,
      duties = net.duties || [];
    const duty = (a, b, k) => {
      const from = N[a].country,
        to = N[b].country;
      if (!from || !to || from === to) return 0;
      const d =
        duties.find(x => x.from_country === from && x.to_country === to && x.product === k) ||
        duties.find(x => x.from_country === from && x.to_country === to && !x.product);
      return value(k) * ((d ? +d.rate || 0 : 0) + C.duty(from, to)) + (d ? +d.fee || 0 : 0);
    };
    const options = (from, to, inbound) => {
      const dist = km(N[from], N[to]),
        rate = goals.freight * C.freight(from, to) * (inbound ? goals.inbound : 1);
      return net.modes
        .filter(m => inbound || +m.outbound !== 0)
        .map(m => ({
          mode: m.id,
          km: dist,
          days: dist / (+m.speed_km_per_day || 600) + (m.handling_days ?? 0.5) + C.delay(from, to),
          freight: ((+m.cost_per_unit || 0) + dist * m.cost_per_unit_km) * rate,
          co2: dist * (+m.ef_kg_per_unit_km || 0),
        }));
    };
    const inbound = [],
      outbound = [];
    for (const l of sites) {
      if (l.state === 'closed') continue;
      for (const i of sources) {
        if (blocked.has(key(i, l.id))) continue;
        const ways = options(i, l.id, true);
        for (const k of products) {
          if (!(supply[key(i, k)] > 0)) continue;
          const score = w => w.freight * factor(k) + (value(k) * HOLDING_RATE * w.days) / 365 + w.co2 * carbon,
            best = ways.reduce((a, b) => (score(b) < score(a) ? b : a));
          inbound.push({
            from: i,
            to: l.id,
            product: k,
            ...best,
            freight: best.freight * factor(k),
            transit: (value(k) * HOLDING_RATE * best.days) / 365,
            duty: duty(i, l.id, k),
            premium: price[key(i, k)] - cheapest[k],
          });
        }
      }
      for (const j of customers) {
        if (blocked.has(key(l.id, j))) continue;
        const ways = options(l.id, j, false);
        for (const k of products) {
          if (!(demand[key(j, k)] > 0)) continue;
          const score = w => w.freight * factor(k) + goals.dayValue * w.days + w.co2 * carbon,
            best = ways.reduce((a, b) => (score(b) < score(a) ? b : a));
          const add = w =>
            outbound.push({
              from: l.id,
              to: j,
              product: k,
              ...w,
              freight: w.freight * factor(k),
              duty: duty(l.id, j, k),
              fast: w.days <= goals.fastDays + 1e-9,
            });
          add(best);
          if (goals.fastShare > 0 && best.days > goals.fastDays) {
            const quick = ways.filter(w => w.days <= goals.fastDays).sort((a, b) => score(a) - score(b))[0];
            if (quick) add(quick);
          } // paying for speed is an alternative to a closer site
        }
      }
    }
    return {
      goals,
      N,
      sources,
      customers,
      products,
      demand,
      supply,
      sites,
      inbound,
      outbound,
      use,
      month,
      fixed: !!fixed,
      carbon,
    };
  }

  /* ---------------- numbers -> optimization problem -> plan ---------------- */
  function optimize(D, opt = {}) {
    const { goals, sites, products, customers, demand, supply, inbound, outbound, use } = D,
      P = new MILP.Problem(),
      started = Date.now();
    const total = sum(Object.values(demand)),
      bySite = Object.fromEntries(sites.map(s => [s.id, s]));
    P.prio = [];
    // y: is the site running
    for (const s of sites) {
      s.y = P.addVar({
        int: true,
        lb: s.state === 'open' ? 1 : 0,
        ub: s.state === 'closed' ? 0 : 1,
        obj: s.fixed + s.change,
        name: `run[${s.id}]`,
      });
      P.prio[s.y] = 1;
    }
    for (const a of inbound)
      a.x = P.addVar({
        obj: a.freight + a.transit + a.duty + a.premium + a.co2 * D.carbon,
        name: `in[${a.from},${a.to},${a.product}]`,
      });
    for (const a of outbound)
      a.x = P.addVar({
        obj: a.freight + a.duty + bySite[a.from].handling + goals.dayValue * a.days + a.co2 * D.carbon,
        name: `out[${a.from},${a.to},${a.product},${a.mode}]`,
      });
    const unmet = Object.keys(demand)
      .filter(d => demand[d] > 0)
      .map(d => ({ at: d, x: P.addVar({ ub: demand[d], obj: goals.lostSale, name: `unmet[${d}]` }) }));

    const group = (list, f) => {
      const g = {};
      for (const a of list) (g[f(a)] = g[f(a)] || []).push(a);
      return g;
    };
    const outTo = group(outbound, a => key(a.to, a.product)),
      outFrom = group(outbound, a => key(a.from, a.product)),
      inTo = group(inbound, a => key(a.to, a.product)),
      inFrom = group(inbound, a => key(a.from, a.product)),
      outSite = group(outbound, a => a.from);
    for (const u of unmet)
      P.addRow([...(outTo[u.at] || []).map(a => [a.x, 1]), [u.x, 1]], '=', demand[u.at], `demand[${u.at}]`);
    for (const at of Object.keys(inFrom))
      P.addRow(
        inFrom[at].map(a => [a.x, 1]),
        '<',
        supply[at],
        `supply[${at}]`,
      );
    for (const s of sites)
      for (const k of products) {
        const out = outFrom[key(s.id, k)] || [],
          into = inTo[key(s.id, k)] || [];
        if (out.length || into.length)
          P.addRow([...into.map(a => [a.x, 1]), ...out.map(a => [a.x, -1])], '=', 0, `balance[${s.id},${k}]`);
      }
    for (const s of sites) {
      const out = outSite[s.id] || [];
      if (!out.length) continue;
      P.addRow([...out.map(a => [a.x, use(a.product)]), [s.y, -s.usable]], '<', 0, `capacity[${s.id}]`);
      if (goals.maxShare < 100)
        P.addRow(
          out.map(a => [a.x, 1]),
          '<',
          (total * goals.maxShare) / 100,
          `share[${s.id}]`,
        );
    }
    const free = !D.fixed && sites.some(s => s.state === 'auto');
    const must = sites.filter(s => s.state === 'open').length;
    if (free && goals.maxSites)
      P.addRow(
        sites.map(s => [s.y, 1]),
        '<',
        Math.max(goals.maxSites, must),
        'max_sites',
      );
    if (free && goals.minSites)
      P.addRow(
        sites.map(s => [s.y, 1]),
        '>',
        Math.min(goals.minSites, sites.filter(s => s.state !== 'closed').length),
        'min_sites',
      );
    if (goals.fastShare > 0 && outbound.length) {
      const short = P.addVar({ obj: MISSED_TARGET_COST, name: 'short_of_target' });
      P.addRow(
        [...outbound.filter(a => a.fast).map(a => [a.x, 1]), [short, 1]],
        '>',
        (total * goals.fastShare) / 100,
        'delivery_target',
      );
    }

    // "a customer can only be served by a site that runs" is implied by capacity, but stating it lane by lane makes the
    // search far quicker. There are too many to state them all, so only the ones a relaxed solution breaks are added.
    const lanes = Object.values(group(outbound, a => key(a.from, a.to, a.product))).map(list => ({
      list,
      y: bySite[list[0].from].y,
      most: demand[key(list[0].to, list[0].product)],
      used: false,
    }));
    const rootCuts = x => {
      const rows = [];
      for (const lane of lanes) {
        if (lane.used || sum(lane.list, a => x[a.x]) <= lane.most * x[lane.y] + 1e-6 * lane.most + 1e-7) continue;
        lane.used = true;
        rows.push({
          idx: [...lane.list.map(a => a.x), lane.y],
          val: [...lane.list.map(() => 1), -lane.most],
          sense: '<',
          rhs: 0,
          name: 'link',
        });
      }
      return rows;
    };
    if (opt.build) return P;
    const R = P.n
      ? MILP.solve(P, {
          timeLimit: opt.timeLimit ?? 10000,
          gap: 1e-4,
          rootCuts: free ? rootCuts : null,
          onProgress: opt.onProgress,
        })
      : { status: 'optimal', x: [], nodes: 0, gap: 0 };
    if (!R.x) return { status: R.status === 'time' ? 'time' : 'error', time: Date.now() - started };
    return report(D, P, R, unmet, total, started);
  }

  function report(D, P, R, unmet, total, started) {
    const { goals, sites, products, demand, supply, use } = D,
      x = R.x,
      tiny = Math.max(1e-6, total * 1e-9);
    const lanes = [...D.inbound.map(a => ({ ...a, kind: 'in' })), ...D.outbound.map(a => ({ ...a, kind: 'out' }))]
      .filter(a => x[a.x] > tiny)
      .map(({ x: j, ...a }) => ({ ...a, qty: x[j] }));
    const into = lanes.filter(a => a.kind === 'in'),
      out = lanes.filter(a => a.kind === 'out'),
      lost = sum(unmet, u => x[u.x]);
    const plan = {
      status: R.status,
      gap: R.gap || 0,
      nodes: R.nodes,
      size: { variables: P.n, constraints: P.rows.length },
      month: D.month,
      demand: total,
      served: total - lost,
      unmet: lost > tiny * 10 ? lost : 0,
      lanes,
      sites: {},
      customers: {},
      open: [],
    };
    for (const s of sites) {
      const mine = out.filter(a => a.from === s.id),
        open = x[s.y] > 0.5,
        load = sum(mine, a => a.qty * use(a.product));
      plan.sites[s.id] = {
        open,
        existing: s.existing,
        offline: s.offline,
        state: s.state,
        units: sum(mine, a => a.qty),
        load,
        capacity: s.capacity,
        used: s.capacity ? load / s.capacity : 0,
        customers: new Set(mine.map(a => a.to)).size,
        fixed: s.fixed,
      };
      if (open) plan.open.push(s.id);
    }
    for (const j of D.customers) {
      const mine = out.filter(a => a.to === j),
        want = sum(products, k => demand[key(j, k)] || 0),
        got = sum(mine, a => a.qty),
        from = {};
      for (const a of mine) from[a.from] = (from[a.from] || 0) + a.qty;
      plan.customers[j] = {
        demand: want,
        served: got,
        from: Object.entries(from)
          .sort((a, b) => b[1] - a[1])
          .map(([id]) => id),
        days: got ? sum(mine, a => a.qty * a.days) / got : null,
        km: got ? sum(mine, a => a.qty * a.km) / got : null,
      };
    }
    const running = sites.filter(s => plan.sites[s.id].open);
    plan.terms = [
      [
        'Running the sites',
        sum(running, s => s.fixed) +
          sum(
            sites.filter(s => s.offline && s.existing),
            s => s.fixed,
          ),
      ],
      [
        'Opening and closing sites',
        sum(
          sites.filter(s => !s.offline),
          s => (s.existing ? (plan.sites[s.id].open ? 0 : -s.change) : plan.sites[s.id].open ? s.change : 0),
        ),
      ],
      ['Handling', sum(out, a => a.qty * sites.find(s => s.id === a.from).handling)],
      ['Freight in', sum(into, a => a.qty * a.freight)],
      ['Freight out', sum(out, a => a.qty * a.freight)],
      ['Stock in transit', sum(into, a => a.qty * a.transit)],
      ['Duties and border fees', sum(lanes, a => a.qty * a.duty)],
      ['Paying more than the cheapest source', sum(into, a => a.qty * a.premium)],
      ['Lost sales', plan.unmet * goals.lostSale],
    ].map(([label, cost]) => ({ label, cost }));
    plan.cost = sum(plan.terms, t => t.cost);
    const got = Math.max(1e-9, plan.served);
    plan.days = sum(out, a => a.qty * a.days) / got;
    plan.km = sum(out, a => a.qty * a.km) / got;
    plan.fast = total
      ? sum(
          out.filter(a => a.days <= goals.fastDays + 1e-9),
          a => a.qty,
        ) / total
      : 0;
    plan.co2 = sum(lanes, a => a.qty * a.co2) / 1000;
    plan.topShare = Math.max(0, ...running.map(s => plan.sites[s.id].units / Math.max(1e-9, plan.served)));
    plan.notes = explain(D, plan);
    plan.time = Date.now() - started;
    return plan;
  }

  // in plain words: why demand is left over, or why a goal is missed
  function explain(D, plan) {
    const { goals, products, demand, supply, sites } = D,
      notes = [],
      n = v => Math.round(v).toLocaleString('en-US');
    if (plan.unmet) {
      const why = [];
      for (const k of products) {
        const want = sum(D.customers, j => demand[key(j, k)] || 0),
          have = sum(D.sources, i => supply[key(i, k)] || 0);
        if (want > have * 1.000001) why.push(`${k} is short at the source: ${n(want)} wanted, ${n(have)} available`);
      }
      const load = sum(D.customers, j => sum(products, k => (demand[key(j, k)] || 0) * D.use(k))),
        usable = sites.filter(s => s.state !== 'closed'),
        room = sum(usable, s => s.usable);
      const limit =
        goals.maxSites && !D.fixed
          ? sum(
              usable
                .map(s => s.usable)
                .sort((a, b) => b - a)
                .slice(0, goals.maxSites),
            )
          : room;
      if (load > room * 1.000001)
        why.push(`the available sites can handle ${n(room)} pallet positions and ${n(load)} are needed`);
      else if (load > limit * 1.000001)
        why.push(`${goals.maxSites} site${goals.maxSites > 1 ? 's are' : ' is'} not enough room for this demand`);
      if (goals.maxShare < 100) {
        const count = goals.maxSites && !D.fixed ? Math.min(goals.maxSites, usable.length) : usable.length;
        if (count * goals.maxShare < 99.99)
          why.push(
            `no site may carry more than ${goals.maxShare}% of demand, which needs at least ${Math.ceil(100 / goals.maxShare)} sites`,
          );
      }
      if (!why.length) why.push('serving it would cost more than the lost sale, or its lanes are closed');
      notes.push({
        level: 'bad',
        text: `${n(plan.unmet)} units (${((100 * plan.unmet) / plan.demand).toFixed(1)}%) are not delivered: ${why.join('; ')}.`,
      });
    }
    if (goals.fastShare > 0 && plan.fast * 100 < goals.fastShare - 0.05)
      notes.push({
        level: 'warn',
        text: `${(100 * plan.fast).toFixed(0)}% of demand can arrive within ${goals.fastDays} days, short of the ${goals.fastShare}% target. A site closer to the customers outside the limit would help.`,
      });
    return notes;
  }

  // what is missing before a network can be solved at all
  function missing(scenario) {
    const has = t => scenario.net.nodes.some(n => n.type === t),
      need = [];
    if (!has('S')) need.push('a source');
    if (!has('W')) need.push('a site');
    if (!has('C')) need.push('a customer');
    return need;
  }

  function solve(scenario, opt = {}) {
    const need = missing(scenario);
    if (need.length) return { status: 'empty', need };
    return optimize(prepare(scenario, opt), opt);
  }
  // the yearly problem as an LP file, for checking the answer with any desktop solver
  function lp(scenario, opt = {}) {
    const P = optimize(prepare(scenario, opt), { ...opt, build: true }),
      num = v => String(+v.toPrecision(12)),
      x = j => 'x' + j;
    const terms = (idx, val) =>
      idx.map((j, i) => `${val[i] < 0 ? '-' : '+'} ${num(Math.abs(val[i]))} ${x(j)}`).join(' ');
    const all = [...Array(P.n).keys()],
      ints = all.filter(j => P.int[j]);
    return [
      '\\ ' + P.names.map((name, j) => `${x(j)} = ${name}`).join('\n\\ '),
      'Minimize',
      ' obj: ' + terms(all, P.c),
      'Subject To',
      ...P.rows.map((r, i) => ` c${i}: ${terms(r.idx, r.val)} ${r.sense === '=' ? '=' : r.sense + '='} ${num(r.rhs)}`),
      'Bounds',
      ...all.map(j => ` ${num(P.lb[j])} <= ${x(j)}${isFinite(P.ub[j]) ? ' <= ' + num(P.ub[j]) : ''}`),
      'Generals',
      ' ' + ints.map(x).join(' '),
      'End',
      '',
    ].join('\n');
  }
  // the sites that run today, under the same conditions: what "do nothing" costs
  const today = scenario => {
    const ids = scenario.net.facilities.filter(f => +f.existing).map(f => f.id);
    return ids.length ? solve({ ...scenario, goals: { ...scenario.goals, spare: 0 } }, { fixed: ids }) : null;
  };
  function year(scenario, openIds, each) {
    const months = [];
    for (let month = 1; month <= 12; month++) {
      const p = solve(scenario, { fixed: openIds, month });
      months.push(p);
      if (each) each(p, month);
    }
    return months;
  }
  function curve(scenario, each) {
    const states = scenario.net.facilities.map(f => (scenario.sites || {})[f.id] || 'auto'),
      low = Math.max(1, states.filter(s => s === 'open').length),
      high = Math.min(states.filter(s => s !== 'closed').length, low + 8),
      points = [];
    for (let n = low; n <= high; n++) {
      const p = solve({ ...scenario, goals: { ...scenario.goals, maxSites: n, minSites: n } }, { timeLimit: 4000 });
      if (p.status === 'time' || p.status === 'error' || p.status === 'empty') continue;
      const point = { n: p.open.length, cost: p.cost, days: p.days, unmet: p.unmet, open: p.open };
      points.push(point);
      if (each) each(point);
    }
    return points;
  }

  return { GOALS, SEASON, solve, today, year, curve, lp, km, allYear, missing, prepare };
})();
if (typeof module !== 'undefined') module.exports = MODEL;
