// The strip above the map: the few numbers that matter, and what the last change did to each of them. The places that
// open or close because of it call for attention on the map for a moment.
APP.impact = (() => {
  const { $, S, ready } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { dashboard, place } = APP;
  const box = $('#impact');
  let drawn = null; // the plan the numbers were last shown for
  let timer = 0;

  const signed = (v, digits = 0) => (v > 0 ? '+' : v < 0 ? '−' : '') + number(Math.abs(v), digits);
  // the plan before the change may have been made for another number of days
  const inTime = p => {
    const quick = p.lanes.filter(l => l.kind !== 'in' && l.days <= +APP.goals().fastDays + 1e-9);
    return p.demand ? APP.sum(quick, l => l.qty) / p.demand : 0;
  };
  // name, value, how it reads, how a difference reads, whether less is better (null: neither), a line below
  const FIGURES = [
    ['Cost a year', p => p.cost, money, d => money(d, true), true],
    ['Warehouses', p => p.open.length, v => String(v), d => signed(d), null],
    [() => `Delivered in ${APP.inDays()}`, inTime, v => percent(v), d => `${signed(d * 100)} ${Math.round(Math.abs(d * 100)) === 1 ? 'pt' : 'pts'}`, false], // prettier-ignore
    [
      'To invest, once',
      p => dashboard.investment(p),
      v => (v ? money(v) : 'nothing'),
      d => money(d, true),
      true,
      p => dashboard.payback(p) && `back in ${dashboard.payback(p)}`,
    ],
    ['Freight CO₂', p => p.co2, v => `${number(v)} t`, d => `${signed(d)} t`, true],
  ];
  const turned = (a, b) => [
    ...b.open.filter(id => !a.open.includes(id)),
    ...a.open.filter(id => !b.open.includes(id) && APP.node(id)),
  ];

  function tile([name, of, read, by, less, more], now, was, today, hit) {
    const title = typeof name === 'function' ? name() : name;
    const v = of(now);
    const old = was ? of(was) : null;
    const same = was && read(old) === read(v);
    const d = was && !same ? v - old : 0;
    const tone = !d || less == null ? '' : d < 0 === less ? 'better' : 'worse';
    const badge = d ? `<span class="by ${tone}">${d > 0 ? '▲' : '▼'} ${by(d).replace(/^[+−]/, '')}</span>` : '';
    const notes = [
      was && (same ? 'no change' : `was ${read(old)}`),
      today && title !== 'To invest, once' && `today ${read(of(today))}`,
      (!was || same) && more && more(now),
    ].filter(Boolean);
    return `<div class="figure${d ? ' changed' : ''}${hit && d ? ' hit' : ''}" data-tone="${tone}"><span class="label">${escape(title)}</span><span class="value">${read(v)}${badge}</span><span class="sub">${notes.map(n => `<span>${n}</span>`).join('')}</span></div>`;
  }
  function render() {
    const p = ready() ? S.plan : null;
    box.hidden = !p;
    if (!p) return;
    const was = S.was && S.was.plan && S.was.plan.lanes && S.was.plan !== p ? S.was.plan : null;
    const today = S.today && S.today.lanes && !S.behind ? S.today : null;
    const hit = was && drawn !== p; // only the first time it is shown
    const label = was ? S.was.label : '';
    const answers = APP.answers.changed();
    const said = S.told.startsWith(label + ': ') ? S.told.slice(label.length + 2).replace(/^./, c => c.toUpperCase()) : ''; // prettier-ignore
    box.innerHTML = `<div class="change${was ? ' on' : ''}">${
      was
        ? `<div class="change-head"><span class="label">Your last change</span><button class="btn small" data-impact="before" title="Flip the map to the plan before this change and back">Before / after</button><button class="btn small" data-impact="undo">Undo</button></div><p><b>${escape(label)}.</b> ${escape(said)}${answers ? ` <span class="news">${answers} of your answers ${answers > 1 ? 'are' : 'is'} different now.</span>` : ''}</p>`
        : '<span class="label">Your plan</span><p><b>Try a change on the left, or drag something on the map.</b> These numbers and your answers then show what it does.</p>'
    }</div>${FIGURES.map(f => tile(f, p, was, today, hit)).join('')}`;
    if (!hit || p.draft) return;
    drawn = p;
    const ids = turned(was, p);
    if (!ids.length || document.body.classList.contains('is-telling')) return;
    clearTimeout(timer);
    place.map.pulse(ids);
    timer = setTimeout(() => place.map.pulse(null), 7000);
  }
  // one look at the map as it was, and back again
  let flip = 0;
  function compare() {
    clearTimeout(flip);
    APP.today.show('before');
    flip = setTimeout(() => place.lookingAt() && place.lookingAt() === (S.was && S.was.plan) && APP.today.show('best'), 2600); // prettier-ignore
    if (innerWidth <= 940) $('#mapBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  box.addEventListener('click', e => {
    const what = e.target.dataset.impact;
    if (what === 'undo') APP.undo();
    if (what === 'before') compare();
  });
  APP.on('load', () => {
    clearTimeout(timer);
    place.map.pulse(null);
    drawn = null;
    render();
  });
  APP.on('plan', render);
  APP.on('busy', is => box.classList.toggle('busy', is));
  APP.on('answers', render);
  return { render };
})();
