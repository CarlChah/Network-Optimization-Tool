// Small SVG charts and number formats. Each chart draws into an element and calls back when a mark is picked.
const CHARTS = (() => {
  const escape = s =>
    String(s ?? '').replace(
      /[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
    );
  const number = (v, digits = 0) =>
    v == null || !isFinite(v)
      ? '–'
      : Number(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  function money(v, sign = false) {
    if (v == null || !isFinite(v)) return '–';
    const a = Math.abs(v),
      s =
        a >= 1e9
          ? (a / 1e9).toFixed(2) + 'B'
          : a >= 1e6
            ? (a / 1e6).toFixed(1) + 'M'
            : a >= 1e3
              ? (a / 1e3).toFixed(0) + 'k'
              : a.toFixed(0);
    return (v < 0 && s !== '0' ? '−' : sign && s !== '0' ? '+' : '') + '$' + s;
  }
  const ticks = (low, high, count = 4) => {
    const raw = (high - low || 1) / count,
      mag = 10 ** Math.floor(Math.log10(raw)),
      step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw),
      out = [];
    for (let v = Math.ceil(low / step - 1e-9) * step; v <= high + step * 1e-6; v += step) out.push(v);
    return out;
  };

  // one tooltip for every chart, next to the pointer or the focused mark
  let tip = null;
  function hover(root, html, pick) {
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'tip';
      tip.style.position = 'fixed';
      tip.hidden = true;
      document.body.append(tip);
    }
    const show = (el, x, y) => {
      tip.innerHTML = html(+el.dataset.i);
      tip.hidden = false;
      const w = tip.offsetWidth,
        h = tip.offsetHeight;
      tip.style.left = Math.max(6, Math.min(innerWidth - w - 6, x + 12)) + 'px';
      tip.style.top = Math.max(6, y - h - 10) + 'px';
    };
    for (const el of root.querySelectorAll('[data-i]')) {
      el.addEventListener('pointermove', e => show(el, e.clientX, e.clientY));
      el.addEventListener('pointerleave', () => {
        tip.hidden = true;
      });
      el.addEventListener('focus', () => {
        if (!el.matches(':focus-visible')) return;
        const r = el.getBoundingClientRect();
        show(el, r.left + r.width / 2, r.top + 10);
      });
      el.addEventListener('blur', () => {
        tip.hidden = true;
      });
      el.addEventListener('click', () => {
        tip.hidden = true;
        pick(+el.dataset.i);
      });
      el.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          tip.hidden = true;
          pick(+el.dataset.i);
        }
      });
    }
  }
  // redrawing replaces the marks, so hand keyboard focus to the new copy of the focused one
  function draw(root, svg) {
    const i =
      root.contains(document.activeElement) && document.activeElement.matches(':focus-visible')
        ? document.activeElement.dataset.i
        : null;
    root.innerHTML = svg;
    if (tip) tip.hidden = true;
    return () => {
      if (i != null) {
        const el = root.querySelector(`[data-i="${i}"]`);
        if (el) el.focus();
      }
    };
  }

  // cost against the number of sites
  function curve(root, points, current, pick) {
    const W = Math.max(260, root.clientWidth),
      H = 210,
      L = 52,
      R = 16,
      T = 24,
      B = 34;
    const lows = points.map(p => p.cost),
      low = Math.min(...lows),
      high = Math.max(...lows),
      pad = (high - low) * 0.12 || high * 0.02 || 1,
      y0 = low - pad * 2.2,
      y1 = high + pad;
    const n0 = points[0].n,
      n1 = points[points.length - 1].n,
      x = n => L + (W - L - R) * (n1 === n0 ? 0.5 : (n - n0) / (n1 - n0)),
      y = v => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
    const best = points.reduce((a, b) => (b.cost < a.cost ? b : a)),
      digits = Math.max(0, Math.min(2, Math.ceil(-Math.log10((y1 - y0) / 1e6 / 4)))),
      axis = v => (high >= 1e6 ? '$' + (v / 1e6).toFixed(digits) + 'M' : money(v)),
      slot = points.length > 1 ? x(points[1].n) - x(points[0].n) : 60;
    const refocus = draw(
      root,
      `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="group" aria-label="Yearly cost by number of sites">
      ${ticks(y0, y1)
        .map(
          v =>
            `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#26282d"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${axis(v)}</text>`,
        )
        .join('')}
      <path d="${points.map((p, i) => (i ? 'L' : 'M') + x(p.n) + ' ' + y(p.cost)).join('')}" fill="none" stroke="#338ced" stroke-width="2" stroke-linejoin="round"/>
      ${points.map(p => `<circle cx="${x(p.n)}" cy="${y(p.cost)}" r="${p.n === current ? 7 : 4.5}" fill="${p.n === current ? '#ecebe8' : '#338ced'}" stroke="#141518" stroke-width="2"/><text class="${p.n === current ? 'strong' : ''}" x="${x(p.n)}" y="${H - 14}" text-anchor="middle">${p.n}</text>`).join('')}
      <text class="strong" x="${Math.max(L + 30, Math.min(W - R - 30, x(best.n)))}" y="${y(best.cost) + 22}" text-anchor="middle">Lowest cost</text>
      ${points.map((p, i) => `<rect class="hot" data-i="${i}" tabindex="0" role="button" aria-label="${p.n} sites, ${money(p.cost)} a year" x="${x(p.n) - slot / 2}" y="${T - 10}" width="${slot}" height="${H - T}" fill="transparent"/>`).join('')}
    </svg>`,
    );
    hover(
      root,
      i => {
        const p = points[i];
        return `<b>${p.n} site${p.n > 1 ? 's' : ''}</b><br>${money(p.cost)} a year (${money(p.cost - best.cost, true)} vs the lowest)<br>${number(p.days, 1)} days on average<br>${p.open.map(s => escape(s.replace(/^DC /, ''))).join(', ')}`;
      },
      i => pick(points[i].n),
    );
    refocus();
  }

  // cost by month, with the part lost to undelivered orders on top and the months each event covers above
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function year(root, months, bands, current, pick) {
    const W = Math.max(280, root.clientWidth),
      L = 48,
      R = 4,
      top = 10 + bands.length * 20,
      H = top + 142,
      B = 24,
      slot = (W - L - R) / 12,
      bar = Math.min(24, slot * 0.6);
    const lost = m => (m.terms.find(t => t.label === 'Lost sales') || { cost: 0 }).cost,
      high = Math.max(1, ...months.map(m => m.cost)),
      y = v => top + (H - top - B) * (1 - v / (high * 1.05));
    const column = (x, a, b, color, round) => {
      const h = Math.max(0, y(a) - y(b));
      if (h < 0.5) return '';
      const r = round ? Math.min(4, h) : 0;
      return `<path d="M${x} ${y(a)}V${y(b) + r}q0 ${-r} ${r} ${-r}H${x + bar - r}q${r} 0 ${r} ${r}V${y(a)}Z" fill="${color}"/>`;
    };
    const refocus = draw(
      root,
      `<svg viewBox="0 0 ${W} ${H}" height="${H}" role="group" aria-label="Cost by month">
      ${bands
        .map((b, i) => {
          const x = L + slot * (b.from - 1),
            w = slot * (b.to - b.from + 1),
            fits = b.label.length * 6.4 < w - 12,
            right = x + w + 6 + b.label.length * 6.4 < W;
          return `<rect x="${x + 2}" y="${4 + i * 20}" width="${w - 4}" height="15" rx="4" fill="#33363d"/><text class="strong" style="font-weight:500" y="${15.5 + i * 20}" ${fits ? `x="${x + 8}"` : right ? `x="${x + w + 5}"` : `x="${x - 5}" text-anchor="end"`}>${escape(b.label)}</text>`;
        })
        .join('')}
      ${ticks(0, high * 1.05, 4)
        .map(
          v =>
            `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#26282d"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${money(v)}</text>`,
        )
        .join('')}
      ${months
        .map((m, i) => {
          const x = L + slot * i + (slot - bar) / 2,
            l = lost(m);
          return `<g opacity="${current && current !== i + 1 ? 0.45 : 1}">${column(x, 0, m.cost - l, '#338ced', l < high * 0.004)}${column(x, m.cost - l + (l ? high * 0.014 : 0), m.cost, '#f18a59', true)}</g><text class="${current === i + 1 ? 'strong' : ''}" x="${L + slot * (i + 0.5)}" y="${H - 7}" text-anchor="middle">${slot < 30 ? MONTHS[i][0] : MONTHS[i]}</text>`;
        })
        .join('')}
      ${months.map((m, i) => `<rect class="hot" data-i="${i}" tabindex="0" role="button" aria-label="${MONTHS[i]}, ${money(m.cost)}" x="${L + slot * i}" y="${top}" width="${slot}" height="${H - top}" fill="transparent"/>`).join('')}
    </svg>${months.some(m => lost(m) > 0) ? '<div class="legend"><span><i style="width:10px;height:10px;border-radius:2px;background:#338ced"></i>Cost to supply</span><span><i style="width:10px;height:10px;border-radius:2px;background:#f18a59"></i>Lost sales</span></div>' : ''}`,
    );
    hover(
      root,
      i => {
        const m = months[i],
          busiest = Object.entries(m.sites)
            .filter(([, s]) => s.open)
            .sort((a, b) => b[1].used - a[1].used)[0];
        return `<b>${MONTHS[i]}</b><br>${money(m.cost)}${lost(m) ? `, of which ${money(lost(m))} lost sales` : ''}<br>${number(m.served)} delivered${m.unmet ? `, ${number(m.unmet)} not delivered` : ''}${busiest ? `<br>Busiest: ${escape(busiest[0].replace(/^DC /, ''))}, ${number(busiest[1].used * 100)}% full` : ''}`;
      },
      i => pick(i + 1),
    );
    refocus();
  }
  return { escape, number, money, curve, year, MONTHS };
})();
