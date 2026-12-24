// Newer shipments for a network that is already there: the sites, costs and sources stay, and what customers order and
// where it leaves from is brought up to date. Also says what changed between two versions of a network.
const UPDATE = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);
  const NEAR = 120; // km: a market this close to a customer of the network is that customer
  const DAY = 864e5;
  const ordered = net => {
    const by = {};
    for (const d of net.demand) by[d.customer] = (by[d.customer] || 0) + (+d.qty || 0);
    return by;
  };
  const closest = (list, p) =>
    list.map(n => ({ n, d: M.straight(n, p) })).reduce((a, b) => (a && a.d <= b.d ? a : b), null);

  // A file of a few months is scaled to a year by its days. This corrects for the season: the same volume in a quiet
  // quarter stands for a larger year.
  function covered(net, { first, last, span }) {
    if (!first || !last || span > 330) return 1;
    const season = net.season || M.SEASON;
    let total = 0;
    let days = 0;
    for (let t = first; t <= last; t += DAY, days++) total += season[new Date(t).getUTCMonth()];
    return days ? total / days : 1;
  }

  // fresh: the network read from the new file; facts: what is known about the file; leaves: it says where goods left from
  // -> { net, share: how much of the volume went to customers that were known, added, opened, closed, covered, grown:
  //      sites that shipped more than they were taken to hold }
  function merge(net, fresh, facts = {}, leaves = false) {
    const out = JSON.parse(JSON.stringify(net));
    const part = covered(net, facts);
    const of = (n, type) => n.nodes.filter(x => x.type === type && x.lat != null);
    const customers = of(net, 'C');
    const old = ordered(net);
    const whole = Math.max(1, sum(Object.values(old)));
    // which products each customer buys, and everybody together
    const mix = {};
    const usual = {};
    for (const d of net.demand) {
      const share = old[d.customer] > 0 ? d.qty / old[d.customer] : 0;
      (mix[d.customer] ||= {})[d.product] = ((mix[d.customer] || {})[d.product] || 0) + share;
      usual[d.product] = (usual[d.product] || 0) + d.qty / whole;
    }
    const taken = new Set(net.nodes.map(n => n.id));
    const wants = ordered(fresh);
    const now = {};
    const drops = {};
    const is = {}; // customer of the file -> customer of the network
    const added = [];
    let known = 0;
    for (const c of of(fresh, 'C')) {
      const qty = (wants[c.id] || 0) / part;
      const near = closest(customers, c);
      const same = customers.find(n => n.id === c.id && M.straight(n, c) < 3 * NEAR);
      let id = (same || (near && near.d <= NEAR && near.n) || {}).id;
      if (id) known += qty;
      else {
        id = c.id;
        for (let i = 2; taken.has(id); i++) id = `${c.id} ${i}`;
        taken.add(id);
        added.push(id);
        mix[id] = usual;
        out.nodes.push({ ...c, id });
      }
      is[c.id] = id;
      now[id] = (now[id] || 0) + qty;
      drops[id] = (drops[id] || 0) + (+c.orders_per_week || 0);
    }
    const total = sum(Object.values(now));
    out.demand = Object.keys({ ...old, ...now }).flatMap(id =>
      Object.entries(mix[id] || usual).map(([product, share]) => ({
        customer: id,
        product,
        qty: Math.round((now[id] || 0) * share),
      })),
    );
    for (const n of out.nodes)
      if (n.type === 'C' && drops[n.id] && (n.orders_per_week || added.includes(n.id)))
        n.orders_per_week = Math.round(drops[n.id] * 100) / 100;

    // the warehouses goods left from are the ones that run today
    const opened = [];
    const closed = [];
    const grown = [];
    if (fresh.season && facts.span > 330) out.season = fresh.season;
    if (leaves) {
      const sites = of(net, 'W');
      const place = {};
      for (const f of fresh.facilities.filter(f => +f.existing)) {
        const n = fresh.nodes.find(x => x.id === f.id);
        const near = closest(sites, n);
        if (near && near.d <= 60) place[f.id] = near.n.id;
        else {
          let id = f.id;
          for (let i = 2; taken.has(id); i++) id = `${f.id} ${i}`;
          taken.add(id);
          place[f.id] = id;
          out.nodes.push({ ...n, id });
          out.facilities.push({ ...f, id, existing: 0 });
        }
      }
      const running = new Set(Object.values(place));
      for (const f of out.facilities) {
        if (running.has(f.id) && !+f.existing) opened.push(f.id);
        if (!running.has(f.id) && +f.existing) closed.push(f.id);
        f.existing = running.has(f.id) ? 1 : 0;
      }
      out.current = (fresh.current || [])
        .map(c => ({ customer: is[c.customer], site: place[c.site] }))
        .filter(c => c.customer && c.site);
      const seen = new Set();
      out.current = out.current.filter(c => !seen.has(c.customer + '|' + c.site) && seen.add(c.customer + '|' + c.site)); // prettier-ignore
      if (facts.paid)
        out.paid = facts.paid.map(l => ({ ...l, from: place[l.from], to: is[l.to] })).filter(l => l.from && l.to);
      // a site that shipped more than it was taken to hold does hold it
      for (const f of out.facilities) {
        const through = sum(fresh.facilities.filter(x => place[x.id] === f.id), x => (x.capacity * (facts.busy || 0.85)) / part); // prettier-ignore
        if (!f.existing || through <= +f.capacity) continue;
        const step = 10 ** Math.max(0, Math.floor(Math.log10(through)) - 1);
        f.capacity = Math.ceil(through / step) * step;
        grown.push(f.id);
      }
    }
    return { net: out, share: total ? known / total : 0, added, opened, closed, covered: part, grown };
  }

  // How freight prices moved between two lists of { from, to, units, cost }: what the new shipments would have cost at
  // the old prices of the same lanes. null if too few lanes are in both.
  function dearer(before = [], after = []) {
    const old = Object.fromEntries(before.filter(l => l.units > 0 && l.cost > 0).map(l => [`${l.from}|${l.to}`, l.cost / l.units])); // prettier-ignore
    const both = after.filter(l => l.cost > 0 && old[`${l.from}|${l.to}`]);
    const share =
      sum(both, l => l.units) /
      Math.max(
        1e-9,
        sum(after, l => l.units),
      );
    return share > 0.3 ? sum(both, l => l.cost) / sum(both, l => l.units * old[`${l.from}|${l.to}`]) : null;
  }

  // what is different in b: { total: [a, b], customers: [{ id, from, to }], sites: { opened, closed }, freight }
  function compare(a, b) {
    const [x, y] = [ordered(a), ordered(b)];
    const customers = Object.keys({ ...x, ...y })
      .map(id => ({ id, from: x[id] || 0, to: y[id] || 0 }))
      .filter(c => Math.abs(c.to - c.from) >= 0.5)
      .sort((p, q) => Math.abs(q.to - q.from) - Math.abs(p.to - p.from));
    const runs = n => n.facilities.filter(f => +f.existing).map(f => f.id);
    const [was, is] = [runs(a), runs(b)];
    // how freight prices moved: the price of the same trip, on average over the ways of transport both have
    const price = m => (+m.cost_per_trip || 0) + 800 * (+m.cost_per_km || 0) + 800 * (+m.cost_per_unit_km || 0) + (+m.cost_per_unit || 0); // prettier-ignore
    const pairs = b.modes.map(m => [a.modes.find(o => o.id === m.id), m]).filter(([o, m]) => o && price(o) > 0 && price(m) > 0); // prettier-ignore
    return {
      total: [sum(Object.values(x)), sum(Object.values(y))],
      customers,
      added: customers.filter(c => !c.from).map(c => c.id),
      gone: customers.filter(c => !c.to).map(c => c.id),
      opened: is.filter(id => !was.includes(id)),
      closed: was.filter(id => !is.includes(id)),
      freight: pairs.length ? sum(pairs, ([o, m]) => price(m) / price(o)) / pairs.length : 1,
    };
  }

  // a made-up next year to try it with: one half of the map grows, the other does not
  function drift(net, random) {
    const out = JSON.parse(JSON.stringify(net));
    const at = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const lons = net.demand.map(d => at[d.customer].lon);
    const [west, east] = [Math.min(...lons), Math.max(...lons)];
    const by = {};
    for (const n of net.nodes)
      if (n.type === 'C') {
        const t = east > west ? (east - n.lon) / (east - west) : 0.5; // 1 in the west, 0 in the east
        by[n.id] = (0.9 + 0.5 * t) * (0.94 + 0.12 * random());
      }
    for (const d of out.demand) d.qty = Math.round(d.qty * by[d.customer]);
    return out;
  }
  return { merge, compare, dearer, drift, covered };
})();
if (typeof module !== 'undefined') module.exports = UPDATE;
