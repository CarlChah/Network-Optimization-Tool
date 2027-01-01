// Small charts and number formats. Each chart draws into an element, explains its marks on hover, and calls back when
// one is picked. Blue is the plan on screen; a light mark is what it is compared with.
const CHARTS = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const BLUE = '#338ced';
  const ORANGE = '#f18a59';
  const GREEN = '#1fa37a';
  const AMBER = '#d28e05';
  const INK = '#ecebe8';
  const SURFACE = '#14171b';
  const GRID = '#262a30';
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const escape = s => String(s ?? '').replace(/[&<>"']/g, c => ENTITIES[c]);
  const short = id => escape(String(id).replace(/^(DC|Plant|Port of) /, ''));

  /* ---------------- numbers ---------------- */
  const number = (v, digits = 0) =>
    v == null || !isFinite(v)
      ? '–'
      : (Math.round(v * 10 ** digits) / 10 ** digits + 0).toLocaleString('en-US', {
          minimumFractionDigits: digits,
          maximumFractionDigits: digits,
        });
  function money(v, sign = false) {
    if (v == null || !isFinite(v)) return '–';
    const a = Math.abs(v);
    const text =
      a >= 1e9
        ? (a / 1e9).toFixed(2) + 'B'
        : a >= 999500
          ? (a / 1e6).toFixed(1) + 'M'
          : a >= 1e3
            ? (a / 1e3).toFixed(0) + 'k'
            : a.toFixed(0);
    return (v < 0 && text !== '0' ? '−' : sign && text !== '0' ? '+' : '') + MONEY_.sign() + text;
  }
  const price = (v, digits = 0) => MONEY_.sign() + number(v, digits);
  // “a, b and c”, also when a name has a comma of its own
  const listed = words => (words.length > 1 ? `${words.slice(0, -1).join(', ')} and ${words.at(-1)}` : words.join(''));
  const percent = (v, digits = 0) => number(v * 100, digits) + '%';
  function ticks(low, high, count = 4) {
    const raw = (high - low || 1) / count;
    const size = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * size).find(s => s >= raw);
    const first = Math.ceil(low / step - 1e-9);
    return Array.from(
      { length: Math.max(0, Math.floor(high / step + 1e-6) - first + 1) },
      (_, i) => (first + i) * step,
    );
  }
  // labels for these marks on an axis: all in one unit, with as few decimals as tell them truly
  function axis(marks) {
    const top = Math.max(...marks.map(Math.abs));
    const [by, unit] = top >= 1e9 ? [1e9, 'B'] : top >= 1e6 ? [1e6, 'M'] : top >= 1e3 ? [1e3, 'k'] : [1, ''];
    const exact = d => marks.every(v => Math.abs(+(v / by).toFixed(d) - v / by) < 1e-6 * (top / by));
    const digits = [0, 1].find(exact) ?? 2;
    return v => (v < 0 ? '−' : '') + MONEY_.sign() + (Math.abs(v) / by).toFixed(digits) + unit;
  }

  /* ---------------- hover, focus and picking, the same for every chart ---------------- */
  let tip = null;
  function hover(root, html, pick) {
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'tip';
      tip.style.position = 'fixed';
      tip.hidden = true;
      document.body.append(tip);
    }
    const hide = () => (tip.hidden = true);
    const show = (el, x, y) => {
      const text = html(+el.dataset.i);
      if (!text) return;
      tip.innerHTML = text;
      tip.hidden = false;
      const [w, h] = [tip.offsetWidth, tip.offsetHeight];
      tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, x + 12)) + 'px';
      tip.style.top = (y - h - 10 > 6 ? y - h - 10 : y + 16) + 'px';
    };
    for (const el of root.querySelectorAll('[data-i]')) {
      el.addEventListener('pointermove', e => show(el, e.clientX, e.clientY));
      el.addEventListener('pointerleave', hide);
      el.addEventListener('focus', () => {
        if (!el.matches(':focus-visible')) return;
        const r = el.getBoundingClientRect();
        show(el, r.left + r.width / 2, r.top + 10);
      });
      el.addEventListener('blur', hide);
      if (!pick) continue;
      el.addEventListener('click', () => (hide(), pick(+el.dataset.i)));
      el.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        hide();
        pick(+el.dataset.i);
      });
    }
  }
  // redrawing replaces the marks, so hand keyboard focus to the new copy of the focused one
  function draw(root, html) {
    const at = root.contains(document.activeElement) && document.activeElement.matches(':focus-visible');
    const i = at ? document.activeElement.dataset.i : null;
    root.innerHTML = html;
    if (tip) tip.hidden = true;
    return () => {
      const el = i != null && root.querySelector(`[data-i="${i}"]`);
      if (el) el.focus();
    };
  }
  const size = (root, height) => [Math.max(200, root.clientWidth), height || Math.max(130, root.clientHeight || 170)];
  const hot = (i, label, x, y, w, h, pick) =>
    `<rect class="${pick ? 'hot' : ''}" data-i="${i}" tabindex="0" role="${pick ? 'button' : 'img'}" aria-label="${escape(label)}" x="${x}" y="${y}" width="${Math.max(0, w)}" height="${Math.max(0, h)}" fill="transparent"/>`;
  const svg = (W, H, label, body) =>
    `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="group" aria-label="${escape(label)}">${body}</svg>`;
  const gridY = (list, y, x0, x1, text = axis(list)) =>
    list
      .map(
        v =>
          `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="${GRID}"/><text x="${x0 - 7}" y="${y(v) + 4}" text-anchor="end">${text(v)}</text>`,
      )
      .join('');
  const line = pts => pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  // a column with a rounded top
  function column(x, w, y0, y1, color) {
    const h = y0 - y1;
    if (h < 0.5) return '';
    const r = Math.min(4, h, w / 2);
    return `<path d="M${x} ${y0}V${y1 + r}q0 ${-r} ${r} ${-r}H${x + w - r}q${r} 0 ${r} ${r}V${y0}Z" fill="${color}"/>`;
  }

  /* ---------------- cost against the number of sites ---------------- */
  function curve(root, points, current, pick) {
    const [W, H] = size(root);
    const [L, R, T, B] = [50, 14, 14, 24];
    const costs = points.map(p => p.cost);
    const [low, high] = [Math.min(...costs), Math.max(...costs)];
    const pad = high - low > high * 1e-6 ? (high - low) * 0.12 : high * 0.02 || 1;
    const [y0, y1] = [low - pad * 2.4, high + pad];
    const [n0, n1] = [points[0].n, points[points.length - 1].n];
    const x = n => L + 12 + (W - L - R - 24) * (n1 === n0 ? 0.5 : (n - n0) / (n1 - n0));
    const y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const best = points.reduce((a, b) => (b.cost < a.cost ? b : a));
    const slot = points.length > 1 ? x(points[1].n) - x(points[0].n) : 60;
    const dot = p =>
      `<circle cx="${x(p.n)}" cy="${y(p.cost)}" r="${p.n === current ? 6.5 : 4.5}" fill="${p.n === current ? INK : BLUE}" stroke="${SURFACE}" stroke-width="2"/>` +
      `<text class="${p.n === current ? 'strong' : ''}" x="${x(p.n)}" y="${H - 6}" text-anchor="middle">${p.n}</text>`;
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'Yearly cost by number of warehouses',
        gridY(ticks(y0, y1, 3), y, L, W - R) +
          `<path d="${line(points.map(p => [x(p.n), y(p.cost)]))}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>` +
          points.map(dot).join('') +
          `<text class="strong" x="${Math.max(L + 34, Math.min(W - R - 34, x(best.n)))}" y="${y(best.cost) + 20}" text-anchor="middle">Lowest cost</text>` +
          points
            .map((p, i) => hot(i, `${p.n} warehouses, ${money(p.cost)} a year`, x(p.n) - slot / 2, 0, slot, H, pick))
            .join(''),
      ),
    );
    hover(
      root,
      i => {
        const p = points[i];
        const more = p === best ? 'the lowest' : `${money(p.cost - best.cost, true)} against the lowest`;
        return `<b>${p.n} warehouse${p.n > 1 ? 's' : ''}</b><br>${money(p.cost)} a year, ${more}<br>${number(p.days, 1)} days on average<br>${p.open.map(short).join(', ')}`;
      },
      pick && (i => pick(points[i])),
    );
    refocus();
  }

  /* ---------------- money in and out, added up month by month ---------------- */
  // lines: { name, values (one per month, from 0), strong, back (the month the money is back) }
  function cash(root, lines, { start }) {
    const [W, H] = size(root);
    const longest = Math.max(...lines.map(l => l.name.length));
    const [L, R, T, B] = [50, Math.min(26 + longest * 6.6, W * 0.42), 12, 22];
    const months = lines[0].values.length - 1;
    const all = lines.flatMap(l => l.values);
    const [low, high] = [Math.min(0, ...all), Math.max(1, ...all)];
    const pad = (high - low) * 0.06;
    const x = m => L + ((W - L - R) * m) / months;
    const y = v => T + ((H - T - B) * (high + pad - v)) / (high - low + pad * 2);
    const color = l => (l.strong ? BLUE : '#6d7580');
    const order = [...lines].sort((a, b) => (a.strong ? 1 : 0) - (b.strong ? 1 : 0));
    // names at the right ends, moved apart where the lines end close together
    const ends = lines.map(l => ({ l, y: y(l.values[months]) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
    const over = Math.max(0, ends[ends.length - 1].y - (H - B - 2));
    const strong = lines.find(l => l.strong);
    const back = strong && strong.back;
    const step = Math.max(1, Math.round(months / 20));
    const cells = Math.ceil(months / step);
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'Savings less one-off costs, added up month by month',
        gridY(ticks(low, high, 3), y, L, W - R) +
          `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#5a616c"/>` +
          Array.from({ length: months / 12 }, (_, i) =>
            months / 12 > 6 && i % 2
              ? ''
              : `<text x="${x(i * 12 + 6)}" y="${H - 5}" text-anchor="middle">${x(12) - x(0) < 40 ? '' : 'year '}${i + 1}</text>`,
          ).join('') +
          order
            .map(
              l =>
                `<path d="${line(l.values.map((v, m) => [x(m), y(v)]))}" fill="none" stroke="${color(l)}" stroke-width="${l.strong ? 2.5 : 1.5}" stroke-linejoin="round"/>`,
            )
            .join('') +
          (back
            ? `<circle cx="${x(back)}" cy="${y(0)}" r="5" fill="${INK}" stroke="${SURFACE}" stroke-width="2"/><text class="strong" x="${x(back) + 2}" y="${y(0) + 17}">back after ${back} month${back > 1 ? 's' : ''}</text>`
            : '') +
          ends
            .map(
              ({ l, y: to }) =>
                `<path d="M${W - R + 5} ${to - over}h8" stroke="${color(l)}" stroke-width="2.5"/><text class="${l.strong ? 'strong' : ''}" x="${W - R + 17}" y="${to - over + 4}">${escape(l.name)}</text>`,
            )
            .join('') +
          Array.from({ length: cells }, (_, i) =>
            hot(i, `Month ${(i + 1) * step}`, x(i * step), T, x(step) - x(0), H - T - B),
          ).join(''),
      ),
    );
    hover(root, i => {
      const m = Math.min(months, (i + 1) * step);
      const at = new Date(start.getFullYear(), start.getMonth() + m - 1, 1);
      return `<b>${MONTHS[at.getMonth()]} ${at.getFullYear()}, after ${m} month${m > 1 ? 's' : ''}</b><br>${[...lines]
        .sort((a, b) => b.values[m] - a.values[m])
        .map(l => `${escape(l.name)}: ${money(l.values[m], true)}`)
        .join('<br>')}`;
    });
    refocus();
  }

  /* ---------------- rows of bars ---------------- */
  // rows: { label, value, mark (what it is compared with), text, note, tip, color }
  function bars(root, rows, { most, pick, wide = false } = {}) {
    const top = most || Math.max(1e-9, ...rows.map(r => Math.max(r.value, r.mark || 0)));
    const at = v => (100 * Math.max(0, Math.min(1, v / top))).toFixed(1);
    const refocus = draw(
      root,
      rows
        .map(
          (
            r,
            i,
          ) => `<div class="bar-row${wide ? ' wide' : ''}${pick ? ' pick' : ''}" data-i="${i}" tabindex="0" ${pick ? 'role="button"' : ''}>
            <span class="name">${escape(r.label)}</span>
            <span class="track"><i style="width:${at(r.value)}%${r.color ? `;background:${r.color}` : ''}"></i>${r.mark != null ? `<u style="left:calc(${at(r.mark)}% - 1px)"></u>` : ''}</span>
            <span class="num">${r.text}</span>${r.note != null ? `<span class="num note">${r.note}</span>` : ''}
          </div>`,
        )
        .join(''),
    );
    hover(root, i => rows[i].tip || '', pick && (i => pick(rows[i])));
    refocus();
  }

  /* ---------------- rows of bars in two parts ---------------- */
  // rows: { label, parts: [a, b], text, tip }; names and colors of the parts are the same in every row
  function stacked(root, rows, { names, colors, pick }) {
    const most = Math.max(1e-9, ...rows.map(r => r.parts.reduce((t, v) => t + v, 0)));
    const refocus = draw(
      root,
      `<p class="keys">${names.map((n, i) => `<span><i style="background:${colors[i]}"></i>${escape(n)}</span>`).join('')}</p>` +
        rows
          .map(
            (
              r,
              i,
            ) => `<div class="bar-row${pick ? ' pick' : ''}" data-i="${i}" tabindex="0" ${pick ? 'role="button"' : ''}>
            <span class="name">${escape(r.label)}</span>
            <span class="track parts">${r.parts.map((v, j) => (v > 0 ? `<i style="width:${((100 * v) / most).toFixed(1)}%;background:${colors[j]}"></i>` : '')).join('')}</span>
            <span class="num">${r.text}</span>
          </div>`,
          )
          .join(''),
    );
    hover(root, i => rows[i].tip || '', pick && (i => pick(rows[i])));
    refocus();
  }

  /* ---------------- the year by month ---------------- */
  function year(root, months, bands, current, pick) {
    const [W, H] = size(root);
    const top = 8 + bands.length * 18;
    const [L, R, B] = [46, 4, 20];
    const slot = (W - L - R) / 12;
    const w = Math.min(22, slot * 0.62);
    const lost = m => (m.terms.find(t => t.label === 'Lost sales') || { cost: 0 }).cost;
    const high = Math.max(1, ...months.map(m => m.cost)) * 1.05;
    const y = v => top + (H - top - B) * (1 - v / high);
    const band = (b, i) => {
      const x = L + slot * (b.from - 1);
      const long = slot * (b.to - b.from + 1);
      const text = b.label.length * 6.2;
      const spot =
        text < long - 12
          ? `x="${x + 8}"`
          : x + long + 6 + text < W
            ? `x="${x + long + 5}"`
            : `x="${x - 5}" text-anchor="end"`;
      return `<rect x="${x + 2}" y="${3 + i * 18}" width="${long - 4}" height="14" rx="4" fill="#363b43"/><text class="strong" y="${14 + i * 18}" ${spot}>${escape(b.label)}</text>`;
    };
    const bar = (m, i) => {
      const x = L + slot * i + (slot - w) / 2;
      const l = lost(m);
      const gap = l ? high * 0.014 : 0;
      return (
        `<g opacity="${current && current !== i + 1 ? 0.45 : 1}">${column(x, w, y(0), y(m.cost - l), BLUE)}${column(x, w, y(m.cost - l + gap), y(m.cost + gap), ORANGE)}</g>` +
        `<text class="${current === i + 1 ? 'strong' : ''}" x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${slot < 30 ? MONTHS[i][0] : MONTHS[i]}</text>`
      );
    };
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'Cost by month',
        bands.map(band).join('') +
          gridY(ticks(0, high, 3), y, L, W - R, v => money(v)) +
          months.map(bar).join('') +
          months
            .map((m, i) => hot(i, `${MONTHS[i]}, ${money(m.cost)}`, L + slot * i, top, slot, H - top, pick))
            .join(''),
      ),
    );
    hover(
      root,
      i => {
        const m = months[i];
        const busy = Object.entries(m.sites)
          .filter(([, s]) => s.open)
          .sort((a, b) => b[1].used - a[1].used)[0];
        return (
          `<b>${MONTHS[i]}</b><br>${money(m.cost)}${lost(m) ? `, of which ${money(lost(m))} lost sales` : ''}` +
          `<br>${number(m.served)} delivered${m.unmet ? `, ${number(m.unmet)} not delivered` : ''}` +
          (busy ? `<br>Busiest: ${short(busy[0])}, ${percent(busy[1].used)} full` : '')
        );
      },
      pick && (i => pick(i + 1)),
    );
    refocus();
  }

  /* ---------------- columns, for example demand by delivery days ---------------- */
  // rows: { label, value (share), tip, faint }
  function columns(root, rows, { format = percent } = {}) {
    const [W, H] = size(root);
    const [T, B] = [20, 20];
    const slot = W / rows.length;
    const w = Math.min(54, slot * 0.62);
    const high = Math.max(1e-9, ...rows.map(r => r.value));
    const y = v => T + (H - T - B) * (1 - v / high);
    draw(
      root,
      svg(
        W,
        H,
        'Shares',
        `<line x1="0" x2="${W}" y1="${y(0)}" y2="${y(0)}" stroke="${GRID}"/>` +
          rows
            .map((r, i) => {
              const x = slot * i + (slot - w) / 2;
              return `<g opacity="${r.faint ? 0.45 : 1}">${column(x, w, y(0), y(r.value), BLUE)}</g><text class="strong" x="${x + w / 2}" y="${y(r.value) - 6}" text-anchor="middle">${format(r.value)}</text><text x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${escape(r.label)}</text>${hot(i, r.label, slot * i, 0, slot, H)}`;
            })
            .join(''),
      ),
    );
    hover(root, i => rows[i].tip);
  }

  /* ---------------- a trade-off: one point per plan ---------------- */
  // points: { x, y, tip }   labels: { x: text, format: x axis, given a value and a number of decimals }
  function tradeoff(root, points, { label, format, current, pick }) {
    const [W, H] = size(root);
    const [L, R, T, B] = [50, 16, 12, 36];
    const xs = points.map(p => p.x);
    const ys = points.map(p => p.y);
    const span = (list, share) => {
      const [a, b] = [Math.min(...list), Math.max(...list)];
      // points that differ by a rounding error are the same
      const pad = b - a > Math.abs(b) * 1e-6 ? (b - a) * share : Math.abs(b) * 0.05 || 1;
      return [a - pad, b + pad];
    };
    const [x0, x1] = span(xs, 0.06);
    const [y0, y1] = span(ys, 0.14);
    const x = v => L + ((W - L - R) * (v - x0)) / (x1 - x0);
    const y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const marks = ticks(x0, x1, W < 340 ? 3 : 5);
    // with as few decimals as tell the marks truly
    const read = (v, d) => parseFloat(format(v, d).replace(/,/g, ''));
    const digits = [0, 1].find(d => marks.every(v => Math.abs(read(v, d) - read(v, 4)) < 1e-3)) ?? 2;
    const refocus = draw(
      root,
      svg(
        W,
        H,
        label,
        gridY(ticks(y0, y1, 3), y, L, W - R) +
          marks.map(v => `<text x="${x(v)}" y="${H - 20}" text-anchor="middle">${format(v, digits)}</text>`).join('') +
          `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">${escape(label)}</text>` +
          `<path d="${line(points.map(p => [x(p.x), y(p.y)]))}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>` +
          points
            .map(
              (p, i) =>
                `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="${i === current ? 6.5 : 4.5}" fill="${i === current ? INK : BLUE}" stroke="${SURFACE}" stroke-width="2"/>` +
                `<circle class="${pick ? 'hot' : ''}" data-i="${i}" tabindex="0" role="button" aria-label="Plan ${i + 1}" cx="${x(p.x)}" cy="${y(p.y)}" r="13" fill="transparent"/>`,
            )
            .join(''),
      ),
    );
    hover(root, i => points[i].tip, pick && (i => pick(points[i])));
    refocus();
  }

  /* ---------------- what an offer saves at every price it could ask ---------------- */
  // points: { price, saves }, cheapest first; asked: the price of the offer; most: where it stops paying, or null
  function offer(root, points, { asked, most, unit }) {
    const [W, H] = size(root);
    const [L, R, T, B] = [54, 14, 16, 36];
    const far = points[points.length - 1].price || 1;
    const ys = points.map(p => p.saves);
    const span = Math.max(...ys, 0) - Math.min(...ys, 0) || 1;
    const [y0, y1] = [Math.min(...ys, 0) - span * 0.06, Math.max(...ys, 0) + span * 0.06];
    const x = v => L + ((W - L - R) * v) / far;
    const y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const at = v => {
      const i = Math.max(
        1,
        points.findIndex(p => p.price >= v),
      );
      const [a, b] = [points[i - 1], points[i] || points[i - 1]];
      return b.price > a.price ? a.saves + ((b.saves - a.saves) * (v - a.price)) / (b.price - a.price) : a.saves;
    };
    const cash = v => price(v, far < 20 ? 2 : 0);
    // the line falls, so a name has room above it on the right and below it on the left
    const name = (v, up, text, first) => {
      const wide = text.length * 6.4 + 14;
      const right = first === 'right' ? x(v) + wide < W : x(v) - wide < L;
      return `<text class="strong" x="${x(v) + (right ? 9 : -9)}" y="${y(up) + (right ? -8 : 17)}" text-anchor="${right ? 'start' : 'end'}">${escape(text)}</text>`;
    };
    const both = most != null && Math.abs(x(most) - x(asked)) < 12;
    const cell = (W - L - R) / 30;
    const refocus = draw(
      root,
      svg(
        W,
        H,
        `What the offer saves a year, by its price a ${unit}`,
        gridY(ticks(y0, y1, 4), y, L, W - R) +
          ticks(0, far, W < 420 ? 3 : 5)
            .map(v => `<text x="${x(v)}" y="${H - 20}" text-anchor="middle">${cash(v)}</text>`)
            .join('') +
          `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">price a unit</text>` +
          `<path d="M${L} ${y(0)}H${W - R}" stroke="${INK}" stroke-opacity=".55"/>` +
          `<path d="${line(points.map(p => [x(p.price), y(p.saves)]))}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>` +
          (most != null
            ? `<circle cx="${x(most)}" cy="${y(0)}" r="5" fill="${SURFACE}" stroke="${INK}" stroke-width="2"/>${both ? '' : name(most, 0, `worth it up to ${price(most, 2)}`, 'left')}`
            : '') +
          `<circle cx="${x(asked)}" cy="${y(at(asked))}" r="6" fill="${INK}" stroke="${SURFACE}" stroke-width="2"/>${name(asked, at(asked), both ? `asked ${price(asked, 2)}, the limit` : `asked ${price(asked, 2)}`, 'right')}` +
          Array.from({ length: 30 }, (_, i) =>
            hot(i, cash(((i + 0.5) * far) / 30), L + i * cell, T, cell, H - T - B),
          ).join(''),
      ),
    );
    hover(root, i => {
      const v = ((i + 0.5) * far) / 30;
      const s = at(v);
      return `<b>At ${price(v, 2)} a unit</b><br>${money(Math.abs(s))} a year ${s >= 0 ? 'less than without it' : 'more than without it'}`;
    });
    refocus();
  }

  /* ---------------- cost per unit against volume, for a few ways of doing the same ---------------- */
  // ways: { name, color, fixed, each, most }: a yearly cost, a cost per unit, and the most it can handle
  function breakEven(root, ways, volume, { unit, format }) {
    const [W, H] = size(root);
    const [L, R, T, B] = [44, 104, 10, 36];
    const far = Math.max(...ways.map(w => w.most));
    const cost = (w, v) => w.fixed / v + w.each;
    const low = Math.min(...ways.map(w => cost(w, w.most)));
    const [y0, y1] = [0, Math.max(low * 3, Math.min(...ways.map(w => cost(w, Math.max(volume, far * 0.05)))) * 1.25)];
    const x = v => L + ((W - L - R) * v) / far;
    const y = v => T + (H - T - B) * (1 - (Math.min(v, y1) - y0) / (y1 - y0));
    const steps = 90;
    const at = i => (far * (i + 1)) / steps;
    const curveOf = w =>
      line(
        Array.from({ length: steps }, (_, i) => at(i))
          .filter(v => v <= w.most * 1.0001 && cost(w, v) <= y1)
          .map(v => [x(v), y(cost(w, v))]),
      );
    // names at the right ends, moved apart where the lines end close together
    const ends = ways.map(w => ({ w, y: y(cost(w, w.most)) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + 15);
    const over = Math.max(0, ends[ends.length - 1].y - (H - B - 2));
    const cell = (W - L - R) / 30;
    const cheapest = v => ways.filter(w => v <= w.most * 1.0001).sort((a, b) => cost(a, v) - cost(b, v))[0];
    const refocus = draw(
      root,
      svg(
        W,
        H,
        `Cost per unit by yearly volume for ${ways.map(w => w.name).join(', ')}`,
        gridY(ticks(y0, y1, 3), y, L, W - R, v => price(v, y1 < 8 ? 1 : 0)) +
          ticks(0, far, W < 420 ? 2 : 4)
            .map(v => `<text x="${x(v)}" y="${H - 20}" text-anchor="middle">${format(v)}</text>`)
            .join('') +
          `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">${escape(unit)} a year</text>` +
          (volume
            ? `<path d="M${x(volume)} ${T}V${H - B}" stroke="${INK}" stroke-width="1" stroke-dasharray="3 3"/><text class="strong" x="${x(volume) + (x(volume) > W - R - 65 ? -5 : 5)}" y="${T + 9}" text-anchor="${x(volume) > W - R - 65 ? 'end' : 'start'}">this plan</text>`
            : '') +
          ways
            .map(
              w =>
                `<path d="${curveOf(w)}" fill="none" stroke="${w.color}" stroke-width="2"/><circle cx="${x(w.most)}" cy="${y(cost(w, w.most))}" r="3.5" fill="${w.color}" stroke="${SURFACE}" stroke-width="1.5"/>`,
            )
            .join('') +
          ends
            .map(
              ({ w, y: to }) =>
                `<path d="M${W - R + 9} ${to - over}h8" stroke="${w.color}" stroke-width="2.5"/><text class="strong" x="${W - R + 21}" y="${to - over + 4}">${escape(w.name)}</text>`,
            )
            .join('') +
          Array.from({ length: 30 }, (_, i) =>
            hot(i, `${format(((i + 0.5) * far) / 30)} ${unit}`, L + i * cell, T, cell, H - T - B),
          ).join(''),
      ),
    );
    hover(root, i => {
      const v = ((i + 0.5) * far) / 30;
      const best = cheapest(v);
      return `<b>${number(v)} ${escape(unit)} a year</b><br>${ways
        .map(w =>
          v > w.most
            ? `${escape(w.name)}: too small`
            : `${escape(w.name)}: ${price(cost(w, v), 2)}${w === best ? ', the cheapest' : ''}`,
        )
        .join('<br>')}`;
    });
    refocus();
  }

  /* ---------------- what a tariff costs, from none to twice as much ---------------- */
  // steps: [{ points, pay, same }]; now: the tariff in effect
  function climb(root, steps, { now }) {
    const [W, H] = size(root);
    const [L, R, T, B] = [50, 118, 14, 36];
    const far = steps.at(-1).points;
    const high = Math.max(1, ...steps.map(s => s.pay)) * 1.04;
    const x = v => L + ((W - L - R) * v) / far;
    const y = v => T + (H - T - B) * (1 - v / high);
    const lines = [
      ['Keep buying', 'pay', '#8b939e'],
      ['Switch suppliers', 'same', BLUE],
    ];
    const path = k => line(steps.map(s => [x(s.points), y(s[k])]));
    const [first, second] = lines.map(([, k]) => y(steps.at(-1)[k]));
    const ends = [first, Math.min(Math.max(second, first + 15), H - B)];
    const cell = (x(far) - x(0)) / (steps.length - 1);
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'What the tariff adds a year, by its size',
        gridY(ticks(0, high, 3), y, L, W - R) +
          ticks(0, far, W < 420 ? 2 : 4)
            .map(v => `<text x="${x(v)}" y="${H - 20}" text-anchor="middle">${v ? '+' : ''}${number(v)}</text>`)
            .join('') +
          `<text x="${(L + W - R) / 2}" y="${H - 4}" text-anchor="middle">points of tariff</text>` +
          `<path d="${path('pay')}L${steps
            .map(s => `${x(s.points).toFixed(1)} ${y(s.same).toFixed(1)}`)
            .reverse()
            .join('L')}Z" fill="${BLUE}" opacity=".12"/>` +
          `<path d="M${x(now)} ${T}V${H - B}" stroke="${INK}" stroke-dasharray="3 3"/><text class="strong" x="${x(now) - 5}" y="${T + 9}" text-anchor="end">this tariff</text>` +
          lines
            .map(
              ([, k, color]) =>
                `<path d="${path(k)}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round"/>`,
            )
            .join('') + // prettier-ignore
          lines
            .map(
              ([name, , color], i) =>
                `<path d="M${W - R + 5} ${ends[i]}h8" stroke="${color}" stroke-width="2.5"/><text class="strong" x="${W - R + 17}" y="${ends[i] + 4}">${name}</text>`,
            )
            .join('') +
          steps.map((s, i) => hot(i, `${s.points} points`, x(s.points) - cell / 2, T, cell, H - T - B)).join(''),
      ),
    );
    hover(root, i => {
      const s = steps[i];
      return `<b>${s.points ? `+${number(s.points)} points` : 'No new tariff'}</b><br>Keep buying as before: ${money(s.pay)}<br>Switch suppliers: ${money(s.same)}`;
    });
    refocus();
  }

  /* ---------------- a range per row: how cost spreads over many futures ---------------- */
  // rows: { name, low, median, high, tip, strong }
  function ranges(root, rows, { pick } = {}) {
    const W = Math.max(260, root.clientWidth);
    const [L, R, T, row] = [Math.min(150, W * 0.3), 18, 4, 34];
    const H = T + rows.length * row + 22;
    const low = Math.min(...rows.map(r => r.low));
    const high = Math.max(...rows.map(r => r.high));
    const pad = (high - low) * 0.04 || 1;
    const x = v => L + ((W - L - R) * (v - low + pad)) / (high - low + pad * 2);
    const marks = ticks(low, high, 4);
    const text = axis(marks);
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'Range of yearly cost',
        marks
          .map(
            v =>
              `<line x1="${x(v)}" x2="${x(v)}" y1="${T}" y2="${H - 20}" stroke="${GRID}"/><text x="${x(v)}" y="${H - 5}" text-anchor="middle">${text(v)}</text>`,
          )
          .join('') +
          rows
            .map((r, i) => {
              const y = T + row * i + row / 2;
              return (
                `<text class="${r.strong ? 'strong' : ''}" x="${L - 10}" y="${y + 4}" text-anchor="end">${escape(r.name)}</text>` +
                `<rect x="${x(r.low)}" y="${y - 5}" width="${Math.max(2, x(r.high) - x(r.low))}" height="10" rx="4" fill="${BLUE}" opacity="${r.strong ? 0.95 : 0.5}"/>` +
                `<circle cx="${x(r.median)}" cy="${y}" r="5" fill="${INK}" stroke="${SURFACE}" stroke-width="2"/>${hot(i, r.name, 0, y - row / 2, W, row, pick)}`
              );
            })
            .join(''),
      ),
    );
    hover(root, i => rows[i].tip, pick && (i => pick(rows[i])));
    refocus();
  }

  /* ---------------- how far things may move ---------------- */
  // rows: { label, low, high, ends: [low, high] }: from and until how many percent nothing changes, and whether
  // something does beyond that
  function holds(root, rows, most = 50) {
    const W = Math.max(240, root.clientWidth);
    const [L, R, T] = [16, 16, 8];
    const row = Math.min(64, Math.max(48, ((root.clientHeight || 170) - T - 22) / rows.length));
    const H = T + rows.length * row + 22;
    const x = v => L + ((W - L - R) * (v + most)) / (2 * most);
    const sign = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + '%';
    const text = r =>
      `${r.label}: nothing changes from ${sign(r.low)} to ${sign(r.high)}${r.ends.every(Boolean) ? '' : r.ends[0] || r.ends[1] ? `, or further ${r.ends[0] ? 'up' : 'down'}` : ', or further'}`;
    const refocus = draw(
      root,
      svg(
        W,
        H,
        'How far volume and freight prices may move before other warehouses are better',
        [-most, -most / 2, 0, most / 2, most]
          .map(
            v =>
              `<line x1="${x(v)}" x2="${x(v)}" y1="${T}" y2="${H - 20}" stroke="${v ? GRID : INK}" ${v ? '' : 'stroke-opacity=".6"'}/><text x="${x(v)}" y="${H - 5}" text-anchor="${v === -most ? 'start' : v === most ? 'end' : 'middle'}"${v === -most ? ` dx="${-L + 2}"` : v === most ? ` dx="${R - 2}"` : ''}>${v ? sign(v) : 'now'}</text>`,
          )
          .join('') +
          rows
            .map((r, i) => {
              const y = T + row * i;
              const [a, b] = [x(r.low), x(r.high)];
              const bar = y + row / 2 + 2;
              // the numbers stand inside the bar's ends where there is room, and just outside where there is not
              const inside = b - a > 110;
              const end = (v, at, left) =>
                `<text class="strong" x="${at + (left === inside ? 8 : -8)}" y="${bar + 4.5}" text-anchor="${left === inside ? 'start' : 'end'}"${inside ? ' style="fill:#fff"' : ''}>${sign(v)}</text>`;
              return (
                `<text class="strong" x="${L}" y="${y + 13}">${escape(r.label)}</text>` +
                `<rect x="${L}" y="${bar - 9}" width="${W - L - R}" height="18" rx="4" fill="${GRID}"/>` +
                `<rect x="${a}" y="${bar - 9}" width="${Math.max(3, b - a)}" height="18" rx="4" fill="${BLUE}"/>` +
                `<line x1="${x(0)}" x2="${x(0)}" y1="${bar - 12}" y2="${bar + 12}" stroke="${INK}" stroke-width="2"/>` +
                (r.low < 0 ? end(r.low, a, true) : '') +
                (r.high > 0 ? end(r.high, b, false) : '') +
                hot(i, text(r), 0, y, W, row)
              );
            })
            .join(''),
      ),
    );
    hover(root, i => escape(text(rows[i])));
    refocus();
  }

  /* ---------------- which assumption moves the cost most ---------------- */
  // rows: { label, low, high, note, tip }: change in cost when the assumption is lower and higher
  function tornado(root, rows, by) {
    const W = Math.max(280, root.clientWidth);
    const [L, R, T, row] = [Math.max(...rows.map(r => r.label.length)) * 6.6 + 14, 6, 22, 26];
    const H = T + rows.length * row + 4;
    const most = Math.max(1, ...rows.flatMap(r => [Math.abs(r.low), Math.abs(r.high)]));
    const mid = L + (W - L - R) / 2;
    const reach = (W - L - R) / 2 - 46;
    const bar = (v, y, color) => {
      const w = (Math.abs(v) / most) * reach;
      const side = v < 0 ? -1 : 1;
      return (
        `<rect x="${v < 0 ? mid - w - 1 : mid + 1}" y="${y}" width="${Math.max(0, w)}" height="13" rx="3" fill="${color}"/>` +
        (Math.abs(v) > 500
          ? `<text x="${mid + side * (w + 6)}" y="${y + 11}" text-anchor="${v < 0 ? 'end' : 'start'}">${money(v, true)}</text>`
          : '')
      );
    };
    draw(
      root,
      svg(
        W,
        H,
        'Effect of each assumption on cost',
        `<line x1="${mid}" x2="${mid}" y1="${T - 2}" y2="${H}" stroke="#4a505a"/>` +
          `<rect x="${mid - 86}" y="3" width="10" height="10" rx="2" fill="#8dbff2"/><text x="${mid - 71}" y="12">${by}% lower</text><rect x="${mid + 12}" y="3" width="10" height="10" rx="2" fill="${BLUE}"/><text x="${mid + 27}" y="12">${by}% higher</text>` +
          rows
            .map((r, i) => {
              const y = T + row * i + 5;
              // both changes can push the cost the same way: then the larger one is drawn and the tip tells both
              const same = Math.sign(r.low) === Math.sign(r.high);
              const big = Math.abs(r.low) > Math.abs(r.high) ? 'low' : 'high';
              return (
                `<text class="strong" x="${L - 10}" y="${y + 11}" text-anchor="end">${escape(r.label)}</text>` +
                (same && big === 'high' ? '' : bar(r.low, y, '#8dbff2')) +
                (same && big === 'low' ? '' : bar(r.high, y, BLUE)) +
                hot(i, r.label, 0, y - 6, W, row)
              );
            })
            .join(''),
      ),
    );
    hover(root, i => rows[i].tip);
  }

  /* ---------------- what goes up and what goes down ---------------- */
  // rows: { label, value, tip }
  function changes(root, rows, label) {
    const W = Math.max(280, root.clientWidth);
    const [L, R, row] = [Math.min(170, W * 0.38), 8, 24];
    const H = rows.length * row + 4;
    const room = W - L - R - 116; // both ends keep space for a number
    const low = Math.max(0, ...rows.map(r => -r.value));
    const span = low + Math.max(0, ...rows.map(r => r.value)) || 1;
    const zero = L + 58 + (room * low) / span;
    draw(
      root,
      svg(
        W,
        H,
        label,
        `<line x1="${zero}" x2="${zero}" y1="0" y2="${H}" stroke="#4a505a"/>` +
          rows
            .map((r, i) => {
              const y = row * i + 5;
              const w = (room * Math.abs(r.value)) / span;
              const less = r.value < 0;
              return (
                `<text class="strong" x="${L - 10}" y="${y + 11}" text-anchor="end">${escape(r.label)}</text>` +
                `<rect x="${less ? zero - w - 1 : zero + 1}" y="${y}" width="${Math.max(0.5, w)}" height="13" rx="3" fill="${less ? GREEN : ORANGE}"/>` +
                `<text x="${less ? zero - w - 6 : zero + w + 6}" y="${y + 11}" text-anchor="${less ? 'end' : 'start'}">${money(r.value, true)}</text>` +
                hot(i, `${r.label} ${money(r.value, true)}`, 0, y - 5, W, row)
              );
            })
            .join(''),
      ),
    );
    hover(root, i => rows[i].tip || `<b>${escape(rows[i].label)}</b><br>${money(rows[i].value, true)} a year`);
  }

  /* ---------------- a line through the days of a live run ---------------- */
  // values: one per day so far; days: the whole year
  function timeline(root, values, { days, low = 0, high, format, label, bands = [] }) {
    const [W, H] = size(root);
    const [L, R, T, B] = [44, 6, 8, 18];
    const most = high ?? Math.max(...values) * 1.1;
    const top = most > low ? most : low + 3; // nothing but zeros so far
    const x = d => L + ((W - L - R) * d) / days;
    const y = v => T + (H - T - B) * (1 - (Math.max(low, Math.min(top, v)) - low) / (top - low));
    const path = line(values.map((v, i) => [x(i + 1), y(v)]));
    draw(
      root,
      svg(
        W,
        H,
        label,
        bands
          .map(
            b =>
              `<rect x="${x(b.from)}" y="${T}" width="${Math.max(2, x(b.to) - x(b.from))}" height="${H - T - B}" fill="#f18a59" opacity=".13"/>`,
          )
          .join('') +
          gridY(ticks(low, top, 3), y, L, W - R, format) +
          MONTHS.map((m, i) =>
            i % (W < 420 ? 3 : 1) ? '' : `<text x="${x((i * days) / 12)}" y="${H - 4}">${m}</text>`,
          ).join('') +
          (values.length > 1
            ? `<path d="${path}" fill="none" stroke="${BLUE}" stroke-width="2" stroke-linejoin="round"/>`
            : '') +
          (values.length
            ? `<circle cx="${x(values.length)}" cy="${y(values[values.length - 1])}" r="4.5" fill="${INK}" stroke="${SURFACE}" stroke-width="2"/>`
            : ''),
      ),
    );
  }

  return {
    escape,
    short,
    number,
    money,
    price,
    percent,
    listed,
    ticks,
    axis,
    curve,
    cash,
    bars,
    stacked,
    year,
    columns,
    tradeoff,
    breakEven,
    climb,
    offer,
    holds,
    ranges,
    tornado,
    changes,
    timeline,
    MONTHS,
    BLUE,
    ORANGE,
    GREEN,
    AMBER,
  };
})();
if (typeof module !== 'undefined') module.exports = CHARTS;
