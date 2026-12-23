// The page: keeps the scenario (network, goals, events), sends it to the solver on every change, and draws the answer.
(() => {
  'use strict';
  const $ = s => document.querySelector(s),
    { escape, number, money, MONTHS } = CHARTS,
    short = NetworkMap.short;
  const BASEMAP = /*@@BASEMAP@@*/ null;
  const STORE = 'network-optimization/v2';
  const clone = x => structuredClone(x),
    sum = (list, f) => list.reduce((t, x) => t + f(x), 0);
  const fresh = net => ({ net, goals: { ...MODEL.GOALS }, sites: {}, blocked: [], events: [] });

  const S = {
    scenario: fresh(SAMPLES.templates.northAmerica()),
    past: [],
    future: [],
    saved: [],
    compare: 'today',
    plan: null,
    today: null,
    months: null,
    points: null,
    month: 0,
    selected: null,
    tab: 'sites',
    playing: 0,
  };
  try {
    const kept = JSON.parse(localStorage.getItem(STORE));
    if (kept && kept.scenario && kept.scenario.net) {
      S.scenario = { ...fresh(kept.scenario.net), ...kept.scenario, goals: { ...MODEL.GOALS, ...kept.scenario.goals } };
      S.saved = kept.saved || [];
    }
  } catch {
    /* storage is off: start from the sample */
  }
  let keepTimer = 0;
  const keep = () => {
    clearTimeout(keepTimer);
    keepTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORE, JSON.stringify({ scenario: S.scenario, saved: S.saved }));
      } catch {
        /* storage is off or full */
      }
    }, 400);
  };

  const net = () => S.scenario.net,
    goals = () => S.scenario.goals,
    node = id => net().nodes.find(n => n.id === id),
    facility = id => net().facilities.find(f => f.id === id),
    ofType = t => net().nodes.filter(n => n.type === t);
  const demandOf = id =>
      sum(
        net().demand.filter(d => d.customer === id),
        d => d.qty,
      ),
    modeOf = id => S.scenario.sites[id] || 'auto',
    unit = () => net().unit || 'units';

  /* ---------------- solver: runs in a worker, one job at a time, always the latest scenario ---------------- */
  function run(job) {
    const { scenario } = job;
    if (job.kind === 'curve') return { points: MODEL.curve(scenario) };
    const plan = MODEL.solve(scenario);
    if (job.quick || !plan.lanes) return { plan };
    return { plan, today: MODEL.today(scenario), months: MODEL.year(scenario, plan.open) };
  }
  function channel(done) {
    let worker = null,
      busy = false,
      next = null,
      started = 0,
      id = 0,
      broken = false;
    const start = () => {
      const code =
        $('#engine').textContent +
        `\nconst run = ${run.toString()};\nonmessage = e => { try { postMessage({ id: e.data.id, result: run(e.data.job) }); } catch (err) { postMessage({ id: e.data.id, error: String(err && err.message || err) }); } };`;
      worker = new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
      worker.onmessage = e => {
        if (e.data.id !== id) return;
        finish(e.data);
      };
      worker.onerror = e => {
        e.preventDefault();
        broken = true;
        worker = null;
        const job = current;
        busy = false;
        send(next || job);
        next = null;
      }; // no workers here: solve on the page
    };
    let current = null;
    const finish = data => {
      busy = false;
      const job = current;
      if (next) {
        const n = next;
        next = null;
        send(n);
      }
      done(job, data.result || {}, data.error);
    };
    function send(job) {
      if (busy) {
        next = job;
        if (performance.now() - started > 1500 && worker) {
          worker.terminate();
          worker = null;
          busy = false;
          next = null;
        } else return;
      }
      busy = true;
      current = job;
      started = performance.now();
      id++;
      if (!broken && !worker) {
        try {
          start();
        } catch {
          broken = true;
        }
      }
      if (broken) {
        const mine = id;
        setTimeout(() => {
          let data;
          try {
            data = { result: run(job) };
          } catch (err) {
            data = { error: String(err.message || err) };
          }
          if (mine === id) finish(data);
        }, 0);
        return;
      }
      worker.postMessage({ id, job });
    }
    return send;
  }
  let version = 0,
    curveTimer = 0,
    busyTimer = 0,
    label = '';
  const plans = channel((job, result, error) => {
    if (job.version < S.shown) return;
    S.shown = job.version;
    if (job.version === version) $('#status').classList.remove('busy');
    if (error || !result.plan) {
      S.plan = null;
      $('#status').textContent =
        'The solver stopped: ' + (error || 'no answer') + '. Undo the last change and try again.';
      return;
    }
    const before = S.plan && S.plan.lanes ? S.plan : null;
    S.plan = result.plan;
    if (result.plan.lanes && !job.quick) {
      S.today = result.today;
      S.months = result.months;
    }
    if (!result.plan.lanes) {
      S.today = S.months = S.points = null;
      S.month = 0;
    }
    if (!job.quick || !S.told) {
      S.told = tell(S.anchor || before, S.plan);
      if (!job.quick) S.anchor = null;
    }
    show();
  });
  const curves = channel((job, result) => {
    if (job.version !== version) return;
    $('#curve').style.opacity = 1;
    S.points = result.points || null;
    showCurve();
  });
  S.shown = 0;
  function solve(quick = false) {
    version++;
    const job = { kind: 'plan', scenario: clone(S.scenario), version, quick };
    plans(job);
    clearTimeout(busyTimer);
    busyTimer = setTimeout(() => {
      if (S.shown < job.version) $('#status').classList.add('busy');
    }, 350);
    clearTimeout(curveTimer);
    $('#curve').style.opacity = S.points ? 0.35 : 1;
    if (!quick)
      curveTimer = setTimeout(() => {
        if (!MODEL.missing(S.scenario).length) curves({ kind: 'curve', scenario: clone(S.scenario), version });
      }, 350);
  }

  /* ---------------- changing things ---------------- */
  let lastKey = '',
    lastTime = 0;
  // every edit goes through here: undo step, solve, save. Edits with the same key in quick succession are one undo step.
  function change(what, edit, { key = '', quick = false, panels = false } = {}) {
    const now = Date.now(),
      together = key && key === lastKey && now - lastTime < 1200;
    if (!together) {
      S.past.push(clone(S.scenario));
      if (S.past.length > 60) S.past.shift();
      S.anchor = S.plan && S.plan.lanes ? S.plan : null;
    }
    lastKey = key;
    lastTime = now;
    S.future = [];
    label = what;
    edit(S.scenario);
    afterEdit(quick, panels);
  }
  function afterEdit(quick, panels) {
    if (S.playing) stopPlaying();
    syncMap();
    if (panels) renderPanels();
    $('#undo').disabled = !S.past.length;
    $('#redo').disabled = !S.future.length;
    solve(quick);
    keep();
  }
  function restore(from, to, what) {
    if (!from.length) return;
    to.push(clone(S.scenario));
    S.scenario = from.pop();
    lastKey = '';
    label = what;
    S.anchor = S.plan && S.plan.lanes ? S.plan : null;
    if (S.selected && !S.selected.includes('|') && !node(S.selected)) S.selected = null;
    afterEdit(false, true);
  }
  function load(scenario, what, fit = true) {
    S.past.push(clone(S.scenario));
    S.future = [];
    S.scenario = scenario;
    S.selected = null;
    S.month = 0;
    S.anchor = null;
    S.plan = null;
    label = what;
    map.select(null);
    afterEdit(false, true);
    if (fit) map.fit();
  }

  function uniqueName(name) {
    let id = name,
      i = 2;
    while (node(id)) id = `${name} ${i++}`;
    return id;
  }
  function add(type, lat, lon) {
    const here = { lat, lon },
      city = SAMPLES.CITIES.map(c => ({ c, d: MODEL.km(c, here) })).sort((a, b) => a.d - b.d)[0],
      close = city.d < 110 ? city.c : null,
      products = net().products;
    const id = uniqueName(
      (type === 'W' ? 'DC ' : type === 'S' ? 'Plant ' : '') +
        (close
          ? close.name
          : city.d < 500
            ? 'near ' + city.c.name
            : `${number(Math.abs(lat), 1)}${lat < 0 ? 'S' : 'N'} ${number(Math.abs(lon), 1)}${lon < 0 ? 'W' : 'E'}`),
    );
    const nearest = [...net().nodes].sort((a, b) => MODEL.km(a, here) - MODEL.km(b, here))[0],
      country = NetworkMap.countryAt(BASEMAP, lat, lon) || (nearest ? nearest.country : '');
    change(`Added ${id}`, s => {
      s.net.nodes.push({ id, type, country, lat, lon });
      if (type === 'W') {
        const caps = s.net.facilities.map(f => +f.capacity).sort((a, b) => a - b),
          fixed = s.net.facilities.map(f => +f.fixed_cost).sort((a, b) => a - b),
          mid = a => a[a.length >> 1];
        s.net.facilities.push(SAMPLES.newSite(id, 0, mid(caps), mid(fixed)));
      }
      if (type === 'C') {
        const sizes = ofType('C')
            .filter(n => n.id !== id)
            .map(n => demandOf(n.id))
            .sort((a, b) => a - b),
          typical = sizes[sizes.length >> 1] || 10000;
        s.net.demand.push(
          ...SAMPLES.newDemand(
            id,
            close && unit() === 'pallets' ? Math.max(1000, Math.round(close.pop * 20) * 100) : typical,
            products,
          ),
        );
      }
      if (type === 'S')
        for (const p of products) {
          const prices = s.net.supply
              .filter(x => x.product === p.id && x.purchase_price != null)
              .map(x => x.purchase_price),
            wanted = sum(
              s.net.demand.filter(d => d.product === p.id),
              d => d.qty,
            );
          s.net.supply.push({
            supplier: id,
            product: p.id,
            qty: Math.round((wanted || 100000) / 2 / 1000) * 1000 || 1000,
            purchase_price: prices.length
              ? Math.round(sum(prices, x => x) / prices.length)
              : Math.round((+p.value || 0) * 0.9),
          });
        }
    });
    setTool('move');
    select(id);
  }
  function remove(id) {
    change(
      `Removed ${id}`,
      s => {
        const n = s.net;
        n.nodes = n.nodes.filter(x => x.id !== id);
        n.facilities = n.facilities.filter(x => x.id !== id);
        n.demand = n.demand.filter(x => x.customer !== id);
        n.supply = n.supply.filter(x => x.supplier !== id);
        s.blocked = s.blocked.filter(b => !b.split('|').includes(id));
        s.events = s.events.filter(e => e.target !== id);
        delete s.sites[id];
      },
      { panels: true },
    );
    select(null);
  }
  function rename(id, to) {
    to = to.trim().replace(/\|/g, '/');
    if (!to || to === id || node(to)) {
      renderInspector();
      return;
    }
    change(
      `Renamed ${id} to ${to}`,
      s => {
        const n = s.net,
          swap = (rows, k) =>
            rows.forEach(r => {
              if (r[k] === id) r[k] = to;
            });
        swap(n.nodes, 'id');
        swap(n.facilities, 'id');
        swap(n.demand, 'customer');
        swap(n.supply, 'supplier');
        swap(s.events, 'target');
        s.blocked = s.blocked.map(b =>
          b
            .split('|')
            .map(x => (x === id ? to : x))
            .join('|'),
        );
        if (s.sites[id]) {
          s.sites[to] = s.sites[id];
          delete s.sites[id];
        }
      },
      { panels: true },
    );
    select(to);
  }
  const setMode = (id, mode) =>
    change(
      mode === 'auto'
        ? `${short(id)} is up to the model again`
        : mode === 'open'
          ? `Kept ${short(id)} open`
          : `Closed ${short(id)}`,
      s => {
        if (mode === 'auto') delete s.sites[id];
        else s.sites[id] = mode;
      },
    );
  const setDemand = (id, total) => {
    const rows = net().demand.filter(d => d.customer === id),
      now = sum(rows, d => d.qty);
    if (!rows.length) net().demand.push(...SAMPLES.newDemand(id, total, net().products));
    else if (now > 0)
      rows.forEach(d => {
        d.qty = Math.round((d.qty * total) / now);
      });
    else
      SAMPLES.newDemand(id, total, net().products).forEach(n => {
        const r = rows.find(d => d.product === n.product);
        if (r) r.qty = n.qty;
        else net().demand.push(n);
      });
  };
  const toggleLane = key =>
    change(
      S.scenario.blocked.includes(key)
        ? 'Reopened a lane'
        : `Closed the lane ${key.split('|').map(short).join(' to ')}`,
      s => {
        s.blocked = s.blocked.includes(key) ? s.blocked.filter(b => b !== key) : [...s.blocked, key];
      },
    );

  /* ---------------- map ---------------- */
  const map = NetworkMap.create($('#map'), BASEMAP, {
    drag(id, lat, lon) {
      change(
        `Moved ${short(id)}`,
        () => {
          const n = node(id);
          n.lat = lat;
          n.lon = lon;
        },
        { key: 'drag ' + id, quick: true },
      );
      lastTime = Date.now() + 1e6;
    },
    drop(id) {
      const n = node(id);
      lastKey = '';
      if (!n) return;
      const country = NetworkMap.countryAt(BASEMAP, n.lat, n.lon);
      if (country && n.type !== 'S') n.country = country;
      label = `Moved ${short(id)}`;
      afterEdit(false, false);
      renderInspector();
    },
    add,
    select: id => select(id),
    hover(hit, x, y) {
      const tip = $('#tip');
      if (!hit) {
        tip.hidden = true;
        return;
      }
      tip.innerHTML = hit.node
        ? `<b>${escape(hit.node.id)}</b><br>${about(hit.node)}`
        : `<b>${escape(short(hit.lane.from))} to ${escape(short(hit.lane.to))}</b><br>${aboutLane(hit.lane.key)}`;
      tip.hidden = false;
      const box = $('#map');
      tip.style.left = Math.min(x + 14, box.clientWidth - tip.offsetWidth - 6) + 'px';
      tip.style.top = Math.min(y + 14, box.clientHeight - tip.offsetHeight - 6) + 'px';
    },
  });
  const shownPlan = () => (S.month && S.months ? S.months[S.month - 1] : S.plan && S.plan.lanes ? S.plan : null);
  const span = () => (S.month ? `in ${MONTHS[S.month - 1]}` : 'a year');
  function syncMap() {
    const most = Math.max(1, ...ofType('C').map(n => demandOf(n.id))),
      down = new Set(
        S.scenario.events
          .filter(
            e =>
              e.on !== false &&
              e.kind === 'outage' &&
              e.size >= 99 &&
              (S.month ? S.month >= e.from && S.month <= e.to : MODEL.allYear(e)),
          )
          .map(e => e.target),
      );
    map.setNodes(
      net().nodes.map(n => ({
        ...n,
        size: n.type === 'C' ? demandOf(n.id) / most : 0,
        locked: n.type === 'W' && modeOf(n.id) !== 'auto',
        down: down.has(n.id),
      })),
      S.scenario.blocked,
    );
  }
  function about(n) {
    const p = shownPlan(),
      u = unit();
    if (n.type === 'C') {
      const c = p && p.customers[n.id];
      return c
        ? `${number(c.demand)} ${u} ${span()}<br>${c.from.length ? `From ${c.from.map(short).map(escape).join(' and ')}, ${number(c.days, 1)} days` : 'Not served'}${c.served < c.demand * 0.999 ? `<br>${number(c.demand - c.served)} not delivered` : ''}`
        : `${number(demandOf(n.id))} ${u} a year`;
    }
    if (n.type === 'S') {
      const out = p ? p.lanes.filter(l => l.from === n.id) : [],
        can = sum(
          net().supply.filter(s => s.supplier === n.id),
          s => s.qty,
        );
      return `Ships ${number(sum(out, l => l.qty))} ${u} ${span()}${S.month ? '' : ` of ${number(can)} available`}`;
    }
    const s = p && p.sites[n.id];
    if (!s) return '';
    return s.offline
      ? 'Down because of an event'
      : s.open
        ? `Handles ${number(s.units)} ${u} ${span()}, ${number(s.used * 100)}% full<br>Serves ${s.customers} customer${s.customers === 1 ? '' : 's'}`
        : s.state === 'closed'
          ? 'Closed by you'
          : `Not used: the plan is cheaper without it`;
  }
  function aboutLane(key) {
    const p = shownPlan(),
      rows = p ? p.lanes.filter(l => l.from + '|' + l.to === key) : [];
    if (!rows.length) return S.scenario.blocked.includes(key) ? 'Closed by you' : 'Not used in this plan';
    const q = sum(rows, l => l.qty);
    return `${number(q)} ${unit()} ${span()} by ${[...new Set(rows.map(l => l.mode))].map(escape).join(' and ')}<br>${number(rows[0].km)} km, ${number(sum(rows, l => l.qty * l.days) / q, 1)} days, ${money(sum(rows, l => l.qty * l.freight) / q)} freight each`;
  }
  function select(id) {
    S.selected = id;
    map.select(id);
    renderInspector();
    placeInspector();
  }
  const HINTS = {
    move: 'Drag any place. Click it to edit. Ctrl + scroll to zoom.',
    W: 'Click the map to add a site.',
    C: 'Click the map to add a customer.',
    S: 'Click the map to add a source.',
  };
  function setTool(tool) {
    map.tool(tool);
    document.querySelectorAll('#tools button').forEach(b => b.setAttribute('aria-pressed', b.dataset.tool === tool));
    $('#toolHint').textContent = HINTS[tool];
  }

  function renderInspector() {
    const box = $('#inspector'),
      id = S.selected;
    if (!id) {
      box.hidden = true;
      return;
    }
    box.hidden = false;
    const close = '<button class="x" data-do="close" aria-label="Close">×</button>',
      field = (name, value, label, step = 1) =>
        `<label for="i-${name}">${label}</label><input type="number" id="i-${name}" data-field="${name}" value="${value ?? 0}" min="0" step="${step}">`;
    const n = node(id);
    if (!n) {
      const [a, b] = id.split('|');
      if (!node(a) || !node(b)) {
        select(null);
        return;
      }
      box.innerHTML = `<header><b style="flex:1">${escape(short(a))} to ${escape(short(b))}</b>${close}</header><p data-live></p><div class="actions"><button class="btn small" data-do="lane">${S.scenario.blocked.includes(id) ? 'Reopen this lane' : 'Close this lane'}</button></div>`;
      liveInspector();
      return;
    }
    const head = `<header><input type="text" data-do="rename" value="${escape(id)}" aria-label="Name">${close}</header><p data-live></p>`,
      foot = extra => `<div class="actions">${extra}<button class="btn small" data-do="remove">Remove</button></div>`;
    if (n.type === 'W') {
      const f = facility(id),
        m = modeOf(id);
      box.innerHTML =
        head +
        `<div class="seg" role="group" aria-label="Status">${[
          ['auto', 'Model decides'],
          ['open', 'Keep open'],
          ['closed', 'Close'],
        ]
          .map(([v, t]) => `<button data-mode="${v}" aria-pressed="${m === v}">${t}</button>`)
          .join('')}</div>
      <div class="grid2">${field('capacity', f.capacity, 'Capacity a year', 5000)}${field('fixed_cost', f.fixed_cost, 'Running cost a year ($)', 50000)}${+f.existing ? field('close_cost', f.close_cost, 'Cost to close ($)', 50000) : field('open_cost', f.open_cost, 'Cost to open ($)', 50000)}${field('handling_cost', f.handling_cost, 'Handling per unit ($)', 0.1)}<label for="i-existing">Runs today</label><input type="checkbox" id="i-existing" data-field="existing" ${+f.existing ? 'checked' : ''} style="width:16px;height:16px;justify-self:end"></div>` +
        foot('<button class="btn small" data-do="outage">Take it down</button>');
    }
    if (n.type === 'C') {
      const q = demandOf(id),
        top = Math.max(q * 3, 10000);
      box.innerHTML =
        head +
        `<label class="control">Demand a year<output data-out>${number(q)}</output><input type="range" data-do="demand" min="0" max="${top}" step="${Math.max(1, Math.round(top / 200))}" value="${q}"></label>` +
        foot('<button class="btn small" data-do="storm">Storm here</button>');
    }
    if (n.type === 'S')
      box.innerHTML =
        head +
        `<div class="grid2">${net()
          .products.map((p, i) => {
            const s = net().supply.find(x => x.supplier === id && x.product === p.id) || {};
            return `<label for="i-q${i}">${escape(p.id)} a year</label><input type="number" id="i-q${i}" data-supply="qty" data-product="${escape(p.id)}" min="0" step="1000" value="${s.qty || 0}"><label for="i-p${i}">${escape(p.id)} price ($)</label><input type="number" id="i-p${i}" data-supply="purchase_price" data-product="${escape(p.id)}" min="0" step="5" value="${s.purchase_price ?? p.value ?? 0}">`;
          })
          .join(
            '',
          )}<label for="i-country">Goods come from (country)</label><input type="text" id="i-country" data-do="country" maxlength="20" value="${escape(n.country)}"></div>` +
        foot('<button class="btn small" data-do="outage">Take it down</button>');
    liveInspector();
  }
  // the panel sits on the side of the map away from the selected place
  function placeInspector() {
    const at = S.selected && map.screen(S.selected);
    $('#inspector').classList.toggle('left', !!at && at[0] > $('#map').clientWidth - 310);
  }
  function liveInspector() {
    const p = $('#inspector [data-live]');
    if (!p || !S.selected) return;
    const n = node(S.selected);
    p.innerHTML = n ? about(n) : aboutLane(S.selected);
  }
  $('#inspector').addEventListener('click', e => {
    const b = e.target.closest('button'),
      id = S.selected;
    if (!b || !id) return;
    if (b.dataset.mode) {
      setMode(id, b.dataset.mode);
      renderInspector();
      return;
    }
    const act = b.dataset.do;
    if (act === 'close') select(null);
    if (act === 'remove') remove(id);
    if (act === 'lane') {
      toggleLane(id);
      renderInspector();
    }
    if (act === 'outage') addEvent('outage', id);
    if (act === 'storm') addEvent('storm', id);
  });
  $('#inspector').addEventListener('input', e => {
    if (e.target.dataset.do === 'demand') {
      const v = +e.target.value,
        id = S.selected;
      $('#inspector [data-out]').textContent = number(v);
      change(`${id} demand set to ${number(v)}`, () => setDemand(id, v), { key: 'demand ' + id });
    }
  });
  $('#inspector').addEventListener('change', e => {
    const t = e.target,
      id = S.selected;
    if (t.dataset.do === 'rename') {
      rename(id, t.value);
      return;
    }
    if (t.dataset.do === 'country') {
      change(
        `${short(id)} now ships from ${t.value.trim() || 'an unnamed country'}`,
        () => {
          node(id).country = t.value.trim();
        },
        { panels: true },
      );
      return;
    }
    if (t.dataset.field === 'existing') {
      change(`${short(id)} ${t.checked ? 'runs' : 'does not run'} today`, () => {
        facility(id).existing = t.checked ? 1 : 0;
      });
      renderInspector();
      return;
    }
    const v = Math.max(0, +t.value || 0);
    if (t.dataset.field)
      change(`Changed ${short(id)}`, () => {
        facility(id)[t.dataset.field] = v;
      });
    if (t.dataset.supply)
      change(`Changed ${short(id)}`, () => {
        let row = net().supply.find(x => x.supplier === id && x.product === t.dataset.product);
        if (!row) {
          row = {
            supplier: id,
            product: t.dataset.product,
            qty: 0,
            purchase_price: +net().products.find(p => p.id === t.dataset.product).value || 0,
          };
          net().supply.push(row);
        }
        row[t.dataset.supply] = v;
      });
  });

  /* ---------------- goals and assumptions ---------------- */
  const STYLES = [
    ['Lowest cost', {}],
    ['Fast delivery', { fastDays: 1.5, fastShare: 90, dayValue: 10 }],
    ['Low carbon', { carbonPrice: 400 }],
    ['Low risk', { maxShare: 25, spare: 25 }],
  ];
  const STEERING = ['minSites', 'maxSites', 'fastDays', 'fastShare', 'dayValue', 'carbonPrice', 'maxShare', 'spare'];
  const off = (v, text, none = 'off') => (+v ? text : none);
  // key, label, min, max, step, how the value reads
  const GOALS = [
    ['fastShare', 'Demand delivered on time', 0, 100, 5, v => off(v, v + '%')],
    ['fastDays', '“On time” means within', 1, 5, 0.5, v => v + ' days'],
    ['dayValue', 'Worth of a day faster', 0, 60, 2, v => off(v, `$${v} a unit`)],
    ['maxShare', 'Most demand through one site', 10, 100, 5, v => (v >= 100 ? 'no limit' : v + '%')],
    ['spare', 'Capacity kept free', 0, 50, 5, v => v + '%'],
    ['carbonPrice', 'Carbon price', 0, 600, 20, v => off(v, `$${v} a tonne`)],
  ];
  const MARKET = [
    ['demand', 'Demand', 0.3, 2.5, 0.05, v => number(v * 100) + '%'],
    ['freight', 'Freight rates', 0.4, 2.5, 0.05, v => number(v * 100) + '%'],
    ['fixed', 'Site running costs', 0.2, 3, 0.05, v => number(v * 100) + '%'],
  ];
  const ASSUMED = [
    ['inbound', 'Inbound rate vs outbound', 0.3, 1.5, 0.05, v => number(v * 100) + '%'],
    ['lostSale', 'Cost of a lost sale', 0, 5000, 50, v => `$${number(v)} a unit`],
    ['years', 'Years to spread opening costs', 1, 15, 1, v => v + (v > 1 ? ' years' : ' year')],
    ['season', 'Seasonal swing', 0, 2.5, 0.1, v => off(v, number(v * 100) + '%')],
  ];
  const slider = ([key, text, min, max, step, read], value = goals()[key], attr = `data-goal="${key}"`) =>
    `<label class="control">${text}<output>${read(value)}</output><input type="range" ${attr} min="${min}" max="${max}" step="${step}" value="${value}"></label>`;
  const reader = Object.fromEntries([...GOALS, ...MARKET, ...ASSUMED].map(g => [g[0], g]));
  function renderGoals() {
    const G = goals(),
      is = set => STEERING.every(k => G[k] === (set[k] ?? MODEL.GOALS[k])),
      count = ofType('W').length;
    $('#styles').innerHTML = STYLES.map(
      ([name, set], i) => `<button class="chip" data-style="${i}" aria-pressed="${is(set)}">${name}</button>`,
    ).join('');
    if (!$('#goals').contains(document.activeElement) || document.activeElement.type !== 'range') {
      $('#goals').innerHTML =
        `<label class="control">Number of sites<select data-count>${[0, ...Array.from({ length: count }, (_, i) => i + 1)].map(n => `<option value="${n}" ${G.maxSites === n ? 'selected' : ''}>${n ? 'exactly ' + n : 'model decides'}</option>`).join('')}</select></label>` +
        [...GOALS, ...MARKET].map(g => slider(g)).join('');
      $('#assumptions').innerHTML = ASSUMED.map(g => slider(g)).join('');
    }
  }
  for (const root of ['#goals', '#assumptions'])
    $(root).addEventListener('input', e => {
      const k = e.target.dataset.goal;
      if (!k) return;
      const [, text, , , , read] = reader[k],
        v = +e.target.value;
      e.target.parentElement.querySelector('output').textContent = read(v);
      change(
        `${text}: ${read(v)}`,
        s => {
          s.goals[k] = v;
        },
        { key: 'goal ' + k },
      );
      renderGoals();
    });
  const setCount = n => {
    change(n ? `Exactly ${n} site${n > 1 ? 's' : ''}` : 'The model decides how many sites', s => {
      s.goals.maxSites = s.goals.minSites = n;
    });
    renderGoals();
  };
  $('#goals').addEventListener('change', e => {
    if (e.target.dataset.count != null) setCount(+e.target.value);
  });
  $('#styles').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    const [name, set] = STYLES[b.dataset.style];
    change(
      name,
      s => {
        for (const k of STEERING) s.goals[k] = set[k] ?? MODEL.GOALS[k];
      },
      { panels: true },
    );
  });

  /* ---------------- events ---------------- */
  const signed = (v, unit) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit;
  const EVENTS = {
    demand: {
      name: 'Demand change',
      min: -80,
      max: 200,
      step: 5,
      size: 30,
      read: v => signed(v, '%'),
      targets: () => [['', 'Everywhere'], ...ofType('C').map(n => [n.id, 'Around ' + n.id])],
    },
    fuel: { name: 'Freight price', min: -50, max: 150, step: 5, size: 30, read: v => signed(v, '%') },
    outage: {
      name: 'Site or source down',
      min: 10,
      max: 100,
      step: 5,
      size: 100,
      read: v => v + '% lost',
      targets: () => [...ofType('W'), ...ofType('S')].map(n => [n.id, n.id]),
    },
    storm: {
      name: 'Storm',
      min: 0,
      max: 200,
      step: 10,
      size: 50,
      read: v => `+${v}% freight, +1 day`,
      targets: () => net().nodes.map(n => [n.id, 'Around ' + n.id]),
    },
    tariff: {
      name: 'New tariff',
      min: -10,
      max: 100,
      step: 5,
      size: 25,
      read: v => signed(v, ' pts'),
      targets: () =>
        [
          ...new Set(
            net()
              .nodes.map(n => n.country)
              .filter(Boolean),
          ),
        ].map(c => [c, 'Goods from ' + c]),
    },
  };
  function defaultTarget(kind) {
    if (kind === 'outage') {
      const open =
        S.plan && S.plan.lanes
          ? Object.entries(S.plan.sites)
              .filter(([, s]) => s.open)
              .sort((a, b) => b[1].units - a[1].units)[0]
          : null;
      return open ? open[0] : (ofType('W')[0] || ofType('S')[0] || {}).id || '';
    }
    if (kind === 'storm')
      return ([...ofType('C')].sort((a, b) => demandOf(b.id) - demandOf(a.id))[0] || net().nodes[0] || {}).id || '';
    if (kind === 'tariff') {
      const homes = new Set([...ofType('W'), ...ofType('C')].map(n => n.country));
      return (ofType('S').find(n => !homes.has(n.country)) || ofType('S')[0] || {}).country || '';
    }
    return '';
  }
  const eventName = e =>
    `${EVENTS[e.kind].name}${e.target ? ', ' + (e.kind === 'tariff' ? e.target : short(e.target)) : ''}`;
  function addEvent(kind, target, more = {}) {
    if (EVENTS[kind].targets && !EVENTS[kind].targets().length) {
      $('#status').textContent = 'Add places to the map first.';
      return;
    }
    const e = {
      id: Date.now().toString(36) + Math.floor(Math.random() * 1e4),
      kind,
      target: target ?? defaultTarget(kind),
      size: EVENTS[kind].size,
      radius: 600,
      from: 1,
      to: 12,
      on: true,
      ...more,
    };
    change(`${eventName(e)}: ${EVENTS[kind].read(e.size)}`, s => s.events.push(e), { panels: true });
  }
  function surprise() {
    const pick = a => a[Math.floor(Math.random() * a.length)],
      kind = pick(Object.keys(EVENTS)),
      E = EVENTS[kind],
      targets = E.targets ? E.targets().map(t => t[0]) : [''],
      open = (S.plan && S.plan.open) || [];
    const low = Math.max(E.step, 10),
      from = 1 + Math.floor(Math.random() * 10);
    addEvent(
      kind,
      kind === 'outage' && open.length
        ? pick([...open, ...ofType('S').map(n => n.id)])
        : kind === 'tariff'
          ? defaultTarget(kind)
          : pick(targets),
      {
        size: kind === 'outage' ? 100 : low + Math.round((Math.random() * 60) / E.step) * E.step,
        ...(Math.random() < 0.4 ? { from, to: Math.min(12, from + 2) } : {}),
      },
    );
  }
  function renderEvents() {
    const box = $('#events'),
      months = v =>
        MONTHS.map((m, i) => `<option value="${i + 1}" ${v === i + 1 ? 'selected' : ''}>${m}</option>`).join('');
    box.innerHTML = S.scenario.events
      .map(e => {
        const E = EVENTS[e.kind];
        return `<div class="event${e.on ? '' : ' off'}" data-id="${e.id}"><div class="event-head"><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" data-e="on" ${e.on ? 'checked' : ''}>${E.name}</label><button class="x" data-e="remove" aria-label="Remove this event">×</button></div>
      ${
        E.targets
          ? `<div class="row"><select data-e="target" aria-label="Where">${E.targets()
              .map(([v, t]) => `<option value="${escape(v)}" ${v === e.target ? 'selected' : ''}>${escape(t)}</option>`)
              .join('')}</select></div>`
          : ''
      }
      <label class="control" style="margin-top:8px">Size<output>${E.read(e.size)}</output><input type="range" data-e="size" min="${E.min}" max="${E.max}" step="${E.step}" value="${e.size}"></label>
      <div class="row months">From <select data-e="from" aria-label="From">${months(e.from)}</select> to <select data-e="to" aria-label="To">${months(e.to)}</select></div></div>`;
      })
      .join('');
  }
  $('#addEvent').innerHTML =
    Object.entries(EVENTS)
      .map(([k, e]) => `<button class="chip" data-kind="${k}">+ ${e.name}</button>`)
      .join('') + '<button class="chip" data-kind="surprise">Surprise me</button>';
  $('#addEvent').addEventListener('click', e => {
    const k = e.target.dataset.kind;
    if (k === 'surprise') {
      if (net().nodes.length) surprise();
    } else if (k) addEvent(k);
  });
  const eventOf = el => S.scenario.events.find(x => x.id === el.closest('.event').dataset.id);
  $('#events').addEventListener('input', e => {
    if (e.target.dataset.e !== 'size') return;
    const ev = eventOf(e.target),
      v = +e.target.value;
    e.target.parentElement.querySelector('output').textContent = EVENTS[ev.kind].read(v);
    change(
      `${eventName(ev)}: ${EVENTS[ev.kind].read(v)}`,
      () => {
        ev.size = v;
      },
      { key: 'event ' + ev.id },
    );
  });
  $('#events').addEventListener('change', e => {
    const t = e.target,
      k = t.dataset.e;
    if (!k || k === 'size') return;
    const ev = eventOf(t);
    change(
      k === 'on' ? `${eventName(ev)} ${t.checked ? 'on' : 'off'}` : `Changed the event: ${eventName(ev)}`,
      () => {
        if (k === 'on') ev.on = t.checked;
        else if (k === 'target') ev.target = t.value;
        else {
          ev[k] = +t.value;
          if (ev.to < ev.from) ev[k === 'from' ? 'to' : 'from'] = +t.value;
        }
      },
      { panels: true },
    );
  });
  $('#events').addEventListener('click', e => {
    if (e.target.dataset.e !== 'remove') return;
    const ev = eventOf(e.target);
    change(
      `Removed the event: ${eventName(ev)}`,
      s => {
        s.events = s.events.filter(x => x !== ev);
      },
      { panels: true },
    );
  });

  /* ---------------- products, transport, duties: plain editable tables ---------------- */
  const TABLES = {
    products: ['Products', [['id'], ['value', 'Value ($)'], ['capacity_use', 'Space'], ['cost_factor', 'Freight ×']]],
    modes: [
      'Transport',
      [
        ['id'],
        ['cost_per_unit_km', '$ per km'],
        ['cost_per_unit', '$ per trip'],
        ['speed_km_per_day', 'km a day'],
        ['handling_days', 'Extra days'],
        ['ef_kg_per_unit_km', 'kg CO₂ per km'],
      ],
    ],
    duties: [
      'Duties between countries',
      [
        ['from_country', 'From', 'text'],
        ['to_country', 'To', 'text'],
        ['rate', 'Rate (0.1 = 10%)'],
        ['fee', 'Fee ($)'],
      ],
    ],
  };
  function renderReference() {
    $('#reference').innerHTML =
      Object.entries(TABLES)
        .map(
          ([name, [title, cols]]) =>
            `<h3>${title}</h3><div class="table-wrap"><table><thead><tr>${cols.map(c => `<th>${c[1] || ''}</th>`).join('')}${name === 'duties' ? '<th></th>' : ''}</tr></thead><tbody>${(net()[name] || []).map((r, i) => `<tr>${cols.map(([k, t, type]) => (k === 'id' ? `<td>${escape(r.id)}</td>` : `<td><input type="${type || 'number'}" ${type ? '' : 'min="0" step="any"'} data-table="${name}" data-row="${i}" data-col="${k}" value="${escape(r[k] ?? '')}" aria-label="${escape((r.id || '') + ' ' + t)}"></td>`)).join('')}${name === 'duties' ? `<td><button class="x" data-duty="${i}" aria-label="Remove this duty">×</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`,
        )
        .join('') + '<button class="btn small" id="addDuty" style="margin-top:8px">Add a duty</button>';
  }
  $('#reference').addEventListener('change', e => {
    const { table, row, col } = e.target.dataset;
    if (!table) return;
    const v = e.target.type === 'number' ? Math.max(0, +e.target.value || 0) : e.target.value.trim();
    change(`Changed ${TABLES[table][0].toLowerCase()}`, s => {
      s.net[table][row][col] = v;
    });
  });
  $('#reference').addEventListener('click', e => {
    if (e.target.id === 'addDuty')
      change(
        'Added a duty',
        s => {
          (s.net.duties = s.net.duties || []).push({ from_country: '', to_country: '', rate: 0.1, fee: 0 });
        },
        { panels: true },
      );
    if (e.target.dataset.duty)
      change(
        'Removed a duty',
        s => {
          s.net.duties.splice(+e.target.dataset.duty, 1);
        },
        { panels: true },
      );
  });
  const renderPanels = () => {
    renderGoals();
    renderEvents();
    renderReference();
    renderInspector();
  };

  /* ---------------- reading the answer ---------------- */
  const list = ids =>
    ids.length > 3
      ? `${ids.slice(0, 2).map(short).join(', ')} and ${ids.length - 2} more`
      : ids
          .map(short)
          .join(', ')
          .replace(/, ([^,]*)$/, ' and $1');
  // what the last change did to the plan, in a sentence or two
  function tell(before, after) {
    if (!after || !after.lanes) return '';
    if (!before) return label ? label + '.' : '';
    const opened = after.open.filter(s => !before.open.includes(s)),
      closed = before.open.filter(s => !after.open.includes(s)),
      moved = Object.keys(after.customers).filter(
        c =>
          before.customers[c] &&
          after.customers[c].from[0] &&
          before.customers[c].from[0] &&
          after.customers[c].from[0] !== before.customers[c].from[0],
      ).length,
      delta = after.cost - before.cost,
      out = [];
    if (opened.length) out.push(`The plan now runs ${list(opened)}`);
    if (closed.length) out.push(`${opened.length ? 'and drops' : 'The plan drops'} ${list(closed)}`);
    let text = out.length ? out.join(' ') + '.' : '';
    if (moved) text += ` ${moved} customer${moved > 1 ? 's are' : ' is'} served from a different site.`;
    if (Math.abs(delta) > Math.max(500, before.cost * 5e-5)) {
      const by = after.terms
        .map((t, i) => ({ label: t.label, d: t.cost - before.terms[i].cost }))
        .filter(t => Math.sign(t.d) === Math.sign(delta))
        .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))[0];
      text += ` Cost goes ${delta > 0 ? 'up' : 'down'} ${money(Math.abs(delta))} a year${by ? `, mostly ${by.label[0].toLowerCase() + by.label.slice(1)}` : ''}.`;
    } else if (!text) text = 'The best plan stays the same.';
    return `${label}. ${text.trim()}`;
  }
  const reference = () => {
    if (S.compare !== 'today') {
      const s = S.saved.find(x => x.id === S.compare);
      if (s) return { name: s.name, plan: s.summary };
    }
    return S.today && S.today.lanes ? { name: "today's sites", plan: S.today } : null;
  };

  function show() {
    const p = shownPlan(),
      whole = S.plan;
    if (S.month && !S.months) S.month = 0;
    if (!whole || !whole.lanes) {
      const need = whole && whole.need;
      $('#status').innerHTML = need
        ? `<span><b>Add ${need.join(', ').replace(/, ([^,]*)$/, ' and $1')}</b> to the map to get a plan. Pick a tool above the map, then click where it goes.</span>`
        : 'No plan was found in time. Undo the last change, or use fewer candidate sites.';
      $('#tiles').innerHTML = '';
      $('#yearChart').innerHTML = $('#terms').innerHTML = $('#curve').innerHTML = $('#curveNote').textContent = '';
      $('#play').disabled = $('#savePlan').disabled = $('#saveResults').disabled = true;
      $('#yearNote').textContent = '';
      map.setPlan(null);
      syncMap();
      renderLegend();
      renderTable();
      renderSaved();
      liveInspector();
      return;
    }
    $('#play').disabled = $('#savePlan').disabled = $('#saveResults').disabled = false;
    const certain =
      whole.status === 'optimal'
        ? `Proven best${whole.time < 1000 ? '' : ` in ${number(whole.time / 1000, 1)} s`}.`
        : `Best found in ${number(whole.time / 1000)} s, within ${number(whole.gap * 100, 1)}% of the best possible.`;
    $('#status').innerHTML =
      `<span>${S.told ? `<b>${escape(S.told.split('. ')[0].replace(/\.$/, ''))}.</b> ${escape(S.told.split('. ').slice(1).join('. '))} ` : ''}<span class="hint">${certain}</span></span>${p.notes.map(n => `<span class="note ${n.level}">${escape(n.text)}</span>`).join('')}`;
    map.setPlan(p);
    syncMap();
    renderTiles(p);
    renderTerms(p);
    renderYear();
    showCurve();
    renderTable();
    renderSaved();
    renderLegend();
    liveInspector();
  }
  function renderTiles(p) {
    const ref = S.month ? null : reference(),
      better = (now, then, lowGood, text) =>
        Math.abs(now - then) < 1e-9
          ? `<span>same as ${escape(ref.name)}</span>`
          : `<span class="${now < then === lowGood ? 'better' : 'worse'}">${text}</span> vs ${escape(ref.name)}`;
    const total = ofType('W').length,
      isNew = p.open.filter(s => !p.sites[s].existing).length,
      dropped = Object.values(p.sites).filter(s => s.existing && !s.open).length;
    const tiles = [
      [
        S.month ? `Cost in ${MONTHS[S.month - 1]}` : 'Cost a year',
        money(p.cost),
        ref
          ? better(p.cost, ref.plan.cost, true, money(p.cost - ref.plan.cost, true)) +
            (ref.plan.unmet && !p.unmet
              ? `, which miss ${number((ref.plan.unmet / ref.plan.demand) * 100)}% of demand`
              : '')
          : p.unmet
            ? 'including lost sales'
            : '',
      ],
      ['Sites running', `${p.open.length} of ${total}`, `${isNew} new, ${dropped} of today’s closed`],
      ['Time to customers', `${number(p.days, 1)} days`, `${number(p.fast * 100)}% within ${goals().fastDays} days`],
      [
        'Demand delivered',
        `${number(p.demand ? (p.served / p.demand) * 100 : 100, p.unmet ? 1 : 0)}%`,
        `${number(p.served)} ${escape(unit())} ${span()}`,
      ],
      [
        'Freight CO₂',
        `${number(p.co2)} t`,
        ref && ref.plan.co2
          ? better(p.co2, ref.plan.co2, true, signed(Math.round((p.co2 / ref.plan.co2 - 1) * 100), '%'))
          : span(),
      ],
    ];
    $('#tiles').innerHTML = tiles
      .map(
        ([l, v, s]) =>
          `<div class="tile"><div class="label">${l}</div><div class="value">${v}</div><div class="sub">${s}</div></div>`,
      )
      .join('');
  }
  function renderTerms(p) {
    const ref = S.month ? null : reference(),
      then = label => {
        const t = ref && ref.plan.terms.find(x => x.label === label);
        return t ? t.cost : 0;
      },
      rows = p.terms.filter(t => Math.abs(t.cost) > 0.5 || then(t.label) > 0.5),
      most = Math.max(1, ...rows.map(t => Math.max(t.cost, then(t.label))));
    $('#terms').innerHTML =
      (ref
        ? `<div class="term"><span class="hint">Mark: ${escape(ref.name)}</span><span></span><span></span><span class="num hint">change</span></div>`
        : '') +
      rows
        .map(
          t =>
            `<div class="term"><span>${t.label}</span><span class="bar"><i style="width:${((100 * t.cost) / most).toFixed(1)}%"></i>${ref ? `<u style="left:calc(${((100 * then(t.label)) / most).toFixed(1)}% - 1px)"></u>` : ''}</span><span class="num" style="color:var(--ink)">${money(t.cost)}</span><span class="num">${ref ? money(t.cost - then(t.label), true) : ''}</span></div>`,
        )
        .join('') +
      `<p class="hint">“Paying more than the cheapest source” is the extra purchase price of the sources used. The rest of the product’s cost is the same in every plan and left out.</p>`;
  }
  function renderYear() {
    if (!S.months) return;
    const bands = S.scenario.events
        .filter(e => e.on && !MODEL.allYear(e))
        .map(e => ({ from: e.from, to: e.to, label: eventName(e) })),
      lost = sum(S.months, m => m.unmet),
      bad = S.months.map((m, i) => (m.unmet ? MONTHS[i] : null)).filter(Boolean);
    CHARTS.year($('#yearChart'), S.months, bands, S.month, m => {
      stopPlaying();
      setMonth(m === S.month ? 0 : m);
    });
    $('#yearNote').textContent = lost
      ? `${number(lost)} ${unit()} are missed in ${bad.length > 3 ? `${bad.length} months` : bad.join(' and ')}. Keep more capacity free or add a site.`
      : 'These sites get through every month. Click a month to see it on the map.';
    $('#wholeYear').hidden = !S.month;
  }
  function setMonth(m) {
    S.month = m;
    show();
  }
  function stopPlaying() {
    clearInterval(S.playing);
    S.playing = 0;
    $('#play').textContent = 'Play the year';
  }
  $('#play').addEventListener('click', () => {
    if (S.playing) {
      stopPlaying();
      return;
    }
    $('#play').textContent = 'Pause';
    let m = S.month >= 12 ? 0 : S.month;
    const step = () => {
      m++;
      if (m > 12) {
        stopPlaying();
        setMonth(0);
      } else setMonth(m);
    };
    S.playing = setInterval(step, 1300);
    step();
  });
  $('#wholeYear').addEventListener('click', () => {
    stopPlaying();
    setMonth(0);
  });
  function showCurve() {
    if (!S.points || !S.plan || !S.plan.lanes) return;
    const fine = S.points.filter(p => !p.unmet),
      points = fine.length > 1 ? fine : S.points,
      dropped = S.points.length - points.length;
    if (!points.length) {
      $('#curve').innerHTML = '';
      return;
    }
    CHARTS.curve($('#curve'), points, S.plan.open.length, setCount);
    $('#curveNote').textContent =
      `${dropped ? `Fewer than ${points[0].n} sites cannot deliver everything. ` : ''}Click a point to plan with that many sites.`;
  }
  function renderLegend() {
    const mark = body => `<svg viewBox="0 0 16 16" style="width:15px;height:15px">${body}</svg>`;
    $('#legend').innerHTML = [
      [mark('<path d="M8 1l7 7-7 7-7-7z" fill="#338ced" stroke="#dcebfd" stroke-width="1.5"/>'), 'Site running'],
      [mark('<path d="M8 2l6 6-6 6-6-6z" fill="none" stroke="#8e8d89" stroke-width="1.7"/>'), 'Site not used'],
      [mark('<circle cx="8" cy="8" r="7" fill="none" stroke="#ecebe8"/>'), 'Decided by you'],
      [mark('<path d="M8 2l6 11H2z" fill="#d28e05"/>'), 'Source'],
      [mark('<circle cx="8" cy="8" r="4.5" fill="#ecebe8"/>'), 'Customer, sized by demand'],
      [mark('<path d="M0 8h16" stroke="#d28e05" stroke-width="3"/>'), 'Into sites'],
      [mark('<path d="M0 8h16" stroke="#338ced" stroke-width="3"/>'), 'To customers'],
    ]
      .map(([i, t]) => `<span>${i}${t}</span>`)
      .join('');
  }

  /* ---------------- tables ---------------- */
  // redraw a table without taking the keyboard focus away from the cell being edited
  function fill(root, html) {
    const a = document.activeElement,
      at = root.contains(a) && a.dataset.f ? a.dataset.f : null,
      x = root.scrollLeft,
      y = root.scrollTop;
    root.innerHTML = html;
    root.scrollLeft = x;
    root.scrollTop = y;
    if (at) {
      const el = [...root.querySelectorAll('[data-f]')].find(e => e.dataset.f === at);
      if (el) el.focus();
    }
  }
  const table = (head, rows) =>
    `<table><thead><tr>${head.map(h => (h[0] === '#' ? `<th class="num">${h.slice(1)}</th>` : `<th>${h}</th>`)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((c, i) => `<td${head[i][0] === '#' ? ' class="num"' : ''}>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  function renderTable() {
    const p = shownPlan(),
      name = id => `<button class="link" data-pick="${escape(id)}" data-f="n ${escape(id)}">${escape(id)}</button>`,
      input = (id, k, v, step) =>
        `<input type="number" min="0" step="${step}" data-edit="${k}" data-id="${escape(id)}" data-f="${k} ${escape(id)}" value="${v}" aria-label="${escape(id)} ${k.replace('_', ' ')}">`;
    let html = '';
    if (S.tab === 'sites')
      html = table(
        [
          'Site',
          'Status',
          'In this plan',
          '#Throughput',
          '#Full',
          '#Customers',
          '#Capacity a year',
          '#Running cost ($)',
        ],
        net().facilities.map(f => {
          const s = p && p.sites[f.id];
          return [
            name(f.id),
            `<select data-edit="mode" data-id="${escape(f.id)}" data-f="mode ${escape(f.id)}" aria-label="${escape(f.id)} status">${[
              ['auto', 'Model decides'],
              ['open', 'Keep open'],
              ['closed', 'Close'],
            ]
              .map(([v, t]) => `<option value="${v}" ${modeOf(f.id) === v ? 'selected' : ''}>${t}</option>`)
              .join('')}</select>`,
            !s
              ? ''
              : s.offline
                ? 'Down'
                : s.open
                  ? +f.existing
                    ? 'Running'
                    : 'Opens'
                  : +f.existing
                    ? 'Closes'
                    : 'Not used',
            s ? number(s.units) : '',
            s && s.open ? number(s.used * 100) + '%' : '',
            s && s.open ? s.customers : '',
            input(f.id, 'capacity', f.capacity, 5000),
            input(f.id, 'fixed_cost', f.fixed_cost, 50000),
          ];
        }),
      );
    if (S.tab === 'customers')
      html = table(
        ['Customer', '#Demand a year', '#Delivered', 'Served from', '#Days', '#km'],
        ofType('C').map(n => {
          const c = p && p.customers[n.id];
          return [
            name(n.id),
            input(n.id, 'demand', Math.round(demandOf(n.id)), 500),
            c ? number(c.served) : '',
            c ? c.from.map(short).map(escape).join(', ') || 'Not served' : '',
            c && c.days != null ? number(c.days, 1) : '',
            c && c.km != null ? number(c.km) : '',
          ];
        }),
      );
    if (S.tab === 'sources')
      html = table(
        ['Source', 'Product', '#Can supply a year', '#Price ($)', '#Used'],
        net().supply.map((s, i) => [
          name(s.supplier),
          escape(s.product),
          `<input type="number" min="0" step="1000" data-edit="qty" data-row="${i}" data-f="qty ${i}" value="${s.qty}" aria-label="${escape(s.supplier + ' ' + s.product)} supply">`,
          `<input type="number" min="0" step="5" data-edit="purchase_price" data-row="${i}" data-f="price ${i}" value="${s.purchase_price ?? ''}" aria-label="${escape(s.supplier + ' ' + s.product)} price">`,
          p
            ? number(
                sum(
                  p.lanes.filter(l => l.from === s.supplier && l.product === s.product),
                  l => l.qty,
                ),
              )
            : '',
        ]),
      );
    if (S.tab === 'lanes')
      html =
        table(
          ['From', 'To', 'Product', 'By', '#Units', '#km', '#Days', '#Freight each', ''],
          (p ? [...p.lanes].sort((a, b) => b.qty - a.qty) : []).map(l => [
            escape(l.from),
            escape(l.to),
            escape(l.product),
            escape(l.mode),
            number(l.qty),
            number(l.km),
            number(l.days, 1),
            '$' + number(l.freight, 0),
            `<button class="btn small" data-lane="${escape(l.from + '|' + l.to)}">Close</button>`,
          ]),
        ) +
        (S.scenario.blocked.length
          ? `<p class="hint">Closed by you: ${S.scenario.blocked.map(b => `<button class="chip" data-lane="${escape(b)}" title="Reopen">${b.split('|').map(short).map(escape).join(' to ')} ×</button>`).join(' ')}</p>`
          : '');
    fill($('#table'), html);
  }
  $('#table').addEventListener('change', e => {
    const t = e.target,
      k = t.dataset.edit,
      id = t.dataset.id;
    if (!k) return;
    if (k === 'mode') {
      setMode(id, t.value);
      renderInspector();
      return;
    }
    const v = Math.max(0, +t.value || 0);
    change(`Changed ${short(id || net().supply[t.dataset.row].supplier)}`, () => {
      if (t.dataset.row) net().supply[t.dataset.row][k] = v;
      else if (k === 'demand') setDemand(id, v);
      else facility(id)[k] = v;
    });
    renderInspector();
  });
  $('#table').addEventListener('click', e => {
    const lane = e.target.closest('[data-lane]'),
      pick = e.target.closest('[data-pick]');
    if (lane) toggleLane(lane.dataset.lane);
    if (pick) {
      select(pick.dataset.pick);
      $('.map-panel').scrollIntoView({ block: 'nearest' });
    }
  });
  document.querySelector('.tabs').addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    S.tab = b.dataset.tab;
    document.querySelectorAll('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
    renderTable();
  });

  /* ---------------- saved plans ---------------- */
  $('#savePlan').addEventListener('click', () => {
    const p = S.plan,
      style = STYLES.find(([, set]) => STEERING.every(k => goals()[k] === (set[k] ?? MODEL.GOALS[k]))),
      events = S.scenario.events.filter(e => e.on).map(e => EVENTS[e.kind].name.toLowerCase());
    S.saved.push({
      id: 'p' + Date.now().toString(36),
      name: `${S.saved.length + 1}. ${style ? style[0] : 'My mix'}${events.length ? ', ' + [...new Set(events)].join(', ') : ''}`,
      scenario: clone(S.scenario),
      summary: {
        cost: p.cost,
        days: p.days,
        fast: p.fast,
        fastDays: goals().fastDays,
        co2: p.co2,
        unmet: p.unmet,
        demand: p.demand,
        open: p.open,
        terms: p.terms,
      },
    });
    keep();
    renderSaved();
  });
  function renderSaved() {
    const row = (id, name, s, buttons) => [
      `<input type="radio" name="compare" data-compare="${id}" data-f="cmp ${id}" ${S.compare === id ? 'checked' : ''} aria-label="Compare with ${escape(name)}">`,
      name === "Today's sites"
        ? name
        : `<input type="text" style="width:240px" data-name="${id}" data-f="name ${id}" value="${escape(name)}" aria-label="Plan name">`,
      money(s.cost),
      s.open.length,
      s.open.map(short).map(escape).join(', '),
      number(s.days, 1),
      number(s.co2),
      s.unmet ? number(s.unmet) : '0',
      buttons,
    ];
    const rows = [
      ...(S.today && S.today.lanes ? [row('today', "Today's sites", S.today, '')] : []),
      ...S.saved.map(s =>
        row(
          s.id,
          s.name,
          s.summary,
          `<button class="btn small" data-open="${s.id}">Open</button> <button class="x" data-drop="${s.id}" aria-label="Delete ${escape(s.name)}">×</button>`,
        ),
      ),
    ];
    fill(
      $('#saved'),
      rows.length
        ? table(
            ['Compare', 'Plan', '#Cost a year', '#Sites', 'Where', '#Days', '#CO₂ (t)', '#Not delivered', ''],
            rows,
          ) +
            '<p class="hint">Pick a row to compare the plan on screen with it. “Today’s sites” runs only the sites you have now, under the same conditions.</p>'
        : '<p class="hint">Save a plan to compare it with the next one.</p>',
    );
  }
  $('#saved').addEventListener('change', e => {
    if (e.target.dataset.compare) {
      S.compare = e.target.dataset.compare;
      show();
    }
    if (e.target.dataset.name) {
      S.saved.find(s => s.id === e.target.dataset.name).name = e.target.value.trim() || 'Plan';
      keep();
      show();
    }
  });
  $('#saved').addEventListener('click', e => {
    const { open, drop } = e.target.dataset;
    if (open) {
      const s = S.saved.find(x => x.id === open);
      load(clone(s.scenario), `Opened “${s.name}”`, false);
    }
    if (drop) {
      S.saved = S.saved.filter(s => s.id !== drop);
      if (S.compare === drop) S.compare = 'today';
      keep();
      show();
    }
  });

  /* ---------------- files ---------------- */
  function download(name, sheets) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(
      new Blob([XLSX_MIN.write(sheets)], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    );
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  $('#saveNetwork').addEventListener('click', () => download('network.xlsx', TEMPLATE.sheets(net())));
  $('#saveResults').addEventListener('click', () => {
    const p = S.plan,
      r = v => Math.round(v * 100) / 100;
    if (!p || !p.lanes) return;
    download('network_plan.xlsx', [
      {
        name: 'Summary',
        headers: ['Item', 'Value'],
        widths: [38, 22],
        rows: [
          ['Cost a year ($)', r(p.cost)],
          ...p.terms.map(t => ['  ' + t.label, r(t.cost)]),
          ['Sites running', p.open.length],
          ['Average days to customers', r(p.days)],
          [`Share within ${goals().fastDays} days`, r(p.fast)],
          ['Demand', r(p.demand)],
          ['Delivered', r(p.served)],
          ['Freight CO2 (tonnes)', r(p.co2)],
          ...(S.today && S.today.lanes ? [["Cost with today's sites ($)", r(S.today.cost)]] : []),
          [
            'Solver',
            p.status === 'optimal' ? 'proven best (0.01% tolerance)' : `within ${r(p.gap * 100)}% of the best`,
          ],
        ],
      },
      {
        name: 'Goals_events',
        headers: ['Setting', 'Value'],
        widths: [38, 40],
        rows: [
          ...Object.values(reader).map(([k, t, , , , read]) => [t, String(read(goals()[k]))]),
          ['Number of sites', goals().maxSites || 'model decides'],
          ...S.scenario.events
            .filter(e => e.on)
            .map(e => [eventName(e), `${EVENTS[e.kind].read(e.size)}, ${MONTHS[e.from - 1]} to ${MONTHS[e.to - 1]}`]),
          ...S.scenario.blocked.map(b => ['Closed lane', b.replace('|', ' to ')]),
        ],
      },
      {
        name: 'Sites',
        headers: [
          'Site',
          'Runs today',
          'In the plan',
          'Decided by',
          'Throughput',
          'Capacity',
          'Share full',
          'Customers',
        ],
        widths: [24],
        rows: Object.entries(p.sites).map(([id, s]) => [
          id,
          s.existing ? 'yes' : 'no',
          s.open ? 'open' : 'closed',
          s.offline ? 'event' : s.state === 'auto' ? 'model' : 'you',
          r(s.units),
          s.capacity,
          r(s.used),
          s.customers,
        ]),
      },
      {
        name: 'Customers',
        headers: ['Customer', 'Demand', 'Delivered', 'Served from', 'Days', 'km'],
        widths: [24, 12, 12, 34],
        rows: Object.entries(p.customers).map(([id, c]) => [
          id,
          r(c.demand),
          r(c.served),
          c.from.join(', '),
          c.days == null ? '' : r(c.days),
          c.km == null ? '' : r(c.km),
        ]),
      },
      {
        name: 'Lanes',
        headers: [
          'From',
          'To',
          'Product',
          'Mode',
          'Units a year',
          'km',
          'Days',
          'Freight per unit ($)',
          'Duty per unit ($)',
        ],
        widths: [24, 24],
        rows: p.lanes.map(l => [
          l.from,
          l.to,
          l.product,
          l.mode,
          r(l.qty),
          r(l.km),
          r(l.days),
          r(l.freight),
          r(l.duty),
        ]),
      },
      {
        name: 'Months',
        headers: ['Month', 'Cost ($)', 'Demand', 'Delivered', 'Not delivered'],
        widths: [10, 14],
        rows: (S.months || []).map((m, i) => [MONTHS[i], r(m.cost), r(m.demand), r(m.served), r(m.unmet)]),
      },
    ]);
  });
  async function openFile(file) {
    const box = $('#report'),
      C = UPLOAD_CHECK,
      R = C.report(file.name);
    let result = { report: R };
    if (C.file(R, file.name, file.size, ['xlsx'])) {
      try {
        result = TEMPLATE.read(await XLSX_MIN.read(await file.arrayBuffer()), file.name.replace(/\.xlsx$/i, ''));
      } catch (err) {
        C.unreadable(R, file.name, err);
      }
    }
    box.hidden = false;
    box.innerHTML =
      `<button class="x" style="float:right" aria-label="Close">×</button>` +
      C.html(result.report, `Loaded “${file.name}”.`);
    if (result.net) load(fresh(result.net), 'Loaded your network');
  }
  $('#file').addEventListener('change', e => {
    const f = e.target.files[0];
    if (f) openFile(f);
    e.target.value = '';
  });
  $('#report').addEventListener('click', e => {
    if (e.target.classList.contains('x')) $('#report').hidden = true;
  });
  document.head.append(Object.assign(document.createElement('style'), { textContent: UPLOAD_CHECK.CSS }));

  /* ---------------- buttons and keys ---------------- */
  $('#template').addEventListener('change', e => {
    const t = e.target.value,
      name = e.target.selectedOptions[0].textContent;
    e.target.value = '';
    if (t) load(fresh(SAMPLES.templates[t]()), `Started from “${name}”`);
  });
  $('#undo').addEventListener('click', () => restore(S.past, S.future, 'Undone'));
  $('#redo').addEventListener('click', () => restore(S.future, S.past, 'Redone'));
  $('#tools').addEventListener('click', e => {
    const t = e.target.dataset.tool;
    if (t) {
      setTool(t);
      if (t !== 'move') select(null);
    }
  });
  $('#zoomIn').addEventListener('click', () => map.zoom(1.4));
  $('#zoomOut').addEventListener('click', () => map.zoom(1 / 1.4));
  $('#zoomFit').addEventListener('click', () => map.fit());
  const motion = v => $('#flows').setAttribute('aria-pressed', map.motion(v));
  $('#flows').addEventListener('click', () => motion(!map.motion()));
  motion();
  addEventListener('keydown', e => {
    const typing =
      /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !['range', 'checkbox', 'radio'].includes(e.target.type);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) restore(S.future, S.past, 'Redone');
      else restore(S.past, S.future, 'Undone');
    }
    if (e.key === 'Escape') {
      setTool('move');
      select(null);
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && !typing && S.selected && node(S.selected)) {
      e.preventDefault();
      remove(S.selected);
    }
  });
  let resizeTimer = 0;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (S.plan && S.plan.lanes) {
        renderYear();
        showCurve();
      }
    }, 150);
  });

  setTool('move');
  renderPanels();
  renderLegend();
  syncMap();
  map.fit();
  $('#undo').disabled = $('#redo').disabled = true;
  $('#status').textContent = 'Working out the best plan…';
  label = 'Here is the best plan for this network. Drag a site, add an event or change a goal, and the plan follows';
  solve();
})();
