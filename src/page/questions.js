// Questions a network study has to answer. Each one is a button in plain words; the answer takes over the dashboard with
// one sentence, the evidence, and what to do with it.
APP.questions = (() => {
  const { $, S, change, net, unit, short, sum, ready } = APP;
  const { escape, number, money, percent, price } = CHARTS;
  const { count } = APP.dashboard;
  const place = APP.place;
  const signed = v => money(v, true);

  const GROUPS = {
    'The decision': [
      ['best', 'Which network is best?', 'Sites to open, close and keep'],
      ['inplace', 'What can we win right away?', 'Without moving a warehouse'],
      ['decide', 'Is it worth doing?', 'Options, payback, the cost of waiting'],
      ['when', 'When should we make each move?', 'A yearly plan with growth and budget'],
      ['hold', 'Does the plan still hold?', 'Newer numbers, and what to watch'],
    ],
    'The network': [
      ['count', 'How many sites do we need?', 'Cost of running one more or one fewer'],
      ['where', 'Where should new sites go?', 'Best spots anywhere on the map'],
      ['tariffs', 'Pay the tariff, switch or move?', 'What a new tariff costs, and the way out'],
      ['trade', 'What do speed and carbon cost?', 'The price of faster or greener delivery'],
    ],
    'How to run it': [
      ['ways', 'Own, automate or rent?', 'From what volume each way pays'],
      ['offer', 'Is this offer any good?', 'What a warehouse quote is worth'],
      ['rounds', 'Which orders share a truck?', 'Delivery rounds, and what they save'],
      ['daily', 'Does it work day to day?', 'A live run with random orders'],
    ],
    'What could go wrong': [
      ['robust', 'Will it hold up?', '200 random futures, any place lost'],
      ['source', 'Do we depend on one country?', 'What a stop there would cost'],
      ['matters', 'What could change the answer?', 'Every assumption 20% lower and higher'],
    ],
  };
  const QUESTIONS = Object.values(GROUPS).flat();
  const card = ([id, q, text]) => `<button class="card" data-q="${id}"><b>${q}</b><span>${text}</span></button>`;
  $('#side-questions').innerHTML = Object.entries(GROUPS)
    .map(([name, list]) => `<h2>${name}</h2><div class="cards one">${list.map(card).join('')}</div>`)
    .join('');
  let current = null;
  function mark(id) {
    current = id;
    for (const b of document.querySelectorAll('[data-q]')) b.setAttribute('aria-pressed', b.dataset.q === id);
  }
  function askQuestion(id) {
    if (!ready() && id !== 'where') return;
    if (id !== 'daily') APP.live.stop();
    place.map.ghosts([]);
    showRounds(null);
    showYear(0);
    if (id !== 'decide') APP.decision.leave();
    mark(id);
    if (id === 'best') return APP.dashboard.show('strategy');
    if (id === 'daily') return APP.live.begin();
    APP.dashboard.open({ title: QUESTIONS.find(q => q[0] === id)[1], draw: DRAW[id] });
  }
  // one more question, about one site: why is it in the plan, or why not?
  let whyId = null;
  let whyAsked = null;
  function askWhy(id) {
    const s = ready() && S.plan.sites[id];
    if (!s) return;
    if (APP.live.on()) APP.live.stop();
    whyId = id;
    mark('why');
    APP.dashboard.open({ title: s.open ? `Why ${short(id)}?` : `Why not ${short(id)}?`, draw: DRAW.why });
  }
  $('#side-questions').addEventListener('click', e => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    askQuestion(b.dataset.q);
    // in a narrow window the questions are below the answers, and the first line stays at the top
    const top = id => $(id).getBoundingClientRect().top;
    if (top('#dock') < 0 || top('#dock') > innerHeight - 150)
      scrollBy({
        top: top(b.dataset.q === 'daily' ? '#mapBox' : '#dock') - $('#answer').offsetHeight,
        behavior: 'smooth',
      });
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
  APP.on('look', () => {
    showYear(0);
    if (trucks) APP.dashboard.show('strategy');
  });

  /* ---------------- pieces ---------------- */
  const say = (text, more = '') => `<p class="say">${text}</p>${more}`;
  function progress(a, text) {
    if (a.state === 'error') return `<p class="wait">This one stopped: ${escape(a.error)}</p>`;
    return `<p class="wait">${text}${a.progress ? ` ${percent(a.progress)}` : ''}</p><div class="progress"><i style="width:${(a.progress || 0.04) * 100}%"></i></div>`;
  }
  const layout = (body, text, left, right) =>
    (body.innerHTML = `${text}<div class="finding"><div class="plot" data-left>${left || ''}</div><div class="facts" data-right tabindex="0">${right || ''}</div></div>`);
  const plot = body => body.querySelector('[data-left]');

  const stop = { months: 3, every: 10 }; // how long the largest foreign origin stops, and how often
  const setCountry = cap =>
    change(
      cap >= 100 ? 'No limit on buying abroad' : `At most ${cap}% bought in one foreign country`,
      s => (s.goals.maxCountry = cap),
      { panels: true },
    );

  let waysOf = null; // the site whose curves are drawn
  let roundsOf = 0; // customers per truck looked at, 0 = what the plan uses
  let roundsAsked = 0;
  let trucks = null; // the rounds on the map
  function showRounds(r, on = -1) {
    if (!r && !trucks) return;
    if (r && r !== trucks && r.now !== r.stops && r.list.length)
      place.look(r.plan, `<span>With up to <b>${r.stops} customers per truck</b></span>`);
    if (!r) place.look(null);
    trucks = r;
    place.map.rounds(r ? r.list.map((x, i) => ({ site: x.site, stops: x.stops, on: i === on })) : []);
  }
  function pickRounds(n) {
    roundsOf = n;
    APP.dashboard.render();
  }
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
      const a = APP.ask('greenfield', {
        kind: 'greenfield',
        options: {
          cities: SAMPLES.CITIES.map(c => ({ ...c, local: LOCAL.running(c) })),
          local: Object.fromEntries(APP.ofType('W').map(n => [n.id, LOCAL.running(n)])),
        },
      });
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
        `<table><thead><tr><th>Best spots</th><th class="num">Would carry</th><th></th><th>Full model</th><th></th></tr></thead><tbody>${rows.join('')}</tbody></table><p class="hint">Costs and capacity of a new site follow your typical site, scaled to its volume and, in the US, to the rents and wages of the place. Dashed buildings on the map are suggestions.</p>`,
      );
      const best = r.byCount.reduce((x, y) => (y.cost < x.cost ? y : x));
      CHARTS.curve(
        plot(body),
        r.byCount.map(p => ({ ...p, days: null, open: [] })),
        best.n,
      );
    },

    /* ---- is it worth it ---- */
    decide: body => APP.decision.draw(body),
    offer: body => APP.offer.draw(body),
    hold: body => APP.hold.draw(body),
    inplace: body => APP.inplace.draw(body),
    tariffs: body => APP.tariffs.draw(body),

    /* ---- when ---- */
    when(body) {
      const o = S.scenario.longTerm;
      const a = APP.ask('roadmap', { kind: 'roadmap', options: { ...o } });
      if (a.state !== 'done') return (body.innerHTML = progress(a, 'Pricing every mix of moves in every year…'));
      const r = a.result;
      if (!r)
        return (body.innerHTML =
          '<p class="wait">No path fits. Allow more moves in one year in Setup, under “Long-term plan”.</p>');
      const all = r.steps.flatMap(s => s.moves.map(([what, id]) => [what, id, s.year]));
      const doing = [
        ['open', 'opening', 'Open'],
        ['rent', 'renting space in', 'Rent'],
        ['build', 'moving from rented space into your own building in', 'Own'],
        ['automate', 'automating', 'Automate'],
        ['extend', 'extending', 'Extend'],
        ['hand', 'handing to a provider', 'Hand over'],
        ['close', 'closing', 'Close'],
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
        const moves = doing
          .flatMap(([what, , verb]) => s.moves.filter(m => m[0] === what).map(m => [what, verb, m[1], m[2]]))
          .map(
            ([what, verb, id, way]) =>
              `<li><em class="${what === 'close' ? what : 'open'}">${verb}</em> ${escape(short(id))}${way === 'automated' ? ', automated' : ''}</li>`,
          )
          .join('');
        return `<button class="year-card" data-year="${s.year}" aria-pressed="${s.year === year}" title="Show year ${s.year} on the map"><h4>Year ${s.year}</h4><ul class="moves">${moves || '<li class="hint">No moves</li>'}</ul>
          <div class="mini"><i style="height:${((100 * s.run) / high).toFixed(0)}%"></i></div>
          <dl><dt>Running</dt><dd>${money(s.run)}</dd><dt>Investment</dt><dd>${s.cost ? money(s.cost) : '–'}</dd><dt>Sites</dt><dd>${Object.keys(s.sites).length}, ${percent(s.used)} full</dd>${s.over > 1 ? `<dt>Rented next door</dt><dd>${number(s.over)}</dd>` : ''}${s.unmet > 1 ? `<dt class="worse">Not delivered</dt><dd class="worse">${number(s.unmet)}</dd>` : ''}</dl></button>`;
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
          `<b>${start}</b> ${all.length ? `${count(all.length, 'move')} over ${o.years} years, ${money(invest)} invested.` : ''} ${r.stay ? (saves > 0 ? `Worth ${money(saves)} in today’s money against keeping today’s sites${r.stay.over[o.years - 1] > 0.002 ? `, which would need rented space for ${percent(r.stay.over[o.years - 1])} of the volume by year ${o.years}` : ''}.` : '') : ''} ${r.once.total < r.total - 1e4 ? `Doing everything in year 1 would gain ${money(r.total - r.once.total)} more, if you can handle it.` : r.once.total > r.total + 1e4 ? `Spreading the moves out beats doing everything in year 1 by ${money(r.once.total - r.total)}.` : ''}`,
          `<div class="knobs"><button class="btn small" id="playYears">▶ Play the years</button>${knobs.join('')}</div>`,
        ) +
        `<div class="years">${r.steps.map(card).join('')}</div><p class="hint">Demand grows ${o.growth}% and costs ${o.inflation}% a year; future money is discounted at ${o.discount}%. A change works after ${count(o.lead, 'month')}. Capacity kept free: ${APP.goals().spare}%. Change these in Setup.</p>`;
    },

    /* ---- own, automate or rent ---- */
    ways(body) {
      const a = APP.ask('ways', { kind: 'ways' });
      const r = a.result;
      if (!r) return (body.innerHTML = progress(a, 'Pricing every site in three ways…'));
      if (!r.rows.length) return (body.innerHTML = '<p class="wait">No site runs in this plan.</p>');
      const G = APP.goals();
      const saves = r.own - r.free;
      const both = [
        r.automated.length && `automate ${escape(APP.list(r.automated))}`,
        r.rented.length && `rent space in ${escape(APP.list(r.rented))}`,
      ].filter(Boolean);
      const allowed = G.automate && G.rent;
      const text = !both.length
        ? '<b>Run every site yourself.</b> Neither automation nor contract space pays at these volumes.'
        : `<b>${allowed ? 'This plan mixes them' : 'A mix would be cheaper'}: ${both.join(' and ')}.</b> That saves ${money(saves)} a year against running every site yourself${allowed ? '' : `, with ${count(r.sites, 'site')} in all`}.`;
      const row = r.rows.find(x => x.id === waysOf) || r.rows.find(x => x.options.length > 2) || r.rows[0];
      const NAMES = { own: 'Your own', automated: 'Automated', contract: 'Contract' };
      const COLORS = { own: CHARTS.BLUE, automated: CHARTS.GREEN, contract: CHARTS.AMBER };
      const cell = (x, way) => {
        const o = x.options.find(y => y.way === way);
        if (!o) return '<td class="num hint">–</td>';
        if (x.units > o.most * 1.0001) return '<td class="num hint">too small</td>';
        const low = Math.min(...x.options.filter(y => x.units <= y.most * 1.0001).map(y => y.cost));
        return `<td class="num${o.cost <= low + 1e-9 ? ' least' : ''}">${price(o.cost, 2)}</td>`;
      };
      layout(
        body,
        say(
          text,
          both.length || allowed
            ? `<div class="knobs"><button class="btn small${allowed ? '' : ' primary'}" data-ways="${allowed ? 0 : 1}">${allowed ? 'Go back to own sites only' : 'Let the plan choose per site'}</button></div>`
            : '',
        ),
        '',
        `<table><thead><tr><th>Cost per unit at</th><th class="num">Units a year</th><th class="num">Your own</th><th class="num">Automated</th><th class="num">Contract</th><th class="num">Automation pays back</th></tr></thead><tbody>${r.rows
          .map(
            x =>
              `<tr${x === row ? ' class="now"' : ''}><td><button class="link" data-way-of="${escape(x.id)}">${escape(short(x.id))}</button></td><td class="num">${number(x.units)}</td>${['own', 'automated', 'contract'].map(w => cell(x, w)).join('')}<td class="num">${x.payback ? (x.payback > 30 ? 'never' : `in ${number(x.payback, 1)} years`) : '–'}</td></tr>`,
          )
          .join(
            '',
          )}</tbody></table><p class="hint">Building, handling and one-off costs over ${G.years} years; freight and stock stay the same. Automating costs ${G.autoYears} times the yearly running cost and saves ${G.autoSaves}% of handling. Contract space asks ${G.rentExtra}% more than a full site of your own, and is only offered for new sites. Change these in Setup.</p>`,
      );
      const left = plot(body);
      left.innerHTML = `<h3>${escape(short(row.id))}: cost per unit by volume</h3><div class="plot"></div>`;
      left.classList.add('stack');
      CHARTS.breakEven(
        left.querySelector('.plot'),
        row.options.map(o => ({ ...o, name: NAMES[o.way], color: COLORS[o.way] })),
        row.units,
        { unit: unit(), format: v => (v >= 1000 ? number(v / 1000) + 'k' : number(v)) },
      );
    },

    /* ---- why this one ---- */
    why(body) {
      const id = whyId;
      const site = S.plan.sites[id];
      if (!site) return APP.dashboard.show('strategy');
      const a = APP.ask('why', { kind: 'why', id }, { again: whyAsked !== id });
      whyAsked = id;
      const r = a.result;
      if (!r && a.state !== 'done')
        return (body.innerHTML = progress(a, 'Finding the best network the other way round…'));
      const name = escape(short(id));
      if (!r || r.now !== site.open)
        return (body.innerHTML = say(
          site.open
            ? `<b>The network cannot do without ${name}</b> under the rules you set.`
            : `<b>${name} cannot be used</b> under the rules you set, such as the number of sites or the scope of the study.`,
        ));
      const NAMES = {
        'Paying more than the cheapest source': 'Purchase prices',
        'Site changes': 'Opening and closing',
      };
      const terms = r.terms
        .map(t => ({ label: NAMES[t.label] || t.label, value: t.change }))
        .sort((x, y) => x.value - y.value);
      const down = terms[0] && terms[0].value < -500 ? terms[0] : null;
      const up = terms.length && terms[terms.length - 1].value > 500 ? terms[terms.length - 1] : null;
      const lower = t => t.label.toLowerCase();
      const others = [
        r.opens.length && `open ${escape(APP.list(r.opens))}`,
        r.closes.length && `drop ${escape(APP.list(r.closes))}`,
      ].filter(Boolean);
      const small =
        Math.abs(r.cost) < 500 ? 'about the same' : `${money(Math.abs(r.cost))} a year ${r.cost > 0 ? 'more' : 'less'}`;
      const people = `${count(r.customers, 'customer')}${r.from.length ? `${r.now ? ', who would move mostly to ' : ' now served mostly from '}${escape(APP.list(r.from.slice(0, 2)))}` : ''}`;
      const gains = down && `save ${money(-down.value)} on ${lower(down)}`;
      const costs = up && `add ${money(up.value)} to ${lower(up)}`;
      const moves = [gains, costs].filter(Boolean).join(r.cost > 0 ? ', but ' : ' and ');
      const text =
        `<b>${r.now ? 'Without' : 'With'} ${name} the network would cost ${small}.</b>` +
        (moves ? ` It would ${moves}.` : '') +
        (r.now
          ? ` It serves ${people}.`
          : r.customers
            ? ` It would take over ${people}.`
            : ' Nobody would be served from it.');
      const hand =
        r.byHand === 'auto'
          ? ''
          : ` You decided this one yourself${r.extra < -500 ? `, and it costs ${money(-r.extra)} a year` : ''}.`;
      const missed = r.unmet > 1 ? ` ${number(r.unmet)} ${escape(unit())} a year would not be delivered.` : '';
      const waiting = a.state === 'busy';
      const turn = (what, unlikely) =>
        r.turns[what]
          ? `${number(Math.abs(r.turns[what] - 1) * 100)}% ${r.now ? 'less' : 'more'}`
          : waiting
            ? '…'
            : unlikely;
      const even = r.even > 0 ? `${money(r.even)}, not ${money(r.fixed)}` : r.now ? '–' : 'not even for free';
      const never = r.now ? 'not even with half' : 'not even with twice as much';
      layout(
        body,
        say(
          `${text}${others.length ? ` The plan would then ${others.join(' and ')}.` : ''}${missed}${hand}`,
          `<div class="knobs"><button class="btn small" data-overrule="${r.against ? 'auto' : r.now ? 'closed' : 'open'}">${r.against ? 'Let the model decide' : r.now ? 'Close it anyway' : 'Use it anyway'}</button></div>`,
        ),
        '',
        `<table><thead><tr><th>What would change the answer</th><th class="num">${r.now !== r.against ? 'Dropped at' : 'Picked at'}</th></tr></thead><tbody>
          <tr><td>Its running cost a year</td><td class="num">${even}</td></tr>
          ${
            r.against
              ? ''
              : `<tr><td>Demand everywhere</td><td class="num">${turn('demand', never)}</td></tr>
          <tr><td>Freight prices</td><td class="num">${turn('freight', never)}</td></tr>`
          }</tbody></table>
          ${r.against ? '' : `<p class="hint">Each line on its own, everything else as it is. Demand and freight were tried at ${r.now ? '10, 20, 35 and 50% less' : '10, 25, 50 and 100% more'}.</p>`}`,
      );
      const left = plot(body);
      left.innerHTML = `<h3>${r.now ? 'Without it' : 'With it'}, a year</h3><div class="plot"></div>`;
      left.classList.add('stack');
      // the ones that matter by name, the small ones together
      const large = [...terms].sort((x, y) => Math.abs(y.value) - Math.abs(x.value)).slice(0, 6);
      const named = terms.filter(t => large.includes(t) && Math.abs(t.value) > 500);
      const rest = r.cost - named.reduce((t, x) => t + x.value, 0);
      CHARTS.changes(
        left.querySelector('.plot'),
        [
          ...named,
          ...(Math.abs(rest) > 500 ? [{ label: 'Everything else', value: rest }] : []),
          { label: 'In total', value: r.cost },
        ],
        'What changes in the cost',
      );
    },

    /* ---- sharing trucks ---- */
    rounds(body) {
      const now = { ...MODEL.GOALS, ...S.scenario.goals }.stops;
      const most = roundsOf || (now > 1 ? now : 4);
      const a = APP.ask('rounds', { kind: 'rounds', options: { stops: most } }, { again: roundsAsked !== most });
      roundsAsked = most;
      const r = a.result;
      if (a.state !== 'done') return (body.innerHTML = progress(a, 'Building the rounds of every site…'));
      if (!r) return APP.dashboard.show('strategy');
      showRounds(r);
      const shared = r.list.reduce((t, x) => t + x.stops.length, 0);
      const sites = [
        r.opens.length && `open ${escape(APP.list(r.opens))}`,
        r.closes.length && `drop ${escape(APP.list(r.closes))}`,
      ].filter(Boolean);
      const text = r.list.length
        ? `<b>${now === most ? 'Sharing trucks saves' : 'Sharing trucks would save'} ${money(r.gain)} a year.</b> ${count(r.list.length, 'round')} ${r.list.length > 1 ? 'reach' : 'reaches'} ${count(shared, 'customer')} whose orders do not fill a truck. ${r.alone.length ? `The other ${number(r.alone.length)} ${r.alone.length > 1 ? 'are' : 'is'} cheaper alone.` : ''}${sites.length ? ` The plan would then ${sites.join(' and ')}.` : now === most ? '' : ' The sites stay the same.'}`
        : `<b>Sharing trucks would save nothing here.</b> Most orders fill a truck by themselves, go as parcels or part loads, or their customers are too far apart. With smaller, more frequent deliveries this can change.`;
      layout(
        body,
        say(
          text,
          `<div class="knobs"><label>Customers per truck <select data-rounds>${[
            2,
            3,
            4,
            6,
            8,
            ...([2, 3, 4, 6, 8].includes(most) ? [] : [most]),
          ]
            .sort((x, y) => x - y)
            .map(n => `<option value="${n}"${n === most ? ' selected' : ''}>up to ${n}</option>`)
            .join('')}</select></label>${
            now === most
              ? '<button class="btn small" data-stops="1">Back to one customer per truck</button>'
              : r.list.length
                ? `<button class="btn primary" data-stops="${most}">Plan with these rounds</button>`
                : ''
          }</div>`,
        ),
        '',
        r.list.length
          ? `<table class="rounds"><thead><tr><th>Round</th><th class="num">Full</th><th class="num">${APP.far().title}</th><th class="num">Days</th><th class="num">Cost</th><th class="num">Alone</th></tr></thead><tbody>${r.list.map((x, i) => `<tr data-round="${i}" tabindex="0"><td>From ${escape(short(x.site))}: ${escape(x.stops.map(short).join(' → '))}</td><td class="num">${percent(x.full)}</td><td class="num">${number(APP.far().show.far(x.km))}</td><td class="num">${number(x.days[x.days.length - 1], 1)}</td><td class="num">${price(x.cost)}</td><td class="num">${price(x.alone)}</td></tr>`).join('')}</tbody></table><p class="hint">One trip each. Point at a round to see its stops in order.</p>`
          : '',
      );
      const left = plot(body);
      left.innerHTML = '<h3>Cost a year, by customers per truck</h3><div class="plot"></div>';
      left.classList.add('stack');
      const low = Math.min(...r.points.map(p => p.cost));
      const base = r.points[0].cost;
      CHARTS.bars(
        left.querySelector('.plot'),
        r.points.map(p => ({
          n: p.n,
          label: p.n === 1 ? 'One' : `Up to ${p.n}`,
          value: base - p.cost,
          text: p.n === 1 ? money(base) : base - p.cost > 500 ? money(p.cost - base, true) : 'the same',
          tip: `<b>${p.n === 1 ? 'One customer' : `Up to ${p.n} customers`} per truck</b><br>${money(p.cost)} a year, ${count(p.sites, 'site')}${p.shared ? `<br>${count(p.shared, 'customer')} on shared trucks` : ''}`,
          color: p.n === most ? undefined : '#5f6b7a',
        })),
        { most: Math.max(1, base - low), pick: p => p.n > 1 && pickRounds(p.n) },
      );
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
          a.state === 'busy'
            ? `<div class="progress"><i style="width:${(a.progress || 0) * 100}%"></i></div>`
            : calmest !== plan && calmest.use
              ? `<button class="btn primary" data-use="${rows.indexOf(calmest)}">Plan with ${escape(calmest.name)}</button>`
              : '',
        ),
        '',
        `<table><thead><tr><th>Network</th><th class="num">Average</th><th class="num">Worst 1 in 20</th><th class="num">Cheapest in</th><th class="num">Misses orders in</th><th></th></tr></thead><tbody>${rows.map((r, i) => `<tr${i ? '' : ' class="now"'}><td>${escape(r.name)}</td><td class="num">${money(r.mean)}</td><td class="num">${money(r.worst)}</td><td class="num">${percent(r.wins)}</td><td class="num">${percent(r.misses, r.misses && r.misses < 0.1 ? 1 : 0)}</td><td>${r.use && a.state === 'done' ? `<button class="btn small" data-use="${i}">Use</button>` : ''}</td></tr>`).join('')}</tbody></table><p class="hint">Demand varies by 15% overall and 10% per customer, freight prices by 20%, and every site and source has a 5% chance of losing two months. The flows adapt, the sites do not. Saved plans join the test.</p>`,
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

    /* ---- depending on one country ---- */
    source(body) {
      const a = APP.ask('sourcing', { kind: 'sourcing' });
      const r = a.result;
      if (a.state !== 'done') return (body.innerHTML = progress(a, 'Planning with less from abroad…'));
      if (!r) return APP.dashboard.show('strategy');
      if (!r.country)
        return (body.innerHTML = say(
          '<b>No. This plan buys nothing abroad.</b> Its sources are all in the country where most of the demand is.',
        ));
      const from = APP.nation(r.country);
      const [free] = r.rows;
      const now = r.rows.find(x => x.cap === r.now) || free;
      const short = r.products.filter(p => p.cover < 0.95).sort((x, y) => x.cover - y.cover);
      const [months, years] = [stop.months, stop.every];
      const loss = x => (x.month * months) / years; // a year, on average
      const extra = x => x.cost - free.cost;
      const ways = [
        ...r.rows.map(x => ({
          name: x.cap === 100 ? 'No limit' : x.cap ? `At most ${x.cap}%` : 'Nothing',
          cap: x.cap,
          share: x.share,
          extra: Math.max(0, extra(x)),
          stop: x.month * months,
          loss: loss(x),
        })),
        {
          name: `${months} month${months > 1 ? 's' : ''} of extra stock`,
          share: free.share,
          extra: r.reserve * months,
          stop: 0,
          loss: 0,
        },
      ];
      const total = x => x.extra + x.loss;
      const best = ways.reduce((x, y) => (total(y) < total(x) ? y : x));
      const what =
        best.cap == null
          ? `keeping ${best.name}`
          : best.cap
            ? `buying at most ${best.cap}% there`
            : 'buying nothing there';
      const advice =
        best.cap === 100
          ? 'At this risk, being ready for it would cost more than it saves.'
          : `At this risk, <b>${what} is the cheapest answer</b>. It costs ${money(best.extra)} a year and takes the expected loss from ${money(ways[0].loss)} to ${money(best.loss)}.`;
      const gap = short.length
        ? ` The other sources can deliver ${short[0].cover < 0.005 ? 'no' : `only ${percent(short[0].cover)} of the`} ${escape(short[0].id)}${short[0].cover < 0.005 ? '' : ' needed'}, so buying less there helps little until ${short[0].cover < 0.005 ? 'one of them can' : 'they can do more'}.`
        : '';
      const choice = (key, list, read) =>
        `<select data-stop="${key}">${list.map(v => `<option value="${v}"${stop[key] === v ? ' selected' : ''}>${read(v)}</option>`).join('')}</select>`;
      layout(
        body,
        say(
          `<b>${escape(from)} supplies ${percent(r.shares[r.country] || 0)} of what you sell.</b> ${now.month < 1000 ? 'The other sources could take over at once.' : `Every month without it would cost ${money(now.month)}${now.lost > 0.005 ? `, and ${percent(now.lost)} of demand would go unserved` : ''}.`}${gap} ${advice}`,
          `<div class="knobs"><label>A stop of ${choice('months', [1, 2, 3, 6, 12], v => (v > 1 ? v + ' months' : '1 month'))}</label><label>once every ${choice('every', [2, 3, 5, 10, 20, 50], v => v + ' years')}</label>${short.length ? '<button class="btn small" data-closer>Try a source closer to home</button>' : ''}</div>`,
        ),
        '',
        `<table><thead><tr><th>Bought in ${escape(from)}</th><th class="num">Share</th><th class="num">Costs more a year</th><th class="num">A stop costs</th><th></th></tr></thead><tbody>${ways
          .map(
            x =>
              `<tr${x.cap === r.now ? ' class="now"' : ''}><td>${x.name}</td><td class="num">${percent(x.share)}</td><td class="num">${x.extra < 500 ? '–' : money(x.extra)}</td><td class="num">${x.stop < 500 ? '–' : money(x.stop)}</td><td>${x.cap == null || x.cap === r.now ? '' : `<button class="btn small" data-country="${x.cap}">Use</button>`}</td></tr>`,
          )
          .join('')}</tbody></table>
          <p class="hint">In a stop, only sources the plan already buys from can step in, up to what they can deliver. A lost sale costs ${price({ ...MODEL.GOALS, ...S.scenario.goals }.lostSale)} a unit. Extra stock is priced at what holding it costs, without the space.</p>`,
      );
      const left = plot(body);
      left.innerHTML = '<h3>What each answer costs a year at this risk</h3><div class="plot"></div>';
      left.classList.add('stack');
      CHARTS.stacked(
        left.querySelector('.plot'),
        ways.map(x => ({
          ...x,
          label: x.name,
          parts: [x.extra, x.loss],
          text: money(total(x)) + (x === best ? ' ✓' : ''),
          tip: `<b>${x.name}</b><br>${money(x.extra)} a year for being ready<br>${money(x.loss)} a year lost on average<br>${money(total(x))} together`,
        })),
        {
          names: ['Being ready', 'Expected loss'],
          colors: [CHARTS.BLUE, CHARTS.ORANGE],
          pick: x => x.cap != null && x.cap !== r.now && setCountry(x.cap),
        },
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
      body.querySelector('.finding').classList.add('even');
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
        say(`${priced() || 'Working out what each step costs…'} Click a point to make it the goal.`) +
        '<div class="finding even"><section><h3>Faster</h3><div class="plot" data-left></div></section><section><h3>Greener</h3><div class="plot" data-right></div></section></div>';
      APP.dashboard.frontier(body.querySelector('[data-left]'), 'speed');
      APP.dashboard.frontier(body.querySelector('[data-right]'), 'carbon');
    },
  };

  // what the next step towards faster and greener costs, and the furthest one
  function priced() {
    const { plan } = S;
    const { fastShare, fastDays } = APP.goals();
    const known = kind => {
      const a = APP.answerTo('frontier-' + kind);
      return a && a.state === 'done' && a.result && a.result.length ? a.result : null;
    };
    const [speed, carbon] = [known('speed'), known('carbon')];
    if (!speed || !carbon) return '';
    const more = p => p.cost - plan.cost;
    const costs = p => (more(p) < plan.cost * 5e-4 ? 'hardly anything' : money(more(p)));
    // the step that gets the most for its money, then the one that goes furthest
    const steps = (list, gain) => {
      const rest = list.filter(p => gain(p) > 0.015);
      const best = rest.reduce((a, b) => (a && more(a) / gain(a) <= more(b) / gain(b) ? a : b), null);
      const last = rest.reduce((a, b) => (a && gain(a) >= gain(b) ? a : b), null);
      return [best, last !== best && last];
    };
    const [quick, quickest] = steps(speed, p => p.fast - plan.fast);
    const [green, greenest] = steps(carbon, p => 1 - p.co2 / plan.co2);
    const free = speed.reduce((a, b) => (a.cost <= b.cost ? a : b));
    const less = p => percent(1 - p.co2 / plan.co2);
    return [
      quick
        ? `<b>${percent(quick.fast)} of demand within ${fastDays} days instead of ${percent(plan.fast)} costs ${costs(quick)} more a year${quickest ? `, ${percent(quickest.fast)} costs ${costs(quickest)}` : ''}.</b>`
        : `<b>No other choice of sites gets much more than ${percent(plan.fast)} of demand there within ${fastDays} days.</b>`,
      fastShare > 0 && -more(free) > plan.cost * 5e-4 && free.fast < plan.fast - 0.015
        ? `Without the promise of ${fastShare}%, the network would cost ${money(-more(free))} less and get ${percent(free.fast)} there in time.`
        : '',
      green
        ? `<b>Freight can emit ${less(green)} less CO₂ for ${costs(green)}${more(green) < plan.cost * 5e-4 ? '' : ` a year, ${CHARTS.price(more(green) / (plan.co2 - green.co2))} a tonne`}${greenest ? `, and ${less(greenest)} less for ${costs(greenest)}` : ''}.</b>`
        : 'It is already about as green as it gets.',
    ]
      .filter(Boolean)
      .join(' ');
  }

  /* ---------------- acting on an answer ---------------- */
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.count) APP.panels.setCount(+b.dataset.count);
    if (b.dataset.overrule) {
      const id = whyId;
      APP.dashboard.show('strategy');
      place.setMode(id, b.dataset.overrule);
      place.select(id);
    }
    if (b.dataset.use) {
      const { use } = APP.answerTo('futures').result[+b.dataset.use];
      if (use.count) APP.panels.setCount(use.count);
      if (use.spare) change(`${use.spare}% of capacity kept free`, s => (s.goals.spare = use.spare), { panels: true });
      if (use.saved) APP.dashboard.openSaved(use.saved);
    }
    if (b.dataset.wayOf) {
      waysOf = b.dataset.wayOf;
      APP.dashboard.render();
    }
    if (b.dataset.closer !== undefined) APP.panels.situation('Bring production closer');
    if (b.dataset.country) setCountry(+b.dataset.country);
    if (b.dataset.stops) {
      const n = +b.dataset.stops;
      roundsOf = n > 1 ? 0 : roundsAsked;
      change(n > 1 ? `Up to ${n} customers per truck` : 'One customer per truck', s => (s.goals.stops = n), {
        panels: true,
      });
    }
    if (b.dataset.ways) {
      const on = +b.dataset.ways;
      change(
        on ? 'The plan may automate sites and rent space' : 'Own sites only',
        s => Object.assign(s.goals, { automate: on, rent: on }),
        { panels: true },
      );
    }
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
  const point = e => {
    const row = e.target.closest && e.target.closest('[data-round]');
    if (trucks) showRounds(trucks, row ? +row.dataset.round : -1);
  };
  for (const kind of ['mouseover', 'focusin', 'mouseleave']) $('#dock').addEventListener(kind, point);
  $('#dock').addEventListener('change', e => {
    if (e.target.dataset.rounds !== undefined) return pickRounds(+e.target.value);
    if (e.target.dataset.stop) {
      stop[e.target.dataset.stop] = +e.target.value;
      return APP.dashboard.render();
    }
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
    if (!['when', 'decide'].includes(current) || !APP.dashboard.isSpecial() || !ready()) return;
    if (current === 'decide') APP.decision.ask(true);
    else APP.ask('roadmap', { kind: 'roadmap', options: { ...S.scenario.longTerm } }, { again: true });
    refresh();
  });
  APP.on('leave', () => showYear(0));
  APP.on('leave', () => showRounds(null));
  APP.on('leave', () => mark(APP.dashboard.isSpecial() ? current : S.view === 'strategy' ? 'best' : null));
  APP.on('load', () => mark('best'));
  mark('best');
  return { ask: askQuestion, asked: () => current, why: askWhy, QUESTIONS };
})();
