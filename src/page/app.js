// The heart of the page: holds the scenario, sends it to the solver on every change, and tells the other parts of the
// page when something is new. The parts (map, panels, dashboard, questions, live run, data) live in their own files and
// talk to each other only through APP.
const APP = (() => {
  'use strict';
  const BASEMAP = /*@@BASEMAP@@*/ null;
  PLACES.use(/*@@PLACES@@*/ null);
  LOCAL.use(/*@@SITECOSTS@@*/ null);
  const STORE = 'network-optimization/v3';
  const $ = selector => document.querySelector(selector);
  const clone = x => structuredClone(x);
  const sum = (list, f = x => x) => list.reduce((t, x) => t + f(x), 0);
  const short = NetworkMap.short;
  const LONG_TERM = { ...DECISION.LONG_TERM };
  // what counts as on time differs: across a country, or across the world
  const inDays = () => `${+goals().fastDays} day${+goals().fastDays === 1 ? '' : 's'}`; // how fast “on time” is
  const usual = net => ({ ...MODEL.GOALS, ...(+net.promise > 0 && { fastDays: +net.promise }) });
  // "problem" is what the user says is going on, "asked" the questions they want answered: both from the setup
  const ASKED = ['best', 'decide', 'inplace', 'count', 'robust'];
  const fresh = (net, more = {}) => ({
    net,
    problem: 'look',
    asked: [...ASKED],
    goals: usual(net),
    scope: 'all',
    sites: {},
    blocked: [],
    events: [],
    longTerm: { ...LONG_TERM },
    ...more,
  });

  const S = {
    scenario: fresh(SAMPLES.list[0].make()),
    past: [],
    future: [],
    saved: [],
    compare: 'today',
    view: 'answers',
    mine: null, // the numbers and charts the user picked for their own dashboard
    plan: null,
    today: null,
    trouble: null, // what the events in effect add to the cost of today's network
    months: null,
    knock: null,
    points: null,
    month: 0,
    selected: null,
    told: '',
    back: false, // a new visit, with a scenario kept from the last one
    was: null, // the plan before the last change, and the numbers of its year: { plan, label }
    first: true, // nothing stored yet: show the start screen
  };

  /* ---------------- keep the work between visits ---------------- */
  try {
    const kept = JSON.parse(localStorage.getItem(STORE));
    const study = STUDY.read(kept);
    if (study) {
      Object.assign(S, study);
      S.mine = kept.mine || null;
      S.view = kept.view || 'answers';
      S.scenario.asked ||= [...ASKED];
      S.first = false;
      S.back = !sessionStorage.getItem(STORE); // a page loaded again just goes on
    }
  } catch {
    /* storage is off: start from the sample */
  }
  let keepTimer = 0;
  function keep() {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => {
      try {
        const { scenario, saved, mine, view } = S;
        localStorage.setItem(STORE, JSON.stringify({ scenario, saved, mine, view }));
        sessionStorage.setItem(STORE, 1);
      } catch {
        /* storage is off or full */
      }
    }, 400);
  }

  /* ---------------- tell the other parts ---------------- */
  // 'scenario' data or settings changed, 'plan' there is a new answer, 'panels' redraw the controls, 'view', 'busy'
  const listeners = {};
  const on = (event, f) => (listeners[event] ||= []).push(f);
  const emit = (event, data) => (listeners[event] || []).forEach(f => f(data));

  /* ---------------- looking things up ---------------- */
  const countries = new Intl.DisplayNames(['en'], { type: 'region' });
  // “CN” as China; “EU” is one of them, and a name typed by the user stays what it is
  function nation(code) {
    try {
      return countries.of(code) || code;
    } catch {
      return code;
    }
  }
  const net = () => S.scenario.net;
  MONEY.speak(() => (APP.data && APP.data.currency()) || net().currency);
  const goals = () => S.scenario.goals;
  const node = id => net().nodes.find(n => n.id === id);
  const facility = id => net().facilities.find(f => f.id === id);
  const ofType = t => net().nodes.filter(n => n.type === t);
  const demandOf = id =>
    sum(
      net().demand.filter(d => d.customer === id),
      d => d.qty,
    );
  const modeOf = id => S.scenario.sites[id] || 'auto';
  const unit = () => net().unit || 'units';
  // miles or kilometres; before there are customers, by the language of the browser
  const far = () =>
    net().demand.length || net().distance
      ? DISTANCE.of(net())
      : DISTANCE.speak(/^en-(US|GB)$/i.test(navigator.language) ? 'miles' : 'km');
  // the steps in which delivery days are told apart: a network that spans oceans needs longer ones
  const daySteps = () => (+goals().fastDays > 2.5 ? [2, 4, 7, 14] : [1, 2, 3, 4]);
  const ready = () => !!(S.plan && S.plan.lanes);
  // whether the plan on screen is one for the network on screen, and not for the one before the last change
  const current = () => ready() && planned === version;
  // the plan on screen: the year, or one month of it
  const shown = () => (S.month && S.months ? S.months[S.month - 1] : ready() ? S.plan : null);
  const reference = () => {
    if (S.compare !== 'today') {
      const s = S.saved.find(x => x.id === S.compare);
      if (s) return { name: s.name, plan: s.summary };
    }
    return S.today && S.today.lanes && !S.behind ? { name: 'today', plan: S.today } : null;
  };

  /* ---------------- the solver runs in the background ---------------- */
  // Everything a worker can be asked for. "post" sends partial results.
  function work(job, post) {
    const { kind, scenario, plan, options } = job;
    if (kind === 'plan') {
      if (job.quick) return { plan: MODEL.solve(scenario, { timeLimit: 6000 }) };
      const today = MODEL.today(scenario);
      const trouble = DECISION.trouble(scenario, today);
      if (job.first) post({ first: today, trouble }); // known at once, and something to look at
      const best = MODEL.solve(scenario, { sure: true, onDraft: draft => post({ draft, today, trouble }) });
      if (!best.lanes) return { plan: best };
      post({ plan: best, today, trouble });
      return {
        plan: best,
        today,
        trouble,
        months: MODEL.year(scenario, best),
        knock: ANALYSIS.knockouts(scenario, best),
      };
    }
    if (kind === 'curve') return MODEL.curve(scenario);
    if (kind === 'greenfield') return ANALYSIS.greenfield(scenario, options, post);
    if (kind === 'knock') return ANALYSIS.knockouts(scenario, plan);
    if (kind === 'futures')
      return ANALYSIS.futures(scenario, job.networks, options, (r, n, of) => post({ rows: r, n, of }));
    if (kind === 'sensitivity')
      return ANALYSIS.sensitivity(scenario, plan, options, (r, n, of) => post({ ...r, n, of }));
    if (kind === 'frontier') return ANALYSIS.frontier(scenario, options.kind, post);
    if (kind === 'roadmap') return DECISION.roadmap(scenario, options, (n, of) => post({ n, of }));
    if (kind === 'decide') return DECISION.decide(scenario, plan, options, post);
    if (kind === 'sourcing') return ANALYSIS.sourcing(scenario, plan, (r, n, of) => post({ ...r, n, of }));
    if (kind === 'rounds') return ANALYSIS.rounds(scenario, plan, options.stops, (r, n, of) => post({ ...r, n, of }));
    if (kind === 'ways') return ANALYSIS.ways(scenario, plan);
    if (kind === 'offer') return ANALYSIS.offer(scenario, plan, options, post);
    if (kind === 'inplace') return ANALYSIS.inPlace(scenario, plan, options, post);
    if (kind === 'tariffs') return ANALYSIS.tariffs(scenario, plan, options, post);
    if (kind === 'hold') return ANALYSIS.hold(scenario, plan, options, post);
    if (kind === 'why') return ANALYSIS.why(scenario, plan, job.id, (r, n, of) => post({ ...r, n, of }));
    if (kind === 'simulate') return SIMULATE.many(scenario, plan, options.runs, (n, of) => post({ n, of }));
    throw new Error('Unknown job ' + kind);
  }
  // one job at a time and always the latest: a new job replaces the one that waits, and a slow one is stopped
  function channel(patience = 1500) {
    let worker = null;
    let current = null;
    let waiting = null;
    let count = 0;
    let started = 0;
    let broken = false;
    function start() {
      const code =
        $('#engine').textContent +
        `\nconst work = ${work.toString()};
         onmessage = e => {
           const { id, job } = e.data;
           try { postMessage({ id, done: true, result: work(job, part => postMessage({ id, result: part })) }); }
           catch (err) { postMessage({ id, done: true, error: String((err && err.message) || err) }); }
         };`;
      worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      worker.onmessage = e => {
        if (e.data.id === count) answer(e.data);
      };
      worker.onerror = e => {
        e.preventDefault(); // no workers here: solve on the page
        broken = true;
        worker = null;
        const again = waiting || current;
        current = waiting = null;
        if (again) send(again);
      };
    }
    function answer({ done, result, error }) {
      const job = current;
      if (!done) {
        job.part(result);
        return;
      }
      current = null;
      if (waiting) {
        const next = waiting;
        waiting = null;
        send(next);
      }
      job.done(result, error);
    }
    function send(job) {
      if (current) {
        waiting = job;
        if (!worker) return;
        if (performance.now() - started < patience) {
          // most jobs end soon, and a new worker has to warm up again; but one that drags on is not waited for
          setTimeout(() => waiting === job && send(job), 3 * patience);
          return;
        }
        stop();
      }
      current = job;
      waiting = null;
      started = performance.now();
      const id = ++count;
      if (!broken && !worker) {
        try {
          start();
        } catch {
          broken = true;
        }
      }
      if (!broken) {
        worker.postMessage({ id, job: job.data });
        return;
      }
      setTimeout(() => {
        if (id !== count || current !== job) return;
        try {
          answer({ done: true, result: work(job.data, () => {}) });
        } catch (err) {
          answer({ done: true, error: String(err.message || err) });
        }
      }, 0);
    }
    function stop() {
      if (worker) worker.terminate();
      worker = current = waiting = null;
      count++;
    }
    return {
      stop,
      ask: (data, part) =>
        new Promise((done, fail) => {
          const job = {
            data,
            part: part || (() => {}),
            done: (r, error) => (error ? fail(new Error(error)) : done(r)),
          };
          send(job);
        }),
    };
  }

  const planner = channel();
  const curves = channel();
  let version = 0;
  let arrived = 0;
  let planned = 0; // the version that S.plan was made for
  let before = null; // the plan before the one on screen
  let loaded = 0; // answers to questions about an earlier network do not count
  let curveTimer = 0;
  let busyTimer = 0;
  let label = '';

  function solve(quick = false) {
    const mine = ++version;
    clearTimeout(busyTimer);
    clearTimeout(curveTimer);
    busyTimer = setTimeout(() => arrived < mine && emit('busy', true), 350);
    const take = r => {
      if (r.first) return mine === version && emit('first', r);
      const plan = r.draft || r.plan;
      if (mine < arrived || mine <= loaded || !plan) return;
      // a draft is the best plan of a search that still goes on; what changed is told against the plan before it
      if (!S.plan || !S.plan.draft) before = ready() ? S.plan : null;
      if (mine > arrived || !S.plan) {
        S.plan = r.draft ? { ...plan, draft: true } : plan;
        planned = mine;
        S.told = tell(S.anchor || before, S.plan);
        if (!quick && !r.draft) S.anchor = null;
      }
      if (!r.draft) arrived = mine;
      if (!plan.lanes) {
        S.today = S.months = S.points = S.knock = null;
        S.month = 0;
      }
      const known = 'today' in r; // null if nothing runs today
      if (known) {
        S.today = r.today;
        S.trouble = r.trouble;
      }
      S.behind = !known; // the comparison with today still belongs to the plan before this one
      if (r.months) {
        S.months = r.months;
        S.knock = r.knock;
        S.told = tellYear(S.told);
      }
      if (S.points && !S.stale) S.points = S.points.map(withOwn);
      if (mine === version && !r.draft) emit('busy', false);
      emit('plan', { quick, complete: !!r.months, draft: !!r.draft });
    };
    planner.ask({ kind: 'plan', scenario: S.scenario, quick, first: !S.plan }, take).then(take, error => {
      if (mine !== version) return;
      S.plan = { status: 'error', error: error.message };
      emit('busy', false);
      emit('plan', { quick, complete: false });
    });
    S.stale = true;
    if (!quick)
      curveTimer = setTimeout(() => {
        if (MODEL.missing(S.scenario).length) return;
        curves.ask({ kind: 'curve', scenario: S.scenario }).then(
          points => {
            if (mine !== version) return;
            S.points = points.map(withOwn);
            S.stale = false;
            emit('curve');
          },
          () => {},
        );
      }, 300);
  }

  // the plan took a longer search than the single numbers of warehouses, so it speaks for its own
  function withOwn(point) {
    const p = S.plan;
    return p && p.lanes && p.open.length === point.n && p.unmet <= point.unmet && p.cost < point.cost
      ? { ...point, cost: p.cost, days: p.days, unmet: p.unmet, open: p.open, keep: MODEL.keep(p) }
      : point;
  }

  /* ---------------- longer questions, kept until the scenario changes ---------------- */
  const analysts = {};
  const answers = {}; // name -> { version, state: 'busy'|'done'|'error', result, progress }
  // ask once per scenario; the answer arrives as an 'answer' event, partial ones too
  function ask(name, data, { again = false } = {}) {
    const known = answers[name];
    if (known && known.version === version && !again) return known;
    const a = (answers[name] = { version, state: 'busy', result: null, progress: null, error: '' });
    const partly = part => {
      if (answers[name] !== a) return;
      if (part && part.of) a.progress = part.n / part.of;
      if (part && (part.rows || Array.isArray(part))) a.result = part;
      emit('answer', name);
    };
    const start = () =>
      (analysts[name] ||= channel(0))
        .ask({ scenario: S.scenario, plan: S.plan, ...data }, partly)
        .then(
          result => Object.assign(a, { state: 'done', result }),
          error => Object.assign(a, { state: 'error', error: error.message }),
        )
        .then(() => answers[name] === a && emit('answer', name));
    // a question about the plan waits for the plan of this scenario
    if (arrived >= version) start();
    else held[name] = { a, start };
    return a;
  }
  const held = {};
  on('plan', () => {
    if (arrived < version) return;
    for (const [name, { a, start }] of Object.entries(held)) {
      delete held[name];
      if (answers[name] === a && a.version === version) start();
    }
  });
  const answerTo = name => (answers[name] && answers[name].version === version ? answers[name] : null);

  /* ---------------- changing things ---------------- */
  let lastKey = '';
  let lastTime = 0;
  // Every edit goes through here: undo step, solve, save. Edits with the same key in quick succession are one undo step.
  function change(what, edit, { key = '', quick = false, panels = false } = {}) {
    const now = Date.now();
    const together = key && key === lastKey && now - lastTime < 1200;
    if (!together) {
      S.past.push(clone(S.scenario));
      if (S.past.length > 60) S.past.shift();
      S.anchor = ready() ? S.plan : null;
      S.anchorYear = yearCost(S.months);
      S.was = S.anchor && { plan: S.anchor, label: what };
    }
    lastKey = key;
    lastTime = now;
    S.future = [];
    label = what;
    if (S.was) S.was.label = what;
    edit(S.scenario);
    after(quick, panels);
  }
  // while something is dragged, every move belongs to the same undo step however long it takes
  const dragging = () => (lastTime = Date.now() + 1e6);
  function release(what) {
    lastKey = '';
    label = what;
    if (S.was) S.was.label = what;
    after(false, false);
  }
  function after(quick, panels) {
    emit('scenario');
    if (panels) emit('panels');
    solve(quick);
    keep();
  }
  // only another way to show the same network: nothing to solve, nothing to undo
  function speak(unit) {
    net().distance = unit;
    emit('panels');
    APP.dashboard.render();
    keep();
  }
  function restore(from, to, what) {
    if (!from.length) return;
    to.push(clone(S.scenario));
    const { name } = S.scenario.net;
    const { asked } = S.scenario;
    S.scenario = from.pop();
    if (name === S.scenario.net.name) S.scenario.asked = asked; // what to answer is no step to take back
    lastKey = '';
    label = what;
    // stepping back over “load another network” leaves nothing to compare with
    const same = ready() && name === S.scenario.net.name;
    S.anchor = same ? S.plan : null;
    S.was = S.anchor && { plan: S.anchor, label: what };
    if (!same) {
      S.plan = S.today = S.months = S.points = S.knock = null;
      loaded = version; // a plan still on its way belongs to the other network
    }
    if (S.selected && !S.selected.includes('|') && !node(S.selected)) S.selected = null;
    after(false, true);
    if (!same) emit('load');
  }
  const undo = () => restore(S.past, S.future, 'Undone');
  const redo = () => restore(S.future, S.past, 'Redone');
  function load(scenario, what) {
    if (!S.first) S.past.push(clone(S.scenario));
    S.first = false;
    S.future = [];
    S.scenario = scenario;
    scenario.asked ||= [...ASKED]; // a study from before there were questions to pick
    S.selected = null;
    S.month = 0;
    S.anchor = S.was = null;
    S.plan = S.today = S.months = S.points = S.knock = null;
    loaded = version;
    label = what;
    emit('load');
    after(false, true);
  }

  // An event that lasts a few months leaves the yearly plan as it is, but not what those months cost
  const yearCost = months => (months ? { cost: sum(months, m => m.cost), unmet: sum(months, m => m.unmet) } : null);
  function tellYear(told) {
    const before = S.anchorYear;
    const now = yearCost(S.months);
    if (!before || !/stays the same\.$/.test(told)) return told;
    const delta = now.cost - before.cost;
    if (Math.abs(delta) < Math.max(500, before.cost * 5e-5)) return told;
    const missed = now.unmet - before.unmet;
    const orders = missed > 1 ? `, with ${CHARTS.number(missed)} ${unit()} not delivered` : '';
    return `${label}: the same warehouses stay best, but the year costs ${CHARTS.money(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'}${orders}.`;
  }

  /* ---------------- what the last change did, in a sentence or two ---------------- */
  const list = ids =>
    CHARTS.listed(ids.length > 3 ? [...ids.slice(0, 2).map(short), `${ids.length - 2} more`] : ids.map(short));
  function tell(before, now) {
    if (!now || !now.lanes) return '';
    if (!before) return label ? label + '.' : '';
    const { money } = CHARTS;
    const opened = now.open.filter(s => !before.open.includes(s));
    const closed = before.open.filter(s => !now.open.includes(s));
    const source = (p, c) => p.customers[c] && p.customers[c].from[0];
    const moved = Object.keys(now.customers).filter(
      c => source(before, c) && source(now, c) && source(before, c) !== source(now, c),
    );
    const buys = p => Object.keys(p.sources).filter(s => p.sources[s].units > 1);
    const [bought, buying] = [buys(before), buys(now)];
    const started = buying.filter(s => !bought.includes(s));
    const stopped = bought.filter(s => !buying.includes(s));
    const delta = now.cost - before.cost;
    const parts = [];
    if (opened.length) parts.push(`the plan now runs ${list(opened)}`);
    if (closed.length) parts.push(`${opened.length ? '' : 'the plan '}drops ${list(closed)}`);
    if (started.length)
      parts.push(`${opened.length || closed.length ? 'it' : 'the plan'} now buys from ${list(started)}`);
    if (stopped.length) parts.push(`nothing comes from ${list(stopped)} any more`);
    if (moved.length) parts.push(`${moved.length} customer${moved.length > 1 ? 's get' : ' gets'} another warehouse`);
    if (Math.abs(delta) > Math.max(500, before.cost * 5e-5)) {
      const by = now.terms
        .map((t, i) => ({ label: t.label.toLowerCase(), d: t.cost - before.terms[i].cost }))
        .filter(t => Math.sign(t.d) === Math.sign(delta))
        .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
      parts.push(
        `cost goes ${delta > 0 ? 'up' : 'down'} ${money(Math.abs(delta))} a year${by ? `, mostly ${by.label}` : ''}`,
      );
    } else if (!parts.length) parts.push('the best plan stays the same');
    return `${label}: ${parts.join('; ')}.`;
  }

  return {
    $,
    S,
    BASEMAP,
    LONG_TERM,
    usual,
    inDays,
    daySteps,
    clone,
    sum,
    short,
    list,
    fresh,
    keep,
    on,
    emit,
    net,
    goals,
    node,
    facility,
    ofType,
    demandOf,
    modeOf,
    unit,
    nation,
    far,
    speak,
    ready,
    current,
    shown,
    reference,
    solve,
    ask,
    answerTo,
    stopAnalysis: name => analysts[name] && analysts[name].stop(),
    change,
    dragging,
    release,
    undo,
    redo,
    load,
    // the first solve, once every part of the page is listening
    begin(what) {
      label = what;
      emit('panels');
      emit('scenario');
      if (!S.first) solve(); // the setup comes before the first plan
    },
  };
})();
