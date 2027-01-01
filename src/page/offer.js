// "Is this offer any good?": a quote from a warehouse provider, typed in as it comes. Says whether to take it, up to what
// price, what the plan would look like with it, and what an offer may ask at every other place.
APP.offer = (() => {
  const { $, S, change, net, facility, node, unit, short, ready } = APP;
  const { escape, number, money, percent, price } = CHARTS;
  const { count } = APP.dashboard;
  const place = APP.place;
  let asked = null; // { site, name, price, fee, once, capacity }
  let last = ''; // the offer the answer on screen is for
  const of = o => `${o.site}|${o.name || ''}`;
  const same = (a, b) => a && b && a.site === b.site && (a.name || '') === (b.name || '');
  const taken = () => (net().offers || []).find(o => same(o, asked));

  // something to start from: the busiest new site of the plan, at what such space typically asks
  function typical(id) {
    const known = (net().offers || []).find(o => o.site === id);
    if (known) return { name: '', ...known };
    const f = facility(id);
    const G = { ...MODEL.GOALS, ...APP.goals(), sizes: 0, automate: 0, rent: 1 };
    const at = MODEL.sizesOf({ ...net(), offers: [] }, f, G).find(o => o.way === 'contract');
    const room = +f.capacity || 0;
    const each = at ? at.rent + at.labor : (+f.handling_cost || 0) + (1.2 * (+f.fixed_cost || 0)) / (room || 1);
    const round = (v, by) => Math.round(v / by) * by;
    return {
      site: id,
      name: '',
      price: each > 5 ? round(each, 0.5) : +each.toPrecision(2),
      fee: at ? round(at.fixed, 10000) : 0,
      once: at ? round(at.open, 10000) : 0,
      capacity: room,
    };
  }
  function first() {
    if ((net().offers || []).length) return { name: '', ...net().offers[0] };
    const sites = net().facilities.filter(f => node(f.id));
    const units = f => (S.plan.sites[f.id] || { units: 0 }).units;
    const fresh = sites.filter(f => !+f.existing);
    const pick = (fresh.length ? fresh : sites).sort((a, b) => units(b) - units(a))[0];
    return pick ? typical(pick.id) : null;
  }

  /* ---------------- the offer ---------------- */
  function form() {
    const sites = net().facilities.filter(f => node(f.id));
    const field = (key, text, step, before = MONEY.sign()) =>
      `<label>${text} <span class="step">${before}<input type="number" data-offer="${key}" value="${asked[key] || (key === 'capacity' ? '' : 0)}"${key === 'capacity' ? ` placeholder="${+facility(asked.site).capacity || ''}"` : ''} min="0" step="${step}"></span></label>`;
    return `<div class="knobs offer" data-form><label>From <input type="text" data-offer="name" value="${escape(asked.name)}" placeholder="provider"></label>
      <label>Space in <select data-offer="site">${sites
        .map(
          f =>
            `<option value="${escape(f.id)}"${f.id === asked.site ? ' selected' : ''}>${escape(short(f.id))}</option>`,
        )
        .join('')}<option value="">another place…</option></select></label>
      <label data-elsewhere hidden>City or ZIP <input type="text" data-offer="where" placeholder="Columbus, OH"></label>
      ${field('price', 'asks', 0.5)} a unit
      ${field('fee', 'plus', 10000)} a year
      ${field('once', 'and to start', 10000)}
      ${field('capacity', 'Takes up to', 1000, '')} ${escape(unit())}</div><div data-verdict></div>`;
  }
  function draw(body) {
    if (!ready())
      return (body.innerHTML = '<p class="wait">This needs a plan with a source, a warehouse and a customer.</p>');
    if (!asked || !facility(asked.site) || !node(asked.site)) asked = first();
    if (!asked) return (body.innerHTML = '<p class="wait">Put a warehouse on the map first.</p>');
    const a = APP.ask('offer', { kind: 'offer', options: { ...asked } }, { again: last !== JSON.stringify(asked) });
    last = JSON.stringify(asked);
    // the fields stay as they are while the answer comes in, so nobody is interrupted while typing
    const sites = net()
      .facilities.map(f => f.id)
      .join('|');
    let box = body.querySelector('[data-form]');
    if (!box || box.dataset.sites !== sites || box.dataset.of !== of(asked)) {
      body.innerHTML = form();
      box = body.querySelector('[data-form]');
      box.dataset.sites = sites;
      box.dataset.of = of(asked);
    }
    verdict(body.querySelector('[data-verdict]'), a);
  }

  /* ---------------- the answer ---------------- */
  const each = v => `${price(v, 2)}`;
  function words(r) {
    const name = escape(short(r.asked.site));
    if (!r.used)
      return `<b>It cannot be used.</b> ${name} is not allowed under the rules you set, or has no lane to anyone.`;
    const most = r.limit && r.limit.price;
    const looking = r.known ? '' : ' Looking for the price where that turns…';
    const moved = [
      ['adds', r.used.open.filter(id => !r.without.open.includes(id) && id !== r.asked.site)],
      ['drops', r.without.open.filter(id => !r.used.open.includes(id))],
    ].filter(([, list]) => list.length);
    const then = moved.length
      ? ` The plan then ${moved.map(([verb, list]) => `${verb} ${escape(APP.list(list))}`).join(' and ')}.`
      : '';
    const { way, size } = r.without; // what the plan does there without this offer
    const rival = way === 'contract' && size.startsWith('offer');
    const stands =
      way === 'own'
        ? `running ${name} yourself`
        : rival
          ? `the other offer there${size === 'offer' ? '' : `, from ${escape(size.slice(6))}`}`
          : 'the best plan without it';
    if (Math.abs(r.saves) < r.without.cost * 2e-4)
      return `<b>It makes no difference.</b> The network costs about as much as with ${stands}. Anything below ${each(r.asked.price)} a unit is a gain.${then}`;
    if (r.saves > 0)
      return `<b>Take it.</b> It costs ${money(r.saves)} a year less than ${stands}${looking ? '.' : `, and stays the better choice up to ${each(most)} a unit.`}${then}${looking}`;
    if (looking) return `<b>Not at this price.</b> It costs ${money(-r.saves)} a year more than ${stands}.${looking}`;
    return `<b>${most > 0 ? 'Not at this price.' : 'Not at any price.'}</b> It costs ${money(-r.saves)} a year more than ${stands}. ${most > 0 ? `Ask for ${each(most)} a unit or less.` : 'Even without a price per unit, the rest of it costs more than it saves.'}`;
  }
  function verdict(el, a) {
    const r = a.result;
    if (!r || !r.without)
      return (el.innerHTML =
        a.state === 'error'
          ? `<p class="wait">This one stopped: ${escape(a.error)}</p>`
          : '<p class="wait">Pricing the network with and without it…</p>');
    const G = APP.goals();
    const row = (name, p, now) =>
      p
        ? `<tr${now ? ' class="now"' : ''}><td>${name}</td><td class="num">${money(p.cost)}</td><td class="num">${p.open.length}</td><td class="num">${number(p.units)}</td><td class="num">${percent(p.fast)}</td></tr>`
        : '';
    const own = r.own && r.without.way !== 'own';
    const others = [...r.rows].sort((x, y) => y.inPlan - x.inPlan || y.price - x.price);
    const mine = taken();
    el.innerHTML = `<p class="say">${words(r)}</p>
      <div class="finding right"><div class="plot stack"><h3>What it saves a year, by its price</h3><div class="plot"></div></div>
      <div class="facts"><table><thead><tr><th>The best network</th><th class="num">Cost a year</th><th class="num">Warehouses</th><th class="num">Through ${escape(short(r.asked.site))}</th><th class="num">Within ${count(G.fastDays, 'day')}</th></tr></thead><tbody>${row('with this offer', r.used, true)}${row('without it', r.without)}${own ? row(`with your own building in ${escape(short(r.asked.site))}`, r.own) : ''}</tbody></table>
      ${r.used ? `<div class="knobs"><button class="btn small${r.saves > 0 && !mine ? ' primary' : ''}" data-take="${mine ? 0 : 1}">${mine ? 'Remove this offer' : 'Let the plan use it'}</button><button class="btn small" data-quotes title="An Excel file with the volumes, for warehouse providers and carriers to fill in. Drop their answers on this page to compare them">Ask others for a quote</button></div>` : ''}
      ${
        r.quotes && r.quotes.length
          ? `<table class="limits"><thead><tr><th>The offers you have</th><th class="num">Asks, a unit</th><th class="num">Saves, a year</th><th class="num">At most, a unit</th></tr></thead><tbody>${r.quotes
              .map(
                (q, i) =>
                  `<tr${same(q, asked) ? ' class="now"' : ''}><td><button class="link" data-quote="${i}">${escape([short(q.site), q.name].filter(Boolean).join(', '))}</button>${q.inPlan ? ' <small class="hint">in the plan</small>' : ''}</td><td class="num">${each(q.price)}</td><td class="num">${q.saves == null ? '–' : money(q.saves)}</td><td class="num">${q.most > 0 ? each(q.most) : '<span class="hint">does not pay</span>'}</td></tr>`,
              )
              .join('')}</tbody></table>`
          : ''
      }
      ${
        others.length
          ? `<table class="limits"><thead><tr><th>What an offer may ask elsewhere</th><th class="num">At most, a unit</th><th class="num">For, a year</th></tr></thead><tbody>${others
              .map(
                x =>
                  `<tr><td>${escape(short(x.id))}${x.inPlan ? ' <small class="hint">in the plan</small>' : ''}</td><td class="num">${x.price > 0 ? each(x.price) : '<span class="hint">does not pay</span>'}</td><td class="num">${x.price > 0 ? number(x.units) : '–'}</td></tr>`,
              )
              .join('')}</tbody></table>`
          : ''
      }
      <p class="hint">${a.state === 'busy' && r.n ? `Pricing the other places, ${percent(r.n / r.of)}. ` : ''}Costs of a full year; what it takes to start is spread over ${G.years} years. ${r.quotes && r.quotes.length ? 'Each offer is compared with the best plan without it. ' : ''}Elsewhere: all in, by the unit alone, for at least a quarter of the warehouse’s volume.</p></div></div>`;
    if (r.points.length > 1)
      CHARTS.offer(el.querySelector('.plot .plot'), r.points, {
        asked: r.asked.price,
        most: r.limit && r.limit.price,
        unit: unit(),
      });
  }

  /* ---------------- typing it in ---------------- */
  $('#dock').addEventListener('change', e => {
    const key = e.target.dataset.offer;
    if (!key || !asked) return;
    const v = e.target.value;
    if (key === 'site') {
      const box = e.target.closest('[data-form]').querySelector('[data-elsewhere]');
      box.hidden = !!v;
      if (!v) return box.querySelector('input').focus();
      asked = typical(v);
    } else if (key === 'where') {
      const p = v.trim() && PLACES.find({ ...PLACES.line(v), home: MODEL.homeOf(APP.net()) });
      e.target.setCustomValidity(
        p || !v.trim() ? '' : 'This place was not found. Try the city with its state, or a ZIP code.',
      );
      e.target.reportValidity();
      if (!p) return;
      const id = place.add('W', p.lat, p.lon, /\d/.test(v) ? '' : `DC ${v.split(',')[0].trim()}`);
      place.select(null);
      asked = typical(id);
    } else if (key === 'name') asked = { ...asked, name: v.trim() };
    else asked = { ...asked, [key]: Math.max(0, +v || 0) };
    const box = $('#dock [data-form]');
    if (key === 'name' && box) box.dataset.of = of(asked);
    APP.dashboard.render();
  });
  $('#dock').addEventListener('click', e => {
    const q = e.target.closest('[data-quote]');
    if (q) {
      asked = { name: '', ...net().offers[+q.dataset.quote] };
      return APP.dashboard.render();
    }
    if (e.target.closest('[data-quotes]')) return APP.data.askForQuotes({ extra: asked.site });
    const b = e.target.closest('[data-take]');
    if (!b || !asked) return;
    const on = +b.dataset.take;
    const rest = (net().offers || []).filter(o => !same(o, asked));
    change(
      on ? `The plan may use the offer in ${short(asked.site)}` : `Took the offer in ${short(asked.site)} out`,
      s => (s.net.offers = on ? [...rest, { ...asked }] : rest),
      { panels: true },
    );
  });
  // the question, about this offer
  function show(o) {
    asked = { name: '', ...o };
    APP.questions.ask('offer');
  }
  return { draw, show };
})();
