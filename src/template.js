// Your own data: which tables and columns the tool reads, the workbook that explains them, and the reader that turns an
// Excel file or CSV tables into a network. Only a few columns are required; everything left out gets a stated default.
const TEMPLATE = (() => {
  const CHECK = typeof UPLOAD_CHECK !== 'undefined' ? UPLOAD_CHECK : require('./validate.js');
  const STATES = typeof US_STATES !== 'undefined' ? US_STATES : require('./states.js');
  const WHERE = typeof PLACES !== 'undefined' ? PLACES : require('./places.js');
  const HERE = typeof LOCAL !== 'undefined' ? LOCAL : require('./local.js');
  const DEFAULTS = typeof SAMPLES !== 'undefined' ? SAMPLES : require('./samples.js');
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const FAR = typeof DISTANCE !== 'undefined' ? DISTANCE : require('./distance.js');
  const YEAR = (typeof MODEL !== 'undefined' ? MODEL : require('./model.js')).SEASON;

  /* ---------------- the tables ---------------- */
  // column: [name, type, required, what to enter, example, what happens when it is left out, other names it goes by]
  const PLACE = (example, lat, lon, country) => [
    ['city', 'text', 0, 'City, instead of coordinates', example, 'The name is looked up', ['town', 'location']],
    ['state', 'text', 0, 'US state, when two cities share a name', '', 'The larger city is taken', ['st']],
    ['lat', 'coordinate', 0, 'Latitude in decimal degrees', lat, 'Looked up from the city', ['latitude']],
    [
      'lon',
      'coordinate',
      0,
      'Longitude in decimal degrees',
      lon,
      'Looked up from the city',
      ['lng', 'long', 'longitude'],
    ],
    ['country', 'text', 0, 'Name or two-letter code, used for duties', country, 'Read from the map', ['country code']],
  ];
  const TABLES = {
    customers: {
      required: true,
      text: 'Who you deliver to, and how much. Use one row per product if you list products.',
      names: ['customer', 'demand', 'markets', 'stores'],
      columns: [
        [
          'customer',
          'text',
          1,
          'Name of the customer, store or region',
          'Dallas stores',
          'Its city is used, if there is one',
          ['name', 'id', 'market', 'store'],
        ],
        ['demand', 'number', 1, 'Units a year', 24000, '', ['qty', 'quantity', 'volume', 'annual demand', 'units']],
        ...PLACE('Dallas', 32.78, -96.8, 'US'),
        ['product', 'text', 0, 'Product or product family', 'Packaged', 'One product', ['sku', 'item', 'family']],
        [
          'max_days',
          'number',
          0,
          'Delivery promise in days',
          2,
          'No promise',
          ['promise', 'lead time', 'max lead time'],
        ],
        [
          'orders_per_week',
          'number',
          0,
          'Deliveries a week; sets how full trucks are',
          3,
          'As under Rules (5)',
          ['deliveries per week'],
        ],
        [
          'current_site',
          'text',
          0,
          'Site that serves it today',
          'DC Chicago',
          'The model assigns today’s customers',
          ['served by', 'current dc', 'warehouse'],
        ],
      ],
    },
    sites: {
      required: true,
      text: 'Warehouses you run today and places where you could open one.',
      names: ['site', 'facilities', 'facility', 'warehouses', 'warehouse', 'dcs', 'dc'],
      columns: [
        [
          'site',
          'text',
          1,
          'Name of the warehouse',
          'DC Chicago',
          'Its city is used, if there is one',
          ['name', 'id', 'warehouse', 'dc', 'facility'],
        ],
        ['capacity', 'number', 1, 'Units it can handle a year', 120000, '', ['throughput', 'annual capacity']],
        ...PLACE('Chicago', 41.88, -87.63, 'US'),
        [
          'runs_today',
          'yes',
          0,
          'yes if it runs today, no for a candidate',
          'yes',
          'No, a candidate',
          ['existing', 'open', 'open today', 'current', 'status'],
        ],
        [
          'running_cost',
          'number',
          0,
          'Rent, labor and overhead a year ($)',
          1200000,
          '$350,000 and $7 per unit of capacity, at the wages and rents of the place',
          ['fixed cost', 'annual cost'],
        ],
        [
          'handling_cost',
          'number',
          0,
          'Cost to handle one unit ($)',
          7,
          '$7, at the wages of the place',
          ['variable cost', 'cost per unit'],
        ],
        [
          'opening_cost',
          'number',
          0,
          'One-off cost to open it ($)',
          1500000,
          '$400,000 and $9 per unit of capacity',
          ['open cost', 'capex', 'investment'],
        ],
        [
          'closing_cost',
          'number',
          0,
          'One-off cost to close it ($)',
          800000,
          '$200,000 and $5 per unit of capacity',
          ['close cost'],
        ],
        [
          'lease_years',
          'number',
          0,
          'Years you are bound to it: it cannot close earlier',
          2,
          'Free to leave',
          ['lease', 'lease left', 'years left on lease', 'remaining lease'],
        ],
        [
          'min_load',
          'number',
          0,
          'Fewest units a year worth running it for',
          20000,
          'None',
          ['minimum volume', 'min volume'],
        ],
        [
          'products',
          'text',
          0,
          'Only these products, separated by commas',
          'Packaged',
          'Every product',
          ['only products'],
        ],
      ],
    },
    sources: {
      required: true,
      text: 'Plants, suppliers and ports the goods come from.',
      names: ['source', 'supply', 'suppliers', 'supplier', 'plants', 'plant', 'ports'],
      columns: [
        [
          'source',
          'text',
          1,
          'Name of the plant, supplier or port',
          'Plant Monterrey',
          'Its city is used, if there is one',
          ['name', 'id', 'supplier', 'plant', 'port'],
        ],
        ...PLACE('Monterrey', 25.67, -100.31, 'MX'),
        ['product', 'text', 0, 'Product it supplies', 'Packaged', 'Every product', ['sku', 'item', 'family']],
        [
          'supply',
          'number',
          0,
          'Units it can deliver a year',
          100000,
          'No limit',
          ['qty', 'quantity', 'capacity', 'volume'],
        ],
        [
          'price',
          'number',
          0,
          'Price per unit there ($)',
          770,
          'The product’s value',
          ['purchase price', 'unit price', 'cost'],
        ],
        ['contract_cost', 'number', 0, 'Cost a year of using it at all ($)', 250000, 'None', ['fixed cost']],
        [
          'min_share',
          'percent',
          0,
          'Least you must buy, % of its supply',
          20,
          'None',
          ['minimum share', 'take or pay'],
        ],
      ],
    },
    products: {
      text: 'What you ship, if units differ in value or size.',
      names: ['product', 'items', 'skus'],
      columns: [
        ['product', 'text', 1, 'Product or product family', 'Packaged', '', ['name', 'id', 'sku', 'item', 'family']],
        ['value', 'number', 0, 'Value of one unit ($), for stock and duties', 900, '$500', ['unit value', 'cost']],
        ['space', 'number', 0, 'Room one unit takes, 1 = standard', 1, '1', ['capacity use', 'size', 'volume']],
        ['freight_factor', 'number', 0, 'Part-load price against a standard unit', 1, '1', ['cost factor']],
        [
          'articles',
          'number',
          0,
          'Different articles in it; 1 if it is a single one',
          40,
          'As under Rules (40)',
          ['article count', 'number of articles', 'sku count', 'number of skus'],
        ],
      ],
    },
    transport: {
      text: 'How goods move and what it costs. Left out: truck, part load, rail and express at typical rates.',
      names: ['modes', 'mode', 'freight'],
      columns: [
        ['mode', 'text', 1, 'Truck, rail, ocean…', 'truck', '', ['name', 'id']],
        ['cost_per_km', 'number', 0, 'Per vehicle and km ($)', 1.45, '0', []],
        ['cost_per_trip', 'number', 0, 'Per vehicle and trip ($)', 140, '0', []],
        ['units_per_vehicle', 'number', 0, 'Units on a full vehicle', 26, 'Priced per unit only', ['vehicle units']],
        ['cost_per_unit_km', 'number', 0, 'Per unit and km ($)', 0.13, '0', []],
        ['cost_per_unit', 'number', 0, 'Per unit ($)', 38, '0', []],
        [
          'zones',
          'text',
          0,
          'Per unit by distance, for parcels: up to km, price ($)',
          '240: 7.9, 480: 8.4',
          'No zones',
          ['zone prices'],
        ],
        ['min_charge', 'number', 0, 'Least per shipment ($)', 95, '0', ['minimum charge']],
        [
          'km_per_day',
          'number',
          0,
          'Distance covered in a day',
          650,
          '600',
          ['speed km per day', 'speed km day', 'speed'],
        ],
        ['extra_days', 'number', 0, 'Loading, border and waiting time', 0.5, '0.5', ['handling days']],
        ['co2_per_km', 'number', 0, 'kg of CO₂ per vehicle and km', 1.05, '0', ['ef kg per km']],
        ['co2_per_unit_km', 'number', 0, 'kg of CO₂ per unit and km', 0.08, '0', ['ef kg per unit km']],
        ['to_customers', 'yes', 0, 'yes if it can deliver to customers', 'yes', 'Yes', ['outbound']],
        ['runs_on', 'text', 0, 'land or sea, where water parts your places', 'land', 'Goes anywhere', ['over']],
      ],
    },
    duties: {
      text: 'Duties and border fees between countries.',
      names: ['duty', 'tariffs', 'tariff'],
      columns: [
        ['from_country', 'text', 1, 'Shipped from', 'CN', '', ['from', 'origin']],
        ['to_country', 'text', 1, 'Shipped to', 'US', '', ['to', 'destination']],
        ['product', 'text', 0, 'Only this product', 'Packaged', 'Every product', []],
        ['rate', 'share', 0, 'Duty on the value, 10%', '10%', 'None', ['duty', 'tariff']],
        ['fee', 'number', 0, 'Border fee per unit ($)', 6, 'None', []],
      ],
    },
    rates: {
      text: 'Freight rates agreed for single lanes. They replace the transport table there.',
      names: ['rate', 'lanes', 'lane rates', 'freight rates'],
      columns: [
        ['from', 'text', 1, 'Site or source', 'DC Chicago', '', ['origin']],
        ['to', 'text', 1, 'Customer or site', 'Dallas stores', '', ['destination']],
        ['cost_per_unit', 'number', 1, 'Agreed rate per unit ($)', 41, '', ['rate', 'cost']],
        ['mode', 'text', 0, 'Transport mode', 'truck', 'Any mode', []],
        ['days', 'number', 0, 'Days on this lane', 2, 'From the distance', ['transit days', 'lead time']],
        ['carrier', 'text', 0, 'Whose rate it is', 'Carrier A', '', ['name', 'company']],
      ],
    },
    sizes: {
      text: 'Buildings or ways to run them to choose from, for sites where you have quotes.',
      names: ['size', 'site sizes', 'options'],
      columns: [
        ['site', 'text', 1, 'A site from the sites table', 'DC Chicago', '', ['warehouse', 'dc']],
        ['size', 'text', 1, 'What you call it', 'large', '', ['name', 'option']],
        ['capacity', 'number', 1, 'Units a year', 180000, '', []],
        ['running_cost', 'number', 1, 'Cost a year ($)', 1650000, '', ['fixed cost']],
        ['opening_cost', 'number', 0, 'One-off cost ($)', 2100000, 'None', ['open cost', 'capex']],
        ['handling_cost', 'number', 0, 'Cost to handle one unit ($)', 6.5, 'As in the sites table', ['variable cost']],
      ],
    },
    offers: {
      text: 'What warehouse providers ask, one row for each quote. The plan takes one only where it pays.',
      names: ['quotes', 'rfq', 'bids'],
      columns: [
        ['site', 'text', 1, 'A site from the sites table', 'DC Chicago', '', ['warehouse', 'dc', 'location']],
        ['provider', 'text', 0, 'Whose offer it is', 'Provider A', '“offer”', ['name', 'bidder', 'company']],
        ['price', 'number', 1, 'All they charge for one unit ($)', 24.5, '', ['rate', 'price per unit', 'unit price']],
        ['fee', 'number', 0, 'What they charge a year whatever happens ($)', 250000, 'None', ['yearly fee', 'management fee']], // prettier-ignore
        ['one_off', 'number', 0, 'To start ($)', 100000, 'None', ['setup', 'start up', 'implementation']],
        ['capacity', 'number', 0, 'The most they take, units a year', 90000, 'As in the sites table', ['max units']],
      ],
    },
    months: {
      text: 'How demand spreads over the year. Left out: a consumer-goods year that peaks in November.',
      names: ['month', 'season', 'seasonality'],
      columns: [
        ['month', 'text', 1, 'Jan to Dec, or 1 to 12', 'Nov', '', []],
        ['demand', 'number', 1, 'Units, or any number in proportion', 124, '', ['share', 'index', 'units', 'qty']],
      ],
    },
  };
  // What a site costs where the file does not say: a part that comes with any building, and one that grows with its
  // size. In the US the first part of the yearly cost follows the wages of the place, the second its rents: $7 is about
  // 0.7 square feet for every pallet a year, at the average rent.
  const COSTS = Object.fromEntries(
    Object.entries({ run: [350000, 7], open: [400000, 9], close: [200000, 5] }).map(([k, [base, each]]) => [
      k,
      (capacity, scale, here = null) => {
        const { wage, rent } = (k === 'run' && here) || { wage: 1, rent: 1 };
        return Math.round(base * wage + capacity * each * scale * rent);
      },
    ]),
  );
  // The transport columns that hold a distance, for those who think in miles: [name, what to enter, example, without, how
  // to turn it into kilometres]. A file may use either.
  const MILES = {
    cost_per_km: ['cost_per_mile', 'Per vehicle and mile ($)', 2.3, '0', 'per'],
    cost_per_unit_km: ['cost_per_unit_mile', 'Per unit and mile ($)', 0.21, '0', 'per'],
    zones: [
      'zones_in_miles',
      'Per unit by distance, for parcels: up to miles, price ($)',
      '150: 7.9, 300: 8.4',
      'No zones',
      'zones',
    ],
    km_per_day: ['miles_per_day', 'Distance covered in a day', 400, '370', 'far'],
    co2_per_km: ['co2_per_mile', 'kg of CO₂ per vehicle and mile', 1.7, '0', 'per'],
    co2_per_unit_km: ['co2_per_unit_mile', 'kg of CO₂ per unit and mile', 0.13, '0', 'per'],
  };
  for (const c of TABLES.transport.columns) if (MILES[c[0]]) c[6].push(MILES[c[0]][0]);
  const tables = unit => {
    if (unit !== 'miles') return TABLES;
    const columns = TABLES.transport.columns.map(c => {
      const [name, text, example, without] = MILES[c[0]] || [];
      return name ? [name, c[1], c[2], text, example, without, []] : c;
    });
    return { ...TABLES, transport: { ...TABLES.transport, columns } };
  };
  const REQUIRED = Object.keys(TABLES).filter(t => TABLES[t].required);
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  /* ---------------- countries and cities ---------------- */
  const COUNTRIES = {
    ...{ 'united states': 'US', usa: 'US', 'united states of america': 'US', canada: 'CA', mexico: 'MX', china: 'CN' },
    ...{ 'united kingdom': 'GB', uk: 'GB', 'great britain': 'GB', england: 'GB', switzerland: 'CH', norway: 'NO' },
    ...{ turkey: 'TR', turkiye: 'TR', japan: 'JP', india: 'IN', vietnam: 'VN', brazil: 'BR', 'south korea': 'KR' },
    ...{ australia: 'AU', indonesia: 'ID', thailand: 'TH', taiwan: 'TW', malaysia: 'MY', singapore: 'SG' },
    ...{ 'south africa': 'ZA', morocco: 'MA', egypt: 'EG', chile: 'CL', colombia: 'CO', argentina: 'AR', peru: 'PE' },
  };
  const UNION =
    'austria belgium bulgaria croatia cyprus czechia denmark estonia finland france germany greece hungary ireland italy latvia lithuania luxembourg malta netherlands poland portugal romania slovakia slovenia spain sweden at be bg hr cy cz dk ee fi fr de gr hu ie it lv lt lu mt nl pl pt ro sk si es se eu'.split(
      ' ',
    );
  const plain = s =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
  // the countries of the European Union trade as one
  function country(v) {
    const c = plain(v);
    if (!c) return '';
    if (UNION.includes(c) || c === 'european union' || c === 'czech republic') return 'EU';
    return COUNTRIES[c] || (c.length <= 3 ? c.toUpperCase() : named(c) || String(v).trim());
  }
  // any other country by its English name
  let world = null;
  function named(text) {
    if (!world) {
      world = Object.create(null);
      const names = new Intl.DisplayNames(['en'], { type: 'region' });
      const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
      for (const code of letters.flatMap(a => letters.map(b => a + b))) world[plain(names.of(code))] ||= code;
      world['hong kong'] = 'HK';
    }
    return world[text];
  }
  // A city by name, with or without its state or country behind a comma. The country and the state decide between two of
  // one name, and a city that is only known in another state is not taken for the one that is meant.
  function city(name, where, state, home = '') {
    const [first, more = ''] = String(name ?? '').split(/[,(]/);
    const wanted = plain(first).replace(/^(dc|warehouse|plant|port|store|hub)\s+(of\s+)?/, '');
    const abroad = where && where !== 'US';
    const st = abroad ? null : STATES.find(state) || STATES.find(more);
    const here = DEFAULTS.CITIES.filter(c => !where || c.country === where);
    const named = text => here.filter(c => plain(c.name) === text);
    const inState = st ? [...named(`${wanted} ${st.code.toLowerCase()}`), ...named(wanted)] : [];
    // “CA” behind a comma may also be Canada
    const best = st
      ? inState.find(c => c.country === 'US' && STATES.holds(st, c)) || inState.find(c => c.country === country(more))
      : named(wanted)[0];
    const own = where || st || more ? '' : country(home);
    if (best && (!own || best.country === own || ['US', 'CA'].includes(own))) return best;
    // not a metro area, or one in another country than the rest: the longer list of cities
    const p = WHERE.find({ city: wanted, state: state || (st ? st.code : more.replace(/\)/, '')), country: where === 'EU' ? '' : where, home }); // prettier-ignore
    if (best && (!p || country(p.nation) !== own)) return best;
    return p && (!where || country(p.nation) === where) ? { ...p, name: first, country: country(p.nation) } : null;
  }

  /* ---------------- network -> workbook ---------------- */
  function sheets(net, unit = 'km') {
    const at = Object.fromEntries(net.nodes.map(n => [n.id, n]));
    const terms = Object.fromEntries((net.sources || []).map(s => [s.id, s]));
    const now = Object.fromEntries((net.current || []).map(c => [c.customer, c.site]));
    const place = id => ({ city: '', state: '', lat: at[id].lat, lon: at[id].lon, country: at[id].country });
    const yes = v => (v ? 'yes' : 'no');
    const once = {}; // the columns that belong to the place itself are written on its first row only
    const first = (id, more) => (once[id] ? {} : ((once[id] = 1), more));
    const rows = {
      customers: net.demand
        .filter(d => at[d.customer])
        .map(d => {
          const n = at[d.customer];
          const own = { max_days: n.max_days, orders_per_week: n.orders_per_week, current_site: now[n.id] };
          return { customer: n.id, demand: d.qty, ...place(n.id), product: d.product, ...first(n.id, own) };
        }),
      sites: net.facilities
        .filter(f => at[f.id])
        .map(f => ({
          site: f.id,
          capacity: f.capacity,
          ...place(f.id),
          runs_today: yes(+f.existing),
          running_cost: f.fixed_cost,
          handling_cost: f.handling_cost,
          opening_cost: f.open_cost,
          closing_cost: f.close_cost,
          lease_years: f.lease,
          min_load: f.min_load,
          products: f.products,
        })),
      sources: net.supply
        .filter(s => at[s.supplier])
        .map(s => {
          const t = terms[s.supplier] || {};
          const own = { contract_cost: t.fixed_cost, min_share: t.min_share };
          return {
            source: s.supplier,
            ...place(s.supplier),
            product: s.product,
            supply: s.qty,
            price: s.purchase_price,
            ...first(s.supplier, own),
          };
        }),
      products: net.products.map(p => ({
        product: p.id,
        value: p.value,
        space: p.capacity_use,
        freight_factor: p.cost_factor,
        articles: p.articles,
      })),
      transport: net.modes.map(m => ({
        mode: m.id,
        cost_per_km: m.cost_per_km,
        cost_per_trip: m.cost_per_trip,
        units_per_vehicle: m.vehicle_units,
        cost_per_unit_km: m.cost_per_unit_km,
        cost_per_unit: m.cost_per_unit,
        zones: m.zones,
        min_charge: m.min_charge,
        km_per_day: m.speed_km_per_day,
        extra_days: m.handling_days,
        co2_per_km: m.ef_kg_per_km,
        co2_per_unit_km: m.ef_kg_per_unit_km,
        to_customers: yes(+m.outbound !== 0),
        runs_on: m.over,
      })),
      duties: net.duties || [],
      rates: net.rates || [],
      sizes: (net.sizes || []).map(s => ({ ...s, running_cost: s.fixed_cost, opening_cost: s.open_cost })),
      offers: (net.offers || []).map(o => ({ ...o, provider: o.name, one_off: o.once })),
      months: (net.season || []).map((v, i) => ({ month: i + 1, demand: Math.round(v * 1000) / 10 })),
    };
    if (unit === 'miles')
      for (const r of rows.transport)
        for (const [km, [mile, , , , how]] of Object.entries(MILES))
          if (r[km] != null) r[mile] = FAR.speak(unit).show[how](r[km]);
    return book(rows, unit);
  }
  // the empty workbook: one example row in every table, and twelve in the months
  const blank = (unit = 'km') => {
    const rows = Object.fromEntries(
      Object.entries(tables(unit)).map(([t, { columns }]) => [t, [Object.fromEntries(columns.map(c => [c[0], c[4]]))]]),
    );
    rows.months = MONTHS.map((m, i) => ({ month: m[0].toUpperCase() + m.slice(1), demand: Math.round(YEAR[i] * 100) }));
    return book(rows, unit);
  };
  function book(rows, unit) {
    const guide = Object.entries(tables(unit)).flatMap(([name, t]) => [
      [name, '', t.required ? 'required' : 'optional', t.text, ''],
      ...t.columns.map(([c, , must, text, example, without]) => [
        name,
        c,
        must ? 'required' : 'optional',
        `${text}. Example: ${example}`,
        without,
      ]),
      ['', '', '', '', ''],
    ]);
    return [
      {
        name: 'read me',
        headers: ['Sheet', 'Column', '', 'What to enter', 'If you leave it out'],
        widths: [14, 20, 11, 70, 36],
        rows: [
          [
            '',
            '',
            '',
            'Replace the rows in the other sheets with your own. Any unit works (pallets, cases, tonnes) as long as demand, capacity and supply share it. A city name is enough for the position of the places the tool knows; others need lat and lon. Sheets and columns marked optional can be deleted.',
            '',
          ],
          ...guide,
        ],
      },
      ...Object.entries(tables(unit)).map(([name, t]) => ({
        name,
        headers: t.columns.map(c => c[0]),
        widths: t.columns.map((c, i) => (i ? Math.max(11, c[0].length + 2) : 26)),
        rows: rows[name].map(r => t.columns.map(c => r[c[0]] ?? '')),
      })),
    ];
  }

  /* ---------------- text -> table ---------------- */
  // CSV or cells pasted from a spreadsheet: the separator is found, quotes are respected
  function csv(text) {
    const s = String(text).replace(/^\uFEFF/, '');
    // the separator that cuts the most of the first lines into the same number of cells
    const start = s.slice(0, 20000).split(/\r?\n/).slice(0, 25).map(l => l.replace(/"[^"]*"/g, '')); // prettier-ignore
    const even = b => {
      const counts = start.map(l => l.split(b).length - 1).filter(Boolean);
      return Math.max(0, ...counts.map(n => n * counts.filter(m => m === n).length));
    };
    const by = ['\t', ';', '|', ','].reduce((a, b) => (even(b) > even(a) ? b : a), ',');
    const lines = [[]];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (quoted) {
        if (c === '"' && s[i + 1] === '"') cell += s[++i];
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && !cell.trim()) {
        quoted = true;
        cell = '';
      } else if (c === by || c === '\n') {
        lines[lines.length - 1].push(cell.trim());
        cell = '';
        if (c === '\n') lines.push([]);
      } else if (c !== '\r') cell += c;
    }
    lines[lines.length - 1].push(cell.trim());
    const full = lines.filter(l => l.some(v => v !== ''));
    const [headers = [], ...rows] = full.slice(Math.max(0, CHECK.heading(full)));
    // a name that comes twice stays readable: the second “City” is “City #2”
    const keys = headers.map((h, i) => (h && headers.indexOf(h) < i ? `${h} #${headers.slice(0, i + 1).filter(x => x === h).length}` : h)); // prettier-ignore
    return { headers, rows: rows.map(r => Object.fromEntries(keys.map((h, i) => [h, r[i] ?? '']))) };
  }
  // the text of a file, whichever way the program that wrote it stores letters such as é
  function decode(buffer) {
    const b = new Uint8Array(buffer);
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
    if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      return new TextDecoder('windows-1252').decode(b);
    }
  }
  // which table a sheet or file is: by its name, otherwise by its headers
  function identify(name, headers) {
    const n = CHECK.norm(name);
    const named = Object.keys(TABLES).find(t => n === t || TABLES[t].names.includes(n));
    if (named) return named;
    const has = new Set((headers || []).map(CHECK.norm));
    const score = t => {
      const must = TABLES[t].columns.filter(c => c[2]);
      if (!must.every(c => [c[0], ...c[6]].some(x => has.has(CHECK.norm(x))))) return 0;
      // the first column says what the table is about: its own name counts for more than a general one such as "name"
      return (
        TABLES[t].columns.filter(c => has.has(CHECK.norm(c[0]))).length +
        (has.has(CHECK.norm(must[0][0])) ? 5 : 0) +
        0.5
      );
    };
    const best = Object.keys(TABLES).reduce((a, b) => (score(b) > score(a) ? b : a));
    if (score(best)) return best;
    return Object.keys(TABLES).find(t => n.split(' ').some(w => w === t || TABLES[t].names.includes(w))) || null;
  }

  /* ---------------- tables -> network ---------------- */
  const PREFIX = { customers: '', sites: 'DC ', sources: 'Source ' };
  function rowsOf(R, name, sheet) {
    // without a column of names, a place goes by its city: customers as “Dallas”, sites as “DC Dallas”
    const has = c => sheet.headers.some(h => [c[0], ...(c[6] || [])].some(x => CHECK.norm(h) === CHECK.norm(x)));
    const places = TABLES[name].columns.find(c => c[0] === 'city');
    const named = !(name in PREFIX) || has(TABLES[name].columns[0]) || !has(places);
    const must = (c, yes) => [...c.slice(0, 2), yes, ...c.slice(3)];
    const spec = TABLES[name].columns.map((c, i) => (named || (i && c !== places) ? c : must(c, i ? 1 : 0)));
    if (!named) R.note(`${name}: there is no column of names, so each one is called after its city.`);
    const { col } = CHECK.columns(
      R,
      name,
      sheet.headers,
      spec.map(c => ({ key: c[0], label: c[0], required: !!c[2], aliases: c[6], what: c[3].toLowerCase() })),
      { extraOk: false },
    );
    const mile = FAR.speak('miles').read;
    const miles = key => name === 'transport' && MILES[key] && /\bmiles?\b/.test(CHECK.norm(col[key])) && MILES[key][4];
    const bad = {};
    const out = [];
    const note = (kind, key, row) => ((bad[kind] ||= {})[key] ||= []).push(row);
    sheet.rows.forEach((row, i) => {
      if (!Object.values(row).some(v => !CHECK.blank(v))) return;
      const o = { row: i + 2 };
      for (const [key, type, must] of spec) {
        if (!col[key]) continue;
        const raw = row[col[key]];
        if (CHECK.blank(raw)) {
          if (must) note('empty', key, i + 2);
          continue;
        }
        if (type === 'text')
          o[key] = key !== 'zones' ? CHECK.name(raw) : (miles(key) ? mile.zones : String)(String(raw).trim());
        else if (type === 'yes') {
          const v = plain(raw);
          if (/^(yes|y|true|1|x|open|existing|active|current|today|ja|oui|si)$/.test(v)) o[key] = 1;
          else if (/^(no|n|false|0|closed|candidate|possible|potential|proposed|planned|new|option|nein|non)$/.test(v))
            o[key] = 0;
          else note('yes', key, i + 2);
        } else {
          let v = CHECK.num(raw);
          if (!Number.isFinite(v)) note('number', key, i + 2);
          else if (v < 0 && type !== 'coordinate') note('negative', key, i + 2);
          else {
            if (type === 'percent' && (/%/.test(raw) || (v > 0 && v < 1))) v *= 100;
            if (type === 'share' && !/%/.test(raw) && v > 1) v /= 100;
            o[key] = miles(key) ? mile[miles(key)](v) : v;
          }
        }
      }
      if (!named && o.city) o[spec[0][0]] = o.city;
      out.push(o);
    });
    out.byCity = !named;
    const say = {
      empty: ['empty', 'Fill in the cells, or delete the rows.'],
      number: ['not a number', 'Enter a plain number such as 1200 or 12.5.'],
      negative: ['below zero', 'Enter zero or more.'],
      yes: ['neither yes nor no', 'Enter yes or no.'],
    };
    for (const [kind, keys] of Object.entries(bad))
      for (const [key, rows] of Object.entries(keys)) R.rows('error', kind, name, key, rows, ...say[kind]);
    return out;
  }

  // A site often has the name of the city it serves. Places of two kinds that share a name are told apart by a prefix,
  // in the other tables too: “Dallas” the site becomes “DC Dallas”.
  function keepApart(R, t) {
    const taken = new Set(t.customers.map(r => r.customer));
    const now = { sites: {}, sources: {} };
    for (const [table, key] of [
      ['sites', 'site'],
      ['sources', 'source'],
    ]) {
      const mine = new Set();
      for (const r of t[table]) {
        const name = r[key];
        if (!name) continue;
        const again = table === 'sites' && t.sites.byCity && mine.has(name);
        if (!again && now[table][name]) r[key] = now[table][name];
        else if (again || taken.has(name) || t[table].byCity) {
          const first = PREFIX[table] + name;
          let id = first;
          for (let i = 2; taken.has(id) || mine.has(id); i++) id = `${first} ${i}`;
          r[key] = id;
          now[table][name] ||= id;
        }
        mine.add(name).add(r[key]);
      }
      const renamed = Object.values(now[table]);
      if (renamed.length && !t[table].byCity)
        R.note(`${table}: a name that other places have too got a prefix, such as “${renamed[0]}”.`);
      for (const r of t[table]) taken.add(r[key]);
    }
    const { sites, sources } = now;
    for (const r of t.customers) r.current_site = sites[r.current_site] || r.current_site;
    for (const r of [...(t.sizes || []), ...(t.offers || [])]) r.site = sites[r.site] || r.site;
    for (const r of t.rates || []) {
      const bySource = sources[r.from] && (!sites[r.from] || sites[r.to]);
      r.from = (bySource ? sources[r.from] : sites[r.from]) || r.from;
      if (t.sources.some(s => s.source === r.from)) r.to = sites[r.to] || r.to;
    }
  }

  // tables: { name: { headers, rows: [{ header: value }] } } from a workbook, CSV files or pasted cells
  //   options: name, unit, perVehicle (how many units fill a truck; scales the default costs), parcel (units may also go
  //   as parcels, one each), currency (of the data; the default costs are converted to it), worth (of one unit,
  //   where the data gives no value), locate(lat, lon) -> country
  // -> { report, net, defaults: [what was filled in] }
  function read(
    tables,
    {
      name = 'My network',
      unit = 'units',
      perVehicle = 26,
      parcel = false,
      currency = 'USD',
      worth = 0,
      locate = () => '',
    } = {},
  ) {
    const R = CHECK.report(name);
    const t = {};
    for (const [sheetName, sheet] of Object.entries(tables)) {
      const is = identify(sheetName, sheet.headers);
      if (!is || /^read ?me$/i.test(sheetName.trim())) {
        if (is !== null || !sheet.rows.length || /^read ?me$/i.test(sheetName.trim())) continue;
        R.warn(
          'sheet-unknown',
          `“${sheetName}” does not look like any of the tables and was skipped.`,
          `Rename it to one of: ${Object.keys(TABLES).join(', ')}.`,
        );
      } else if (t[is])
        R.warn(
          'sheet-twice',
          `“${sheetName}” also looks like the ${is} table. The first one is used.`,
          'Rename or delete one of the two.',
        );
      else t[is] = rowsOf(R, is, sheet);
    }
    for (const must of REQUIRED) {
      if (!t[must])
        R.error(
          'sheet-missing',
          `There is no ${must} table.`,
          `Add a sheet or CSV file called “${must}”: ${TABLES[must].text}`,
        );
      else if (!t[must].length && R.ok)
        R.error('sheet-empty', `The ${must} table has no rows.`, 'Add at least one row under the headers.');
    }
    if (!R.ok) return { report: R };
    const defaults = [];
    const scale = 26 / perVehicle; // the default costs are for pallets, 26 to a truck
    const x = MONEY_.rate(currency); // and in US dollars
    const cents = v => (x === 1 ? Math.round(v * scale * 100) / 100 : +(v * scale * x).toPrecision(3));
    const sign = MONEY_.sign(currency);
    const each = v => sign + (Number.isInteger(cents(v)) ? cents(v) : cents(v).toFixed(2));
    const large = v => sign + Math.round(+(v * x).toPrecision(3)).toLocaleString('en-US');

    keepApart(R, t);

    /* places */
    const nodes = [];
    const known = {};
    const unknown = [];
    const looked = [];
    const kinds = [
      ['customers', 'customer', 'C'],
      ['sites', 'site', 'W'],
      ['sources', 'source', 'S'],
    ];
    // the country most customers and sites are in, for names that exist in several
    const home = WHERE.home(
      [...t.customers.map(r => [r, r.customer]), ...t.sites.map(r => [r, r.site])]
        .slice(0, 3000)
        .map(([r, id]) => WHERE.find({ ...WHERE.line(r.city || id), ...(r.state && { state: r.state }), ...(r.country && { country: r.country }) })), // prettier-ignore
    );
    for (const [table, key, type] of kinds) {
      const off = [];
      const twice = [];
      for (const r of t[table]) {
        const id = r[key];
        const old = known[id];
        if (old) {
          if (type === 'W') twice.push(r.row);
          for (const k of ['max_days', 'orders_per_week']) if (r[k] != null) old[k] ??= r[k];
          continue;
        }
        const from = country(r.country);
        const n = { id, type, country: from, lat: r.lat, lon: r.lon };
        if (r.lat == null || r.lon == null) {
          const c = (r.city && city(r.city, from, r.state, home)) || city(id, from, r.state, home);
          if (c) {
            Object.assign(n, { lat: c.lat, lon: c.lon, country: from || c.country });
            looked.push(id);
          } else unknown.push([table, r]);
        } else if (Math.abs(r.lat) > 90 || Math.abs(r.lon) > 180) off.push(r.row);
        if (!n.country && n.lat != null) n.country = locate(n.lat, n.lon) || '';
        for (const k of ['max_days', 'orders_per_week']) if (r[k] != null) n[k] = r[k];
        nodes.push((known[id] = n));
      }
      R.rows(
        'error',
        'coordinates',
        table,
        'lat / lon',
        off,
        'not a position on the map',
        'Latitude runs from -90 to 90, longitude from -180 to 180. Check that they are not swapped.',
      );
      R.rows('error', 'duplicate', table, key, twice, 'a name used further up', 'Give every site one row.');
    }
    if (unknown.length) {
      const names = unknown.slice(0, 5).map(([, r]) => `“${r.city || r.customer || r.site || r.source}”`);
      R.error(
        'city',
        `No position for ${unknown.length === 1 ? 'one place' : `${unknown.length} places`}: ${names.join(', ')}${unknown.length > 5 ? '…' : ''}.`,
        `Add lat and lon in ${[...new Set(unknown.map(u => u[0]))].join(' and ')}, or use the name of a large city nearby. The tool knows about ${Math.round((DEFAULTS.CITIES.length + WHERE.count()) / 500) * 500} cities; the state and country columns help when two share a name.`,
      );
    }

    /* products */
    const listed = [...t.customers, ...t.sources].map(r => r.product).filter(Boolean);
    const only = listed[0] || (t.products && t.products[0] && t.products[0].product) || 'Product';
    if (t.customers.some(r => !r.product) && new Set(listed).size > 1)
      R.rows(
        'error',
        'product',
        'customers',
        'product',
        t.customers.filter(r => !r.product).map(r => r.row),
        'empty while other rows name one',
        'Name the product on every row.',
      );
    const named = new Set((t.products || []).map(p => p.product));
    const ids = t.products && t.products.length ? [...named] : [...new Set(listed.length ? listed : [only])];
    const row = id => (t.products || []).find(p => p.product === id) || {};
    const products = ids.map(id => ({
      id,
      value: row(id).value ?? (worth > 0 ? worth : cents(500)),
      capacity_use: row(id).space || 1,
      cost_factor: row(id).freight_factor || 1,
      ...(row(id).articles > 0 && { articles: row(id).articles }),
    }));
    if (named.size)
      for (const table of ['customers', 'sources'])
        R.rows(
          'error',
          'reference',
          table,
          'product',
          t[table].filter(r => r.product && !named.has(r.product)).map(r => r.row),
          'not in the products table',
          'Write it exactly as in the products table, or add it there.',
        );
    const unvalued = products.some(p => row(p.id).value == null);
    if (unvalued && !(worth > 0))
      defaults.push(`Value of ${products.length > 1 ? 'some products' : 'the product'}: ${each(500)} a unit`);

    /* customers and sites */
    const demand = t.customers.map(r => ({ customer: r.customer, product: r.product || only, qty: r.demand }));
    const local = Object.fromEntries(
      t.sites.map(r => [r.site, known[r.site] && known[r.site].lat != null ? HERE.at(known[r.site]) : null]),
    );
    const facilities = t.sites.map(r => ({
      id: r.site,
      capacity: r.capacity,
      fixed_cost: r.running_cost ?? Math.round(x * COSTS.run(r.capacity, scale, local[r.site])),
      open_cost: r.opening_cost ?? (r.runs_today ? 0 : Math.round(x * COSTS.open(r.capacity, scale))),
      close_cost: r.closing_cost ?? Math.round(x * COSTS.close(r.capacity, scale)),
      existing: r.runs_today ? 1 : 0,
      handling_cost: r.handling_cost ?? +(7 * scale * x * (local[r.site] ? local[r.site].wage : 1)).toPrecision(3),
      ...(r.min_load ? { min_load: r.min_load } : {}),
      ...(r.lease_years > 0 && r.runs_today ? { lease: Math.min(50, Math.ceil(r.lease_years)) } : {}),
      ...(r.products ? { products: r.products } : {}),
    }));
    const lacking = key => t.sites.filter(r => r[key] == null).length;
    const some = (n, of) => (n === of ? '' : ` (${n} of ${of})`);
    for (const [key, text] of [
      ['running_cost', `Running cost: ${large(350000)} a year and ${each(7)} per unit of capacity`],
      ['handling_cost', `Handling: ${each(7)} a unit`],
      ['opening_cost', `Opening a site: ${large(400000)} and ${each(9)} per unit of capacity`],
      ['closing_cost', `Closing a site: ${large(200000)} and ${each(5)} per unit of capacity`],
    ])
      if (lacking(key)) defaults.push(text + some(lacking(key), t.sites.length));
    // which places are dear and which are cheap, where that was used
    const priced = t.sites.filter(r => local[r.site] && (r.running_cost == null || r.handling_cost == null));
    if (priced.length) {
      const by = (k, r) => local[r.site][k];
      const say = (k, unit) => {
        const list = [...priced].sort((a, b) => by(k, a) - by(k, b));
        const ends = [...new Set([list[0], list[list.length - 1]])];
        return `${ends.map(r => `${sign}${(by(k, r) * x).toFixed(2)} in ${r.site.replace(/^DC /, '')}`).join(' to ')} ${unit}`;
      };
      defaults.push(
        `Those are for the US average. Rents and wages follow the place: ${say('perFoot', 'a square foot')}, ${say('perHour', 'an hour')}`,
      );
    }
    if (!t.sites.some(r => r.runs_today)) defaults.push('No site runs today, so there is no “today” to compare with');
    const total = demand.reduce((s, d) => s + d.qty, 0);
    if (!(total > 0)) R.error('demand-zero', 'All demand is zero.', 'Enter units a year in the demand column.');
    const current = [];
    const strangers = [];
    for (const r of t.customers)
      if (r.current_site) {
        if (known[r.current_site] && known[r.current_site].type === 'W') {
          if (!current.some(c => c.customer === r.customer && c.site === r.current_site))
            current.push({ customer: r.customer, site: r.current_site });
        } else strangers.push(r.row);
      }
    R.rows(
      'error',
      'reference',
      'customers',
      'current_site',
      strangers,
      'not in the sites table',
      'Write it exactly as in the sites table.',
    );

    /* sources */
    const need = id => demand.filter(d => d.product === id).reduce((s, d) => s + d.qty, 0);
    const supply = t.sources.flatMap(r =>
      (r.product ? [r.product] : ids).map(product => ({
        supplier: r.source,
        product,
        qty: r.supply ?? Math.ceil(need(product) * 3),
        ...(r.price != null ? { purchase_price: r.price } : {}),
      })),
    );
    if (t.sources.some(r => r.supply == null))
      defaults.push('Sources without a supply figure: no real limit (three times all demand)');
    const terms = {};
    for (const r of t.sources)
      if (r.contract_cost || r.min_share)
        terms[r.source] ||= {
          id: r.source,
          fixed_cost: r.contract_cost || 0,
          min_share: Math.min(100, r.min_share || 0),
        };
    for (const id of ids)
      if (need(id) > 0 && !supply.some(s => s.product === id && s.qty > 0))
        R.warn('no-source', `No source supplies “${id}”, so it cannot be delivered.`, 'Add it to a source.');

    /* transport, duties and the rest */
    const modes = (t.transport || []).map(r => ({
      id: r.mode,
      cost_per_km: r.cost_per_km || 0,
      cost_per_trip: r.cost_per_trip || 0,
      vehicle_units: r.units_per_vehicle || (r.cost_per_km || r.cost_per_trip ? perVehicle : 0),
      cost_per_unit_km: r.cost_per_unit_km || 0,
      cost_per_unit: r.cost_per_unit || 0,
      ...(r.zones ? { zones: String(r.zones) } : {}),
      min_charge: r.min_charge || 0,
      speed_km_per_day: r.km_per_day || 600,
      handling_days: r.extra_days ?? 0.5,
      ef_kg_per_km: r.co2_per_km || 0,
      ef_kg_per_unit_km: r.co2_per_unit_km || 0,
      outbound: r.to_customers ?? 1,
      ...(/^(land|sea)$/i.test(r.runs_on || '') && { over: r.runs_on.toLowerCase() }),
    }));
    const zone = /^\s*\d+(\.\d+)?\s*[:=]\s*\$?\s*\d+(\.\d+)?\s*$/; // "240: 7.9"
    for (const m of modes)
      if (m.zones && !m.zones.split(/[,;\n]+/).every(z => !z.trim() || zone.test(z)))
        R.error(
          'zones',
          `The zone prices of “${m.id}” cannot be read: ${m.zones}`,
          'Write them as distance: price, without thousands separators, such as 240: 7.9, 480: 8.4.',
        );
    if (!modes.length) {
      const times = (m, by, fields) =>
        Object.fromEntries(fields.filter(k => m[k]).map(k => [k, by === 1 ? m[k] : +(m[k] * by).toPrecision(4)]));
      const priced = m => ({
        ...m,
        ...times(m, x, ['cost_per_km', 'cost_per_trip', 'cost_per_unit', 'cost_per_unit_km', 'min_charge']),
        ...(m.zones && { zones: m.zones.replace(/(:\s*)([\d.]+)/g, (all, mark, v) => mark + +(v * x).toPrecision(4)) }),
      });
      const fit = m => ({
        ...m,
        ...(m.vehicle_units ? { vehicle_units: perVehicle } : {}),
        ...times(m, scale, ['cost_per_unit', 'cost_per_unit_km', 'ef_kg_per_unit_km']),
      });
      modes.push(...DEFAULTS.MODES.map(m => fit(priced(m))), ...(parcel ? [priced(DEFAULTS.PARCEL)] : []));
      defaults.push(
        `Transport: truck, part load, rail${parcel ? ', express and parcel' : ' and express'} at typical rates, ${perVehicle} units to a truck${parcel ? ', one unit to a parcel' : ''}`,
      );
    }
    if (!modes.some(m => +m.outbound !== 0))
      R.error(
        'outbound',
        'No transport mode can deliver to customers.',
        'Enter yes under to_customers for at least one mode.',
      );
    let duties = (t.duties || []).map(r => ({
      from_country: country(r.from_country),
      to_country: country(r.to_country),
      ...(r.product ? { product: r.product } : {}),
      rate: r.rate || 0,
      fee: r.fee || 0,
    }));
    if (!t.duties) {
      const here = new Set(nodes.map(n => n.country));
      duties = DEFAULTS.DUTIES.filter(d => here.has(d.from_country) && here.has(d.to_country)).map(d => ({
        ...d,
        fee: cents(d.fee),
      }));
      if (duties.length)
        defaults.push(
          `Duties and border fees between ${[...new Set(duties.flatMap(d => [d.from_country, d.to_country]))].join(', ')}: rough planning rates`,
        );
    }
    const refer = (table, key, fine, what) =>
      t[table] &&
      R.rows(
        'error',
        'reference',
        table,
        key,
        t[table].filter(r => !fine(r[key])).map(r => r.row),
        `not ${what}`,
        'Write the name exactly as in that table.',
      );
    refer('rates', 'from', id => known[id] && known[id].type !== 'C', 'in the sites or sources table');
    refer('rates', 'to', id => known[id] && known[id].type !== 'S', 'in the customers or sites table');
    if (t.rates) refer('rates', 'mode', m => !m || modes.some(x => x.id === m), 'a transport mode');
    refer('sizes', 'site', id => known[id] && known[id].type === 'W', 'in the sites table');
    refer('offers', 'site', id => known[id] && known[id].type === 'W', 'in the sites table');
    let season = null;
    if (t.months && t.months.length) {
      const units = Array(12).fill(0);
      const odd = [];
      for (const r of t.months) {
        const m = /^\d+$/.test(r.month) ? +r.month - 1 : MONTHS.indexOf(plain(r.month).slice(0, 3));
        if (m >= 0 && m < 12) units[m] += r.demand;
        else odd.push(r.row);
      }
      R.rows('error', 'month', 'months', 'month', odd, 'not a month', 'Use Jan to Dec or 1 to 12.');
      const all = units.reduce((a, b) => a + b, 0);
      if (all > 0) season = units.map(u => Math.round((u / all) * 12000) / 1000);
    }
    if (!R.ok) return { report: R };
    if (x !== 1 && defaults.length)
      defaults.push(
        `Those values are converted from US dollars at ${sign}${x.toFixed(2)}, the Federal Reserve’s rate of 18 December 2026`,
      );
    if (looked.length)
      defaults.push(
        `Position of ${looked.length === nodes.length ? 'every place' : `${looked.length} of ${nodes.length} places`}: looked up by city`,
      );
    return {
      report: R,
      defaults,
      unvalued, // the data does not say what a unit is worth
      net: {
        name,
        unit,
        ...(currency !== 'USD' && { currency }),
        nodes,
        products,
        modes,
        duties,
        facilities,
        supply,
        demand,
        ...(Object.keys(terms).length ? { sources: Object.values(terms) } : {}),
        ...(current.length ? { current } : {}),
        ...(t.rates && t.rates.length ? { rates: t.rates.map(({ row: _, ...r }) => r) } : {}),
        ...(t.sizes && t.sizes.length
          ? {
              sizes: t.sizes.map(r => ({
                site: r.site,
                size: r.size,
                capacity: r.capacity,
                fixed_cost: r.running_cost,
                open_cost: r.opening_cost || 0,
                ...(r.handling_cost != null && { handling_cost: r.handling_cost }),
              })),
            }
          : {}),
        ...(t.offers && t.offers.length
          ? {
              offers: t.offers.map(r => ({
                site: r.site,
                name: r.provider || '',
                price: r.price,
                fee: r.fee || 0,
                once: r.one_off || 0,
                capacity: r.capacity || 0,
              })),
            }
          : {}),
        ...(season ? { season } : {}),
      },
    };
  }
  return { TABLES, tables, REQUIRED, COSTS, sheets, blank, csv, decode, identify, rows: rowsOf, read, city, country };
})();
if (typeof module !== 'undefined') module.exports = TEMPLATE;
