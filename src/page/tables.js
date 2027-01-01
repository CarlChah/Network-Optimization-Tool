// Everything on the map as plain tables, for reading and for editing many rows quickly.
APP.tables = (() => {
  const { $, S, change, net, facility, ofType, demandOf, modeOf, short, sum, shown } = APP;
  const { escape, number, money, price } = CHARTS;
  const place = APP.place;
  let tab = 'sites';
  const TABS = {
    sites: 'Warehouses',
    customers: 'Customers',
    sources: 'Sources',
    lanes: 'Lanes',
    products: 'Products',
    modes: 'Transport',
    duties: 'Duties',
  };
  // the reference tables: column, heading, type, and how it holds a distance (@ is its unit)
  const PLAIN = {
    products: [
      ['id', 'Product', 'name'],
      ['value', 'Value ($)'],
      ['capacity_use', 'Space per unit'],
      ['cost_factor', 'Part-load price factor'],
      ['articles', 'Articles in it (0 = as under Rules)'],
    ],
    modes: [
      ['id', 'Mode', 'name'],
      ['cost_per_km', '$ per vehicle @', '', 'per'],
      ['cost_per_trip', '$ per vehicle trip'],
      ['vehicle_units', 'Units per vehicle'],
      ['cost_per_unit_km', '$ per unit @', '', 'per'],
      ['cost_per_unit', '$ per unit'],
      ['zones', '$ per unit by @ (240: 7.9, 480: 8.4)', 'text', 'zones'],
      ['min_charge', 'Least per shipment ($)'],
      ['speed_km_per_day', '@ a day', '', 'far'],
      ['handling_days', 'Extra days'],
      ['ef_kg_per_km', 'kg CO₂ per vehicle @', '', 'per'],
      ['ef_kg_per_unit_km', 'kg CO₂ per unit @', '', 'per'],
      ['outbound', 'Delivers to customers', 'yes'],
      ['over', 'Runs on (land, sea or empty for both)', 'text'],
    ],
    duties: [
      ['from_country', 'From', 'text'],
      ['to_country', 'To', 'text'],
      ['product', 'Product (empty = all)', 'text'],
      ['rate', 'Rate (0.1 = 10%)'],
      ['fee', 'Fee per unit ($)'],
    ],
  };

  const table = (head, rows) =>
    `<table><thead><tr>${head.map(h => (h[0] === '#' ? `<th class="num">${MONEY.words(h.slice(1))}</th>` : `<th>${MONEY.words(h)}</th>`)).join('')}</tr></thead><tbody>${rows
      .map(
        r => `<tr>${r.map((c, i) => `<td${head[i][0] === '#' ? ' class="num"' : ''}>${c ?? ''}</td>`).join('')}</tr>`,
      )
      .join('')}</tbody></table>`;
  const pick = id => `<button class="link" data-pick="${escape(id)}" data-f="n ${escape(id)}">${escape(id)}</button>`;
  const input = (id, k, v, step) =>
    `<input type="number" min="0" step="${step}" data-edit="${k}" data-id="${escape(id)}" data-f="${k} ${escape(id)}" value="${v ?? 0}" aria-label="${escape(id)} ${k.replace(/_/g, ' ')}">`;
  const MODES = { auto: 'Model decides', open: 'Keep open', closed: 'Close' };

  const BODY = {
    sites() {
      const p = shown();
      return table(
        [
          'Warehouse',
          'Status',
          'In this plan',
          '#Throughput',
          '#Full',
          '#Customers',
          '#Stock',
          '#Capacity a year',
          '#Running cost ($)',
          '#Handling ($)',
          '#Cost to open ($)',
          '#Cost to close ($)',
          '#Lease left (years)',
        ],
        net().facilities.map(f => {
          const s = p && p.sites[f.id];
          const status = `<select data-edit="mode" data-id="${escape(f.id)}" data-f="mode ${escape(f.id)}" aria-label="${escape(f.id)} status">${Object.entries(
            MODES,
          )
            .map(([v, t]) => `<option value="${v}" ${modeOf(f.id) === v ? 'selected' : ''}>${t}</option>`)
            .join('')}</select>`;
          const role = !s
            ? ''
            : s.offline
              ? 'Down'
              : s.open
                ? (s.existing ? 'Keeps running' : 'Opens') + (s.size === 'as listed' ? '' : `, ${escape(s.size)}`)
                : s.existing
                  ? 'Closes'
                  : 'Not used';
          const on = s && s.open;
          return [
            ...[
              pick(f.id),
              status,
              role,
              on ? number(s.units) : '',
              on ? number(s.used * 100) + '%' : '',
              on ? s.customers : '',
              on ? number(s.stock) : '',
            ],
            ...[
              input(f.id, 'capacity', f.capacity, 5000),
              input(f.id, 'fixed_cost', f.fixed_cost, 50000),
              input(f.id, 'handling_cost', f.handling_cost, 0.1),
            ],
            ...[input(f.id, 'open_cost', f.open_cost, 50000), input(f.id, 'close_cost', f.close_cost, 50000)],
            +f.existing ? input(f.id, 'lease', f.lease, 1) : '',
          ];
        }),
      );
    },
    customers() {
      const p = shown();
      const serve = p ? Object.fromEntries(ANALYSIS.costToServe(p).map(r => [r.id, r])) : {};
      return table(
        [
          'Customer',
          '#Demand a year',
          '#Delivered',
          'Served from',
          '#Days',
          '#' + APP.far().title,
          '#Cost to serve, each',
          '#Cost to serve a year',
          '#Promised days',
        ],
        ofType('C').map(n => {
          const c = p && p.customers[n.id];
          const r = serve[n.id];
          return [
            ...[pick(n.id), input(n.id, 'demand', Math.round(demandOf(n.id)), 500), c ? number(c.served) : ''],
            ...[
              c ? c.from.map(CHARTS.short).join(', ') || 'Not served' : '',
              c && c.days != null ? number(c.days, 1) : '',
              c && c.km != null ? number(APP.far().show.far(c.km)) : '',
            ],
            ...[r ? price(r.each) : '', r ? money(r.cost) : '', input(n.id, 'max_days', n.max_days || 0, 0.5)],
          ];
        }),
      );
    },
    sources() {
      const p = shown();
      const cell = (s, i, k, step) =>
        `<input type="number" min="0" step="${step}" data-edit="${k}" data-row="${i}" data-f="${k} ${i}" value="${s[k] ?? ''}" aria-label="${escape(s.supplier + ' ' + s.product)} ${k}">`;
      const used = s =>
        sum(
          p.lanes.filter(l => l.from === s.supplier && l.product === s.product),
          l => l.qty,
        );
      return table(
        ['Source', 'Product', '#Can supply a year', '#Price ($)', '#Used'],
        net().supply.map((s, i) => [
          pick(s.supplier),
          escape(s.product),
          cell(s, i, 'qty', 1000),
          cell(s, i, 'purchase_price', 5),
          p ? number(used(s)) : '',
        ]),
      );
    },
    lanes() {
      const p = shown();
      const rows = p ? [...p.lanes].sort((a, b) => b.qty - a.qty) : [];
      const closed = S.scenario.blocked;
      return (
        (closed.length
          ? `<p class="hint">Closed by you: ${closed.map(b => `<button class="chip" data-lane="${escape(b)}" title="Reopen">${b.split('|').map(CHARTS.short).join(' to ')} ×</button>`).join(' ')}</p>`
          : '') +
        table(
          ['From', 'To', 'Product', 'By', '#Units', '#' + APP.far().title, '#Days', '#Freight each', ''],
          rows.map(l => [
            ...[
              escape(l.from),
              escape(l.to),
              escape(l.product),
              escape(l.mode),
              number(l.qty),
              number(APP.far().show.far(l.km)),
              number(l.days, 1),
              price(l.freight, l.freight < 10 ? 2 : 0),
            ],
            `<button class="btn small" data-lane="${escape(l.from + '|' + l.to)}">Close</button>`,
          ]),
        )
      );
    },
  };
  for (const name of Object.keys(PLAIN))
    BODY[name] = () => {
      const far = APP.far();
      const title = ([, heading, , how]) => MONEY.words(heading.replace('@', how === 'per' ? far.one : far.unit));
      const cell = (r, i, c) => {
        const [k, , type, how] = c;
        const v = how && r[k] != null ? far.show[how](r[k]) : r[k];
        const at = `data-table="${name}" data-row="${i}" data-col="${k}" data-f="${name} ${i} ${k}" aria-label="${escape(`${r.id || ''} ${title(c)}`)}"`;
        if (type === 'yes') return `<input type="checkbox" ${at} ${+r[k] !== 0 ? 'checked' : ''}>`;
        return type
          ? `<input type="text" ${at} value="${escape(v ?? '')}">`
          : `<input type="number" min="0" step="any" ${at} value="${escape(v ?? '')}">`;
      };
      const drop = i => `<button class="x" data-drop-row="${i}" aria-label="Remove this row">×</button>`;
      return (
        table(
          [...PLAIN[name].map(c => (c[2] ? '' : '#') + title(c)), ''],
          (net()[name] || []).map((r, i) => [...PLAIN[name].map(c => cell(r, i, c)), drop(i)]),
        ) +
        `<button class="btn small" data-add-row>Add a ${{ products: 'product', modes: 'transport mode', duties: 'duty' }[name]}</button>` +
        (name === 'modes'
          ? '<p class="hint">A mode can charge per vehicle, per unit, or both. The cheapest one is used on every lane; small orders pay for the empty part of a truck.</p>'
          : '')
      );
    };

  function render(body) {
    const old = body.querySelector('.table-wrap');
    const at = [old ? old.scrollLeft : 0, old ? old.scrollTop : 0];
    const focus = body.contains(document.activeElement) && document.activeElement.dataset.f;
    const unit = APP.far().unit;
    const units = !['customers', 'lanes', 'modes'].includes(tab)
      ? ''
      : `<label class="unit">Distances in <select data-distance data-f="distance">${['miles', 'km']
          .map(u => `<option${u === unit ? ' selected' : ''}>${u}</option>`)
          .join('')}</select></label>`;
    body.innerHTML = `<div class="chips tabs-small">${Object.entries(TABS)
      .map(([k, t]) => `<button class="chip" data-tab="${k}" aria-pressed="${tab === k}">${t}</button>`)
      .join('')}${units}</div><div class="table-wrap">${BODY[tab]()}</div>`;
    const now = body.querySelector('.table-wrap');
    [now.scrollLeft, now.scrollTop] = at;
    const again = focus && [...body.querySelectorAll('[data-f]')].find(e => e.dataset.f === focus);
    if (again) again.focus();
  }
  const show = name => {
    tab = name;
    APP.dashboard.show('tables');
  };

  const rename = (list, key, from, to) => (list || []).forEach(r => r[key] === from && (r[key] = to));
  $('#dock').addEventListener('change', e => {
    const { edit, id, row, table: name, col } = e.target.dataset;
    const t = e.target;
    if (t.dataset.distance != null) return APP.speak(t.value);
    if (name) {
      const old = net()[name][row][col];
      const how = PLAIN[name].find(c => c[0] === col)[3];
      const as = how ? APP.far().read[how] : v => v;
      const v =
        t.type === 'checkbox'
          ? t.checked
            ? 1
            : 0
          : as(t.type === 'number' ? Math.max(0, +t.value || 0) : t.value.trim());
      if (col === 'id' && (!v || net()[name].some(r => r.id === v))) return (t.value = old);
      change(
        `Changed ${TABS[name].toLowerCase()}`,
        s => {
          s.net[name][row][col] = v;
          if (name === 'products' && col === 'id')
            for (const k of ['demand', 'supply', 'duties']) rename(s.net[k], 'product', old, v);
        },
        { panels: true },
      );
      return;
    }
    if (!edit) return;
    if (edit === 'mode') return place.setMode(id, t.value);
    const v = Math.max(0, +t.value || 0);
    change(`Changed ${short(id || net().supply[row].supplier)}`, () => {
      if (row) net().supply[row][edit] = v;
      else if (edit === 'demand') place.setDemand(id, v);
      else if (edit === 'max_days') APP.node(id).max_days = v || undefined;
      else facility(id)[edit] = v;
    });
    place.renderInspector();
  });
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tab) show(b.dataset.tab);
    if (b.dataset.lane) place.toggleLane(b.dataset.lane);
    if (b.dataset.addRow != null)
      change(`Added a row to ${TABS[tab].toLowerCase()}`, s => {
        const list = (s.net[tab] ||= []);
        let n = list.length + 1;
        while (list.some(r => r.id === `New ${n}`)) n++;
        if (tab === 'products') list.push({ id: `New ${n}`, value: 500, capacity_use: 1, cost_factor: 1 });
        if (tab === 'modes')
          list.push({
            id: `New ${n}`,
            cost_per_unit_km: 0.15,
            cost_per_unit: 20,
            speed_km_per_day: 600,
            handling_days: 0.5,
            ef_kg_per_unit_km: 0.07,
            outbound: 1,
          });
        if (tab === 'duties') list.push({ from_country: '', to_country: '', rate: 0.1, fee: 0 });
      });
    if (b.dataset.dropRow) {
      const row = net()[tab][b.dataset.dropRow];
      if (tab !== 'duties' && net()[tab].length < 2) return;
      change(`Removed ${row.id || 'a duty'}`, s => {
        s.net[tab].splice(+b.dataset.dropRow, 1);
        if (tab === 'products')
          for (const k of ['demand', 'supply']) s.net[k] = s.net[k].filter(r => r.product !== row.id);
      });
    }
  });
  return { render, show };
})();
