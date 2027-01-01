// Questions that take more than one solve: where new sites could go, which network holds up when the future turns out
// differently, what one lost site or source would do, which assumptions matter, what speed and carbon cost, and what every
// customer costs to serve. All of them use the one model in model.js. The coming years are in decision.js.
// "each" is called with partial results, so the page can show progress.
const ANALYSIS = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const TRUCKS = typeof ROUNDS !== 'undefined' ? ROUNDS : require('./rounds.js');
  const SEA = typeof OCEANS !== 'undefined' ? OCEANS : require('./oceans.js');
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
  // the full model as candidates, which decides whether they earn their place. "local" says how dear the place of each
  // site is against the average, and so does the "local" of a city, so that a new site costs what its place costs.
  function greenfield(scenario, { most = 8, cities = [], local = {}, restarts = 10 } = {}, each) {
    const D = M.prepare(scenario);
    const { net } = scenario;
    const N = D.N;
    // where ships are in the data, water parts one place from another
    const ships = net.modes.filter(m => m.over === 'sea' && +m.outbound !== 0);
    const landOf = ships.length ? SEA.landOf : () => '';
    const wants = D.customers
      .map(id => ({ ...N[id], land: landOf(N[id]), qty: sum(D.products, k => D.demand[`${id}|${k}`] || 0) }))
      .filter(c => c.qty > 0);
    if (!wants.length || !D.sources.length) return null;
    // $ per unit and km: a full truck on the way in, a typical delivery on the way out
    const road = net.modes.filter(m => +m.outbound !== 0 && m.over !== 'sea');
    const perKm = space => {
      const cost = km => Math.min(...road.map(m => freight(m, km, space, D.goals)));
      return ((cost(800) - cost(300)) / 500) * D.goals.freight * D.goals.road;
    };
    const total = sum(wants, c => c.qty);
    const rateIn = perKm(0);
    const typicalOrder = total / wants.length / M.WEEKS / D.goals.deliveries;
    const rateOut = perKm(typicalOrder);
    // by ship: what it takes to get on board and off again, with a few hundred km on land, and then $ per unit and km.
    // Sea lanes are about a third longer than the straight line.
    const sail = (space, rate) => {
      if (!ships.length) return null;
      const cost = km => Math.min(...ships.map(m => freight(m, km, space, D.goals)));
      const each = ((cost(9000) - cost(3000)) / 6000) * 1.35;
      return {
        board: (cost(3000) - (3000 * each) / 1.35) * D.goals.freight + 300 * rate,
        rate: each * D.goals.freight,
      };
    };
    const [seaIn, seaOut] = [sail(0, rateIn), sail(typicalOrder, rateOut)];
    const carry = (a, b, rate, sea) =>
      a.land === b.land ? rate * M.straight(a, b) : sea.board + sea.rate * M.straight(a, b);
    const pullOf = (a, b, rate, sea) => (a.land === b.land ? rate : sea.rate);
    // what a unit costs on arrival from each source, apart from distance
    const pulls = [];
    for (const k of D.products) {
      const share = sum(wants, c => D.demand[`${c.id}|${k}`] || 0) / total;
      const from = D.sources
        .filter(s => D.supply[`${s.id}|${k}`] > 0)
        .map(s => ({ ...N[s.id], land: landOf(N[s.id]), premium: premiumOf(scenario, s.id, k) }));
      if (share && from.length) pulls.push({ share, from });
    }
    const facilities = net.facilities.filter(f => +f.capacity && +f.fixed_cost);
    const typical = facilities.length
      ? {
          capacity: middle(facilities.map(f => +f.capacity)),
          fixed_cost: middle(facilities.map(f => +f.fixed_cost / (local[f.id] || 1))),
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
        const landed = s => s.premium + carry(s, p, rateIn, seaIn);
        const best = from.reduce((a, b) => (landed(b) < landed(a) ? b : a));
        return { at: best, weight: share * pullOf(best, p, rateIn, seaIn), cost: share * landed(best) };
      });
    const nearest = (points, c) => {
      let best = 0;
      let low = Infinity;
      points.forEach((p, i) => {
        const d = carry(p, c, rateOut, seaOut) + p.landed;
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
        for (const p of points) {
          p.land = landOf(p);
          p.landed = sum(supplyAt(p), s => s.cost);
        }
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
            ...groups[i].map(c => ({ at: c, w: c.qty * pullOf(c, p, rateOut, seaOut) })),
            ...supplyAt(p).map(s => ({ at: s.at, w: s.weight * p.volume })),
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
      const yearly = typical.fixed_cost * by ** 0.7 * (at.local || 1);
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
          fixed_cost: round(yearly, 10000) || Math.round(yearly),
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
  //   networks = [{ name, keep }]   keep comes from MODEL.keep(plan); today: true if the goals do not bind it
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
        const mine = n.today ? { ...goals, ...M.AS_IT_IS } : goals;
        const p = M.solve({ ...base, net, goals: mine, events }, { fixed: { ...n.keep, sources: null }, rounds: 1 });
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
        byRun: rows[i].map(x => x.cost), // future by future, so that two networks can be compared in the same one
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
  // a site that is down for a while still has to be paid for, and so does the stock in it
  const STAYS = ['Warehouse costs', 'Opening and closing', 'Stock on hand'];
  const moving = p =>
    sum(
      p.terms.filter(t => !STAYS.includes(t.label)),
      t => t.cost,
    );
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
        week: (moving(p) - moving(normal)) / M.WEEKS, // what one week without it costs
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
        label: 'Losing a warehouse',
        value: clip(worst('W') * 250),
        text: `${Math.round(worst('W') * 100)}% of demand cannot be moved to the other warehouses`,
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
        text: `the open warehouses are ${Math.round((100 * load) / Math.max(1, room))}% full`,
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
    ['Warehouse running costs', (s, f) => withGoals(s, { fixed: goal(s, 'fixed') * f })],
    ['Cost to open and close', (s, f) => withGoals(s, { years: goal(s, 'years') / f })],
    ['Labor to handle a unit', (s, f) => withGoals(s, { labor: goal(s, 'labor') * f })],
    ['Duties', (s, f) => scale(s, 'duties', ['rate', 'fee'], f)],
    ['Source prices', (s, f) => scale(s, 'supply', ['purchase_price'], f)],
    ['Warehouse capacity', (s, f) => scale(s, 'facilities', ['capacity'], f)],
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

  /* ---------------- does the plan still hold? ---------------- */
  const DRIFT = [5, 10, 15, 20, 30, 40, 50]; // %
  const WATCH = [FACTORS[0], FACTORS[1]];
  // "before" is an earlier plan, { sites, cost, demand, scenario }, held against what is true now. Then, for that plan if
  // it holds and otherwise for the one on screen, how far volume and freight prices may move until other sites would save
  // "enough" percent a year.
  function hold(scenario, plan, { before = null, enough = 1 } = {}, each = () => {}) {
    const known = new Set(scenario.net.facilities.map(f => f.id));
    // the same places; how large each is and how it is run may follow the volume
    const tied = sites => ({ sites: Object.fromEntries(sites.filter(id => known.has(id)).map(id => [id, null])) });
    const brief = p => p.lanes && { cost: p.cost, steered: p.steered, open: p.open, unmet: p.unmet, served: p.served };
    const broken = (stay, best) =>
      !stay.lanes || stay.unmet > best.unmet + 1e-3 * best.demand || stay.steered - best.steered > (enough / 100) * best.steered; // prettier-ignore
    const out = { rows: [], enough, now: brief(plan), then: null };
    const rows = WATCH.length * 2;
    if (before) {
      const kept = tied(before.sites);
      const stay = M.solve(scenario, { fixed: kept });
      const { net, goals, events } = before.scenario;
      // the same with the prices of then, to tell volume from prices
      const old = M.solve({ ...scenario, goals, events, net: { ...scenario.net, modes: net.modes, rates: net.rates } }, { fixed: kept }); // prettier-ignore
      out.then = {
        cost: before.cost,
        demand: before.demand,
        lost: before.sites.filter(id => !known.has(id)),
        stay: brief(stay),
        old: brief(old),
        holds: !broken(stay, plan),
        extra: stay.lanes ? Math.max(0, stay.steered - plan.steered) : null,
      };
      each({ ...out, n: 0, of: rows });
    }
    const mine = tied(out.then && out.then.holds ? before.sites : plan.open);
    const sites = Object.keys(mine.sites);
    for (const [label, change] of WATCH) {
      const side = sign => {
        const seen = {};
        const at = i => {
          if (seen[i]) return seen[i];
          const s = change(scenario, 1 + (sign * DRIFT[i]) / 100);
          const best = M.solve(s, quick);
          const stay = M.solve(s, { fixed: mine, rounds: 1 });
          return (seen[i] = {
            to: sign * DRIFT[i],
            breaks: !!best.lanes && broken(stay, best),
            full: !stay.lanes || stay.unmet > best.unmet + 1e-3 * best.demand,
            opens: best.lanes ? best.open.filter(id => !sites.includes(id)) : [],
            closes: best.lanes ? sites.filter(id => !best.open.includes(id)) : [],
            saves: best.lanes && stay.lanes ? stay.steered - best.steered : null,
          });
        };
        // the first step at which it breaks, by halving
        let [low, high] = [0, DRIFT.length];
        while (low < high) {
          const mid = (low + high) >> 1;
          if (at(mid).breaks) high = mid;
          else low = mid + 1;
        }
        return { until: low ? sign * DRIFT[low - 1] : 0, then: low < DRIFT.length ? at(low) : null };
      };
      const row = { label, low: null, high: null };
      out.rows.push(row);
      for (const [k, sign] of [
        ['high', 1],
        ['low', -1],
      ]) {
        row[k] = side(sign);
        each({ ...out, rows: out.rows.filter(r => r.high && r.low), n: out.rows.length * 2 - (k === 'high' ? 1 : 0), of: rows }); // prettier-ignore
      }
    }
    return out;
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
      const p = n === now ? plan : settled ? last.p : M.solve(s, { ...quick, from: plan.open });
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

  /* ---------------- is this offer for warehouse space any good? ---------------- */
  // asked: { site, price, fee, once, capacity }. The best plan that uses the offer against the best one without it, and
  // the price at which the two cost the same. Then the same limit for every other place, for an offer that charges by the
  // unit alone and gets at least a quarter of the site's volume.
  function offer(scenario, plan, asked, each) {
    const G = { ...M.GOALS, ...scenario.goals };
    const all = scenario.net.offers || [];
    const others = o => all.filter(x => x.site !== o.site || (x.name || '') !== (o.name || ''));
    const solve = (site, offers, options, least) => {
      const facilities = least
        ? scenario.net.facilities.map(f => (f.id === site ? { ...f, min_load: least } : f))
        : scenario.net.facilities;
      const net = { ...scenario.net, offers, facilities };
      // a least volume only holds for a site the model is free to leave out
      return M.solve({ ...scenario, net, sites: { ...scenario.sites, [site]: least ? 'auto' : 'open' } }, options);
    };
    const using = (o, options, rest = others(o)) => solve(o.site, [...rest, { ...o, only: 1 }], options, o.least);
    // The cost is a curve of the price that rises ever more slowly, since a dearer offer gets less to do. So following
    // its slope from a price that is too low never goes past the price where the offer stops paying.
    function limit(o, best, options, start = null, seen = [], rest) {
      let price = start ? o.price : 0;
      let p = start || using({ ...o, price }, options, rest);
      if (p.lanes) seen.push({ price, saves: best - p.steered });
      if (!p.lanes || p.steered >= best) return null;
      let load = 0; // what it still gets to do close to that price
      for (let i = 0; i < 8; i++) {
        const { units } = p.sites[o.site] || { units: 0 };
        if (units > 0) load = units;
        const more = units > 0 ? (best - p.steered) / (units * G.fixed) : 0;
        price += more;
        if (more <= Math.max(0.005, price * 0.002)) break;
        p = using({ ...o, price }, options, rest);
        if (p.lanes) seen.push({ price, saves: best - p.steered });
        if (!p.lanes || p.steered >= best) break;
      }
      return { price, units: load };
    }
    const brief = p =>
      p.lanes && {
        cost: p.cost,
        steered: p.steered,
        fast: p.fast,
        open: p.open,
        units: (p.sites[asked.site] || { units: 0 }).units,
        way: p.open.includes(asked.site) ? p.sites[asked.site].way : '',
        size: p.open.includes(asked.site) ? p.sites[asked.site].size : '',
      };
    const without =
      others(asked).length < all.length
        ? M.solve({ ...scenario, net: { ...scenario.net, offers: others(asked) } })
        : plan;
    const used = using(asked);
    const out = {
      asked,
      without: brief(without),
      used: brief(used),
      own: null,
      points: [],
      rows: [],
      limit: null,
    };
    if (!used.lanes || !without.lanes) return out;
    out.saves = without.steered - used.steered;
    if (each) each({ ...out, n: 0, of: 1 });
    out.own = brief(
      solve(
        asked.site,
        all.filter(o => o.site !== asked.site),
      ),
    );
    const points = [{ price: asked.price, saves: out.saves }];
    out.limit = limit(asked, without.steered, undefined, out.saves > 0 ? used : null, points);
    out.known = true;
    // two more prices, for the picture: for nothing, and well above both
    for (const price of [0, 1.35 * Math.max(asked.price, out.limit ? out.limit.price : 0)]) {
      const p = points.some(x => x.price === price) ? {} : using({ ...asked, price });
      if (p.lanes) points.push({ price, saves: without.steered - p.steered });
    }
    out.points = points
      .sort((a, b) => a.price - b.price)
      .filter((x, i, all) => !i || x.price > all[i - 1].price + 1e-6);
    if (each) each({ ...out, n: 0, of: 1 });
    // the places in the plan, then the ones that would bring the plan closest to its customers
    const { nodes, facilities, demand } = scenario.net;
    const at = Object.fromEntries(nodes.map(n => [n.id, n]));
    const nearest = c => Math.min(...plan.open.map(id => M.straight(at[id], at[c])));
    const now = Object.fromEntries(demand.map(d => [d.customer, nearest(d.customer)]));
    const closer = id => sum(demand, d => +d.qty * Math.max(0, now[d.customer] - M.straight(at[id], at[d.customer])));
    const free = facilities
      .filter(f => f.id !== asked.site && !+f.existing && (scenario.sites || {})[f.id] !== 'closed')
      .map(f => ({ ...f, inPlan: plan.open.includes(f.id), gain: closer(f.id) }))
      .sort((a, b) => b.gain - a.gain);
    const rest = [...free.filter(f => f.inPlan), ...free.filter(f => !f.inPlan).slice(0, 6)];
    // the other offers in the same way: against the best plan that leaves only this one out
    if (all.length) {
      out.quotes = [];
      for (const o of all.slice(0, 20)) {
        const s = plan.sites[o.site];
        const inPlan = !!s && s.open && s.size === M.offerName(all, o);
        const base = inPlan ? M.solve({ ...scenario, net: { ...scenario.net, offers: others(o) } }) : plan;
        const p = using(o);
        const most = p.lanes && base.lanes ? limit(o, base.steered, quick) : null;
        out.quotes.push({
          ...o,
          saves: p.lanes && base.lanes ? base.steered - p.steered : null,
          most: most ? most.price : 0,
          inPlan,
        });
        if (each) each({ ...out, quotes: [...out.quotes], n: 0, of: 1 });
      }
    }
    for (const [i, f] of rest.entries()) {
      // for a volume worth an offer: a price that only holds for a handful of units helps nobody
      const o = { site: f.id, price: 0, fee: 0, once: 0, capacity: +f.capacity, least: +f.capacity / 4 };
      const offers = all.filter(x => x.site !== f.id);
      const best =
        offers.length < all.length ? M.solve({ ...scenario, net: { ...scenario.net, offers } }, quick) : plan;
      const most = best.lanes ? limit(o, best.steered, quick, null, [], offers) : null;
      out.rows.push({ id: f.id, inPlan: f.inPlan, ...(most || { price: 0, units: 0 }) });
      if (each) each({ ...out, rows: [...out.rows], n: i + 1, of: rest.length });
    }
    return out;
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

  /* ---------------- what today's sites can still give ---------------- */
  // Better ways to run the sites that are there, without opening or closing one: { id: scenario => scenario }. Those that
  // change nothing in this network are left out.
  function levers(scenario) {
    const { net } = scenario;
    const G = { ...M.GOALS, ...scenario.goals };
    const goals = more => s => ({ ...s, goals: { ...s.goals, ...more } });
    const change = (list, key, by) => list.map(x => (+x[key] ? { ...x, [key]: x[key] * by } : x));
    const list = {
      // every customer from the best of today's sites, instead of the one the shipments show
      assign: (net.current || []).length && (s => ({ ...s, net: { ...s.net, current: [] } })),
      share: G.stops < 2 && goals({ stops: 4 }),
      bulk: s => ({
        ...goals({ deliveries: G.deliveries / 2 })(s),
        net: { ...s.net, nodes: change(s.net.nodes, 'orders_per_week', 0.5) },
      }),
      restock: G.service > 0 && G.reorder >= 2 && goals({ reorder: G.reorder / 2 }),
      range: G.service > 0 && (s => ({
        ...goals({ articles: G.articles * 0.8 })(s),
        net: { ...s.net, products: change(s.net.products, 'articles', 0.8) },
      })),
    }; // prettier-ignore
    return Object.fromEntries(Object.entries(list).filter(([, f]) => f));
  }
  // Each lever comes on top of the ones before it, so nothing is counted twice, and the best network on top of them all.
  // "without" lists the ones the user does not count on. -> { today, rows: [{ id, on, saves, alone, plan }], run, best }
  function inPlace(scenario, plan, { without = [] } = {}, each = () => {}) {
    const today = M.today(scenario);
    if (!today || !today.lanes) return null;
    const brief = p => ({
      cost: p.cost,
      unmet: p.unmet,
      demand: p.demand,
      fast: p.fast,
      days: p.days,
      co2: p.co2,
      open: p.open,
    });
    const all = Object.entries(levers(scenario));
    const out = { today: brief(today), rows: [], run: brief(today), best: null, alone: today.cost - plan.cost };
    let [at, before] = [scenario, today];
    all.forEach(([id, change], i) => {
      const alone = M.today(change(scenario));
      const row = { id, on: !without.includes(id), alone: today.cost - alone.cost, saves: 0 };
      if (row.on) {
        const after = before === today ? alone : M.today(change(at));
        row.saves = before.cost - after.cost;
        // one that does not help here is not asked of anybody
        if (row.saves > 1e-4 * today.cost) {
          row.moved = Object.entries(after.customers)
            .map(([j, c]) => ({
              id: j,
              qty: c.served,
              from: ((before.customers[j] || {}).from || [])[0],
              to: c.from[0],
            }))
            .filter(c => c.from && c.to && c.from !== c.to)
            .sort((a, b) => b.qty - a.qty);
          [at, before] = [change(at), after];
        } else [row.on, row.saves] = [false, 0];
      }
      out.rows.push(row);
      out.run = brief(before);
      each({ ...out, n: i + 1, of: all.length + 1 });
    });
    const best = before === today ? plan : M.solve(at, quick);
    out.best = brief(best);
    return out;
  }

  /* ---------------- pay a tariff, switch suppliers or move? ---------------- */
  // What the tariffs in effect add to the cost of the sites that run today: with the purchases of before ("pay"), with the
  // best purchases there are now ("same"), and in the best network ("best"); who delivers what in each case; and the first
  // two for lower and higher tariffs. Without a tariff in effect it plays one of "size" points on everything from abroad.
  function tariffs(scenario, plan, { size = 25 } = {}, each = () => {}) {
    const { net } = scenario;
    const N = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const events = scenario.events || [];
    const makers = net.nodes.filter(n => n.type === 'S');
    const home = M.homeOf(net);
    const set = events.filter(e => e.kind === 'tariff' && e.on !== false && M.allYear(e) && +e.size > 0);
    const on = set.length
      ? set
      : [...new Set(makers.map(n => n.country))]
          .filter(c => c && c !== home)
          .map(target => ({ kind: 'tariff', target, size, from: 1, to: 12, on: true }));
    const taxed = on.map(e => ({ country: e.target, size: +e.size }));
    const out = { example: !set.length, taxed, rows: [], steps: [] };
    if (!on.length) return out;
    const rest = events.filter(e => !set.includes(e));
    const at = k => ({ ...scenario, events: [...rest, ...on.map(e => ({ ...e, size: e.size * k }))] });
    const run = s => M.today(s) || M.solve(s, { fixed: plan.open });
    const before = run(at(0));
    const same = run(at(1));
    if (!before.lanes || !same.lanes) return null;
    const taxOn = p => M.tariffBill({ ...scenario, events: on }, p);
    const bill = taxOn(before);
    const points = id => sum(taxed.filter(t => t.country === N[id].country), t => t.size); // prettier-ignore
    const bought = (p, id) => (p.sources[id] || { units: 0 }).units;
    Object.assign(out, {
      before: before.cost,
      pay: bill.cost,
      units: bill.units,
      left: taxOn(same).units, // still bought where the tariff is
      same: same.cost - before.cost,
      open: before.open,
      rows: makers
        .map(n => ({
          id: n.id,
          country: n.country,
          points: points(n.id),
          before: bought(before, n.id),
          after: bought(same, n.id),
        }))
        .filter(r => r.before || r.after),
    });
    // the same for lower and higher tariffs, from none to twice as much
    const now = Math.max(...taxed.map(t => t.size));
    const most = Math.max(50, 2 * now);
    const marks = Array.from({ length: 11 }, (_, i) => (i * most) / 10);
    for (const x of marks) {
      const p = x ? run(at(x / now)) : before;
      const pay = (bill.cost * x) / now;
      const added = Math.max(0, p.cost - before.cost);
      out.steps.push({ points: x, pay, same: Math.min(pay, added), units: taxOn(p).units });
    }
    out.now = now;
    // a source without the tariff that is at its limit: what a fifth more from there would save
    const flow = {};
    for (const l of same.lanes) flow[`${l.from}|${l.product}`] = (flow[`${l.from}|${l.product}`] || 0) + l.qty;
    const still = new Set(same.lanes.filter(l => N[l.from].type === 'S' && points(l.from)).map(l => l.product));
    const makes = net.supply.filter(s => still.has(s.product) && N[s.supplier]);
    out.alone = [...still].filter(k => !makes.some(s => s.product === k && !points(s.supplier) && +s.qty > 0));
    const full = makes.filter(
      s => !points(s.supplier) && +s.qty > 0 && flow[`${s.supplier}|${s.product}`] > 0.98 * s.qty,
    );
    out.more = full
      .slice(0, 5)
      .map(s => {
        const supply = net.supply.map(x => (x === s ? { ...x, qty: x.qty * 1.2 } : x));
        const p = run({ ...at(1), net: { ...net, supply } });
        return { id: s.supplier, product: s.product, qty: 0.2 * s.qty, saves: same.cost - p.cost };
      })
      .filter(x => x.saves > 1e-3 * same.cost)
      .sort((a, b) => b.saves - a.saves);
    each({ ...out });
    // new sites on top, and whether the tariff is what makes them the best ones
    const best = out.example ? M.solve(at(1), quick) : plan;
    const calm = M.solve(at(0), quick);
    if (best.lanes && calm.lanes) {
      out.best = { cost: best.cost - before.cost, open: best.open };
      out.calm = { cost: calm.cost - before.cost, open: calm.open };
      for (const r of out.rows) r.best = bought(best, r.id);
    }
    return out;
  }

  return {
    greenfield,
    levers,
    inPlace,
    tariffs,
    futures,
    FUTURES,
    knockouts,
    sensitivity,
    frontier,
    sourcing,
    rounds,
    ways,
    offer,
    hold,
    why,
    costToServe,
    random,
  };
})();
if (typeof module !== 'undefined') module.exports = ANALYSIS;
