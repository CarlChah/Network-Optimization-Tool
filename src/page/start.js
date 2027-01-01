// The setup, over the whole window: where the network is, what is going on, what the user wants to know and what matters
// most. Nothing is worked out before all four are said. The same four lines stay on the left next to the results, and each
// of them opens its step again.
APP.start = (() => {
  const { $, S } = APP;
  const { escape, number } = CHARTS;
  const { panels, questions } = APP;
  const box = $('#start');
  const situation = name => s => {
    const it = panels.SITUATIONS.find(x => x.name === name);
    if (it.fits(s.net)) it.run(s);
  };

  /* ---------------- what brings people here ---------------- */
  // run: what it changes in the study; asks: the questions it raises, which the user can change
  const icon = path => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`; // prettier-ignore
  const PROBLEMS = [
    {
      id: 'freight',
      name: 'Freight keeps going up',
      text: 'Transport costs 20% more. Which warehouses win it back?',
      short: 'Freight costs 20% more',
      icon: 'M2 7h12v10H2zM14 10h4l4 4v3h-8zM6 20a2 2 0 100-4 2 2 0 000 4zM18 20a2 2 0 100-4 2 2 0 000 4z',
      asks: 'best decide inplace count rounds',
      run: s => s.events.push(panels.event({ kind: 'fuel', size: 20 })),
    },
    {
      id: 'tariffs',
      name: 'Tariffs just changed',
      text: 'Imports cost 25 points more. Pay, switch or move?',
      short: 'Tariffs are up 25 points',
      icon: 'M5 21V4M5 4c5-3 8 3 14 0v10c-6 3-9-3-14 0',
      asks: 'best tariffs decide source robust',
      run: situation('New tariffs'),
    },
    {
      id: 'space',
      name: 'We are running out of space',
      text: 'Orders grow 20% a year. Where does the next warehouse go?',
      short: 'Orders grow 20% a year',
      icon: 'M3 9l9-6 9 6v12H3zM8 21v-8h8v8M12 13v8M8 17h8',
      asks: 'best decide when where ways',
      growth: 20,
    },
    {
      id: 'speed',
      name: 'Customers want it faster',
      text: n => `${panels.textOf(panels.STYLES[1][1], n)}. What does it take?`,
      short: 'Customers want it faster',
      icon: 'M12 21a8 8 0 100-16 8 8 0 000 16zM12 9v4l3 2M9 2h6',
      asks: 'best decide trade where daily',
      style: 'Fast delivery',
    },
    {
      id: 'merge',
      name: 'We bought a competitor',
      text: 'A third more volume and three more warehouses. Which stay?',
      short: 'We bought a competitor',
      icon: 'M4 4v5c0 4 8 3 8 8v4M20 4v5c0 4-8 3-8 8M9 18l3 3 3-3',
      asks: 'best decide count inplace robust',
      run: situation('Buy a competitor'),
    },
    {
      id: 'cost',
      name: 'Costs have to come down',
      text: 'The cheapest network that still delivers everything.',
      short: 'Costs have to come down',
      icon: 'M3 6l6 6 4-4 8 8M21 11v5h-5',
      asks: 'best decide inplace count rounds',
    },
    {
      id: 'risk',
      name: 'One stop would hurt too much',
      text: 'No warehouse above 25% of the volume, and room to spare.',
      short: 'One stop would hurt too much',
      icon: 'M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM12 8v5M12 16v.1',
      asks: 'best robust source decide matters',
      style: 'Low risk',
    },
    {
      id: 'look',
      name: 'Nothing special',
      text: 'Just find the best network for a normal year.',
      short: 'A normal year',
      icon: 'M10 17a7 7 0 100-14 7 7 0 000 14zM15 15l6 6',
      asks: 'best decide inplace count robust',
    },
  ];
  const STEPS = [
    ['where', 'Where', 'Where is your network?', 'The cities, costs, duties and roads on the map follow from this.'],
    ['why', 'What is going on', 'What is going on?', 'Pick what comes closest. You can try the others later.'],
    ['ask', 'You want to know', 'What do you want to know?', 'We ticked what fits. Every tick becomes an answer next to the map.'], // prettier-ignore
    [
      'goal',
      'What matters most',
      'What matters most?',
      'The plan is steered by this. You can change your mind afterwards.',
    ],
  ];
  const regions = SAMPLES.list.filter(s => s.kind === 'region');
  const lands = SAMPLES.list.filter(s => s.kind === 'country');
  const made = {}; // the made-up networks, built when they are first looked at
  const sampleOf = id => SAMPLES.list.find(s => s.id === id);
  const netOf = id => (made[id] ||= sampleOf(id).make());

  const blankPick = () => ({
    network: '', // a sample, 'own', 'blank', or 'mine' for the network on screen
    problem: '',
    asked: [],
    scope: 'all',
    style: 'Lowest cost',
    years: 5,
    growth: 5,
  });
  let pick = blankPick();
  let was = null; // the choices behind the scenario on screen, while that is being changed
  let back = false; // a new visit: the scenario of the last one waits behind the setup
  let step = 0;
  let touched = false; // the questions were picked by hand
  const problem = () => PROBLEMS.find(p => p.id === pick.problem);
  const known = () => (pick.network === 'mine' ? APP.net() : sampleOf(pick.network) ? netOf(pick.network) : null);
  const say = (text, n = known()) => (typeof text === 'function' ? text(n || { demand: [], products: [] }) : text);
  const growthOf = id => (sampleOf(id) ? sampleOf(id).growth : 5);

  // the same choices, read from the scenario on screen
  function now() {
    const s = S.scenario;
    const sample = SAMPLES.list.find(x => x.name === s.net.name);
    return {
      network: sample ? sample.id : 'mine',
      problem: PROBLEMS.some(p => p.id === s.problem) ? s.problem : 'look',
      asked: [...(s.asked || [])],
      scope: s.scope,
      style: panels.styleName(),
      years: s.longTerm.years,
      growth: s.longTerm.growth,
    };
  }

  /* ---------------- the four lines, here and next to the results ---------------- */
  function lines(p) {
    const s = sampleOf(p.network);
    const what = PROBLEMS.find(x => x.id === p.problem);
    const where = s ? s.name : { own: 'Your own data', blank: 'An empty map', mine: APP.net().name || 'My network' }[p.network]; // prettier-ignore
    const n = p.asked.length;
    return [where, what && what.short, n ? `${n} question${n > 1 ? 's' : ''}` : '', goalLine(p)];
  }
  const goalLine = p =>
    `${p.style}, ${p.years} years ahead, orders ${p.growth < 0 ? '−' : '+'}${Math.abs(p.growth)}% a year`;
  // the lines of the scenario on screen; one from before the setup, or with other events, has no name for its situation
  function current() {
    const values = lines(now());
    const on = S.scenario.events.filter(e => e.on).length;
    if (!S.scenario.problem && on) values[1] = `${on} change${on > 1 ? 's' : ''} in effect`;
    return values;
  }
  function recap() {
    const values = current();
    $('#recap').innerHTML = `<h2>Your scenario</h2>${STEPS.map(
      ([id, name], i) =>
        `<button data-step="${id}" title="Change this"><span>${name}</span><b>${escape(values[i] || '–')}</b><i aria-hidden="true">Change</i></button>`,
    ).join('')}`;
  }
  $('#recap').addEventListener('click', e => {
    const b = e.target.closest('[data-step]');
    if (b) open(b.dataset.step);
  });

  /* ---------------- the steps ---------------- */
  const pressed = on => `aria-pressed="${!!on}"`;
  const card = (group, value, name, text, on) =>
    `<button class="card" data-${group}="${escape(value)}" ${pressed(on)}><b>${escape(name)}</b><span>${escape(text)}</span></button>`;
  function facts() {
    const s = sampleOf(pick.network);
    if (pick.network === 'own') return 'Last year’s shipments are enough, as Excel or CSV. They stay on your computer.';
    if (pick.network === 'blank') return 'Click your warehouses, customers and suppliers onto the map.';
    if (pick.network === 'mine') return 'The network you have on screen.';
    if (!s) return 'Pick one to see what is in it.';
    const n = netOf(s.id);
    const many = type => n.nodes.filter(x => x.type === type).length;
    const run = n.facilities.filter(f => +f.existing).length;
    return `<b>${escape(s.name)}:</b> ${many('C')} customers, ${many('S')} plants and ports, ${many('W')} places for a warehouse, ${run} of them running today. On time means within ${+(n.promise || 2)} days. ${escape(s.text || '')} The company is made up, the places and distances are real.`;
  }
  const DRAW = {
    where() {
      const tile = s =>
        `<button class="net" data-net="${s.id}" ${pressed(pick.network === s.id)}><canvas data-preview="${s.id}"></canvas><b>${escape(s.name)}</b></button>`;
      const glyph = path =>
        `<div class="glyph"><svg viewBox="0 0 48 48" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2"><path d="${path}"/></svg></div>`;
      const other = (id, name, text, path) =>
        `<button class="net" data-net="${id}" ${pressed(pick.network === id)}>${glyph(path)}<b>${name}</b><span>${text}</span></button>`;
      const [place, doing] = back ? current() : [];
      return `${back ? `<button class="resume" data-close><b>Go on where you left off</b><span>${escape(place)}, ${escape(doing.replace(/^./, c => c.toLowerCase()))}</span></button>` : ''}<h3>A region</h3><div class="nets five">${regions.map(tile).join('')}</div>
        <h3>One country</h3><div class="nets ten">${lands.map(tile).join('')}</div>
        <h3>Or your own</h3><div class="nets own">${was && was.network === 'mine' ? other('mine', escape(APP.net().name || 'My network'), 'Keep the network on screen', 'M8 24l10 10 22-22') : ''}${other('own', 'Your own data', 'Last year’s shipments, Excel or CSV', 'M24 32V10m0 0l-8 8m8-8l8 8M10 30v8h28v-8')}${other('blank', 'Empty map', 'Click your places onto it', 'M24 12v24M12 24h24')}</div>
        <p class="facts-line" data-facts>${facts()}</p>`;
    },
    why: () =>
      `<div class="cards problems">${PROBLEMS.map(
        p =>
          `<button class="card" data-problem="${p.id}" ${pressed(pick.problem === p.id)}>${icon(p.icon)}<b>${escape(p.name)}</b><span>${escape(say(p.text))}</span></button>`,
      ).join('')}</div>`,
    ask: () =>
      Object.entries(questions.GROUPS)
        .map(
          ([name, list]) =>
            `<h3>${escape(name)}</h3><div class="cards picks">${list
              .map(
                ([id, q, text]) =>
                  `<button class="card tick" role="checkbox" data-ask="${id}" aria-checked="${pick.asked.includes(id)}"><b>${escape(q)}</b><span>${escape(text)}</span></button>`,
              )
              .join('')}</div>`,
        )
        .join(''),
    goal() {
      const seg = (group, list, value, read) =>
        `<div class="seg" role="group">${list.map(v => `<button data-${group}="${v}" ${pressed(v === value)}>${read(v)}</button>`).join('')}</div>`;
      const growth = [...new Set([-5, 0, 2, 5, 10, 20, 30, pick.growth])].sort((a, b) => a - b);
      const years = [...new Set([3, 5, 7, 10, pick.years])].sort((a, b) => a - b);
      const styles = pick.style === 'My mix' ? [...panels.STYLES, ['My mix', 'The goals you set yourself']] : panels.STYLES; // prettier-ignore
      return `<div class="cards four">${styles.map(([name, text]) => card('style', name, name, panels.textOf(text, known() || undefined), pick.style === name)).join('')}</div>
        <h3>What may change?</h3><div class="cards three">${panels.SCOPES.map(([id, name, text]) => card('scope', id, name, text, pick.scope === id)).join('')}</div>
        <h3>How far ahead?</h3><div class="ahead"><label>Look ahead ${seg('years', years, pick.years, v => `${v} years`)}</label><label>Orders a year ${seg('growth', growth, pick.growth, v => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}%`)}</label></div>
        <p class="facts-line"><b>Ready.</b> ${summary()}</p>`;
    },
  };
  // the whole study in a sentence or two
  function summary() {
    const [where, what] = lines(pick);
    const titles = pick.asked.map(questions.titleOf);
    return `${escape(where || '')}, ${escape((what || '').replace(/^./, c => c.toLowerCase()))}. We look for the network that fits “${escape(pick.style.toLowerCase())}” best, play it through the next ${pick.years} years, and answer ${titles.length > 1 ? `your ${number(titles.length)} questions` : 'your question'}.`;
  }

  const ready = i => [!!pick.network, !!pick.problem, pick.asked.length > 0, true][i];
  const goText = () =>
    was
      ? 'Update the plan'
      : pick.network === 'own'
        ? 'Continue to your data'
        : pick.network === 'blank'
          ? 'Open the map'
          : 'Find the best network';
  function render() {
    const [id, , title, text] = STEPS[step];
    const values = lines(pick);
    const reached = STEPS.findIndex((_, i) => !ready(i));
    const open = i => reached < 0 || i <= reached;
    const last = step === STEPS.length - 1;
    box.innerHTML = `<div class="setup-in" data-at="${id}">
      <aside class="setup-side"><p class="eyebrow">Network Optimization</p>
        <h1>Which warehouses should you run, and where?</h1>
        <p>Say where you sell, what is going on and what you want to know. You get the best network on a map, what it saves, and whether it is worth the money.</p>
        <ol>${STEPS.map(
          ([k, name], i) =>
            `<li><button data-step="${k}" ${i === step ? 'aria-current="step"' : ''} ${open(i) ? '' : 'disabled'}><i>${i < step && ready(i) ? '✓' : i + 1}</i><span>${name}</span><b>${escape((i <= step || was ? values[i] : '') || '')}</b></button></li>`,
        ).join('')}</ol>
        ${was ? '' : '<button class="link" data-tour>New here? See how it works first</button>'}</aside>
      <section class="setup-main"><header><p class="eyebrow">Step ${step + 1} of ${STEPS.length}</p><h2>${title}</h2><p>${text}</p></header>
        <div class="setup-body" tabindex="-1">${DRAW[id]()}</div>
        <footer>${step ? '<button class="btn large" data-back>Back</button>' : ''}<span class="hint">${!was ? (back ? 'Starting a new one? Undo brings your last scenario back.' : 'Runs in your browser. Nothing you enter is sent anywhere.') : over() ? 'This starts a fresh network. Undo brings back the one on screen.' : ''}</span>${was && !last ? `<button class="btn large" data-go>${goText()}</button>` : ''}<button class="btn primary large" ${last ? 'data-go' : 'data-next'} ${ready(step) ? '' : 'disabled'}>${last ? goText() : 'Next'}</button></footer></section>
      ${S.first ? '' : '<button class="x" data-close aria-label="Close">×</button>'}</div>`;
    for (const c of box.querySelectorAll('[data-preview]'))
      NetworkMap.preview(c, APP.BASEMAP, netOf(c.dataset.preview));
  }
  // after a click the page stays as it is, apart from what was clicked
  function show() {
    const body = box.querySelector('.setup-body');
    const top = body ? body.scrollTop : 0;
    const had = document.activeElement && box.contains(document.activeElement) ? { ...document.activeElement.dataset } : null; // prettier-ignore
    render();
    box.querySelector('.setup-body').scrollTop = top;
    const [k, v] = had ? Object.entries(had)[0] || [] : [];
    const same = k && [...box.querySelectorAll('button')].find(b => b.dataset[k] === v);
    if (same) same.focus({ preventScroll: true });
  }
  function goTo(i) {
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    render();
    box.scrollTop = 0;
    box.querySelector('.setup-body').focus({ preventScroll: true });
  }
  // from the results, "at" is the line that was clicked; the choices are those of the scenario on screen
  function open(at = 'where') {
    was = S.first ? null : now();
    if (was) {
      pick = { ...was, asked: [...was.asked] };
      touched = true;
    }
    if (!box.open) box.showModal();
    goTo(STEPS.findIndex(s => s[0] === (typeof at === 'string' ? at : 'where')));
  }
  function welcome() {
    back = true;
    box.showModal();
    goTo(0);
  }
  function choose(id) {
    pick.problem = id;
    const p = problem();
    pick.style = p.style || 'Lowest cost';
    pick.growth = p.growth ?? (pick.network === 'mine' ? S.scenario.longTerm.growth : growthOf(pick.network));
    if (!touched) pick.asked = p.asks.split(' ');
  }

  /* ---------------- the study that comes out of it ---------------- */
  const steering = net => {
    const style = panels.STYLES.find(s => s[0] === pick.style);
    return style ? (net ? panels.goalsOf(style[2], net) : style[2]) : {};
  };
  function settings(net) {
    const sample = sampleOf(pick.network) || {};
    return {
      problem: pick.problem,
      asked: [...pick.asked],
      scope: pick.scope,
      goals: { ...(net ? APP.usual(net) : MODEL.GOALS), ...sample.goals, ...steering(net) },
      longTerm: { ...APP.LONG_TERM, years: pick.years, growth: pick.growth },
    };
  }
  function go() {
    if (was) return update();
    const { run = () => {} } = problem();
    box.close();
    if (pick.network === 'own') return APP.data.open({ ...settings(), goals: steering(), run, tariffs: pick.problem === 'tariffs' }); // prettier-ignore
    const net = pick.network === 'blank' ? SAMPLES.templates.blank() : sampleOf(pick.network).make();
    const scenario = APP.fresh(net, settings(net));
    run(scenario);
    APP.today.open();
    APP.load(scenario, '');
    APP.dashboard.show('answers');
    if (pick.network === 'blank') APP.place.setTool('W');
  }
  const over = () => pick.network !== was.network || (pick.problem !== was.problem && pick.network !== 'mine');
  // other choices for the scenario on screen: another network or situation starts over, the rest is one change to it
  function update() {
    const old = was;
    const same = k => String(pick[k]) === String(old[k]);
    const again = over();
    was = null;
    if (again) return go();
    box.close();
    if (['problem', 'scope', 'style', 'years', 'growth'].every(same)) {
      S.scenario.asked = [...pick.asked];
      APP.keep();
      recap();
      if (S.view !== 'answers' || APP.dashboard.isSpecial()) APP.dashboard.show('answers');
      return APP.emit('asked');
    }
    APP.change(
      'New setup',
      s => {
        Object.assign(s, { problem: pick.problem, asked: [...pick.asked], scope: pick.scope });
        Object.assign(s.longTerm, { years: pick.years, growth: pick.growth });
        if (!same('style')) for (const k of panels.STEERING) s.goals[k] = steering(s.net)[k] ?? APP.usual(s.net)[k];
        if (same('problem')) return;
        s.events = [];
        (problem().run || (() => {}))(s);
      },
      { panels: true },
    );
    APP.dashboard.show('answers');
  }

  box.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.close != null) return box.close();
    if (d.go != null) return go();
    if (d.next != null) return goTo(step + 1);
    if (d.back != null) return goTo(step - 1);
    if (d.step) return goTo(STEPS.findIndex(s => s[0] === d.step));
    if (d.tour != null) return tour();
    if (d.problem) choose(d.problem);
    if (d.net) {
      pick.network = d.net;
      if (pick.problem) pick.growth = problem().growth ?? growthOf(d.net);
      else pick.growth = growthOf(d.net);
    }
    if (d.ask) {
      touched = true;
      pick.asked = pick.asked.includes(d.ask) ? pick.asked.filter(x => x !== d.ask) : [...pick.asked, d.ask];
    }
    if (d.scope) pick.scope = d.scope;
    if (d.style) pick.style = d.style;
    if (d.years) pick.years = +d.years;
    if (d.growth) pick.growth = +d.growth;
    show();
  });
  // a look around before the first study of one's own
  function tour() {
    if (back) {
      box.close();
      return APP.tour.begin(); // with the scenario that is there
    }
    if (!sampleOf(pick.network)) pick.network = regions[0].id;
    choose('look');
    go();
    APP.tour.begin();
  }
  box.addEventListener(
    'dblclick',
    e => e.target.closest('[data-net], [data-problem]') && ready(step) && goTo(step + 1),
  );
  box.addEventListener('keydown', e => {
    if (e.key === 'Enter' && e.target.closest('.setup-body') === e.target && ready(step)) {
      e.preventDefault();
      box.querySelector('.setup-main footer .primary').click();
    }
  });
  // the first time there is nothing behind the setup to go back to
  box.addEventListener('cancel', e => S.first && e.preventDefault());
  box.addEventListener('close', () => {
    if (back) APP.keep();
    was = null;
    back = false;
  });
  $('#data').addEventListener('close', () => S.first && open('where'));
  let timer = 0;
  addEventListener('resize', () => {
    clearTimeout(timer);
    timer = setTimeout(() => box.open && step === 0 && show(), 200);
  });
  $('#openStart').addEventListener('click', () => open('where'));
  const name = () => {
    $('#networkName').textContent = APP.net().name || 'My network';
    recap();
  };
  for (const event of ['scenario', 'panels', 'long']) APP.on(event, name);
  return { open, welcome, settings };
})();
