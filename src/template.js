// The Excel workbook for a network: writes one from what is on the map, and reads one back with checks
// that say exactly what to fix.
const TEMPLATE = (() => {
  const CHECK = typeof UPLOAD_CHECK !== 'undefined' ? UPLOAD_CHECK : require('./validate.js');
  const DEFAULTS = typeof SAMPLES !== 'undefined' ? SAMPLES : require('./samples.js');
  // sheet -> [column, meaning, 'text' | 'number', required]
  const SHEETS = {
    nodes: [
      ['id', 'Name of the place, unique', 'text', 1],
      ['type', 'S = source (plant, supplier, port), W = site (warehouse or DC), C = customer', 'text', 1],
      ['country', 'Two-letter code, used for duties', 'text'],
      ['lat', 'Latitude in decimal degrees, for example 43.65', 'number', 1],
      ['lon', 'Longitude in decimal degrees, for example -79.38', 'number', 1],
    ],
    facilities: [
      ['id', 'A site from the nodes sheet (type W)', 'text', 1],
      ['capacity', 'Capacity a year', 'number', 1],
      ['fixed_cost', 'Cost a year to run it ($)', 'number', 1],
      ['open_cost', 'One-off cost to open it ($)', 'number'],
      ['close_cost', 'One-off cost to close it ($)', 'number'],
      ['existing', '1 if it runs today, 0 for a candidate', 'number'],
      ['handling_cost', 'Cost per unit handled ($)', 'number'],
    ],
    demand: [
      ['customer', 'A customer from the nodes sheet (type C)', 'text', 1],
      ['product', 'A product', 'text', 1],
      ['qty', 'Units a year', 'number', 1],
    ],
    supply: [
      ['supplier', 'A source from the nodes sheet (type S)', 'text', 1],
      ['product', 'A product it supplies', 'text', 1],
      ['qty', 'Units it can supply a year', 'number', 1],
      ['purchase_price', 'Price per unit at the source ($)', 'number'],
    ],
    products: [
      ['id', 'Product or product family', 'text', 1],
      ['value', 'Value per unit ($), for duties and stock in transit', 'number'],
      ['capacity_use', 'Capacity one unit takes up at a site (1 = one pallet position)', 'number'],
      ['cost_factor', 'Freight cost vs a standard unit (1 = same)', 'number'],
    ],
    modes: [
      ['id', 'Transport mode, for example truck or rail', 'text', 1],
      ['cost_per_unit_km', 'Freight cost per unit per km ($)', 'number', 1],
      ['cost_per_unit', 'Flat cost per unit and trip ($), for example rail drayage', 'number'],
      ['speed_km_per_day', 'Distance covered a day', 'number'],
      ['handling_days', 'Days added to every trip', 'number'],
      ['ef_kg_per_unit_km', 'CO2 per unit per km (kg)', 'number'],
      ['outbound', '1 if it can deliver to customers, 0 if it only feeds sites', 'number'],
    ],
    duties: [
      ['from_country', 'Country shipped from', 'text', 1],
      ['to_country', 'Country shipped to', 'text', 1],
      ['product', 'Only this product (blank = all)', 'text'],
      ['rate', 'Duty as a share of value (0.25 = 25%)', 'number'],
      ['fee', 'Border fee per unit ($)', 'number'],
    ],
  };
  const REQUIRED = ['nodes', 'facilities', 'demand', 'supply'];

  function sheets(net) {
    const rows = {
      nodes: net.nodes,
      facilities: net.facilities,
      demand: net.demand,
      supply: net.supply,
      products: net.products,
      modes: net.modes,
      duties: net.duties || [],
    };
    return [
      ...Object.entries(SHEETS).map(([name, cols]) => ({
        name,
        headers: cols.map(c => c[0]),
        rows: rows[name].map(r => cols.map(c => r[c[0]] ?? '')),
        widths: cols.map((c, i) => (i ? 14 : 24)),
      })),
      {
        name: 'Read_me',
        headers: ['Sheet / column', 'What to enter'],
        widths: [30, 90],
        rows: [
          [
            '',
            'Replace the rows with your own network. Any unit works (pallets, cases, tonnes) as long as demand, supply and capacity share it.',
          ],
          ...Object.entries(SHEETS).flatMap(([s, cols]) => [
            [s, REQUIRED.includes(s) ? 'Required' : 'Optional'],
            ...cols.map(c => ['  ' + c[0], c[1]]),
          ]),
          ['', 'Distances are straight lines times 1.2 for roads.'],
        ],
      },
    ];
  }

  const nodeType = v => {
    const s = String(v ?? '')
      .trim()
      .toLowerCase();
    return /^(s|source|supplier|plant|port|factory)$/.test(s)
      ? 'S'
      : /^(w|dc|warehouse|site|facility)$/.test(s)
        ? 'W'
        : /^(c|customer|client|market|store)$/.test(s)
          ? 'C'
          : null;
  };

  function table(R, name, sheet) {
    const spec = SHEETS[name],
      { col } = CHECK.columns(
        R,
        name,
        sheet.headers,
        spec.map(c => ({ key: c[0], label: c[0], required: !!c[3] })),
        { extraOk: true },
      );
    if (!R.ok) return [];
    const bad = {},
      out = [];
    sheet.rows.forEach((row, i) => {
      if (!Object.values(row).some(v => !CHECK.blank(v))) return;
      const o = { _row: i + 2 };
      for (const [key, , type, required] of spec) {
        if (!col[key]) continue;
        const raw = row[col[key]];
        if (CHECK.blank(raw)) {
          if (required) (bad[key] = bad[key] || []).push(i + 2);
          continue;
        }
        if (type === 'text') {
          o[key] = String(raw).trim();
          continue;
        }
        const n = CHECK.num(raw);
        if (!Number.isFinite(n) || (n < 0 && key !== 'lat' && key !== 'lon')) (bad[key] = bad[key] || []).push(i + 2);
        else o[key] = n;
      }
      out.push(o);
    });
    for (const [key, rows] of Object.entries(bad))
      R.rows(
        'error',
        'value',
        name,
        key,
        rows,
        'missing, not a number, or negative',
        'Fill in the cell with a valid value.',
      );
    return out;
  }

  // workbook: { sheetName: { headers, rows: [{ header: value }] } } -> { report, net }
  function read(workbook, name) {
    const R = CHECK.report(name),
      find = s => Object.keys(workbook).find(n => CHECK.norm(n) === s),
      t = {};
    for (const s of Object.keys(SHEETS)) {
      const hit = find(s);
      if (hit) t[s] = table(R, s, workbook[hit]);
      else if (REQUIRED.includes(s))
        R.error('sheet-missing', `No "${s}" sheet.`, 'Keep the sheet names from the template.');
    }
    if (!R.ok) return { report: R };
    const seen = new Set(),
      repeated = [],
      unknownType = [],
      offMap = [];
    for (const n of t.nodes) {
      n.type = nodeType(n.type);
      if (!n.type) unknownType.push(n._row);
      if (seen.has(n.id)) repeated.push(n._row);
      seen.add(n.id);
      if (Math.abs(n.lat) > 90 || Math.abs(n.lon) > 180) offMap.push(n._row);
    }
    R.rows(
      'error',
      'type',
      'nodes',
      'type',
      unknownType,
      'not S, W or C',
      'Use S for a source, W for a site and C for a customer.',
    );
    R.rows('error', 'duplicate', 'nodes', 'id', repeated, 'a name used above', 'Give every place its own name.');
    R.rows(
      'error',
      'coordinates',
      'nodes',
      'lat / lon',
      offMap,
      'not a valid position',
      'Latitude runs from -90 to 90 and longitude from -180 to 180.',
    );
    if (!t.products || !t.products.length)
      t.products = [...new Set(t.demand.map(d => d.product))].map(id => ({
        id,
        value: 100,
        capacity_use: 1,
        cost_factor: 1,
      }));
    if (!t.modes || !t.modes.length) t.modes = structuredClone(DEFAULTS.MODES);
    if (!t.modes.some(m => m.outbound !== 0))
      R.error('outbound', 'No transport mode can deliver to customers.', 'Set outbound to 1 for at least one mode.');
    const names = type => new Set(t.nodes.filter(n => n.type === type).map(n => n.id)),
      products = new Set(t.products.map(p => p.id));
    const refer = (sheet, key, set, what) =>
      R.rows(
        'error',
        'reference',
        sheet,
        key,
        t[sheet].filter(r => !set.has(r[key])).map(r => r._row),
        `not ${what}`,
        'Use the name exactly as it is written in that sheet.',
      );
    refer('facilities', 'id', names('W'), 'a site (type W) in the nodes sheet');
    refer('demand', 'customer', names('C'), 'a customer (type C) in the nodes sheet');
    refer('supply', 'supplier', names('S'), 'a source (type S) in the nodes sheet');
    refer('demand', 'product', products, 'in the products sheet');
    refer('supply', 'product', products, 'in the products sheet');
    const listed = new Set(t.facilities.map(f => f.id)),
      bare = [...names('W')].filter(w => !listed.has(w));
    if (bare.length)
      R.error(
        'facility',
        `No row in the facilities sheet for ${bare.slice(0, 5).join(', ')}.`,
        'Add capacity and fixed cost for every site.',
      );
    if (!R.ok) return { report: R };
    const clean = rows => (rows || []).map(({ _row, ...r }) => r);
    return {
      report: R,
      net: {
        name,
        unit: 'units',
        nodes: clean(t.nodes).map(n => ({ country: '', ...n })),
        products: clean(t.products),
        modes: clean(t.modes),
        duties: clean(t.duties),
        facilities: clean(t.facilities).map(f => ({
          open_cost: 0,
          close_cost: 0,
          existing: 0,
          handling_cost: 0,
          ...f,
        })),
        supply: clean(t.supply),
        demand: clean(t.demand),
      },
    };
  }
  return { sheets, read, SHEETS };
})();
if (typeof module !== 'undefined') module.exports = TEMPLATE;
