// Questions a network study has to answer. Each one is a button in plain words; the answer takes over the dashboard with
// one sentence, the evidence, and what to do with it.
APP.questions = (() => {
  const { $, S, change, net, unit, short, sum, ready } = APP;
  const { escape, number, money, percent } = CHARTS;
  const { count } = APP.dashboard;
  const place = APP.place;
  const signed = v => money(v, true);

  const QUESTIONS = [
    ['best', 'Which network is best?', 'Sites to open, close and keep, and who serves whom'],
    ['count', 'How many sites do we need?', 'Cost of running one more or one fewer'],
    ['where', 'Where should new sites go?', 'Best spots anywhere on the map, not just the candidates'],
    ['when', 'When should we make each move?', 'A yearly plan with growth, inflation and investment'],
    ['robust', 'Will it hold up?', '200 random futures, and losing any site or source'],
    ['matters', 'What could change the answer?', 'Every assumption 20% lower and higher'],
    ['trade', 'What do speed and carbon cost?', 'The price of faster or greener delivery'],
    ['daily', 'Does it work day to day?', 'A live run with random orders, late trucks and stock'],
  ];
  $('#side-questions').innerHTML =
    '<h2>What do you want to decide?</h2><div class="cards one">' +
    QUESTIONS.map(
      ([id, q, text]) => `<button class="card" data-q="${id}"><b>${q}</b><span>${text}</span></button>`,
    ).join('') +
    '</div>';
  let current = null;
  function mark(id) {
    current = id;
    for (const b of document.querySelectorAll('[data-q]')) b.setAttribute('aria-pressed', b.dataset.q === id);
  }
  function askQuestion(id) {
    if (!ready() && id !== 'where') return;
    if (APP.live.on() && id !== 'daily') APP.live.stop();
    place.map.ghosts([]);
    showYear(0);
    mark(id);
    if (id === 'best') return APP.dashboard.show('strategy');
    if (id === 'daily') return APP.live.begin();
    APP.dashboard.open({ title: QUESTIONS.find(q => q[0] === id)[1], draw: DRAW[id] });
  }
  $('#side-questions').addEventListener('click', e => {
    const b = e.target.closest('[data-q]');
    if (b) askQuestion(b.dataset.q);
  });

  /* ---------------- the years of the long-term plan, on the map ---------------- */
  let year = 0;
  let playing = 0;
  function showYear(n) {
    const a = n && APP.answerTo('roadmap');
    const step = a && a.state === 'done' && a.result && a.result.steps[n - 1];
    year = step ? n : 0;
    if (!step) stopPlaying();
    const sites = step && Object.keys(step.sites).length;
    place.look(
      step && step.plan,
      step && `<span><b>Year ${n}</b>, ${count(sites, 'site')}, ${money(step.run)} to run</span>`,
    );
    for (const c of document.querySelectorAll('[data-year]')) c.setAttribute('aria-pressed', +c.dataset.year === year);
  }
  function stopPlaying() {
    clearInterval(playing);
    playing = 0;
    const b = $('#playYears');
    if (b) b.textContent = '▶ Play the years';
  }
  function play() {
    if (playing) return stopPlaying();
    showYear(1);
    $('#playYears').textContent = 'Pause';
    playing = setInterval(() => (year && year < S.scenario.longTerm.years ? showYear(year + 1) : stopPlaying()), 1800);
  }
  $('#dock').addEventListener('click', e => {
    if (e.target.id === 'playYears') play();
    const card = e.target.closest('[data-year]');
    if (!card) return;
    stopPlaying();
    showYear(+card.dataset.year === year ? 0 : +card.dataset.year);
  });
  APP.on('look', () => showYear(0));

  /* ---------------- pieces ---------------- */
  const say = (text, more = '') => `<p class="say">${text}</p>${more}`;
  function progress(a, text) {
    if (a.state === 'error') return `<p class="wait">This one stopped: ${escape(a.error)}</p>`;
    return `<p class="wait">${text}${a.progress ? ` ${percent(a.progress)}` : ''}</p><div class="progress"><i style="width:${(a.progress || 0.04) * 100}%"></i></div>`;
  }
  const layout = (body, text, left, right) =>
    (body.innerHTML = `${text}<div class="finding"><div class="plot" data-left>${left || ''}</div><div class="facts" data-right>${right || ''}</div></div>`);
  const plot = body => body.querySelector('[data-left]');

  const DRAW = {
    /* ---- how many ---- */
    count(body) {
      const points = S.points && S.points.filter(p => !p.unmet);
      if (!points || !points.length) return (body.innerHTML = '<p class="wait">Pricing every number of sites…</p>');
      const best = points.reduce((a, b) => (b.cost < a.cost ? b : a));
      const next = [...points].sort((a, b) => a.cost - b.cost)[1];
      const small = S.points.length - points.length;
      const close = next && next.cost - best.cost < best.cost * 0.01;
      layout(
        body,
        say(
          `<b>${count(best.n, 'site')} ${best.n === 1 ? 'costs' : 'cost'} least, ${money(best.cost)} a year.</b> ${next ? `${count(next.n, 'site')} would cost ${money(next.cost - best.cost)} more${close ? ', a small enough gap to let speed or risk decide' : ''}.` : ''} ${small ? `Fewer than ${points[0].n} cannot deliver everything.` : ''}`,
        ),
        '',
        `<table><thead><tr><th class="num">Sites</th><th class="num">Cost a year</th><th class="num">Above the lowest</th><th class="num">Days</th><th></th></tr></thead><tbody>${points.map(p => `<tr${p.n === S.plan.open.length ? ' class="now"' : ''}><td class="num">${p.n}</td><td class="num">${money(p.cost)}</td><td class="num">${p === best ? 'lowest' : signed(p.cost - best.cost)}</td><td class="num">${number(p.days, 1)}</td><td><button class="btn small" data-count="${p.n}">Use</button></td></tr>`).join('')}</tbody></table>`,
      );
      CHARTS.curve(plot(body), points, S.plan.open.length, p => APP.panels.setCount(p.n));
    },

    /* ---- where ---- */
    where(body) {
      const a = APP.ask('greenfield', { kind: 'greenfield', options: { cities: SAMPLES.CITIES } });
      if (a.state !== 'done') return (body.innerHTML = progress(a, 'Searching the whole map…'));
      const r = a.result;
      if (!r) return (body.innerHTML = '<p class="wait">Add customers and a source first.</p>');
      const fresh = r.proposals.filter(p => !p.standing);
      const good = fresh.filter(p => p.chosen);
      place.map.ghosts(fresh);
      const gain = r.before && r.after ? r.before.cost - r.after.cost : 0;
      const verdict = good.length
        ? `<b>Adding ${good
            .map(p => escape(p.name))
            .join(' and ')
            .replace(
              / and (?=.* and )/g,
              ', ',
            )} would save another ${money(gain)} a year.</b> The full model picks ${good.length === 1 ? 'it' : 'them'} over your candidates.`
        : `<b>Your candidates already cover the best spots.</b> The full model would not pay for any of the new ones.`;
      const rows = r.proposals.map(
        p =>
          `<tr><td>${escape(p.name)}</td><td class="num">${number(p.volume)}</td><td>${p.standing ? `close to ${escape(short(p.standing))}` : 'new'}</td><td>${p.chosen ? 'picked' : 'not needed'}</td><td>${p.standing ? '' : `<button class="btn small" data-propose="${escape(p.name)}">Add</button>`}</td></tr>`,
      );
      layout(
        body,
        say(
          `${verdict} From a blank map, ${count(r.proposals.length, 'site')} would carry the freight at the lowest cost.`,
          good.length
            ? `<button class="btn primary" data-propose="*">Add ${good.length === 1 ? 'it' : `all ${good.length}`} as ${good.length === 1 ? 'a candidate' : 'candidates'}</button>`
            : '',
        ),
        '',
        `<table><thead><tr><th>Best spots</th><th class="num">Would carry</th><th></th><th>Full model</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="hint">Costs, capacity and handling of a new site follow your typical site, scaled to its volume. Dashed buildings on the map are suggestions.</p>`,
      );
      const best = r.byCount.reduce((x, y) => (y.cost < x.cost ? y : x));
      CHARTS.curve(
        plot(body),
        r.byCount.map(p => ({ ...p, days: null, open: [] })),
        best.n,
      );
    },

    /* ---- when ---- */
    when(body) {
      const o = S.scenario.longTerm;
      const a = APP.ask('roadmap', { kind: 'roadmap', options: { ...o } });
      if (a.state !== 'done') return (body.innerHTML = progress(a, 'Pricing every mix of moves in every year…'));
      const r = a.result;
      if (!r)
        return (body.innerHTML =
          '<p class="wait">No path fits. Allow more moves in one year in Setup, under “Long-term plan”.</p>');
      const all = r.steps.flatMap(s => [
        ...s.opened.map(id => ['open', id, s.year]),
        ...s.extended.map(id => ['extend', id, s.year]),
        ...s.closed.map(id => ['close', id, s.year]),
      ]);
      const doing = [
        ['open', 'opening'],
        ['extend', 'extending'],
        ['close', 'closing'],
      ];
      const first = doing
        .map(([what, word]) => [word, all.filter(m => m[2] === 1 && m[0] === what).map(m => m[1])])
        .filter(m => m[1].length)
        .map(([word, ids]) => `${word} ${escape(APP.list(ids))}`);
      const invest = sum(r.steps, s => s.cost);
      const saves = r.stay ? r.stay.total - r.total : 0;
      const start = first.length
        ? `Start by ${first.join(' and ')}.`
        : all.length
          ? `Nothing needs to change until year ${all[0][2]}.`
          : 'Today’s sites stay the right ones.';
      const high = Math.max(...r.steps.map(s => s.run));
      const card = s => {
        const line = (list, tone, what) =>
          list.map(id => `<li><em class="${tone}">${what}</em> ${escape(short(id))}</li>`).join('');
        const moves =
          line(s.opened, 'open', 'Open') + line(s.extended, 'open', 'Extend') + line(s.closed, 'close', 'Close');
        return `<button class="year-card" data-year="${s.year}" aria-pressed="${s.year === year}" title="Show year ${s.year} on the map"><h4>Year ${s.year}</h4><ul class="moves">${moves || '<li class="hint">No moves</li>'}</ul>
          <div class="mini"><i style="height:${((100 * s.run) / high).toFixed(0)}%"></i></div>
          <dl><dt>Running</dt><dd>${money(s.run)}</dd><dt>Investment</dt><dd>${s.cost ? money(s.cost) : '–'}</dd><dt>Sites</dt><dd>${Object.keys(s.sites).length}, ${percent(s.used)} full</dd>${s.unmet > 1 ? `<dt class="worse">Not delivered</dt><dd class="worse">${number(s.unmet)}</dd>` : ''}</dl></button>`;
      };
      const knobs = [
        ['growth', 'Growth a year', [-5, 0, 3, 5, 10, 15, 20, 30], '%'],
        ['pace', 'Most moves a year', [1, 2, 3, 4, 99], ''],
        ['years', 'Years', [3, 5, 7, 10], ''],
      ].map(
        ([k, text, list, end]) =>
          `<label>${text} <select data-long="${k}">${[...new Set([...list, o[k]])]
            .sort((x, y) => x - y)
            .map(
              v => `<option value="${v}" ${v === o[k] ? 'selected' : ''}>${v === 99 ? 'no limit' : v + end}</option>`,
            )
            .join('')}</select></label>`,
      );
      body.innerHTML =
        say(
          `<b>${start}</b> ${all.length ? `${count(all.length, 'move')} over ${o.years} years, ${money(invest)} invested.` : ''} ${r.stay ? (saves > 0 ? `Worth ${money(saves)} in today’s money against keeping today’s sites${r.stay.unmet ? `, which would leave ${percent(r.stay.unmet)} of demand undelivered` : ''}.` : '') : ''} ${r.once.total < r.total - 1e4 ? `Doing everything in year 1 would gain ${money(r.total - r.once.total)} more, if you can handle it.` : r.once.total > r.total + 1e4 ? `Spreading the moves out beats doing everything in year 1 by ${money(r.once.total - r.total)}.` : ''}`,
          `<div class="knobs"><button class="btn small" id="playYears">▶ Play the years</button>${knobs.join('')}</div>`,
        ) +
        `<div class="years">${r.steps.map(card).join('')}</div><p class="hint">Demand grows ${o.growth}% and costs ${o.inflation}% a year; future money is discounted at ${o.discount}%. Capacity kept free: ${APP.goals().spare}%. Change these in Setup.</p>`;
    },

    /* ---- robust ---- */
    robust(body) {
      const a = APP.dashboard.runFutures();
      const rows = a.state === 'done' ? a.result : a.result && a.result.rows;
      if (!rows) return (body.innerHTML = progress(a, 'Running every network through the same random futures…'));
      const plan = rows[0];
      const calmest = [...rows].sort((x, y) => x.worst - y.worst)[0];
      const today = rows.find(r => r.name === 'Today');
      const k = S.knock;
      const worst = k && k.rows[0];
      const lost = k && k.rows.filter(r => r.lost > 0.005);
      const text =
        calmest === plan
          ? '<b>Yes. This plan also has the mildest bad years of the networks tested.</b>'
          : calmest.mean > plan.mean
            ? `<b>Mostly. ${escape(calmest.name)} would soften the worst years by ${money(plan.worst - calmest.worst)}</b>, for ${money(calmest.mean - plan.mean)} more on average.`
            : `<b>Not as well as it could. ${escape(calmest.name)} would soften the worst years by ${money(plan.worst - calmest.worst)}</b> and cost ${money(plan.mean - calmest.mean)} less on average, because an ordinary year leaves this plan little room.`;
      layout(
        body,
        say(
          `${text} ${plan.misses ? `It misses orders in ${percent(plan.misses, plan.misses < 0.1 ? 1 : 0)} of the futures` : 'It never misses orders'}${today ? `, today’s network in ${percent(today.misses)}` : ''}. ${worst ? `The costliest loss is ${escape(short(worst.id))}, ${money(worst.week)} for each week it is down.` : ''} ${lost && lost.length ? `Without ${escape(short(lost[0].id))}, ${percent(lost[0].lost)} of demand cannot be served.` : ''}`,
          a.state === 'busy' ? `<div class="progress"><i style="width:${(a.progress || 0) * 100}%"></i></div>` : '',
        ),
        '',
        `<table><thead><tr><th>Network</th><th class="num">Average</th><th class="num">Worst 1 in 20</th><th class="num">Cheapest in</th><th class="num">Misses orders in</th></tr></thead><tbody>${rows.map((r, i) => `<tr${i ? '' : ' class="now"'}><td>${escape(r.name)}</td><td class="num">${money(r.mean)}</td><td class="num">${money(r.worst)}</td><td class="num">${percent(r.wins)}</td><td class="num">${percent(r.misses, r.misses && r.misses < 0.1 ? 1 : 0)}</td></tr>`).join('')}</tbody></table><p class="hint">Demand varies by 15% overall and 10% per customer, freight prices by 20%, and every site and source has a 5% chance of losing two months. The flows adapt, the sites do not. Saved plans join the test.</p>`,
      );
      CHARTS.ranges(
        plot(body),
        rows.map((r, i) => ({
          name: r.name,
          low: r.low,
          median: r.median,
          high: r.high,
          strong: !i,
          tip: `<b>${escape(r.name)}</b><br>9 in 10 futures fall between ${money(r.low)} and ${money(r.high)}<br>The middle one: ${money(r.median)}`,
        })),
      );
    },

    /* ---- what matters ---- */
    matters(body) {
      const a = APP.ask('sensitivity', { kind: 'sensitivity', options: {} });
      const r = a.result;
      if (!r || !r.rows || !r.rows.length) return (body.innerHTML = progress(a, 'Trying every assumption…'));
      const names = side =>
        [...side.opens.map(id => '+ ' + short(id)), ...side.closes.map(id => '− ' + short(id))].join(', ');
      const turns = r.rows.filter(x => x.low.stick > r.base * 1e-3 || x.high.stick > r.base * 1e-3);
      const [top] = r.rows;
      layout(
        body,
        say(
          `<b>${escape(top.label)} ${/s$/.test(top.label) && top.label !== 'Duties' ? 'move' : 'moves'} the cost most, up to ${money(top.swing)} a year.</b> ${turns.length ? `The choice of sites is sensitive to ${turns.map(x => x.label.toLowerCase()).join(', ')}: keeping this plan would cost up to ${money(Math.max(...turns.flatMap(x => [x.low.stick, x.high.stick])))} a year if ${turns.length === 1 ? 'it turns' : 'they turn'} out differently.` : 'The choice of sites itself is safe: keeping it stays within 0.1% of the best in every case.'}`,
          a.state === 'busy' ? `<div class="progress"><i style="width:${(a.progress || 0) * 100}%"></i></div>` : '',
        ),
        '',
        `<table><thead><tr><th>${r.by}% off</th><th>Best sites if lower</th><th>Best sites if higher</th><th class="num">Cost of sticking</th></tr></thead><tbody>${r.rows.map(x => `<tr><td>${escape(x.label)}</td><td>${escape(names(x.low)) || 'same'}</td><td>${escape(names(x.high)) || 'same'}</td><td class="num">${money(Math.max(x.low.stick, x.high.stick))}</td></tr>`).join('')}</tbody></table>`,
      );
      CHARTS.tornado(
        plot(body),
        r.rows.map(x => ({
          label: x.label,
          low: x.low.cost,
          high: x.high.cost,
          tip: `<b>${escape(x.label)}</b><br>${r.by}% lower: ${signed(x.low.cost)}<br>${r.by}% higher: ${signed(x.high.cost)}`,
        })),
        r.by,
      );
    },

    /* ---- speed and carbon ---- */
    trade(body) {
      body.innerHTML =
        say('<b>Click a point to make it the goal.</b> Each one is the cheapest network that gets there.') +
        '<div class="finding even"><section><h3>Faster</h3><div class="plot" data-left></div></section><section><h3>Greener</h3><div class="plot" data-right></div></section></div>';
      APP.dashboard.frontier(body.querySelector('[data-left]'), 'speed');
      APP.dashboard.frontier(body.querySelector('[data-right]'), 'carbon');
    },
  };

  /* ---------------- acting on an answer ---------------- */
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.count) APP.panels.setCount(+b.dataset.count);
    if (b.dataset.propose) {
      const a = APP.answerTo('greenfield');
      if (!a || !a.result) return;
      const fresh = a.result.proposals.filter(p => !p.standing);
      const chosen =
        b.dataset.propose === '*' ? fresh.filter(p => p.chosen) : fresh.filter(p => p.name === b.dataset.propose);
      change(
        `Added ${chosen.map(p => p.name).join(', ')} as ${chosen.length > 1 ? 'candidates' : 'a candidate'}`,
        s => {
          for (const p of chosen) {
            const id = place.uniqueName('DC ' + p.name);
            s.net.nodes.push({ id, type: 'W', country: p.country, lat: p.lat, lon: p.lon });
            s.net.facilities.push({ id, ...p.facility });
          }
        },
        { panels: true },
      );
      place.map.ghosts([]);
      askQuestion('best');
    }
  });
  $('#dock').addEventListener('change', e => {
    const k = e.target.dataset.long;
    if (!k || e.target.tagName !== 'SELECT') return;
    S.scenario.longTerm[k] = +e.target.value;
    APP.keep();
    APP.emit('panels');
    APP.emit('long');
  });

  const refresh = () => APP.dashboard.isSpecial() && !APP.live.on() && APP.dashboard.render();
  APP.on('answer', refresh);
  APP.on('curve', () => current === 'count' && refresh());
  APP.on('long', () => {
    showYear(0);
    if (current !== 'when' || !APP.dashboard.isSpecial() || !ready()) return;
    APP.ask('roadmap', { kind: 'roadmap', options: { ...S.scenario.longTerm } }, { again: true });
    refresh();
  });
  APP.on('leave', () => showYear(0));
  APP.on('leave', () => mark(APP.dashboard.isSpecial() ? current : S.view === 'strategy' ? 'best' : null));
  APP.on('load', () => mark('best'));
  mark('best');
  return { ask: askQuestion, QUESTIONS };
})();
