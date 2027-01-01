// "What can we save without moving?": better ways to run the sites that are there, one on top of the other, and what the new
// network still adds after that. It keeps apart what takes a phone call from what takes a building.
APP.inplace = (() => {
  const { $, S, change, unit, short, sum, ready } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const without = new Set(); // what the user does not count on
  let last = '';

  const G = () => ({ ...MODEL.GOALS, ...S.scenario.goals });
  // what each one is, and what it asks of whom
  const WAYS = {
    assign: r => [
      'Serve customers from the right warehouse',
      r.moved
        ? `${count(r.moved.length, 'customer')}, ${percent(sum(r.moved, c => c.qty) / S.today.demand)} of volume, by a new routing`
        : 'a new routing, nothing to build',
    ],
    share: () => ['Let neighbors share a truck', 'up to 4 stops a trip, on fixed days'],
    bulk: () => ['Deliver half as often', 'twice as much at a time, if customers agree'],
    restock: () => [
      'Restock the warehouses twice as often',
      `${G().reorder / 2 === 1 ? 'every week' : `every ${+(G().reorder / 2).toFixed(1)} weeks`}, not ${+G().reorder}, if suppliers can`,
    ],
    range: () => ['Drop the slowest articles', 'a fifth of them; their sales move to the rest'],
  };
  const NONE = 'Hardly anything here';

  function verdict(r) {
    const won = r.today.cost - r.run.cost;
    const left = r.run.unmet >= 1 ? ` ${number(r.run.unmet)} ${escape(unit())} a year still cannot be delivered from these warehouses.` : ''; // prettier-ignore
    if (won < 2e-3 * r.today.cost)
      return `<b>Hardly anything.</b> With what you count on here, today’s warehouses are already run about as well as they can be.${left}`;
    const lead = `<b>${money(won)} a year without moving a warehouse</b>, ${percent(won / r.today.cost, 1)} of what today’s network costs.${left}`;
    if (!r.best) return `${lead} Working out what new warehouses add to that…`;
    const top = r.run.cost - r.best.cost;
    const same = String([...r.best.open].sort()) === String([...r.today.open].sort());
    if (same) return `${lead} With that in place, today’s warehouses are the best ones.`;
    if (top <= 0) return `${lead} The new network costs ${money(-top)} a year on top of that, for the goals you set.`;
    if (r.alone > 0 && top < 0.6 * r.alone)
      return `${lead} Do this first: once it is in place, new warehouses save ${money(top)} a year more, not ${money(r.alone)}.`;
    return `${lead} New warehouses save another ${money(top)} a year on top.`;
  }

  const can = () => ready() && !!S.today && !!S.today.lanes && S.today.open.length > 0;
  function ask() {
    const key = [...without].sort().join();
    const a = APP.ask('inplace', { kind: 'inplace', options: { without: [...without] } }, { again: last !== key });
    last = key;
    return a;
  }
  // in one line for the decision and its brief, as soon as it is known: { won, how }
  function summary() {
    const { state, result: r } = APP.answerTo('inplace') || {};
    const won = state === 'done' && r ? r.today.cost - r.run.cost : 0;
    if (!(won > 2e-3 * r?.today.cost)) return null;
    const best = r.rows.filter(x => x.on).sort((a, b) => b.saves - a.saves);
    const how = best.slice(0, 3).map(x => WAYS[x.id](x)[0].replace(/^./, c => c.toLowerCase()));
    return { won, how: CHARTS.listed(how) };
  }
  function draw(body) {
    if (!can())
      return (body.innerHTML = '<p class="wait">This compares with the warehouses that run today. Mark them in the inspector, or load your own data.</p>'); // prettier-ignore
    const a = ask();
    const r = a.result;
    if (!r || !r.rows)
      return (body.innerHTML =
        a.state === 'error'
          ? `<p class="wait">This one stopped: ${escape(a.error)}</p>`
          : '<p class="say"><b>Running today’s warehouses in better ways, one at a time…</b></p>');

    const won = r.today.cost - r.run.cost;
    const top = r.best ? r.run.cost - r.best.cost : 0;
    const span = Math.max(won, won + top, 1);
    const at = v => `${((100 * Math.max(0, v)) / span).toFixed(2)}%`;
    const bar = (from, size, cls = '') => `<td class="run"><i class="${cls}" style="left:${at(from)};width:${at(size)}"></i></td>`; // prettier-ignore
    let from = 0;
    const rows = r.rows.map(row => {
      const [name, asks] = WAYS[row.id](row);
      const off = without.has(row.id);
      const line = `<tr class="${row.on ? '' : 'off'}"><td><label><input type="checkbox" data-count-on="${row.id}" data-f="way ${row.id}"${off ? '' : ' checked'}><b>${name}</b></label></td><td class="asks-it">${asks}</td>
        ${bar(from, row.saves)}<td class="num">${row.on ? money(row.saves) : off && row.alone > 0 ? `<span class="hint">${money(row.alone)}</span>` : `<span class="hint">${NONE}</span>`}</td></tr>`;
      from += row.saves;
      return line;
    });
    const opens = r.best ? r.best.open.filter(id => !r.today.open.includes(id)) : [];
    const closes = r.best ? r.today.open.filter(id => !r.best.open.includes(id)) : [];
    const moves = [opens.length ? `open ${escape(APP.list(opens))}` : '', closes.length ? `close ${escape(APP.list(closes))}` : ''].filter(Boolean).join(', '); // prettier-ignore
    const sites = !r.best || !moves ? '' : `<tr><td><b>Then change the warehouses</b></td><td class="asks-it">${moves}</td>${bar(won, top, 'then')}<td class="num">${top > 0 ? money(top) : `<span class="worse">${money(-top)} more</span>`}</td></tr>`; // prettier-ignore

    const days = +G().fastDays;
    const states = [r.today, r.run, moves ? r.best : null];
    const fact = (name, f) =>
      `<tr><td>${name}</td>${states.map(p => (p ? `<td class="num">${f(p)}</td>` : '')).join('')}</tr>`;
    const moved = (r.rows.find(x => x.id === 'assign') || {}).moved || [];
    const usable = r.rows.some(x => x.on && x.id !== 'assign');
    body.innerHTML = `<p class="say">${verdict(r)}</p>
      <div class="knobs">${usable ? '<button class="btn small primary" data-inplace="use" title="Sets them under Rules, so that every plan from here on includes them">Count on these from now on</button>' : ''}<button class="btn small" data-inplace="decide">Is it worth moving warehouses?</button></div>
      <div class="finding wins"><div class="facts"><table class="ways"><thead><tr><th colspan="2">With the warehouses of today</th><th class="run"></th><th class="num">Saves a year</th></tr></thead><tbody>${rows.join('')}
        <tr class="total"><td colspan="2"><b>Without moving a warehouse</b></td>${bar(0, won, 'sum')}<td class="num"><b>${money(won)}</b></td></tr>${sites}</tbody></table></div>
      <div class="facts"><table><thead><tr><th></th><th class="num">Today</th><th class="num">Run better</th>${moves ? '<th class="num">New warehouses too</th>' : ''}</tr></thead><tbody>
        ${fact('Cost a year', p => money(p.cost))}${fact(`Within ${count(days, 'day')}`, p => percent(p.fast))}${fact('Days on the road', p => number(p.days, 1))}${fact('CO₂ a year, tonnes', p => number(p.co2))}</tbody></table>
        ${moved.length ? `<table><thead><tr><th>Customers to move first</th><th>From</th><th>To</th></tr></thead><tbody>${moved.slice(0, 5).map(c => `<tr><td>${escape(short(c.id))}</td><td>${escape(short(c.from))}</td><td>${escape(short(c.to))}</td></tr>`).join('')}</tbody></table>` : ''}
        <p class="hint">Each one comes on top of those above it, so nothing is counted twice. Untick what you cannot do. New warehouses count with a yearly share of their one-off cost.</p></div></div>`; // prettier-ignore
  }

  $('#dock').addEventListener('change', e => {
    const id = e.target.dataset.countOn;
    if (!id) return;
    if (e.target.checked) without.delete(id);
    else without.add(id);
    APP.dashboard.render();
  });
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('[data-inplace]');
    if (!b) return;
    if (b.dataset.inplace === 'decide') return APP.questions.ask('decide');
    const a = APP.answerTo('inplace');
    const use = a.result.rows.filter(x => x.on && x.id !== 'assign').map(x => x.id);
    change(
      'Run the warehouses better',
      s => {
        const ways = ANALYSIS.levers(s);
        for (const id of use) Object.assign(s, structuredClone(ways[id](s)));
      },
      { panels: true },
    );
  });
  APP.on('load', () => without.clear());
  return { draw, can, ask, summary };
})();
