// The decision brief on screen: runs the analyses it needs, shows the pages and saves them as a PDF. Also the menu that
// offers it next to the workbook.
APP.brief = (() => {
  const { $, S, BASEMAP, goals, net, ofType, ready, short, unit } = APP;
  const { escape, money, number, percent } = CHARTS;
  const { dashboard, panels } = APP;
  const box = $('#brief');
  let pages = null;
  let told = null; // what the pages say, for the slides

  const madeUp = () => [...SAMPLES.list.map(s => s.name), 'Example distributor'].includes(net().name);

  /* ---------------- what the plan rests on, in sentences ---------------- */
  function basis(r) {
    const G = { ...MODEL.GOALS, ...goals() };
    const p = S.plan;
    const o = r && r.options;
    const count = dashboard.count;
    const out = [
      `${count(ofType('C').length, 'customer')}, ${count(ofType('W').length, 'possible warehouse')} and ${count(ofType('S').length, 'source')}, with a demand of ${number(p.demand)} ${unit()} a year.${madeUp() ? ' This is a sample network with made-up data.' : ''}`,
    ];
    const scope = {
      all: 'any warehouse may open or close',
      add: 'today’s warehouses stay, new ones may be added',
      fewer: 'only today’s warehouses, of which some may close',
    }[S.scenario.scope];
    const asked = [
      `lowest cost, with ${scope}`,
      G.minSites && G.minSites === G.maxSites && `exactly ${count(G.maxSites, 'warehouse')}`,
      G.maxSites && G.minSites !== G.maxSites && `at most ${count(G.maxSites, 'warehouse')}`,
      G.fastShare && `${G.fastShare}% of demand within ${APP.inDays()}`,
      G.maxShare < 100 && `at most ${G.maxShare}% of demand through one warehouse`,
      G.maxCountry < 100 && `at most ${G.maxCountry}% bought in one foreign country`,
      G.spare && `${G.spare}% of capacity kept free`,
      G.single && 'one warehouse per customer',
      !G.everyone && 'customers who cost more than a lost sale may be left out',
      G.direct && `up to ${G.direct}% shipped directly from the sources`,
      G.carbonPrice && `carbon at ${MONEY.sign()}${G.carbonPrice} a tonne`,
      G.dayValue && `a day of delivery worth ${MONEY.sign()}${G.dayValue} a unit`,
      G.automate && 'automation allowed',
      G.rent && 'contract warehouses allowed',
      G.stops > 1 && `trucks visiting up to ${G.stops} customers`,
    ].filter(Boolean);
    out.push(`Asked for: ${asked.join('; ')}.`);
    const mode = m => Object.keys(S.scenario.sites).filter(id => S.scenario.sites[id] === m && APP.node(id));
    const hand = [
      ...mode('open').map(id => `${short(id)} is used`),
      ...mode('closed').map(id => `${short(id)} is not used`),
      ...(S.scenario.blocked.length ? [`${count(S.scenario.blocked.length, 'lane')} closed`] : []),
    ];
    if (hand.length) out.push(`Decided by hand: ${hand.join(', ')}.`);
    const paid = net().books;
    if (paid)
      out.push(
        `Checked against last year’s books: today’s network was set to cost what was paid, ${[
          paid.freight && `${money(paid.freight)} for freight to customers`,
          paid.warehouses && `${money(paid.warehouses)} for warehouses`,
        ]
          .filter(Boolean)
          .join(' and ')}.`,
      );
    const filled = net().assumed || [];
    if (filled.length) out.push(`Assumed, because the data did not say: ${filled.join('. ')}.`);
    const bound = net().facilities.filter(f => +f.existing && +f.lease > 0);
    if (r && bound.length)
      out.push(`Leases that still run: ${bound.map(f => `${short(f.id)} ${count(+f.lease, 'year')}`).join(', ')}.`);
    const events = S.scenario.events.filter(e => e.on);
    if (events.length)
      out.push(
        `Counted in: ${events.map(e => `${panels.eventName(e).replace(/^./, c => c.toLowerCase())}, ${panels.EVENTS[e.kind].read(e.size)}${MODEL.allYear(e) ? '' : `, ${CHARTS.MONTHS[e.from - 1]} to ${CHARTS.MONTHS[e.to - 1]}`}`).join('; ')}.`,
      );
    if (r)
      out.push(
        `Looking ahead: demand ${o.growth < 0 ? '' : '+'}${o.growth}% and prices ${o.inflation < 0 ? '' : '+'}${o.inflation}% a year, future money discounted at ${o.discount}%. A new warehouse runs after ${count(o.lead, 'month')}${o.overlap ? `, and for ${count(o.overlap, 'month')} old and new are paid side by side` : ''}. A full warehouse rents space next door at ${o.overflow}% more a unit.`,
        ...[APP.decision.goods(r)].filter(Boolean),
        `Freight distances are straight lines times 1.2, not road routes. Each network was priced at its lowest cost; the order of the moves is the best mix of the up to eight moves that matter most${o.pace < 90 ? `, at most ${o.pace} a year` : ''}.`,
      );
    else
      out.push(
        `Opening and closing costs are spread over ${G.years} years. Freight distances are straight lines times 1.2, not road routes.`,
      );
    out.push(
      p.sharing
        ? 'Which customers share a truck was worked out together with the network, by a search that does not prove that nothing cheaper exists.'
        : p.status === 'optimal'
          ? `With these inputs no other network is more than ${percent(Math.max(p.gap, 1e-4), 2)} cheaper: the plan was solved to a proven optimum.${G.service > 0 ? ' Safety stock enters that proof as an estimate, so nearby choices of warehouses were also tried at their exact cost.' : ''}`
          : `The search was stopped early: another network could be up to ${percent(p.gap, 1)} cheaper.`,
    );
    return out;
  }

  /* ---------------- the dialog ---------------- */
  // each part, and what still has to be worked out for it
  const get = (name, job, options) => {
    const a = APP.ask(name, job, options);
    return { busy: a.state === 'busy', result: a.state === 'done' ? a.result : null };
  };
  // with a today to compare with, the brief is about the recommended option
  let about = ''; // the network its outages and futures were asked for
  function parts() {
    const a = APP.decision.ask();
    const r = a.state === 'done' ? a.result : null;
    if (a.state === 'busy') return { decision: { busy: true }, knock: { busy: true }, futures: { busy: true } };
    if (!r || !r.rows) return plain();
    const p = APP.decision.best(r);
    const keep = MODEL.keep(p.plan);
    const again = about !== JSON.stringify(keep);
    about = JSON.stringify(keep);
    const networks = [{ name: p.id === 'stay' ? 'Today' : 'This plan', keep }];
    if (p.id !== 'stay') networks.push({ name: 'Today', keep: MODEL.keep(S.today), today: true });
    for (const x of r.rows)
      if (x.id === 'one' && x !== p) networks.push({ name: APP.decision.name(x), keep: MODEL.keep(x.plan) });
    return {
      decision: { result: r },
      knock: get('briefKnock', { kind: 'knock', plan: p.plan }, { again }),
      futures: get('briefFutures', { kind: 'futures', networks, options: {} }, { again }),
    };
  }
  function plain() {
    const list = {
      points: { busy: !S.points || S.stale, result: S.points },
      knock: { busy: !S.knock, result: S.knock },
      roadmap: get('roadmap', { kind: 'roadmap', options: { ...S.scenario.longTerm } }),
      sensitivity: get('sensitivity', { kind: 'sensitivity', options: {} }),
    };
    // the futures also test one site more and fewer, so they wait for those
    if (!list.points.busy) {
      const a = dashboard.runFutures();
      list.futures = { busy: a.state === 'busy', result: a.state === 'done' ? a.result : null };
    } else list.futures = { busy: true };
    return list;
  }
  function refresh() {
    if (!box.open || !ready()) return;
    const list = parts();
    if (APP.inplace.can()) list.inplace = { busy: APP.inplace.ask().state === 'busy' };
    const left = Object.values(list).filter(x => x.busy).length;
    const { length: all } = Object.values(list);
    pages = null;
    if (!left) {
      const { decision: r, ...rest } = Object.fromEntries(Object.entries(list).map(([k, x]) => [k, x.result]));
      const p = r ? APP.decision.best(r).plan : S.plan;
      told = {
        ...rest,
        decision: r && APP.decision.forBrief(r),
        name: net().name || 'My network',
        date: new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }),
        a4: !net().nodes.some(n => ['US', 'CA', 'MX'].includes(n.country)),
        unit: unit(),
        plan: p,
        today: S.today && S.today.lanes ? S.today : null,
        net: net(),
        basemap: BASEMAP,
        invest: dashboard.investment(S.plan),
        payback: dashboard.payback(S.plan),
        fastDays: goals().fastDays,
        longTerm: S.scenario.longTerm,
        basis: basis(r),
      };
      pages = BRIEF.pages(told);
    }
    box.innerHTML = `<div class="sheet-in"><header><div><h2 class="big">Decision brief</h2><p>${!pages ? 'Playing the options through the years and 200 futures…' : pages.length > 2 ? 'The first page to decide on, the others to back it up.' : 'Two pages to send or print, made from the plan on screen.'}</p></div>
      <div class="actions">${pages && told.decision ? '<button class="btn" data-brief="slides">Save as slides</button>' : ''}<button class="btn primary" data-brief="save" ${pages ? '' : 'disabled'}>Save as PDF</button><button class="x" data-brief="close" aria-label="Close">×</button></div></header>
      ${pages ? `<div class="papers">${pages.map((p, i) => `<div class="paper" role="img" aria-label="Page ${i + 1} of the brief">${PAPER.svg(p)}</div>`).join('')}</div>` : `<div class="progress"><i style="width:${(100 * (all - left)) / all}%"></i></div>`}</div>`;
  }
  function open() {
    if (!ready()) return;
    if (!box.open) box.showModal();
    refresh();
  }
  box.addEventListener('click', e => {
    if (e.target === box) return box.close();
    const b = e.target.closest('[data-brief]');
    if (!b) return;
    if (b.dataset.brief === 'close') box.close();
    if (b.dataset.brief === 'slides' && pages) {
      const map = (page, ...at) => BRIEF.map(page, told, ...at);
      const file = SLIDES.file({ ...told, map });
      APP.data.save('network-decision.pptx', new Blob([file], { type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' })); // prettier-ignore
    }
    if (b.dataset.brief === 'save' && pages) {
      const file = PAPER.pdf(pages, `Network brief: ${net().name || 'My network'}`);
      APP.data.save('network-brief.pdf', new Blob([file], { type: 'application/pdf' }));
    }
  });
  for (const event of ['answer', 'curve', 'plan']) APP.on(event, () => !pages && refresh());
  box.addEventListener('close', () => (pages = null));

  /* ---------------- the menu ---------------- */
  const button = $('#saveResults');
  const menu = $('#exportMenu');
  const toggle = show => {
    menu.hidden = !show;
    button.setAttribute('aria-expanded', show);
  };
  button.addEventListener('click', () => toggle(menu.hidden && ready()));
  menu.addEventListener('click', e => {
    const b = e.target.closest('[data-export]');
    if (!b) return;
    toggle(false);
    if (b.dataset.export === 'brief') open();
    else if (b.dataset.export === 'present') APP.present.open();
    else if (b.dataset.export === 'letter') APP.letter.open();
    else if (b.dataset.export === 'case') APP.decision.excel();
    else if (b.dataset.export === 'quotes') APP.data.askForQuotes();
    else APP.data.exportPlan();
  });
  document.addEventListener('pointerdown', e => !e.target.closest('.export') && toggle(false));
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || menu.hidden) return;
    toggle(false);
    button.focus();
  });
  return { open, basis, madeUp };
})();
