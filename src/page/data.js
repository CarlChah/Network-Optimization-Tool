// Your own data in and out: what is needed, the workbook to fill in, reading files or pasted cells with a report that
// says what to fix, a look at the network before it is used, and the plan as a workbook.
APP.data = (() => {
  const { $, S, net, goals, sum, ready } = APP;
  const { escape, number, MONTHS } = CHARTS;
  const { TABLES } = TEMPLATE;
  const CHECK = UPLOAD_CHECK;
  const box = $('#data');
  let tab = 'customers';
  let settings = {}; // the choices from the start screen, for the network that comes in
  let given = null; // the tables read so far, by name, and what came out of them
  let result = null;
  let unit = 'pallets';
  let perVehicle = 26;

  /* ---------------- files out ---------------- */
  // a page shown inside Claude may not start downloads itself: there the viewer offers the file
  const viewer = window.claude && window.claude.use ? window.claude.use('downloads') : null;
  async function save(name, blob) {
    const offer = viewer && (await viewer);
    if (offer) return offer.save({ filename: name, data: blob }).catch(() => {}); // declined
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  const workbook = (name, sheets) =>
    save(
      name,
      new Blob([XLSX_MIN.write(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
  const project = () =>
    save(
      'network-study.json',
      new Blob([JSON.stringify({ tool: 'network-optimization', scenario: S.scenario, saved: S.saved })], {
        type: 'application/json',
      }),
    );

  /* ---------------- the dialog ---------------- */
  function requirements() {
    const t = TABLES[tab];
    const names = Object.keys(TABLES);
    const must = names.filter(n => TABLES[n].required);
    const chip = n => `<button class="chip" data-table="${n}" aria-pressed="${n === tab}">${n}</button>`;
    return `<div class="need"><p class="chips"><b>Needed</b> ${must.map(chip).join('')} <b>Optional</b> ${names
      .filter(n => !must.includes(n))
      .map(chip)
      .join('')}</p>
      <p>${t.text}</p>
      <div class="table-wrap"><table><thead><tr><th>Column</th><th></th><th>What to enter</th><th>Example</th><th>If you leave it out</th></tr></thead><tbody>${t.columns
        .map(
          ([c, , required, text, example, without]) =>
            `<tr><td><code>${c}</code></td><td>${required ? '<em class="must">required</em>' : '<span class="hint">optional</span>'}</td><td>${text}</td><td><code>${escape(example)}</code></td><td>${required ? '' : escape(without)}</td></tr>`,
        )
        .join('')}</tbody></table></div></div>`;
  }
  const issues = (list, cls) =>
    `<ol class="${cls}">${list.map(i => `<li><b>${escape(i.text)}</b>${i.fix ? `<span>${escape(i.fix)}</span>` : ''}</li>`).join('')}</ol>`;
  function report() {
    if (!result) return '';
    const { report: R, net: n, defaults } = result;
    const names = Object.keys(given);
    const read = names.length
      ? `Read: ${names.map(x => `${escape(x)} (${given[x].rows.length} rows)`).join(', ')}.`
      : '';
    const adjusted =
      R.warnings.length || R.notes.length
        ? `<details><summary>${R.warnings.length + R.notes.length} things adjusted</summary>${issues([...R.warnings, ...R.notes.map(text => ({ text }))], 'issues soft')}</details>`
        : '';
    if (!n)
      return `<div class="outcome bad"><h3>${R.errors.length === 1 ? 'One thing' : R.errors.length + ' things'} to fix</h3><p class="hint">${read} Fix the file and drop it again; tables that were fine are kept.</p>${issues(R.errors, 'issues')}${adjusted}</div>`;
    const of = type => n.nodes.filter(x => x.type === type).length;
    const facts = [
      [number(of('C')), 'customers'],
      [number(of('W')), `sites, ${n.facilities.filter(f => f.existing).length} running today`],
      [number(of('S')), 'sources'],
      [number(sum(n.demand, d => d.qty)), `${escape(unit)} of demand a year`],
      [number(sum(n.facilities, f => f.capacity)), 'capacity a year'],
    ];
    return `<div class="outcome good"><h3>Your network is ready</h3><div class="look"><canvas data-preview></canvas><div>
        <div class="tiles">${facts.map(([v, t]) => `<div class="tile"><span class="value">${v}</span><span class="sub">${t}</span></div>`).join('')}</div>
        <div class="knobs"><label>One unit is a <input type="text" data-unit value="${escape(unit)}" maxlength="20" aria-label="Unit"></label><label>Units on a full truck <input type="number" data-per min="1" step="1" value="${perVehicle}"></label></div>
        ${defaults.length ? `<h4>Filled in for you</h4><ul class="issues soft">${defaults.map(d => `<li>${escape(d)}</li>`).join('')}</ul><p class="hint">Everything can be changed in the tables later.</p>` : ''}${adjusted}</div></div>
      <div class="actions"><span class="hint">${read}</span><button class="btn" data-again>Start over</button><button class="btn primary large" data-use>Use this network</button></div></div>`;
  }
  function render() {
    box.innerHTML = `<div class="sheet-in">
      <header><div><h2 class="big">Your own data</h2><p>Three short tables are enough: customers, sites and sources. Files are read in your browser and stay on your computer.</p></div><button class="x" data-close aria-label="Close">×</button></header>
      <div class="steps">
        <div><h3><i>1</i> Get the workbook</h3><p>Every column is explained inside.</p><div class="actions"><button class="btn" data-get="blank">Empty, one example row each</button><button class="btn" data-get="map"${net().nodes.length ? '' : ' disabled'}>Filled with the map on screen</button></div></div>
        <div><h3><i>2</i> Fill it in</h3><p>City names are enough for places the tool knows. Your own exports work too: common column names are recognized.</p></div>
        <div><h3><i>3</i> Bring it back</h3><label class="drop" id="drop"><input type="file" id="file" multiple accept=".xlsx,.csv,.tsv,.txt,.json" class="hidden-input"><b>Drop an Excel file or CSVs here</b><span>or click to choose. You can also copy cells in Excel and paste them here with Ctrl+V.</span></label></div>
      </div>
      <div id="outcome">${report()}</div>
      <h3>What is needed</h3>${requirements()}
      <footer><span class="hint">A saved study (.json) opens here as well.</span><button class="btn" data-get="project"${net().nodes.length ? '' : ' disabled'}>Save this study as a file</button></footer></div>`;
    const c = box.querySelector('[data-preview]');
    if (c) NetworkMap.preview(c, APP.BASEMAP, result.net);
  }
  function open(more = {}) {
    settings = more;
    given = result = null;
    if (!box.open) box.showModal();
    render();
  }

  // a lost sale costs about twice what the goods are worth, whatever a unit is
  function lostSale(n) {
    const value = Object.fromEntries(n.products.map(p => [p.id, +p.value || 0]));
    const average =
      sum(n.demand, d => d.qty * value[d.product]) /
      Math.max(
        1,
        sum(n.demand, d => d.qty),
      );
    return +(2 * average || MODEL.GOALS.lostSale).toPrecision(2);
  }

  /* ---------------- files in ---------------- */
  function understand(name) {
    result = TEMPLATE.read(given, {
      name,
      unit,
      perVehicle,
      locate: (lat, lon) => NetworkMap.countryAt(APP.BASEMAP, lat, lon),
    });
    render();
    const at = box.querySelector('#outcome');
    if (at) at.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function take(files) {
    const R = CHECK.report('');
    given ||= {};
    let name = 'My network';
    for (const file of files) {
      const ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1];
      if (!CHECK.file(R, file.name, file.size, ['xlsx', 'csv', 'tsv', 'txt', 'json'])) continue;
      const base = file.name.replace(/\.[a-z0-9]+$/i, '');
      try {
        if (/json/i.test(ext)) return openStudy(await file.text());
        if (/xlsx/i.test(ext)) {
          name = base;
          const sheets = await XLSX_MIN.read(await file.arrayBuffer());
          for (const [k, v] of Object.entries(sheets)) keepTable(k, v);
        } else keepTable(base, TEMPLATE.csv(await file.text()));
      } catch (err) {
        CHECK.unreadable(R, file.name, err);
      }
    }
    if (!R.ok) {
      result = { report: R };
      return render();
    }
    understand(name);
  }
  // a table that arrives again replaces the earlier one of the same kind
  function keepTable(name, table) {
    if (!table || !table.headers || !table.headers.some(h => String(h ?? '').trim())) return;
    const is = TEMPLATE.identify(name, table.headers);
    given[is && !/^read ?me$/i.test(name.trim()) ? is : name] = table;
  }
  function openStudy(text) {
    let study = null;
    try {
      study = JSON.parse(text);
    } catch {
      /* reported below */
    }
    const n = study && study.scenario && study.scenario.net;
    if (!n || !['nodes', 'facilities', 'demand', 'supply', 'products', 'modes'].every(k => Array.isArray(n[k]))) {
      const R = CHECK.report('');
      R.error(
        'study',
        'This .json file is not a study saved by this tool.',
        'Choose a file made with “Save this study as a file”.',
      );
      result = { report: R };
      return render();
    }
    box.close();
    S.saved = Array.isArray(study.saved) ? study.saved : [];
    const { goals: g, longTerm, ...rest } = study.scenario;
    APP.load(
      APP.fresh(n, { ...rest, goals: { ...MODEL.GOALS, ...g }, longTerm: { ...APP.LONG_TERM, ...longTerm } }),
      'Opened your study',
    );
  }

  box.addEventListener('click', e => {
    if (e.target === box) return box.close();
    const b = e.target.closest('button');
    if (!b) return;
    const { table, get } = b.dataset;
    if (b.dataset.close != null) box.close();
    if (table) {
      tab = table;
      const at = box.scrollTop;
      render();
      box.scrollTop = at;
    }
    if (get === 'blank') workbook('network-data.xlsx', TEMPLATE.blank());
    if (get === 'map') workbook('network-data.xlsx', TEMPLATE.sheets(net()));
    if (get === 'project') project();
    if (b.dataset.again != null) {
      given = result = null;
      render();
    }
    if (b.dataset.use != null) {
      box.close();
      const chosen = APP.panels.goalsOf(settings.goals || {}, result.net);
      const own = { ...settings, goals: { ...MODEL.GOALS, ...chosen, lostSale: lostSale(result.net) } };
      APP.load(APP.fresh(result.net, own), 'Here is the best plan for your network');
    }
  });
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'file') {
      take([...t.files]);
      return;
    }
    if (t.dataset.unit != null) unit = t.value.trim() || 'units';
    if (t.dataset.per != null) perVehicle = Math.max(1, Math.round(+t.value) || 26);
    if (t.dataset.unit != null || t.dataset.per != null) understand(result.net.name);
  });
  for (const type of ['dragover', 'dragleave', 'drop'])
    box.addEventListener(type, e => {
      e.preventDefault();
      const drop = box.querySelector('#drop');
      if (drop) drop.classList.toggle('over', type === 'dragover');
      if (type === 'drop' && e.dataTransfer.files.length) take([...e.dataTransfer.files]);
    });
  // cells copied from a spreadsheet: the headers say which table they are
  box.addEventListener('paste', e => {
    if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== 'file') return;
    const text = e.clipboardData.getData('text');
    if (!text.trim()) return;
    e.preventDefault();
    given ||= {};
    keepTable('pasted cells', TEMPLATE.csv(text));
    understand('My network');
  });
  // a file dropped anywhere on the page opens the dialog
  for (const type of ['dragover', 'drop'])
    document.addEventListener(type, e => {
      if (!e.dataTransfer || ![...e.dataTransfer.types].includes('Files') || box.open) return;
      e.preventDefault();
      if (type === 'drop') {
        if ($('#start').open) $('#start').close();
        open();
        take([...e.dataTransfer.files]);
      }
    });
  $('#openData').addEventListener('click', () => open());

  /* ---------------- the plan as a workbook ---------------- */
  function exportPlan() {
    if (!ready()) return;
    const p = S.plan;
    const r = v => Math.round(v * 100) / 100;
    const serve = Object.fromEntries(ANALYSIS.costToServe(p).map(x => [x.id, x]));
    const today = S.today && S.today.lanes ? S.today : null;
    const then = label => (today ? r((today.terms.find(t => t.label === label) || { cost: 0 }).cost) : '');
    const role = s =>
      s.offline ? 'down' : s.open ? (s.existing ? 'keep' : 'open') : s.existing ? 'close' : 'not used';
    const roadmap = APP.answerTo('roadmap');
    const rounds = p.sharing ? ROUNDS.build(MODEL.prepare(S.scenario), p).list : [];
    workbook('network-plan.xlsx', [
      {
        name: 'Summary',
        headers: ['Item', 'This plan', 'Today'],
        widths: [40, 18, 18],
        rows: [
          ['Cost a year ($)', r(p.cost), today ? r(today.cost) : ''],
          ...p.terms.map(t => ['  ' + t.label, r(t.cost), then(t.label)]),
          ['One-off investment ($)', r(APP.dashboard.investment(p)), ''],
          ['Sites running', p.open.length, today ? today.open.length : ''],
          ['Average days to customers', r(p.days), today ? r(today.days) : ''],
          [`Share of demand within ${goals().fastDays} days`, r(p.fast), today ? r(today.fast) : ''],
          ['Demand', r(p.demand), today ? r(today.demand) : ''],
          ['Delivered', r(p.served), today ? r(today.served) : ''],
          ['Freight CO2 (tonnes)', r(p.co2), today ? r(today.co2) : ''],
          ['Risk score (0 safe, 100 exposed)', S.knock ? S.knock.risk.score : '', ''],
          [
            'How sure',
            p.sharing
              ? 'best found, together with the rounds of every site'
              : p.status === 'optimal'
                ? `proven best, to within ${r(Math.max(p.gap, 1e-4) * 100)}%`
                : `within ${r(p.gap * 100)}% of the best possible`,
            '',
          ],
        ],
      },
      {
        name: 'Sites',
        headers: [
          'Site',
          'What to do',
          'Runs today',
          'Decided by',
          'Size',
          'Throughput',
          'Capacity',
          'Share full',
          'Customers',
          'Average stock',
          'Running cost ($)',
          'Handling per unit ($)',
        ],
        widths: [24],
        rows: Object.entries(p.sites).map(([id, s]) => [
          id,
          role(s),
          s.existing ? 'yes' : 'no',
          s.offline ? 'event' : s.state === 'auto' ? 'model' : 'you',
          s.open ? s.size : '',
          r(s.units),
          r(s.capacity),
          r(s.used),
          s.customers,
          r(s.stock),
          r(s.fixed),
          s.open ? Math.round(s.handling * 100) / 100 : '',
        ]),
      },
      {
        name: 'Customers',
        headers: [
          'Customer',
          'Demand',
          'Delivered',
          'Served from',
          'Days',
          'km',
          'Cost to serve each ($)',
          'Cost to serve a year ($)',
        ],
        widths: [24, 12, 12, 34],
        rows: Object.entries(p.customers).map(([id, c]) => [
          id,
          r(c.demand),
          r(c.served),
          c.from.join(', '),
          c.days == null ? '' : r(c.days),
          c.km == null ? '' : r(c.km),
          serve[id] ? r(serve[id].each) : '',
          serve[id] ? r(serve[id].cost) : '',
        ]),
      },
      {
        name: 'Lanes',
        headers: [
          'From',
          'To',
          'Product',
          'Mode',
          'Units a year',
          'km',
          'Days',
          'Freight per unit ($)',
          'Duty per unit ($)',
        ],
        widths: [24, 24],
        rows: p.lanes.map(l => [
          l.from,
          l.to,
          l.product,
          l.mode,
          r(l.qty),
          r(l.km),
          r(l.days),
          r(l.freight),
          r(l.duty),
        ]),
      },
      ...(rounds.length
        ? [
            {
              name: 'Rounds',
              headers: ['From', 'Stops in order', 'Trips a week', 'Truck full', 'km', 'Days', 'Cost ($)', 'Alone ($)'],
              widths: [24, 60],
              rows: rounds.map(x => [
                x.site,
                x.stops.join(', '),
                r(x.runs),
                r(x.full),
                r(x.km),
                r(x.days[x.days.length - 1]),
                r(x.cost),
                r(x.alone),
              ]),
            },
          ]
        : []),
      {
        name: 'Months',
        headers: ['Month', 'Cost ($)', 'Demand', 'Delivered', 'Not delivered'],
        widths: [10, 14],
        rows: (S.months || []).map((m, i) => [MONTHS[i], r(m.cost), r(m.demand), r(m.served), r(m.unmet)]),
      },
      ...(roadmap && roadmap.state === 'done' && roadmap.result
        ? [
            {
              name: 'Roadmap',
              headers: ['Year', 'Moves', 'Running cost ($)', 'Investment ($)', 'Share full'],
              widths: [8, 60],
              rows: roadmap.result.steps.map(s => [
                s.year,
                s.moves.map(([what, id]) => `${what} ${id}`).join(', '),
                r(s.run),
                r(s.cost),
                r(s.used),
              ]),
            },
          ]
        : []),
      {
        name: 'Assumptions',
        headers: ['Setting', 'Value'],
        widths: [42, 40],
        rows: [
          ['What may change', APP.panels.SCOPES.find(s => s[0] === S.scenario.scope)[1]],
          [
            'Number of sites',
            goals().maxSites ? `${goals().minSites ? 'exactly' : 'at most'} ${goals().maxSites}` : 'the model decides',
          ],
          ...APP.panels.settings(),
          ...S.scenario.events
            .filter(e => e.on)
            .map(e => [
              APP.panels.eventName(e),
              `${APP.panels.EVENTS[e.kind].read(e.size)}, ${MONTHS[e.from - 1]} to ${MONTHS[e.to - 1]}`,
            ]),
          ...S.scenario.blocked.map(b => ['Closed lane', b.replace('|', ' to ')]),
        ],
      },
    ]);
  }
  return { open, save, exportPlan };
})();
