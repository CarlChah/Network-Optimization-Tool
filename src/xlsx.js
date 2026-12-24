/* Minimal .xlsx reader and writer (no dependencies). Reader: deflate via DecompressionStream. Writer: stored zip. */
const XLSX_MIN = (() => {
  const CHECK = typeof UPLOAD_CHECK !== 'undefined' ? UPLOAD_CHECK : require('./validate.js');
  const td = new TextDecoder();
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
  const ent = s =>
    s.replace(/&(#x?[0-9a-fA-F]+|amp|lt|gt|quot|apos);/g, (m, e) =>
      e === 'amp'
        ? '&'
        : e === 'lt'
          ? '<'
          : e === 'gt'
            ? '>'
            : e === 'quot'
              ? '"'
              : e === 'apos'
                ? "'"
                : e[1] === 'x'
                  ? String.fromCodePoint(parseInt(e.slice(2), 16))
                  : String.fromCodePoint(parseInt(e.slice(1), 10)),
    );
  async function inflate(bytes) {
    const ds = new DecompressionStream('deflate-raw');
    const buf = await new Response(new Blob([bytes]).stream().pipeThrough(ds)).arrayBuffer();
    return new Uint8Array(buf);
  }
  async function unzip(ab) {
    const b = new Uint8Array(ab);
    let e = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--)
      if (u32(b, i) === 0x06054b50) {
        e = i;
        break;
      }
    if (e < 0) throw new Error('This file is not a valid .xlsx workbook.');
    const n = u16(b, e + 10);
    let p = u32(b, e + 16);
    const files = {};
    for (let k = 0; k < n; k++) {
      if (u32(b, p) !== 0x02014b50) break;
      const method = u16(b, p + 10),
        csize = u32(b, p + 20),
        nl = u16(b, p + 28),
        xl = u16(b, p + 30),
        cl = u16(b, p + 32),
        lo = u32(b, p + 42);
      const name = td.decode(b.subarray(p + 46, p + 46 + nl));
      const ds = lo + 30 + u16(b, lo + 26) + u16(b, lo + 28);
      files[name] = { method, data: b.subarray(ds, ds + csize) };
      p += 46 + nl + xl + cl;
    }
    return files;
  }
  async function text(files, name) {
    const f = files[name];
    if (!f) return null;
    return td.decode(f.method === 8 ? await inflate(f.data) : f.data);
  }
  const colIdx = ref => {
    let n = 0;
    for (const ch of ref) {
      const c = ch.charCodeAt(0);
      if (c < 65 || c > 90) break;
      n = n * 26 + (c - 64);
    }
    return n - 1;
  };
  async function read(ab) {
    const files = await unzip(ab);
    const wbx = await text(files, 'xl/workbook.xml');
    if (!wbx) throw new Error('Workbook part missing: is this an .xlsx file?');
    const rels = (await text(files, 'xl/_rels/workbook.xml.rels')) || '';
    const relMap = {};
    rels.replace(/<Relationship\b[^>]*>/g, m => {
      const id = /Id="([^"]+)"/.exec(m),
        t = /Target="([^"]+)"/.exec(m);
      if (id && t) relMap[id[1]] = t[1];
      return '';
    });
    const ssx = await text(files, 'xl/sharedStrings.xml');
    const ss = [];
    if (ssx)
      ssx.replace(/<si>([\s\S]*?)<\/si>/g, (m, inner) => {
        let s = '';
        inner.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (mm, t) => {
          s += t;
          return '';
        });
        ss.push(ent(s));
        return '';
      });
    const out = {};
    const sheetTags = wbx.match(/<sheet\b[^>]*>/g) || [];
    for (const tag of sheetTags) {
      const name = ent((/name="([^"]*)"/.exec(tag) || [])[1] || '');
      const rid = (/r:id="([^"]+)"/.exec(tag) || [])[1];
      let target = relMap[rid] || '';
      target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
      const xml = await text(files, 'xl/' + target);
      if (!xml) continue;
      const rows = [];
      const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
      let rm;
      while ((rm = rowRe.exec(xml))) {
        const cells = [];
        const cRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
        let cm;
        while ((cm = cRe.exec(rm[1]))) {
          const attrs = cm[1],
            body = cm[2] || '';
          const r = (/\br="([A-Z]+)\d+"/.exec(attrs) || [])[1];
          const t = (/\bt="([^"]+)"/.exec(attrs) || [])[1] || 'n';
          let v = null;
          if (t === 'inlineStr') {
            let s = '';
            body.replace(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g, (mm, x) => {
              s += x;
              return '';
            });
            v = ent(s);
          } else {
            const vm = /<v>([\s\S]*?)<\/v>/.exec(body);
            if (vm) {
              const raw = vm[1];
              v = t === 's' ? ss[+raw] : t === 'str' || t === 'e' ? ent(raw) : t === 'b' ? raw === '1' : +raw;
            }
          }
          if (v === '') v = null;
          if (r) cells[colIdx(r)] = v;
        }
        rows.push(cells);
      }
      const hi = CHECK.heading(rows);
      if (hi < 0) {
        out[name] = { headers: [], rows: [] };
        continue;
      }
      const headers = rows[hi].map(h => (h == null ? '' : String(h).trim()));
      const keys = headers.map((h, j) => (h && headers.indexOf(h) < j ? `${h} #${headers.slice(0, j + 1).filter(x => x === h).length}` : h)); // prettier-ignore
      const objs = [];
      for (let i = hi + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || !r.some(v => v != null)) continue;
        const o = {};
        keys.forEach((h, j) => {
          if (h) o[h] = r[j] === undefined ? null : r[j];
        });
        objs.push(o);
      }
      out[name] = { headers: headers.filter(Boolean), rows: objs };
    }
    return out;
  }
  // ---------- writer ----------
  const CRC = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const crc32 = b => {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const te = new TextEncoder();
  const esc = s =>
    String(s)
      .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  const colName = i => {
    let s = '';
    i++;
    while (i > 0) {
      const m = (i - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      i = Math.floor((i - 1) / 26);
    }
    return s;
  };
  function zip(entries) {
    const parts = [],
      cds = [];
    let off = 0;
    for (const { name, data } of entries) {
      const nb = te.encode(name),
        crc = crc32(data),
        h = new Uint8Array(30 + nb.length),
        dv = new DataView(h.buffer);
      dv.setUint32(0, 0x04034b50, true);
      dv.setUint16(4, 20, true);
      dv.setUint16(6, 0x0800, true);
      dv.setUint16(8, 0, true);
      dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true);
      dv.setUint32(22, data.length, true);
      dv.setUint16(26, nb.length, true);
      h.set(nb, 30);
      parts.push(h, data);
      const c = new Uint8Array(46 + nb.length),
        cv = new DataView(c.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nb.length, true);
      cv.setUint32(42, off, true);
      c.set(nb, 46);
      cds.push(c);
      off += h.length + data.length;
    }
    const cdSize = cds.reduce((a, c) => a + c.length, 0),
      end = new Uint8Array(22),
      ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true);
    ev.setUint32(16, off, true);
    const all = [...parts, ...cds, end],
      total = all.reduce((a, p) => a + p.length, 0),
      outb = new Uint8Array(total);
    let q = 0;
    for (const p of all) {
      outb.set(p, q);
      q += p.length;
    }
    return outb;
  }
  // looks a cell of a grid can have: [font, fill, border, number format, alignment]
  const LOOKS = {
    title: [2, 0, 0, 0],
    bold: [3, 0, 0, 0],
    boldRight: [3, 0, 0, 0, 'right'],
    boldMoney: [3, 0, 0, 166],
    right: [0, 0, 0, 0, 'right'],
    note: [4, 0, 0, 0, 'indent'],
    head: [1, 2, 0, 0],
    headRight: [1, 2, 0, 0, 'right'],
    money: [0, 0, 0, 166],
    sum: [3, 0, 1, 166],
    pct: [0, 0, 0, 9],
    factor: [0, 0, 0, 167],
    ratio: [3, 0, 0, 168],
    inputPct: [5, 3, 2, 9],
    wrap: [0, 0, 0, 0, 'wrap'],
  };
  const styleOf = Object.fromEntries(Object.keys(LOOKS).map((k, i) => [k, i + 6]));
  const looks = Object.values(LOOKS)
    .map(
      ([font, fill, border, format, align]) =>
        `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"${align ? ` applyAlignment="1"><alignment ${align === 'wrap' ? 'wrapText="1" vertical="top"' : align === 'indent' ? 'horizontal="left" indent="1"' : `horizontal="${align}"`}/></xf>` : '/>'}`,
    )
    .join('');
  // one line over months, drawn by the spreadsheet itself from the cells it points at
  function chartXml({ title, sheet, cats, values, points }) {
    const at = ref => `'${esc(sheet)}'!${ref}`;
    const cache = list =>
      `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${list.length}"/>${list.map((v, i) => `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache>`;
    const small = '<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900"><a:solidFill><a:srgbClr val="595959"/></a:solidFill></a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>'; // prettier-ignore
    const axis = (id, other, pos, more) =>
      `<c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="${pos}"/>${more}<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="low"/><c:spPr><a:ln w="9525"><a:solidFill><a:srgbClr val="A6A6A6"/></a:solidFill></a:ln></c:spPr>${small}<c:crossAx val="${other}"/>`;
    const named = text => `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="900" b="0"/></a:pPr><a:r><a:rPr lang="en-US" sz="900" b="0"/><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`; // prettier-ignore
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1100" b="1"/></a:pPr><a:r><a:rPr lang="en-US" sz="1100" b="1"/><a:t>${esc(title)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/><c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/><c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>Added up</c:v></c:tx><c:spPr><a:ln w="25400" cap="rnd"><a:solidFill><a:srgbClr val="1F6FC9"/></a:solidFill><a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker><c:cat><c:numRef><c:f>${at(cats)}</c:f>${cache(points.map((_, i) => i + 1))}</c:numRef></c:cat><c:val><c:numRef><c:f>${at(values)}</c:f>${cache(points)}</c:numRef></c:val><c:smooth val="0"/></c:ser><c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart><c:catAx>${axis(111, 222, 'b', named('Months from the decision'))}<c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="6"/><c:noMultiLvlLbl val="0"/></c:catAx><c:valAx>${axis(222, 111, 'l', '<c:majorGridlines><c:spPr><a:ln w="6350"><a:solidFill><a:srgbClr val="E3E3E3"/></a:solidFill></a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="$#,##0" sourceLinked="0"/>')}<c:crosses val="autoZero"/><c:crossBetween val="midCat"/></c:valAx></c:plotArea><c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart></c:chartSpace>`;
  }
  const drawingXml = ([x0, y0, x1, y1]) => {
    const spot = (tag, x, y) => `<xdr:${tag}><xdr:col>${x}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${y}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${tag}>`; // prettier-ignore
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><xdr:twoCellAnchor>${spot('from', x0, y0)}${spot('to', x1, y1)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="2" name="Chart 1"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart"><c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor></xdr:wsDr>`;
  };
  // sheets: [{name, headers:[...], rows:[[...]], widths:[...], formats:{colIndex:'int'|'dec'|'pct'|'dec2'}}]
  // or, with formulas and looks: [{name, widths, freeze: rows, grid: [[{v: value, f: formula, s: look}]], chart}]
  function gridXml(sh, i, ct) {
    const cell = (c, x, y) => {
      if (!c || ((c.v === '' || c.v == null) && !c.s)) return '';
      const at = `r="${colName(x)}${y + 1}"${c.s ? ` s="${styleOf[c.s]}"` : ''}`;
      const f = c.f ? `<f>${esc(c.f)}</f>` : '';
      if (typeof c.v === 'number' && isFinite(c.v)) return `<c ${at}>${f}<v>${c.v}</v></c>`;
      if (c.v === '' || c.v == null) return `<c ${at}/>`;
      return f ? `<c ${at} t="str">${f}<v>${esc(c.v)}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`; // prettier-ignore
    };
    const rows = sh.grid.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cell(c, x, y)).join('')}</row>`).join('');
    const cols = sh.widths.map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`).join('');
    const pane = sh.freeze ? `<pane ySplit="${sh.freeze}" topLeftCell="A${sh.freeze + 1}" activePane="bottomLeft" state="frozen"/>` : ''; // prettier-ignore
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView${sh.freeze ? '' : ' showGridLines="0"'} workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}>${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="13"/><cols>${cols}</cols><sheetData>${rows}</sheetData><pageSetup orientation="landscape" fitToHeight="0"/>${sh.chart ? '<drawing r:id="rId1"/>' : ''}</worksheet>`;
    const out = [{ name: `xl/worksheets/sheet${i + 1}.xml`, data: te.encode(xml) }];
    if (sh.chart) {
      const k = i + 1;
      const link = (type, to) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${to}"/></Relationships>`; // prettier-ignore
      ct.push(
        `<Override PartName="/xl/drawings/drawing${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/><Override PartName="/xl/charts/chart${k}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>`,
      );
      for (const [name, data] of [
        [`xl/worksheets/_rels/sheet${k}.xml.rels`, link('drawing', `../drawings/drawing${k}.xml`)],
        [`xl/drawings/drawing${k}.xml`, drawingXml(sh.chart.at)],
        [`xl/drawings/_rels/drawing${k}.xml.rels`, link('chart', `../charts/chart${k}.xml`)],
        [`xl/charts/chart${k}.xml`, chartXml(sh.chart)],
      ])
        out.push({ name, data: te.encode(data) });
    }
    return out;
  }
  function write(sheets) {
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="5"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="0.0%"/><numFmt numFmtId="166" formatCode="$#,##0;-$#,##0"/><numFmt numFmtId="167" formatCode="0.000"/><numFmt numFmtId="168" formatCode="$0.00"/></numFmts><fonts count="6"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><sz val="9"/><color rgb="FF6B6B6B"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FF1F3FBF"/><name val="Arial"/></font></fonts><fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3A5F"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF6CC"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="3"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top style="thin"><color rgb="FF8C8C8C"/></top><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFD9C36A"/></left><right style="thin"><color rgb="FFD9C36A"/></right><top style="thin"><color rgb="FFD9C36A"/></top><bottom style="thin"><color rgb="FFD9C36A"/></bottom><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${6 + Object.keys(LOOKS).length}"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf><xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>${looks}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const FMT = { int: 2, dec: 3, pct: 4, dec2: 5 };
    const entries = [];
    const ct = [
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ];
    let wbs = '',
      wrels = '';
    sheets.forEach((sh, i) => {
      ct.push(
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
      );
      wbs += `<sheet name="${esc(sh.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`;
      wrels += `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`;
      if (sh.grid) return entries.push(...gridXml(sh, i, ct));
      const cols = (sh.widths || sh.headers.map(h => Math.max(10, Math.min(48, String(h).length + 3))))
        .map((w, j) => `<col min="${j + 1}" max="${j + 1}" width="${w}" customWidth="1"/>`)
        .join('');
      let rowsXml = '';
      const all = [sh.headers, ...sh.rows];
      all.forEach((r, ri) => {
        let cx = '';
        r.forEach((v, ci) => {
          if (v === null || v === undefined || v === '') return;
          const ref = colName(ci) + (ri + 1);
          if (ri === 0) {
            cx += `<c r="${ref}" t="inlineStr" s="1"><is><t>${esc(v)}</t></is></c>`;
            return;
          }
          if (typeof v === 'number' && isFinite(v)) {
            const f = sh.formats && sh.formats[ci];
            cx += `<c r="${ref}"${f ? ` s="${FMT[f]}"` : ''}><v>${v}</v></c>`;
          } else cx += `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        });
        rowsXml += `<row r="${ri + 1}"${ri === 0 ? ' ht="30" customHeight="1"' : ''}>${cx}</row>`;
      });
      const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetViews><sheetView workbookViewId="0"${i === 0 ? ' tabSelected="1"' : ''}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="13"/><cols>${cols}</cols><sheetData>${rowsXml}</sheetData></worksheet>`;
      entries.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: te.encode(xml) });
    });
    ct.push('</Types>');
    entries.unshift(
      { name: '[Content_Types].xml', data: te.encode(ct.join('')) },
      {
        name: '_rels/.rels',
        data: te.encode(
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        ),
      },
      {
        name: 'xl/workbook.xml',
        data: te.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbs}</sheets>${sheets.some(s => s.grid) ? '<calcPr calcId="191029" fullCalcOnLoad="1"/>' : ''}</workbook>`,
        ),
      },
      {
        name: 'xl/_rels/workbook.xml.rels',
        data: te.encode(
          `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${wrels}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
        ),
      },
      { name: 'xl/styles.xml', data: te.encode(styles) },
    );
    return zip(entries);
  }
  return { read, write };
})();
if (typeof module !== 'undefined') module.exports = XLSX_MIN;
