// The live run: one year, day by day, of the plan the optimizer chose. Customers order random amounts, trucks take a
// random time, sites hold stock and reorder it, and events hit on their dates. The optimizer works with averages; this
// shows what those averages feel like, and whether the stock and the spare capacity are enough.
//
//   const run = SIMULATE.create(scenario, plan, { seed })
//   run.step()          one more day; returns false after the last one
//   run.day, run.trucks, run.sites, run.history, run.totals
//   run.disturb(id, on)      take a place down, or bring it back, in the middle of a run
//   SIMULATE.many(scenario, plan, runs)   several years in a row, for averages worth trusting
const SIMULATE = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const A = typeof ANALYSIS !== 'undefined' ? ANALYSIS : require('./analysis.js');
  const DAYS = 364;
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const key = (a, b) => a + '|' + b;
  const monthOf = day => Math.min(12, 1 + Math.floor((day * 12) / DAYS));

  function create(scenario, plan, { seed = 1 } = {}) {
    const goals = { ...M.GOALS, ...scenario.goals };
    const { net } = scenario;
    const rnd = A.random(seed);
    const products = net.products.map(p => p.id);
    const P = Object.fromEntries(net.products.map(p => [p.id, p]));
    const places = p => +P[p].capacity_use || 1;
    const N = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const fixed = M.keep(plan, false);

    /* what the optimizer would do in each kind of month: demand, outages and lanes, events included */
    const month = {};
    const conditions = m => (month[m] ||= M.prepare(scenario, { month: m, fixed }));

    /* the plan's lanes, as shares: who serves whom, and where each site buys */
    const feeds = {}; // customer|product -> [{ from, share, days, kind }]
    const buys = {}; // site|product -> [{ from, share, days }]
    for (const l of plan.lanes) {
      const at = l.kind === 'in' ? buys : feeds;
      (at[key(l.to, l.product)] ||= []).push({
        from: l.from,
        qty: l.qty,
        days: l.days,
        kind: l.kind,
        mode: l.mode,
        freight: l.freight,
      });
    }
    for (const at of [feeds, buys])
      for (const list of Object.values(at)) {
        const all = sum(list, l => l.qty);
        list.forEach(l => (l.share = l.qty / all));
        list.sort((a, b) => b.share - a.share);
      }

    /* sites: stock, orders on the way, and how much they can ship in a day */
    // a product stands for many articles, each reordered every few weeks: a different part of them each week
    const cycle = 7 * goals.reorder;
    const z = M.normalQuantile(Math.max(0.5, goals.service / 100));
    const sites = {};
    for (const id of plan.open) {
      const s = plan.sites[id];
      const stock = {};
      for (const k of products) {
        const lanes = buys[key(id, k)] || [];
        const daily =
          sum(
            plan.lanes.filter(l => l.kind === 'out' && l.from === id && l.product === k),
            l => l.qty,
          ) / DAYS;
        const trip = sum(lanes, l => l.share * l.days);
        const spread =
          Math.sqrt(
            sum(
              plan.lanes.filter(l => l.kind === 'out' && l.from === id && l.product === k),
              l => ((goals.variability / 100) * l.qty) ** 2,
            ),
          ) / M.WEEKS;
        const articles = M.articlesIn(P[k], goals);
        const safety = z * spread * Math.sqrt((articles * (cycle + trip)) / 7);
        // what is there on a good day, right after a delivery
        const full = daily * ((cycle + 7) / 2) + safety;
        stock[k] = {
          have: full,
          full,
          coming: 0,
          fresh: 0, // came in since the site last shipped
          daily,
          trip,
          safety,
          // how far the stock of one article is from the average one, for all of them together: some were just
          // delivered, some are nearly gone, and some sell faster than expected
          apart: Math.sqrt((cycle * daily) ** 2 / 12 + (articles * spread ** 2 * (cycle / 2 + trip)) / 7),
          turn: Math.floor(rnd.uniform() * 7), // the day of the week on which the site orders it
        };
      }
      sites[id] = {
        id,
        stock,
        capacity: s.capacity / DAYS,
        waiting: [],
        shipped: 0,
        down: false,
        used: 0,
        stockouts: 0,
      };
    }

    const customers = net.nodes
      .filter(n => n.type === 'C')
      .map(n => ({
        id: n.id,
        gap: Math.max(1, Math.round(7 / (+n.orders_per_week || goals.deliveries))), // days between orders
        phase: Math.floor(rnd.uniform() * 7),
      }));

    const run = {
      day: 0,
      days: DAYS,
      trucks: [], // { from, to, product, qty, left, due, kind }
      sites,
      history: [],
      totals: { ordered: 0, delivered: 0, onTime: 0, late: 0, lost: 0, freight: 0, stock: 0, trips: 0 },
      broken: new Set(),
      month: 1,
      step,
      disturb(id, on) {
        if (on) run.broken.add(id);
        else run.broken.delete(id);
      },
    };
    let today = null;
    const PATIENCE = 7; // days a customer waits before the order is lost

    const travel = days =>
      Math.max(1, Math.round(days * Math.max(0.6, 1 + 0.18 * rnd.normal() + (rnd.uniform() < 0.05 ? 0.8 : 0))));
    const storm = (a, b) => (today.wind[key(a, b)] ??= today.D && delayOf(a, b));
    function delayOf(a, b) {
      const lane =
        today.D.outbound.find(l => l.from === a && l.to === b) || today.D.inbound.find(l => l.from === a && l.to === b);
      const planned = plan.lanes.find(l => l.from === a && l.to === b);
      return lane && planned && lane.mode === planned.mode ? Math.max(0, lane.days - planned.days) : 0;
    }
    const isDown = id => {
      if (run.broken.has(id)) return true;
      const site = today.D.sites.find(s => s.id === id);
      return site ? site.offline : false;
    };

    function step() {
      if (run.day >= DAYS) return false;
      run.month = monthOf(run.day);
      const D = conditions(run.month);
      if (!today || today.month !== run.month) today = { month: run.month, D, wind: {}, made: {} };
      const flow = { ordered: 0, shipped: 0, lost: 0, late: 0, arrived: 0, onTime: 0 };

      /* trucks arrive */
      const moving = [];
      for (const t of run.trucks) {
        if (t.due > run.day) {
          moving.push(t);
          continue;
        }
        if (t.kind === 'in') {
          const s = sites[t.to];
          if (s) {
            s.stock[t.product].have += t.qty;
            s.stock[t.product].fresh += t.qty;
            s.stock[t.product].coming = Math.max(0, s.stock[t.product].coming - t.qty);
          }
        } else {
          flow.arrived += t.qty;
          if (t.due - t.asked <= t.promise) flow.onTime += t.qty;
          else flow.late += t.qty;
        }
      }
      run.trucks = moving;

      /* customers order */
      for (const c of customers) {
        if ((run.day + c.phase) % c.gap) continue;
        for (const k of products) {
          const lanes = feeds[key(c.id, k)];
          const wanted = D.demand[key(c.id, k)] || 0;
          if (!wanted) continue;
          const qty = (wanted / (DAYS / 12)) * c.gap * rnd.factor((goals.variability / 100) * Math.sqrt(7 / c.gap));
          flow.ordered += qty;
          if (!lanes) {
            flow.lost += qty;
            continue;
          }
          for (const l of lanes) {
            const order = {
              to: c.id,
              product: k,
              qty: qty * l.share,
              missing: 0, // of that, what was not in stock
              asked: run.day,
              days: l.days,
              freight: l.freight,
              from: l.from,
            };
            if (l.kind === 'direct') send(order, 'direct');
            else sites[l.from].waiting.push(order);
          }
        }
      }

      /* sites ship what they have, oldest order first, within a day's work (with some overtime) */
      for (const s of Object.values(sites)) {
        s.down = isDown(s.id);
        let work = s.down ? 0 : s.capacity * 1.5;
        const full = work;
        const still = [];
        const share = Object.fromEntries(products.map(k => [k, inStock(s.stock[k])]));
        for (const o of s.waiting) {
          const st = s.stock[o.product];
          // picked today: the articles that are there. The others wait for the next delivery, which brings them.
          const picked = Math.min(o.qty - o.missing, work / places(o.product));
          const found = Math.min(picked * share[o.product], st.have);
          const late = Math.min(o.missing, st.fresh, st.have - found, work / places(o.product) - found);
          const can = found + late;
          o.missing += picked - can;
          st.fresh -= late;
          if (can > 1e-6) {
            st.have -= can;
            work -= can * places(o.product);
            s.shipped += can;
            flow.shipped += can;
            send({ ...o, qty: can }, 'out');
            o.qty -= can;
          }
          if (o.qty <= 1e-6) continue;
          if (run.day - o.asked < PATIENCE) still.push(o);
          else rescue(o, s, flow);
        }
        s.waiting = still;
        if (!s.down) for (const k of products) s.stock[k].fresh = 0;
        s.used = full ? (full - work) / s.capacity : 0;
        s.owed = sum(still, o => o.qty);
        // a few articles are always out somewhere; a site is behind once that adds up
        s.behind = s.owed > 1 && s.owed > 0.15 * sum(products, k => s.stock[k].daily);
        if (s.behind) s.stockouts++;
      }

      /* once a week they reorder the articles whose turn it is: enough for the trip and until their next turn */
      const made = {};
      for (const s of Object.values(sites)) {
        if (s.down) continue;
        for (const k of products) {
          const st = s.stock[k];
          if (!st.daily || run.day % 7 !== st.turn) continue;
          const season =
            sum(
              plan.lanes.filter(l => l.from === s.id && l.product === k && l.kind === 'out'),
              l =>
                ((D.demand[key(l.to, k)] || 0) * 12 * l.qty) /
                Math.max(
                  1e-9,
                  (feeds[key(l.to, k)] || []).reduce((t, x) => t + x.qty, 0),
                ),
            ) / DAYS;
          st.now = season;
          const owed = sum(
            s.waiting.filter(o => o.product === k),
            o => o.qty,
          );
          const want = season * (st.trip + (cycle + 7) / 2) + st.safety - st.have - st.coming + owed;
          if (want <= 0) continue;
          let open = want;
          const lanes = (buys[key(s.id, k)] || []).slice();
          for (const pass of [0, 1])
            for (const l of lanes) {
              // what this source can still give today: up to a week of output; a source that is down makes nothing
              const at = key(l.from, k);
              const most = run.broken.has(l.from) ? 0 : ((D.supply[at] || 0) / (DAYS / 12)) * 7;
              const qty = Math.min(pass ? open : want * l.share, open, most - (made[at] || 0));
              if (qty <= 1e-6) continue;
              made[at] = (made[at] || 0) + qty;
              open -= qty;
              st.coming += qty;
              send({ from: l.from, to: s.id, product: k, qty, days: l.days, freight: l.freight, asked: run.day }, 'in');
            }
        }
      }

      /* the day's numbers */
      const T = run.totals;
      const stock = sum(Object.values(sites), s => sum(products, k => s.stock[k].have));
      T.ordered += flow.ordered;
      T.delivered += flow.arrived;
      T.onTime += flow.onTime;
      T.late += flow.late;
      T.lost += flow.lost;
      T.stock += stock;
      run.day++;
      run.history.push({
        day: run.day,
        ordered: flow.ordered,
        shipped: flow.shipped,
        onTime: flow.onTime,
        late: flow.late,
        lost: flow.lost,
        waiting: sum(Object.values(sites), s => s.owed || 0),
        stock,
        trucks: run.trucks.length,
      });
      return run.day < DAYS;
    }

    // the share of the articles that a site has in stock
    const inStock = st => (st.have > 0 ? M.within(st.have / Math.max(1e-9, st.apart)) : 0);

    function send(o, kind) {
      const days = travel(o.days + (kind === 'direct' ? 0 : storm(o.from, o.to)));
      const planned = Math.max(1, Math.ceil(o.days - 0.05)); // promised to the customer: the planned trip, in whole days
      run.trucks.push({
        from: o.from,
        to: o.to,
        product: o.product,
        qty: o.qty,
        left: run.day,
        due: run.day + days,
        asked: o.asked,
        promise: planned,
        kind,
      });
      run.totals.freight += o.qty * o.freight;
      run.totals.trips++;
    }
    // an order that has waited too long is sent from any other site that has the goods, or it is lost
    function rescue(o, home, flow) {
      const other = Object.values(sites)
        .filter(s => s !== home && !s.down && s.stock[o.product].have > s.stock[o.product].safety + o.qty)
        .sort((a, b) => M.straight(N[a.id], N[o.to]) - M.straight(N[b.id], N[o.to]))[0];
      if (!other) {
        flow.lost += o.qty;
        return;
      }
      other.stock[o.product].have -= o.qty;
      const km = goals.road * M.straight(N[other.id], N[o.to]);
      flow.shipped += o.qty;
      send({ ...o, from: other.id, days: km / 650 + 0.5 }, 'out');
    }
    return run;
  }

  // the share of what was ordered that arrived on time, and other results worth keeping from a finished run
  function result(run) {
    const T = run.totals;
    const settled = Math.max(1e-9, T.delivered + T.lost);
    return {
      onTime: T.onTime / settled,
      lost: T.lost / settled,
      stock: T.stock / Math.max(1, run.day),
      short: Object.fromEntries(Object.values(run.sites).map(s => [s.id, s.stockouts])),
    };
  }
  function many(scenario, plan, runs = 20, each) {
    const all = [];
    for (let i = 0; i < runs; i++) {
      const run = create(scenario, plan, { seed: 100 + i });
      while (run.step());
      all.push(result(run));
      if (each) each(i + 1, runs);
    }
    const of = f => {
      const v = all.map(f).sort((a, b) => a - b);
      return { mean: sum(v) / runs, low: v[0], high: v[runs - 1] };
    };
    return { runs, onTime: of(r => r.onTime), lost: of(r => r.lost), stock: of(r => r.stock) };
  }
  return { create, result, many, DAYS, monthOf };
})();
if (typeof module !== 'undefined') module.exports = SIMULATE;
