// Printed pages without a library: marks placed on a page (text, lines, shapes) become a PDF file with real text, or an
// SVG picture of the same page for the screen. Sizes are in points, y runs down from the top.
const PAPER = (() => {
  // widths of Helvetica in thousandths of its size, for the characters from space to ~ (from Adobe's font metrics)
  const PLAIN =
    '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584';
  const BOLD =
    '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584';
  const [plain, bold] = [PLAIN, BOLD].map(s => s.split(' ').map(Number));
  // the punctuation outside Latin-1 that the standard fonts do have: its code there, and both widths
  const EXTRA = {
    '–': [0x96, 556, 556],
    '—': [0x97, 1000, 1000],
    '‘': [0x91, 222, 278],
    '’': [0x92, 222, 278],
    '“': [0x93, 333, 500],
    '”': [0x94, 333, 500],
    '•': [0x95, 350, 350],
    '…': [0x85, 1000, 1000],
    '€': [0x80, 556, 556],
  };
  // what the fonts cannot write is written as close as it gets: a minus as a dash, Poznań as Poznan
  function tidy(text) {
    let out = '';
    for (const c of String(text).normalize('NFC')) {
      if (c === '−') out += '–';
      else if (c === '₂') out += '2';
      else if (c === 'ł' || c === 'Ł') out += c === 'ł' ? 'l' : 'L';
      else if (EXTRA[c] || (c >= ' ' && c <= '~') || (c >= '\u00a0' && c <= '\u00ff')) out += c;
      else out += c.normalize('NFD')[0] <= '~' && c.normalize('NFD')[0] >= ' ' ? c.normalize('NFD')[0] : '?';
    }
    return out;
  }
  function width(text, size, heavy = false) {
    let sum = 0;
    for (const c of tidy(text)) {
      if (EXTRA[c]) sum += EXTRA[c][heavy ? 2 : 1];
      else sum += (heavy ? bold : plain)[c.normalize('NFD').charCodeAt(0) - 32] ?? 556; // é is as wide as e
    }
    return (sum * size) / 1000;
  }

  /* ---------------- a page ---------------- */
  // runs of text in one paragraph: 'words' or ['words', true] for bold
  function page(W, H) {
    const marks = [];
    const put = m => (marks.push(m), m);
    const text = (x, y, s, { size = 9, heavy = false, color = '#15181d', align = 'left' } = {}) => {
      const t = tidy(s);
      const w = width(t, size, heavy);
      put({
        t: 'text',
        x: align === 'right' ? x - w : align === 'center' ? x - w / 2 : x,
        y,
        s: t,
        said: String(s), // as it was given, for files that can write any letter
        size,
        heavy,
        color,
      });
      return w;
    };
    // text that breaks into lines; returns where the next line would go
    const lines = (x, y, wide, runs, { size = 9, color = '#15181d', gap = 1.38 } = {}) => {
      const words = [].concat(runs).flatMap(run => {
        const [s, heavy] = Array.isArray(run) ? run : [run, false];
        return tidy(s)
          .split(/(?<= )/)
          .filter(Boolean)
          .map(w => ({ w, heavy }));
      });
      let at = 0;
      for (const { w, heavy } of words) {
        const full = width(w, size, heavy);
        if (at && at + width(w.trimEnd(), size, heavy) > wide) {
          at = 0;
          y += size * gap;
        }
        if (w.trim()) put({ t: 'text', x: x + at, y, s: w.trimEnd(), size, heavy, color });
        at += full;
      }
      return y + size * gap;
    };
    const path = (d, look) => put({ t: 'path', d, ...look });
    const line = (x0, y0, x1, y1, stroke = '#d5d9df', w = 0.6, dash) =>
      path([['M', x0, y0], ['L', x1, y1]], { stroke, w, dash }); // prettier-ignore
    const rect = (x, y, w, h, fill) => path([['M', x, y], ['L', x + w, y], ['L', x + w, y + h], ['L', x, y + h], ['Z']], { fill }); // prettier-ignore
    const K = 0.5523; // a circle out of four curves
    const circle = (x, y, r, look) =>
      path(
        [
          ['M', x + r, y],
          ['C', x + r, y + K * r, x + K * r, y + r, x, y + r],
          ['C', x - K * r, y + r, x - r, y + K * r, x - r, y],
          ['C', x - r, y - K * r, x - K * r, y - r, x, y - r],
          ['C', x + K * r, y - r, x + r, y - K * r, x + r, y],
          ['Z'],
        ],
        look,
      );
    // everything drawn by inside() is cut off at the edges of the box
    const clip = (x, y, w, h, inside) => {
      put({ t: 'clip', x, y, w, h });
      inside();
      put({ t: 'end' });
    };
    return { W, H, marks, text, lines, path, line, rect, circle, clip };
  }

  /* ---------------- on the screen ---------------- */
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const n = v => +v.toFixed(2);
  let clips = 0;
  function svg({ W, H, marks }) {
    const draw = m => {
      if (m.t === 'text')
        return `<text x="${n(m.x)}" y="${n(m.y)}" font-size="${m.size}"${m.heavy ? ' font-weight="700"' : ''} fill="${m.color}">${esc(m.s)}</text>`;
      if (m.t === 'clip')
        return `<clipPath id="paper${++clips}"><rect x="${m.x}" y="${m.y}" width="${m.w}" height="${m.h}"/></clipPath><g clip-path="url(#paper${clips})">`;
      if (m.t === 'end') return '</g>';
      const d = m.d.map(([c, ...v]) => c + v.map(n).join(' ')).join('');
      return `<path d="${d}" fill="${m.fill || 'none'}"${m.even ? ' fill-rule="evenodd"' : ''}${m.stroke ? ` stroke="${m.stroke}" stroke-width="${m.w || 1}" stroke-linejoin="round" stroke-linecap="${m.dash ? 'butt' : 'round'}"${m.dash ? ` stroke-dasharray="${m.dash.join(' ')}"` : ''}` : ''}/>`;
    };
    return `<svg viewBox="0 0 ${W} ${H}" font-family="Helvetica, Arial, 'Liberation Sans', sans-serif" xml:space="preserve">${marks.map(draw).join('')}</svg>`;
  }

  /* ---------------- as a file ---------------- */
  const rgb = hex => [1, 3, 5].map(i => n(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
  const string = s =>
    [...s]
      .map(c =>
        EXTRA[c]
          ? '\\' + EXTRA[c][0].toString(8)
          : /[\\()]/.test(c)
            ? '\\' + c
            : c > '~'
              ? '\\' + c.charCodeAt(0).toString(8)
              : c,
      ) // prettier-ignore
      .join('');
  function content({ H, marks }) {
    const out = [`1 0 0 -1 0 ${H} cm 1 j 1 J`];
    for (const m of marks) {
      if (m.t === 'text')
        out.push(`${rgb(m.color)} rg BT /F${m.heavy ? 2 : 1} ${m.size} Tf 1 0 0 -1 ${n(m.x)} ${n(m.y)} Tm (${string(m.s)}) Tj ET`); // prettier-ignore
      else if (m.t === 'clip') out.push(`q ${n(m.x)} ${n(m.y)} ${n(m.w)} ${n(m.h)} re W n`);
      else if (m.t === 'end') out.push('Q');
      else {
        if (m.fill) out.push(rgb(m.fill) + ' rg');
        if (m.stroke) out.push(`${rgb(m.stroke)} RG ${m.w || 1} w [${(m.dash || []).join(' ')}] 0 d`);
        const op = { M: 'm', L: 'l', C: 'c', Z: 'h' };
        for (const [c, ...v] of m.d) out.push(`${v.map(n).join(' ')} ${op[c]}`.trim());
        out.push(m.fill && m.stroke ? (m.even ? 'B*' : 'B') : m.fill ? (m.even ? 'f*' : 'f') : 'S');
      }
    }
    return out.join('\n');
  }
  // the file is plain ASCII, so the length of a string is its length in bytes
  function pdf(pages, title = '') {
    const objects = [];
    const add = body => objects.push(body); // returns the number of the object
    const catalog = add('');
    const tree = add('');
    const fonts = ['Helvetica', 'Helvetica-Bold'].map(f =>
      add(`<</Type/Font/Subtype/Type1/BaseFont/${f}/Encoding/WinAnsiEncoding>>`),
    );
    const kids = pages.map(p => {
      const body = content(p);
      const stream = add(`<</Length ${body.length}>>\nstream\n${body}\nendstream`);
      return add(
        `<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${p.W} ${p.H}]/Contents ${stream} 0 R/Resources<</Font<</F1 ${fonts[0]} 0 R/F2 ${fonts[1]} 0 R>>>>>>`,
      );
    });
    objects[catalog - 1] = `<</Type/Catalog/Pages ${tree} 0 R/Lang(en-US)/ViewerPreferences<</DisplayDocTitle true>>>>`;
    objects[tree - 1] = `<</Type/Pages/Count ${kids.length}/Kids[${kids.map(k => k + ' 0 R').join(' ')}]>>`;
    const info = add(`<</Title(${string(tidy(title))})/Producer(Network Optimization)>>`);
    let file = '%PDF-1.4\n';
    const starts = objects.map((body, i) => {
      const at = file.length;
      file += `${i + 1} 0 obj\n${body}\nendobj\n`;
      return at;
    });
    const table = file.length;
    file += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${starts.map(s => String(s).padStart(10, '0') + ' 00000 n \n').join('')}`;
    file += `trailer\n<</Size ${objects.length + 1}/Root ${catalog} 0 R/Info ${info} 0 R>>\nstartxref\n${table}\n%%EOF\n`;
    return Uint8Array.from(file, c => c.charCodeAt(0));
  }
  return { page, svg, pdf, width, tidy };
})();
if (typeof module !== 'undefined') module.exports = PAPER;
