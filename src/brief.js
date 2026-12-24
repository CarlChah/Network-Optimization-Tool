// The decision brief: two printed pages with what to do, why, when, what could go wrong and what else was looked at.
// It gets finished numbers and only lays them out, so the same pages serve the screen and the PDF.
const BRIEF = (() => {
  const { money, number, percent, short } = CHARTS;
  const INK = '#15181d';
  const SOFT = '#5d636d';
  const RULE = '#d5d9df';
  const BLUE = '#1f6fc9';
  const PALE = '#cfe1f6';
  const AMBER = '#b87503';
  const GOOD = '#1a7f4b';
  const BAD = '#c04f1b';
  const LEFT = 42;

  const names = (ids, most = 6) =>
    (ids.length > most ? [...ids.slice(0, most - 1).map(short), `${ids.length - most + 1} more`] : ids.map(short))
      .join(', ')
      .replace(/, ([^,]*)$/, ' and $1');
  const count = (n, one) => `${number(n)} ${one}${n === 1 ? '' : 's'}`;
  const capital = s => s[0].toUpperCase() + s.slice(1);
  const signed = v => money(v, true);

  // what changes against today, in words
  function moves(plan) {
    const of = test => Object.keys(plan.sites).filter(id => test(plan.sites[id]));
    const fresh = of(s => s.open && !s.existing);
    return [
      ['open', fresh.filter(id => plan.sites[id].way !== 'contract')],
      ['rent space in', fresh.filter(id => plan.sites[id].way === 'contract')],
      ['automate', of(s => s.open && s.existing && s.way === 'automated')],
      ['extend', of(s => s.open && s.existing && s.way !== 'automated' && s.size !== 'as listed')],
      ['close', of(s => !s.open && s.existing && !s.offline)],
    ].filter(([, ids]) => ids.length);
  }

  function pages(d) {
    const { plan, today } = d;
    const [W, H] = d.a4 ? [595, 842] : [612, 792];
    const wide = W - 2 * LEFT;
    const right = W - LEFT;
    const list = [];
    let p;
    let y;
    const newPage = () => {
      p = PAPER.page(W, H);
      list.push(p);
      p.text(LEFT, 40, 'NETWORK BRIEF', { size: 7.5, heavy: true, color: SOFT });
      p.text(right, 40, `${d.name}, ${d.date}`, { size: 7.5, color: SOFT, align: 'right' });
      p.text(right, H - 26, `Page ${list.length} of 2`, { size: 7.5, color: SOFT, align: 'right' });
      p.text(
        LEFT,
        H - 26,
        `Costs are per year in US dollars unless stated. ${capital(d.unit)} are the unit of demand.`,
        {
          size: 7.5,
          color: SOFT,
        },
      );
      y = 66;
    };
    const heading = (x, at, s) => p.text(x, at, s, { size: 10.5, heavy: true });

    /* ---- the first page: the decision ---- */
    newPage();
    const act = moves(plan);
    const title = act.length
      ? capital(act.map(([what, ids]) => `${what} ${names(ids)}`).join(', ').replace(/, (close|extend|automate|rent space in) (?!.*, (?:close|extend|automate|rent space in) )/, ', and $1 ')) // prettier-ignore
      : `Keep the ${count(plan.open.length, 'site')} running today`;
    y = p.lines(LEFT, y + 4, wide, [[title, true]], { size: 17, gap: 1.22 });
    const saving = today ? today.cost - plan.cost : 0;
    const worth = !today
      ? `The network costs ${money(plan.cost)} a year with ${count(plan.open.length, 'site')}.`
      : saving > 0
        ? `That saves ${money(saving)} a year against today, ${percent(saving / today.cost, 1)} of the cost.`
        : `That costs ${money(-saving)} a year more than today, because of the goals set for it.`;
    const once = d.invest
      ? ` It takes ${money(d.invest)} once${d.payback ? ` and pays back in ${d.payback}` : ''}.`
      : ' It needs no investment.';
    const reach =
      today && Math.abs(today.fast - plan.fast) > 0.005
        ? ` ${percent(plan.fast)} of demand arrives within ${d.fastDays} days, against ${percent(today.fast)} today.`
        : ` ${percent(plan.fast)} of demand arrives within ${d.fastDays} days.`;
    const short0 =
      today && today.unmet > 1 && !(plan.unmet > 1)
        ? ` Today’s network cannot deliver ${percent(today.unmet / today.demand)} of it.`
        : plan.unmet > 1
          ? ` ${percent(plan.unmet / plan.demand, 1)} of demand is still not delivered.`
          : '';
    y = p.lines(LEFT, y + 1, wide, [[worth, true], once + reach + short0], { size: 10.5, color: '#2c3138' }) + 2;

    // map on the left, today against the plan on the right
    const [mapW, mapH] = [Math.round(wide * 0.6), 214];
    map(p, d, LEFT, y, mapW, mapH);
    const tx = LEFT + mapW + 18;
    const col = (right - tx) / 100;
    const at = [tx + col * 74, right];
    let ty = y + 8;
    if (today) p.text(at[0], ty, 'Today', { size: 8, color: SOFT, align: 'right' });
    p.text(at[1], ty, 'Plan', { size: 8, color: SOFT, align: 'right' });
    const facts = [
      ['Cost a year', v => money(v.cost)],
      ['Cost per unit', v => '$' + number(v.cost / Math.max(1, v.served), 2)],
      ['Sites running', v => number(v.open.length)],
      [`Within ${d.fastDays} days`, v => percent(v.fast)],
      ['Days to customers', v => number(v.days, 1)],
      ['Demand delivered', v => percent(v.demand ? v.served / v.demand : 1, v.unmet > 1 ? 1 : 0)],
      ['Capacity used', v => percent(total(v.open, id => v.sites[id].load) / Math.max(1, total(v.open, id => v.sites[id].capacity)))], // prettier-ignore
      ['Largest site carries', v => percent(v.topShare)],
      ['Freight CO2, tonnes', v => number(v.co2)],
    ];
    for (const [label, of] of facts) {
      ty += 6;
      p.line(tx, ty, right, ty);
      ty += 14.5;
      p.text(tx, ty, label, { size: 9 });
      if (today) p.text(at[0], ty, of(today), { size: 9, color: SOFT, align: 'right' });
      p.text(at[1], ty, of(plan), { size: 9, heavy: true, align: 'right' });
    }
    y += mapH + 36;

    // where the money changes
    const rows = (today ? plan.terms : [])
      .map(t => [t.label, t.cost - (today.terms.find(x => x.label === t.label) || { cost: 0 }).cost, t.cost])
      .filter(r => Math.abs(r[1]) > Math.max(500, plan.cost * 2e-4))
      .sort((a, b) => a[1] - b[1])
      .slice(0, 9);
    if (rows.length) {
      heading(LEFT, y, saving > 0 ? 'Where the saving comes from' : 'What changes in the cost');
      p.text(right, y, 'change a year, and the cost under the plan', { size: 8, color: SOFT, align: 'right' });
      y += 9;
      const most = Math.max(...rows.map(r => Math.abs(r[1])));
      const low = Math.max(0, ...rows.map(r => -r[1]));
      const x0 = LEFT + 128;
      const room = right - 100 - x0;
      const span = low + Math.max(0, ...rows.map(r => r[1]));
      const zero = x0 + (room * low) / span;
      for (const [label, change, cost] of rows) {
        const w = Math.max(0.8, (room * Math.abs(change)) / span);
        p.text(LEFT, y + 9, label, { size: 9 });
        p.rect(change < 0 ? zero - w : zero, y + 2, w, 8.5, change < 0 ? GOOD : BAD);
        p.text(right - 52, y + 9, signed(change), { size: 9, heavy: Math.abs(change) > most / 3, align: 'right' });
        p.text(right, y + 9, money(cost), { size: 9, color: SOFT, align: 'right' });
        y += 13.5;
      }
      p.line(zero, y - rows.length * 13.5, zero, y, SOFT, 0.6);
      p.line(LEFT, y + 1, right, y + 1);
      p.text(LEFT, y + 12, 'In total', { size: 9, heavy: true });
      p.text(right - 52, y + 12, signed(-saving), { size: 9, heavy: true, align: 'right' });
      p.text(right, y + 12, money(plan.cost), { size: 9, heavy: true, align: 'right' });
      y += 32;
    }

    // the years
    const r = d.roadmap;
    if (r) {
      const o = d.longTerm;
      heading(LEFT, y, 'What to do, and when');
      p.text(right, y, `with demand ${o.growth < 0 ? 'falling' : 'growing'} ${Math.abs(o.growth)}% and prices ${o.inflation}% a year${o.pace < 90 ? `, at most ${count(o.pace, 'move')} a year` : ''}`, { size: 8, color: SOFT, align: 'right' }); // prettier-ignore
      const xs = [LEFT, LEFT + 40, right - 142, right - 72, right];
      y += 15;
      for (const [i, s] of [
        [0, 'Year'],
        [1, 'Moves'],
        [2, 'Investment'],
        [3, 'Cost to run'],
        [4, 'How full'],
      ])
        // prettier-ignore
        p.text(xs[i], y, s, { size: 8, color: SOFT, align: i > 1 ? 'right' : 'left' });
      const doing = { open: 'open', rent: 'rent space in', build: 'own instead of rent in', automate: 'automate', extend: 'extend', close: 'close' }; // prettier-ignore
      const room = Math.floor((H - 62 - y) / 19);
      const steps = r.steps.slice(0, Math.max(3, room));
      for (const s of steps) {
        const parts = Object.entries(doing)
          .map(([k, verb]) => [verb, s.moves.filter(m => m[0] === k).map(m => m[1])])
          .filter(m => m[1].length)
          .map(([verb, ids]) => `${verb} ${names(ids)}`);
        y += 5;
        p.line(LEFT, y, right, y);
        y += 13;
        p.text(xs[0], y, String(s.year), { size: 9, heavy: true });
        p.text(xs[1], y, parts.length ? capital(parts.join(', ')) : 'No moves', { size: 9, color: parts.length ? INK : SOFT }); // prettier-ignore
        p.text(xs[2], y, s.cost ? money(s.cost) : '–', { size: 9, align: 'right' });
        p.text(xs[3], y, money(s.run), { size: 9, align: 'right' });
        p.text(xs[4], y, percent(s.used), { size: 9, align: 'right' });
      }
      if (r.stay && r.stay.total > r.total && H - 40 - y > 24)
        p.lines(LEFT, y + 18, wide, `Over ${o.years} years this is worth ${money(r.stay.total - r.total)} in today’s money against keeping today’s sites${r.stay.over[o.years - 1] > 0.002 ? `, which would need rented space for ${percent(r.stay.over[o.years - 1])} of the volume by year ${o.years}` : ''}.`, { size: 9 }); // prettier-ignore
    }

    /* ---- the second page: how sure ---- */
    newPage();
    const half = (wide - 26) / 2;
    const mid = LEFT + half + 26;
    if (d.futures && d.futures.length) {
      const rows = d.futures.slice(0, 5);
      const [mine] = rows;
      const old = rows.find(x => x.name === 'Today');
      heading(LEFT, y, 'Will it hold up?');
      y = p.lines(LEFT, y + 16, wide, [
        `In ${number(mine.costs.length)} random futures, with other demand, freight prices and outages, the plan costs between ${money(mine.low)} and ${money(mine.high)} in 9 out of 10. `,
        old ? [`It is cheaper than today’s network in ${percent(mine.costs.filter((c, i) => c < old.costs[i]).length / mine.costs.length)} of them`, true] : '', // prettier-ignore
        old ? `, and ${mine.misses ? `misses orders in ${percent(mine.misses)}` : 'never misses orders'}${old.misses ? ` where today’s network does in ${percent(old.misses)}` : ''}.` : '', // prettier-ignore
      ].filter(s => s.length)); // prettier-ignore
      const [lo, hi] = [Math.min(...rows.map(x => x.low)), Math.max(...rows.map(x => x.high))];
      const pad = (hi - lo) * 0.05 || 1;
      const [x0, x1] = [LEFT + 118, right - 8];
      const x = v => x0 + ((x1 - x0) * (v - lo + pad)) / (hi - lo + 2 * pad);
      y += 2;
      for (const [i, row] of rows.entries()) {
        p.text(LEFT, y + 9, clipped(row.name, 112, 9), { size: 9, heavy: !i });
        p.line(x(row.low), y + 6, x(row.high), y + 6, i ? '#9fb4cc' : BLUE, i ? 3 : 4.5);
        p.circle(x(row.median), y + 6, 3.4, { fill: '#ffffff', stroke: i ? '#7d95b0' : BLUE, w: 1.6 });
        y += 17;
      }
      p.text(x(lo), y + 6, money(lo), { size: 8, color: SOFT, align: 'left' });
      p.text(x(hi), y + 6, money(hi), { size: 8, color: SOFT, align: 'right' });
      p.text((x(lo) + x(hi)) / 2, y + 6, 'cost a year: 9 in 10 futures, and the middle one', { size: 8, color: SOFT, align: 'center' }); // prettier-ignore
      y += 32;
    }
    const top = y;
    let left = y;
    if (d.knock && d.knock.rows.length) {
      heading(LEFT, left, 'If one of them goes down');
      left += 15;
      p.text(LEFT + half - 74, left, 'a week costs', { size: 8, color: SOFT, align: 'right' });
      p.text(LEFT + half, left, 'cannot be served', { size: 8, color: SOFT, align: 'right' });
      for (const row of d.knock.rows.slice(0, 6)) {
        left += 5;
        p.line(LEFT, left, LEFT + half, left);
        left += 13;
        p.text(LEFT, left, clipped(short(row.id), half - 140, 9), { size: 9 });
        p.text(LEFT + half - 74, left, money(row.week), { size: 9, align: 'right' });
        p.text(LEFT + half, left, row.lost > 0.005 ? percent(row.lost) : 'nothing', { size: 9, color: row.lost > 0.005 ? BAD : SOFT, align: 'right' }); // prettier-ignore
      }
    }
    let other = top;
    if (d.points && d.points.length) {
      const fine = d.points.filter(x => !x.unmet);
      const rows = fine.length ? fine : d.points;
      const best = Math.min(...rows.map(x => x.cost));
      const here = rows.findIndex(x => x.n === plan.open.length);
      const from = Math.max(0, Math.min(rows.length - 6, here - 2));
      heading(mid, other, 'What else was looked at');
      other += 15;
      p.text(mid, other, 'sites', { size: 8, color: SOFT });
      p.text(mid + half - 74, other, 'cost a year', { size: 8, color: SOFT, align: 'right' });
      p.text(mid + half, other, 'above the lowest', { size: 8, color: SOFT, align: 'right' });
      for (const row of rows.slice(from, from + 6)) {
        const mine = row.n === plan.open.length;
        other += 5;
        p.line(mid, other, mid + half, other);
        other += 13;
        p.text(mid, other, `${row.n}${mine ? ', this plan' : ''}`, { size: 9, heavy: mine });
        p.text(mid + half - 74, other, money(row.cost), { size: 9, heavy: mine, align: 'right' });
        p.text(mid + half, other, row.cost > best + 1 ? signed(row.cost - best) : 'lowest', { size: 9, heavy: mine, align: 'right' }); // prettier-ignore
      }
    }
    y = Math.max(left, other) + 30;

    const s = d.sensitivity;
    if (s && s.rows.length) {
      const rows = s.rows.slice(0, 6);
      const turns = s.rows.filter(x => Math.max(x.low.stick, x.high.stick) > s.base * 1e-3);
      heading(LEFT, y, 'What could change the answer?');
      y = p.lines(LEFT, y + 16, wide, [
        [turns.length ? `The choice of sites depends most on ${turns.slice(0, 3).map(x => x.label.toLowerCase()).join(', ').replace(/, ([^,]*)$/, ' and $1')}. ` : 'The choice of sites is safe. ', true], // prettier-ignore
        turns.length
          ? `Keeping this plan would cost up to ${money(Math.max(...turns.flatMap(x => [x.low.stick, x.high.stick])))} a year if ${turns.length === 1 ? 'that turns' : 'those turn'} out ${s.by}% different.`
          : `With any of these assumptions ${s.by}% lower or higher, keeping it stays within 0.1% of the best.`,
      ]);
      const most = Math.max(1, ...rows.map(x => x.swing));
      const x0 = LEFT + 128;
      const zero = (x0 + right) / 2;
      const reach = (right - x0) / 2 - 46;
      for (const row of rows) {
        p.text(LEFT, y + 9, row.label, { size: 9 });
        for (const [v, color] of [
          [row.low.cost, PALE],
          [row.high.cost, BLUE],
        ]) {
          // prettier-ignore
          const w = (reach * Math.abs(v)) / most;
          p.rect(v < 0 ? zero - w : zero, y + 2, Math.max(0.6, w), 8.5, color);
          p.text(v < 0 ? zero - w - 4 : zero + w + 4, y + 9, signed(v), { size: 8, color: SOFT, align: v < 0 ? 'right' : 'left' }); // prettier-ignore
        }
        y += 14;
      }
      p.line(zero, y - rows.length * 14, zero, y, SOFT, 0.6);
      p.rect(x0, y + 5, 8, 6, PALE);
      const w = p.text(x0 + 11, y + 11, `${s.by}% lower`, { size: 8, color: SOFT });
      p.rect(x0 + 24 + w, y + 5, 8, 6, BLUE);
      p.text(x0 + 35 + w, y + 11, `${s.by}% higher`, { size: 8, color: SOFT });
      p.text(right, y + 11, 'change in cost a year', { size: 8, color: SOFT, align: 'right' });
      y += 34;
    }

    heading(LEFT, y, 'What this rests on');
    y += 16;
    for (const line of d.basis) {
      if (y > H - 48) break;
      p.circle(LEFT + 2, y - 3, 1.3, { fill: SOFT });
      y = p.lines(LEFT + 10, y, wide - 10, line, { size: 9, color: '#2c3138', gap: 1.3 }) + 2;
    }
    return list;
  }
  const total = (list, f) => list.reduce((t, x) => t + f(x), 0);
  function clipped(s, room, size) {
    if (PAPER.width(s, size) <= room) return s;
    while (s && PAPER.width(s + '…', size) > room) s = s.slice(0, -1);
    return s.trimEnd() + '…';
  }

  // the plan on a light map
  function map(p, d, x0, y0, w, h) {
    const { nodes } = d.net;
    const { plan } = d;
    const used = nodes.filter(n => plan.customers[n.id] || plan.sites[n.id] || plan.sources[n.id]);
    const view = NetworkMap.viewOf(used.length ? used : nodes, w, h, [26, 16, 16]);
    const X = lon => x0 + w / 2 + (lon - view.lon) * view.scale;
    const Y = m => y0 + h / 2 - (m - view.y) * view.scale;
    const at = Object.fromEntries(nodes.map(n => [n.id, [X(n.lon), Y(NetworkMap.mercator(n.lat))]]));
    const { land, states } = NetworkMap.outlines(d.basemap);
    // only the outlines that touch the picture, without the points too close together to see
    const trace = (ring, close) => {
      let [a, b, c, e] = [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < ring.length; i += 2) {
        a = Math.min(a, ring[i]);
        b = Math.max(b, ring[i]);
        c = Math.min(c, ring[i + 1]);
        e = Math.max(e, ring[i + 1]);
      }
      if (X(b) < x0 || X(a) > x0 + w || Y(c) < y0 || Y(e) > y0 + h) return [];
      const out = [];
      let last = null;
      for (let i = 0; i < ring.length; i += 2) {
        const q = [X(ring[i]), Y(ring[i + 1])];
        if (last && Math.hypot(q[0] - last[0], q[1] - last[1]) < 0.7 && i < ring.length - 2) continue;
        out.push([last ? 'L' : 'M', ...q]);
        last = q;
      }
      return out.length > 2 ? [...out, ...(close ? [['Z']] : [])] : [];
    };
    p.clip(x0, y0, w, h, () => {
      p.rect(x0, y0, w, h, '#e9eef4');
      p.path(land.flatMap(r => trace(r, true)), { fill: '#fbfbfa', stroke: '#bcc4ce', w: 0.5, even: true }); // prettier-ignore
      if (view.scale >= 5)
        p.path(
          states.flatMap(r => trace(r)),
          { stroke: '#dde2e8', w: 0.4 },
        );
      const flows = {};
      for (const l of plan.lanes) (flows[l.from + '|' + l.to] ||= { ...l, qty: 0 }).qty += l.qty;
      const lanes = Object.values(flows).sort((a, b) => a.qty - b.qty);
      const most = kind => Math.max(...lanes.filter(l => (l.kind === 'in') === kind).map(l => l.qty), 1);
      const [ins, outs] = [most(true), most(false)];
      for (const l of lanes) {
        const [a, b] = [at[l.from], at[l.to]];
        if (!a || !b) continue;
        const c = NetworkMap.bow(...a, ...b);
        const third = (u, v) => [u[0] + (2 / 3) * (v[0] - u[0]), u[1] + (2 / 3) * (v[1] - u[1])];
        const into = l.kind === 'in';
        p.path(
          [
            ['M', ...a],
            ['C', ...third(a, c), ...third(b, c), ...b],
          ],
          {
            stroke: into ? '#dfb166' : l.kind === 'direct' ? '#7fc7ab' : '#8fb9e6',
            w: 0.5 + 2.2 * Math.sqrt(l.qty / (into ? ins : outs)) * (into ? 1 : 0.7),
          },
        );
      }
      for (const n of nodes.filter(n => n.type === 'C')) p.circle(...at[n.id], 1.5, { fill: '#4b525c' });
      const boxes = [];
      const label = (n, heavy, color) => {
        const s = short(n.id);
        const [cx, cy] = at[n.id];
        const long = PAPER.width(s, 7.5, heavy);
        for (const [lx, ly] of [
          [cx + 7, cy + 2.6],
          [cx - 7 - long, cy + 2.6],
          [cx - long / 2, cy - 7],
          [cx - long / 2, cy + 13],
        ]) {
          // prettier-ignore
          const box = [lx - 1, ly - 7, lx + long + 1, ly + 2];
          if (box[0] < x0 + 2 || box[2] > x0 + w - 2 || box[1] < y0 + 2 || box[3] > y0 + h - 2) continue;
          if (boxes.some(b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1])) continue;
          boxes.push(box);
          p.text(lx, ly, s, { size: 7.5, heavy, color });
          return;
        }
      };
      const spot = id => {
        const [cx, cy] = at[id];
        boxes.push([cx - 5, cy - 5, cx + 5, cy + 5]);
      };
      const shown = nodes.filter(n => n.type === 'S' && plan.sources[n.id] && plan.sources[n.id].units > 1);
      const sites = nodes.filter(n => n.type === 'W' && plan.sites[n.id]);
      const open = sites.filter(n => plan.sites[n.id].open);
      const closing = sites.filter(n => !plan.sites[n.id].open && plan.sites[n.id].existing);
      for (const n of [...shown, ...open, ...closing]) spot(n.id);
      for (const n of shown) {
        const [cx, cy] = at[n.id];
        p.path([['M', cx, cy - 4.5], ['L', cx + 4.5, cy + 3.6], ['L', cx - 4.5, cy + 3.6], ['Z']], { fill: AMBER });
      }
      const house = ([cx, cy], r, look) =>
        p.path([['M', cx, cy - r], ['L', cx + r, cy - r * 0.28], ['L', cx + r, cy + r * 0.8], ['L', cx - r, cy + r * 0.8], ['L', cx - r, cy - r * 0.28], ['Z']], look); // prettier-ignore
      for (const n of closing) house(at[n.id], 4.6, { fill: '#ffffff', stroke: BAD, w: 1.1 });
      for (const n of open)
        house(at[n.id], 5.4, plan.sites[n.id].way === 'contract' ? { fill: '#ffffff', stroke: BLUE, w: 1.3 } : { fill: BLUE, stroke: '#ffffff', w: 0.8 }); // prettier-ignore
      for (const n of open) label(n, true, INK);
      for (const n of closing) label(n, false, BAD);
      for (const n of shown) label(n, false, '#7a5210');
    });
    const key = [
      ['Runs', BLUE],
      ...(closingOf(plan).length ? [['Closes', BAD]] : []),
      ['Source', AMBER],
      ['Customer', '#4b525c'],
    ];
    let kx = x0;
    for (const [s, color] of key) {
      p.circle(kx + 3, y0 + h + 8.5, 2.4, { fill: color });
      kx += 9 + p.text(kx + 8, y0 + h + 11, s, { size: 7.5, color: SOFT }) + 10;
    }
  }
  const closingOf = plan => Object.values(plan.sites).filter(s => !s.open && s.existing && !s.offline);

  return { pages, moves, names };
})();
if (typeof module !== 'undefined') module.exports = BRIEF;
