// The first screen: pick a network, say what may change and what matters, and go.
APP.start = (() => {
  const { $, S } = APP;
  const { escape } = CHARTS;
  const box = $('#start');
  const pick = { network: 'northAmerica', scope: 'all', style: 'Lowest cost', years: 5, growth: 5 };
  const nets = Object.fromEntries(SAMPLES.list.map(s => [s.id, s.make()]));

  function render() {
    const tile = (id, name, text, picture) =>
      `<button class="net" data-net="${id}" aria-pressed="${pick.network === id}">${picture}<b>${escape(name)}</b><span>${escape(text)}</span></button>`;
    const card = (group, value, name, text) =>
      `<button class="card" data-${group}="${escape(value)}" aria-pressed="${pick[group] === value}"><b>${escape(name)}</b><span>${escape(text)}</span></button>`;
    box.innerHTML = `<div class="sheet-in">
      <header><div><h2 class="big">Design a distribution network</h2><p>Which warehouses to run, where the next one goes, and when. Three choices to start; everything can change later.</p></div>${S.first ? '' : '<button class="x" data-close aria-label="Close">×</button>'}</header>
      <h3><i>1</i> The network</h3>
      <div class="nets">${SAMPLES.list.map(s => tile(s.id, s.name, s.text, `<canvas data-preview="${s.id}"></canvas>`)).join('')}
      </div>
      <div class="nets own">
        ${tile('own', 'Your own data', 'Excel or CSV. See what is needed first.', '<div class="glyph"><svg viewBox="0 0 48 48" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2"><path d="M24 32V10m0 0l-8 8m8-8l8 8M10 30v8h28v-8"/></svg></div>')}
        ${tile('blank', 'Empty map', 'Click your sites and customers onto it.', '<div class="glyph"><svg viewBox="0 0 48 48" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2"><path d="M24 12v24M12 24h24"/></svg></div>')}</div>
      <h3><i>2</i> The decision</h3>
      <div class="cards three">${APP.panels.SCOPES.map(([id, name, text]) => card('scope', id, name, text)).join('')}</div>
      <div class="knobs"><label>Plan ahead <select data-years>${[3, 5, 7, 10].map(v => `<option value="${v}" ${v === pick.years ? 'selected' : ''}>${v} years</option>`).join('')}</select></label>
        <label>Demand grows <select data-growth>${[...new Set([-5, 0, 3, 4, 5, 10, 15, 20, 30, pick.growth])]
          .sort((a, b) => a - b)
          .map(v => `<option value="${v}" ${v === pick.growth ? 'selected' : ''}>${v}% a year</option>`)
          .join('')}</select></label></div>
      <h3><i>3</i> What matters most</h3>
      <div class="cards four">${APP.panels.STYLES.map(([name, text]) => card('style', name, name, text)).join('')}</div>
      <footer><span class="hint">Runs in your browser. Nothing you enter is sent anywhere.</span><button class="btn large" data-tour title="Nine short stops on a sample network">Show me around</button><button class="btn primary large" data-go>${pick.network === 'own' ? 'Continue to your data' : 'Find the best network'}</button></footer></div>`;
    for (const c of box.querySelectorAll('[data-preview]')) NetworkMap.preview(c, APP.BASEMAP, nets[c.dataset.preview]);
  }
  function open() {
    if (!box.open) box.showModal();
    render();
  }
  // the study settings chosen here, for whatever network they are used with
  function settings(net) {
    const [, , set] = APP.panels.STYLES.find(s => s[0] === pick.style);
    const sample = SAMPLES.list.find(s => s.id === pick.network) || {};
    return {
      scope: pick.scope,
      goals: { ...MODEL.GOALS, ...sample.goals, ...(net ? APP.panels.goalsOf(set, net) : set) },
      longTerm: { ...APP.LONG_TERM, years: pick.years, growth: pick.growth },
    };
  }
  function go() {
    S.first = false;
    box.close();
    if (pick.network === 'own') return APP.data.open(settings());
    const net = SAMPLES.templates[pick.network]();
    APP.today.open();
    APP.load(APP.fresh(net, settings(net)), 'Here is the best network');
    if (pick.network === 'blank') APP.place.setTool('W');
  }
  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (e.target === box && !S.first) return box.close();
    if (!b) return;
    if (b.dataset.close != null) return box.close();
    if (b.dataset.go != null) return go();
    if (b.dataset.tour != null) {
      if (!SAMPLES.list.some(s => s.id === pick.network)) pick.network = 'northAmerica';
      go();
      return APP.tour.begin();
    }
    const { net, scope, style } = b.dataset;
    if (net) {
      pick.network = net;
      const sample = SAMPLES.list.find(s => s.id === net);
      if (sample) pick.growth = sample.growth;
      box.querySelector('[data-growth]').value = pick.growth;
      box.querySelector('[data-go]').textContent =
        net === 'own' ? 'Continue to your data' : net === 'blank' ? 'Open the map' : 'Find the best network';
    }
    if (scope) pick.scope = scope;
    if (style) pick.style = style;
    for (const x of box.querySelectorAll('[data-net]')) x.setAttribute('aria-pressed', x.dataset.net === pick.network);
    for (const x of box.querySelectorAll('[data-scope]'))
      x.setAttribute('aria-pressed', x.dataset.scope === pick.scope);
    for (const x of box.querySelectorAll('[data-style]'))
      x.setAttribute('aria-pressed', x.dataset.style === pick.style);
  });
  box.addEventListener('dblclick', e => e.target.closest('[data-net]') && go());
  box.addEventListener('change', e => {
    if (e.target.dataset.years != null) pick.years = +e.target.value;
    if (e.target.dataset.growth != null) pick.growth = +e.target.value;
  });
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
