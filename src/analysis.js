// Questions that take more than one solve: where new sites could go, which network holds up when the future turns out
// differently, what one lost site or source would do, which assumptions matter, what speed and carbon cost, when to make
// each move over the coming years, and what every customer costs to serve. All of them use the one model in model.js.
// "each" is called with partial results, so the page can show progress.
const ANALYSIS = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const TRUCKS = typeof ROUNDS !== 'undefined' ? ROUNDS : require('./rounds.js');
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const middle = list => [...list].sort((a, b) => a - b)[list.length >> 1];
  const copy = x => JSON.parse(JSON.stringify(x));
  const quick = { rounds: 1, timeLimit: 3000 };
  const withGoals = (scenario, more) => ({ ...scenario, goals: { ...M.GOALS, ...scenario.goals, ...more } });

  // rules for a normal year that nobody keeps to while a site or a source is down
  const EMERGENCY = { maxShare: 100, maxCountry: 100 };

  // repeatable random numbers: the same seed always gives the same futures
  function random(seed) {
    let a = seed >>> 0;
    const uniform = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
    // a factor around 1 that cannot go below zero, with the given standard deviation (as a share)
    const factor = sd => Math.exp(sd * normal() - (sd * sd) / 2);
    return { uniform, normal, factor };
  }

  /* ---------------- where could new sites go? ---------------- */
  // Starts from nothing but customers and sources: places n sites anywhere so that freight in and out is lowest, for
  // n = 1, 2, ... and keeps the n with the lowest total cost. Suggestions are then moved to a nearby city and offered to
  // the full model as candidates, which decides whether they earn their place.
  function greenfield(scenario, { most = 8, cities = [], restarts = 10 } = {}, each) {
    const D = M.prepare(scenario);
    const { net } = scenario;
    const N = D.N;
    const wants = D.customers
      .map(id => ({ ...N[id], qty: sum(D.products, k => D.demand[`${id}|${k}`] || 0) }))
      .filter(c => c.qty > 0);
    if (!wants.length || !D.sources.length) return null;
    // $ per unit and km: a full truck on the way in, a typical delivery on the way out
    const road = net.modes.filter(m => +m.outbound !== 0);
    const perKm = space => {
      const cost = km => Math.min(...road.map(m => freight(m, km, space, D.goals)));
      return ((cost(800) - cost(300)) / 500) * D.goals.freight * D.goals.road;
    };
    const total = sum(wants, c => c.qty);
    const rateIn = perKm(0);
    const rateOut = perKm(total / wants.length / M.WEEKS / D.goals.deliveries);
    // what a unit costs on arrival from each source, apart from distance
    const pulls = [];
    for (const k of D.products) {
      const share = sum(wants, c => D.demand[`${c.id}|${k}`] || 0) / total;
      const from = D.sources
        .filter(s => D.supply[`${s.id}|${k}`] > 0)
        .map(s => ({ ...N[s.id], premium: premiumOf(scenario, s.id, k) }));
      if (share && from.length) pulls.push({ share, from });
    }
    const facilities = net.facilities.filter(f => +f.capacity && +f.fixed_cost);
    const typical = facilities.length
      ? {
          capacity: middle(facilities.map(f => +f.capacity)),
          fixed_cost: middle(facilities.map(f => +f.fixed_cost)),
          open_cost: middle(facilities.map(f => +f.open_cost || 0).filter(Boolean)) || 0,
          handling_cost: middle(facilities.map(f => +f.handling_cost || 0)),
        }
      : { capacity: total / 3, fixed_cost: total * 4, open_cost: total * 4, handling_cost: 7 };
    const buildingCost = volume =>
      (typical.fixed_cost * D.goals.fixed + typical.open_cost / D.goals.years) *
      (volume / (typical.capacity * 0.85)) ** 0.7;

    // goods for a site come from whichever source is cheapest there
    const supplyAt = p =>
      pulls.map(({ share, from }) => {
        const best = from.reduce((a, b) =>
          b.premium + rateIn * M.straight(b, p) < a.premium + rateIn * M.straight(a, p) ? b : a,
        );
        return { at: best, weight: share, cost: share * (best.premium + rateIn * M.straight(best, p)) };
      });
    const nearest = (points, c) => {
      let best = 0;
      let low = Infinity;
      points.forEach((p, i) => {
        const d = M.straight(p, c) * rateOut + p.landed;
        if (d < low) [best, low] = [i, d];
      });
      return [best, low];
    };
    function place(n, rnd) {
      // spread the first guesses out: each new one is likelier far from the others
      let points = [];
      while (points.length < n) {
        const far = wants.map(c => c.qty * (points.length ? Math.min(...points.map(p => M.straight(p, c))) : 1));
        let r = rnd.uniform() * sum(far);
        const i = Math.max(
          0,
          far.findIndex(f => (r -= f) <= 0),
        );
        points.push({ lat: wants[i].lat, lon: wants[i].lon, landed: 0 });
      }
      let cost = Infinity;
      for (let step = 0; step < 40; step++) {
        for (const p of points) p.landed = sum(supplyAt(p), s => s.cost);
        const groups = points.map(() => []);
        let now = 0;
        for (const c of wants) {
          const [i, d] = nearest(points, c);
          groups[i].push(c);
          now += c.qty * d;
        }
        now += sum(groups, g => (g.length ? buildingCost(sum(g, c => c.qty)) : 0));
        points.forEach((p, i) => (p.volume = sum(groups[i], c => c.qty)));
        if (cost - now < Math.abs(now) * 1e-6)
          return { cost: Math.min(cost, now), points: points.filter(p => p.volume > 0) };
        cost = now;
        // move every site towards the point with the lowest freight for its customers and sources (Weiszfeld's method)
        points = points.map((p, i) => {
          if (!groups[i].length) return p;
          const pull = [
            ...groups[i].map(c => ({ at: c, w: c.qty * rateOut })),
            ...supplyAt(p).map(s => ({ at: s.at, w: s.weight * p.volume * rateIn })),
          ].map(({ at, w }) => ({ at, w: w / Math.max(15, M.straight(at, p)) }));
          const all = sum(pull, x => x.w);
          return { ...p, lat: sum(pull, x => x.w * x.at.lat) / all, lon: sum(pull, x => x.w * x.at.lon) / all };
        });
      }
      return { cost, points: points.filter(p => p.volume > 0) };
    }

    const rnd = random(20);
    const byCount = [];
    for (let n = 1; n <= Math.min(most, wants.length); n++) {
      let best = null;
      for (let r = 0; r < restarts; r++) {
        const found = place(n, rnd);
        if (!best || found.cost < best.cost) best = found;
      }
      byCount.push({ n, cost: best.cost, points: best.points });
      if (each) each({ n, cost: best.cost });
    }
    const best = byCount.reduce((a, b) => (b.cost < a.cost ? b : a));

    // offer them to the full model
    const taken = new Set(net.nodes.filter(n => n.type === 'W').map(n => n.id.replace(/^DC /, '')));
    const proposals = [];
    for (const p of best.points) {
      const city = cities.map(c => ({ c, d: M.straight(c, p) })).sort((a, b) => a.d - b.d)[0];
      const at = city && city.d < 250 ? city.c : p;
      const standing = net.nodes.find(n => n.type === 'W' && M.straight(n, at) < 80);
      const name = at.name || `${p.lat.toFixed(1)}, ${p.lon.toFixed(1)}`;
      if (proposals.some(x => x.name === name)) continue;
      const by = Math.max(0.3, p.volume / 0.85 / typical.capacity);
      const round = (v, to) => Math.round(v / to) * to;
      proposals.push({
        name,
        lat: at.lat,
        lon: at.lon,
        country:
          at.country ||
          (net.nodes.slice().sort((a, b) => M.straight(a, at) - M.straight(b, at))[0] || {}).country ||
          '',
        volume: p.volume,
        standing: standing ? standing.id : taken.has(name) ? 'DC ' + name : null,
        facility: {
          capacity: round(typical.capacity * by, 1000) || 1000,
          fixed_cost: round(typical.fixed_cost * by ** 0.7, 10000) || Math.round(typical.fixed_cost * by ** 0.7),
          open_cost: round(typical.open_cost * by ** 0.7, 10000),
          close_cost: round(typical.open_cost * by ** 0.7 * 0.5, 10000),
          handling_cost: typical.handling_cost,
          existing: 0,
        },
      });
    }
    const fresh = proposals.filter(p => !p.standing);
    const before = M.solve(scenario, quick);
    const wider = copy(scenario);
    for (const p of fresh) {
      const id = 'DC ' + p.name;
      wider.net.nodes.push({ id, type: 'W', country: p.country, lat: p.lat, lon: p.lon });
      wider.net.facilities.push({ id, ...p.facility });
    }
    const after = fresh.length ? M.solve(wider, quick) : before;
    for (const p of proposals) p.chosen = !!after.open && after.open.includes(p.standing || 'DC ' + p.name);
    return {
      byCount: byCount.map(({ n, cost }) => ({ n, cost })),
      proposals,
      before: before.lanes ? { cost: before.cost, open: before.open } : null,
      after: after.lanes ? { cost: after.cost, open: after.open } : null,
    };
  }
  function freight(m, km, space, goals) {
    const room = +m.vehicle_units || 0;
    const vehicles = !room ? 0 : Math.max(space ? 1 / space : 0, 1 / (room * (goals.fill / 100)));
    return (
      (+m.cost_per_unit || 0) +
      M.zonePrice(m, km) +
      km * (+m.cost_per_unit_km || 0) +
      vehicles * ((+m.cost_per_trip || 0) + km * (+m.cost_per_km || 0))
    );
  }
  function premiumOf(scenario, source, product) {
    const value = p => +(scenario.net.products.find(x => x.id === p) || {}).value || 0;
    const prices = scenario.net.supply
      .filter(s => s.product === product)
      .map(s => [s.supplier, s.purchase_price != null && s.purchase_price !== '' ? +s.purchase_price : value(product)]);
    const mine = prices.filter(([s]) => s === source).map(([, p]) => p);
    return Math.min(...mine) - Math.min(...prices.map(([, p]) => p));
  }

  /* ---------------- which network holds up? ---------------- */
  // Every network faces the same random futures: demand overall and by customer, freight prices, and sites or sources
  // that go down for a while. The flows adapt to each future, the sites do not.
  //   networks = [{ name, keep }]   keep comes from MODEL.keep(plan)
  //              [{ name, goals }]  or the best network for these goals, tested if it differs from the others
  const FUTURES = { count: 200, seed: 1, demand: 15, local: 10, freight: 20, outage: 5, months: 2 };
  function futures(scenario, networks, options = {}, each) {
    const o = { ...FUTURES, ...options };
    const known = new Set();
    networks = networks
      .map(n => {
        if (n.keep) return n;
        const best = M.solve(withGoals(scenario, n.goals), quick);
        return best.lanes ? { ...n, keep: M.keep(best) } : null;
      })
      .filter(n => {
        const sites = n && JSON.stringify(Object.entries(n.keep.sites).sort());
        return n && (n.goals ? !known.has(sites) : known.add(sites));
      });
    const rnd = random(o.seed);
    const base = withGoals(scenario, { spare: 0, single: 0 });
    const customers = scenario.net.nodes.filter(n => n.type === 'C').map(n => n.id);
    const places = scenario.net.nodes.filter(n => n.type !== 'C').map(n => n.id);
    const rows = networks.map(() => []);
    for (let run = 0; run < o.count; run++) {
      const overall = rnd.factor(o.demand / 100);
      const local = Object.fromEntries(customers.map(id => [id, rnd.factor(o.local / 100)]));
      const freight = base.goals.freight * rnd.factor(o.freight / 100);
      const down = places.filter(() => rnd.uniform() < o.outage / 100);
      const goals = { ...base.goals, freight, ...(down.length && EMERGENCY) };
      const net = {
        ...scenario.net,
        demand: scenario.net.demand.map(d => ({ ...d, qty: (+d.qty || 0) * overall * (local[d.customer] || 1) })),
      };
      const events = [
        ...(scenario.events || []),
        ...down.map(target => ({ kind: 'outage', target, size: (100 * o.months) / 12, from: 1, to: 12, on: true })),
      ];
      networks.forEach((n, i) => {
        const p = M.solve({ ...base, net, goals, events }, { fixed: { ...n.keep, sources: null }, rounds: 1 });
        rows[i].push({ cost: p.cost, lost: p.demand ? p.unmet / p.demand : 0 });
      });
      if (each && (run % 10 === 9 || run === o.count - 1)) each(judge(networks, rows), run + 1, o.count);
    }
    return judge(networks, rows);
  }
  function judge(networks, rows) {
    const runs = rows[0].length;
    const best = Array.from({ length: runs }, (_, r) => Math.min(...rows.map(list => list[r].cost)));
    return networks.map((n, i) => {
      const costs = rows[i].map(x => x.cost).sort((a, b) => a - b);
      const at = q => costs[Math.min(runs - 1, Math.floor(q * runs))];
      const regret = rows[i].map((x, r) => x.cost - best[r]);
      const tail = costs.slice(Math.floor(runs * 0.95));
      return {
        name: n.name,
        use: n.use,
        costs,
        mean: sum(costs) / runs,
        low: at(0.05),
        median: at(0.5),
        high: at(0.95),
        worst: sum(tail) / tail.length, // the average of the worst 1 in 20
        wins: regret.filter(r => r < 1).length / runs,
        regret: sum(regret) / runs,
        lost: sum(rows[i], x => x.lost) / runs,
        misses: rows[i].filter(x => x.lost > 0.005).length / runs,
      };
    });
  }

  /* ---------------- what if one of them goes down? ---------------- */
  function knockouts(scenario, plan, each) {
    const base = withGoals(scenario, { spare: 0, single: 0 });
    const fixed = M.keep(plan, false);
    const normal = M.solve(base, { fixed, rounds: 1 });
    const targets = [
      ...plan.open.map(id => ({ id, type: 'W' })),
      ...Object.keys(plan.sources)
        .filter(id => plan.sources[id].used)
        .map(id => ({ id, type: 'S' })),
    ];
    const rows = [];
    for (const t of targets) {
      const events = [
        ...(scenario.events || []),
        { kind: 'outage', target: t.id, size: 100, from: 1, to: 12, on: true },
      ];
      const p = M.solve(withGoals({ ...base, events }, EMERGENCY), { fixed, rounds: 1 });
      rows.push({
        ...t,
        share:
          t.type === 'W'
            ? plan.sites[t.id].units / Math.max(1, plan.served)
            : plan.sources[t.id].units / Math.max(1, plan.served),
        week: (p.cost - normal.cost) / M.WEEKS, // what one week without it costs
        lost: p.demand ? Math.max(0, p.unmet - normal.unmet) / p.demand : 0,
      });
      if (each) each(rows);
    }
    rows.sort((a, b) => b.week - a.week);
    return { rows, risk: risk(scenario, plan, rows) };
  }
  // five things that make a network fragile, each from 0 (safe) to 100 (exposed)
  function risk(scenario, plan, rows) {
    const N = Object.fromEntries(scenario.net.nodes.map(n => [n.id, n]));
    const worst = type => Math.max(0, ...rows.filter(r => r.type === type).map(r => r.lost));
    const bought = {};
    for (const [id, s] of Object.entries(plan.sources))
      bought[N[id].country || '?'] = (bought[N[id].country || '?'] || 0) + s.units;
    const homes = {};
    for (const [id, c] of Object.entries(plan.customers))
      homes[N[id].country || '?'] = (homes[N[id].country || '?'] || 0) + c.demand;
    const home = Object.entries(homes).sort((a, b) => b[1] - a[1])[0];
    const abroad = Math.max(
      0,
      ...Object.entries(bought)
        .filter(([c]) => !home || c !== home[0])
        .map(([, q]) => q),
    );
    const open = plan.open.map(id => plan.sites[id]);
    const load = sum(open, s => s.load);
    const room = sum(open, s => s.capacity);
    const clip = v => Math.round(Math.max(0, Math.min(100, v)));
    const parts = [
      {
        label: 'Losing a site',
        value: clip(worst('W') * 250),
        text: `${Math.round(worst('W') * 100)}% of demand cannot be moved to the other sites`,
      },
      {
        label: 'Losing a source',
        value: clip(worst('S') * 250),
        text: `${Math.round(worst('S') * 100)}% of demand has no other source`,
      },
      {
        label: 'One foreign country',
        value: clip((abroad / Math.max(1, plan.served)) * 150),
        text: `${Math.round((100 * abroad) / Math.max(1, plan.served))}% of supply comes from the largest foreign origin`,
      },
      {
        label: 'Little room to grow',
        value: clip((load / Math.max(1, room) - 0.6) * 250),
        text: `the open sites are ${Math.round((100 * load) / Math.max(1, room))}% full`,
      },
      {
        label: 'Far from customers',
        value: clip((1 - plan.fast) * 150),
        text: `${Math.round(100 - plan.fast * 100)}% of demand is outside the delivery target`,
      },
    ];
    return { score: Math.round(sum(parts, p => p.value) / parts.length), parts };
  }

  /* ---------------- which assumptions matter? ---------------- */
  const FACTORS = [
    ['Demand', (s, f) => withGoals(s, { demand: goal(s, 'demand') * f })],
    ['Freight prices', (s, f) => withGoals(s, { freight: goal(s, 'freight') * f })],
    ['Site running costs', (s, f) => withGoals(s, { fixed: goal(s, 'fixed') * f })],
    ['Cost to open and close', (s, f) => withGoals(s, { years: goal(s, 'years') / f })],
    ['Labor to handle a unit', (s, f) => withGoals(s, { labor: goal(s, 'labor') * f })],
    ['Duties', (s, f) => scale(s, 'duties', ['rate', 'fee'], f)],
    ['Source prices', (s, f) => scale(s, 'supply', ['purchase_price'], f)],
    ['Site capacity', (s, f) => scale(s, 'facilities', ['capacity'], f)],
    ['Cost of holding stock', (s, f) => withGoals(s, { holding: goal(s, 'holding') * f })],
  ];
  const goal = (s, k) => ({ ...M.GOALS, ...s.goals })[k];
  const scale = (s, table, columns, f) => ({
    ...s,
    net: {
      ...s.net,
      [table]: (s.net[table] || []).map(r => ({
        ...r,
        ...Object.fromEntries(columns.filter(c => r[c] != null && r[c] !== '').map(c => [c, r[c] * f])),
      })),
    },
  });
  // solves with each assumption lower and higher. "stick" is what it costs to keep the original sites when the
  // assumption turns out differently: near zero means the decision is safe even though the cost moves.
  function sensitivity(scenario, plan, { by = 20 } = {}, each) {
    const fixed = M.keep(plan);
    const base = M.solve(scenario, quick);
    const rows = [];
    for (const [label, change] of FACTORS) {
      const side = f => {
        const s = change(scenario, f);
        const best = M.solve(s, quick);
        if (!best.lanes) return null;
        const stay = M.solve(withGoals(s, { spare: 0 }), { fixed, rounds: 1 });
        return {
          cost: best.cost - base.cost,
          opens: best.open.filter(id => !plan.open.includes(id)),
          closes: plan.open.filter(id => !best.open.includes(id)),
          stick: Math.max(0, stay.cost - best.cost),
        };
      };
      const low = side(1 - by / 100);
      const high = side(1 + by / 100);
      if (!low || !high) continue;
      rows.push({ label, low, high, swing: Math.max(Math.abs(low.cost), Math.abs(high.cost)) });
      if (each)
        each({ base: base.cost, by, rows: [...rows].sort((a, b) => b.swing - a.swing) }, rows.length, FACTORS.length);
    }
    return { base: base.cost, by, rows: rows.sort((a, b) => b.swing - a.swing) };
  }

  /* ---------------- what do speed and carbon cost? ---------------- */
  function frontier(scenario, kind, each) {
    const points = [];
    const add = (p, set) => {
      if (!p.lanes) return;
      const point = {
        cost: p.cost,
        fast: p.fast,
        co2: p.co2,
        days: p.days,
        n: p.open.length,
        open: p.open,
        unmet: p.unmet,
        set,
      };
      if (points.some(q => Math.abs(q.cost - p.cost) < p.cost * 1e-5 && Math.abs(q.fast - p.fast) < 1e-3)) return;
      points.push(point);
      if (each) each(points);
    };
    if (kind === 'carbon') {
      for (const carbonPrice of [0, 100, 200, 400, 700, 1200, 2000, 4000])
        add(M.solve(withGoals(scenario, { carbonPrice }), quick), { carbonPrice });
      return points.sort((a, b) => a.co2 - b.co2);
    }
    const free = M.solve(withGoals(scenario, { fastShare: 0 }), quick);
    add(free, { fastShare: 0 });
    const from = free.lanes ? free.fast * 100 : 0;
    const shares = [
      ...new Set([0.2, 0.4, 0.6, 0.75, 0.88, 1].map(t => Math.min(100, Math.round((from + (100 - from) * t) / 1) * 1))),
    ];
    for (const fastShare of shares)
      if (fastShare > from) add(M.solve(withGoals(scenario, { fastShare }), quick), { fastShare });
    return points.sort((a, b) => a.fast - b.fast);
  }

  /* ---------------- when to make each move ---------------- */
  // Demand grows, prices rise, and only so many sites can change in one year. The moves come from the best network now
  // and the best one in the last year; every mix of them is priced in every year, and the cheapest path through the
  // years is found by dynamic programming. A move that is made is not taken back later.
  const ROADMAP = { years: 5, growth: 5, inflation: 3, discount: 8, pace: 2 };
  function roadmap(scenario, options = {}, each) {
    const o = { ...ROADMAP, ...options };
    const { net } = scenario;
    const F = Object.fromEntries(net.facilities.map(f => [f.id, f]));
    const at = year => {
      const rise = (1 + o.inflation / 100) ** (year - 1);
      return withGoals(scenario, {
        demand: goal(scenario, 'demand') * (1 + o.growth / 100) ** (year - 1),
        freight: goal(scenario, 'freight') * rise,
        fixed: goal(scenario, 'fixed') * rise,
        labor: goal(scenario, 'labor') * rise,
      });
    };
    // what a set of sites costs to run in one year; opening and closing are charged when they happen, not spread
    const none = { years: 1e9, single: 0 };
    let sharing; // which customers share a truck: the rounds of the first plan stand for all years
    const price = (sites, year, spare) =>
      M.solve(withGoals(at(year), { ...none, ...spare }), { fixed: { sites, sharing }, rounds: 1 });
    const start = Object.fromEntries(net.facilities.filter(f => +f.existing).map(f => [f.id, null]));
    const first = M.solve(at(1), quick);
    sharing = first.sharing;
    const last = M.solve(at(o.years), quick);
    if (!first.lanes || !last.lanes) return null;

    /* the moves worth considering */
    const target = { ...M.keep(first).sites, ...M.keep(last).sites };
    const plain = id => sizes(id)[0].name;
    const sizeOf = id => target[id] || plain(id);
    // a site may start in one form and grow into another, such as contract space first and a building of your own later
    const early = Object.fromEntries(
      Object.entries(M.keep(first).sites).filter(([id, size]) => !(id in start) && size !== target[id]),
    );
    const sizes = id => M.sizesOf(net, F[id], { ...M.GOALS, ...scenario.goals });
    let moves = [
      ...Object.keys(target)
        .filter(id => !(id in start))
        .map(id => ({ id, kind: 'open' })),
      ...Object.keys(early).map(id => ({ id, kind: 'switch' })),
      ...Object.keys(start)
        .filter(id => id in target && sizeOf(id) !== plain(id))
        .map(id => ({ id, kind: 'extend' })),
      ...Object.keys(start)
        .filter(id => !last.open.includes(id) || !first.open.includes(id))
        .map(id => ({ id, kind: 'close' })),
    ].filter(m => (scenario.sites || {})[m.id] !== 'open' || m.kind !== 'close');
    // too many to price every mix: keep the ones that would be missed most in the first or the last year
    const most = net.nodes.length > 80 ? 7 : 8;
    if (moves.length > most) {
      const missed = [
        [first, 1],
        [last, o.years],
      ].map(([plan, year]) => {
        const all = M.keep(plan).sites;
        const base = price(all, year).cost;
        return m => {
          const without = { ...all };
          if (m.kind === 'open') delete without[m.id];
          else if (m.kind === 'switch') without[m.id] = early[m.id];
          else without[m.id] = plain(m.id);
          const same = Object.keys({ ...without, ...all }).every(id => without[id] === all[id]);
          return same || !Object.keys(without).length ? 0 : price(without, year).cost - base;
        };
      });
      for (const m of moves) m.missed = Math.max(...missed.map(f => f(m)));
      moves = moves.sort((a, b) => b.missed - a.missed).slice(0, most);
      // a change of form needs the opening it follows
      moves = moves.filter(m => m.kind !== 'switch' || moves.some(x => x.kind === 'open' && x.id === m.id));
    }
    const sets = [];
    const has = (mask, kind, id) => moves.some((m, i) => (mask >> i) & 1 && m.kind === kind && m.id === id);
    for (let mask = 0; mask < 2 ** moves.length; mask++) {
      if (moves.some((m, i) => (mask >> i) & 1 && m.kind === 'switch' && !has(mask, 'open', m.id))) continue;
      const sites = Object.fromEntries(Object.keys(start).map(id => [id, plain(id)]));
      moves.forEach((m, i) => {
        if (!((mask >> i) & 1)) return;
        if (m.kind === 'close') delete sites[m.id];
        else if (m.kind === 'open' && m.id in early && !has(mask, 'switch', m.id)) sites[m.id] = early[m.id];
        else sites[m.id] = sizeOf(m.id);
      });
      if (Object.keys(sites).length) sets.push({ mask, sites });
    }

    /* what each mix costs to run in each year */
    const room = sites =>
      sum(Object.entries(sites), ([id, size]) => (sizes(id).find(s => s.name === size) || sizes(id)[0]).capacity);
    const load =
      sum(net.demand, d => (+d.qty || 0) * (+(net.products.find(p => p.id === d.product) || {}).capacity_use || 1)) *
      goal(scenario, 'demand');
    const runs = Array.from({ length: o.years }, () => new Map());
    let done = 0;
    for (let year = 1; year <= o.years; year++)
      for (const s of sets) {
        // far too small to carry the demand: not worth pricing unless there is nothing better
        const enough = room(s.sites) >= load * (1 + o.growth / 100) ** (year - 1) * 0.9;
        if (enough || s.mask === 0 || s.mask === sets[sets.length - 1].mask)
          runs[year - 1].set(s.mask, price(s.sites, year));
        if (each && ++done % 20 === 0) each(done, sets.length * o.years);
      }

    /* one-off costs of going from one mix to the next */
    const openCost = (id, size) => {
      const s = sizes(id).find(x => x.name === size) || sizes(id)[0];
      return +F[id].existing && !s.open ? +F[id].close_cost || 0 : s.open;
    };
    const step = (from, to) => {
      const out = { opened: [], extended: [], closed: [], moves: [], cost: 0 };
      const wayOf = (id, size) => (sizes(id).find(x => x.name === size) || {}).way;
      for (const [id, size] of Object.entries(to)) {
        if (!(id in from)) {
          out.opened.push(id);
          out.moves.push([wayOf(id, size) === 'contract' ? 'rent' : 'open', id, wayOf(id, size)]);
          out.cost += openCost(id, size);
        } else if (from[id] !== size) {
          out.extended.push(id);
          const [was, is] = [wayOf(id, from[id]), wayOf(id, size)];
          out.moves.push([is === 'automated' ? 'automate' : was === 'contract' ? 'build' : 'extend', id]);
          out.cost += openCost(id, size);
        }
      }
      for (const id of Object.keys(from))
        if (!(id in to)) {
          out.closed.push(id);
          out.moves.push(['close', id]);
          out.cost += +F[id].close_cost || 0;
        }
      return out;
    };
    const worth = year => (1 + o.discount / 100) ** -(year - 1);
    const now = Object.fromEntries(Object.keys(start).map(id => [id, plain(id)]));
    const building = !Object.keys(now).length; // nothing runs today, so the first year may open as many as it takes
    const mix = new Map(sets.map(s => [s.mask, s.sites]));
    let paths = new Map([[-1, { cost: 0, steps: [] }]]);
    for (let year = 1; year <= o.years; year++) {
      const next = new Map();
      // staying as you are is always possible, even where the first look found the mix too small to price
      for (const from of paths.keys())
        if (from !== -1 && !runs[year - 1].has(from)) runs[year - 1].set(from, price(mix.get(from), year));
      for (const [mask, p] of runs[year - 1]) {
        let best = null;
        for (const [from, path] of paths) {
          // a move is made once and for good: nobody closes a warehouse to open it again two years later
          if (from !== -1 && (from & mask) !== from) continue;
          const before = from === -1 ? now : mix.get(from);
          const s = step(before, mix.get(mask));
          const count = s.opened.length + s.extended.length + s.closed.length;
          if (count > o.pace && !(building && year === 1)) continue;
          const rise = (1 + o.inflation / 100) ** (year - 1);
          const cost = path.cost + worth(year) * (p.cost + s.cost * rise);
          if (!best || cost < best.cost)
            best = {
              cost,
              steps: [...path.steps, { year, ...s, cost: s.cost * rise, run: p.cost, plan: p, sites: mix.get(mask) }],
            };
        }
        if (best) next.set(mask, best);
      }
      paths = next;
    }
    const best = [...paths.values()].reduce((a, b) => (!a || b.cost < a.cost ? b : a), null);
    if (!best) return null;

    /* the alternatives it is measured against */
    const total = steps => sum(steps, s => worth(s.year) * (s.run + s.cost));
    const years = Array.from({ length: o.years }, (_, i) => i + 1);
    const stay = building
      ? null
      : years.map(year => {
          const p = price(now, year, { spare: 0 });
          return { year, cost: 0, run: p.cost, unmet: p.unmet, demand: p.demand };
        });
    const all = M.keep(last).sites;
    const once = years.map(year => ({ year, cost: year === 1 ? step(now, all).cost : 0, run: price(all, year).cost }));
    return {
      options: o,
      total: best.cost,
      steps: best.steps.map(({ plan, ...s }) => ({
        ...s,
        plan,
        demand: plan.demand,
        unmet: plan.unmet,
        days: plan.days,
        used:
          sum(plan.open, id => plan.sites[id].load) /
          Math.max(
            1,
            sum(plan.open, id => plan.sites[id].capacity),
          ),
      })),
      stay: stay && {
        total: total(stay),
        years: stay.map(s => s.run),
        unmet:
          sum(stay, s => s.unmet) /
          Math.max(
            1,
            sum(stay, s => s.demand),
          ),
      },
      once: { total: total(once), years: once.map(s => s.run + s.cost) },
    };
  }

  /* ---------------- why this site, or why not? ---------------- */
  // The best network that decides the other way about one site, next to the plan: what that changes, term by term, and
  // how different the world would have to be before the answer turns.
  function why(scenario, plan, id, each) {
    const now = !!(plan.sites[id] && plan.sites[id].open);
    const decide = (s, mode) => {
      const sites = { ...s.sites };
      if (mode) sites[id] = mode;
      else delete sites[id];
      return { ...s, sites };
    };
    const other = M.solve(decide(scenario, now ? 'closed' : 'open'), { timeLimit: 4000 });
    if (!other.lanes || other.sites[id].open === now) return null;
    const served = p => Object.keys(p.customers).filter(c => p.customers[c].from.includes(id));
    const mine = served(now ? plan : other);
    const from = {}; // who serves those customers when this site does not
    for (const c of mine) {
      const [first] = (now ? other : plan).customers[c].from;
      if (first && first !== id) from[first] = (from[first] || 0) + 1;
    }
    const extra = other.steered - plan.steered; // never below zero by more than rounding: the plan is the best one
    const site = (now ? plan : other).sites[id];
    const result = {
      id,
      now,
      byHand: (scenario.sites || {})[id] || 'auto',
      cost: other.cost - plan.cost,
      extra,
      against: extra < -500, // decided by hand, and dearer than what the model would do
      terms: plan.terms
        .map((t, i) => ({ label: t.label, change: other.terms[i].cost - t.cost }))
        .filter(t => Math.abs(t.change) > 1),
      customers: mine.length,
      from: Object.entries(from)
        .sort((a, b) => b[1] - a[1])
        .map(([s]) => s),
      opens: other.open.filter(s => s !== id && !plan.open.includes(s)),
      closes: plan.open.filter(s => s !== id && !other.open.includes(s)),
      unmet: other.unmet - plan.unmet,
      fast: other.fast - plan.fast,
      fixed: site.fixed,
      // the yearly cost at which both answers are equally good
      even: site.fixed + (now ? extra : -extra),
      turns: { demand: null, freight: null },
    };
    // free to choose again in a world with more (or, for a site in use, less) of something
    const tries = result.against ? [] : now ? [0.9, 0.8, 0.65, 0.5] : [1.1, 1.25, 1.5, 2];
    let n = 0;
    for (const what of ['demand', 'freight'])
      for (const f of tries) {
        if (each) each({ rows: [], ...result, busy: true }, ++n, 2 * tries.length);
        const p = M.solve(decide(withGoals(scenario, { [what]: goal(scenario, what) * f })), quick);
        if (p.lanes && p.sites[id].open !== now) {
          result.turns[what] = f;
          break;
        }
      }
    return result;
  }

  /* ---------------- depending on one country ---------------- */
  // What it costs to buy less in the foreign country that supplies most, and what a stop there would then do. Only the
  // sources a plan already buys from can step in: finding a new one takes longer than most stops last.
  function sourcing(scenario, plan, each) {
    const N = Object.fromEntries(scenario.net.nodes.map(n => [n.id, n]));
    const home = M.homeOf(scenario.net);
    const free = goal(scenario, 'maxCountry') < 100 ? M.solve(withGoals(scenario, { maxCountry: 100 }), quick) : plan;
    if (!free.lanes) return null;
    const bought = p => {
      const by = {};
      for (const [id, s] of Object.entries(p.sources))
        if (s.used) by[N[id].country || ''] = (by[N[id].country || ''] || 0) + s.units / Math.max(1, p.served);
      return by;
    };
    const abroad = Object.entries(bought(free))
      .filter(([c]) => c && c !== home)
      .sort((a, b) => b[1] - a[1]);
    const [country, share] = abroad[0] || ['', 0];
    const result = { home, country, share, shares: bought(plan), now: goal(scenario, 'maxCountry'), rows: [] };
    if (!country) return result;
    // what the other countries could deliver of every product, against what is wanted
    const wanted = {};
    const elsewhere = {};
    for (const d of scenario.net.demand) wanted[d.product] = (wanted[d.product] || 0) + (+d.qty || 0);
    for (const s of scenario.net.supply)
      if (N[s.supplier] && N[s.supplier].country !== country && (scenario.sites || {})[s.supplier] !== 'closed')
        elsewhere[s.product] = (elsewhere[s.product] || 0) + (+s.qty || 0);
    const grown = goal(scenario, 'demand');
    result.products = Object.keys(wanted)
      .filter(k => wanted[k] > 0)
      .map(id => ({ id, cover: Math.min(1, (elsewhere[id] || 0) / (wanted[id] * grown)) }));
    // extra stock is the other way through a stop: what it costs a year to keep a month of these goods in reserve
    const value = Object.fromEntries(scenario.net.products.map(p => [p.id, +p.value || 0]));
    const month = p =>
      sum(
        p.lanes.filter(l => l.kind !== 'out' && N[l.from].country === country),
        l => l.qty * value[l.product],
      ) / 12;
    result.reserve = (month(free) * goal(scenario, 'holding')) / 100;
    const stopped = scenario.net.nodes
      .filter(n => n.type === 'S' && n.country === country)
      .map(n => ({ kind: 'outage', target: n.id, size: 100, from: 1, to: 12, on: true }));
    const steps = [100, 80, 70, 60, 50, 40, 30, 20, 10, 0].filter(cap => cap === 100 || cap < share * 100 - 1);
    steps.forEach((cap, i) => {
      const s = withGoals(scenario, { maxCountry: cap });
      const p = cap === 100 ? free : cap === result.now ? plan : M.solve(s, quick);
      if (!p.lanes) return;
      const fixed = M.keep(p);
      const calm = withGoals(s, { spare: 0, single: 0 });
      const normal = M.solve(calm, { fixed, rounds: 1 });
      const events = [...(scenario.events || []), ...stopped];
      const stop = M.solve(withGoals({ ...calm, events }, EMERGENCY), { fixed, rounds: 1 });
      const row = {
        cap,
        cost: p.cost,
        unmet: p.unmet,
        share: bought(p)[country] || 0,
        most: Math.max(0, ...Object.entries(bought(p)).map(([c, v]) => (c && c !== home ? v : 0))),
        month: Math.max(0, stop.cost - normal.cost) / 12, // what a month without that country costs
        lost: Math.max(0, stop.unmet - normal.unmet) / Math.max(1, stop.demand),
        open: p.open,
        sources: Object.keys(p.sources).filter(id => p.sources[id].used),
      };
      // a tighter limit that changes nothing, or that leaves orders undelivered in a normal year, is not worth a line
      if (row.unmet > free.unmet + p.demand * 1e-4) return;
      const last = result.rows[result.rows.length - 1];
      if (!last || Math.abs(last.cost - row.cost) > free.cost * 1e-6) result.rows.push(row);
      if (each) each(result, i + 1, steps.length);
    });
    return result;
  }

  /* ---------------- which orders share a truck? ---------------- */
  // The best network for every number of customers a truck may visit, and the actual rounds for one of them.
  function rounds(scenario, plan, most, each) {
    const now = goal(scenario, 'stops');
    const points = [];
    let chosen = null;
    let last = null;
    const tries = [...new Set([1, 2, 3, 4, 6, 8, most, now])].sort((a, b) => a - b);
    for (const n of tries) {
      const s = withGoals(scenario, { stops: n });
      // when no round is as long as it may be, allowing longer ones changes nothing
      const settled = last && last.n > 1 && last.longest < last.n && n !== now;
      const p = n === now ? plan : settled ? last.p : M.solve(s, quick);
      if (!p.lanes) continue;
      const trucks = TRUCKS.build(M.prepare(s), p);
      points.push({
        n,
        cost: p.cost,
        unmet: p.unmet,
        shared: sum(trucks.list, r => r.stops.length),
        sites: p.open.length,
      });
      last = { n, p, longest: Math.max(1, ...trucks.list.map(r => r.stops.length)) };
      if (n === most) chosen = { ...trucks, plan: p };
      if (each) each({ points }, points.length, tries.length);
    }
    if (!chosen) return null;
    const single = points[0];
    return {
      now,
      points,
      ...chosen,
      gain: single.cost - chosen.plan.cost,
      opens: chosen.plan.open.filter(id => !plan.open.includes(id)),
      closes: plan.open.filter(id => !chosen.plan.open.includes(id)),
    };
  }

  /* ---------------- run a site yourself, automate it, or rent the space? ---------------- */
  // What each way costs at every site the plan runs, and what the plan becomes when it may use all three.
  function ways(scenario, plan) {
    const G = { ...M.GOALS, ...scenario.goals };
    const F = Object.fromEntries(scenario.net.facilities.map(f => [f.id, f]));
    const rows = plan.open.map(id => {
      const f = F[id];
      const listed = M.sizesOf(scenario.net, f, { ...G, sizes: 0, automate: 1, rent: 1 });
      const base = listed.find(o => o.way === 'own');
      const options = ['own', 'automated', 'contract'].flatMap(way => {
        const o = listed.find(x => x.way === way);
        if (!o) return [];
        const once = +f.existing ? o.open - base.open : o.open;
        return {
          way,
          once,
          most: o.capacity,
          fixed: o.fixed * G.fixed + once / G.years, // a year, whatever it handles
          each: o.labor * G.labor + o.rent * G.fixed, // for every unit
        };
      });
      const { units, way, used } = plan.sites[id];
      const own = options.find(o => o.way === 'own');
      const auto = options.find(o => o.way === 'automated');
      const saves = auto ? (own.each - auto.each) * units : 0;
      return {
        id,
        units,
        used,
        way,
        existing: +f.existing || 0,
        options: options.map(o => ({ ...o, cost: units ? o.fixed / units + o.each : null })),
        invest: auto ? auto.once - own.once : 0,
        payback: saves > 0 ? (auto.once - own.once) / saves : null,
      };
    });
    const solved = more => M.solve(withGoals(scenario, more), quick);
    const free = solved({ automate: 1, rent: 1 });
    const own = solved({ automate: 0, rent: 0 });
    return {
      rows: rows.sort((a, b) => b.units - a.units),
      own: own.steered,
      free: free.steered,
      automated: (free.open || []).filter(id => free.sites[id].way === 'automated'),
      rented: (free.open || []).filter(id => free.sites[id].way === 'contract'),
      sites: (free.open || []).length,
    };
  }

  /* ---------------- what does each customer cost to serve? ---------------- */
  // Freight and duty go to the customer that causes them. What goods cost on arrival at a site, and what the site costs
  // to run, are shared by the units that pass through it.
  function costToServe(plan) {
    const sites = {};
    for (const id of plan.open) {
      const s = plan.sites[id];
      sites[id] = {
        perUnit: s.units ? (s.fixed + s.stockCost + Math.max(0, s.change)) / s.units : 0,
        handling: s.handling,
        landed: {},
      };
    }
    for (const l of plan.lanes) {
      if (l.kind !== 'in' || !sites[l.to]) continue;
      const at = (sites[l.to].landed[l.product] ||= { qty: 0, cost: 0 });
      at.qty += l.qty;
      at.cost += l.qty * (l.freight + l.transit + l.duty + l.premium);
    }
    const rows = {};
    for (const l of plan.lanes) {
      if (l.kind === 'in') continue;
      const r = (rows[l.to] ||= { id: l.to, qty: 0, delivery: 0, supply: 0, site: 0 });
      r.qty += l.qty;
      r.delivery += l.qty * (l.freight + (l.kind === 'out' ? l.duty : 0));
      if (l.kind === 'direct') {
        r.supply += l.qty * (l.duty + l.transit + l.premium);
        continue;
      }
      const s = sites[l.from];
      const landed = s.landed[l.product];
      r.supply += landed && landed.qty ? (l.qty * landed.cost) / landed.qty : 0;
      r.site += l.qty * (s.handling + s.perUnit);
    }
    return Object.values(rows)
      .map(r => ({ ...r, cost: r.delivery + r.supply + r.site, each: (r.delivery + r.supply + r.site) / r.qty }))
      .sort((a, b) => b.each - a.each);
  }

  return {
    greenfield,
    futures,
    FUTURES,
    knockouts,
    sensitivity,
    frontier,
    roadmap,
    ROADMAP,
    sourcing,
    rounds,
    ways,
    why,
    costToServe,
    random,
  };
})();
if (typeof module !== 'undefined') module.exports = ANALYSIS;
