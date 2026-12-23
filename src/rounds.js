// Delivery rounds: which customers share a truck, and in which order, when their orders do not fill one.
//
//   ROUNDS.build(D, plan)   the rounds of one delivery day, for every site the plan runs
//   ROUNDS.table(D, plan)   what sharing saves on every lane, so the network can be planned with it
//
// D is a prepared network (MODEL.prepare). Method: start with one vehicle per customer, keep joining the two rounds that
// save most, put the stops in the shortest order, and let every stop that is cheaper on its own go on its own.
const ROUNDS = (() => {
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const cost = rounds => sum(rounds, r => r.cost);

  // the customers a site serves in this plan, and how many deliveries a week each one gets from it
  function served(D, plan) {
    const by = {};
    for (const l of plan.lanes)
      if (l.kind === 'out' && l.qty > 0 && !l.rush) {
        const at = (by[l.from] ||= {});
        at[l.to] = (at[l.to] || 0) + l.qty * D.use(l.product);
      }
    return Object.fromEntries(
      Object.entries(by).map(([site, to]) => [
        site,
        Object.entries(to).map(([id, places]) => ({ id, runs: places / D.weeks / D.order(id) })),
      ]),
    );
  }
  // one delivery to a customer on its own: what it takes, and the cheapest way to bring it
  function orderOf(D, site, { id, runs }) {
    const way = D.alone(site, id);
    if (!way) return null;
    const space = D.order(id);
    const { fastShare, fastDays } = D.goals;
    // sharing a truck must not turn a delivery that counts as fast into a slow one
    const wanted = fastShare > 0 && way.days <= fastDays ? fastDays : Infinity;
    return {
      id,
      runs,
      space,
      promise: Math.min(+D.N[id].max_days || Infinity, wanted),
      cost: way.price * space,
      co2: way.kg * space,
      mode: way.mode,
      km: way.km,
      days: way.days,
      room: Math.max(0, ...D.trucks(site, id).map(t => t.room)),
    };
  }

  // one truck that visits these customers in this order; null when it does not fit, or comes too late somewhere
  function truck(D, site, stops) {
    const load = sum(stops, o => o.space);
    let best = null;
    for (const t of D.trucks(site, stops[0].id)) {
      if (load > t.room + 1e-9) continue;
      let km = 0;
      let late = false;
      const days = stops.map((o, i) => {
        km += D.between(i ? stops[i - 1].id : site, o.id);
        const d = t.days(km, i);
        late ||= d > o.promise + 1e-9;
        return d;
      });
      if (late) continue;
      const cost = t.cost(km, stops.length);
      if (!best || cost < best.cost) best = { stops, load, km, cost, days, mode: t.mode, co2: t.co2(km), room: t.room };
    }
    return best;
  }
  const single = o => ({ stops: [o], load: o.space, km: o.km, cost: o.cost, days: [o.days], mode: o.mode, co2: o.co2 });

  // the rounds of one site
  function ofSite(D, site, customers) {
    const orders = customers.map(c => orderOf(D, site, c)).filter(Boolean);
    const groups = {}; // only customers who are visited equally often can share every trip
    for (const o of orders) (groups[o.runs.toFixed(2)] ||= []).push(o);
    return Object.values(groups).flatMap(group => {
      const small = group.filter(o => o.space < o.room);
      // joining judged against a truck each, and against the cheapest way each: the better of the two is kept
      const tries = [o => truck(D, site, [o]) || single(o), single].map(start =>
        prune(D, site, join(D, site, small.map(start))),
      );
      const best = tries.reduce((a, b) => (cost(b) < cost(a) - 1e-6 ? b : a));
      return [...best, ...group.filter(o => o.space >= o.room).map(single)];
    });
  }
  function join(D, site, rounds) {
    const most = D.goals.stops;
    const pair = (a, b) => {
      if (a.stops.length + b.stops.length > most) return null;
      const [x, y] = [a.stops, b.stops];
      const [u, v] = [[...x].reverse(), [...y].reverse()];
      let best = null;
      for (const [p, q] of [
        [x, y],
        [u, y],
        [x, v],
        [u, v],
        [y, x],
        [v, x],
        [y, u],
        [v, u],
      ]) {
        const r = truck(D, site, [...p, ...q]);
        if (r && (!best || r.cost < best.cost)) best = r;
        if (x.length + y.length === 2 && p === y) break; // two customers have two orders only
      }
      return best && { round: best, gain: a.cost + b.cost - best.cost };
    };
    const known = new Map(); // what joining two rounds saves, for as long as both are there
    for (;;) {
      let best = null;
      for (let i = 0; i < rounds.length; i++) {
        const row = known.get(rounds[i]) || known.set(rounds[i], new Map()).get(rounds[i]);
        for (let j = i + 1; j < rounds.length; j++) {
          if (!row.has(rounds[j])) row.set(rounds[j], pair(rounds[i], rounds[j]));
          const r = row.get(rounds[j]);
          if (r && r.gain > 1e-6 && (!best || r.gain > best.gain)) best = { ...r, i, j };
        }
      }
      if (!best) return rounds;
      rounds = [...rounds.filter((_, n) => n !== best.i && n !== best.j), shortest(D, site, best.round)];
    }
  }
  // move a stop to another place in the round, or turn a stretch of it around, for as long as that helps
  function shortest(D, site, round) {
    for (let better = true; better;) {
      better = false;
      const n = round.stops.length;
      for (let i = 0; i < n && !better; i++)
        for (let j = 0; j < n && !better; j++) {
          if (i === j) continue;
          const moved = round.stops.filter((_, x) => x !== i);
          moved.splice(j, 0, round.stops[i]);
          const s = round.stops;
          const turned = i < j ? [...s.slice(0, i), ...s.slice(i, j + 1).reverse(), ...s.slice(j + 1)] : null;
          for (const stops of [moved, turned]) {
            const x = stops && truck(D, site, stops);
            if (x && x.cost < round.cost - 1e-6) [round, better] = [x, true];
          }
        }
    }
    return round;
  }
  // a stop that is cheaper on its own leaves the round, and a round dearer than its stops alone is dropped
  function prune(D, site, rounds) {
    return rounds.flatMap(r => {
      const out = [];
      while (r.stops.length > 1) {
        let best = null;
        for (const o of r.stops) {
          const rest = r.stops.filter(x => x !== o);
          const left = rest.length > 1 ? truck(D, site, rest) : single(rest[0]);
          const total = left ? left.cost + o.cost : Infinity;
          if (total < (best ? best.total : r.cost) - 1e-6) best = { left, o, total };
        }
        if (!best) break;
        out.push(single(best.o));
        r = best.left;
      }
      return [...out, ...(r.stops.length > 1 && r.cost < sum(r.stops, o => o.cost) ? [r] : r.stops.map(single))];
    });
  }

  // For every lane on which sharing a truck pays: { cost, co2 } as a share of a delivery on its own, the days it takes
  // longer, and how many customers are on the truck. A customer the site serves pays its part of the round it is on, in
  // proportion to what it would pay alone. Any other customer pays what fitting it into the nearest round would add.
  function table(D, plan) {
    const now = served(D, plan);
    const main = {};
    for (const [site, list] of Object.entries(now))
      for (const c of list) if (!main[c.id] || c.runs > main[c.id].runs) main[c.id] = { site, runs: c.runs };
    const lanes = {};
    const most = D.goals.stops;
    for (const site of D.running) {
      // a site that is not used is priced with the customers who are closer to it than to the site they have now
      const price = (from, id) => (D.alone(from, id) || { price: Infinity }).price;
      const mine =
        now[site] ||
        Object.keys(main)
          .filter(id => price(site, id) < price(main[id].site, id))
          .map(id => ({ id, runs: main[id].runs }));
      const rounds = ofSite(D, site, mine);
      const note = (o, cost, r, at, co2) => {
        if (cost < o.cost * 0.999)
          lanes[`${site}|${o.id}`] = {
            cost: cost / o.cost,
            co2: o.co2 ? co2 / o.co2 : 1,
            late: r.days[at] - o.days,
            stops: r.stops.length,
            mode: r.mode,
          };
      };
      for (const r of rounds) {
        if (r.stops.length < 2) continue;
        const each = sum(r.stops, o => o.cost);
        const carbon = sum(r.stops, o => o.co2) || 1;
        r.stops.forEach((o, i) => note(o, (r.cost * o.cost) / each, r, i, (r.co2 * o.co2) / carbon));
      }
      const own = new Set(mine.map(c => c.id));
      for (const [id, { runs }] of Object.entries(main)) {
        if (own.has(id)) continue;
        const o = orderOf(D, site, { id, runs });
        if (!o || o.space >= o.room) continue;
        let best = null;
        for (const r of rounds) {
          if (r.stops.length >= most || r.load + o.space > o.room || r.stops[0].space >= o.room) continue;
          if (Math.abs(r.stops[0].runs - runs) > 0.005) continue;
          if (Math.min(...r.stops.map(s => D.between(s.id, id))) > o.km) continue;
          for (let at = 0; at <= r.stops.length; at++) {
            const x = truck(D, site, [...r.stops.slice(0, at), o, ...r.stops.slice(at)]);
            if (x && (!best || x.cost - r.cost < best.more)) best = { more: x.cost - r.cost, r, x, at };
          }
        }
        if (best) note(o, Math.max(best.more, o.cost * 0.1), best.x, best.at, Math.max(0, best.x.co2 - best.r.co2));
      }
    }
    return lanes;
  }

  function build(D, plan) {
    const list = [];
    const alone = [];
    for (const [site, customers] of Object.entries(served(D, plan)))
      for (const r of ofSite(D, site, customers)) {
        const runs = r.stops[0].runs; // a week
        if (r.stops.length < 2)
          alone.push({ site, id: r.stops[0].id, runs, cost: r.cost, km: r.km, load: r.load, mode: r.mode });
        else
          list.push({
            site,
            stops: r.stops.map(o => o.id),
            days: r.days,
            runs,
            load: r.load,
            full: r.load / r.room, // of what a full truck really takes
            km: r.km,
            mode: r.mode,
            cost: r.cost,
            alone: sum(r.stops, o => o.cost),
            kmAlone: sum(r.stops, o => o.km),
            co2: r.co2,
            co2Alone: sum(r.stops, o => o.co2),
          });
      }
    list.sort((a, b) => (b.alone - b.cost) * b.runs - (a.alone - a.cost) * a.runs);
    const yearly = f => D.weeks * sum(list, r => r.runs * f(r));
    const before = yearly(r => r.alone) + D.weeks * sum(alone, o => o.cost * o.runs);
    const saved = yearly(r => r.alone - r.cost);
    return {
      stops: D.goals.stops,
      list,
      alone,
      before,
      after: before - saved,
      saved,
      co2: yearly(r => r.co2Alone - r.co2),
      km: yearly(r => r.kmAlone - r.km),
      trips: [sum(list, r => r.stops.length * r.runs), sum(list, r => r.runs)], // a week, before and after
    };
  }

  return { build, table };
})();
if (typeof module !== 'undefined') module.exports = ROUNDS;
