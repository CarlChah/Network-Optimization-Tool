// A saved study, from a file or from the last visit. It may come from someone else, so nothing in it is taken as it is:
// the study is put together again from the fields the tool knows, with text where text belongs and numbers elsewhere.
const STUDY = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const { GOALS } = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const { LONG_TERM } = typeof DECISION !== 'undefined' ? DECISION : require('./decision.js');

  /* ---------------- one value ---------------- */
  const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
  const list = v => (Array.isArray(v) ? v : []);
  const text = (v, most = 200) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, most) : '');
  const isNumber = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(+v);
  const number = v => (isNumber(v) || typeof v === 'boolean' ? +v : 0);
  const oneOf = (v, options, otherwise) => (options.includes(v) ? v : otherwise);
  const texts = v =>
    list(v)
      .map(x => text(x))
      .filter(Boolean);

  /* ---------------- the network ---------------- */
  // table: [text fields, number fields]; the first text field has to be there
  const TABLES = {
    nodes: ['id type country', 'lat lon max_days orders_per_week'],
    facilities: ['id products', 'capacity fixed_cost open_cost close_cost handling_cost min_load lease existing'],
    products: ['id', 'value capacity_use cost_factor articles'],
    modes: [
      'id zones over',
      `cost_per_km cost_per_trip vehicle_units speed_km_per_day handling_days ef_kg_per_km ef_kg_per_unit_km outbound
       cost_per_unit cost_per_unit_km min_charge`,
    ],
    demand: ['customer product', 'qty'],
    supply: ['supplier product', 'qty purchase_price'],
    sources: ['id', 'fixed_cost min_share'],
    current: ['customer site', ''],
    duties: ['from_country to_country product', 'rate fee'],
    rates: ['from to mode carrier', 'cost_per_unit days'],
    sizes: ['site size', 'capacity fixed_cost open_cost handling_cost'],
    offers: ['site name', 'price fee once capacity'],
    paid: ['from to', 'units cost'],
  };
  const NEEDED = ['nodes', 'facilities', 'demand', 'supply', 'products', 'modes'];
  const words = s => s.split(/\s+/).filter(Boolean);
  function table(rows, [texts, numbers]) {
    const out = [];
    for (const row of list(rows)) {
      if (!isObject(row)) continue;
      const o = {};
      for (const k of words(texts)) if (row[k] != null) o[k] = text(row[k], 1000);
      for (const k of words(numbers)) if (row[k] != null) o[k] = number(row[k]);
      if (o[words(texts)[0]]) out.push(o);
    }
    return out;
  }
  function network(n) {
    if (!isObject(n) || !NEEDED.every(k => Array.isArray(n[k]))) return null;
    const net = { name: text(n.name) || 'My network', unit: text(n.unit, 20) || 'units' };
    if (n.distance === 'miles' || n.distance === 'km') net.distance = n.distance;
    if (MONEY_.has(n.currency)) net.currency = n.currency;
    if (number(n.promise) > 0) net.promise = number(n.promise);
    for (const [k, fields] of Object.entries(TABLES)) if (n[k] != null) net[k] = table(n[k], fields);
    if (list(n.season).length === 12) net.season = n.season.map(number);
    if (list(n.assumed).length)
      net.assumed = n.assumed
        .slice(0, 40)
        .map(v => text(v, 400))
        .filter(Boolean);
    if (isObject(n.books)) {
      net.books = {};
      for (const k of ['freight', 'warehouses']) if (number(n.books[k]) > 0) net.books[k] = number(n.books[k]);
      if (n.books.from != null) net.books.from = text(n.books.from);
    }
    // every place once, somewhere on the map, and a site only together with its building
    const kind = new Map();
    const buildings = new Set(net.facilities.map(f => f.id));
    net.nodes = net.nodes.filter(x => {
      const fits = ['C', 'W', 'S'].includes(x.type) && (x.type !== 'W' || buildings.has(x.id));
      const placed = Math.abs(x.lat) <= 90 && Math.abs(x.lon) <= 180;
      if (!fits || !placed || kind.has(x.id)) return false;
      kind.set(x.id, x.type);
      return true;
    });
    const is = type => id => kind.get(id) === type;
    const once = new Set();
    net.facilities = net.facilities.filter(f => is('W')(f.id) && !once.has(f.id) && once.add(f.id));
    net.demand = net.demand.filter(d => is('C')(d.customer));
    net.supply = net.supply.filter(s => is('S')(s.supplier));
    return net;
  }

  /* ---------------- what was asked of it ---------------- */
  const EVENTS = ['demand', 'fuel', 'labor', 'outage', 'storm', 'tariff'];
  const month = (v, otherwise) => (isNumber(v) && v >= 1 && v <= 12 ? Math.round(v) : otherwise);
  const known = (values, defaults) =>
    Object.fromEntries(
      Object.entries(defaults).map(([k, v]) => [k, isObject(values) && isNumber(values[k]) ? +values[k] : v]),
    );
  const event = (e, i) => ({
    id: `e${i + 1}`,
    kind: e.kind,
    target: text(e.target),
    size: number(e.size),
    radius: number(e.radius),
    from: month(e.from, 1),
    to: month(e.to, 12),
    on: e.on !== false,
  });
  const map = (o, f) => (isObject(o) ? Object.entries(o).map(([k, v]) => [text(k, 500), f(v)]) : []);
  function scenario(s) {
    const net = isObject(s) && network(s.net);
    if (!net) return null;
    return {
      net,
      ...(s.problem && { problem: text(s.problem, 20) }),
      ...(Array.isArray(s.asked) && { asked: texts(s.asked).slice(0, 20) }),
      goals: known(s.goals, GOALS),
      scope: oneOf(s.scope, ['all', 'add', 'fewer'], 'all'),
      sites: Object.fromEntries(
        map(s.sites, v => oneOf(v, ['open', 'closed'], 'auto')).filter(([, v]) => v !== 'auto'),
      ),
      blocked: texts(s.blocked),
      events: list(s.events)
        .filter(e => isObject(e) && EVENTS.includes(e.kind))
        .map(event),
      longTerm: known(s.longTerm, LONG_TERM),
    };
  }

  /* ---------------- plans saved with it ---------------- */
  const NUMBERS = ['cost', 'served', 'days', 'fast', 'co2', 'unmet', 'demand', 'invest'];
  function sharing(t) {
    return Object.fromEntries(
      map(t, v => ({
        ...Object.fromEntries(['cost', 'co2', 'late', 'stops'].map(k => [k, number(v && v[k])])),
        mode: text(v && v.mode),
      })),
    );
  }
  // what older files call these costs
  const RENAMED = {
    'Running the sites': 'Warehouse costs',
    'Site changes': 'Opening and closing',
    'Stock at the sites': 'Stock on hand',
  };
  function plan(p, i) {
    const was = isObject(p) && scenario(p.scenario);
    if (!was || !isObject(p.summary)) return null;
    const { summary: s } = p;
    const summary = Object.fromEntries(NUMBERS.map(k => [k, number(s[k])]));
    summary.open = texts(s.open);
    summary.terms = list(s.terms)
      .filter(isObject)
      .map(t => ({ label: RENAMED[t.label] || text(t.label), cost: number(t.cost) }));
    if (isObject(s.keep)) {
      summary.keep = {
        sites: Object.fromEntries(map(s.keep.sites, v => text(v))),
        sources: Array.isArray(s.keep.sources) ? texts(s.keep.sources) : null,
      };
      if (isObject(s.keep.sharing)) summary.keep.sharing = sharing(s.keep.sharing);
    }
    return { id: `p${i + 1}`, name: text(p.name) || 'Plan', scenario: was, summary };
  }

  // -> { scenario, saved }, or null when this is not a study
  function read(raw) {
    const now = isObject(raw) && scenario(raw.scenario);
    return now ? { scenario: now, saved: list(raw.saved).map(plan).filter(Boolean) } : null;
  }

  return { read };
})();
if (typeof module !== 'undefined') module.exports = STUDY;
