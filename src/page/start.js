// The first screen: say what the problem is, pick a network, and go. What may change, what matters most and how far to
// look ahead follow from the problem, and can be set under "Fine-tune".
APP.start = (() => {
  const { $, S } = APP;
  const { escape } = CHARTS;
  const { panels } = APP;
  const box = $('#start');
  const situation = name => panels.SITUATIONS.find(x => x.name === name);

  /* ---------------- what brings people here ---------------- */
  // net: the sample that shows it best; run: what it changes in the study; ask: the question that opens with the answer
  const PROBLEMS = [
    {
      id: 'freight',
      name: 'Freight keeps going up',
      text: 'Rates are up 20%. Which sites win it back?',
      net: 'northAmerica',
      run: s => s.events.push(panels.event({ kind: 'fuel', size: 20 })),
    },
    {
      id: 'tariffs',
      name: 'Tariffs just changed',
      text: '25 points more on imports. Move, switch or pay?',
      net: 'northAmerica',
      run: s => situation('New tariffs').fits(s.net) && situation('New tariffs').run(s),
    },
    {
      id: 'space',
      name: 'We are running out of space',
      text: 'Orders grow 20% a year. Where does the next site go?',
      net: 'growing',
      growth: 20,
    },
    {
      id: 'speed',
      name: 'Customers want it faster',
      text: '90% within a day and a half. What does it take?',
      net: 'east',
      style: 'Fast delivery',
    },
    {
      id: 'merge',
      name: 'We bought a competitor',
      text: 'A third more volume, three more warehouses. Which stay?',
      net: 'east',
      run: s => situation('Buy a competitor').fits(s.net) && situation('Buy a competitor').run(s),
    },
    {
      id: 'cost',
      name: 'Costs have to come down',
      text: 'The cheapest network that still delivers everything',
      net: 'europe',
    },
    {
      id: 'risk',
      name: 'One stop would hurt too much',
      text: 'No site above 25% of the volume, room to spare',
      net: 'northAmerica',
      style: 'Low risk',
    },
    { id: 'look', name: 'Just looking around', text: 'The best network for a sample, nothing else', ask: '' },
  ];
  const pick = { problem: 'freight', network: 'northAmerica', scope: 'all', style: 'Lowest cost', years: 5, growth: 5 };
  let chosen = false; // the network was picked by hand, so a problem does not change it
  let asked = false; // the problem was picked by hand, so it is meant for your own data too
  let tuned = false; // "Fine-tune" is open
  const nets = Object.fromEntries(SAMPLES.list.map(s => [s.id, s.make()]));
  const problem = () => PROBLEMS.find(p => p.id === pick.problem);
  const isSample = () => SAMPLES.list.some(s => s.id === pick.network);

  function render() {
    const tile = (id, name, text, picture) =>
      `<button class="net" data-net="${id}" aria-pressed="${pick.network === id}">${picture}<b>${escape(name)}</b><span>${escape(text)}</span></button>`;
    const card = (group, value, name, text) =>
      `<button class="card" data-${group}="${escape(value)}" aria-pressed="${pick[group] === value}"><b>${escape(name)}</b><span>${escape(text)}</span></button>`;
    const glyph = path =>
      `<div class="glyph"><svg viewBox="0 0 48 48" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2"><path d="${path}"/></svg></div>`;
    box.innerHTML = `<div class="sheet-in">
      <header><div><h2 class="big">From a problem to a decision</h2><p>Which warehouses to open, close or move, what it takes, when it pays back, and what waiting costs.</p></div>${S.first ? '' : '<button class="x" data-close aria-label="Close">×</button>'}</header>
      <h3><i>1</i> What are you facing?</h3>
      <div class="cards four">${PROBLEMS.map(p => card('problem', p.id, p.name, p.text)).join('')}</div>
      <h3><i>2</i> Whose network?</h3>
      <div class="nets">${SAMPLES.list.map(s => tile(s.id, s.name, s.text, `<canvas data-preview="${s.id}"></canvas>`)).join('')}
      </div>
      <div class="nets own">
        ${tile('own', 'Your own data', 'Last year’s shipments are enough. Excel or CSV.', glyph('M24 32V10m0 0l-8 8m8-8l8 8M10 30v8h28v-8'))}
        ${tile('blank', 'Empty map', 'Click your sites and customers onto it.', glyph('M24 12v24M12 24h24'))}</div>
      <details class="tune"${tuned ? ' open' : ''}><summary><b>Fine-tune</b> <span data-tuning></span></summary>
        <h3>What may change?</h3><div class="cards three">${panels.SCOPES.map(([id, name, text]) => card('scope', id, name, text)).join('')}</div>
        <h3>What matters most?</h3><div class="cards four">${panels.STYLES.map(([name, text]) => card('style', name, name, text)).join('')}</div>
        <div class="knobs"><label>Plan ahead <select data-years>${[3, 5, 7, 10].map(v => `<option value="${v}">${v} years</option>`).join('')}</select></label>
        <label>Demand grows <select data-growth>${[-5, 0, 3, 4, 5, 10, 15, 20, 30].map(v => `<option value="${v}">${v}% a year</option>`).join('')}</select></label></div></details>
      <footer><span class="hint">Runs in your browser. Nothing you enter is sent anywhere.</span><button class="btn large" data-tour title="Nine short stops on a sample network">Show me around</button><button class="btn primary large" data-go></button></footer></div>`;
    for (const c of box.querySelectorAll('[data-preview]')) NetworkMap.preview(c, APP.BASEMAP, nets[c.dataset.preview]);
    show();
  }
  // the choices as they stand
  function show() {
    for (const k of ['problem', 'net', 'scope', 'style'])
      for (const x of box.querySelectorAll(`[data-${k}]`))
        x.setAttribute('aria-pressed', x.dataset[k] === pick[k === 'net' ? 'network' : k]);
    box.querySelector('[data-years]').value = pick.years;
    box.querySelector('[data-growth]').value = pick.growth;
    const scope = panels.SCOPES.find(s => s[0] === pick.scope)[2];
    box.querySelector('[data-tuning]').textContent =
      `${scope.toLowerCase()}, ${pick.style.toLowerCase()}, ${pick.years} years ahead, demand ${pick.growth < 0 ? '' : '+'}${pick.growth}% a year`;
    box.querySelector('[data-go]').textContent =
      pick.network === 'own'
        ? 'Continue to your data'
        : pick.network === 'blank'
          ? 'Open the map'
          : 'Show me the answer';
  }
  function open() {
    if (!box.open) box.showModal();
    render();
  }
  function choose(id) {
    pick.problem = id;
    const p = problem();
    if (!chosen && p.net) pick.network = p.net;
    const sample = SAMPLES.list.find(s => s.id === pick.network);
    pick.style = p.style || 'Lowest cost';
    pick.scope = 'all';
    pick.growth = p.growth ?? (sample ? sample.growth : 5);
  }

  /* ---------------- the study that comes out of it ---------------- */
  function settings(net) {
    const [, , set] = panels.STYLES.find(s => s[0] === pick.style);
    const sample = SAMPLES.list.find(s => s.id === pick.network) || {};
    return {
      scope: pick.scope,
      goals: { ...MODEL.GOALS, ...sample.goals, ...(net ? panels.goalsOf(set, net) : set) },
      longTerm: { ...APP.LONG_TERM, years: pick.years, growth: pick.growth },
    };
  }
  function go() {
    const { run = () => {}, ask = 'decide' } = problem();
    S.first = false;
    box.close();
    if (pick.network === 'own')
      return APP.data.open({ ...settings(), run, ask: ask || undefined, tariffs: pick.problem === 'tariffs' });
    const net = SAMPLES.templates[pick.network]();
    const scenario = APP.fresh(net, settings(net));
    if (pick.network !== 'blank') run(scenario);
    APP.today.open(pick.network === 'blank' ? '' : ask);
    APP.load(scenario, ask ? '' : 'Here is the best network');
    if (pick.network === 'blank') APP.place.setTool('W');
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (e.target === box && !S.first) return box.close();
    if (!b) return;
    if (b.dataset.close != null) return box.close();
    if (b.dataset.go != null) return go();
    if (b.dataset.tour != null) {
      if (!isSample()) pick.network = 'northAmerica';
      choose('look');
      go();
      return APP.tour.begin();
    }
    if (b.dataset.problem) {
      asked = true;
      choose(b.dataset.problem);
    }
    if (b.dataset.net) {
      chosen = true;
      pick.network = b.dataset.net;
      if (!isSample() && !asked) choose('look');
      const sample = SAMPLES.list.find(s => s.id === pick.network);
      if (sample) pick.growth = problem().growth ?? sample.growth;
    }
    if (b.dataset.scope) pick.scope = b.dataset.scope;
    if (b.dataset.style) pick.style = b.dataset.style;
    show();
  });
  box.addEventListener('dblclick', e => e.target.closest('[data-net]') && go());
  box.addEventListener('change', e => {
    if (e.target.dataset.years != null) pick.years = +e.target.value;
    if (e.target.dataset.growth != null) pick.growth = +e.target.value;
    show();
  });
  box.addEventListener('toggle', e => e.target.matches('.tune') && (tuned = e.target.open), true);
  box.addEventListener('cancel', () => {
    // leaving the first screen without choosing keeps the sample that is already on the map
    S.first = false;
  });
  $('#openStart').addEventListener('click', open);
  const name = () => ($('#networkName').textContent = APP.net().name || 'My network');
  APP.on('scenario', name);
  name();
  return { open, settings };
})();
