// The way from a plan to real prices: a workbook that asks warehouse providers and carriers for quotes, and reading back
// what they filled in. Warehouse quotes become offers, freight quotes become agreed rates on their lanes.
const QUOTES = (() => {
  const FAR = typeof DISTANCE !== 'undefined' ? DISTANCE : require('./distance.js');
  const T = typeof TEMPLATE !== 'undefined' ? TEMPLATE : require('./template.js');
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const CHECK = typeof UPLOAD_CHECK !== 'undefined' ? UPLOAD_CHECK : require('./validate.js');
  const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);
  const letter = i => String.fromCharCode(65 + i);
  const round = (v, digits = 0) => +v.toFixed(digits);
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']; // prettier-ignore

  /* ---------------- what the plan ships on every lane, by the way it travels ---------------- */
  function lanes({ net, plan, goals }) {
    const G = { ...M.GOALS, ...goals };
    const N = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const space = Object.fromEntries(net.products.map(p => [p.id, +p.capacity_use || 1]));
    const rows = new Map();
    for (const l of plan.lanes) {
      const at = [l.from, l.to, l.mode].join('|');
      if (!rows.has(at)) rows.set(at, { from: l.from, to: l.to, mode: l.mode, km: l.km, units: 0, space: 0, cost: 0 });
      const r = rows.get(at);
      r.units += l.qty;
      r.space += l.qty * space[l.product];
      r.cost += l.qty * l.freight;
      if (l.stops) r.shared = true;
    }
    for (const r of rows.values()) {
      const mode = net.modes.find(m => m.id === r.mode) || {};
      const to = N[r.to];
      // a customer gets a delivery on so many days a week, however small, and each of those is a load of its own
      const drops = to.type === 'C' ? M.WEEKS * (+to.orders_per_week || G.deliveries) : 0;
      if (+mode.vehicle_units && !r.shared) r.loads = Math.max(r.space / (mode.vehicle_units * (G.fill / 100)), drops);
    }
    return [...rows.values()].filter(r => r.units >= 0.5).sort((a, b) => b.cost - a.cost);
  }

  /* ---------------- the workbook ---------------- */
  // sites: the places to ask for; months: the plan month by month, if it is known; where: says in words where a site is
  function sheets({ net, plan, goals, months, sites, unit = 'units', lead = 6, where = id => id }) {
    const G = { ...M.GOALS, ...goals };
    const N = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const one = unit.replace(/s$/, '');
    const all = lanes({ net, plan, goals });
    const ask = sites.filter(id => plan.sites[id] && N[id]);
    const head = (...list) => list.map(v => ({ v, s: 'head' }));
    const text = (v, s) => ({ v, ...(s && { s }) });
    const blank = (s = 'input') => ({ v: '', s });

    const intro = [
      [text('Request for quotes', 'title')],
      [text('Fill in the yellow cells on the sheets that concern you and send the file back.')],
      [],
      [text('From', 'bold'), blank()],
      [text('Answer to', 'bold'), blank()],
      [text('Please answer by', 'bold'), blank()],
      [
        text('Start of the work', 'bold'),
        text(`about ${lead} ${lead === 1 ? 'month' : 'months'} after signing`, 'input'),
      ],
      [],
      ...(ask.length
        ? [
            head('For warehouse providers', ''),
            [text('Sheet “Space”'), text('What we need in each place: volume, stock, trucks and deliveries')],
            [text('Sheet “Offers”'), text('Your prices, one row for each place. Add rows for alternatives')],
            [
              text('price', 'note'),
              text(
                `All you charge for one ${one} ($): receiving, storing it for about ${Math.max(1, Math.round((365 * plan.stock) / Math.max(1, plan.served)))} days, picking and loading`,
                'note',
              ),
            ],
            [text('yearly fee', 'note'), text('What you charge a year whatever the volume is ($)', 'note')],
            [text('start up', 'note'), text('What you charge once to start: systems, racks, training ($)', 'note')],
            [text('max units', 'note'), text(`The most ${unit} you can handle there in a year`, 'note')],
            [],
          ]
        : []),
      head('For carriers', ''),
      [text('Sheet “Rates”'), text('The lanes with their yearly volume, the most expensive ones first')],
      [
        text('price', 'note'),
        text('For one truck where the row says so, otherwise for one ' + one + ', fuel included ($)', 'note'),
      ],
      [text('days', 'note'), text('From pick-up to delivery', 'note')],
      [],
      [text('The volumes are the yearly plan of a network study. They are an estimate, not a commitment.', 'note')],
    ];

    const out = [{ name: 'Read me', grid: intro, widths: [26, 96] }];
    if (ask.length) {
      const into = id => all.filter(l => l.to === id);
      const from = id => all.filter(l => l.from === id);
      const week = loads => (loads ? round(loads / M.WEEKS, loads < 520 ? 1 : 0) : '');
      const busy = id => {
        const year = plan.sites[id].units / 12;
        const list = months
          ? months.map(m => (m.sites && m.sites[id] ? m.sites[id].units : 0))
          : (net.season || M.SEASON).map(v => year * (1 + (v - 1) * G.season));
        const most = Math.max(...list, 0);
        return most > 0 ? { units: most, name: MONTHS[list.indexOf(most)] } : null;
      };
      const swing = id => (busy(id) ? (busy(id).units * 12) / Math.max(1, plan.sites[id].units) : 1.2);
      const facts = [
        ['Where', where],
        [`${unit} a year`, id => round(plan.sites[id].units)],
        ['Busiest month', id => (busy(id) ? busy(id).name : '')],
        [`${unit} in the busiest month`, id => (busy(id) ? round(busy(id).units) : '')],
        [`${unit} in stock, on average`, id => round(plan.sites[id].stock)],
        [`${unit} in stock, at the peak`, id => round(plan.sites[id].stock * Math.max(1, swing(id)))],
        ['Products', id => [...new Set(plan.lanes.filter(l => l.from === id).map(l => l.product))].join(', ')],
        ['Comes from', id => [...new Set(into(id).map(l => l.from))].join(', ')],
        ['Trucks and trains in, a week', id => week(sum(into(id), l => l.loads || 0))],
        ['Customers served', id => new Set(from(id).map(l => l.to)).size],
        ['Deliveries out, a week', id => round(sum([...new Set(from(id).map(l => l.to))], c => +N[c].orders_per_week || G.deliveries))], // prettier-ignore
        [`${unit} in a typical delivery`, id => {
          const drops = M.WEEKS * sum([...new Set(from(id).map(l => l.to))], c => +N[c].orders_per_week || G.deliveries);
          return drops ? round(plan.sites[id].units / drops, 1) : '';
        }], // prettier-ignore
      ];
      out.push({
        name: 'Space',
        freeze: 1,
        widths: [34, ...ask.map(() => 30)],
        grid: [
          head('What we need', ...ask),
          ...facts.map(([name, f]) => [
            text(name, 'bold'),
            ...ask.map(id => ({ v: f(id), s: typeof f(id) === 'number' ? 'count' : 'wrap' })),
          ]),
        ],
      });
      out.push({
        name: 'Offers',
        freeze: 1,
        widths: [28, 24, 16, 16, 16, 16],
        grid: [
          head('site', 'provider', 'price', 'yearly fee', 'start up', 'max units'),
          ...ask.map(id => [text(id), blank(), blank('inputMoney'), blank('inputMoney'), blank('inputMoney'), blank()]),
        ],
      });
    }
    const far = FAR.of(net);
    const titles = ['from', 'to', 'mode', 'units a year', 'loads a year', far.unit, 'for one', 'units in it', 'price', 'days', 'carrier', 'cost per unit']; // prettier-ignore
    const col = name => letter(titles.indexOf(name));
    out.push({
      name: 'Rates',
      freeze: 1,
      widths: [26, 26, 12, 13, 13, 9, 11, 11, 13, 9, 22, 14],
      grid: [
        titles.map(v => ({ v, s: ['units a year', 'loads a year', far.unit, 'units in it', 'cost per unit'].includes(v) ? 'headRight' : 'head' })), // prettier-ignore
        ...all.slice(0, 500).map((l, i) => {
          const y = i + 2;
          const price = col('price') + y;
          return [
            text(l.from),
            text(l.to),
            text(l.mode),
            { v: round(l.units), s: 'count' },
            { v: l.loads ? Math.ceil(l.loads) : '', s: 'count' },
            { v: round(far.show.far(l.km)), s: 'count' },
            text(l.loads ? l.mode : one),
            { v: l.loads ? round(l.units / l.loads, 2) : 1 },
            blank('inputMoney'),
            blank(),
            blank(),
            { v: '', f: `IF(${price}="","",${price}/${col('units in it')}${y})`, s: 'cents' },
          ];
        }),
      ],
    });
    return out;
  }

  /* ---------------- what comes back ---------------- */
  const KINDS = ['offers', 'rates'];
  const FILLER = /^(read ?me|space)$/i; // the sheets of the request that nobody fills in
  // only quotes, so they belong to the network on screen
  const only = tables => {
    const names = Object.keys(tables || {}).filter(k => !FILLER.test(k.trim()));
    return names.length > 0 && names.every(k => KINDS.includes(k));
  };
  // -> { report, offers, rates }: what can be used, for places of this network
  function read(tables, net) {
    const R = CHECK.report('Quotes');
    const type = Object.fromEntries(net.nodes.map(n => [n.id, n.type]));
    const lower = Object.fromEntries(net.nodes.map(n => [n.id.toLowerCase(), n.id]));
    const modes = Object.fromEntries(net.modes.map(m => [m.id.toLowerCase(), m.id]));
    const real = id => (id in type ? id : lower[String(id || '').toLowerCase()]);
    const out = { report: R, offers: [], rates: [] };
    for (const kind of KINDS) {
      const table = tables[kind];
      if (!table) continue;
      const known = T.TABLES[kind].columns.map(c => [c[0], c[6] || []]);
      const names = known.flatMap(([k, more]) => [k, ...more]).map(CHECK.norm);
      const find = (...list) => table.headers.find(h => list.includes(CHECK.norm(h)));
      const price = find('price', 'their price');
      const per = find('units in it');
      const cost = find('cost per unit', 'rate', 'cost');
      const each = row => {
        if (kind === 'offers') return row;
        // a price for a whole truck is shared by what is on it
        const v = CHECK.num(price && row[price]);
        const on = CHECK.num(per && row[per]);
        return v > 0 ? { ...row, [cost || 'cost_per_unit']: v / (on > 0 ? on : 1) } : row;
      };
      const paid = kind === 'offers' ? find('price', 'rate', 'price per unit', 'unit price') : cost || price;
      const rows = table.rows
        .map(each)
        .filter(r => !CHECK.blank(r[paid === price && kind === 'rates' ? 'cost_per_unit' : paid]));
      if (!rows.length) {
        R.warn('empty', `${kind}: no prices are filled in, so nothing was taken from this table.`, '');
        continue;
      }
      const headers = [...new Set([...table.headers.filter(h => names.includes(CHECK.norm(h))), ...(kind === 'rates' && !cost ? ['cost_per_unit'] : [])])]; // prettier-ignore
      const list = T.rows(R, kind, { headers, rows });
      if (!R.ok) continue;
      const lost = new Set();
      for (const r of list)
        if (kind === 'offers') {
          const site = real(r.site);
          if (!site || type[site] !== 'W') lost.add(r.site);
          else out.offers.push({ site, name: r.provider || '', price: r.price, fee: r.fee || 0, once: r.one_off || 0, capacity: r.capacity || 0 }); // prettier-ignore
        } else {
          const [from, to] = [real(r.from), real(r.to)];
          const mode = r.mode && modes[r.mode.toLowerCase()];
          if (!from || !to) lost.add(from ? r.to : r.from);
          else if (r.mode && !mode) lost.add(r.mode);
          else out.rates.push({ from, to, ...(mode && { mode }), cost_per_unit: r.cost_per_unit, ...(r.days > 0 && { days: r.days }), ...(r.carrier && { carrier: r.carrier }) }); // prettier-ignore
        }
      if (lost.size) {
        const some = [...lost].slice(0, 4).map(x => `“${x}”`).join(', '); // prettier-ignore
        R.warn('unknown', `${kind}: ${some}${lost.size > 4 ? ` and ${lost.size - 4} more` : ''} ${lost.size === 1 ? 'is not in this network, so its' : 'are not in this network, so their'} rows were left out.`, 'Write the names as on the map.'); // prettier-ignore
      }
    }
    if (R.ok && !out.offers.length && !out.rates.length)
      R.error(
        'empty',
        'There is no price in this file.',
        'Fill in the yellow cells of “Offers” or “Rates” and drop the file again.',
      );
    return out;
  }
  // The network with the quotes in it. A new quote takes the place of an older one from the same provider for the same
  // site; on a lane the cheapest rate counts.
  function add(net, { offers, rates }) {
    const who = o => `${o.site}|${o.name || ''}`;
    const lane = r => [r.from, r.to, r.mode || ''].join('|');
    const byWho = new Map([...(net.offers || []), ...offers].map(o => [who(o), o]));
    const byLane = new Map((net.rates || []).map(r => [lane(r), r]));
    let used = 0;
    for (const r of rates) {
      const old = byLane.get(lane(r));
      if (old && +old.cost_per_unit <= r.cost_per_unit) continue;
      byLane.set(lane(r), r);
      used++;
    }
    return { offers: [...byWho.values()], rates: [...byLane.values()], used };
  }

  return { sheets, lanes, only, read, add };
})();
if (typeof module !== 'undefined') module.exports = QUOTES;
