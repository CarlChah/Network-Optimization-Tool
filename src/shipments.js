// A year of shipments, as any transport or order system exports it, turned into the tables this tool works with: who is
// supplied, from where, how much, how often, in which months, and what the freight cost. One row per shipment; the
// columns are recognized by their names. Everything the file cannot say is a stated assumption.
const SHIPMENTS = (() => {
  const CHECK = typeof UPLOAD_CHECK !== 'undefined' ? UPLOAD_CHECK : require('./validate.js');
  const METROS = typeof CITIES !== 'undefined' ? CITIES : require('./cities.js');
  const WHERE = typeof PLACES !== 'undefined' ? PLACES : require('./places.js');
  const HERE = typeof LOCAL !== 'undefined' ? LOCAL : require('./local.js');
  const { norm, num, blank } = CHECK;
  const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);
  const DAY = 864e5;
  // “ShipToCity” reads as “ship to city”
  const words = h => norm(String(h ?? '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')); // prettier-ignore

  /* ---------------- the columns ---------------- */
  const STAND_IN = 'Supply at '; // a source next to every site of today, until the real ones are given
  // [name, required, what it is, example, what happens without it]
  const FIELDS = {
    date: ['date', 0, 'Day it was shipped', '2026-03-14', 'The file is taken for one full year'],
    from: ['origin', 1, 'Warehouse it left from: its name', 'Chicago DC', 'Its city is used'],
    fromCity: ['origin city', 0, 'City of that warehouse', 'Chicago', 'Read from its name or ZIP code'],
    fromState: ['origin state', 0, 'State or province', 'IL', ''],
    fromZip: ['origin zip', 0, 'ZIP or postal code', '60608', ''],
    fromCountry: ['origin country', 0, 'Country', 'US', 'Read from the state, otherwise US'],
    to: ['destination', 0, 'Customer or address in one line', 'Dallas, TX 75201', 'City, state and ZIP are used'],
    city: ['destination city', 1, 'Where it went: a city…', 'Dallas', ''],
    state: ['destination state', 0, 'State or province', 'TX', 'The largest city of that name'],
    zip: ['destination zip', 1, '…or a ZIP or postal code', '75201', ''],
    country: ['destination country', 0, 'Country', 'US', 'Read from the state, otherwise US'],
    units: ['pallets', 1, 'How much: pallets, cartons, units…', '6', ''],
    weight: ['weight lb', 1, '…or its weight, in lb or kg', '7200', ''],
    cost: ['freight cost', 0, 'What the carrier charged ($)', '412.50', 'Typical freight rates'],
  };
  const PLACE = {
    City: /\b(city|town)\b/,
    State: /\b(state|st|province|prov|region|rg)\b/,
    Zip: /\b(zip|zipcode|postal|postcode|post code|zip3|zip5|plz)\b/,
    Country: /\b(country|ctry|cty|nation)\b/,
  };
  const LEAVES = /\b(orig|origin|from|shipper|pickup|pick up|sender|collection|loading|ship point|shipping point|departure)\b/; // prettier-ignore
  const HOUSE = /\b(warehouse|whse|whs|wh|dc|plant|depot|branch)\b/;
  const GOAL = /\b(dest|destination|to|ship to|shipto|consignee|cnee|receiver|recipient|customer|cust|delivery|deliver|drop|arrival|sold to)\b/; // prettier-ignore
  // a warehouse is where it left from, unless the header says otherwise, as “destination DC” does
  const ORIGIN = {
    test: n =>
      (LEAVES.test(n) && !/\bship to\b/.test(n)) ||
      (HOUSE.test(n) && !/\b(dest|destination|to|consignee|cnee|receiver|receiving|recipient|customer|cust)\b/.test(n)),
  };
  const NOT = /\b(id|number|no|num|nbr|code|type|class|phone|email|contact|ref|reference|currency|status|name 2|address 2|terms)\b/; // prettier-ignore
  // the best header for a quantity: earlier patterns win
  const UNITS = [
    [/\b(pallets?|plts?|skids?|pallet spaces)\b/, 'pallets', 26],
    [/\b(handling units?|hu)\b/, 'pallets', 26],
    [/\b(cartons?|ctns?|cases?|boxes)\b/, 'cases', 1200],
    [/\b(parcels?|packages?|pkgs?)\b/, 'parcels', 1500],
    [/\b(tonnes?|tons?|mt)\b/, 'tonnes', 20],
    [/\b(units?|qty|quantity|pieces|pcs|pieces count|volume|eaches)\b/, 'units', 1200],
    [/\borders?\b/, 'orders', 1500],
  ];
  const WEIGHT = /\b(weight|wt|wgt|lbs?|kgs?|kilos?|pounds)\b/;
  const COST = [
    /\btotal\b.*\b(freight|frt|charges?|cost|amount|amt|paid|spend)\b/,
    /\b(net|invoiced?|billed?|paid)\b.*\b(charges?|cost|amount|amt|freight|frt)\b/,
    /\b(freight|frt|shipping|carrier|transport|linehaul)\b.*\b(charges?|cost|amount|amt|spend|bill|paid)\b/,
    /^(charges?|cost|amount|amt|spend|freight|frt|total|price|rate)( usd| dollars| gbp| eur| cad)?$/,
    /\b(charges?|cost|spend)\b/,
  ];
  const DATE = [
    /\b(ship|shipped|shipment|pickup|pick up|dispatch|despatch|actual ship)\b.*\b(date|on|dt|day)\b/,
    /^date$/,
    /\b(order|invoice|delivery|delivered|bill)\b.*\b(date|on|dt|day)\b/,
    /\bdate\b/,
    /^(day|week|month|period)$/,
  ];

  // the header of a table that was read; a name that appears twice is kept as “City” and “City #2”
  function titles(headers) {
    const seen = Object.create(null); // a heading can be any word
    return (headers || []).map(h => {
      const s = String(h ?? '').trim();
      if (!s) return '';
      seen[s] = (seen[s] || 0) + 1;
      return seen[s] > 1 ? `${s} #${seen[s]}` : s;
    });
  }
  // which header holds which field
  function match(headers) {
    const list = titles(headers)
      .filter(Boolean)
      .map(h => ({ h, n: words(h.replace(/ #\d+$/, '')), copy: / #\d+$/.test(h) }));
    const map = {};
    const used = new Set();
    const take = (field, x) => {
      if (!x || map[field]) return;
      map[field] = x.h;
      used.add(x.h);
    };
    const free = test => list.find(x => !used.has(x.h) && test(x));
    for (const [part, test] of Object.entries(PLACE)) {
      const is = x => test.test(x.n) && !/\b(date|cost|charge|weight)\b/.test(x.n);
      const isFrom = x => is(x) && ORIGIN.test(x.n);
      take('from' + part, free(isFrom));
      const goal = part.toLowerCase();
      take(
        goal,
        free(x => is(x) && GOAL.test(x.n) && !isFrom(x)),
      );
      // “City … City”: the first is where it left, the second where it went
      const bare = list.filter(x => !used.has(x.h) && is(x) && !ORIGIN.test(x.n) && !GOAL.test(x.n));
      if (bare.length > 1 && !map['from' + part]) take('from' + part, bare[0]);
      take(goal, bare[bare.length > 1 && map['from' + part] === bare[0].h ? 1 : 0]);
    }
    for (const test of DATE) take('date', free(x => test.test(x.n) && !/\b(due|requested|promised|appointment)\b/.test(x.n))); // prettier-ignore
    for (const [test] of UNITS)
      take(
        'units',
        free(
          x => test.test(x.n) && !NOT.test(x.n) && !WEIGHT.test(x.n) && !/\b(cost|price|per|charge|value)\b/.test(x.n),
        ),
      );
    take(
      'weight',
      free(x => WEIGHT.test(x.n) && !/\b(cost|per|charge|cube)\b/.test(x.n)),
    );
    for (const test of COST)
      take(
        'cost',
        free(x => test.test(x.n) && !NOT.test(x.n) && !/\b(per|fuel|surcharge|accessorial|unit)\b/.test(x.n)),
      );
    const plainName = x => !NOT.test(x.n) && !DATE.some(t => t.test(x.n));
    take(
      'from',
      free(x => ORIGIN.test(x.n) && plainName(x)),
    );
    take(
      'from',
      free(x => /\b(warehouse|whse|whs|wh|dc|plant|site)\b/.test(x.n) && /\b(id|code|no|num|number)\b/.test(x.n)),
    );
    take(
      'to',
      free(x => GOAL.test(x.n) && plainName(x)),
    );
    return map;
  }
  const placed = map => !!(map.city || map.zip || map.to);
  // is this table a list of shipments, and not one of the tables of the workbook?
  function looks(headers) {
    const has = new Set((headers || []).map(norm));
    if (['demand', 'capacity', 'current site', 'runs today', 'supply'].some(h => has.has(h))) return false;
    const map = match(headers);
    const leaves = map.from || map.fromCity || map.fromZip;
    return placed(map) && !!(map.units || map.weight) && !!(map.date || map.cost) && !!(leaves || map.date);
  }

  /* ---------------- values ---------------- */
  // the order of day and month is told by the values: one above 12 can only be a day
  function dates(values) {
    const parts = values.map(v => /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(String(v ?? '').trim()));
    const dayFirst =
      parts.some(p => p && +p[1] > 12) || (values.some(v => /^\d{1,2}\.\d{1,2}\./.test(v)) && !parts.some(p => p && +p[2] > 12)); // prettier-ignore
    return v => {
      if (blank(v)) return NaN;
      if (v instanceof Date) return v.getTime();
      const s = String(v).trim();
      const n = Number(s);
      if (n > 20000 && n < 80000) return Math.round((n - 25569) * DAY); // how a spreadsheet stores a day
      const flat = /^(20\d\d)(\d\d)(\d\d)$/.exec(s);
      if (flat) return Date.UTC(+flat[1], flat[2] - 1, +flat[3]);
      const iso = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?/.exec(s);
      if (iso) return Date.UTC(+iso[1], iso[2] - 1, +(iso[3] || 1));
      const p = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})/.exec(s);
      if (p) {
        const [d, m] = dayFirst ? [+p[1], +p[2]] : [+p[2], +p[1]];
        return m > 12 || d > 31 ? NaN : Date.UTC(+p[3] < 100 ? 2000 + +p[3] : +p[3], m - 1, d);
      }
      return Date.parse(s + ' UTC');
    };
  }
  const km = (a, b) => {
    const x = (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180);
    return 111.2 * Math.hypot(a.lat - b.lat, x);
  };
  const tidy = s =>
    String(s ?? '')
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .trim();
  const proper = s => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, c => c.toUpperCase()) : s);

  // the name of a warehouse: “RENO DC” is easier to read as “Reno DC”, but “ATL1” is a code
  const named = s =>
    s === s.toUpperCase()
      ? s.replace(/[\p{L}\d]+/gu, w => (/\d/.test(w) || w.length < 4 ? w : w[0] + w.slice(1).toLowerCase()))
      : s;

  // Delivery points that lie close together become one market, until no more than "most" are left. The two that add the
  // least distance when they are joined go first, so large ones stay by themselves and small ones find a neighbor.
  function group(points, most) {
    const list = points.map(p => ({ ...p, parts: [p] }));
    list.sort((a, b) => b.units - a.units);
    // a very long tail first goes to the nearest of the large ones
    for (const p of list.splice(1500)) {
      const mates = list.filter(q => q.nation === p.nation);
      const q = (mates.length ? mates : list).reduce((a, b) => (km(b, p) < km(a, p) ? b : a));
      q.parts.push(p);
    }
    const settle = c => {
      c.units = sum(c.parts, p => p.units);
      for (const k of ['lat', 'lon']) c[k] = sum(c.parts, p => p[k] * p.units) / c.units;
    };
    list.forEach(settle);
    const cost = (a, b) => (a.nation === b.nation ? ((a.units * b.units) / (a.units + b.units)) * km(a, b) ** 2 : Infinity); // prettier-ignore
    const closest = a => {
      a.mate = null;
      a.gap = Infinity;
      for (const b of list) {
        if (b === a) continue;
        const c = cost(a, b);
        if (c < a.gap) [a.mate, a.gap] = [b, c];
      }
    };
    list.forEach(closest);
    while (list.length > Math.max(1, most)) {
      const a = list.reduce((x, y) => (y.gap < x.gap ? y : x));
      const b = a.mate;
      if (!b) break; // nothing left that may be joined
      a.parts.push(...b.parts);
      settle(a);
      list.splice(list.indexOf(b), 1);
      closest(a);
      for (const c of list)
        if (c !== a) {
          if (c.mate === a || c.mate === b) closest(c);
          else if (cost(c, a) < c.gap) [c.mate, c.gap] = [a, cost(c, a)];
        }
    }
    return list;
  }

  // Places worth a look for a new warehouse: the cities that would shorten the way to all customers the most, one after
  // the other, next to the sites that run today. In the US each stands for the cheapest large warehouse market within an
  // hour or two: goods for New York are not stored in Brooklyn.
  function candidates(markets, today, count) {
    const nations = new Set(markets.map(m => m.nation));
    const nation = c => (c.country === 'EU' ? (WHERE.near(c.lat, c.lon) || {}).nation : c.country);
    const cities = METROS.filter(c => c.pop >= 0.4 && !today.some(s => km(s, c) < 90))
      .map(c => ({ ...c, country: nation(c) }))
      .filter(c => nations.has(c.country));
    const least = markets.map(m => Math.min(...today.map(s => km(s, m)), 5000));
    const out = [];
    while (out.length < count && cities.length) {
      const gain = c => sum(markets, (m, i) => m.units * Math.max(0, least[i] - km(c, m)));
      const best = cities.map(c => ({ c, gain: gain(c) })).sort((a, b) => b.gain - a.gain)[0];
      if (best.gain < sum(markets, (m, i) => m.units * least[i]) * 0.02) break;
      const cheaper = HERE.at(best.c)
        ? HERE.markets()
            .filter(m => m.size >= 75 && km(m, best.c) < 130 && !today.some(s => km(s, m) < 50))
            .sort((a, b) => a.rent + km(a, best.c) / 50 - (b.rent + km(b, best.c) / 50))[0]
        : null;
      out.push(cheaper ? { ...best.c, name: cheaper.name, lat: cheaper.lat, lon: cheaper.lon } : best.c);
      cities.splice(cities.indexOf(best.c), 1);
      markets.forEach((m, i) => (least[i] = Math.min(least[i], km(best.c, m))));
      for (let i = cities.length - 1; i >= 0; i--) if (km(cities[i], best.c) < 150) cities.splice(i, 1);
    }
    return out;
  }

  /* ---------------- shipments -> tables ---------------- */
  // options: map (field -> header, where the guess was corrected), from (cities, if the file does not say where
  //   shipments leave), inbound (places the goods come from), full (how full today's sites are, %), most (markets)
  // -> { report, map, unit, perVehicle, parcel, facts, assumed: [text], tables } with the tables of template.js
  // the rows as last read: an answer that changes nothing about them does not read a long file again
  const done = new WeakMap(); // table -> { key, good, lost }

  function read(
    table,
    { map: fixed = {}, from = '', where = {}, inbound = '', full = 85, most = 80, extra = 7, sites: known = [] } = {},
  ) {
    const R = CHECK.report('shipments');
    const map = { ...match(table.headers), ...fixed };
    for (const k of Object.keys(map)) if (!map[k]) delete map[k];
    const facts = { rows: table.rows.length, map };
    const fail = () => ({ report: R, map, facts });
    const headers = titles(table.headers).filter(Boolean);
    const missing = (what, fix) => R.error('column', what, fix);
    if (!placed(map))
      missing('No column says where the shipments went.', 'A destination city or ZIP code is needed on every row. Pick the column below if it has another name.'); // prettier-ignore
    if (!map.units && !map.weight)
      missing('No column says how much was shipped.', 'Pallets, cartons, units or the weight will do. Pick the column below if it has another name.'); // prettier-ignore
    if (!table.rows.length) missing('There are no rows under the headers.', 'Export the shipments again.');
    if (!R.ok) return fail();

    /* how much one row counts */
    const get = (row, k) => (map[k] ? row[map[k]] : '');
    const heavy = map.weight ? words(map.weight) : '';
    const first = table.rows.slice(0, 3000);
    // the unit of weight: in the name of its column, behind the number, or in a column of its own
    const saysKilos = v => /^\s*(kg|kgs|kgm|kilos?|kilograms?)\.?\s*$/i.test(String(v ?? '').replace(/[\d.,\s]+/, ''));
    const kilos =
      /\b(kg|kgs|kilos?)\b/.test(heavy) ||
      (!/\b(lb|lbs|pounds?)\b/.test(heavy) &&
        [map.weight, ...headers.filter(h => /\b(w ?un|uom|unit)\b/.test(words(h)))].some(
          h => h && first.filter(r => saysKilos(r[h])).length > first.length / 2,
        ))
        ? 1
        : 0.4536;
    const kind = map.units ? UNITS.find(([t]) => t.test(words(map.units))) || UNITS[5] : null;
    // “1.234,50” and “1,234.50” are the same number, written in two ways: the whole file tells which one it uses
    const shown = ['units', 'weight', 'cost'].map(k => first.map(r => get(r, k)).filter(v => typeof v === 'string'));
    const comma = shown.flat().some(v => /\d,\d{1,2}\D*$/.test(v));
    const point = shown.flat().some(v => /\d\.\d{1,2}\D*$/.test(v) || /\d,\d{3}\.\d/.test(v));
    const dotted = shown[0].filter(v => v.includes('.'));
    const thousands = (comma && !point) || (dotted.length > 4 && kind && dotted.every(v => /^\d{1,3}(\.\d{3})+$/.test(v.trim()))); // prettier-ignore
    const read = v => {
      if (typeof v !== 'string') return num(v);
      const s = v.replace(/^\s*[A-Za-z$€£]+\s*|\s*[A-Za-z$€£]+\.?\s*$/g, '').replace(/['’]/g, '');
      return num(thousands ? s.replace(/\./g, '').replace(',', '.') : s);
    };
    const PALLET = 500; // kg
    const unit = kind ? kind[1] : 'pallets';
    const amount = row => (kind ? read(get(row, 'units')) : (read(get(row, 'weight')) * kilos) / PALLET);
    const day = dates(table.rows.slice(0, 5000).map(r => get(r, 'date')));

    /* row by row */
    const calledIn = row => tidy(get(row, 'from')) || ['fromCity', 'fromState', 'fromZip'].map(k => tidy(get(row, k))).filter(Boolean).join(' '); // prettier-ignore
    const spots = new Map(); // text -> place, so that every address is looked up once
    let home = ''; // the country of most customers, for names that exist in several
    const find = q => WHERE.find({ ...q, home });
    const spot = (row, names) => {
      const v = names.map(k => tidy(get(row, k)));
      const id = v.join('|');
      if (!spots.has(id)) {
        const [line, city, state, zip, country] = v;
        const told = names === FROM && Object.hasOwn(where, calledIn(row)) && String(where[calledIn(row)]).trim();
        let q = told ? WHERE.line(told) : { city, state, zip, country };
        let p = q.city || q.zip ? find(q) : null;
        // “Allentown, PA” under “City/State”
        const both = !p && q.city ? WHERE.line(q.city) : {};
        if (both.state || both.zip || both.country) {
          q = Object.fromEntries(Object.entries(both).map(([k, v]) => [k, (k !== 'city' && q[k]) || v]));
          p = find(q);
        }
        // a warehouse the network on screen has already
        const mine = names === FROM && !p && known.find(s => [line, named(line)].some(v => v.toLowerCase() === s.name.toLowerCase())); // prettier-ignore
        if (mine) p = { ...mine, name: '' };
        else if (!p && names === FROM) p = WHERE.warehouse(line, home);
        else if (!p && line) {
          q = { ...WHERE.line(line), ...(country && { country }), ...(state && { state }) };
          p = find(q);
        }
        spots.set(id, p && { ...p, label: proper(q.city || ''), zip: q.zip, line });
      }
      return spots.get(id);
    };
    const TO = ['to', 'city', 'state', 'zip', 'country'];
    const FROM = ['from', 'fromCity', 'fromState', 'fromZip', 'fromCountry'];
    const leaves = FROM.slice(0, 4).some(k => map[k]);
    const key = JSON.stringify([map, where, known]);
    const again = done.get(table)?.key === key;
    const { good, lost } = again
      ? done.get(table)
      : { good: [], lost: { amount: 0, place: 0, units: 0, names: Object.create(null) } };
    if (again) {
      for (const g of good) g.home = null;
      home = done.get(table).home;
    } else {
      for (const row of table.rows.slice(0, 3000)) spot(row, TO);
      home = WHERE.home([...spots.values()]);
      spots.clear();
    }
    const sums = row => Object.values(row).some(v => typeof v === 'string' && /^\s*(grand |sub ?)?totals?\b/i.test(v));
    for (const row of again ? [] : table.rows) {
      const units = amount(row);
      if (!(units > 0)) {
        lost.amount++;
        continue;
      }
      const to = spot(row, TO);
      if (!to) {
        if (sums(row)) continue; // the line that adds up the file is no shipment
        lost.place++;
        lost.units += units;
        const name = TO.slice(0, 4).map(k => tidy(get(row, k))).filter(Boolean).join(' ') || 'an empty row'; // prettier-ignore
        lost.names[name] = (lost.names[name] || 0) + units;
        continue;
      }
      const at = leaves ? spot(row, FROM) : null;
      const cost = read(get(row, 'cost'));
      const weight = map.weight ? read(get(row, 'weight')) * kilos : NaN;
      good.push({
        units,
        to,
        at,
        name: tidy(get(row, 'from')),
        origin: leaves ? calledIn(row) : '',
        day: day(get(row, 'date')),
        cost,
        weight,
      });
    }
    done.set(table, { key, good, lost, home });
    const all = sum(good, g => g.units);
    if (!good.length) {
      const names = Object.keys(lost.names).slice(0, 4);
      R.error(
        'nothing',
        lost.place ? `None of the ${lost.place} destinations could be placed on the map${names.length ? `, such as “${names.join('”, “')}”` : ''}.` : 'No row has a quantity above zero.', // prettier-ignore
        lost.place ? 'US ZIP codes, Canadian and British postal codes and cities with their state or country are recognized.' : 'Check which column holds the quantity.', // prettier-ignore
      );
      return fail();
    }
    const share = lost.units / (all + lost.units);
    if (lost.place) {
      const worst = Object.entries(lost.names).sort((a, b) => b[1] - a[1]).slice(0, 4); // prettier-ignore
      const text = `${lost.place} rows (${(share * 100).toFixed(share < 0.095 ? 1 : 0)}% of the volume) went to places that were not found: ${worst.map(([n]) => `“${n}”`).join(', ')}${Object.keys(lost.names).length > 4 ? '…' : ''}.`;
      if (share > 0.25) R.error('places', text, 'Add the ZIP code, or the state and country, to those rows.');
      else R.warn('places', text, 'They are left out, and the rest is scaled up to the full volume.');
    }
    if (lost.amount) R.warn('amounts', `${lost.amount} rows without a quantity above zero, such as returns, are left out.`, ''); // prettier-ignore

    /* which year */
    const days = good.map(g => g.day).filter(Number.isFinite);
    let kept = good;
    let span = 365;
    if (days.length > good.length * 0.5) {
      const last = days.reduce((a, b) => Math.max(a, b));
      const first = days.reduce((a, b) => Math.min(a, b));
      span = Math.round((last - first) / DAY) + 1;
      if (span > 372) {
        kept = good.filter(g => g.day > last - 365 * DAY);
        span = 365;
        R.note('The file covers more than a year: the last twelve months are used.');
      }
      Object.assign(facts, { last, first: Math.max(first, last - 364 * DAY) });
    } else if (map.date) R.warn('dates', 'Most dates could not be read, so the file is taken for one full year.', 'Write them like 2026-03-14.'); // prettier-ignore
    if (span < 14 && facts.last) span = 14;
    const yearly = (span > 350 ? 1 : 365 / span) * (1 / (1 - Math.min(0.9, share)));

    /* the warehouses they left from */
    const homes = new Map();
    const inFile = leaves && kept.some(g => g.at);
    const asked = String(from).split(/[;\n]|,(?!\s*[A-Za-z]{2}\b)/).map(tidy).filter(Boolean); // prettier-ignore
    if (inFile) {
      const nowhere = Object.create(null);
      for (const g of kept) {
        if (!g.at) {
          nowhere[g.name] = (nowhere[g.name] || 0) + g.units;
          continue;
        }
        const own = g.name && !/^\d+$/.test(g.name) && !WHERE.line(g.name).zip ? g.name : '';
        const key = own.toLowerCase() || `${g.at.lat},${g.at.lon}`;
        const h = homes.get(key) || homes.set(key, { ...g.at, units: 0, name: own }).get(key);
        h.units += g.units;
        g.home = h;
      }
      if (Object.keys(nowhere).length)
        R.warn('origins', `Shipments from ${Object.keys(nowhere).slice(0, 4).map(n => `“${n || 'an empty cell'}”`).join(', ')} have no place on the map. They are taken for shipments of the nearest warehouse.`, 'Add the city or ZIP code of the origin.'); // prettier-ignore
    } else if (!asked.length && known.length) for (const s of known) homes.set(s.name, { ...s, units: 0 });
    else
      for (const text of asked) {
        const p = find(WHERE.line(text)) || find({ city: text });
        if (p) homes.set(text, { ...p, units: 0, name: '', label: proper(WHERE.line(text).city) });
        else R.warn('origin', `“${text}” was not found on the map.`, 'Use a city with its state or country, or a ZIP code.'); // prettier-ignore
      }
    // warehouses the file only has a code for: the one thing to ask is where they are
    const codes = new Map(); // name -> { units without a place, the city it was taken for }
    for (const g of kept) {
      if (!g.origin) continue;
      const c = codes.get(g.origin) || codes.set(g.origin, { units: 0, as: '' }).get(g.origin);
      if (!g.at) c.units += g.units;
      else if (g.at.as) c.as = g.at.as;
    }
    facts.unplaced = [...codes]
      .filter(([name, c]) => c.units || c.as || Object.hasOwn(where, name))
      .sort((x, y) => y[1].units - x[1].units)
      .slice(0, 12)
      .map(([name, { as }]) => ({ name, as }));
    if (!homes.size) {
      const some = facts.unplaced.slice(0, 4).map(x => `“${x.name}”`).join(', '); // prettier-ignore
      if (some) R.error('origins', `The file says the shipments left from ${some}, which ${facts.unplaced.length > 1 ? 'are' : 'is'} not on the map.`, `Type ${facts.unplaced.length > 1 ? 'the city of each' : 'its city'} below.`); // prettier-ignore
      else R.error('origins', 'The file does not say which warehouse the shipments left from.', 'Type the cities of the warehouses that run today below, or pick the column.'); // prettier-ignore
      return { ...fail(), needsFrom: !some };
    }
    // the same place under two names, and places that hardly count, become one with the nearest large one
    let sites = [...homes.values()].sort((a, b) => b.units - a.units);
    const merged = new Map();
    sites = sites.filter((s, i) => {
      const big = sites.slice(0, i).filter(b => !merged.has(b));
      const mate = big.filter(b => km(b, s) < 40)[0] || (inFile && (big.length >= 12 || s.units < all * 0.01) && big.length ? big.reduce((a, b) => (km(b, s) < km(a, s) ? b : a)) : null); // prettier-ignore
      if (mate) merged.set(s, mate);
      return !mate;
    });
    if (merged.size) R.note(`${merged.size} small or neighboring origins count as part of the nearest large one.`);
    const nearest = p => sites.reduce((a, b) => (km(b, p) < km(a, p) ? b : a));
    for (const g of kept) {
      const h = g.home && (merged.get(g.home) || g.home);
      g.home = h || nearest(g.to);
    }

    /* the places they went to */
    const byPlace = new Map();
    const dropped = new Set();
    for (const g of kept) {
      const id = `${g.to.lat},${g.to.lon}`;
      const p = byPlace.get(id) || byPlace.set(id, { lat: g.to.lat, lon: g.to.lon, nation: g.to.nation, units: 0, drops: 0, homes: new Map(), names: Object.create(null) }).get(id); // prettier-ignore
      p.units += g.units;
      p.homes.set(g.home, (p.homes.get(g.home) || 0) + g.units);
      const label = g.to.label ? g.to.label + (g.to.state ? ' ' + g.to.state : '') : '';
      if (label) p.names[label] = (p.names[label] || 0) + g.units;
      // lines of one day from one place to one address travel together
      const trip = `${g.day}|${g.home.lat}|${id}|${g.to.line || g.to.zip || label}`;
      if (!Number.isFinite(g.day) || !dropped.has(trip)) p.drops++;
      dropped.add(trip);
    }
    const markets = group([...byPlace.values()], most);
    const r2 = v => Math.round(v * 100) / 100;
    const taken = new Set();
    const naming = (given, more = '') => {
      const name = CHECK.name(given);
      let id = name;
      for (let i = 2; taken.has(id); i++) id = `${name} ${i}${more}`;
      taken.add(id);
      return id;
    };
    for (const m of markets) {
      const big = m.parts.reduce((a, b) => (b.units > a.units ? b : a));
      const known = Object.entries(big.names).sort((a, b) => b[1] - a[1])[0];
      const close = known ? null : WHERE.near(big.lat, big.lon);
      m.name = naming(known ? known[0] : close ? close.name + (close.state ? ' ' + close.state : '') : 'Market');
      m.drops = sum(m.parts, p => p.drops);
      m.homes = new Map();
      for (const p of m.parts) for (const [h, u] of p.homes) m.homes.set(h, (m.homes.get(h) || 0) + u);
    }
    for (const s of sites) {
      const close = s.label || (WHERE.near(s.lat, s.lon) || {}).name || 'Site';
      s.id = naming(s.name ? named(s.name) : 'DC ' + s.label || close);
      if (!s.name && !s.label) s.id = naming('DC ' + close);
      s.units = sum(markets, m => m.homes.get(s) || 0);
    }
    const volume = sum(markets, m => m.units);
    const round = v => {
      const step = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, v))) - 1);
      return Math.ceil(v / step) * step;
    };

    /* the tables */
    const total = volume * yearly;
    const busy = Math.min(100, Math.max(20, +full || 85)) / 100;
    const fresh = candidates(markets, sites, extra);
    const size = round((total * 1.25) / (sites.length + 2));
    const rows = {
      customers: markets.flatMap(m => {
        const who = [...m.homes].filter(([, u]) => u > m.units * 0.1).sort((a, b) => b[1] - a[1]); // prettier-ignore
        return who.map(([h], i) => ({
          customer: m.name,
          demand: i ? 0 : Math.max(1, Math.round(m.units * yearly)),
          lat: r2(m.lat),
          lon: r2(m.lon),
          country: m.nation,
          orders_per_week: Math.max(0.1, r2((m.drops / span) * 7)),
          current_site: inFile ? h.id : '',
        }));
      }),
      sites: [
        ...sites.map(s => ({
          site: s.id,
          capacity: round((s.units * yearly) / busy) || size,
          lat: s.lat,
          lon: s.lon,
          country: s.nation,
          runs_today: 'yes',
        })),
        ...fresh.map(c => ({
          site: naming('DC ' + c.name),
          capacity: size,
          lat: c.lat,
          lon: c.lon,
          country: c.country,
          runs_today: 'no',
        })),
      ],
    };
    const places = String(inbound).split(/[;\n]|,(?!\s*[A-Za-z]{2}\b)/).map(tidy).filter(Boolean); // prettier-ignore
    const gates = [];
    for (const text of places) {
      // “Long Beach, CA from China”: they enter there, and were made elsewhere
      const [, at, made] = /^(.*?)\s+(?:from|\()\s*([^()]+)\)?$/i.exec(text) || [, text, ''];
      const name = at.replace(/^(port|plant|factory|supplier) (of |in )?/i, '');
      const p = find(WHERE.line(name)) || METROS.find(c => c.name.toLowerCase() === name.toLowerCase());
      if (p) gates.push({ source: naming(proper(at)), lat: p.lat, lon: p.lon, country: made || p.nation || p.country });
      else R.warn('inbound', `“${text}” was not found on the map.`, 'Use a city with its state or country.');
    }
    const guess = !gates.length;
    rows.sources = guess ? sites.map(s => ({ source: naming(STAND_IN + s.id.replace(/^DC /, '')), lat: s.lat, lon: s.lon, country: s.nation })) : gates; // prettier-ignore
    if (span > 330 && facts.last) {
      const months = Array(12).fill(0);
      for (const g of kept) if (Number.isFinite(g.day)) months[new Date(g.day).getUTCMonth()] += g.units;
      if (months.every(v => v > 0)) rows.months = months.map((v, i) => ({ month: i + 1, demand: Math.round(v) }));
    }
    const tables = Object.fromEntries(
      Object.entries(rows).map(([k, list]) => [k, { headers: Object.keys(list[0] || {}), rows: list }]),
    );

    /* what was paid, and what one unit is */
    const priced = kept.filter(g => g.cost > 0);
    const paidShare = sum(priced, g => g.units) / Math.max(1e-9, volume);
    const bill = paidShare > 0.3 ? (sum(priced, g => g.cost) / paidShare) * yearly : 0;
    // what a unit cost between a warehouse and a market, to tell later whether prices moved
    const within = new Map(markets.flatMap(m => m.parts.map(p => [`${p.lat},${p.lon}`, m])));
    const paid = new Map();
    for (const g of priced) {
      const [from, to] = [g.home.id, within.get(`${g.to.lat},${g.to.lon}`).name];
      const id = `${from}|${to}`;
      const l = paid.get(id) || paid.set(id, { from, to, units: 0, cost: 0 }).get(id);
      l.units += g.units;
      l.cost += g.cost;
    }
    facts.paid = [...paid.values()].map(l => ({
      ...l,
      units: Math.round(l.units * 10) / 10,
      cost: Math.round(l.cost),
    }));
    if (map.cost && !bill) R.warn('cost', 'Too few rows have a freight cost to go by, so typical rates are used.', '');
    const weighed = kind ? kept.filter(g => g.weight > 0) : [];
    const each = weighed.length > kept.length * 0.5 ? sum(weighed, g => g.weight) / sum(weighed, g => g.units) : 0;
    const perVehicle = !kind || kind[1] === 'pallets' ? 26 : each ? Math.max(1, Math.round(20000 / each)) : kind[2];

    // small consignments go as parcels: a few boxes at a time, far less than half a pallet
    const drop = volume / sum(markets, m => m.drops);
    const parcel = !!kind && kind[1] !== 'pallets' && kind[1] !== 'tonnes' && (drop * 26) / perVehicle < 0.4;

    Object.assign(facts, {
      used: kept.length,
      span,
      scaled: yearly > 1.02,
      volume: total,
      points: byPlace.size,
      markets: markets.length,
      spread: sum(markets, m => sum(m.parts, p => p.units * km(p, m))) / volume, // km from an address to its market
      origins: sites.length,
      candidates: fresh.map(c => c.name),
      busy,
      bill,
      season: !!rows.months,
      guess,
      headers,
    });
    const assumed = [
      ...(!kind ? [`One pallet is ${PALLET} kg (about 1,100 lb)`] : []),
      ...(yearly > 1.02 && span <= 350 ? [`The file covers ${span} days; volumes are scaled to a full year`] : []),
      ...facts.unplaced.filter(x => x.as).map(x => `“${x.name}” is a warehouse in ${x.as}`),
      `Today’s warehouses are ${Math.round(busy * 100)}% full`,
      ...(guess
        ? ['Goods arrive at the warehouses that run today, and moving them on to a new warehouse costs freight']
        : []),
      ...(fresh.length ? [`Places looked at for a new site: ${fresh.map(c => c.name).join(', ')}`] : []),
    ];
    return { report: R, map, unit, perVehicle, parcel, facts, assumed, tables };
  }

  /* ---------------- an example to try it with ---------------- */
  // a made-up distributor: a year of shipments from two warehouses, as a transport system would export them
  function example(rnd) {
    const homes = [
      ['Chicago DC', 'Chicago', 'IL', '60638', 41.8, -87.7],
      ['Atlanta DC', 'Atlanta', 'GA', '30336', 33.7, -84.5],
    ];
    const codes = 'Dallas TX 752,Houston TX 770,San Antonio TX 782,Austin TX 787,Denver CO 802,Phoenix AZ 850,Los Angeles CA 900,San Diego CA 921,Riverside CA 925,Fresno CA 937,Sacramento CA 958,Oakland CA 946,Portland OR 972,Seattle WA 981,Spokane WA 992,Boise ID 837,Salt Lake City UT 841,Las Vegas NV 891,Albuquerque NM 871,Kansas City MO 641,St. Louis MO 631,Omaha NE 681,Minneapolis MN 554,Milwaukee WI 532,Chicago IL 606,Indianapolis IN 462,Detroit MI 482,Grand Rapids MI 495,Cleveland OH 441,Columbus OH 432,Cincinnati OH 452,Pittsburgh PA 152,Buffalo NY 142,Rochester NY 146,Albany NY 122,New York NY 100,Newark NJ 071,Philadelphia PA 191,Boston MA 021,Hartford CT 061,Baltimore MD 212,Washington DC 200,Richmond VA 232,Norfolk VA 235,Raleigh NC 276,Charlotte NC 282,Greenville SC 296,Atlanta GA 303,Savannah GA 314,Jacksonville FL 322,Orlando FL 328,Tampa FL 336,Miami FL 331,Birmingham AL 352,Nashville TN 372,Memphis TN 381,Louisville KY 402,New Orleans LA 701,Little Rock AR 722,Oklahoma City OK 731,Tulsa OK 741'; // prettier-ignore
    const season = [0.86, 0.84, 0.95, 0.96, 0.98, 0.97, 0.94, 0.98, 1.02, 1.08, 1.27, 1.15];
    const headers = ['Ship Date', 'Origin', 'Origin City', 'Origin State', 'Origin Zip', 'Consignee City', 'Consignee State', 'Consignee Zip', 'Pallets', 'Weight (lb)', 'Mode', 'Freight Cost']; // prettier-ignore
    const rows = [];
    const places = codes.split(',').map(t => {
      const [, city, state, zip] = /^(.*) ([A-Z]{2}) (\d{3})$/.exec(t);
      const metro = METROS.find(c => c.country === 'US' && c.name === city);
      return { city, state, zip, ...WHERE.find({ zip: zip + '01', state }), pop: metro ? metro.pop : 0.8 };
    });
    for (const p of places) {
      const home = homes.map(h => ({ h, d: km(p, { lat: h[4], lon: h[5] }) })).sort((a, b) => a.d - b.d)[0];
      const visits = Math.round(40 + p.pop * 20);
      for (let i = 0; i < visits; i++) {
        let day;
        do day = Math.floor(rnd() * 365);
        while (rnd() > season[Math.min(11, Math.floor(day / 30.42))] / 1.27);
        const pallets = 1 + Math.floor(rnd() ** 2 * 17);
        const road = home.d * 1.2;
        const full = pallets > 11;
        const paid = full ? 260 + road * 1.72 : pallets * (44 + road * 0.15) * (1.12 - pallets * 0.02) + 40;
        rows.push([
          new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10),
          ...home.h.slice(0, 4),
          p.city,
          p.state,
          p.zip + String(1 + Math.floor(rnd() * 60)).padStart(2, '0'),
          pallets,
          pallets * (900 + Math.floor(rnd() * 500)),
          full ? 'TL' : 'LTL',
          (paid * (0.9 + rnd() * 0.2)).toFixed(2),
        ]);
      }
    }
    rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return { headers, rows };
  }
  // nobody has said yet where the goods come from
  const guessed = net => {
    const sources = net.nodes.filter(n => n.type === 'S');
    return sources.length > 0 && sources.every(n => n.id.startsWith(STAND_IN));
  };

  return { FIELDS, titles, match, looks, read, example, group, candidates, guessed };
})();
if (typeof module !== 'undefined') module.exports = SHIPMENTS;
