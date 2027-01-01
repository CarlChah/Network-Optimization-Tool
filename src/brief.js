// The decision brief: printed pages with what to do, what it is worth, how to do it and what could go wrong.
// It gets finished numbers and only lays them out, so the same pages serve the screen and the PDF.
const BRIEF = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const { money, price, number, percent, listed } = CHARTS;
  const short = id => NetworkMap.short(id);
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
    listed(
      ids.length > most ? [...ids.slice(0, most - 1).map(short), `${ids.length - most + 1} more`] : ids.map(short),
    );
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
      ['extend', of(s => s.open && s.existing && s.way === 'own' && s.size !== 'as listed')],
      ['hand to a provider', of(s => s.open && s.existing && s.way === 'contract')],
      ['close', of(s => !s.open && s.existing && !s.offline)],
    ].filter(([, ids]) => ids.length);
  }

  // With d.decision, the first page is the one to decide on, the second says how to do it and the third how sure it is.
  // Without it (nothing runs today, so there is nothing to compare with) two pages describe the plan.
  function pages(d) {
    const { plan, today, decision: D } = d;
    const [W, H] = d.a4 ? [595, 842] : [612, 792];
    const wide = W - 2 * LEFT;
    const right = W - LEFT;
    const half = (wide - 26) / 2;
    const mid = LEFT + half + 26;
    const list = [];
    let p;
    let y;
    const small = (x, at, s, align = 'left') => p.text(x, at, s, { size: 8, color: SOFT, align });
    const newPage = () => {
      p = PAPER.page(W, H);
      list.push(p);
      p.text(LEFT, 40, 'NETWORK BRIEF', { size: 7.5, heavy: true, color: SOFT });
      p.text(right, 40, `${d.name}, ${d.date}`, { size: 7.5, color: SOFT, align: 'right' });
      y = 66;
    };
    const footers = () =>
      list.forEach((page, i) => {
        const look = { size: 7.5, color: SOFT };
        page.text(right, H - 26, `Page ${i + 1} of ${list.length}`, { ...look, align: 'right' });
        page.text(
          LEFT,
          H - 26,
          `Costs are per year in ${MONEY_.name()} unless stated. ${capital(d.unit)} are the unit of demand.`,
          look,
        );
      });
    // a part that would run off the page starts a new one
    const fits = h => y + h > H - 48 && newPage();
    const heading = (x, at, s) => p.text(x, at, s, { size: 10.5, heavy: true });
    // a table: columns are [title, x, align], rows are lists of [text, look] or plain text
    function table(at, columns, rows, { from = LEFT, to = right, gap = 18 } = {}) {
      for (const [title, x, align] of columns) small(x, at, title, align);
      for (const { cells, strong } of rows) {
        at += gap * 0.28;
        if (strong) p.rect(from - 4, at, to - from + 8, gap, '#eaf2fb');
        p.line(from, at, to, at);
        at += gap * 0.72;
        cells.forEach((cell, i) => {
          const [text, look] = Array.isArray(cell) ? cell : [cell, {}];
          p.text(columns[i][1], at, text, { size: 9, heavy: strong, align: columns[i][2], ...look });
        });
      }
      return at;
    }

    /* ---- the parts of the first page ---- */
    const saving = today ? today.cost - plan.cost : 0;
    const title = s => (y = p.lines(LEFT, y + 4, wide, [[s, true]], { size: 17, gap: 1.22 }));
    function inWords() {
      const act = moves(plan);
      title(
        act.length
          ? capital(act.map(([what, ids]) => `${what} ${names(ids)}`).join(', ').replace(/, (close|extend|automate|rent space in) (?!.*, (?:close|extend|automate|rent space in) )/, ', and $1 ')) // prettier-ignore
          : `Keep the ${count(plan.open.length, 'warehouse')} running today`,
      );
      const worth = !today
        ? `The network costs ${money(plan.cost)} a year with ${count(plan.open.length, 'warehouse')}.`
        : saving > 0
          ? `That saves ${money(saving)} a year against today, ${percent(saving / today.cost, 1)} of the cost.`
          : `That costs ${money(-saving)} a year more than today, because of the goals set for it.`;
      const once = d.invest
        ? ` It takes ${money(d.invest)} once${d.payback ? ` and pays back in ${d.payback}` : ''}.`
        : ' It needs no investment.';
      const reach =
        today && Math.abs(today.fast - plan.fast) > 0.005
          ? ` ${percent(plan.fast)} of demand arrives within ${count(+d.fastDays, 'day')}, against ${percent(today.fast)} today.`
          : ` ${percent(plan.fast)} of demand arrives within ${count(+d.fastDays, 'day')}.`;
      const short0 =
        today && today.unmet > 1 && !(plan.unmet > 1)
          ? ` Today’s network cannot deliver ${percent(today.unmet / today.demand)} of it.`
          : plan.unmet > 1
            ? ` ${percent(plan.unmet / plan.demand, 1)} of demand is still not delivered.`
            : '';
      y = p.lines(LEFT, y + 1, wide, [[worth, true], once + reach + short0], { size: 10.5, color: '#2c3138' }) + 2;
    }
    // the four numbers the decision hangs on
    function figures() {
      if (!D.figures.length) return (y += 6);
      const w = wide / D.figures.length;
      y += 6;
      p.line(LEFT, y, right, y);
      D.figures.forEach(([value, label], i) => {
        p.text(LEFT + i * w, y + 24, value, { size: 17, heavy: true });
        small(LEFT + i * w, y + 37, label);
      });
      y += 46;
      p.line(LEFT, y, right, y);
      y += 14;
    }
    // map on the left, today against the plan on the right
    function mapAndFacts(mapH) {
      const mapW = Math.round(wide * 0.6);
      map(p, d, LEFT, y, mapW, mapH);
      const tx = LEFT + mapW + 18;
      const at = [tx + (right - tx) * 0.74, right];
      const facts = [
        ['Cost a year', v => money(v.cost)],
        ['Cost per unit', v => price(v.cost / Math.max(1, v.served), 2)],
        ['Warehouses running', v => number(v.open.length)],
        [`Within ${count(+d.fastDays, 'day')}`, v => percent(v.fast)],
        ['Days to customers', v => number(v.days, 1)],
        ['Demand delivered', v => percent(v.demand ? v.served / v.demand : 1, v.unmet > 1 ? 1 : 0)],
        ['Capacity used', v => percent(total(v.open, id => v.sites[id].load) / Math.max(1, total(v.open, id => v.sites[id].capacity)))], // prettier-ignore
        ['Largest warehouse carries', v => percent(v.topShare)],
        ['Freight CO2, tonnes', v => number(v.co2)],
      ];
      const step = (mapH - 29.5) / facts.length;
      let ty = y + 8;
      if (today) small(at[0], ty, 'Today', 'right');
      small(at[1], ty, 'Plan', 'right');
      for (const [label, of] of facts) {
        ty += step * 0.3;
        p.line(tx, ty, right, ty);
        ty += step * 0.7;
        p.text(tx, ty, label, { size: 9 });
        if (today) p.text(at[0], ty, of(today), { size: 9, color: SOFT, align: 'right' });
        p.text(at[1], ty, of(plan), { size: 9, heavy: true, align: 'right' });
      }
      y += mapH + 36;
    }
    function options() {
      heading(LEFT, y, 'The options');
      y =
        table(
          y + 15,
          [
            ['against changing nothing', LEFT],
            ['one-off', right - 290, 'right'],
            ['pays back', right - 214, 'right'],
            [`worth over ${D.years} years`, right - 128, 'right'],
            [`cost in year ${D.years}`, right - 54, 'right'],
            ['on time', right, 'right'],
          ],
          D.options.map(o => ({
            strong: o.mine,
            cells: [
              clipped(o.name + (o.note ? `, ${o.note}` : ''), wide - 336, 9),
              o.invest,
              o.pays,
              o.value,
              o.cost,
              o.fast,
            ],
          })),
          { gap: 17 },
        ) + 26;
      if (D.hint) y = p.lines(LEFT, y - 9, wide, D.hint, { size: 9, color: SOFT }) + 14;
    }
    // money in and out of every option, added up month by month
    function cash(h) {
      heading(LEFT, y, 'Money in and out against changing nothing, added up');
      y += 10;
      const lines = [...D.cash].sort((a, b) => (a.mine ? 1 : 0) - (b.mine ? 1 : 0));
      const all = lines.flatMap(l => l.values);
      const [low, high] = [Math.min(0, ...all), Math.max(1, ...all)];
      const months = lines[0].values.length - 1;
      const [x0, x1] = [LEFT + 40, right - 118];
      const X = m => x0 + ((x1 - x0) * m) / months;
      const Y = v => y + 6 + ((h - 20) * (high - v)) / (high - low);
      const edge = (high - low) * 0.06;
      for (const v of [high, low].filter(v => Math.abs(v) > edge)) {
        p.line(x0, Y(v), x1, Y(v), RULE, 0.5);
        small(x0 - 6, Y(v) + 3, money(v), 'right');
      }
      p.line(x0, Y(0), x1, Y(0), SOFT, 0.7);
      small(x0 - 6, Y(0) + 3, money(0), 'right');
      for (let i = 0; i < months / 12; i++) small(X(i * 12 + 6), y + h, `year ${i + 1}`, 'center');
      for (const l of lines)
        p.path(
          l.values.map((v, m) => [m ? 'L' : 'M', X(m), Y(v)]),
          { stroke: l.mine ? BLUE : '#a9b3bf', w: l.mine ? 2 : 1.1 },
        );
      const mine = lines[lines.length - 1];
      if (mine.back) {
        p.circle(X(mine.back), Y(0), 3.4, { fill: '#ffffff', stroke: BLUE, w: 1.6 });
        p.text(X(mine.back) + 6, Y(0) + 11, `back after ${count(mine.back, 'month')}`, { size: 8, heavy: true });
      }
      const ends = lines.map(l => ({ l, at: Y(l.values[months]) })).sort((a, b) => a.at - b.at);
      for (let i = 1; i < ends.length; i++) ends[i].at = Math.max(ends[i].at, ends[i - 1].at + 11);
      const over = Math.max(0, ends[ends.length - 1].at - (y + h - 8));
      for (const { l, at } of ends)
        p.text(x1 + 6, at - over + 3, clipped(l.name, 110, 8), { size: 8, heavy: l.mine, color: l.mine ? INK : SOFT });
      y += h + 18;
    }

    /* ---- how to do it ---- */
    function agenda() {
      heading(LEFT, y, 'What to do, and when');
      y += 6;
      for (const [when, what, more] of D.agenda) {
        fits(30);
        p.line(LEFT, y, right, y);
        p.text(LEFT, y + 13, when, { size: 9, color: SOFT });
        y = p.lines(LEFT + 92, y + 13, wide - 92, [[what + '  ', true], more], { size: 9, gap: 1.3 }) - 5.5;
      }
      y += 26;
    }
    function limits() {
      if (!D.limits.length) return;
      fits(20 + 15 * D.limits.length);
      heading(LEFT, y, 'What a new warehouse may cost to run');
      small(right, y, 'above the last number another choice is better', 'right');
      const most = Math.max(...D.limits.map(l => l.most));
      const x0 = LEFT + 128;
      const room = right - 118 - x0;
      y += 8;
      for (const l of D.limits) {
        p.text(LEFT, y + 9, clipped(short(l.id), 120, 9), { size: 9 });
        p.rect(x0, y + 2, (room * l.most) / most, 8.5, PALE);
        p.rect(x0, y + 2, (room * l.cost) / most, 8.5, BLUE);
        p.text(right - 52, y + 9, `${money(l.cost)} planned`, { size: 9, align: 'right' });
        p.text(right, y + 9, money(l.most), { size: 9, heavy: true, align: 'right' });
        y += 15;
      }
      y += 20;
    }
    // where the money changes
    function change() {
      const rows = (today ? plan.terms : [])
        .map(t => [t.label, t.cost - (today.terms.find(x => x.label === t.label) || { cost: 0 }).cost, t.cost])
        .filter(r => Math.abs(r[1]) > Math.max(500, plan.cost * 2e-4))
        .sort((a, b) => a[1] - b[1])
        .slice(0, 9);
      if (!rows.length) return;
      fits(24 + 13.5 * rows.length);
      heading(LEFT, y, saving > 0 ? 'Where the saving comes from' : 'What changes in the cost');
      small(right, y, `change a year${D ? ' once all moves are made' : ''}, and the cost under the plan`, 'right');
      y += 9;
      const most = Math.max(...rows.map(r => Math.abs(r[1])));
      const low = Math.max(0, ...rows.map(r => -r[1]));
      const x0 = LEFT + 128;
      const room = right - 100 - x0;
      const span = low + Math.max(0, ...rows.map(r => r[1]));
      const zero = x0 + (room * low) / span;
      for (const [label, by, cost] of rows) {
        const w = Math.max(0.8, (room * Math.abs(by)) / span);
        p.text(LEFT, y + 9, label, { size: 9 });
        p.rect(by < 0 ? zero - w : zero, y + 2, w, 8.5, by < 0 ? GOOD : BAD);
        p.text(right - 52, y + 9, signed(by), { size: 9, heavy: Math.abs(by) > most / 3, align: 'right' });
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
    // the years: a row is { year, moves, cost (one-off), run, last: the last column }
    const doing = { open: 'open', rent: 'rent space in', build: 'own instead of rent in', automate: 'automate', extend: 'extend', hand: 'hand to a provider', close: 'close' }; // prettier-ignore
    function years(name, note, last, rows) {
      heading(LEFT, y, name);
      small(right, y, note, 'right');
      y = table(
        y + 15,
        [
          ['Year', LEFT],
          ['Moves', LEFT + 40],
          ['Investment', right - 142, 'right'],
          ['Cost to run', right - 72, 'right'],
          [last, right, 'right'],
        ],
        rows.map(s => {
          const parts = Object.entries(doing)
            .map(([k, verb]) => [verb, s.moves.filter(m => m[0] === k).map(m => m[1])])
            .filter(m => m[1].length)
            .map(([verb, ids]) => `${verb} ${names(ids)}`);
          return {
            cells: [
              [String(s.year), { heavy: true }],
              [
                clipped(parts.length ? capital(parts.join(', ')) : 'No moves', wide - 240, 9),
                { color: parts.length ? INK : SOFT },
              ],
              s.cost ? money(s.cost) : '–',
              money(s.run),
              s.last,
            ],
          };
        }),
      );
    }
    const pace = o =>
      `with demand ${o.growth < 0 ? 'falling' : 'growing'} ${Math.abs(o.growth)}% and prices ${o.inflation}% a year${o.pace < 90 ? `, at most ${count(o.pace, 'move')} a year` : ''}`;
    function roadmap() {
      const r = d.roadmap;
      if (!r) return;
      const o = d.longTerm;
      const room = Math.floor((H - 62 - y - 15) / 19);
      years(
        'What to do, and when',
        pace(o),
        'How full',
        r.steps.slice(0, Math.max(3, room)).map(s => ({ ...s, last: percent(s.used) })),
      );
      if (r.stay && r.stay.total > r.total && H - 40 - y > 24)
        p.lines(LEFT, y + 18, wide, `Over ${o.years} years this is worth ${money(r.stay.total - r.total)} in today’s money against keeping today’s warehouses${r.stay.over[o.years - 1] > 0.002 ? `, which would need rented space for ${percent(r.stay.over[o.years - 1])} of the volume by year ${o.years}` : ''}.`, { size: 9 }); // prettier-ignore
    }

    /* ---- how sure ---- */
    function wrong(at) {
      heading(LEFT, at, 'If we are wrong');
      return table(
        at + 15,
        [
          ['', LEFT],
          [`worth over ${D.years} years`, LEFT + half - 62, 'right'],
          ['pays back', LEFT + half, 'right'],
        ],
        D.wrong.map((w, i) => ({
          cells: [
            [w.name, { heavy: !i }],
            [money(w.value, true), { heavy: !i, color: w.value < 0 ? BAD : INK }],
            [w.pays, { color: SOFT }],
          ],
        })),
        { to: LEFT + half },
      );
    }
    function futures() {
      if (!d.futures || !d.futures.length) return;
      const rows = d.futures.slice(0, 5);
      const [mine] = rows;
      const old = rows.find(x => x.name === 'Today' && x !== mine);
      heading(LEFT, y, 'Will it hold up?');
      y = p.lines(LEFT, y + 16, wide, [
        `In ${number(mine.costs.length)} random futures, with other demand, freight prices and outages, the plan costs between ${money(mine.low)} and ${money(mine.high)} in 9 out of 10. `,
        old ? [`It is cheaper than today’s network in ${mine.byRun.every((c, i) => c < old.byRun[i]) ? 'all' : percent(mine.byRun.filter((c, i) => c < old.byRun[i]).length / mine.byRun.length)} of them`, true] : '', // prettier-ignore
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
      small(x(lo), y + 6, money(lo));
      small(x(hi), y + 6, money(hi), 'right');
      small((x(lo) + x(hi)) / 2, y + 6, 'cost a year: 9 in 10 futures, and the middle one', 'center');
      y += 32;
    }
    function knock(x, at) {
      if (!d.knock || !d.knock.rows.length) return at;
      heading(x, at, 'If one of them goes down');
      return table(
        at + 15,
        [
          ['', x],
          ['a week costs', x + half - 74, 'right'],
          ['cannot be served', x + half, 'right'],
        ],
        d.knock.rows.slice(0, 6).map(row => ({
          cells: [
            clipped(short(row.id), half - 140, 9),
            money(row.week),
            row.lost > 0.005 ? [percent(row.lost), { color: BAD }] : ['nothing', { color: SOFT }],
          ],
        })),
        { from: x, to: x + half },
      );
    }
    function points(at) {
      if (!d.points || !d.points.length) return at;
      const fine = d.points.filter(x => !x.unmet);
      const rows = fine.length ? fine : d.points;
      const best = Math.min(...rows.map(x => x.cost));
      const here = rows.findIndex(x => x.n === plan.open.length);
      const from = Math.max(0, Math.min(rows.length - 6, here - 2));
      heading(mid, at, 'What else was looked at');
      return table(
        at + 15,
        [
          ['sites', mid],
          ['cost a year', mid + half - 74, 'right'],
          ['above the lowest', mid + half, 'right'],
        ],
        rows.slice(from, from + 6).map(row => {
          const heavy = row.n === plan.open.length;
          return {
            cells: [
              [`${row.n}${heavy ? ', this plan' : ''}`, { heavy }],
              [money(row.cost), { heavy }],
              [row.cost > best + 1 ? signed(row.cost - best) : 'lowest', { heavy }],
            ],
          };
        }),
        { from: mid },
      );
    }
    function sensitivity() {
      const s = d.sensitivity;
      if (!s || !s.rows.length) return;
      const rows = s.rows.slice(0, 6);
      const turns = s.rows.filter(x => Math.max(x.low.stick, x.high.stick) > s.base * 1e-3);
      heading(LEFT, y, 'What could change the answer?');
      y = p.lines(LEFT, y + 16, wide, [
        [turns.length ? `The choice of warehouses depends most on ${listed(turns.slice(0, 3).map(x => x.label.toLowerCase()))}. ` : 'The choice of warehouses is safe. ', true], // prettier-ignore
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
          const w = (reach * Math.abs(v)) / most;
          p.rect(v < 0 ? zero - w : zero, y + 2, Math.max(0.6, w), 8.5, color);
          small(v < 0 ? zero - w - 4 : zero + w + 4, y + 9, signed(v), v < 0 ? 'right' : 'left');
        }
        y += 14;
      }
      p.line(zero, y - rows.length * 14, zero, y, SOFT, 0.6);
      p.rect(x0, y + 5, 8, 6, PALE);
      const w = small(x0 + 11, y + 11, `${s.by}% lower`);
      p.rect(x0 + 24 + w, y + 5, 8, 6, BLUE);
      small(x0 + 35 + w, y + 11, `${s.by}% higher`);
      small(right, y + 11, 'change in cost a year', 'right');
      y += 34;
    }
    function basis() {
      heading(LEFT, y, 'What this rests on');
      y += 16;
      for (const line of d.basis) {
        if (y > H - 48) break;
        p.circle(LEFT + 2, y - 3, 1.3, { fill: SOFT });
        y = p.lines(LEFT + 10, y, wide - 10, line, { size: 9, color: '#2c3138', gap: 1.3 }) + 2;
      }
    }

    newPage();
    if (D) {
      title(D.title);
      y = p.lines(LEFT, y + 1, wide, [D.problem ? D.problem + ' ' : '', D.text].filter(Boolean), { size: 10.5, color: '#2c3138' }); // prettier-ignore
      figures();
      mapAndFacts(188);
      if (D.options.length > 1) options();
      if (D.cash.length) {
        fits(100);
        cash(Math.min(150, H - 62 - y));
      }
      // nothing to do takes no page of its own
      const busy = D.steps.some(s => s.moves.length);
      if (busy) newPage();
      else fits(80);
      agenda();
      if (busy) {
        limits();
        change();
        fits(50 + 18 * D.steps.length);
        years(
          'Year by year',
          pace(d.longTerm),
          'Changing nothing',
          D.steps.map(s => ({ ...s, last: money(s.stay) })),
        );
      } else y -= 18;
      y = p.lines(LEFT, y + 18, wide, D.nothing, { size: 9 });
      // how sure it is has a page of its own, unless a long plan left most of one empty
      const down = d.knock ? Math.min(6, d.knock.rows.length) : 0;
      const need =
        45 +
        18 * Math.max(D.wrong.length, down) +
        (d.futures && d.futures.length ? 76 + 17 * Math.min(5, d.futures.length) : 0) +
        (16 + 27 * d.basis.length);
      if (list.length > 2 && y + 30 + need < H - 48) y += 30;
      else newPage();
      const bottom = D.wrong.length ? wrong(y) : y;
      y = Math.max(bottom, knock(D.wrong.length ? mid : LEFT, y)) + 30;
      futures();
    } else {
      inWords();
      mapAndFacts(214);
      change();
      roadmap();
      newPage();
      futures();
      y = Math.max(knock(LEFT, y), points(y)) + 30;
      sensitivity();
    }
    basis();
    footers();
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
    const room = [26, 16, 16];
    const most = NetworkMap.core(used.length ? used : nodes, w, h, room, NetworkMap.unitsOf(d.net));
    const view = NetworkMap.viewOf(most, w, h, room);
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

  return { pages, map, moves, names };
})();
if (typeof module !== 'undefined') module.exports = BRIEF;
