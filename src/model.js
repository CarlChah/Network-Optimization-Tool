// The one model behind the tool. Whatever is on the map, plus the goals and the events that are switched on,
// becomes a single mixed-integer program: which sites to run and at what size, which sources to buy from, and how
// every product flows from sources to customers. Nothing is ever "infeasible": demand that cannot be met is left
// over at a stated cost, and the plan says why.
//
//   scenario = { net, goals, scope, sites: {id: 'auto'|'open'|'closed'}, blocked: ['from|to'], events: [...] }
//   scope says what may change: 'all' (anything), 'add' (keep today's sites, add new ones), 'fewer' (only close sites)
//   MODEL.solve(scenario)            the best network for a year
//   MODEL.solve(scenario, { fixed }) the best flows for a given set of sites: a plan, or a list of site ids
//   MODEL.solve(scenario, { onDraft }) hears once about the best plan so far, if the search takes more than a second
//   MODEL.today(scenario)            the sites that run now, and the customers they serve now if that is known
//   MODEL.year(scenario, plan)       twelve monthly flow plans with those sites, season and events included
//   MODEL.curve(scenario)            the best plan for each number of sites
//   MODEL.lp(scenario)               the same problem as text for a desktop solver
const MODEL = (() => {
  const TRUCKS = typeof ROUNDS !== 'undefined' ? ROUNDS : require('./rounds.js');
  const SEA = typeof OCEANS !== 'undefined' ? OCEANS : require('./oceans.js');
  const MILP = typeof NET_MILP !== 'undefined' ? NET_MILP : require('./solver.js');
  const key = (a, b, c) => (c === undefined ? a + '|' + b : a + '|' + b + '|' + c);
  const sum = (list, f = x => x) => list.reduce((total, x) => total + f(x), 0);
  const group = (list, f) => {
    const g = {};
    for (const a of list) (g[f(a)] ||= []).push(a);
    return g;
  };
  const WEEKS = 52;
  const MISSED_TARGET = 4 / 15; // steering cost per unit short of the delivery target, as a share of a lost sale
  const AUTO_ROOM = 1.25; // automated storage fits a quarter more into the same building
  const PATIENCE = 1000; // ms after which a search shows what it has so far
  const STOP_DAYS = 0.05; // what every stop on a round adds before the next one is reached: a bit over an hour
  const RENT_FEE = 0.2; // a contract warehouse's yearly fee, as a share of what running your own would cost
  const SCALE = 0.7; // a building twice the size costs 2^0.7 = 1.6 times as much

  const GOALS = {
    // the market: multipliers on the data
    demand: 1,
    freight: 1,
    fixed: 1,
    labor: 1, // on what it costs to handle a unit
    season: 1, // strength of the seasonal swing in the monthly run
    // limits (0 = no limit)
    maxSites: 0,
    minSites: 0,
    fastDays: 2,
    fastShare: 0, // "fastShare % of demand delivered within fastDays"
    maxShare: 100, // most demand through one site, %
    maxCountry: 100, // most of what is sold that may be bought in one foreign country, %
    spare: 10, // capacity kept free, %
    // worth of speed and carbon: they steer the plan and are not booked as cost
    dayValue: 0, // $ per unit and day
    carbonPrice: 0, // $ per tonne
    // what the network is allowed to do
    sizes: 0, // 1 = the model also picks how big each building is
    automate: 0, // 1 = the model may automate a site
    rent: 0, // 1 = the model may use a contract warehouse instead of a site of your own
    direct: 0, // most of a customer's demand that may come straight from a source, %
    single: 0, // 1 = every customer is served by one site only
    everyone: 1, // 0 = a customer may be left out when serving them costs more than the lost sale
    // how it operates
    deliveries: 5, // deliveries per customer and week: sets how full the trucks are
    fill: 90, // how full a full truck really is, %
    stops: 1, // most customers one truck may visit on a round
    stopCharge: 60, // $ for every stop after the first
    service: 95, // share of weeks the safety stock covers, % (0 = leave stock at the sites out)
    variability: 30, // how much one customer's weekly demand swings, % of its average
    holding: 25, // yearly cost of holding stock, % of its value
    articles: 40, // different articles in one product of the data, each with a stock of its own
    reorder: 4, // weeks between two orders of the same article
    road: 1.2, // road distance per straight-line distance
    lostSale: 1500, // $ per unit not delivered
    years: 5, // years to spread opening and closing costs over
    autoYears: 2, // what automating a site takes, in years of its running cost
    autoSaves: 60, // share of the handling cost that automation saves, %
    rentExtra: 20, // what a contract warehouse asks on top of the cost per unit in a full site of your own, %
  };
  // what the plan is steered by for every unit not delivered: far more than the sale is worth, so nobody is left out
  // who can be reached, unless that is allowed
  const leftOut = goals => (goals.everyone ? 10 * Math.max(goals.lostSale, 100) : goals.lostSale);
  // share of an average month, a consumer-goods year with a November peak
  const SEASON = [0.86, 0.85, 0.93, 0.95, 0.98, 0.98, 0.96, 1.0, 1.05, 1.12, 1.24, 1.08];

  // how many different articles one product of the data stands for
  const articlesIn = (product, goals) => Math.max(1, +product.articles || goals.articles);

  // straight-line distance in km
  const straight = (a, b) => {
    const rad = Math.PI / 180;
    const h =
      Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
    return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
  };

  // the number of standard deviations that covers a share p of cases (Acklam's approximation of the normal quantile)
  function normalQuantile(p) {
    if (p <= 0) return 0;
    const tail = q => {
      const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734];
      const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
      return (
        (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + 4.374664141464968) * q + 2.938163982698783) /
        ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
      );
    };
    if (p < 0.02425) return tail(Math.sqrt(-2 * Math.log(p)));
    if (p > 0.97575) return -tail(Math.sqrt(-2 * Math.log(1 - Math.min(p, 0.99999))));
    const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716];
    const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
    const q = p - 0.5;
    const r = q * q;
    return (
      ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + 2.506628277459239) * q) /
      (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
    );
  }

  // the country with most of the demand; everything bought elsewhere comes from abroad
  function homeOf(net) {
    const at = Object.fromEntries(net.nodes.map(n => [n.id, n.country || '']));
    const by = {};
    for (const d of net.demand) by[at[d.customer]] = (by[at[d.customer]] || 0) + (+d.qty || 0);
    return Object.keys(by).reduce((a, b) => (by[b] > (by[a] || 0) ? b : a), '');
  }

  // the share of cases that fall within x standard deviations of the average
  function within(x) {
    const u = x / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * u);
    const p = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t;
    return 1 - p * Math.exp(-u * u);
  }

  /* ---------------- events ---------------- */
  // An event is { kind, target, size, radius, from, to, on }. Months run 1 to 12; an event that covers the whole year
  // changes the yearly plan, a shorter one only the months it covers in the monthly run.
  const allYear = e => (e.from || 1) <= 1 && (e.to || 12) >= 12;
  const active = (e, month) => e.on !== false && (month ? month >= (e.from || 1) && month <= (e.to || 12) : allYear(e));
  function conditions(scenario, month) {
    const N = Object.fromEntries(scenario.net.nodes.map(n => [n.id, n]));
    const events = (scenario.events || []).filter(e => active(e, month));
    const of = kind => events.filter(e => e.kind === kind);
    const near = (e, n) => !e.target || (N[e.target] && n && straight(N[e.target], n) <= (e.radius || 600));
    const product = (list, f) => list.reduce((p, e) => p * f(e), 1);
    const stormy = (e, from, to) => near(e, N[from]) || near(e, N[to]);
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
          of('storm').filter(e => stormy(e, from, to)),
          e => 1 + e.size / 100,
        ),
      labor: product(of('labor'), e => 1 + e.size / 100),
      delay: (from, to) => (of('storm').some(e => stormy(e, from, to)) ? 1 : 0),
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

  /* ---------------- freight ---------------- */
  // Parcels are priced by distance zone: "240: 7.9, 480: 8.4" is $7.90 up to 240 km and $8.40 beyond that.
  const readZones = {};
  const zonesOf = text =>
    (readZones[text] ??= String(text)
      .split(/[,;\n]+/)
      .map(z => z.split(/[:=]/).map(v => parseFloat(v.replace(/[^\d.]/g, ''))))
      .filter(([km, price]) => km >= 0 && price >= 0)
      .sort((a, b) => a[0] - b[0]));
  function zonePrice(mode, km) {
    const zones = mode.zones ? zonesOf(mode.zones) : [];
    return zones.length ? (zones.find(z => km <= z[0]) || zones[zones.length - 1])[1] : 0;
  }
  // A mode charges per unit, per vehicle, or both. "space" is how many standard unit places one shipment takes.
  // Vehicles are shared by what is in the shipment, so a small order pays for the empty part of its truck.
  function price(mode, km, space, fill) {
    const perUnit = Math.max(
      (+mode.cost_per_unit || 0) + zonePrice(mode, km) + km * (+mode.cost_per_unit_km || 0),
      space ? (+mode.min_charge || 0) / space : 0,
    );
    const room = +mode.vehicle_units || 0;
    const vehicles = !room ? 0 : space ? Math.max(1 / space, 1 / (room * fill)) : 1 / (room * fill); // per unit place
    return {
      perUnit,
      perPlace: vehicles * ((+mode.cost_per_trip || 0) + km * (+mode.cost_per_km || 0)),
      co2PerUnit: km * (+mode.ef_kg_per_unit_km || 0),
      co2PerPlace: vehicles * km * (+mode.ef_kg_per_km || 0),
    };
  }

  /* ---------------- the sizes a site can have, and the ways to run it ---------------- */
  function sizesOf(net, f, goals) {
    const list = buildings(net, f, goals).map(o => ({ labor: +f.handling_cost || 0, ...o, way: 'own', rent: 0 }));
    const ways = [...list];
    if (goals.automate)
      for (const o of list)
        if (o.name !== 'small' && o.capacity)
          ways.push({
            ...o,
            name: o.name === 'as listed' ? 'automated' : `${o.name}, automated`,
            way: 'automated',
            capacity: o.capacity * AUTO_ROOM,
            open: o.open + goals.autoYears * o.fixed,
            labor: o.labor * (1 - goals.autoSaves / 100),
          });
    const offers = (net.offers || []).filter(o => o.site === f.id);
    // a yearly fee and the rest by the unit: cheap to start and while it is quiet, dearer than a full site of your own.
    // Assumed, so only where no provider has made an offer
    if (goals.rent && !+f.existing && !offers.length) {
      const o = list.find(x => x.name === 'as listed') || list[0];
      const extra = 1 + goals.rentExtra / 100;
      if (o.capacity)
        ways.push({
          ...o,
          name: 'contract',
          way: 'contract',
          fixed: o.fixed * RENT_FEE,
          open: o.open * 0.1,
          labor: o.labor * extra,
          rent: (o.fixed * (extra - RENT_FEE)) / o.capacity,
        });
    }
    // what a warehouse provider asked in writing: a price for every unit it handles, a yearly fee, and what it can take.
    // "only" leaves no other way, to see what using it would mean
    for (const o of offers)
      ways.push({
        name: offerName(offers, o),
        way: 'contract',
        capacity: +o.capacity || +f.capacity || 0,
        fixed: +o.fee || 0,
        open: +o.once || 0,
        labor: 0,
        rent: +o.price || 0,
        only: o.only,
      });
    const only = ways.filter(o => o.only);
    return only.length ? only : ways;
  }
  // "offer", with the provider's name if there is one, and a number from the second one alike on
  function offerName(offers, o) {
    const at = offers.filter(x => x.site === o.site && (x.name || '') === (o.name || '')).indexOf(o);
    return ['offer', o.name, at > 0 && at + 1].filter(Boolean).join(' ');
  }
  function buildings(net, f, goals) {
    const listed = {
      name: 'as listed',
      capacity: +f.capacity || 0,
      fixed: +f.fixed_cost || 0,
      open: +f.open_cost || 0,
    };
    const own = (net.sizes || []).filter(s => s.site === f.id);
    if (own.length)
      return own.map(s => ({
        name: s.size,
        capacity: +s.capacity,
        fixed: +s.fixed_cost,
        open: +s.open_cost || 0,
        ...(s.handling_cost != null && s.handling_cost !== '' && { labor: +s.handling_cost }),
      }));
    if (!goals.sizes || !listed.capacity) return [listed];
    const scaled = (name, by, open) => ({
      name,
      capacity: listed.capacity * by,
      fixed: listed.fixed * by ** SCALE,
      open,
    });
    if (!+f.existing)
      return [
        scaled('small', 0.6, listed.open * 0.6 ** SCALE),
        listed,
        scaled('large', 1.6, listed.open * 1.6 ** SCALE),
      ];
    // a site that already runs can be extended by half, at what new space costs elsewhere in the network
    const news = net.facilities.filter(x => !+x.existing && +x.capacity && +x.open_cost);
    const spacePrice = news.length
      ? sum(news, x => x.open_cost / x.capacity) / news.length
      : listed.fixed / listed.capacity;
    return [listed, scaled('extended', 1.5, listed.capacity * 0.5 * spacePrice)];
  }

  // who decides about a site: the user, the scope of the study, or the model
  function stateOf(scenario, f) {
    const own = (scenario.sites || {})[f.id];
    if (own && own !== 'auto') return own;
    if (scenario.scope === 'add' && +f.existing) return 'open';
    if (scenario.scope === 'fewer' && !+f.existing) return 'closed';
    return 'auto';
  }

  /* ---------------- scenario -> numbers ---------------- */
  function prepare(scenario, { month = 0, fixed = null, sharing = fixed && fixed.sharing } = {}) {
    const { net } = scenario;
    const goals = { ...GOALS, ...scenario.goals };
    const C = conditions(scenario, month);
    const N = C.N;
    const ids = type => net.nodes.filter(n => n.type === type).map(n => n.id);
    const customers = ids('C');
    const products = net.products.map(p => p.id);
    const P = Object.fromEntries(net.products.map(p => [p.id, p]));
    const F = Object.fromEntries(net.facilities.map(f => [f.id, f]));
    const mode = scenario.sites || {};
    const blocked = new Set(scenario.blocked || []);
    const period = month ? 1 / 12 : 1;
    const season = month ? 1 + ((net.season || SEASON)[month - 1] - 1) * goals.season : 1;
    const value = k => +P[k].value || 0;
    const use = k => +P[k].capacity_use || 1;
    const factor = k => +P[k].cost_factor || 1;
    const holding = goals.holding / 100;
    const carbon = goals.carbonPrice / 1000;

    /* what is wanted and what is there */
    const demand = {};
    const yearly = {}; // unit places a customer takes in a normal year: sets the size of its deliveries
    for (const d of net.demand)
      if (N[d.customer] && P[d.product]) {
        const at = key(d.customer, d.product);
        const base = (+d.qty || 0) * goals.demand;
        demand[at] = (demand[at] || 0) + base * C.demand(d.customer) * period * season;
        yearly[d.customer] = (yearly[d.customer] || 0) + base * use(d.product);
      }
    // sites and sources a fixed plan is tied to
    const held = !fixed
      ? null
      : Array.isArray(fixed)
        ? { sites: Object.fromEntries(fixed.map(id => [id, null])) }
        : fixed;
    const S = Object.fromEntries((net.sources || []).map(s => [s.id, s]));
    const offered = ids('S').filter(i => mode[i] !== 'closed'); // also the ones a fixed plan leaves aside
    const sources = offered
      .map(id => ({
        id,
        state:
          held && held.sources
            ? held.sources.includes(id)
              ? 'open'
              : 'closed'
            : mode[id] === 'open'
              ? 'open'
              : 'auto',
        fixed: (S[id] ? +S[id].fixed_cost || 0 : 0) * period,
        least: S[id] ? (+S[id].min_share || 0) / 100 : 0,
      }))
      .filter(s => s.state !== 'closed');
    const buys = new Set(sources.map(s => s.id));
    const supply = {};
    const cost = {};
    const cheapest = {};
    for (const s of net.supply)
      if (N[s.supplier] && P[s.product] && mode[s.supplier] !== 'closed') {
        const at = key(s.supplier, s.product);
        // sources can run up to 25% above their average month
        supply[at] = (supply[at] || 0) + (+s.qty || 0) * C.output(s.supplier) * period * (month ? 1.25 : 1);
        cost[at] = s.purchase_price != null && s.purchase_price !== '' ? +s.purchase_price : value(s.product);
        cheapest[s.product] = Math.min(cheapest[s.product] ?? Infinity, cost[at]);
      }

    const sites = ids('W')
      .filter(id => F[id])
      .map(id => {
        const f = F[id];
        const offline = C.output(id) <= 0.01;
        const existing = +f.existing ? 1 : 0;
        const state = held ? (id in held.sites ? 'open' : 'closed') : stateOf(scenario, f);
        let sizes = sizesOf(net, f, goals);
        if (held && held.sites[id]) sizes = sizes.filter(s => s.name === held.sites[id]);
        else if (Array.isArray(fixed)) sizes = sizes.slice(0, 1);
        // a saved plan may hold a size or a way of running it that the goals no longer allow
        if (!sizes.length)
          sizes = sizesOf(net, f, { ...goals, sizes: 1, automate: 1, rent: 1 }).filter(s => s.name === held.sites[id]);
        if (!sizes.length) sizes = sizesOf(net, f, goals).slice(0, 1);
        return {
          id,
          existing,
          offline,
          state: offline ? 'closed' : state,
          least: (+f.min_load || 0) * period,
          only: String(f.products || '')
            .split(/[;,]/)
            .map(s => s.trim())
            .filter(Boolean),
          sizes: sizes.map(s => ({
            name: s.name,
            capacity: s.capacity * C.output(id) * period,
            // the spare is there to absorb the months above average, so those may use it
            // (and a contract warehouse has room to spare of its own)
            usable: s.capacity * C.output(id) * period * (month || s.way === 'contract' ? 1 : 1 - goals.spare / 100),
            fixed: s.fixed * goals.fixed * period,
            way: s.way,
            labor: s.labor * goals.labor * C.labor, // per unit
            rent: s.rent * goals.fixed,
            // closing is avoided by staying open, so for a site that runs today it counts as a saving, unless a
            // provider takes over and your own operation there ends all the same
            change: ((existing && s.way !== 'contract' ? -(+f.close_cost || 0) : 0) + s.open) * (period / goals.years),
          })),
        };
      });

    /* every lane, with the best way to run it */
    const duties = net.duties || [];
    const duty = (a, b, k) => {
      const from = N[a].country;
      const to = N[b].country;
      if (!from || !to || from === to) return 0;
      const match = d => d.from_country === from && d.to_country === to;
      const d = duties.find(x => match(x) && x.product === k) || duties.find(x => match(x) && !x.product);
      return value(k) * ((d ? +d.rate || 0 : 0) + C.duty(from, to)) + (d ? +d.fee || 0 : 0);
    };
    // where a mode runs on the sea, the land modes stay on their side of it
    const overseas = net.modes.some(m => m.over === 'sea');
    const crossing = (from, to) => (overseas && SEA.apart(N[from], N[to]) ? SEA.route(N[from], N[to]) : null);
    const runs = (m, trip) => !m.over || (m.over === 'sea') === !!trip;
    // what a shipment costs over a distance; to and from the ports it goes with the cheapest mode on land
    function costOf(m, km, trip, space) {
      const fill = goals.fill / 100;
      if (!trip || m.over !== 'sea') return price(m, km, space, fill);
      const land = net.modes
        .filter(x => x.over === 'land' && (space === 0 || +x.outbound !== 0))
        .map(x => price(x, trip.land, space, fill))
        .reduce((a, b) => (a && a.perUnit + a.perPlace <= b.perUnit + b.perPlace ? a : b), null);
      const sea = price(m, trip.sea, space, fill);
      return land ? Object.fromEntries(Object.keys(sea).map(k => [k, sea[k] + land[k]])) : sea;
    }
    const agreed = {};
    for (const r of net.rates || []) (agreed[key(r.from, r.to)] ||= []).push(r);
    // every mode on one lane: cost and carbon per unit of each product, days, km
    const ways = (from, to, space) => {
      const trip = crossing(from, to);
      const far = straight(N[from], N[to]);
      const rate = goals.freight * C.freight(from, to);
      const own = agreed[key(from, to)] || [];
      return net.modes
        .filter(m => (space === 0 || +m.outbound !== 0) && runs(m, trip))
        .map(m => {
          const ship = trip && m.over === 'sea';
          const km = ship ? trip.sea + trip.land : trip ? far : goals.road * far; // over water the rest flies
          const c = costOf(m, km, trip, space);
          const speed = +m.speed_km_per_day || 600;
          const moving = ship ? trip.sea / speed + trip.land / 600 : km / speed;
          const quote = own.find(r => !r.mode || r.mode === m.id); // a rate agreed for this lane replaces the formula
          return {
            mode: m.id,
            km,
            days: (quote && quote.days > 0 ? +quote.days : moving + (m.handling_days ?? 0.5)) + C.delay(from, to),
            freight: k => (quote ? +quote.cost_per_unit : c.perUnit * factor(k) + c.perPlace * use(k)) * rate,
            co2: k => c.co2PerUnit + c.co2PerPlace * use(k),
          };
        });
    };
    const order = (j, part = 1) =>
      Math.max(1, (part * (yearly[j] || 0)) / WEEKS / (+N[j].orders_per_week || goals.deliveries));
    const apart = {};
    const between = (a, b) => (apart[a < b ? key(a, b) : key(b, a)] ??= goals.road * straight(N[a], N[b]));
    // the vehicles that can visit several customers from here; a lane with an agreed rate is not part of that
    const known = {};
    const trucks = (from, to) => (known[key(from, to)] ||= vehicles(from, to));
    const vehicles = (from, to) => {
      const own = agreed[key(from, to)] || [];
      const rate = goals.freight * C.freight(from, to);
      if (crossing(from, to)) return []; // no round crosses the sea
      return net.modes
        .filter(
          m =>
            +m.outbound !== 0 &&
            m.over !== 'sea' &&
            +m.vehicle_units &&
            !+m.cost_per_unit &&
            !+m.cost_per_unit_km &&
            !m.zones,
        )
        .filter(m => !own.some(r => !r.mode || r.mode === m.id))
        .map(m => ({
          mode: m.id,
          room: +m.vehicle_units * (goals.fill / 100),
          cost: (length, stops) =>
            rate * ((+m.cost_per_trip || 0) + length * (+m.cost_per_km || 0) + (stops - 1) * goals.stopCharge),
          co2: length => length * (+m.ef_kg_per_km || 0),
          // when a stop is reached, this far along the round and after so many others
          days: (length, before) =>
            length / (+m.speed_km_per_day || 600) + (m.handling_days ?? 0.5) + STOP_DAYS * before + C.delay(from, to),
        }));
    };
    const pick = (list, score) => list.reduce((a, b) => (score(b) < score(a) ? b : a));
    const lane = (from, to, product, w, more) => ({
      from,
      to,
      product,
      mode: w.mode,
      km: w.km,
      days: w.days,
      ...(w.stops && { stops: w.stops }),
      ...(w.rush && { rush: true }),
      freight: w.freight(product),
      co2: w.co2(product),
      duty: duty(from, to, product),
      ...more,
    });
    const buying = (i, k, w) => ({
      premium: cost[key(i, k)] - cheapest[k],
      transit: (value(k) * holding * w.days) / 365,
    });
    const inbound = [];
    const outbound = [];
    const running = sites.filter(s => s.state !== 'closed');
    const allowed = (s, k) => !s.only.length || s.only.includes(k);
    const trip = {}; // days on the road to each site, on average over everyone who could supply it
    for (const s of running) {
      let weight = 0;
      let days = 0;
      for (const i of offered) {
        if (blocked.has(key(i, s.id))) continue;
        const list = ways(i, s.id, 0); // sites are filled with full trucks
        if (!list.length) continue;
        for (const k of products) {
          if (!(supply[key(i, k)] > 0) || !allowed(s, k)) continue;
          const w = pick(list, x => x.freight(k) + (value(k) * holding * x.days) / 365 + x.co2(k) * carbon);
          if (buys.has(i)) inbound.push(lane(i, s.id, k, w, { kind: 'in', ...buying(i, k, w) }));
          weight += supply[key(i, k)];
          days += w.days * supply[key(i, k)];
        }
      }
      trip[s.id] = weight ? days / weight : 0;
    }
    // the best way to bring a customer its orders and nobody else's, per unit place
    const single = {};
    const alone = (from, to) => (single[key(from, to)] ??= onItsOwn(from, to));
    function onItsOwn(from, to) {
      const mix = products.map(k => [k, demand[key(to, k)] || 0]).filter(([, q]) => q > 0);
      const places = sum(mix, ([k, q]) => q * use(k));
      if (!places || blocked.has(key(from, to))) return false;
      const each = f => sum(mix, ([k, q]) => q * f(k)) / places;
      const promise = +N[to].max_days || Infinity;
      const list = ways(from, to, order(to))
        .filter(w => w.days <= promise + 1e-9)
        .map(w => ({ ...w, price: each(w.freight), kg: each(w.co2) }));
      return list.length > 0 && pick(list, w => w.price + goals.dayValue * w.days * each(() => 1) + w.kg * carbon);
    }
    // the same on a truck shared with other customers, as worked out in rounds.js
    const onRound = (w, t) => ({
      ...w,
      mode: t.mode,
      days: w.days + t.late,
      stops: t.stops,
      freight: k => w.freight(k) * t.cost,
      co2: k => w.co2(k) * t.co2,
    });
    // the last leg to a customer: the cheapest way, and the cheapest one in time when there is a delivery target
    const late = {}; // customers with a delivery promise no lane can keep
    function lastLeg(from, j, kind, carries, extra, part = 1) {
      if (blocked.has(key(from, j))) return;
      const all = ways(from, j, order(j, part));
      const t = kind === 'out' && sharing && sharing[key(from, j)];
      const share = t && alone(from, j) && onRound(alone(from, j), t);
      const promise = +N[j].max_days || Infinity;
      const list = all.filter(w => w.days <= promise + 1e-9);
      late[j] = late[j] !== false && !list.length;
      if (!list.length) return;
      for (const k of products) {
        if (!(demand[key(j, k)] > 0) || !carries(k)) continue;
        const score = w => w.freight(k) + goals.dayValue * w.days + w.co2(k) * carbon;
        const add = w =>
          outbound.push(lane(from, j, k, w, { kind, fast: w.days <= goals.fastDays + 1e-9, ...extra(k, w) }));
        const best = pick(list, score);
        const shared = share && share.days <= promise + 1e-9 ? share : null;
        add(shared && score(shared) < score(best) ? shared : best);
        if (goals.fastShare > 0 && best.days > goals.fastDays) {
          const quick = list.filter(w => w.days <= goals.fastDays);
          if (quick.length) add({ ...pick(quick, score), rush: true }); // paying for speed is an alternative to a closer site
        }
      }
    }
    for (const j of customers) {
      const nothing = () => ({ premium: 0, transit: 0 });
      for (const s of running) lastLeg(s.id, j, 'out', k => allowed(s, k), nothing);
      if (goals.direct > 0)
        for (const { id: i } of sources)
          lastLeg(
            i,
            j,
            'direct',
            k => supply[key(i, k)] > 0,
            (k, w) => buying(i, k, w),
            goals.direct / 100,
          );
    }

    // Stock. Every article is reordered every few weeks, so half of what one order brings lies around on average. On top
    // of that comes safety stock, which grows with the spread of demand at each site. Demand that is split over many
    // articles needs more of it: with n articles that go their own ways, the square root of n times as much.
    const weeks = WEEKS * period;
    const z = goals.service > 0 ? normalQuantile(goals.service / 100) : 0;
    const spread = goals.variability / 100;
    const articles = k => articlesIn(P[k], goals);
    const stock = {
      on: goals.service > 0,
      hold: k => value(k) * holding * period,
      cycle: goals.reorder / weeks / 2,
      // variance that one unit of yearly flow to this customer brings to the site that serves it
      variance: (j, k) => (articles(k) * spread * spread * demand[key(j, k)]) / (weeks * weeks),
      total: k => (articles(k) * sum(customers, j => (spread * (demand[key(j, k)] || 0)) ** 2)) / (weeks * weeks),
      // safety stock per unit of standard deviation: covers the time between two orders plus the trip
      cover: Object.fromEntries(running.map(s => [s.id, z * Math.sqrt(goals.reorder + trip[s.id] / 7)])),
    };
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
      stock,
      month,
      late: customers.filter(j => late[j]),
      home: homeOf(net),
      weeks: WEEKS,
      running: running.map(s => s.id),
      order,
      between,
      trucks,
      alone,
      onRound,
      fixed: !!fixed,
      carbon,
    };
  }

  /* ---------------- numbers -> optimization problem ---------------- */
  // guess: the demand variance expected at each site and product. Safety stock follows its square root, which a linear
  // program cannot hold, so the curve is replaced by its tangent at the guess. A tangent never lies below the curve:
  // solving again from the last answer can only improve the plan.
  function build(D, guess, single) {
    const { goals, sites, products, customers, demand, supply, inbound, outbound, use, stock } = D;
    const P = new MILP.Problem();
    const total = sum(Object.values(demand));
    const running = sites.filter(s => s.state !== 'closed');
    P.prio = [];
    // the lanes sorted in every way the rows below ask for; a problem that is built again finds them here
    const straight = outbound.filter(a => a.kind === 'direct');
    const viaSite = outbound.filter(a => a.kind === 'out');
    const lanesOf = (D.lanesOf ||= {
      customer: group(outbound, a => key(a.to, a.product)),
      source: group([...inbound, ...straight], a => key(a.from, a.product)),
      site: group(viaSite, a => a.from),
      into: group(inbound, a => a.to),
      each: Object.values(group(outbound, a => key(a.from, a.to, a.product))),
      spread: new Map(viaSite.map(a => [a, { at: key(a.from, a.product), of: stock.variance(a.to, a.product) }])),
    });

    const slope = {};
    const base = {};
    for (const s of sites) {
      base[s.id] = 0;
      for (const k of products) {
        const at = key(s.id, k);
        const scale = stock.on && s.state !== 'closed' ? stock.hold(k) * stock.cover[s.id] : 0;
        const v = Math.max(guess[at] || 0, 1e-9);
        slope[at] = scale / (2 * Math.sqrt(v));
        base[s.id] += (scale * Math.sqrt(v)) / 2;
      }
      s.y = P.addVar({
        int: true,
        lb: s.state === 'open' ? 1 : 0,
        ub: s.state === 'closed' ? 0 : 1,
        obj: base[s.id] + (s.sizes.length === 1 ? s.sizes[0].fixed + s.sizes[0].change : 0),
        name: () => `run[${s.id}]`,
      });
      P.prio[s.y] = 2;
      if (s.sizes.length === 1) s.sizes[0].z = s.y;
      else
        for (const o of s.sizes) {
          o.z = P.addVar({
            int: true,
            ub: s.state === 'closed' ? 0 : 1,
            obj: o.fixed + o.change,
            name: () => `size[${s.id},${o.name}]`,
          });
          P.prio[o.z] = 1;
        }
      // what a unit costs to handle, unless that depends on the way the site is run
      const each = s.sizes.map(o => o.labor + o.rent);
      s.handling = each.every(c => c === each[0]) ? each[0] : null;
    }
    const bySite = Object.fromEntries(sites.map(s => [s.id, s]));
    for (const a of inbound)
      a.x = P.addVar({
        obj: a.freight + a.transit + a.duty + a.premium + a.co2 * D.carbon,
        name: () => `in[${a.from},${a.to},${a.product}]`,
      });
    for (const a of outbound) {
      const spread = lanesOf.spread.get(a);
      const atSite = spread
        ? (bySite[a.from].handling ?? 0) +
          (stock.on ? stock.hold(a.product) * stock.cycle : 0) +
          slope[spread.at] * spread.of
        : 0;
      a.x = P.addVar({
        obj: a.freight + a.transit + a.duty + a.premium + a.co2 * D.carbon + goals.dayValue * a.days + atSite,
        name: () => `${a.kind}[${a.from},${a.to},${a.product},${a.mode}]`,
      });
    }
    const unmet = Object.keys(demand)
      .filter(d => demand[d] > 0)
      .map(d => ({ at: d, x: P.addVar({ ub: demand[d], obj: leftOut(goals), name: () => `unmet[${d}]` }) }));

    /* everyone gets what they ask for, or it is counted as lost */
    for (const u of unmet) {
      const lanes = lanesOf.customer[u.at] || [];
      P.addRow([...lanes.map(a => [a.x, 1]), [u.x, 1]], '=', demand[u.at], () => `demand[${u.at}]`);
      const past = goals.direct < 100 ? lanes.filter(a => a.kind === 'direct') : [];
      if (past.length)
        P.addRow(
          past.map(a => [a.x, 1]),
          '<',
          (demand[u.at] * goals.direct) / 100,
          () => `direct[${u.at}]`,
        );
    }

    /* sources: what they can make, their yearly commitment, and the least they accept */
    for (const s of D.sources) {
      const committed = s.state === 'auto' && (s.fixed > 0 || s.least > 0);
      s.u =
        committed || s.fixed > 0
          ? P.addVar({ int: true, lb: committed ? 0 : 1, ub: 1, obj: s.fixed, name: () => `buy[${s.id}]` })
          : -1;
      if (s.u >= 0) P.prio[s.u] = 2;
      const mine = products.filter(k => lanesOf.source[key(s.id, k)]);
      for (const k of mine) {
        const can = supply[key(s.id, k)];
        const row = lanesOf.source[key(s.id, k)].map(a => [a.x, 1]);
        if (committed) P.addRow([...row, [s.u, -can]], '<', 0, () => `supply[${s.id},${k}]`);
        else P.addRow(row, '<', can, () => `supply[${s.id},${k}]`);
      }
      if (committed && s.least > 0 && mine.length)
        P.addRow(
          [
            ...mine.flatMap(k => lanesOf.source[key(s.id, k)].map(a => [a.x, 1])),
            [s.u, -s.least * sum(mine, k => supply[key(s.id, k)])],
          ],
          '>',
          0,
          () => `least[${s.id}]`,
        );
    }

    /* sites: what goes in comes out, within the capacity of the size chosen */
    for (const s of running) {
      const out = lanesOf.site[s.id] || [];
      const into = lanesOf.into[s.id] || [];
      if (s.sizes.length > 1) P.addRow([...s.sizes.map(o => [o.z, 1]), [s.y, -1]], '=', 0, () => `one_size[${s.id}]`);
      for (const k of products) {
        const row = [
          ...into.filter(a => a.product === k).map(a => [a.x, 1]),
          ...out.filter(a => a.product === k).map(a => [a.x, -1]),
        ];
        if (row.length) P.addRow(row, '=', 0, () => `balance[${s.id},${k}]`);
      }
      if (!out.length) continue;
      const load = out.map(a => [a.x, use(a.product)]);
      P.addRow([...load, ...s.sizes.map(o => [o.z, -o.usable])], '<', 0, () => `capacity[${s.id}]`);
      if (s.handling == null) {
        // units handled in each way: all of them in the way that is chosen
        const least = Math.min(...out.map(a => use(a.product)));
        const units = s.sizes.map(o => [
          P.addVar({ obj: o.labor + o.rent, name: () => `handled[${s.id},${o.name}]` }),
          o.usable / Math.max(0.01, least),
          o.z,
        ]);
        P.addRow([...units.map(u => [u[0], 1]), ...out.map(a => [a.x, -1])], '=', 0, () => `handled[${s.id}]`);
        for (const [u, most, z] of units)
          P.addRow(
            [
              [u, 1],
              [z, -Math.min(most, total)],
            ],
            '<',
            0,
            () => `way[${s.id}]`,
          );
      }
      if (s.least > 0 && s.state === 'auto') P.addRow([...load, [s.y, -s.least]], '>', 0, () => `least[${s.id}]`);
      if (goals.maxShare < 100)
        P.addRow(
          out.map(a => [a.x, 1]),
          '<',
          (total * goals.maxShare) / 100,
          () => `share[${s.id}]`,
        );
    }

    /* limits on the whole network */
    const free = !D.fixed && sites.some(s => s.state === 'auto');
    const must = sites.filter(s => s.state === 'open').length;
    const count = sites.map(s => [s.y, 1]);
    if (free && goals.maxSites) P.addRow(count, '<', Math.max(goals.maxSites, must), 'max_sites');
    if (free && goals.minSites) P.addRow(count, '>', Math.min(goals.minSites, running.length), 'min_sites');
    if (goals.maxCountry < 100) {
      const bought = [...inbound, ...straight];
      for (const [country, list] of Object.entries(group(bought, a => D.N[a.from].country || '')))
        if (country && country !== D.home)
          P.addRow(
            list.map(a => [a.x, 1]),
            '<',
            (total * goals.maxCountry) / 100,
            () => `country[${country}]`,
          );
    }
    if (goals.fastShare > 0 && outbound.length) {
      const short = P.addVar({ obj: MISSED_TARGET * goals.lostSale, name: 'short_of_target' });
      P.addRow(
        [...outbound.filter(a => a.fast).map(a => [a.x, 1]), [short, 1]],
        '>',
        (total * goals.fastShare) / 100,
        'delivery_target',
      );
    }

    /* one site per customer, for the customers named in "single" */
    const choice = {};
    for (const list of single.size ? lanesOf.each : []) {
      const { from, to, product } = list[0];
      if (!single.has(to) || list[0].kind !== 'out') continue;
      const at = key(from, to);
      if (!(at in choice))
        choice[at] = { from, to, v: P.addVar({ int: true, ub: 1, name: () => `assign[${from},${to}]` }) };
      P.addRow(
        [...list.map(a => [a.x, 1]), [choice[at].v, -demand[key(to, product)]]],
        '<',
        0,
        () => `assign[${from},${to},${product}]`,
      );
    }
    for (const list of Object.values(group(Object.values(choice), c => c.to)))
      P.addRow(
        list.map(c => [c.v, 1]),
        '<',
        1,
        () => `one_site[${list[0].to}]`,
      );
    P.groups = Object.values(group(Object.values(choice), c => c.to)).map(list => list.map(c => c.v));

    // "a customer can only be served by a site that runs" is implied by capacity, but stating it lane by lane makes the
    // search far quicker. There are too many to state them all, so only the ones a relaxed solution breaks are added.
    const lanes = (free ? lanesOf.each : [])
      .filter(list => list[0].kind === 'out')
      .map(list => ({ list, y: bySite[list[0].from].y, most: demand[key(list[0].to, list[0].product)], used: false }));
    const cuts = x => {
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
    return { P, unmet, total, tangent: { base, slope }, choices: Object.values(choice), cuts: free ? cuts : null };
  }

  // a first idea of where demand will be served: evenly from as many sites as the volume needs
  function firstGuess(D) {
    const open = D.sites.filter(s => s.state !== 'closed');
    const load = sum(Object.entries(D.demand), ([at, q]) => q * D.use(at.slice(at.lastIndexOf('|') + 1)));
    const typical = open.length ? sum(open, s => s.sizes[0].usable) / open.length : 1;
    const forced = open.filter(s => s.state === 'open').length;
    const count = D.fixed ? open.length : Math.max(1, forced, Math.min(open.length, Math.ceil((load / typical) * 1.2)));
    const guess = {};
    for (const s of open) for (const k of D.products) guess[key(s.id, k)] = D.stock.total(k) / Math.max(1, count);
    return guess;
  }

  // a better one: the demand each site served in the last plan. What a site did not serve is judged as if it were one more
  // of the same kind, or it could never come back.
  function nextGuess(D, plan) {
    const guess = {};
    for (const id of D.running)
      for (const k of D.products)
        guess[key(id, k)] = plan.variance[key(id, k)] || D.stock.total(k) / (plan.open.length + 1);
    return guess;
  }

  /* ---------------- solve, and refine what is not linear ---------------- */
  function optimize(D, opt = {}) {
    const started = Date.now();
    const limit = opt.timeLimit ?? 10000;
    const left = () => limit - (Date.now() - started);
    const run = (model, more) =>
      model.P.n
        ? MILP.solve(model.P, {
            timeLimit: Math.max(200, left()),
            gap: opt.gap ?? (single.size ? 5e-4 : 1e-4),
            rootCuts: model.cuts,
            patience: PATIENCE - (Date.now() - started),
            ...more,
          })
        : { status: 'optimal', x: [], nodes: 0, gap: 0, obj: 0 };
    const single = new Set();
    // a search that takes long shows its best answer so far, once
    let told = !opt.onDraft;
    const draft = plan => {
      if (told || Date.now() - started < PATIENCE) return;
      told = true;
      opt.onDraft({
        ...plan,
        status: 'feasible',
        notes: explain(D, plan),
        time: Date.now() - started,
        redo: undefined,
      });
    };
    let guess = firstGuess(D);
    let best = null;
    let relaxed = null; // a plan that still splits customers: a good place to start looking for one that does not
    let nodes = 0;
    let found = null; // the variables of the last answer
    let last = null; // the model solved last, to try other sites on
    const rounds = opt.rounds ?? (D.stock.on ? 3 : 1);
    for (let round = 0; round < rounds;) {
      if (best && left() < 200) break;
      const model = build(D, guess, single);
      // the last round's answer still fits, only its costs moved a little
      const start = found || (relaxed ? withoutSplits(model, relaxed, D.sites, run) : null);
      // while finding out whether customers come out split, keep most of the time for the harder problem that follows
      const scout = D.goals.single && !D.month && !single.size && !opt.fixed;
      const onBest = told ? null : R => draft(report(D, model, R));
      const R = run(model, scout ? { timeLimit: limit * 0.3, gap: 5e-4 } : { start, onBest });
      nodes += R.nodes || 0;
      if (!R.x) {
        if (!best && !relaxed) return { status: R.status === 'time' ? 'time' : 'error', time: Date.now() - started };
        best = best || relaxed;
        break;
      }
      const plan = report(D, model, R);
      if (D.goals.stops > 1) plan.redo = repriced(D, model, R);
      // one site per customer: that takes a yes-or-no decision per customer and site, only stated if some came out split
      if (D.goals.single && !D.month) {
        const split = Object.keys(plan.customers).filter(j => sitesOf(plan, j).length > 1);
        if ((split.length || R.status !== 'optimal') && !single.size) {
          for (const j of Object.keys(plan.customers)) single.add(j);
          relaxed = plan;
          continue;
        }
      }
      round++;
      found = R.x;
      const change = best ? Math.abs(best.steered - plan.steered) / Math.max(1, Math.abs(plan.steered)) : 1;
      if (!best || plan.steered < best.steered) best = plan;
      draft(best);
      if (D.stock.on && !single.size && R.root) last = { model, root: R.root };
      // a hard search is not repeated for small change: the plan is improved further below
      if (change < 1e-5 || Date.now() - started > limit * 0.3) break;
      guess = nextGuess(D, plan);
    }
    if (last && best.lanes) best = challenge(D, last, best, run, left, rounds > 1);
    delete best.variance;
    best.nodes = nodes;
    best.notes = explain(D, best);
    best.time = Date.now() - started;
    return best;
  }

  // The tangents that stand in for safety stock can hide a slightly better set of sites. So the plan has to defend itself:
  // one site less, one more, and every site against its nearest alternatives, each at the true cost of its stock.
  function challenge(D, { model, root }, best, run, left, swap) {
    const free = D.sites.filter(s => s.state === 'auto');
    const choices = D.sites.some(s => s.sizes.length > 1);
    const tried = new Set();
    const name = open => [...open].sort().join('|');
    // The plan with just these sites, starting from the solved relaxation of a similar one. Sites that "like" runs too
    // keep their size and way of running, which leaves next to nothing to search.
    const only = (m, open, { near = home, above, like, start } = {}) => {
      const { P } = m;
      const [lb, ub] = [P.lb.slice(), P.ub.slice()];
      const pin = (j, v) => (P.lb[j] = P.ub[j] = v);
      for (const s of free) pin(s.y, open.has(s.id) ? 1 : 0);
      if (like)
        for (const s of D.sites)
          if (s.sizes.length > 1 && open.has(s.id) && like.sites[s.id].open)
            for (const o of s.sizes) pin(o.z, o.name === like.sites[s.id].size ? 1 : 0);
      const R = run(m, { near, above, start, timeLimit: 250, gap: 1e-4 });
      Object.assign(P, { lb, ub });
      return R.x
        ? Object.defineProperties(report(D, m, R), { root: { value: R.root }, from: { value: [m, R] } })
        : null;
    };
    // the same sites, solved again: once as if all of them served an equal share, then from their own last answer until
    // that changes nothing
    const settle = (plan, from = 0) => {
      const open = new Set(plan.open);
      let near = plan.root || root;
      for (let i = from; i < 5; i++) {
        const guess = nextGuess(D, i ? plan : { open: plan.open.slice(1), variance: {} });
        const again = only(build(D, guess, new Set()), open, { near, like: plan });
        if (again) near = again.root;
        if (again && again.steered < plan.steered * (1 - 1e-6)) plan = again;
        else if (i) break;
      }
      return plan;
    };
    const attempt = open => {
      if (tried.has(name(open)) || left() < 200) return null;
      tried.add(name(open));
      const above = best.steered * 1.02;
      let plan = only(model, open, { above, like: best });
      // close enough to the best one, it deserves tangents of its own, and a fresh look at how each site is run
      if (!plan || plan.steered > best.steered * 1.015) return plan;
      plan = settle(plan, 1);
      if (!choices || plan.steered > best.steered * 1.005) return plan;
      const m = build(D, nextGuess(D, plan), new Set());
      return only(m, open, { near: plan.root, above, start: plan.from[1].x }) || plan;
    };
    const far = (a, b) => straight(D.N[a], D.N[b]);
    const spare = () => free.filter(s => !best.sites[s.id].open).map(s => s.id);
    let home = root;
    const take = plan => {
      home = plan.root || home;
      best = { ...plan, status: best.status, gap: best.gap };
      if (D.goals.stops > 1 && plan.from) best.redo = repriced(D, ...plan.from);
    };
    tried.add(name(best.open));
    take(settle(best));
    for (let better = swap; better;) {
      better = false;
      const mine = free.filter(s => best.sites[s.id].open).map(s => s.id);
      const moves = [
        ...mine.map(out => [out, null]),
        ...spare().map(more => [null, more]),
        ...mine.flatMap(out =>
          spare()
            .sort((a, b) => far(out, a) - far(out, b))
            .slice(0, 3)
            .map(more => [out, more]),
        ),
      ];
      for (const [out, more] of moves) {
        const open = new Set(best.open);
        if (out) open.delete(out);
        if (more) open.add(more);
        const plan = attempt(open);
        if (!plan || plan.steered >= best.steered * (1 - 1e-6)) continue;
        take(plan);
        better = true;
        break;
      }
    }
    return best;
  }

  const sitesOf = (plan, j) => plan.customers[j].from.filter(id => plan.sites[id]);

  // Turn a plan that splits customers into one that does not: keep the sites it runs and the customers it does not
  // split, and place only the split ones. That is a small search, and it hands the full one a good answer to beat.
  function withoutSplits(model, plan, sites, run) {
    const { P, choices } = model;
    const lb = P.lb.slice();
    const ub = P.ub.slice();
    const pin = (j, v) => {
      P.lb[j] = Math.max(lb[j], Math.min(ub[j], v));
      P.ub[j] = P.lb[j];
    };
    for (const s of sites) {
      pin(s.y, plan.sites[s.id].open ? 1 : 0);
      if (!plan.sites[s.id].open && s.sizes.length > 1) for (const o of s.sizes) pin(o.z, 0);
    }
    for (const c of choices) {
      const from = sitesOf(plan, c.to);
      if (from.length === 1) pin(c.v, from[0] === c.from ? 1 : 0);
      else if (!from.includes(c.from)) pin(c.v, 0);
    }
    const R = run(model, { rootCuts: null, timeLimit: 700, gap: 1e-3 });
    P.lb = lb;
    P.ub = ub;
    return R.x || null;
  }

  // The same flows when customers share trucks: every last leg at what it costs on the round it is on.
  function repriced(D, model, R) {
    // the next problem built from D numbers its variables anew, so the ones of this solution are kept
    const at = {
      ...D,
      sites: D.sites.map(s => ({ ...s, sizes: s.sizes.map(o => ({ ...o })) })),
      sources: D.sources.map(s => ({ ...s })),
      inbound: D.inbound.map(a => ({ ...a })),
      outbound: D.outbound.map(a => ({ ...a })),
    };
    const steering = a => a.freight + a.co2 * D.carbon + D.goals.dayValue * a.days;
    return sharing => {
      let obj = R.obj;
      const outbound = at.outbound.map(a => {
        if (a.kind !== 'out' || a.rush || !(R.x[a.x] > 0)) return a;
        const t = sharing[key(a.from, a.to)];
        const w = (t || a.stops) && D.alone(a.from, a.to);
        if (!w) return a;
        const b = t ? D.onRound(w, t) : w;
        const now = { ...a, mode: b.mode, days: b.days, freight: b.freight(a.product), co2: b.co2(a.product) };
        now.stops = t ? t.stops : undefined;
        obj += R.x[a.x] * (steering(now) - steering(a));
        return now;
      });
      const plan = report({ ...at, outbound }, model, { ...R, obj });
      plan.notes = explain(D, plan);
      delete plan.variance;
      return plan;
    };
  }

  /* ---------------- solution -> plan ---------------- */
  function report(D, { P, unmet, total, tangent }, R) {
    const { goals, sites, products, demand, use, stock } = D;
    const x = R.x;
    const tiny = Math.max(1e-6, total * 1e-9);
    const lanes = [...D.inbound, ...D.outbound]
      .filter(a => x[a.x] > tiny)
      .map(({ x: j, ...a }) => ({ ...a, qty: x[j] }));
    const into = lanes.filter(a => a.kind === 'in');
    const last = lanes.filter(a => a.kind !== 'in'); // the leg that reaches the customer
    const out = last.filter(a => a.kind === 'out');
    const lost = sum(unmet, u => x[u.x]);
    const plan = {
      status: R.status,
      gap: R.gap || 0,
      size: { variables: P.n, constraints: P.rows.length },
      month: D.month,
      objective: R.obj,
      demand: total,
      served: total - lost,
      unmet: lost > tiny * 10 ? lost : 0,
      lanes,
      sites: {},
      sources: {},
      customers: {},
      open: [],
      variance: {},
    };

    let safety = 0;
    let stockCost = 0;
    let linear = 0; // what the linear program thought the safety stock would cost
    for (const s of sites) {
      const mine = out.filter(a => a.from === s.id);
      const open = x[s.y] > 0.5;
      const size = s.sizes.length === 1 ? s.sizes[0] : s.sizes.find(o => x[o.z] > 0.5) || s.sizes[0];
      const load = sum(mine, a => a.qty * use(a.product));
      const at = { units: 0, cost: 0 };
      if (open && stock.on)
        for (const k of products) {
          const flow = mine.filter(a => a.product === k);
          const v = sum(flow, a => a.qty * stock.variance(a.to, k));
          const kept = stock.cover[s.id] * Math.sqrt(v);
          const cycle = sum(flow, a => a.qty) * stock.cycle;
          plan.variance[key(s.id, k)] = v;
          safety += kept * stock.hold(k);
          linear += v * tangent.slope[key(s.id, k)];
          at.units += kept + cycle;
          at.cost += (kept + cycle) * stock.hold(k);
        }
      stockCost += at.cost;
      if (open) linear += tangent.base[s.id];
      plan.sites[s.id] = {
        open,
        existing: s.existing,
        offline: s.offline,
        state: s.state,
        size: size.name,
        units: sum(mine, a => a.qty),
        load,
        capacity: size.capacity,
        used: size.capacity ? load / size.capacity : 0,
        customers: new Set(mine.map(a => a.to)).size,
        fixed: size.fixed,
        change: size.change,
        way: size.way,
        handling: size.labor + size.rent,
        labor: size.labor,
        rent: size.rent,
        stock: at.units,
        stockCost: at.cost,
      };
      if (open) plan.open.push(s.id);
    }
    for (const s of D.sources) {
      const units = sum(
        lanes.filter(a => a.from === s.id && a.kind !== 'out'),
        a => a.qty,
      );
      plan.sources[s.id] = { units, used: units > tiny, fixed: s.u >= 0 && x[s.u] > 0.5 ? s.fixed : 0 };
    }
    const lateness = new Set(D.late);
    for (const j of D.customers) {
      const mine = last.filter(a => a.to === j);
      const got = sum(mine, a => a.qty);
      const from = {};
      for (const a of mine) from[a.from] = (from[a.from] || 0) + a.qty;
      plan.customers[j] = {
        demand: sum(products, k => demand[key(j, k)] || 0),
        served: got,
        from: Object.entries(from)
          .sort((a, b) => b[1] - a[1])
          .map(([id]) => id),
        days: got ? sum(mine, a => a.qty * a.days) / got : null,
        km: got ? sum(mine, a => a.qty * a.km) / got : null,
        late: lateness.has(j),
      };
    }

    const running = sites.filter(s => plan.sites[s.id].open);
    const down = sites.filter(s => s.offline && s.existing); // still costs money while it is down
    plan.terms = [
      ['Warehouse costs', sum([...running, ...down], s => plan.sites[s.id].fixed)],
      // staying open is the reference for a site that runs today: closing it costs, keeping it does not
      [
        'Opening and closing',
        sum(
          sites.filter(s => !s.offline),
          s => {
            const stay = s.existing ? Math.min(...s.sizes.map(o => o.change)) : 0;
            return plan.sites[s.id].open ? plan.sites[s.id].change - stay : -stay;
          },
        ),
      ],
      ['Handling', sum(running, s => plan.sites[s.id].units * plan.sites[s.id].labor)],
      ['Contract space', sum(running, s => plan.sites[s.id].units * plan.sites[s.id].rent)],
      ['Freight in', sum(into, a => a.qty * a.freight)],
      ['Freight out', sum(last, a => a.qty * a.freight)],
      ['Stock on hand', stockCost],
      ['Stock in transit', sum(lanes, a => a.qty * a.transit)],
      ['Duties and border fees', sum(lanes, a => a.qty * a.duty)],
      ['Paying more than the cheapest source', sum(lanes, a => a.qty * a.premium)],
      ['Source commitments', sum(Object.values(plan.sources), s => s.fixed)],
      ['Lost sales', plan.unmet * goals.lostSale],
    ].map(([label, cost]) => ({ label, cost }));
    plan.cost = sum(plan.terms, t => t.cost);
    const got = Math.max(1e-9, plan.served);
    plan.days = sum(last, a => a.qty * a.days) / got;
    plan.km = sum(last, a => a.qty * a.km) / got;
    plan.fast = total
      ? sum(
          last.filter(a => a.days <= goals.fastDays + 1e-9),
          a => a.qty,
        ) / total
      : 0;
    plan.direct =
      sum(
        last.filter(a => a.kind === 'direct'),
        a => a.qty,
      ) / got;
    plan.co2 = sum(lanes, a => a.qty * a.co2) / 1000;
    plan.stock = sum(Object.values(plan.sites), s => s.stock);
    plan.topShare = Math.max(0, ...running.map(s => plan.sites[s.id].units / got));
    // the value being minimized, with the true safety stock in place of its tangent
    plan.steered = R.obj - linear + safety;
    return plan;
  }

  // what a plan is judged by: its cost, and what the goals for speed and carbon add to that
  function weight(plan, goals) {
    const short = Math.max(0, goals.fastShare / 100 - plan.fast) * plan.demand;
    return (
      plan.cost +
      goals.dayValue * plan.days * plan.served +
      goals.carbonPrice * plan.co2 +
      MISSED_TARGET * goals.lostSale * short +
      (leftOut(goals) - goals.lostSale) * plan.unmet
    );
  }

  // in plain words: why demand is left over, or why a goal is missed
  function explain(D, plan) {
    const { goals, products, demand, supply, sites, sources, customers } = D;
    const notes = [];
    const n = v => Math.round(v).toLocaleString('en-US');
    const usable = s => Math.max(...s.sizes.map(o => o.usable));
    if (plan.unmet) {
      const why = [];
      for (const k of products) {
        const want = sum(customers, j => demand[key(j, k)] || 0);
        const have = sum(sources, i => supply[key(i.id, k)] || 0);
        if (want > have * 1.000001) why.push(`${k} is short at the source: ${n(want)} wanted, ${n(have)} available`);
      }
      const load = sum(customers, j => sum(products, k => (demand[key(j, k)] || 0) * D.use(k)));
      const open = sites.filter(s => s.state !== 'closed');
      const room = sum(open, usable);
      const biggest = open.map(usable).sort((a, b) => b - a);
      const limit = goals.maxSites && !D.fixed ? sum(biggest.slice(0, goals.maxSites)) : room;
      if (load > room * 1.000001)
        why.push(`the available warehouses can handle ${n(room)} unit places and ${n(load)} are needed`);
      else if (load > limit * 1.000001)
        why.push(`${goals.maxSites} warehouse${goals.maxSites > 1 ? 's are' : ' is'} not enough room for this demand`);
      if (goals.maxShare < 100) {
        const count = goals.maxSites && !D.fixed ? Math.min(goals.maxSites, open.length) : open.length;
        if (count * goals.maxShare < 99.99)
          why.push(
            `no warehouse may carry more than ${goals.maxShare}% of demand, which needs at least ${Math.ceil(100 / goals.maxShare)} warehouses`,
          );
      }
      if (goals.maxCountry < 100) {
        const at = i => D.N[i].country || '';
        const most = {}; // what every foreign country can deliver, up to the limit
        for (const s of sources) {
          const have = sum(products, k => supply[key(s.id, k)] || 0);
          if (at(s.id) && at(s.id) !== D.home) most[at(s.id)] = (most[at(s.id)] || 0) + have;
        }
        const cap = (plan.demand * goals.maxCountry) / 100;
        if (Object.values(most).some(v => v > cap))
          why.push(
            `no foreign country may supply more than ${goals.maxCountry}%, and the other sources cannot make up for it`,
          );
      }
      const promised = customers.filter(j => plan.customers[j].late && plan.customers[j].demand > 0);
      if (promised.length)
        why.push(
          `nothing can reach ${promised.slice(0, 3).join(', ')}${promised.length > 3 ? ` and ${promised.length - 3} more` : ''} within the days promised`,
        );
      if (!why.length) {
        // a contract or a site can ask for more than there is to do
        const total = sum(products, k => sum(customers, j => demand[key(j, k)] || 0));
        const tied = sources.filter(s => s.least * sum(products, k => supply[key(s.id, k)] || 0) > total);
        const empty = open.filter(s => s.least > load);
        if (tied.length) why.push(`${tied[0].id} must sell you more than the ${n(total)} units wanted`);
        if (empty.length) why.push(`${empty[0].id} needs at least ${n(empty[0].least)} units to run`);
      }
      if (!why.length)
        why.push(
          goals.everyone
            ? 'no open lane leads there'
            : 'serving it would cost more than the lost sale, or no open lane leads there',
        );
      const share = ((100 * plan.unmet) / plan.demand).toFixed(1);
      notes.push({ level: 'bad', text: `${n(plan.unmet)} units (${share}%) are not delivered: ${why.join('; ')}.` });
    }
    const split = goals.single && !D.month ? customers.filter(j => sitesOf(plan, j).length > 1) : [];
    if (split.length)
      notes.push({
        level: 'warn',
        text: `Time ran out before every customer had a single warehouse: ${split.length} still get theirs from two or more.`,
      });
    if (goals.fastShare > 0 && plan.fast * 100 < goals.fastShare - 0.05)
      notes.push({
        level: 'warn',
        text: `${(100 * plan.fast).toFixed(0)}% of demand can arrive within ${goals.fastDays} day${+goals.fastDays === 1 ? '' : 's'}, short of the ${goals.fastShare}% target. A warehouse closer to the customers outside the limit would help.`,
      });
    return notes;
  }

  // what is missing before a network can be solved at all
  function missing(scenario) {
    const has = t => scenario.net.nodes.some(n => n.type === t);
    const need = [];
    if (!has('S')) need.push('a source');
    if (!has('W') && !(scenario.goals && scenario.goals.direct >= 100)) need.push('a warehouse');
    if (!has('C')) need.push('a customer');
    return need;
  }

  function solve(scenario, opt = {}) {
    const need = missing(scenario);
    if (need.length) return { status: 'empty', need };
    const D = prepare(scenario, opt);
    const planned = opt.fixed && opt.fixed.sharing; // a saved plan knows its rounds
    if (D.goals.stops > 1 && !planned) return withRounds(scenario, opt, D);
    let plan = optimize(D, opt);
    if (opt.sure && plan.lanes && D.stock.on && !D.fixed) plan = oneMoreOrLess(scenario, opt, D, plan);
    delete plan.redo;
    return plan;
  }
  // Safety stock enters the search as an estimate around the plan found so far. A plan with one site fewer or more that
  // differs in several places at once can hide behind that, so those are looked at too.
  function oneMoreOrLess(scenario, opt, D, first) {
    const started = Date.now();
    const limit = opt.timeLimit ?? 10000;
    const left = () => limit - first.time - (Date.now() - started);
    const { goals, sites } = D;
    const low = Math.max(1, goals.minSites, sites.filter(s => s.state === 'open').length);
    const high = Math.min(goals.maxSites || Infinity, sites.filter(s => s.state !== 'closed').length);
    let best = first;
    for (const step of [-1, 1]) {
      const from = best;
      for (let n = best.open.length + step; n >= low && n <= high && left() > limit / 2; n += step) {
        const s = { ...scenario, goals: { ...scenario.goals, minSites: n, maxSites: n } };
        const p = optimize(prepare(s, opt), { ...opt, onDraft: null, timeLimit: left() / 2, rounds: 1 });
        if (!p.lanes || p.steered > best.steered * (1 - 1e-5)) break;
        best = p;
      }
      if (best !== from) break;
    }
    if (best !== first) {
      const n = best.open.length;
      const s = { ...scenario, goals: { ...scenario.goals, minSites: n, maxSites: n } };
      const p = optimize(prepare(s, opt), { ...opt, onDraft: null, timeLimit: Math.max(500, left()) });
      if (p.lanes && p.steered < best.steered) best = p;
      best.notes = explain(D, best);
    }
    best.time = first.time + Date.now() - started;
    return best;
  }
  // Which customers can share a truck depends on who serves them, and who should serve them on what sharing saves. So
  // the two take turns: plan, build the rounds of that plan, and plan again with what they really cost.
  function withRounds(scenario, opt, D) {
    const started = Date.now();
    const limit = opt.timeLimit ?? 10000;
    const spent = () => Date.now() - started;
    let told = false;
    // all turns share the time of one plan, and the first one gets most of it
    const inTime = share => ({ ...opt, onDraft: null, timeLimit: Math.max(200, limit * share - spent()) });
    const pairs = plan => new Set(plan.lanes.filter(l => l.kind === 'out').map(l => key(l.from, l.to)));
    const settle = (s, D, sharing) => {
      let plan = optimize(sharing ? prepare(s, { ...opt, sharing }) : D, inTime(sharing ? 1 : 0.8));
      let best = null;
      for (let turn = 0; plan.lanes; turn++) {
        const sharing = TRUCKS.table(D, plan);
        const real = plan.redo(sharing); // the same plan at the cost of its own rounds
        real.sharing = sharing;
        real.nodes = plan.nodes;
        if (best && real.steered > best.steered * (1 - 1e-6)) break;
        best = real;
        if (opt.onDraft && !told && spent() > PATIENCE) {
          told = true;
          opt.onDraft({ ...best, status: 'feasible', time: spent() });
        }
        if (turn === 3 || spent() > limit * 0.8) break;
        const next = optimize(prepare(s, { ...opt, sharing }), inTime(1));
        if (!next.lanes) break;
        const [a, b] = [pairs(plan), pairs(next)];
        if (a.size === b.size && [...a].every(p => b.has(p))) break;
        plan = next;
      }
      return best || plan;
    };
    let best = settle(scenario, D);
    // sharing pulls customers together, so a plan with one site fewer or more can come out ahead
    if (best.lanes && !D.fixed) {
      const { goals, sites } = D;
      const low = Math.max(1, goals.minSites, sites.filter(s => s.state === 'open').length);
      const high = Math.min(goals.maxSites || Infinity, sites.filter(s => s.state !== 'closed').length);
      for (const step of [-1, 1]) {
        let better = false;
        for (let n = best.open.length + step; n >= low && n <= high; n += step) {
          if (spent() > limit / 2) break;
          const s = { ...scenario, goals: { ...scenario.goals, minSites: n, maxSites: n } };
          const p = settle(s, prepare(s, opt), best.sharing);
          if (!p.lanes || p.steered > best.steered * (1 - 1e-6)) break;
          [best, better] = [p, true];
        }
        if (better) break;
      }
      // and the best sites without sharing may be the best with it as well
      const alone = { ...scenario, goals: { ...scenario.goals, stops: 1 } };
      const known = opt.from || (opt.sure && solve(alone, { ...inTime(1), timeLimit: limit / 4 }).open);
      if (known && known.join() !== best.open.join()) {
        const states = sites.map(f => [f.id, known.includes(f.id) ? 'open' : 'closed']);
        const s = { ...scenario, sites: Object.fromEntries(states) };
        const p = settle(s, prepare(s, opt), best.sharing);
        if (p.lanes && p.unmet <= best.unmet + 1e-6 && p.steered < best.steered * (1 - 1e-6)) {
          best = p;
          best.notes = explain(D, best);
        }
      }
    }
    delete best.redo;
    best.time = spent();
    return best;
  }
  // what a later run has to keep from a plan: its sites, their sizes and the sources it signed up
  const keep = (plan, sourcesToo = true) => ({
    sites: Object.fromEntries(plan.open.map(id => [id, plan.sites[id].size])),
    sources: sourcesToo ? Object.keys(plan.sources).filter(i => plan.sources[i].used || plan.sources[i].fixed) : null,
    ...(plan.sharing && { sharing: plan.sharing }),
  });

  // the yearly problem as an LP file, for checking the answer with any desktop solver
  function lp(scenario, opt = {}) {
    const D = prepare(scenario, opt);
    const { P } = build(D, firstGuess(D), new Set(D.goals.single ? D.customers : []));
    const num = v => String(+v.toPrecision(12));
    const x = j => 'x' + j;
    const terms = (idx, val) =>
      idx.map((j, i) => `${val[i] < 0 ? '-' : '+'} ${num(Math.abs(val[i]))} ${x(j)}`).join(' ');
    const all = [...Array(P.n).keys()];
    return [
      '\\ ' + P.names.map((name, j) => `${x(j)} = ${typeof name === 'function' ? name() : name}`).join('\n\\ '),
      'Minimize',
      ' obj: ' + terms(all, P.c),
      'Subject To',
      ...P.rows.map((r, i) => ` c${i}: ${terms(r.idx, r.val)} ${r.sense === '=' ? '=' : r.sense + '='} ${num(r.rhs)}`),
      'Bounds',
      ...all.map(j => ` ${num(P.lb[j])} <= ${x(j)}${isFinite(P.ub[j]) ? ' <= ' + num(P.ub[j]) : ''}`),
      'Generals',
      ' ' +
        all
          .filter(j => P.int[j])
          .map(x)
          .join(' '),
      'End',
      '',
    ].join('\n');
  }

  // today's network does not follow the rules and goals that were set for a new one
  const AS_IT_IS = {
    spare: 0,
    maxShare: 100,
    maxCountry: 100,
    sizes: 0,
    automate: 0,
    rent: 0,
    direct: 0,
    fastShare: 0,
    dayValue: 0,
    carbonPrice: 0,
  };
  // what "do nothing" costs under the same conditions: the sites that run today, at the size they have. If the data
  // says who serves whom today, those lanes are kept too.
  function today(scenario) {
    const ids = scenario.net.facilities.filter(f => +f.existing).map(f => f.id);
    if (!ids.length) return null;
    const now = {};
    for (const c of scenario.net.current || []) (now[c.customer] ||= new Set()).add(c.site);
    const elsewhere = Object.entries(now).flatMap(([j, from]) =>
      scenario.net.nodes.filter(n => n.type !== 'C' && !from.has(n.id)).map(n => key(n.id, j)),
    );
    const goals = { ...scenario.goals, ...AS_IT_IS };
    return solve({ ...scenario, goals, blocked: [...(scenario.blocked || []), ...elsewhere] }, { fixed: ids });
  }
  // what the tariffs in effect cost with the flows of this plan, whether or not it was made for them
  function tariffBill(scenario, plan) {
    const C = conditions(scenario);
    const worth = Object.fromEntries(scenario.net.products.map(p => [p.id, +p.value || 0]));
    const bill = { cost: 0, units: 0 };
    for (const l of plan.lanes) {
      const points = C.duty(C.N[l.from].country, C.N[l.to].country);
      if (!points) continue;
      bill.cost += l.qty * worth[l.product] * points;
      bill.units += l.qty;
    }
    return bill;
  }
  function year(scenario, plan, each) {
    const fixed = Array.isArray(plan) ? plan : keep(plan);
    const months = [];
    for (let month = 1; month <= 12; month++) {
      const p = solve(scenario, { fixed, month });
      months.push(p);
      if (each) each(p, month);
    }
    return months;
  }
  function curve(scenario, each) {
    const states = scenario.net.facilities.map(f => stateOf(scenario, f));
    const low = Math.max(1, states.filter(s => s === 'open').length);
    const high = states.filter(s => s !== 'closed').length;
    const points = [];
    // nine numbers, and more as long as the cost still falls
    const rises = () => points.length > 2 && points.at(-1).cost > points.at(-2).cost && points.at(-2).cost > points.at(-3).cost; // prettier-ignore
    for (let n = low; n <= high && (n <= low + 8 || !rises()); n++) {
      const goals = { ...scenario.goals, maxSites: n, minSites: n };
      const p = solve({ ...scenario, goals }, { timeLimit: 4000, rounds: 1 });
      if (!p.lanes) continue;
      const point = { n: p.open.length, cost: p.cost, days: p.days, unmet: p.unmet, open: p.open, keep: keep(p) };
      points.push(point);
      if (each) each(point);
    }
    return points;
  }

  return {
    GOALS,
    AS_IT_IS,
    SEASON,
    WEEKS,
    solve,
    today,
    tariffBill,
    year,
    curve,
    keep,
    weight,
    lp,
    straight,
    allYear,
    missing,
    prepare,
    sizesOf,
    offerName,
    stateOf,
    normalQuantile,
    within,
    articlesIn,
    homeOf,
    zonesOf,
    zonePrice,
  };
})();
if (typeof module !== 'undefined') module.exports = MODEL;
