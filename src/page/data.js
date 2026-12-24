// Your own data in and out: a list of shipments or the workbook, reading files or pasted cells with a report that says
// what to fix, a look at the network and last year's bills before it is used, and the plan as a workbook.
APP.data = (() => {
  const { $, S, net, goals, sum, ready } = APP;
  const { escape, number, money, percent, MONTHS } = CHARTS;
  const { TABLES } = TEMPLATE;
  const CHECK = UPLOAD_CHECK;
  const box = $('#data');
  let tab = 'shipments';
  let settings = {}; // the choices from the start screen, for the network that comes in; newer: it is about the one on screen
  let anew = false; // newer shipments, but the person wants a new network from them
  let given = null; // the tables read so far, by name, and what came out of them
  let result = null;
  let ship = null; // a list of shipments: { table, options, made: what came out of it }
  let unit = 'pallets';
  let perVehicle = 26;
  let bills = {}; // what was paid last year, to hold the model against
  let coin = ''; // the currency the person picked
  let worth = 0; // what one unit is worth, if the person says so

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
  // every “($)” in a file is written in the currency of the network
  const own = x =>
    typeof x === 'string'
      ? MONEY.words(x)
      : Array.isArray(x)
        ? x.map(own)
        : x && typeof x === 'object'
          ? Object.fromEntries(Object.entries(x).map(([k, v]) => [k, own(v)]))
          : x;
  const workbook = (name, sheets) =>
    save(
      name,
      new Blob([XLSX_MIN.write(MONEY.sign() === '$' ? sheets : own(sheets))], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    );
  const project = () =>
    save(
      'network-study.json',
      new Blob([JSON.stringify({ tool: 'network-optimization', scenario: S.scenario, saved: S.saved })], {
        type: 'application/json',
      }),
    );

  /* ---------------- the dialog ---------------- */
  const LIST = {
    text: 'One row per shipment, best for a full year. Column names of the usual systems are recognized, so export it as it is.',
    columns: Object.values(SHIPMENTS.FIELDS).map(([c, must, text, example, without]) => [
      c,
      '',
      must,
      text,
      example,
      without,
    ]),
  };
  function requirements() {
    const t = tab === 'shipments' ? LIST : TEMPLATE.tables(APP.far().unit)[tab];
    const names = Object.keys(TABLES);
    const must = names.filter(n => TABLES[n].required);
    const chip = n => `<button class="chip" data-table="${n}" aria-pressed="${n === tab}">${n}</button>`;
    return `<div class="need"><p class="chips"><b>Either</b> ${chip('shipments')} <b>or</b> ${must.map(chip).join('')} <b>and if you like</b> ${names
      .filter(n => !must.includes(n))
      .map(chip)
      .join('')}</p>
      <p>${t.text}</p>
      <div class="table-wrap" tabindex="0"><table><thead><tr><th>Column</th><th></th><th>What to enter</th><th>Example</th><th>If you leave it out</th></tr></thead><tbody>${t.columns
        .map(
          ([c, , required, text, example, without]) =>
            `<tr><td><code>${c}</code></td><td>${required ? `<em class="must">${t === LIST && c !== 'origin' ? 'one of the two' : 'required'}</em>` : '<span class="hint">optional</span>'}</td><td>${MONEY.words(text)}</td><td><code>${escape(example)}</code></td><td>${escape(without)}</td></tr>`,
        )
        .join('')}</tbody></table></div></div>`;
  }
  const issues = (list, cls) =>
    `<ol class="${cls}">${list.map(i => `<li><b>${escape(i.text)}</b>${i.fix ? `<span>${escape(i.fix)}</span>` : ''}</li>`).join('')}</ol>`;
  // which column holds what, to be corrected where the guess is wrong
  function columns(open) {
    if (!ship) return '';
    const { map, facts } = ship.made;
    const heads = SHIPMENTS.titles(ship.table.headers).filter(Boolean);
    const pick = ([k, [name]]) =>
      `<label>${name[0].toUpperCase() + name.slice(1)}<select data-column="${k}"><option value="">not in the file</option>${heads.map(h => `<option value="${escape(h)}"${map[k] === h ? ' selected' : ''}>${escape(h)}</option>`).join('')}</select></label>`;
    return `<details class="columns"${open ? ' open' : ''}><summary>Columns read from ${number(facts.rows)} rows</summary><div class="pairs">${Object.entries(SHIPMENTS.FIELDS).map(pick).join('')}</div></details>`;
  }
  const field = (k, text, hint, more = '') =>
    `<label class="ask"><b>${text}</b><input type="text" data-ship="${k}" value="${escape(ship.options[k] || '')}" ${more}><span>${hint}</span></label>`;
  // warehouses the file calls by a code nobody else knows
  const codes = () =>
    ship.made.facts.unplaced
      .map(({ name: n, as }) => `<label class="ask"><b>Where is “${escape(n)}”?</b><input type="text" data-where="${escape(n)}" value="${escape((ship.options.where || {})[n] || '')}" placeholder="${escape(as || 'City and state')}"><span>${as ? `Taken for ${escape(as)}, by its airport code.` : (ship.options.where || {})[n] ? '' : 'Until you say, its shipments count for the nearest warehouse.'}</span></label>`)
      .join(''); // prettier-ignore
  // everything comes from the countries it is sold in
  const home = () => {
    const at = type => new Set(result.net ? result.net.nodes.filter(n => n.type === type).map(n => n.country) : []);
    const sold = at('C');
    return [...at('S')].every(c => sold.has(c));
  };
  // what a list of shipments cannot say
  function questions() {
    if (!ship) return '';
    const f = ship.made.facts;
    return `<h4>What the file cannot say</h4><div class="asks">${codes()}
      ${field('inbound', 'Where do the goods come from?', settings.tariffs && home() ? '<b>Tariffs only touch goods from abroad.</b> If they come in through a port, say where they were made: “Long Beach, CA from China”.' : f.guess ? 'Ports, plants or suppliers. This can change the answer: until you say, they arrive at today’s sites, and a new site pays for moving them on.' : 'Each customer’s goods come from the best placed of these.', 'placeholder="Los Angeles, CA from China; Savannah, GA"')}
      <label class="ask"><b>How full are today’s sites?</b><select data-ship="full">${[60, 70, 80, 85, 90, 95, 100].map(v => `<option value="${v}"${v === +(ship.options.full || 85) ? ' selected' : ''}>${v}%</option>`).join('')}</select><span>Sets how much they can grow before you need space.</span></label></div>`;
  }
  // last year's bills next to what the model gets for the same year
  function books() {
    const b = result.books;
    if (!b) return '';
    const row = (k, name, hint) => {
      const by = b.by[k];
      const off = bills[k] > 0 ? Math.abs(b.after[k] / bills[k] - 1) : 1;
      const says = !(bills[k] > 0)
        ? 'typical rates'
        : off < 0.01
          ? `now ${money(b.after[k])}: ${k === 'freight' ? 'freight prices' : 'running and handling costs'} set to ${number(by * 100)}% of typical`
          : `cannot be reached: the model gets ${money(b.after[k])}`;
      return `<tr><td><b>${name}</b><br><span class="hint">${hint}</span></td><td class="num">${money(b.before[k])}</td><td class="num">${MONEY.sign().trim()} <input type="text" inputmode="decimal" data-bill="${k}" value="${bills[k] > 0 ? number(bills[k]) : ''}" placeholder="last year" aria-label="${name} last year"></td><td>${says}</td></tr>`;
    };
    const far = Object.keys(b.by).filter(k => bills[k] > 0 && (b.by[k] > 2.5 || b.by[k] < 0.4));
    return `<h4>Does it match last year’s books?</h4><table class="books"><thead><tr><th>Today’s network</th><th class="num">The model</th><th class="num">You paid</th><th></th></tr></thead><tbody>
      ${row('freight', 'Freight to customers', ship && ship.made.facts.bill ? 'Your figure is added up from the file' : 'All carriers, a year')}
      ${row('warehouses', 'Warehouses', 'Rent, labor and overhead of the sites that run today')}</tbody></table>
      ${far.length ? `<p class="warn">That is far from typical. Check what one unit is and how many fill a truck.</p>` : ''}${b.before.unmet > 0.001 ? `<p class="warn">Today’s sites cannot carry ${percent(b.before.unmet, 1)} of the demand, so the figures are too low. Check their capacity.</p>` : ''}`;
  }
  const day = t => new Date(t).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' }); // prettier-ignore
  // duties, tariffs and stock all follow what the goods are worth, so a guess is not good enough where they count
  function asksWorth(n) {
    if (!result.unvalued) return '';
    const home = MODEL.homeOf(n);
    const abroad = settings.tariffs || n.nodes.some(x => x.type === 'S' && x.country !== home);
    return `<label>One unit is worth ${MONEY.sign().trim()} <input type="text" inputmode="decimal" data-worth value="${worth > 0 ? number(worth, worth % 1 ? 2 : 0) : ''}" placeholder="${number(n.products[0].value)}" aria-label="What one unit is worth">${abroad && !(worth > 0) ? ' <b class="warn">sets what tariffs cost</b>' : ''}</label>`;
  }
  // what was filled in because the data did not say
  const assumed = () => [...((ship && ship.made.assumed) || []), ...result.defaults];
  function report() {
    if (!result) return '';
    const { report: R, net: n } = result;
    const names = Object.keys(given).filter(x => !result.quotes || ['offers', 'rates'].includes(x));
    const read = [
      ...(ship ? [`shipments (${number(ship.table.rows.length)} rows)`] : []),
      ...names.map(x => `${escape(x)} (${APP.dashboard.count(given[x].rows.length, 'row')})`),
    ];
    const seen = read.length ? `Read: ${read.join(', ')}.` : '';
    if (result.quotes && R.ok) return quoted(result.quotes, seen);
    const adjusted =
      R.warnings.length || R.notes.length
        ? `<details><summary>${R.warnings.length + R.notes.length === 1 ? 'One thing' : R.warnings.length + R.notes.length + ' things'} adjusted</summary>${issues([...R.warnings, ...R.notes.map(text => ({ text }))], 'issues soft')}</details>`
        : '';
    if (!n)
      return `<div class="outcome bad"><h3>${R.errors.length === 1 ? 'One thing' : R.errors.length + ' things'} to fix</h3><p class="hint">${seen} ${ship ? 'Correct it here, or fix the file and drop it again.' : 'Fix the file and drop it again; tables that were fine are kept.'}</p>${issues(R.errors, 'issues')}${ship && ship.made.needsFrom ? `<div class="asks">${field('from', 'Which warehouses run today?', 'Cities, separated by semicolons. Every shipment is taken to come from the nearest one.', 'placeholder="Chicago, IL; Atlanta, GA"')}</div>` : ''}${ship && ship.made.facts.unplaced && ship.made.facts.unplaced.length ? `<div class="asks">${codes()}</div>` : ''}${columns(true)}${adjusted}</div>`;
    if (result.newer && !anew) return renewed(result.newer, seen, adjusted);
    const of = type => n.nodes.filter(x => x.type === type).length;
    const f = ship && ship.made.facts;
    const far = DISTANCE.of(n);
    const facts = [
      ...(f ? [[number(f.used), `shipments${f.last ? `, ${day(f.first)} to ${day(f.last)}` : ''}`]] : []),
      [
        number(of('C')),
        !f || f.points === f.markets
          ? 'customers'
          : `markets, out of ${number(f.points)} places${f.spread >= 1 ? `, ${number(far.show.far(f.spread))} ${far.unit} away on average` : ''}`,
      ],
      [number(of('W')), `sites, ${n.facilities.filter(f => f.existing).length} running today`],
      [number(of('S')), of('S') === 1 ? 'source' : 'sources'],
      [number(sum(n.demand, d => d.qty)), `${escape(unit)} of demand a year`],
      [number(sum(n.facilities, f => f.capacity)), 'capacity a year'],
    ];
    const filled = assumed();
    return `<div class="outcome good"><h3>Your network is ready</h3><div class="look"><canvas data-preview></canvas><div>
        <div class="tiles">${facts.map(([v, t]) => `<div class="tile"><span class="value">${v}</span><span class="sub">${t}</span></div>`).join('')}</div>
        </div></div>${questions()}${books()}<div class="knobs"><label>One unit is a <input type="text" data-unit value="${escape(unit)}" maxlength="20" aria-label="Unit"></label><label>Units on a full truck <input type="number" data-per min="1" step="1" value="${perVehicle}"></label>${asksWorth(n)}<label>Money is in <select data-money>${Object.entries(
          MONEY.LIST,
        )
          .map(
            ([k, [sign, name]]) =>
              `<option value="${k}"${k === n.currency || (k === 'USD' && !n.currency) ? ' selected' : ''}>${name} (${sign.trim()})</option>`,
          )
          .join('')}</select></label></div>
        ${filled.length ? `<h4>Assumed for you</h4><ul class="issues soft">${filled.map(d => `<li>${escape(d)}</li>`).join('')}</ul><p class="hint">Everything can be changed in the tables later.</p>` : ''}${columns()}${adjusted}
      <div class="actions go"><span class="hint">${seen}</span><button class="btn" data-again>Start over</button><button class="btn primary large" data-use>Show me the answer</button></div></div>`;
  }
  // quotes that came back for the network on screen
  function quoted({ report: R, offers, rates }, seen) {
    const by = [...new Set([...offers.map(o => o.name), ...rates.map(r => r.carrier)].filter(Boolean))];
    const count = APP.dashboard.count;
    const what = [
      offers.length && count(offers.length, 'warehouse offer'),
      rates.length && count(rates.length, 'freight rate'),
    ].filter(Boolean);
    return `<div class="outcome good"><h3>${what.join(' and ')} for ${escape(net().name || 'the network on screen')}</h3>
      <p>${by.length ? `From ${escape(APP.list(by))}. ` : ''}${offers.length ? 'The plan takes an offer only where it is better than your own building and the other offers. ' : ''}${rates.length ? 'On every lane the cheapest rate counts.' : ''}</p>
      ${R.warnings.length ? issues(R.warnings, 'issues soft') : ''}
      <div class="actions go"><span class="hint">${seen}</span><button class="btn" data-again>Start over</button><button class="btn primary large" data-add>Add them and compare</button></div></div>`;
  }
  function addQuotes({ offers, rates }) {
    box.close();
    const n = QUOTES.add(net(), { offers, rates });
    const what = [
      offers.length && APP.dashboard.count(offers.length, 'offer'),
      rates.length && APP.dashboard.count(rates.length, 'freight rate'),
    ].filter(Boolean);
    APP.change(
      `Added ${what.join(' and ')}`,
      s => {
        if (n.offers.length) s.net.offers = n.offers;
        if (n.rates.length) s.net.rates = n.rates;
      },
      { panels: true },
    );
    if (offers.length) APP.offer.show(offers[0]);
  }
  // a file about the plan waits for the plan of the network on screen, right after a change
  let unwritten = null;
  function whenCurrent(write) {
    unwritten = APP.current() ? null : write;
    if (!unwritten) write();
  }
  APP.on('plan', () => unwritten && APP.current() && whenCurrent(unwritten));
  // the workbook that asks for them: for the new sites of the plan, those that run on a contract, and one more place
  function askForQuotes({ extra = '', plan } = {}) {
    if (!ready()) return;
    if (!plan && !APP.current()) return whenCurrent(() => askForQuotes({ extra }));
    const p = plan || S.plan;
    if (!p.lanes) return;
    const wanted = Object.keys(p.sites).filter(id => p.sites[id].open && (!p.sites[id].existing || p.sites[id].way === 'contract' || id === extra)); // prettier-ignore
    const where = id => {
      const n = APP.node(id);
      const c = PLACES.near(n.lat, n.lon);
      return c ? `around ${c.name}${c.state ? `, ${c.state}` : ''}` : '';
    };
    workbook(
      'request-for-quotes.xlsx',
      QUOTES.sheets({
        net: net(),
        plan: p,
        goals: goals(),
        months: p === S.plan ? S.months : null,
        sites: wanted,
        unit: APP.unit(),
        lead: S.scenario.longTerm.lead,
        where,
      }),
    );
  }
  function render() {
    box.innerHTML = `<div class="sheet-in">
      <header><div><h2 class="big">${settings.newer ? 'Newer shipments' : 'Your own data'}</h2><p>${settings.newer ? 'See what changed since you made the plan, and whether it is still the right one.' : 'Last year’s shipments are enough.'} Files are read in your browser and stay on your computer.</p></div><button class="x" data-close aria-label="Close">×</button></header>
      <div class="steps${settings.newer ? ' two' : ''}">
        ${
          settings.newer
            ? `<div><h3>The latest list of shipments</h3><p>As your transport or order system exports it: where from, where to, how much, and what was paid. The last twelve months are best. A few months will do: they are scaled to a year, and the season is taken into account.</p></div>`
            : `<div><h3>A list of shipments</h3><p>As your transport or order system exports it: where from, where to, how much. Customers, today’s sites, seasons and freight prices come out of it.</p><div class="actions"><button class="btn" data-try>See it with an example</button><button class="btn" data-get="shipments">Get the example file</button></div></div>
        <div><h3>Or the workbook</h3><p>Customers, sites and sources in three short tables, and every cost you know.</p><div class="actions"><button class="btn" data-get="blank">Empty, one example row each</button><button class="btn" data-get="map"${net().nodes.length ? '' : ' disabled'}>Filled with the map on screen</button></div></div>`
        }
        <label class="drop" id="drop"><input type="file" id="file" multiple accept=".xlsx,.csv,.tsv,.txt,.json" class="hidden-input"><b>Drop an Excel file or CSVs here</b><span>or click to choose. You can also copy cells in Excel and paste them here with Ctrl+V.</span></label>
      </div>
      <div id="outcome">${report()}</div>
      ${
        settings.newer
          ? ''
          : `<h3>What is needed</h3>${requirements()}
      <footer><span class="hint">A saved study (.json) opens here as well.</span><button class="btn" data-get="project"${net().nodes.length ? '' : ' disabled'}>Save this study as a file</button></footer>`
      }</div>`;
    const c = box.querySelector('[data-preview]');
    if (c) NetworkMap.preview(c, APP.BASEMAP, result.net);
  }
  function open(more = {}) {
    settings = more;
    startOver();
    if (!box.open) box.showModal();
    render();
  }

  // back to the shipments on screen, to answer a question about them that was left open
  const asks = () => !!(ship && result && result.net && result.net.name === net().name);
  function again(option) {
    if (!box.open) box.showModal();
    render();
    const field = box.querySelector(`[data-ship="${option}"]`);
    if (field) field.scrollIntoView({ block: 'center' });
    if (field) field.focus({ preventScroll: true });
  }

  function startOver() {
    given = result = ship = null;
    anew = false;
    bills = {};
    unit = 'pallets';
    perVehicle = 26;
    coin = '';
    worth = 0;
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
    return +(2 * average || MODEL.GOALS.lostSale * MONEY.rate(n.currency)).toPrecision(2);
  }

  /* ---------------- files in ---------------- */

  // the names of the columns, and amounts that have a sign with them
  function clues() {
    const all = [...(ship ? [ship.table] : []), ...Object.values(given || {})];
    const amount = v =>
      typeof v === 'string' && v.length < 20 && /^[^\d]{1,5}\d[\d.,\s]*$|^\d[\d.,\s]*[^\d]{1,5}$/.test(v.trim());
    return all
      .flatMap(t => [...t.headers, ...t.rows.slice(0, 50).flatMap(r => Object.values(r).filter(amount))])
      .join(' | ');
  }
  function understand(name, { stay = false } = {}) {
    called = name;
    let tables = given;
    if (!ship && net().nodes.length && QUOTES.only(given)) {
      result = { quotes: QUOTES.read(given, net()) };
      result.report = result.quotes.report;
      return show(stay);
    }
    if (ship) {
      const made = (ship.made = SHIPMENTS.read(ship.table, ship.options));
      if (!made.tables) {
        result = { report: made.report };
        return show(stay);
      }
      if (!ship.unit) unit = made.unit;
      if (!ship.truck) perVehicle = made.perVehicle;
      if (bills.freight === undefined && made.facts.bill) bills.freight = made.facts.bill;
      tables = { ...given, ...made.tables };
    }
    const read = currency =>
      TEMPLATE.read(tables, {
        name,
        unit,
        perVehicle,
        parcel: !!ship && ship.made.parcel,
        currency,
        worth,
        locate: (lat, lon) => NetworkMap.countryAt(APP.BASEMAP, lat, lon),
      });
    const known = settings.newer ? net().currency || 'USD' : coin;
    result = read(known || 'USD');
    if (result.net && !known) {
      const currency = MONEY.guess(clues(), MODEL.homeOf(result.net));
      if (currency !== 'USD') result = read(currency);
    }
    if (ship) {
      result.report.warnings.unshift(...ship.made.report.warnings);
      result.report.notes.unshift(...ship.made.report.notes);
    }
    const n = result.net;
    if (n && ship) n.paid = ship.made.facts.paid;
    // pricing today takes a moment on very large networks, and there it is left out
    if (n && n.demand.length * n.facilities.length < 3e4) {
      result.books = BOOKS.fit(n, bills);
      if (result.books) {
        result.net = result.books.net;
        const paid = Object.fromEntries(Object.entries(bills).filter(([, v]) => v > 0));
        if (Object.keys(paid).length) result.net.books = paid;
      }
    }
    if (n && ship) result.newer = newer(n);
    show(stay);
  }

  /* ---------------- newer shipments for the network on screen ---------------- */
  const sample = () => [...SAMPLES.list.map(s => s.name), 'Example distributor'].includes(net().name);
  // the network on screen with the volumes of this file, or null if the file is about something else
  function newer(fresh) {
    if (!APP.ready() || (sample() && !settings.newer)) return null;
    if (net().unit && fresh.unit !== net().unit) return { unit: true };
    const { facts } = ship.made;
    const m = UPDATE.merge(net(), fresh, facts, !!(fresh.current && fresh.current.length));
    if (!settings.newer && m.share < 0.5) return null;
    m.net.assumed = [
      ...(net().assumed || []).filter(t => !/^(The file covers|Newer shipments)/.test(t)),
      `Newer shipments${facts.last ? `, ${day(facts.first)} to ${day(facts.last)},` : ''} set the volumes${facts.scaled ? ', scaled to a full year' : ''}`,
    ];
    const by = UPDATE.dearer(net().paid, m.net.paid);
    return by ? { ...m, net: BOOKS.dearer(m.net, { freight: by }), freight: by } : m;
  }
  // what the file says about the network on screen
  function renewed(m, seen, adjusted) {
    const f = ship.made.facts;
    if (m.unit)
      return `<div class="outcome bad"><h3>One thing to fix</h3>${issues([{ text: `The network on screen counts ${net().unit}, and this file counts ${unit}.`, fix: `Pick the column that holds ${net().unit} below, or start a new network with this file.` }], 'issues')}${columns(true)}
        <div class="actions go"><span class="hint">${seen}</span><button class="btn" data-again>Start over</button><button class="btn" data-fresh>Start a new network with it</button></div></div>`;
    const c = UPDATE.compare(net(), m.net);
    const moved = c.total[1] / Math.max(1, c.total[0]) - 1;
    const signed = v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${percent(Math.abs(v))}`;
    const tiles = [
      [number(f.used), `shipments${f.last ? `, ${day(f.first)} to ${day(f.last)}` : ''}`],
      [percent(m.share), 'of the volume to known customers'],
      [signed(moved), `volume a year, now ${number(c.total[1])}`],
      ...(m.freight ? [[signed(m.freight - 1), 'freight prices, on the same lanes']] : []),
      ...(m.added.length ? [[number(m.added.length), m.added.length === 1 ? 'new customer' : 'new customers']] : []),
    ];
    const list = ids => escape(APP.list(ids));
    const notes = [
      Math.abs(m.covered - 1) > 0.02 && `The file covers a ${m.covered > 1 ? 'busy' : 'quiet'} part of the year (${percent(m.covered)} of an average month), which is taken into account.`, // prettier-ignore
      m.opened.length &&
        `${list(m.opened)} now ${m.opened.length > 1 ? 'ship, so they count' : 'ships, so it counts'} as running.`,
      m.closed.length &&
        `Nothing left from ${list(m.closed)}, so ${m.closed.length > 1 ? 'they count' : 'it counts'} as closed.`,
      m.grown.length &&
        `${list(m.grown)} shipped more than ${m.grown.length > 1 ? 'they were' : 'it was'} taken to hold, so the capacity goes up.`,
    ].filter(Boolean);
    return `<div class="outcome good"><h3>Newer shipments for ${escape(net().name || 'the network on screen')}</h3>
      <div class="tiles">${tiles.map(([v, t]) => `<div class="tile"><span class="value">${v}</span><span class="sub">${t}</span></div>`).join('')}</div>
      ${
        m.share < 0.5
          ? `<p class="warn">${m.share < 0.01 ? 'None' : `Only ${percent(m.share)}`} of this volume goes to customers you have. Is it the right file?</p>`
          : Math.abs(moved) > 0.5
            ? '<p class="warn">That is far from the volume before. Check that the file has every shipment, in the same unit.</p>'
            : ''
      }
      <p>Your sites, costs and settings stay as they are, and the plan on screen is saved. Then you see what changed and whether that plan is still the right one.</p>
      ${notes.length ? `<ul class="issues soft">${notes.map(t => `<li>${t}</li>`).join('')}</ul>` : ''}${ship.made.facts.unplaced.length ? `<div class="asks">${codes()}</div>` : ''}${columns()}${adjusted}
      <div class="actions go"><span class="hint">${seen}</span><button class="btn" data-again>Start over</button><button class="btn${m.share < 0.5 ? ' primary' : ''}" data-fresh>Start a new network with it</button><button class="btn${m.share < 0.5 ? '' : ' primary large'}" data-renew>Does the plan still hold?</button></div></div>`;
  }
  function show(stay) {
    const at = box.scrollTop;
    // the field the person has moved on to keeps the cursor
    const { dataset = {} } = document.activeElement || {};
    const kind = ['ship', 'bill', 'column', 'where', 'unit', 'per'].find(k => dataset[k] != null);
    const spot = kind && `[data-${kind}${dataset[kind] ? `="${CSS.escape(dataset[kind])}"` : ''}]`;
    render();
    if (stay && spot && box.querySelector(spot)) box.querySelector(spot).focus({ preventScroll: true });
    const panel = box.querySelector('#outcome');
    if (stay) box.scrollTop = at;
    else if (panel) panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  async function take(files) {
    const R = CHECK.report('');
    given ||= {};
    let name = 'My network';
    for (const file of files) {
      const ext = (/\.([a-z0-9]+)$/i.exec(file.name) || [])[1];
      if (!CHECK.file(R, file.name, file.size, ['xlsx', 'csv', 'tsv', 'txt', 'json'])) continue;
      const base = file.name.replace(/\.[a-z0-9]+$/i, '');
      if (file.size > 3e6) {
        // reading takes a moment: say so, and let that be painted first
        const panel = box.querySelector('#outcome');
        if (panel) panel.innerHTML = `<div class="outcome"><p class="wait">Reading ${escape(file.name)}…</p></div>`;
        if (panel) panel.scrollIntoView({ block: 'nearest' });
        await new Promise(done => setTimeout(done, 40));
      }
      try {
        if (/json/i.test(ext)) return openStudy(await file.text());
        if (/xlsx/i.test(ext)) {
          name = base;
          const sheets = await XLSX_MIN.read(await file.arrayBuffer());
          for (const [k, v] of Object.entries(sheets)) keepTable(k, v, base);
        } else keepTable(base, TEMPLATE.csv(TEMPLATE.decode(await file.arrayBuffer())), base);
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
  // the warehouses of the network on screen, for a file that does not say where they are
  const running = () =>
    net()
      .facilities.filter(f => +f.existing && APP.node(f.id))
      .map(f => {
        const n = APP.node(f.id);
        return { name: f.id, lat: n.lat, lon: n.lon, nation: n.country };
      });
  // a table that arrives again replaces the earlier one of the same kind
  function keepTable(name, table, file = '') {
    if (!table || !table.headers || !table.headers.some(h => String(h ?? '').trim())) return;
    let is = TEMPLATE.identify(name, table.headers);
    // “origin, destination, rate” may be a duty between countries, or a carrier's rate between places on the map
    if (is === 'duties' && table.rows.some(r => APP.node(r[table.headers[0]]))) is = 'rates';
    if (is === 'offers' || is === 'rates') table = signed(table, is, file);
    else if (SHIPMENTS.looks(table.headers)) {
      ship = { table, options: settings.newer ? { sites: running() } : {} };
      bills = {};
      return;
    }
    const kind = is && !/^(read ?me|space)$/i.test(name.trim()) ? is : name;
    // quotes add up: every provider sends a file of its own
    const before = given[kind];
    if (before && (is === 'offers' || is === 'rates') && !given.customers)
      table = { headers: [...new Set([...before.headers, ...table.headers])], rows: [...before.rows, ...table.rows] };
    given[kind] = table;
  }
  // a quote without a name on it goes by the name of its file
  function signed(table, kind, file) {
    const names = { offers: ['provider', 'name', 'bidder', 'company'], rates: ['carrier', 'name', 'company'] }[kind];
    const by = table.headers.find(h => names.includes(CHECK.norm(h))) || names[0];
    if (!file || /quotes|offers|rates|network/i.test(file)) return table;
    return {
      headers: [...new Set([...table.headers, by])],
      rows: table.rows.map(r => (CHECK.blank(r[by]) ? { ...r, [by]: file } : r)),
    };
  }
  function openStudy(text) {
    let study = null;
    try {
      study = JSON.parse(text);
    } catch {
      /* reported below */
    }
    study = STUDY.read(study);
    if (!study) {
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
    S.saved = study.saved;
    APP.load(study.scenario, 'Opened your study');
  }

  // An entry counts when its field is left, which is also the moment a button is pressed. So the page is drawn again a
  // little later, when that click has arrived, and a click that comes first does not wait for it.
  let due = 0;
  let called = 'My network';
  const soon = () => {
    clearTimeout(due);
    due = setTimeout(catchUp, 250);
  };
  function catchUp() {
    if (!due) return;
    clearTimeout(due);
    due = 0;
    if (given && result) understand(called, { stay: true });
  }

  box.addEventListener('click', e => {
    if (e.target === box) return box.close();
    const b = e.target.closest('button');
    if (!b) return;
    catchUp();
    const { table, get } = b.dataset;
    if (b.dataset.close != null) box.close();
    if (table) {
      tab = table;
      const at = box.scrollTop;
      render();
      box.scrollTop = at;
    }
    if (b.dataset.fresh != null) {
      anew = true;
      render();
    }
    if (b.dataset.renew != null && result && result.newer) {
      box.close();
      APP.hold.bring(result.newer.net, 'Newer shipments');
    }
    if (get === 'blank') workbook('network-data.xlsx', TEMPLATE.blank(APP.far().unit));
    if (get === 'map') workbook('network-data.xlsx', TEMPLATE.sheets(net(), APP.far().unit));
    if (get === 'project') project();
    if (get === 'shipments') {
      const { headers, rows } = SHIPMENTS.example(ANALYSIS.random(7).uniform);
      save('shipments-example.csv', new Blob([[headers, ...rows].map(r => r.join(',')).join('\n')], { type: 'text/csv' })); // prettier-ignore
    }
    if (b.dataset.try != null) {
      const { headers, rows } = SHIPMENTS.example(ANALYSIS.random(7).uniform);
      startOver();
      given = {};
      ship = { table: { headers, rows: rows.map(r => Object.fromEntries(headers.map((h, i) => [h, r[i]]))) }, options: {} }; // prettier-ignore
      ship.options.inbound = 'Los Angeles, CA; Savannah, GA';
      understand('Example distributor');
    }
    if (b.dataset.again != null) {
      startOver();
      render();
    }
    if (b.dataset.add != null && result && result.quotes) addQuotes(result.quotes);
    if (b.dataset.use != null && result && result.net) {
      box.close();
      const chosen = APP.panels.goalsOf(settings.goals || {}, result.net);
      const { run, ask = result.net.facilities.some(f => f.existing) ? 'decide' : '', tariffs, ...more } = settings; // prettier-ignore
      const goals = { ...MODEL.GOALS, ...chosen, lostSale: lostSale(result.net), stopCharge: Math.round(MODEL.GOALS.stopCharge * MONEY.rate(result.net.currency)) }; // prettier-ignore
      if (ship) goals.sizes = 1; // the file says nothing about how large a new site should be
      result.net.assumed = assumed();
      const scenario = APP.fresh(result.net, { ...more, goals });
      if (run) run(scenario); // the problem picked on the first screen
      APP.today.open(ask);
      APP.load(scenario, ask ? '' : 'Here is the best plan for your network');
    }
  });
  box.addEventListener('change', e => {
    const t = e.target;
    if (t.id === 'file') {
      take([...t.files]);
      return;
    }
    const { column, ship: option, bill, where } = t.dataset;
    if (t.dataset.unit != null) unit = t.value.trim() || 'units';
    if (t.dataset.per != null) perVehicle = Math.max(1, Math.round(+t.value) || 26);
    if (ship && t.dataset.unit != null) ship.unit = true;
    if (ship && t.dataset.per != null) ship.truck = true;
    if (column) ship.options.map = { ...ship.options.map, [column]: t.value };
    if (column) bills = {};
    if (option) ship.options[option] = t.value;
    if (where) ship.options.where = { ...ship.options.where, [where]: t.value };
    if (bill) bills[bill] = Math.max(0, CHECK.num(t.value) || 0);
    if (t.dataset.money != null) coin = t.value;
    if (t.dataset.worth != null) worth = Math.max(0, CHECK.num(t.value) || 0);
    if (column || option || bill || where || ['unit', 'per', 'money', 'worth'].some(k => t.dataset[k] != null)) soon();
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
    if (!APP.current()) return whenCurrent(exportPlan);
    const p = S.plan;
    const far = APP.far();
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
          far.title,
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
          c.km == null ? '' : r(far.show.far(c.km)),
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
          far.title,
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
          r(far.show.far(l.km)),
          r(l.days),
          r(l.freight),
          r(l.duty),
        ]),
      },
      ...(rounds.length
        ? [
            {
              name: 'Rounds',
              headers: [
                'From',
                'Stops in order',
                'Trips a week',
                'Truck full',
                far.title,
                'Days',
                'Cost ($)',
                'Alone ($)',
              ],
              widths: [24, 60],
              rows: rounds.map(x => [
                x.site,
                x.stops.join(', '),
                r(x.runs),
                r(x.full),
                r(far.show.far(x.km)),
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
  // the currency of the network that is looked at here, before it is on the map
  const currency = () => (box.open && result && result.net ? result.net.currency || 'USD' : '');
  return { open, save, workbook, exportPlan, askForQuotes, asks, again, currency };
})();
