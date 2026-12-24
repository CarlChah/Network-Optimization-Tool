/* Upload checks: file type, columns (missing, duplicate, extra, near-miss names),
   cell values, and a report that tells the user exactly what to fix. Pure functions; the page renders the report. */
const UPLOAD_CHECK = (() => {
  const norm = s =>
    String(s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const lev = (a, b) => {
    // edit distance, for "did you mean"
    const m = a.length,
      n = b.length;
    if (!m) return n;
    if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++)
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  };

  // A report collects issues. level: 'error' stops the load, 'warn' is fixed or ignored automatically.
  function report(source) {
    const R = { source, errors: [], warnings: [], notes: [], ok: true };
    R.error = (code, text, fix, where) => {
      R.errors.push({ code, text, fix, where });
      R.ok = false;
      return R;
    };
    R.warn = (code, text, fix, where) => {
      R.warnings.push({ code, text, fix, where });
      return R;
    };
    R.note = text => {
      R.notes.push(text);
      return R;
    };
    // Many issues of one kind on many rows become one line with the first few row numbers.
    R.rows = (level, code, sheet, col, rows, what, fix) => {
      if (!rows.length) return R;
      const shown = rows.slice(0, 6).join(', ') + (rows.length > 6 ? ` and ${rows.length - 6} more` : '');
      const text = `${sheet}, column "${col}": ${what} on row${rows.length > 1 ? 's' : ''} ${shown}.`;
      return level === 'error' ? R.error(code, text, fix, sheet) : R.warn(code, text, fix, sheet);
    };
    return R;
  }

  // File-level checks before parsing.
  function file(R, name, size, accept) {
    const ext = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1]?.toLowerCase() || '';
    if (!accept.includes(ext)) {
      R.error(
        'file-type',
        `"${name}" is a${/^[aeiou]/.test(ext) ? 'n' : ''} ${ext ? '.' + ext : 'file without an extension'}, which this tool cannot read.`,
        'Use an Excel workbook (.xlsx) or CSV files. Old .xls files: open them in Excel and use Save As › Excel Workbook (.xlsx).',
      );
      return false;
    }
    if (size === 0) {
      R.error('file-empty', `"${name}" is empty (0 bytes).`, 'Save the file again and re-upload it.');
      return false;
    }
    const most = ext === 'xlsx' ? 25 : 60; // a workbook unpacks to many times its size
    if (size > most * 1024 * 1024) {
      R.error(
        'file-size',
        `"${name}" is ${(size / 1048576).toFixed(0)} MB; the limit is ${most} MB.`,
        'Shipments of three months are enough, they are scaled up to a year. Or leave out the columns the tool does not use.',
      );
      return false;
    }
    return true;
  }
  function unreadable(R, name, e) {
    return R.error(
      'file-read',
      `"${name}" could not be opened as a spreadsheet${e && e.message ? ` (${e.message})` : ''}.`,
      'It may be damaged, password-protected or not really an Excel file. Open it in Excel, remove any password, and use Save As › Excel Workbook (.xlsx).',
    );
  }

  // spec: [{ key, label, required, aliases: [string|RegExp] }]. Returns { col: key -> header, missing: [] }.
  function columns(R, sheetName, headers, spec, { extraOk = false } = {}) {
    const hs = (headers || []).map(h => String(h ?? '').trim());
    const col = {},
      used = new Set(),
      seen = {};
    hs.forEach((h, i) => {
      const k = norm(h);
      if (!k) return;
      if (seen[k] != null)
        R.warn(
          'col-dup',
          `${sheetName}: the column "${h}" appears twice (columns ${seen[k] + 1} and ${i + 1}). The first one is used.`,
          'Delete or rename the second copy.',
          sheetName,
        );
      else seen[k] = i;
    });
    const hit = test =>
      hs.find(h => !used.has(h) && (test instanceof RegExp ? test.test(norm(h)) : norm(h) === norm(test)));
    for (const c of spec) {
      let h = hit(c.label);
      if (!h)
        for (const a of c.aliases || []) {
          h = hit(a);
          if (h) break;
        }
      if (h) {
        col[c.key] = h;
        used.add(h);
        if (norm(h) !== norm(c.label)) R.note(`${sheetName}: read "${h}" as "${c.label}".`);
      }
    }
    const missing = spec.filter(c => c.required && !col[c.key]);
    for (const c of missing) {
      const near = hs
        .filter(h => !used.has(h))
        .map(h => [h, lev(norm(h), norm(c.label))])
        .sort((a, b) => a[1] - b[1])[0];
      R.error(
        'col-missing',
        `${sheetName} is missing the column "${c.label}"${c.what ? ` (${c.what})` : ''}.`,
        near && near[1] <= Math.min(4, Math.ceil(c.label.length / 3))
          ? `Did you mean "${near[0]}"? Rename it to "${c.label}".`
          : `Add a column with the header "${c.label}" in row 1.`,
        sheetName,
      );
    }
    const req = spec.filter(c => c.required);
    if (req.length >= 2 && missing.length === req.length && hs.some(h => h))
      R.errors.splice(R.errors.length - missing.length, 0, {
        code: 'wrong-file',
        text: `None of the required columns of ${sheetName} were found (row 1 reads: ${hs
          .filter(h => h)
          .slice(0, 5)
          .map(h => `"${h}"`)
          .join(', ')}${hs.filter(h => h).length > 5 ? '…' : ''}).`,
        fix: 'Check that this is the right file and that the headers are in row 1, or start from the downloaded template.',
        where: sheetName,
      });
    const extra = hs.filter(h => h && !used.has(h) && !/^_|^column\d*$|^unnamed/i.test(h));
    if (extra.length && !extraOk)
      R.warn(
        'col-extra',
        `${sheetName} has ${extra.length} column${extra.length > 1 ? 's' : ''} the tool does not use: ${extra
          .slice(0, 8)
          .map(h => `"${h}"`)
          .join(
            ', ',
          )}${extra.length > 8 ? ` and ${extra.length - 8} more` : ''}. ${extra.length > 1 ? 'They were' : 'It was'} ignored.`,
        'Nothing to fix unless one of them holds data the tool needs under a different name; then rename it to the template header.',
        sheetName,
      );
    if (!hs.some(h => h))
      R.error(
        'header-missing',
        `${sheetName} has no header row.`,
        'Row 1 must hold the column names from the template, with data starting in row 2.',
        sheetName,
      );
    return { col, missing: missing.map(c => c.label), extra };
  }

  const XERR = /^#(N\/A|REF!|DIV\/0!|VALUE!|NAME\?|NUM!|NULL!|SPILL!|CALC!)$/i;
  const blank = v => v === null || v === undefined || String(v).trim() === '' || XERR.test(String(v).trim());
  // A name on one line. The few words every JavaScript object already knows, such as “constructor”, get quotes, so that
  // a site called that can be looked up like any other.
  function name(v) {
    const s = String(v ?? '')
      .replace(/[\s\p{Cc}]+/gu, ' ')
      .trim();
    return s in {} ? `“${s}”` : s;
  }
  // Numbers as people type them: "1,234", "12 %", "$5", "C$5", " 7 ". Returns NaN when it is not a number.
  function num(v) {
    if (typeof v === 'number') return v;
    if (blank(v)) return NaN;
    const s = String(v)
      .trim()
      .replace(/^(CA?|AU?|US)(?=\$)|^CHF|[$€£\s]/g, '')
      .replace(/,(?=\d{3}\b)/g, '');
    if (!s) return NaN;
    const pc = /%$/.test(s),
      n = Number(s.replace(/%$/, '').replace(',', '.'));
    return pc ? n / 100 : n;
  }
  // Exports often start with a title and a few lines about the report. The column names are in the first row that is about
  // as wide as the table. rows: lists of cells -> the index of that row, or -1
  function heading(rows) {
    const filled = rows.slice(0, 30).map(r => (r || []).filter(v => !blank(v)).length);
    const at = filled.findIndex(n => n >= Math.max(2, Math.max(...filled) / 2));
    return at < 0 ? filled.findIndex(n => n) : at;
  }
  return { report, file, unreadable, columns, num, blank, name, norm, heading };
})();
if (typeof module !== 'undefined') module.exports = UPLOAD_CHECK;
