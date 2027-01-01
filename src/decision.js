// The coming years, and the decision they ask for: when to make each move, what keeping today's network would cost, what
// the alternatives take and give back, what waiting costs, and how wrong the assumptions may be before the answer turns.
// Every year is priced with the one model in model.js. "each" is called with progress and partial results.
const DECISION = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const quick = { rounds: 1, timeLimit: 3000 };
  const LONG_TERM = {
    years: 5,
    growth: 5, // demand, % a year
    inflation: 3, // freight, site and labor costs, % a year
    discount: 8, // % a year
    pace: 2, // most sites that change in one year
    lead: 6, // months from the decision until a new or closed site takes effect
    overlap: 2, // months that a closing site keeps running next to the one that takes over
    overflow: 50, // what rented space next to a full site asks on top of the cost per unit in your own, %
  };
  const DOUBT = 0.03; // how much cheaper than its guess a year may turn out, as a share of its cost
  const same = (a, b) => {
    const ids = Object.keys(a);
    return ids.length === Object.keys(b).length && ids.every(id => a[id] === b[id]);
  };

  /* ---------------- pricing the years ---------------- */
  // Demand grows and prices rise. A set of sites is { id: size }; what it costs in one year is worked out once.
  function horizon(scenario, options = {}) {
    const o = { ...LONG_TERM, ...options };
    const { net } = scenario;
    const goals = { ...M.GOALS, ...scenario.goals };
    const F = Object.fromEntries(net.facilities.map(f => [f.id, f]));
    const sizes = id => M.sizesOf(net, F[id], goals);
    const sizeOf = (id, name) => sizes(id).find(s => s.name === name) || sizes(id)[0];
    const now = Object.fromEntries(net.facilities.filter(f => +f.existing).map(f => [f.id, sizes(f.id)[0].name]));
    const rise = year => (1 + o.inflation / 100) ** (year - 1);
    const worth = year => (1 + o.discount / 100) ** -(year - 1);
    // "if" makes demand or freight a share of what is expected: { demand: 0.8 } is a fifth less in every year
    const at = (year, { demand = 1, freight = 1 } = {}) => ({
      ...scenario,
      goals: {
        ...goals,
        demand: goals.demand * demand * (1 + o.growth / 100) ** (year - 1),
        freight: goals.freight * freight * rise(year),
        fixed: goals.fixed * rise(year),
        labor: goals.labor * rise(year),
      },
    });
    // opening and closing are charged when they happen, not spread over the years
    const upright = s => ({ ...s, goals: { ...s.goals, years: 1e9, single: 0 } });
    const known = new Map();
    const once = (name, f) => (known.has(name) || known.set(name, f()), known.get(name));
    const text = sites =>
      Object.keys(sites)
        .sort()
        .map(id => `${id}=${sites[id]}`)
        .join('|');
    // Nobody turns orders away because a warehouse is full: the goods go to rented space next door, at a price. That
    // space is a second site at the same spot, without a yearly cost of its own but dearer by the unit.
    const NEXT = ' +';
    const nextDoor = (id, name, { fixed, labor }) => {
      const size = sizeOf(id, name);
      const rent = size.capacity ? (size.fixed * fixed) / size.capacity / labor : 0;
      const own = size.labor + size.rent;
      const each = (own + (size.way === 'contract' ? 0 : rent)) * (1 + o.overflow / 100);
      return { each, extra: (each - own) * labor }; // what it costs, and how much that is on top of your own space
    };
    const withOverflow = (s, sites) => {
      const place = Object.fromEntries(net.nodes.map(n => [n.id, n]));
      const extra = Object.entries(sites).map(([id, name]) => {
        return {
          ...F[id],
          id: id + NEXT,
          existing: 1,
          fixed_cost: 0,
          open_cost: 0,
          close_cost: 0,
          min_load: 0,
          capacity: sizeOf(id, name).capacity * 3,
          handling_cost: nextDoor(id, name, s.goals).each,
        };
      });
      return {
        ...s,
        net: {
          ...net,
          nodes: [...net.nodes, ...extra.map(f => ({ ...place[f.id.slice(0, -NEXT.length)], id: f.id }))],
          facilities: [...net.facilities, ...extra],
          current: (net.current || []).flatMap(c => [c, { ...c, site: c.site + NEXT }]),
        },
      };
    };
    // sites that cannot hold the demand, however it is spread, need no look without that space
    const space = Object.fromEntries(net.products.map(p => [p.id, +p.capacity_use || 1]));
    const units = sum(net.demand, d => +d.qty || 0);
    const load = sum(net.demand, d => (+d.qty || 0) * (space[d.product] || 1));
    const usable = ({ way, capacity }) => capacity * (way === 'contract' ? 1 : 1 - goals.spare / 100);
    const spill = (sites, volume) =>
      Math.max(0, volume - (sum(Object.entries(sites), ([id, name]) => usable(sizeOf(id, name))) * units) / load);
    const plain = !goals.direct && !(scenario.events || []).length;
    const short = (sites, { demand }) => plain && spill(sites, units * demand) > 0.001 * units * demand + 1;
    // what the sources cannot deliver in a year, whatever the sites
    const lack = year => {
      const { demand } = at(year).goals;
      return sum(net.products, ({ id }) => {
        const all = list => sum(list, r => (r.product === id ? +r.qty || 0 : 0));
        const from = net.supply.filter(s => (scenario.sites || {})[s.supplier] !== 'closed');
        return Math.max(0, all(net.demand) * demand - all(from));
      });
    };
    let sharing; // which customers share a truck: the rounds of the first plan stand for all years
    const price = (sites, year, change = {}) =>
      once([text(sites), year, change.demand, change.freight].join('/'), () => {
        const s = upright(at(year, change));
        if (!short(sites, s.goals)) {
          const p = M.solve(s, { fixed: { sites, sharing }, rounds: 1 });
          if (!p.lanes || p.unmet < 1) return p;
        }
        const all = { ...sites, ...Object.fromEntries(Object.keys(sites).map(id => [id + NEXT, null])) };
        const p = together(M.solve(withOverflow(s, sites), { fixed: { sites: all, sharing }, rounds: 1 }));
        // what the rented space costs on top of your own
        p.extra = sum(Object.entries(p.spilt || {}), ([id, qty]) => qty * nextDoor(id, sites[id], s.goals).extra);
        return p;
      });
    // today's network, with today's customers where they are known
    const today = (year, change = {}) =>
      once(['today', year, change.demand, change.freight].join('/'), () => {
        const s = upright(at(year, change));
        const p = M.today(s);
        return p.lanes && p.unmet >= 1 ? together(M.today(withOverflow(s, now))) : p;
      });
    // the space next door counts as part of its site; plan.over is what went through it
    const together = p => {
      if (!p.lanes) return p;
      const home = id => (id.endsWith(NEXT) ? id.slice(0, -NEXT.length) : id);
      const lanes = new Map();
      for (const l of p.lanes) {
        const lane = { ...l, from: home(l.from), to: home(l.to) };
        const at = [lane.kind, lane.from, lane.to, lane.product, lane.mode].join('|');
        if (lanes.has(at)) lanes.get(at).qty += l.qty;
        else lanes.set(at, lane);
      }
      const out = {
        ...p,
        lanes: [...lanes.values()],
        sites: {},
        open: p.open.filter(id => home(id) === id),
        over: 0,
        spilt: {},
      };
      for (const [id, x] of Object.entries(p.sites)) if (home(id) === id) out.sites[id] = { ...x };
      for (const [id, x] of Object.entries(p.sites)) {
        if (home(id) === id) continue;
        const to = out.sites[home(id)];
        for (const k of ['units', 'load', 'stock', 'stockCost']) to[k] += x[k];
        to.used = to.capacity ? to.load / to.capacity : 0;
        to.customers = new Set(out.lanes.filter(l => l.from === home(id)).map(l => l.to)).size;
        out.over += x.units;
        out.spilt[home(id)] = x.units;
      }
      out.customers = Object.fromEntries(
        Object.entries(p.customers).map(([id, c]) => [id, { ...c, from: [...new Set(c.from.map(home))] }]),
      );
      return out;
    };
    const over = p => p.over || 0;
    // About what a set of sites costs in another year than the one it was priced for: the same flows, with the demand
    // and the prices of that year, rented space for what does not fit, and orders lost where the sources run out.
    const guess = (sites, p, from, year) => {
      const g = at(year).goals;
      const [was, is] = [lack(from), lack(year)];
      const volume = units * g.demand - is;
      const [less, dear] = [volume / Math.max(1, units * at(from).goals.demand - was), rise(year) / rise(from)];
      const unmet = Math.max(0, p.unmet - was) * less + is;
      const by = { 'Warehouse costs': dear, 'Opening and closing': 0, 'Source commitments': 1, 'Lost sales': 0 };
      for (const label of ['Handling', 'Contract space', 'Freight in', 'Freight out']) by[label] = less * dear;
      const least = Math.min(...Object.entries(sites).map(([id, name]) => nextDoor(id, name, g).extra));
      const cost =
        sum(p.terms, t => t.cost * (by[t.label] ?? less)) +
        spill(sites, volume) * Math.max(least, over(p) ? p.extra / p.over : 0) -
        (p.extra || 0) * less * dear +
        unmet * goals.lostSale;
      const fixed = Object.fromEntries(Object.entries(p.sites).map(([id, x]) => [id, { fixed: x.fixed * dear }]));
      const more = { sites: fixed, served: p.served * less, demand: units * g.demand, co2: p.co2 * less };
      return { ...p, ...more, unmet, cost, guess: cost };
    };
    const weight = p => M.weight(p, goals);
    // A site whose lease still runs cannot close before it ends: until then it stays, whatever a plan would like.
    const leased = (id, year) => id in now && (+F[id].lease || 0) >= year;
    const hold = (sites, year) => {
      const kept = Object.keys(now).filter(id => !(id in sites) && leased(id, year));
      return kept.length ? { ...sites, ...Object.fromEntries(kept.map(id => [id, now[id]])) } : sites;
    };
    // how many sites too many or too few a set has for the goals; sites that must run or may not are no fault of it
    const state = net.facilities.map(f => M.stateOf(scenario, f));
    const most = goals.maxSites ? Math.max(goals.maxSites, state.filter(s => s === 'open').length) : Infinity;
    // no site above a quarter of the volume takes at least four
    const wanted = Math.max(goals.minSites || 0, goals.maxShare < 100 ? Math.ceil(100 / goals.maxShare - 1e-9) : 0);
    const least = Math.min(wanted, state.filter(s => s !== 'closed').length);
    const outside = sites => {
      const n = Object.keys(sites).length;
      return Math.max(0, n - most, least - n);
    };
    // rules for the new network that a plan does not keep, such as the most one site may carry
    const breaks = p => {
      const at = Object.fromEntries(net.nodes.map(n => [n.id, n.country || '']));
      const home = M.homeOf(net);
      const bought = {};
      for (const l of p.lanes) if (l.kind !== 'out') bought[at[l.from]] = (bought[at[l.from]] || 0) + l.qty;
      const abroad = Object.keys(bought).filter(c => c && c !== home);
      const top = Math.max(0, ...abroad.map(c => bought[c]));
      return 100 * p.topShare > goals.maxShare + 0.5 || 100 * top > (goals.maxCountry + 0.5) * p.served;
    };
    const priced = (sites, year, change) => (same(sites, now) ? today(year, change) : price(sites, year, change));

    /* one-off costs of going from one set of sites to the next */
    const openCost = (id, size) => {
      const s = sizeOf(id, size);
      return +F[id].existing && !s.open ? +F[id].close_cost || 0 : s.open;
    };
    const step = (from, to) => {
      const out = { opened: [], extended: [], closed: [], moves: [], cost: 0 };
      for (const [id, size] of Object.entries(to)) {
        const is = sizeOf(id, size).way;
        if (!(id in from)) {
          out.opened.push(id);
          out.moves.push([is === 'contract' ? 'rent' : 'open', id, is]);
          out.cost += openCost(id, size);
        } else if (from[id] !== size) {
          const was = sizeOf(id, from[id]).way;
          out.extended.push(id);
          const hands = is === 'contract' && was !== 'contract'; // a provider takes over: your own operation ends
          out.moves.push([
            hands ? 'hand' : is === 'automated' ? 'automate' : was === 'contract' ? 'build' : 'extend',
            id,
          ]);
          out.cost += hands ? sizeOf(id, size).open + (+F[id].close_cost || 0) : openCost(id, size);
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
    // A year in which sites change: the old network does the work until the new one is ready, and what closes keeps
    // running next to it for a while. A company that starts from nothing has no old network to lean on.
    const during = (year, s, before, after) => {
      const calm = !s.moves.length || !before;
      const lead = calm ? 0 : Math.min(12, Math.max(0, o.lead));
      const overlap = calm ? 0 : Math.min(12 - lead, Math.max(0, o.overlap));
      const double = (overlap / 12) * sum(s.closed, id => (before.sites[id] || { fixed: 0 }).fixed);
      const blend = f => (lead / 12) * (lead ? f(before) : 0) + (1 - lead / 12) * f(after);
      return {
        lead,
        overlap,
        double,
        run: blend(p => p.cost) + double,
        weight: blend(weight) + double,
        unmet: blend(p => p.unmet),
        over: blend(over),
      };
    };
    const useRounds = plan => (sharing = plan.sharing);
    return {
      o,
      net,
      goals,
      F,
      sizes,
      now,
      rise,
      worth,
      at,
      load,
      guess,
      price,
      priced,
      today,
      over,
      weight,
      leased,
      hold,
      outside,
      breaks,
      step,
      during,
      useRounds,
    };
  }

  /* ---------------- when to make each move ---------------- */
  // Only so many sites can change in one year. The moves come from the best network now and the best one in the last year;
  // every mix of them is priced in every year, and the cheapest path through the years is found by dynamic programming.
  // A move that is made is not taken back later.
  function roadmap(scenario, options = {}, each, H = horizon(scenario, options)) {
    const {
      o,
      net,
      sizes,
      now,
      rise,
      worth,
      at,
      price,
      priced,
      today,
      over,
      guess,
      leased,
      hold,
      outside,
      step,
      during,
    } = H;
    const first = M.solve(at(1), quick);
    H.useRounds(first);
    const last = M.solve(at(o.years), quick);
    if (!first.lanes || !last.lanes) return null;

    /* the moves worth considering */
    const target = { ...M.keep(first).sites, ...M.keep(last).sites };
    const plain = id => sizes(id)[0].name;
    const sizeOf = id => target[id] || plain(id);
    // a site may start in one form and grow into another, such as contract space first and a building of your own later
    const early = Object.fromEntries(
      Object.entries(M.keep(first).sites).filter(([id, size]) => !(id in now) && size !== target[id]),
    );
    let moves = [
      ...Object.keys(target)
        .filter(id => !(id in now))
        .map(id => ({ id, kind: 'open' })),
      ...Object.keys(early).map(id => ({ id, kind: 'switch' })),
      ...Object.keys(now)
        .filter(id => id in target && sizeOf(id) !== plain(id))
        .map(id => ({ id, kind: 'extend' })),
      ...Object.keys(now)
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
        const base = H.weight(price(all, year));
        return m => {
          const without = { ...all };
          if (m.kind === 'open') delete without[m.id];
          else if (m.kind === 'switch') without[m.id] = early[m.id];
          else without[m.id] = plain(m.id);
          return same(without, all) || !Object.keys(without).length ? 0 : H.weight(price(without, year)) - base;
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
      const sites = { ...now };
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
    const load = H.load * H.goals.demand;
    const building = !Object.keys(now).length; // nothing runs today, so the first year may open as many as it takes
    const ones = mask => mask.toString(2).replace(/0/g, '').length;
    const runs = Array.from({ length: o.years }, () => new Map());
    const roomy = (sites, year) => room(sites) >= load * (1 + o.growth / 100) ** (year - 1) * 0.9;
    // where the goals allow too few sites for the demand, those mixes are priced all the same
    const tight = !sets.some(s => !outside(s.sites) && roomy(s.sites, o.years));
    const allowed = (s, year) => {
      if (!building && ones(s.mask) > o.pace * year) return false; // more moves than there was time for
      if (moves.some((m, i) => (s.mask >> i) & 1 && m.kind === 'close' && leased(m.id, year))) return false;
      if (s.mask === 0 || s.mask === sets[sets.length - 1].mask) return true;
      // far too small to carry the demand: not worth pricing unless there is nothing better
      return roomy(s.sites, year) || (tight && outside(s.sites) <= outside(now));
    };
    // Every mix is priced in one year, the last one it can carry the demand of, and guessed for the others. Whatever ends
    // up on the cheapest path is then priced in full, until nothing on it is a guess any more.
    let done = 0;
    let count = sets.length;
    const full = (mask, year) => {
      const p = priced(mix.get(mask), year);
      const was = runs[year - 1].get(mask);
      if (was && was.guess) off[year - 1].push(p.cost / was.guess);
      runs[year - 1].set(mask, p);
      if (each && ++done % 10 === 0) each(Math.min(done, count - 1), count);
      return p;
    };
    const mix = new Map(sets.map(s => [s.mask, s.sites]));
    const years = Array.from({ length: o.years }, (_, i) => i + 1);
    const off = years.map(() => []); // how full prices came out against their guesses
    for (const s of sets) {
      let p = null;
      let known = o.years;
      // from the busiest year to the quietest, so that a guess never has more to carry than its year of origin
      for (const year of o.growth < 0 ? years : [...years].reverse()) {
        if (!allowed(s, year)) continue;
        if (!p || s.mask === 0) [p, known] = [full(s.mask, year), year];
        else runs[year - 1].set(s.mask, guess(s.sites, p, known, year));
      }
    }
    count = done * 1.3;

    // a limit on the number of sites is met as early as the pace allows: a year outside it outweighs any saving
    const never = 10 * (runs[o.years - 1].get(0) || last).cost;
    const fault = new Map(sets.map(s => [s.mask, never * outside(s.sites)]));
    const steps = new Map();
    const change = (from, mask) => {
      const at = from * 4096 + mask;
      if (!steps.has(at)) steps.set(at, step(from === -1 ? now : mix.get(from), mix.get(mask)));
      return steps.get(at);
    };
    // staying as you are is always possible, even where the first look found the mix too small to price
    const running = (mask, year) => {
      const known = years.findLast(y => runs[y - 1].has(mask) && !runs[y - 1].get(mask).guess);
      if (!runs[year - 1].has(mask))
        if (known) runs[year - 1].set(mask, guess(mix.get(mask), runs[known - 1].get(mask), known, year));
        else full(mask, year);
      return runs[year - 1].get(mask);
    };
    // A guess counts for a little less than the most favourable one so far, so that it is looked into when in doubt.
    // A handful of comparisons tells how far to trust the others.
    const doubtOf = year => {
      const seen = off[year - 1];
      return o.doubt ?? (seen.length < 8 ? DOUBT - Math.min(0, ...seen.map(r => r - 1)) : 1.015 - Math.min(...seen));
    };
    const cheapest = () => {
      let paths = new Map([[-1, { cost: 0, steps: [] }]]);
      for (let year = 1; year <= o.years; year++) {
        const next = new Map();
        for (const from of paths.keys()) if (from !== -1) running(from, year);
        for (const [mask, p] of runs[year - 1]) {
          let best = null;
          for (const [from, path] of paths) {
            // a move is made once and for good: nobody closes a warehouse to open it again two years later
            if (from !== -1 && (from & mask) !== from) continue;
            const s = change(from, mask);
            if (s.moves.length > o.pace && !(building && year === 1)) continue;
            const was = !s.moves.length ? p : from === -1 ? (building ? null : today(year)) : runs[year - 1].get(from);
            const y = during(year, s, was, p);
            const doubt = p.guess ? doubtOf(year) * p.cost : 0;
            const cost = path.cost + worth(year) * (y.weight - doubt + s.cost * rise(year)) + fault.get(mask);
            if (!best || cost < best.cost) best = { cost, path, year, s, y, plan: p, mask, from };
          }
          if (best) next.set(mask, best);
        }
        paths = next;
      }
      return [...paths.values()].reduce((a, b) => (!a || b.cost < a.cost ? b : a), null);
    };
    let best = cheapest();
    for (let again = true; best && again;) {
      again = false;
      for (let x = best; x.year; x = x.path)
        for (const mask of [x.mask, x.from])
          if (mask !== -1 && running(mask, x.year).guess) again = !!full(mask, x.year);
      if (again) best = cheapest();
    }
    if (!best) return null;
    const way = [];
    for (let x = best; x.year; x = x.path)
      way.unshift({
        year: x.year,
        ...x.s,
        cost: x.s.cost * rise(x.year),
        run: x.y.run,
        unmet: x.y.unmet,
        over: x.y.over,
        plan: x.plan,
        sites: mix.get(x.mask),
      });

    /* the alternatives it is measured against */
    const total = steps => sum(steps, s => worth(s.year) * (s.run + s.cost));
    const stay = building
      ? null
      : years.map(year => {
          const p = today(year);
          return { year, cost: 0, run: p.cost, over: over(p), unmet: p.unmet, demand: p.demand };
        });
    const all = M.keep(last).sites;
    const once = years.map(year => {
      const [before, after] = [year === 1 ? now : hold(all, year - 1), hold(all, year)];
      const s = step(before, after);
      const was = year === 1 ? (building ? null : today(year)) : priced(before, year);
      return { year, cost: s.cost, run: during(year, s, was, priced(after, year)).run };
    });
    return {
      options: o,
      total: total(way),
      steps: way.map(s => ({
        ...s,
        demand: s.plan.demand,
        days: s.plan.days,
        used:
          sum(s.plan.open, id => s.plan.sites[id].load) /
          Math.max(
            1,
            sum(s.plan.open, id => s.plan.sites[id].capacity),
          ),
      })),
      stay: stay && {
        total: total(stay),
        years: stay.map(s => s.run),
        over: stay.map(s => s.over / Math.max(1, s.demand)),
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

  /* ---------------- is it worth it, and what if we wait? ---------------- */
  // The options next to each other: today's network, the best single project, the step-by-step plan, the plan on screen
  // all at once, and the same sites in rented space. Each one is played month by month against changing nothing.
  function decide(scenario, plan, options = {}, each = () => {}) {
    const H = horizon(scenario, options);
    const { o, F, now, worth, rise, today, priced, over, weight, leased, hold, outside, breaks, step, during } = H;
    if (!Object.keys(now).length || !today(1).lanes) return null;
    const path = roadmap(scenario, options, (n, of) => each({ n: 0.7 * n, of }), H);
    if (!path) return null;
    const years = Array.from({ length: o.years }, (_, i) => i + 1);
    const always = sites => years.map(year => hold(sites, year));
    const listed = (id, on = H) => (on.sizes(id).find(s => s.name === 'as listed') || on.sizes(id)[0]).name;
    const without = (sites, id) => Object.fromEntries(Object.entries(sites).filter(([k]) => k !== id));

    /* one option over the years, as a company would see it: money out first, savings later */
    // "times" makes the one-off costs come out higher than planned
    function play(sets, { on = H, change = {}, times = 1 } = {}) {
      const out = { value: 0, aims: 0, invest: 0, spent: 0, cash: [0], steps: [], moves: 0 };
      let before = now;
      for (const year of years) {
        const sites = sets[year - 1];
        const s = on.step(before, sites);
        const old = today(year, change);
        const stay = old.cost;
        const after = on.priced(sites, year, change);
        const was = s.moves.length ? on.priced(before, year, change) : after;
        const y = during(year, s, was, after);
        const cost = s.cost * rise(year) * times;
        const flow = [];
        out.value += worth(year) * (stay - y.run - cost);
        out.aims += worth(year) * (weight(old) - stay - (y.weight - y.run));
        out.invest += cost;
        out.spent += worth(year) * cost;
        out.moves = Math.max(out.moves, s.moves.length);
        out.steps.push({ year, moves: s.moves, cost, run: y.run, flow, old: shares([old, 1]), parts: shares([was, y.lead / 12], [after, 1 - y.lead / 12], y.double) }); // prettier-ignore
        // month by month: the investment is spent while the new sites are made ready
        const ready = Math.max(1, y.lead);
        for (let m = 1; m <= 12; m++) {
          const run = (m <= y.lead ? was : after).cost / 12;
          const double = m > y.lead && m <= y.lead + y.overlap ? y.double / y.overlap : 0;
          const once = m <= ready ? cost / ready : 0;
          flow.push([stay / 12, run + double, once]);
          out.cash.push(out.cash[out.cash.length - 1] + stay / 12 - run - double - once);
        }
        before = sites;
      }
      return { ...out, payback: back(out.cash), sites: before };
    }
    // a year's cost by what it is spent on: { 'Freight out': $ }, from plans that each ran for a share of the year
    function shares(...list) {
      const double = typeof list[list.length - 1] === 'number' ? list.pop() : 0;
      const out = {};
      for (const [p, part] of list) for (const t of p.terms) out[t.label] = (out[t.label] || 0) + t.cost * part;
      if (double) out['Old and new warehouses side by side'] = double;
      return out;
    }
    // the month from which the money is back for good, or null if that is beyond the years looked at
    function back(cash) {
      const last = cash.findLastIndex(v => v < -1);
      return last < 0 ? 0 : last === cash.length - 1 ? null : last + 1;
    }

    /* the options */
    const rows = [];
    const add = (id, sets, on = H) => {
      if (rows.some(r => r.on === on && r.sets.every((sites, i) => same(sites, sets[i])))) return;
      const r = play(sets, { on });
      const end = on.priced(r.sites, o.years);
      rows.push({
        id,
        ...r,
        sets,
        on,
        plan: on.priced(r.sites, 1),
        end: {
          cost: end.cost,
          unmet: end.unmet / end.demand,
          over: over(end) / end.demand,
          fast: end.fast,
          co2: end.co2,
        },
        allowed: r.moves <= o.pace && id !== 'rent' && !outside(r.sites) && !breaks(end),
        largest: end.topShare,
        held: Object.keys(now).filter(id => !(id in sets[o.years - 1]) && leased(id, 1)), // closes when its lease ends
      });
    };
    const steps = path.steps.map(s => s.sites);
    const target = steps[steps.length - 1];
    add('stay', always(now));
    const one = single();
    if (one) add('one', always(one));
    add('steps', steps);
    add('once', always(M.keep(plan).sites));
    const fresh = Object.keys(target).filter(id => !(id in now));
    if (!H.goals.rent && fresh.length) {
      const on = horizon({ ...scenario, goals: { ...scenario.goals, rent: 1 } }, options);
      const rented = sites =>
        Object.fromEntries(Object.entries(sites).map(([id, s]) => [id, id in now ? s : 'contract']));
      add('rent', steps.map(rented), on);
    }

    // one project: a single site opened or closed, or one that takes the place of another
    function single() {
      const opens = Object.keys(F).filter(id => !(id in now) && M.stateOf(scenario, F[id]) !== 'closed');
      const ending = Object.keys(now).filter(id => M.stateOf(scenario, F[id]) !== 'open' && !leased(id, o.years));
      // the first and the last year tell them apart; the winner is played in full
      const gain = sites =>
        (sum([1, o.years], y => (weight(today(y)) - weight(priced(hold(sites, y), y))) * worth(y)) * o.years) / 2 -
        step(now, sites).cost;
      const rate = list =>
        list
          .filter(sites => Object.keys(sites).length && outside(sites) <= outside(now))
          .map(sites => ({ sites, gain: gain(sites) }))
          .sort((a, b) => b.gain - a.gain);
      const opened = rate(opens.map(id => ({ ...now, [id]: target[id] || listed(id) })));
      const rest = rate([
        ...ending.map(id => without(now, id)),
        ...opened.slice(0, 3).flatMap(x => ending.map(id => without(x.sites, id))),
      ]);
      const best = [opened[0], rest[0]].filter(Boolean).sort((a, b) => b.gain - a.gain)[0];
      return best && best.gain > 0 ? best.sites : null;
    }

    /* what to do: the most valuable option that keeps to the pace, or a cheaper one that comes close */
    // what the goals for speed and carbon are worth counts here, but not in the money shown
    const kept = rows.filter(r => r.allowed);
    const own = kept.length ? kept : rows.filter(r => r.id === 'steps' || r.id === 'stay');
    const good = r => r.value + r.aims;
    const top = own.reduce((a, b) => (good(b) > good(a) ? b : a));
    const pick = own
      .filter(r => good(r) >= good(top) - 0.03 * Math.abs(top.value))
      .reduce((a, b) => (b.invest < a.invest * 0.99 ? b : a));
    const result = {
      options: o,
      rows: rows.map(({ on, sets, ...r }) => r),
      pick: pick.id,
      stay: years.map(year => {
        const p = today(year);
        return { year, cost: p.cost, over: over(p) / p.demand, unmet: p.unmet / p.demand, fast: p.fast };
      }),
      trouble: trouble(scenario),
      // the recommended network year by year: null while nothing changes, and always the last one
      way: pick.sets.map((sites, i) =>
        i < o.years - 1 && same(sites, i ? pick.sets[i - 1] : now) ? null : pick.on.priced(sites, i + 1),
      ),
    };
    each({ ...result, n: 0.88, of: 1 });
    if (pick.id === 'stay') return result;

    /* the same moves in a world that turns out worse */
    const late = [now, ...pick.sets.slice(0, -1)]; // everything a year later
    const wrong = (sets, more) => {
      const { value, payback } = play(sets, { on: pick.on, ...more });
      return { value, payback };
    };
    result.late = wrong(late);
    result.wrong = [
      ['demand', wrong(pick.sets, { change: { demand: 0.8 } })],
      ['freight', wrong(pick.sets, { change: { freight: 0.8 } })],
      ['once', wrong(pick.sets, { times: 2 })],
      ['late', result.late],
      ['all', wrong(late, { change: { demand: 0.8, freight: 0.8 }, times: 2 })],
    ].map(([id, r]) => ({ id, ...r }));
    each({ ...result, n: 0.95, of: 1 });
    result.limits = limits();
    return result;

    // the most a new site may cost to run a year, in today's money, before leaving it out or another place is cheaper
    function limits() {
      const { on, sites: final } = pick;
      const at = id => H.net.nodes.find(n => n.id === id);
      const apart = (a, b) => M.straight(at(a), at(b));
      const spare = Object.keys(F).filter(id => !(id in final) && M.stateOf(scenario, F[id]) !== 'closed');
      return Object.keys(final)
        .filter(id => !(id in now))
        .map(id => {
          const since = pick.sets.findIndex(s => id in s) + 1;
          const span = o.years - since + 1;
          const rest = without(final, id);
          const near = [...spare].sort((a, b) => apart(a, id) - apart(b, id)).slice(0, 5);
          const others = [rest, ...near.map(k => ({ ...rest, [k]: now[k] || listed(k, on) }))];
          const each = (sites, year) => on.price(sites, year).cost / rise(year) + on.step(rest, sites).cost / span;
          const gains = [...new Set([Math.min(since + 1, o.years), o.years])].map(
            year =>
              Math.min(...others.filter(sites => Object.keys(sites).length).map(sites => each(sites, year))) -
              each(final, year),
          );
          const { fixed, way } = pick.plan.sites[id];
          const cost = on.step(rest, final).cost;
          return { id, way, open: cost, cost: fixed, most: fixed + Math.max(0, sum(gains) / gains.length) };
        });
    }
  }

  // what the events in effect and the market settings add to the yearly cost of today's network
  function trouble(scenario, today = M.today(scenario)) {
    const goals = { ...M.GOALS, ...scenario.goals };
    const events = (scenario.events || []).filter(e => e.on !== false && M.allYear(e));
    const market = ['demand', 'freight', 'fixed', 'labor'].filter(k => goals[k] !== 1);
    if ((!events.length && !market.length) || !today || !today.lanes) return null;
    const calm = { ...scenario, events: [], goals: { ...goals, ...Object.fromEntries(market.map(k => [k, 1])) } };
    const p = M.today(calm);
    if (!p || !p.lanes) return null;
    const out = { before: p.cost, after: today.cost };
    // today's sites already buy where it is cheapest now, so with a tariff there is also the bill of not doing that
    if (!market.length && events.every(e => e.kind === 'tariff')) {
      out.paid = p.cost + M.tariffBill(scenario, p).cost;
      const units = (plan, id) => (plan.sources[id] || { units: 0 }).units;
      out.moved = Object.keys(p.sources)
        .map(id => [id, units(today, id) - units(p, id)])
        .filter(([, by]) => Math.abs(by) >= 1);
    }
    return out;
  }

  // What customers notice when the network changes: where their orders come from, and how many days they are on the road.
  // Half a day or more counts. -> { rows: [{ id, qty, from, to, was, is, moved }], sooner, later, moved: shares of volume }
  const NOTICED = 0.5;
  function noticed(before, after) {
    const rows = Object.entries(after.customers)
      .map(([id, c]) => [id, before.customers[id], c])
      .filter(([, a, b]) => a && a.from.length && b.from.length && b.served > 0)
      .map(([id, a, b]) => ({ id, qty: b.demand, from: a.from[0], to: b.from[0], was: a.days, is: b.days, moved: a.from[0] !== b.from[0] })); // prettier-ignore
    const all = Math.max(
      1,
      sum(rows, c => c.qty),
    );
    const share = test => sum(rows.filter(test), c => c.qty) / all;
    return {
      rows,
      sooner: share(c => c.was - c.is >= NOTICED),
      later: share(c => c.is - c.was >= NOTICED),
      moved: share(c => c.moved),
    };
  }
  // what the goods in stock and on the road are worth, or null if holding them costs nothing in this study
  function goods(plan, goals) {
    const rate = { ...M.GOALS, ...goals }.holding / 100;
    if (!(rate > 0)) return null;
    return sum(plan.terms.filter(t => /^Stock /.test(t.label)), t => t.cost) / rate; // prettier-ignore
  }

  return { LONG_TERM, NOTICED, roadmap, decide, trouble, noticed, goods };
})();
if (typeof module !== 'undefined') module.exports = DECISION;
