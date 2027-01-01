// The command line at the top: understands short sentences such as "close Chicago" or "demand +20%", and suggests what it
// can do while the user types. Also the keyboard shortcuts, and the start of the whole page.
(() => {
  const { $, S, change, net, node, ofType, short } = APP;
  const { escape } = CHARTS;
  const place = APP.place;
  const input = $('#command');
  const list = $('#commandList');
  const plain = s =>
    String(s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .trim();

  // the place whose name fits best: exact, then starting with, then containing the words
  function find(words, types) {
    const w = plain(words).replace(/^(the|our|my)\s+/, '');
    if (w.length < 2) return null;
    const all = net()
      .nodes.filter(n => types.includes(n.type))
      .map(n => ({ id: n.id, full: plain(n.id), name: plain(short(n.id)) }));
    const hit =
      all.find(n => n.name === w || n.full === w) ||
      all.find(n => n.name.startsWith(w)) ||
      all.find(n => n.full.includes(w));
    return hit ? hit.id : null;
  }
  // the examples name places of the network on screen: a site that runs today, and the largest customer
  function examples() {
    const { facilities, demand } = net();
    const site = facilities.find(f => +f.existing) || facilities[0];
    const most = demand.reduce((a, b) => (a && a.qty >= b.qty ? a : b), null);
    return {
      close: site ? `close ${short(site.id)}` : '',
      grow: `demand +20%${most ? ` in ${short(most.customer)}` : ''}`,
    };
  }
  const invite = () => {
    const tries = [examples().close, 'demand +20%', 'at most 4 warehouses'].filter(Boolean);
    input.placeholder = `Type a change or a question: ${tries.join(', ')}`;
  };
  const percentOf = s => {
    const m = /([+-]?)\s*(\d+(?:\.\d+)?)\s*%?/.exec(s);
    return m ? (m[1] === '-' ? -1 : 1) * +m[2] : null;
  };
  const down = s => /\b(down|less|lower|drop|drops|fall|falls|minus|cut|cheaper)\b/.test(s);
  const goal = (key, value, text) => ({ text, run: () => change(text, s => (s.goals[key] = value), { panels: true }) });
  const mode = (id, m, text) => ({ text, run: () => (place.setMode(id, m), place.select(id)) });

  // every reading of a sentence, best first
  function understand(raw) {
    const s = plain(raw);
    const out = [];
    if (!s) return out;
    let m;
    if ((m = /^(?:close|shut|drop|remove)\s+(.+)/.exec(s))) {
      const id = find(m[1], ['W']);
      if (id) out.push(mode(id, 'closed', `Close ${short(id)}`));
      const any = find(m[1], ['W', 'C', 'S']);
      if (any && /^remove/.test(s)) out.unshift({ text: `Remove ${any} from the map`, run: () => place.remove(any) });
    }
    if ((m = /^(?:open|keep|force)\s+(.+?)(?:\s+open)?$/.exec(s))) {
      const id = find(m[1], ['W']);
      if (id) out.push(mode(id, 'open', `Keep ${short(id)} open`));
    }
    if ((m = /^(?:free|let the model decide|decide)\s+(?:on |about )?(.+)/.exec(s))) {
      const id = find(m[1], ['W', 'S']);
      if (id) out.push(mode(id, 'auto', `Let the model decide about ${short(id)}`));
    }
    if ((m = /^(?:lose|outage|take down|knock out|what if we lose)\s+(?:at |in |of )?(.+)/.exec(s))) {
      const id = find(m[1], ['W', 'S']);
      if (id) out.push({ text: `Take ${short(id)} down all year`, run: () => APP.panels.addEvent('outage', id) });
    }
    if (
      (m =
        /^why\s+(?:is |are |not |don.?t we |do we )*(?:use |open |close |closing |opening |run )?(.+?)(?: not)?(?: used| open| closed)?\??$/.exec(
          s,
        ))
    ) {
      const id = find(m[1], ['W']);
      if (id)
        out.push({
          text: `Why ${S.plan && S.plan.sites && S.plan.sites[id] && S.plan.sites[id].open ? '' : 'not '}${short(id)}?`,
          run: () => APP.questions.why(id),
        });
    }
    if ((m = /storm\s*(?:at |in |near |around )?(.*)/.exec(s))) {
      const id = find(m[1], ['W', 'C', 'S']);
      out.push({
        text: id ? `Storm around ${short(id)}` : 'Storm at the largest customer',
        run: () => APP.panels.addEvent('storm', id || undefined),
      });
    }
    if (/\b(demand|sales|volume)\b/.test(s) && percentOf(s) != null) {
      const v = Math.max(-80, Math.min(200, percentOf(s) * (down(s) ? -1 : 1)));
      const near = (/\b(?:in|at|near|around)\s+(.+?)$/.exec(s) || [])[1];
      const id = near && find(near.replace(/[\d%+-]+/g, ''), ['C']);
      out.push({
        text: `Demand ${v > 0 ? '+' : ''}${v}% ${id ? 'around ' + id : 'everywhere'}`,
        run: () => APP.panels.addEvent('demand', id || '', { size: v }),
      });
    }
    if (/\b(freight|fuel|diesel|transport)\b/.test(s) && percentOf(s) != null) {
      const v = Math.max(-50, Math.min(150, percentOf(s) * (down(s) ? -1 : 1)));
      out.push({
        text: `Freight prices ${v > 0 ? '+' : ''}${v}%`,
        run: () => APP.panels.addEvent('fuel', '', { size: v }),
      });
    }
    if (/\b(labor|labour|wages?)\b/.test(s) && percentOf(s) != null) {
      const v = Math.max(-50, Math.min(150, percentOf(s) * (down(s) ? -1 : 1)));
      out.push({
        text: `Labor cost ${v > 0 ? '+' : ''}${v}%`,
        run: () => APP.panels.addEvent('labor', '', { size: v }),
      });
    }
    if (/^(automate|automation|robots?)\b/.test(s))
      out.push(goal('automate', 1, 'Let the plan automate warehouses where it pays'));
    if ((m = /(\d+)\s*(?:stops|customers|drops)\b/.exec(s)) && +m[1] >= 1 && +m[1] <= 8)
      out.push(goal('stops', +m[1], +m[1] > 1 ? `Up to ${m[1]} customers per truck` : 'One customer per truck'));
    if ((m = /(\d+)\s*%\s*(?:from|in)\s*(?:one|a single|any)\s*(?:foreign )?country/.exec(s)))
      out.push(
        goal('maxCountry', Math.min(100, +m[1]), `At most ${Math.min(100, +m[1])}% bought in one foreign country`),
      );
    if (/^(rounds?|routes?|routing|milk runs?|share trucks?)\b/.test(s))
      out.push({ text: APP.questions.titleOf('rounds'), run: () => APP.questions.ask('rounds') });
    if (/\b(payback|pay back|worth|roi|npv|business case|waiting|do nothing|invest(ment)?)\b/.test(s))
      out.push({ text: APP.questions.titleOf('decide'), run: () => APP.questions.ask('decide') });
    if (/\b(quick|right away|now|without moving|easy|low.hanging)\b/.test(s))
      out.push({ text: APP.questions.titleOf('inplace'), run: () => APP.questions.ask('inplace') });
    if (/^(present|presentation|show it|tell|story|play the decision)\b/.test(s))
      out.push({ text: 'Present the decision', run: () => APP.present.open() });
    if (/^(e.?mail|mail|letter|message|boss)\b/.test(s))
      out.push({ text: 'Email the proposal', run: () => APP.letter.open() });
    if (/\b(offers?|quotes?|rfq|bids?|3pl|outsourc\w*|provider)\b/.test(s))
      out.push({ text: APP.questions.titleOf('offer'), run: () => APP.questions.ask('offer') });
    if (/\b(hold|holds|newer|update|updated|latest|next year|still|look again|changed)\b/.test(s)) {
      out.push({ text: APP.questions.titleOf('hold'), run: () => APP.questions.ask('hold') });
      out.push({ text: 'Load newer shipments', run: () => APP.data.open({ newer: true }) });
    }
    if ((m = /\b(miles?|km|kilomet(?:er|re)s?)\b/.exec(s))) {
      const unit = m[1].startsWith('mile') ? 'miles' : 'km';
      out.push({ text: `Show distances in ${unit}`, run: () => APP.speak(unit) });
    }
    if (/^(rent|contract|3pl|outsource)\b/.test(s))
      out.push(goal('rent', 1, 'Let the plan rent contract space where it pays'));
    if (/\b(tariffs?|dut(y|ies)|suppliers?)\b/.test(s) && percentOf(s) == null)
      out.push({ text: APP.questions.titleOf('tariffs'), run: () => APP.questions.ask('tariffs') });
    if (/\b(tariffs?|duty|duties)\b/.test(s)) {
      const v = percentOf(s) ?? 25;
      const countries = [
        ...new Set(
          net()
            .nodes.map(n => n.country)
            .filter(Boolean),
        ),
      ];
      const said =
        countries.find(c => new RegExp(`\\b${plain(c)}\\b`).test(s)) ||
        countries.find(
          c =>
            s.includes(plain(APP.nation(c))) ||
            s.split(' ').some(w => /^(usa?|uk|eu|\w{4,})$/.test(w) && TEMPLATE.country(w) === c),
        );
      out.push({
        text: `New tariff of ${v} points${said ? ` on goods from ${APP.nation(said)}` : ''}`,
        run: () => APP.panels.addEvent('tariff', said, { size: Math.min(100, v) }),
      });
    }
    if (
      (m =
        /(at most|max|maximum|no more than|up to|exactly|only|with|run|use)?\s*(\d+)\s*(?:sites?|warehouses?|dcs?)\b/.exec(
          s,
        )) &&
      +m[2] >= 1 &&
      +m[2] <= ofType('W').length
    ) {
      const exactly = !/most|max|more|up to/.test(m[1] || '');
      const n = +m[2];
      out.push({
        text: `${exactly ? 'Exactly' : 'At most'} ${n} warehouse${n > 1 ? 's' : ''}`,
        run: () => APP.panels.setCount(n, exactly),
      });
    }
    if (
      (m =
        /(\d+)\s*%?\s*(?:of demand |of orders )?(?:delivered |on time |arriving )?(?:with)?in\s+(\d+(?:\.\d+)?)\s*days?/.exec(
          s,
        ))
    ) {
      const [share, days] = [Math.min(100, +m[1]), Math.max(1, Math.min(10, +m[2]))];
      const text = `${share}% of demand within ${days} day${days === 1 ? '' : 's'}`;
      out.push({
        text,
        run: () => change(text, x => Object.assign(x.goals, { fastShare: share, fastDays: days }), { panels: true }),
      });
    }
    if (/carbon|co2/.test(s) && percentOf(s) != null)
      out.push(
        goal(
          'carbonPrice',
          Math.min(600, Math.abs(percentOf(s))),
          `Carbon price ${MONEY.sign()}${Math.min(600, Math.abs(percentOf(s)))} a tonne`,
        ),
      );
    if ((m = /^(?:add|new)\s+(site|warehouse|dc|customer|source|plant|supplier)\s+(?:in |at |near )?(.+)/.exec(s))) {
      const city =
        SAMPLES.CITIES.find(c => plain(c.name) === plain(m[2])) ||
        SAMPLES.CITIES.find(c => plain(c.name).startsWith(plain(m[2])));
      const type = /customer/.test(m[1]) ? 'C' : /source|plant|supplier/.test(m[1]) ? 'S' : 'W';
      if (city)
        out.push({
          text: `Add a ${{ W: 'warehouse', C: 'customer', S: 'source' }[type]} in ${city.name}`,
          run: () => place.add(type, city.lat, city.lon),
        });
    }
    /* anything else: suggestions whose words match */
    const words = s.split(/\s+/);
    const fits = text => words.every(w => plain(text).includes(w));
    const more = [
      ...APP.questions.QUESTIONS.map(([id, q, text]) => ({ text: q, extra: text, run: () => APP.questions.ask(id) })),
      ...APP.panels.STYLES.map(([name, text]) => ({
        text: `Aim for ${name.toLowerCase()}`,
        extra: APP.panels.textOf(text),
        run: () => APP.panels.setStyle(name),
      })),
      ...APP.panels.SCOPES.map(([id, name, text]) => ({ text: name, extra: text, run: () => APP.panels.setScope(id) })),
      ...APP.panels.SITUATIONS.filter(x => x.fits(net())).map(x => ({
        text: x.name,
        extra: x.text,
        run: () => APP.panels.situation(x.name),
      })),
      { text: 'Show me around', extra: 'A short tour, help, how this works', run: APP.tour.begin },
      { text: 'Decision brief', extra: 'For the board, as a PDF report', run: APP.brief.open },
      { text: 'Export the plan as a workbook', extra: 'Excel', run: APP.data.exportPlan },
      {
        text: 'Ask for quotes',
        extra: 'Excel, for warehouse providers and carriers',
        run: () => APP.data.askForQuotes(),
      },
      { text: 'Export the business case', extra: 'Excel, for finance', run: APP.decision.excel },
      { text: 'Save this plan', run: () => APP.dashboard.savePlan() },
      { text: 'Use your own data', run: () => APP.data.open() },
      { text: 'Set up another scenario', extra: 'Another network, country or region', run: () => APP.start.open() },
    ];
    out.push(...more.filter(o => fits(`${o.text} ${o.extra || ''}`)));
    out.push(
      ...net()
        .nodes.filter(n => fits(n.id))
        .slice(0, 4)
        .map(n => ({ text: `Show ${n.id}`, run: () => place.select(n.id) })),
    );
    return out.slice(0, 7);
  }

  let options = [];
  let at = 0;
  function suggest() {
    options = understand(input.value);
    if (!input.value.trim())
      options = [examples().close, 'demand +20%', 'at most 4 warehouses', `90% within ${APP.inDays()}`, 'tariff 25%']
        .filter(Boolean)
        .map(t => ({
          text: t,
          fill: true,
        }));
    at = 0;
    render();
  }
  function render() {
    list.hidden = !options.length && !input.value.trim();
    input.setAttribute('aria-expanded', !list.hidden);
    const { close, grow } = examples();
    list.innerHTML = options.length
      ? options
          .map(
            (o, i) =>
              `<li role="option" data-at="${i}" aria-selected="${i === at}">${o.fill ? '<i>Try</i> ' : ''}${escape(o.text)}${o.extra ? `<span>${escape(o.extra)}</span>` : ''}</li>`,
          )
          .join('')
      : `<li class="none">Try ${close ? `“${escape(close)}”, ` : ''}“${escape(grow)}” or a question such as “new warehouse”</li>`;
  }
  function run(o) {
    if (!o) return;
    if (o.fill) {
      input.value = o.text;
      return suggest();
    }
    input.value = '';
    list.hidden = true;
    input.blur();
    o.run();
  }
  input.addEventListener('input', suggest);
  input.addEventListener('focus', suggest);
  input.addEventListener('blur', () => setTimeout(() => (list.hidden = true), 150));
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % Math.max(1, options.length);
      render();
    }
    if (e.key === 'Enter') run(options[at]);
    if (e.key === 'Escape') input.blur();
  });
  list.addEventListener('pointerdown', e => {
    const li = e.target.closest('[data-at]');
    e.preventDefault();
    if (li) run(options[+li.dataset.at]);
  });

  /* ---------------- keys and the last buttons ---------------- */
  $('#undo').addEventListener('click', APP.undo);
  $('#redo').addEventListener('click', APP.redo);
  for (const event of ['scenario', 'load']) APP.on(event, invite);
  invite();
  APP.on('scenario', () => {
    $('#undo').disabled = !S.past.length;
    $('#redo').disabled = !S.future.length;
  });
  addEventListener('keydown', e => {
    const t = e.target;
    const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName) && !['range', 'checkbox', 'radio'].includes(t.type);
    if (document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      (e.shiftKey ? APP.redo : APP.undo)();
    }
    if (typing) return;
    if (e.key === '/' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
      e.preventDefault();
      input.focus();
    }
    if (e.key === 'Escape') {
      place.setTool('move');
      place.select(null);
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.selected && node(S.selected) && !APP.live.on()) {
      e.preventDefault();
      place.remove(S.selected);
    }
  });

  /* ---------------- go ---------------- */
  APP.dashboard.headline();
  APP.dashboard.render();
  APP.begin('');
  place.map.fit();
  if (S.first) APP.start.open();
  else if (S.back) APP.start.welcome();
})();
