// The decision as slides that can be edited in PowerPoint: real titles, tables and charts (with their numbers behind
// them), and a map made of shapes. Takes the same finished numbers as the printed brief.
const SLIDES = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const CHART = typeof OFFICE_CHART !== 'undefined' ? OFFICE_CHART : require('./office-chart.js');
  const BOOK = typeof XLSX_MIN !== 'undefined' ? XLSX_MIN : require('./xlsx.js');
  const [W, H] = [960, 540]; // a wide slide, in points
  const LEFT = 44;
  const WIDE = W - 2 * LEFT;
  const INK = '15181D';
  const SOFT = '5D636D';
  const BLUE = '1F6FC9';
  const BAD = 'C04F1B';
  const GREY = '9AA5B1';
  const emu = pt => Math.round(pt * 12700);
  const esc = s =>
    String(s ?? '')
      .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
      .replace(/[\u0000-\u001F]/g, ' ');
  const NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"'; // prettier-ignore
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const paint = color => (color ? `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>` : '<a:noFill/>');
  const box = (x, y, w, h) => `<a:off x="${emu(x)}" y="${emu(y)}"/><a:ext cx="${emu(w)}" cy="${emu(h)}"/>`;

  // runs: 'words', or [['words', { heavy, color }], …]
  const run = (text, { size, heavy, color }) =>
    `<a:r><a:rPr lang="en-US" sz="${Math.round(size * 100)}"${heavy ? ' b="1"' : ''}>${paint(color || INK)}</a:rPr><a:t>${esc(text)}</a:t></a:r>`;
  const paragraph = (runs, look = {}) => {
    const { size = 14, align = 'l', bullet, after = 0 } = look;
    const inside = [].concat(runs).map(r => (Array.isArray(r) ? run(r[0], { size, ...look, ...r[1] }) : run(r, { size, ...look }))); // prettier-ignore
    return `<a:p><a:pPr algn="${align}"${bullet ? ' marL="171450" indent="-171450"' : ''}><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="${after * 100}"/></a:spcAft>${bullet ? '<a:buFont typeface="Arial"/><a:buChar char="•"/>' : '<a:buNone/>'}</a:pPr>${inside.join('')}</a:p>`;
  };

  // words that take at most so many lines in a column of this width: only a very long name is cut
  function fit(words, wide, size, lines = 1, heavy = false) {
    const room = lines > 1 ? wide * lines * 0.85 : wide;
    if (PAPER.width(words, size, heavy) <= room) return words;
    const letters = [...words];
    while (letters.length && PAPER.width(letters.join('') + '…', size, heavy) > room) letters.pop();
    return letters.join('').trimEnd() + '…';
  }

  /* ---------------- one slide ---------------- */
  function slide(title, foot) {
    const shapes = [];
    const parts = []; // charts
    let ids = 1;
    const next = name => `<p:cNvPr id="${++ids}" name="${esc(name)}"/>`;
    const text = (name, x, y, w, h, paragraphs, { anchor = 't' } = {}) =>
      shapes.push(
        `<p:sp><p:nvSpPr>${next(name)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${box(x, y, w, h)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="${anchor}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paragraphs.join('')}</p:txBody></p:sp>`,
      );
    shapes.push(
      `<p:sp><p:nvSpPr>${next('Title')}<p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"${title.length > 95 ? ' sz="2100"' : ''}/><a:t>${esc(title)}</a:t></a:r></a:p></p:txBody></p:sp>`,
    );
    const line = (x0, y0, x1, y1, color = 'D5D9DF', w = 0.75) =>
      shapes.push(
        `<p:cxnSp><p:nvCxnSpPr>${next('Line')}<p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr><a:xfrm>${box(x0, y0, x1 - x0, y1 - y0)}</a:xfrm><a:prstGeom prst="line"><a:avLst/></a:prstGeom><a:ln w="${emu(w)}">${paint(color)}</a:ln></p:spPr></p:cxnSp>`,
      );
    // columns: [title, width, align]; a row is { strong, cells: [text or [text, look]] }
    const table = (name, x, y, columns, rows, { size = 13, high = 26 } = {}) => {
      const cell = (value, i, { head, strong }) => {
        const [words, look] = Array.isArray(value) ? value : [value, {}];
        const rule = `<a:lnB w="${emu(head ? 1 : 0.5)}">${paint(head ? SOFT : 'D5D9DF')}</a:lnB>`;
        const none = ['lnL', 'lnR', 'lnT'].map(k => `<a:${k} w="0"><a:noFill/></a:${k}>`).join('');
        return `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/>${paragraph([[words, { heavy: strong, color: head ? SOFT : INK, ...look }]], { size: head ? size - 2 : size, align: columns[i][2] || 'l' })}</a:txBody><a:tcPr marL="${emu(4)}" marR="${emu(4)}" marT="${emu(4)}" marB="${emu(4)}" anchor="ctr">${none}${rule}${paint(strong ? 'EAF2FB' : '')}</a:tcPr></a:tc>`;
      };
      const all = [{ cells: columns.map(c => c[0]), head: true }, ...rows];
      const wide = columns.reduce((t, c) => t + c[1], 0);
      shapes.push(
        `<p:graphicFrame><p:nvGraphicFramePr>${next(name)}<p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${box(x, y, wide, high * all.length)}</p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid>${columns.map(c => `<a:gridCol w="${emu(c[1])}"/>`).join('')}</a:tblGrid>${all.map(r => `<a:tr h="${emu(high)}">${r.cells.map((c, i) => cell(c, i, r)).join('')}</a:tr>`).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`,
      );
    };
    // cats: labels along the bottom; series: [{ name, values, … }] with the look of office-chart.js
    const chart = (name, x, y, w, h, { cats, series, ...look }) => {
      const id = `rId${parts.length + 2}`;
      const col = i => String.fromCharCode(66 + i);
      const rows = cats.length + 1;
      parts.push({
        id,
        look: {
          ...look,
          cats: { ref: `Sheet1!$A$2:$A$${rows}`, values: cats },
          series: series.map((s, i) => ({ ...s, at: `Sheet1!$${col(i)}$1`, ref: `Sheet1!$${col(i)}$2:$${col(i)}$${rows}` })), // prettier-ignore
        },
        book: {
          name: 'Sheet1',
          widths: [12, ...series.map(() => 24)],
          grid: [
            [{ v: '' }, ...series.map(s => ({ v: s.name }))],
            ...cats.map((c, i) => [{ v: c }, ...series.map(s => ({ v: s.values[i] }))]),
          ],
        },
      });
      shapes.push(
        `<p:graphicFrame><p:nvGraphicFramePr>${next(name)}<p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm>${box(x, y, w, h)}</p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="${id}"/></a:graphicData></a:graphic></p:graphicFrame>`,
      );
    };
    // what paper.js drew, as one group of shapes; drawn for paper, so "by" makes it larger for a slide
    const drawing = (name, page, left, top, by) => {
      const group = next(name);
      const inside = [];
      let clip = null;
      const X = x => left + x * by;
      const Y = y => top + y * by;
      for (const raw of page.marks) {
        const m = { ...raw, x: X(raw.x), y: Y(raw.y), size: raw.size * by };
        if (m.d) m.d = m.d.map(([c, ...v]) => [c, ...v.map((q, i) => (i % 2 ? Y(q) : X(q)))]);
        if (m.t === 'clip') clip = { ...m, w: raw.w * by, h: raw.h * by };
        else if (m.t === 'end') clip = null;
        else if (m.t === 'text') {
          const wide = m.said.length * m.size * 0.62 + 4;
          inside.push(
            `<p:sp><p:nvSpPr>${next(m.said)}<p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${box(m.x, m.y - m.size * 0.95, wide, m.size * 1.25)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraph([[m.said, { heavy: m.heavy, color: m.color.slice(1).toUpperCase() }]], { size: m.size })}</p:txBody></p:sp>`,
          );
        } else {
          const d = clip ? cut(m.d, clip, !!m.fill) : m.d;
          if (!d.length) continue;
          const xs = d.flatMap(c => c.slice(1).filter((_, i) => i % 2 === 0));
          const ys = d.flatMap(c => c.slice(1).filter((_, i) => i % 2 === 1));
          const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
          const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
          const pt = (x, y) => `<a:pt x="${emu(x - x0)}" y="${emu(y - y0)}"/>`;
          const steps = d.map(
            ([c, ...v]) =>
            c === 'Z' ? '<a:close/>' : c === 'M' ? `<a:moveTo>${pt(...v)}</a:moveTo>` : c === 'L' ? `<a:lnTo>${pt(...v)}</a:lnTo>` : `<a:cubicBezTo>${pt(v[0], v[1])}${pt(v[2], v[3])}${pt(v[4], v[5])}</a:cubicBezTo>`, // prettier-ignore
          );
          const color = c => c && c.slice(1).toUpperCase();
          inside.push(
            `<p:sp><p:nvSpPr>${next('Shape')}<p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm>${box(x0, y0, w, h)}</a:xfrm><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="${emu(w)}" h="${emu(h)}"${m.fill ? '' : ' fill="none"'}>${steps.join('')}</a:path></a:pathLst></a:custGeom>${paint(color(m.fill))}<a:ln w="${emu((m.w || 1) * by)}">${paint(color(m.stroke))}<a:round/></a:ln></p:spPr></p:sp>`,
          );
        }
      }
      const all = box(left, top, page.W * by, page.H * by);
      shapes.push(
        `<p:grpSp><p:nvGrpSpPr>${group}<p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm>${all}${all.replace('a:off', 'a:chOff').replace('a:ext', 'a:chExt')}</a:xfrm></p:grpSpPr>${inside.join('')}</p:grpSp>`,
      );
    };
    const done = number => {
      line(LEFT, H - 34, W - LEFT, H - 34);
      text('Footer', LEFT, H - 27, WIDE - 60, 14, [paragraph(foot, { size: 10, color: SOFT })]);
      text('Number', W - LEFT - 50, H - 27, 50, 14, [paragraph(String(number), { size: 10, color: SOFT, align: 'r' })]);
      return `${HEAD}<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes.join('')}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    };
    return { text, line, table, chart, drawing, done, parts };
  }

  // a path without what lies outside a box: areas are cut along its edges, lines lose the points beyond them
  function cut(d, { x, y, w, h }, area) {
    const within = ([a, b]) => a >= x && a <= x + w && b >= y && b <= y + h;
    const points = d.flatMap(([, ...v]) => v.flatMap((_, i) => (i % 2 ? [] : [[v[i], v[i + 1]]])));
    if (points.every(within)) return d;
    const rings = [];
    for (const [c, ...v] of d) {
      const ring = rings[rings.length - 1];
      if (c === 'M') rings.push([v]);
      else if (c === 'L') ring.push(v);
      else if (c === 'C') {
        const from = ring[ring.length - 1];
        for (let i = 1; i <= 16; i++) {
          const [t, u] = [i / 16, 1 - i / 16];
          ring.push([0, 1].map(k => u ** 3 * from[k] + 3 * u * u * t * v[k] + 3 * u * t * t * v[2 + k] + t ** 3 * v[4 + k])); // prettier-ignore
        }
      }
    }
    const sides = [
      [p => p[0] >= x, (a, b) => [x, a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0])]],
      [p => p[0] <= x + w, (a, b) => [x + w, a[1] + ((b[1] - a[1]) * (x + w - a[0])) / (b[0] - a[0])]],
      [p => p[1] >= y, (a, b) => [a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]), y]],
      [p => p[1] <= y + h, (a, b) => [a[0] + ((b[0] - a[0]) * (y + h - a[1])) / (b[1] - a[1]), y + h]],
    ];
    const out = [];
    for (let ring of rings) {
      if (area) {
        for (const [inside, at] of sides)
          ring = ring.flatMap((b, i) => {
            const a = ring[(i || ring.length) - 1];
            const edge = inside(a) !== inside(b) ? [at(a, b)] : [];
            return inside(b) ? [...edge, b] : edge;
          });
        if (ring.length > 2) out.push(...ring.map((p, i) => [i ? 'L' : 'M', ...p]), ['Z']);
      } else {
        const has = p => sides.every(([inside]) => inside(p));
        let on = false;
        ring.forEach((p, i) => {
          if (!has(p)) return (on = false);
          if (on || (i + 1 < ring.length && has(ring[i + 1]))) out.push([on ? 'L' : 'M', ...p]);
          on = true;
        });
      }
    }
    return out;
  }

  /* ---------------- the slides ---------------- */
  // d: what the printed brief gets, with d.decision; map(page, x, y, w, h) draws the plan on a page of paper.js
  function deck(d) {
    const D = d.decision;
    const { money, percent, number } = CHARTS;
    const share = v => (v === 1 ? 'all' : percent(v));
    const foot = `${d.name}, ${d.date}`;
    const list = [];
    const add = title => (list.push(slide(title, foot)), list[list.length - 1]);

    let s = add(fit(D.title, WIDE, 21, 3, true));
    s.text('Why', LEFT, 118, WIDE, 60, [paragraph([D.problem, D.text].filter(Boolean).join(' '), { size: 15, color: '2C3138' })]); // prettier-ignore
    D.figures.forEach(([value, label], i) =>
      s.text(`Figure ${i + 1}`, LEFT, 196 + i * 74, 250, 62, [
        paragraph(value, { size: 30, heavy: true, color: i === 2 ? BLUE : INK }),
        paragraph(label, { size: 12.5, color: SOFT }),
      ]),
    );
    const from = D.figures.length ? LEFT + 262 : LEFT;
    const by = 1.4;
    const page = PAPER.page((W - LEFT - from) / by, 300 / by);
    d.map(page, 0, 0, page.W, page.H - 13);
    s.drawing('Map', page, from, 184, by);

    if (D.figures.length) {
      const lost = D.figures[3];
      s = add(lost ? `Every month of waiting costs ${lost[0]}` : 'What it costs to change nothing');
      s.chart('Cost a year', LEFT, 112, WIDE, 316, {
        type: 'bar',
        size: 12,
        format: `${MONEY_.format()}#,##0.0,,"M"`,
        axisFormat: `${MONEY_.format()}#,##0,,"M"`,
        cats: D.steps.map(x => `Year ${x.year}`),
        series: [
          { name: 'Cost to run if nothing changes', values: D.steps.map(x => Math.round(x.stay)), color: GREY },
          { name: 'Cost to run with the change', values: D.steps.map(x => Math.round(x.run)), color: BLUE },
        ],
      });
      s.text('What happens', LEFT, 438, WIDE, 58, [paragraph(D.nothing, { size: 14, color: '2C3138' })]);
    }

    if (D.options.length > 1) {
      const mine = D.options.find(o => o.mine);
      s = add(
        mine.value === '–'
          ? 'None of the options beats today’s network'
          : /^[−-]/.test(mine.value)
            ? `${mine.name} costs ${mine.value.slice(1)} more than changing nothing over ${D.years} years`
            : `${mine.name} is worth ${mine.value.replace('+', '')} over ${D.years} years${/\d/.test(mine.pays) ? ` and pays back in ${mine.pays}` : ''}`,
      );
      s.table(
        'Options',
        LEFT,
        108,
        [['Against changing nothing', 340], ['One-off', 100, 'r'], ['Pays back', 110, 'r'], [`Worth over ${D.years} years`, 140, 'r'], [`Cost in year ${D.years}`, 110, 'r'], ['On time', 72, 'r']], // prettier-ignore
        D.options.map(o => ({ strong: o.mine, cells: [fit(o.name + (o.note ? `, ${o.note}` : ''), 330, 13, 1, o.mine), o.invest, o.pays, o.value, o.cost, o.fast] })), // prettier-ignore
        { size: 13, high: 25 },
      );
      let top = 108 + 25 * (D.options.length + 1) + 14;
      if (D.hint) {
        s.text('Hint', LEFT, top, WIDE, 32, [paragraph(D.hint, { size: 12, color: SOFT })]);
        top += 36;
      }
      if (D.cash.length) {
        s.text('Chart title', LEFT, top, WIDE, 18, [paragraph('Money in and out against changing nothing, added up', { size: 13, heavy: true })]); // prettier-ignore
        cash(s, D.cash, top + 22, H - 40 - top - 22);
      }
    }

    if (D.wrong.length) {
      const holds = D.wrong.every(w => w.value > 0);
      s = add(holds ? 'It still pays if demand, freight and costs all turn out worse' : 'What has to come true for it to pay'); // prettier-ignore
      s.table(
        'If we are wrong',
        LEFT,
        112,
        [
          ['If we are wrong', 210],
          [`Worth over ${D.years} years`, 120, 'r'],
          ['Pays back', 90, 'r'],
        ],
        D.wrong.map((w, i) => ({ strong: !i, cells: [w.name, [money(w.value, true), { color: w.value < 0 ? BAD : INK }], w.pays] })), // prettier-ignore
      );
      if (d.knock && d.knock.rows.length)
        s.table(
          'If a warehouse goes down',
          LEFT + 452,
          112,
          [
            ['If one of them goes down', 180],
            ['A week costs', 110, 'r'],
            ['Cannot be served', 130, 'r'],
          ],
          d.knock.rows.slice(0, 6).map(r => ({ cells: [fit(NetworkMap.short(r.id), 170, 13), money(r.week), r.lost > 0.005 ? [percent(r.lost), { color: BAD }] : ['nothing', { color: SOFT }]] })), // prettier-ignore
        );
      const f = d.futures && d.futures[0];
      const old = f && d.futures.find(x => x.name === 'Today' && x !== f);
      if (f)
        s.text('Futures', LEFT, 330, WIDE, 80, [
          paragraph('Will it hold up?', { size: 14, heavy: true, after: 4 }),
          paragraph(
            [
              `In ${number(f.costs.length)} random futures, with other demand, freight prices and outages, the network costs between ${money(f.low)} and ${money(f.high)} a year in 9 out of 10.`,
              ...(old ? [[` It is cheaper than today’s network in ${share(f.byRun.filter((c, i) => c < old.byRun[i]).length / f.byRun.length)} of them.`, { heavy: true }]] : []), // prettier-ignore
            ],
            { size: 14, color: '2C3138' },
          ),
        ]);
    }

    if (D.agenda.length) {
      // more steps than fit go on another slide
      const each = Math.ceil(D.agenda.length / Math.ceil(D.agenda.length / 10));
      for (let i = 0; i < D.agenda.length; i += each) {
        s = add(i ? 'What to do, and when (continued)' : 'What to do, and when');
        s.table(
          'Next steps',
          LEFT,
          108,
          [
            ['When', 110],
            ['What', 300],
            ['', 462],
          ],
          D.agenda.slice(i, i + each).map(([when, what, more]) => ({ cells: [[when, { color: SOFT }], [fit(what, 290, 13, 2, true), { heavy: true }], fit(more, 450, 13, 2)] })), // prettier-ignore
          { size: 13, high: Math.min(36, 372 / (each + 1)) },
        );
      }
    }

    s = add('What this rests on');
    s.text('Basis', LEFT, 112, WIDE, 376, d.basis.map(b => paragraph(b, { size: 13, bullet: true, after: 6, color: '2C3138' }))); // prettier-ignore
    return list;
  }

  // The lines of all options. The scale is set here, so the names at their ends and the years can be placed next to them.
  function cash(s, lines, top, high) {
    const all = lines.flatMap(l => l.values);
    const [low, up] = [Math.min(0, ...all), Math.max(1, ...all)];
    const rough = (up - low) / 4;
    const ten = 10 ** Math.floor(Math.log10(rough));
    const step = ten * [1, 2, 5, 10].find(k => k * ten >= rough);
    const range = { step, min: Math.floor(low / step) * step, max: Math.ceil(up / step) * step };
    const plot = { x: 0.07, y: 0.03, w: 0.75, h: 0.85 };
    const months = lines[0].values.length - 1;
    s.chart('Money', LEFT, top, WIDE, high, {
      size: 11,
      format: MONEY_.format() + (step < 1e6 ? '#,##0,"k"' : step % 1e6 ? '#,##0.0,,"M"' : '#,##0,,"M"'),
      range,
      plot,
      cats: lines[0].values.map((_, m) => m),
      series: lines.map(l => ({ name: l.name, values: l.values.map(Math.round), color: l.mine ? BLUE : GREY, width: l.mine ? 3 : 1.5 })), // prettier-ignore
    });
    const Y = v => top + high * (plot.y + (plot.h * (range.max - v)) / (range.max - range.min));
    const X = m => LEFT + WIDE * (plot.x + (plot.w * m) / months);
    for (let y = 0; y < months / 12; y++)
      s.text(`Year ${y + 1}`, X(y * 12), Y(range.min) + 5, X(12) - X(0), 14, [paragraph(`year ${y + 1}`, { size: 11, color: SOFT, align: 'ctr' })]); // prettier-ignore
    const ends = lines.map(l => ({ l, y: Y(l.values[months]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
    for (const { l, y } of ends)
      s.text(l.name, X(months) + 8, y - 7, W - LEFT - X(months) - 8, 14, [paragraph(fit(l.name, W - LEFT - X(months) - 10, 11, 1, l.mine), { size: 11, heavy: l.mine, color: l.mine ? INK : SOFT })]); // prettier-ignore
  }

  /* ---------------- as a file ---------------- */
  function file(d) {
    const slides = deck(d);
    const te = new TextEncoder();
    const out = [];
    const put = (name, data) => out.push({ name, data: typeof data === 'string' ? te.encode(data) : data });
    const TYPE = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/';
    const links = list => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list.map(([id, type, to]) => `<Relationship Id="${id}" Type="${TYPE}${type}" Target="${to}"/>`).join('')}</Relationships>`; // prettier-ignore
    const kinds = [];
    const over = (part, type) => kinds.push(`<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.${type}+xml"/>`); // prettier-ignore

    let charts = 0;
    slides.forEach((s, i) => {
      const own = [['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml']];
      for (const { id, look, book } of s.parts) {
        const k = ++charts;
        own.push([id, 'chart', `../charts/chart${k}.xml`]);
        put(`ppt/charts/chart${k}.xml`, CHART.xml({ ...look, workbook: 'rId1' }));
        put(`ppt/charts/_rels/chart${k}.xml.rels`, links([['rId1', 'package', `../embeddings/numbers${k}.xlsx`]]));
        put(`ppt/embeddings/numbers${k}.xlsx`, BOOK.write([book]));
        over(`ppt/charts/chart${k}.xml`, 'drawingml.chart');
      }
      put(`ppt/slides/slide${i + 1}.xml`, s.done(i + 1));
      put(`ppt/slides/_rels/slide${i + 1}.xml.rels`, links(own));
      over(`ppt/slides/slide${i + 1}.xml`, 'presentationml.slide');
    });

    const tree = inside => `<p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${inside}</p:spTree></p:cSld>`; // prettier-ignore
    const heading = `<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm>${box(LEFT, 34, WIDE, 68)}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr><p:txBody><a:bodyPr lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"><a:normAutofit/></a:bodyPr><a:lstStyle/><a:p><a:r><a:rPr lang="en-US"/><a:t>Title</a:t></a:r></a:p></p:txBody></p:sp>`;
    const levels = tag => `<p:${tag}>${Array.from({ length: 9 }, (_, i) => `<a:lvl${i + 1}pPr><a:defRPr sz="1400"/></a:lvl${i + 1}pPr>`).join('')}</p:${tag}>`; // prettier-ignore
    put('ppt/slideMasters/slideMaster1.xml', `${HEAD}<p:sldMaster ${NS}>${tree(heading)}<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:lnSpc><a:spcPct val="95000"/></a:lnSpc><a:buNone/><a:defRPr sz="2600" b="1">${paint(INK)}<a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle>${levels('bodyStyle')}${levels('otherStyle')}</p:txStyles></p:sldMaster>`); // prettier-ignore
    put('ppt/slideMasters/_rels/slideMaster1.xml.rels', links([['rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'], ['rId2', 'theme', '../theme/theme1.xml']])); // prettier-ignore
    put('ppt/slideLayouts/slideLayout1.xml', `${HEAD}<p:sldLayout ${NS} type="titleOnly" preserve="1">${tree(heading.replace(/<p:spPr>.*?<\/p:spPr>/, '<p:spPr/>').replace(/<a:bodyPr .*?<\/a:bodyPr>/, '<a:bodyPr/>')).replace('<p:cSld>', '<p:cSld name="Title only">')}<p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`); // prettier-ignore
    put('ppt/slideLayouts/_rels/slideLayout1.xml.rels', links([['rId1', 'slideMaster', '../slideMasters/slideMaster1.xml']])); // prettier-ignore
    const colors = { dk1: INK, lt1: 'FFFFFF', dk2: '1F3A5F', lt2: 'EEF1F5', accent1: BLUE, accent2: 'B87503', accent3: '1A7F4B', accent4: BAD, accent5: GREY, accent6: '7FC7AB', hlink: BLUE, folHlink: SOFT }; // prettier-ignore
    const font = '<a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/>';
    const three = x => x.repeat(3);
    put('ppt/theme/theme1.xml', `${HEAD}<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Brief"><a:themeElements><a:clrScheme name="Brief">${Object.entries(colors).map(([k, v]) => `<a:${k}><a:srgbClr val="${v}"/></a:${k}>`).join('')}</a:clrScheme><a:fontScheme name="Brief"><a:majorFont>${font}</a:majorFont><a:minorFont>${font}</a:minorFont></a:fontScheme><a:fmtScheme name="Brief"><a:fillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:fillStyleLst><a:lnStyleLst>${three('<a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>')}</a:lnStyleLst><a:effectStyleLst>${three('<a:effectStyle><a:effectLst/></a:effectStyle>')}</a:effectStyleLst><a:bgFillStyleLst>${three('<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>')}</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`); // prettier-ignore
    put('ppt/presentation.xml', `${HEAD}<p:presentation ${NS}><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 3}"/>`).join('')}</p:sldIdLst><p:sldSz cx="${emu(W)}" cy="${emu(H)}"/><p:notesSz cx="${emu(H)}" cy="${emu(W)}"/></p:presentation>`); // prettier-ignore
    put('ppt/_rels/presentation.xml.rels', links([['rId1', 'slideMaster', 'slideMasters/slideMaster1.xml'], ['rId2', 'theme', 'theme/theme1.xml'], ...slides.map((_, i) => [`rId${i + 3}`, 'slide', `slides/slide${i + 1}.xml`])])); // prettier-ignore
    over('ppt/presentation.xml', 'presentationml.presentation.main');
    over('ppt/slideMasters/slideMaster1.xml', 'presentationml.slideMaster');
    over('ppt/slideLayouts/slideLayout1.xml', 'presentationml.slideLayout');
    over('ppt/theme/theme1.xml', 'theme');
    out.unshift(
      { name: '[Content_Types].xml', data: te.encode(`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>${kinds.join('')}</Types>`) }, // prettier-ignore
      { name: '_rels/.rels', data: te.encode(links([['rId1', 'officeDocument', 'ppt/presentation.xml']])) },
    );
    return BOOK.zip(out);
  }
  return { file };
})();
if (typeof module !== 'undefined') module.exports = SLIDES;
