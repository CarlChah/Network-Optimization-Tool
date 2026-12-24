// The business case as a workbook that finance can check and change: every sum is a formula, and the few numbers people
// argue about stand on top as inputs. Takes what decision.js worked out, returns sheets for xlsx.js.
const CASE = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const col = i => String.fromCharCode(65 + i); // enough for ten years and a total
  const sum = list => list.reduce((a, b) => a + b, 0);
  const round = v => Math.round(v * 100) / 100;

  // -> { v: value, f: formula, s: style }. The values are worked out here too, for programs that do not calculate.
  function sheets({ net, title, text, steps, rows, options, basis, agenda }) {
    const n = steps.length;
    const years = steps.map(s => s.year);
    const { discount } = options;
    const labels = [];
    for (const s of steps)
      for (const part of [s.old, s.parts]) for (const k of Object.keys(part)) if (!labels.includes(k)) labels.push(k);
    const used = labels.filter(k => steps.some(s => Math.abs(s.old[k] || 0) + Math.abs(s.parts[k] || 0) > 0.5));

    /* ---- the case by year ---- */
    const grid = [];
    const put = (...cells) => grid.push(cells) && grid.length; // the number of the row just written
    const last = col(n); // the column of the last year; the total stands next to it
    const total = col(n + 1);
    const line = (name, values, formula, style = 'money') => {
      const row = grid.length + 1;
      return put(
        { v: name, s: style === 'sum' ? 'bold' : '' },
        ...values.map((v, i) => (formula ? { v, f: formula(col(i + 1), i), s: style } : { v: round(v), s: style })),
        { v: sum(values), f: `SUM(B${row}:${last}${row})`, s: style },
      );
    };
    put({ v: title, s: 'title' });
    put({ v: text });
    put({
      v: `${net}. Costs are in ${MONEY_.name()}. Yellow cells are yours to change; everything else follows.`,
      s: 'note',
    });
    put();
    put({ v: 'What you can change', s: 'head' }, { v: '', s: 'head' }, { v: '', s: 'head' });
    const input = (name, v, s, note) => `$B$${put({ v: name }, { v, s }, { v: note, s: 'note' })}`;
    const rate = input('Discount rate', discount / 100, 'inputPct', 'What money loses by coming a year later');
    const come = input(
      'Share of the savings that comes true',
      1,
      'inputPct',
      'Set it to 80% to see a cautious case. A year that costs more always counts in full',
    );
    const over = input('One-off costs against the plan', 1, 'inputPct', '130% is a budget that runs over by 30%');
    const tax = input('Tax rate', 0, 'inputPct', 'One-off costs are deducted in the year they are paid');
    put();
    put({ v: 'What comes out', s: 'head' }, { v: '', s: 'head' }, { v: '', s: 'head' });
    const out = grid.length;
    (put(), put(), put(), put());
    put();
    const head = (name, first = name) =>
      put({ v: first, s: 'head' }, ...years.map(y => ({ v: `Year ${y}`, s: 'headRight' })), {
        v: 'Total',
        s: 'headRight',
      });

    const block = (name, key) => {
      head(name);
      const from = grid.length + 1;
      for (const k of used)
        line(
          k,
          steps.map(s => s[key][k] || 0),
        );
      const to = grid.length;
      const values = steps.map(s => sum(used.map(k => round(s[key][k] || 0))));
      const at = line('In all', values, c => `SUM(${c}${from}:${c}${to})`, 'sum');
      put();
      return { at, values };
    };
    const old = block('If nothing changes', 'old');
    const fresh = block('With the change', 'parts');

    head('What the change is worth');
    const saving = steps.map((s, i) => old.values[i] - fresh.values[i]);
    const once = steps.map(s => round(s.cost));
    const plan = line('One-off costs as planned', once);
    // what a year costs more comes true in full, or a cautious case would look better than the plan
    const counts = (c, sheet = '') => `IF(${sheet}${c}${old.at}>${sheet}${c}${fresh.at},${sheet}${come},1)`;
    const saved = line('Saving', saving, c => `(${c}${old.at}-${c}${fresh.at})*${counts(c)}`);
    const paid = line(
      'One-off costs',
      once.map(v => -v),
      c => `-${c}${plan}*${over}`,
    );
    const taxed = line(
      'Tax',
      once.map(() => 0),
      c => `-(${c}${saved}+${c}${paid})*${tax}`,
    );
    const cash = saving.map((v, i) => v - once[i]);
    const flow = line('Cash in and out', cash, c => `SUM(${c}${saved}:${c}${taxed})`, 'sum');
    const added = cash.map((_, i) => sum(cash.slice(0, i + 1)));
    const run = grid.length + 1;
    put({ v: 'Added up' }, ...added.map((v, i) => ({ v, f: i ? `${col(i)}${run}+${col(i + 1)}${flow}` : `B${flow}`, s: 'money' }))); // prettier-ignore
    const factor = years.map(y => (1 + discount / 100) ** -(y - 1));
    const weight = put({ v: 'Weight in today’s money' }, ...factor.map((v, i) => ({ v, f: `(1+${rate})^-${i}`, s: 'factor' }))); // prettier-ignore
    const now = line(
      'In today’s money',
      cash.map((v, i) => v * factor[i]),
      c => `${c}${flow}*${c}${weight}`,
      'sum',
    );

    /* ---- month by month ---- */
    const months = steps.flatMap(s => s.flow);
    const M = "'Month by month'!";
    const end = months.length + 1;
    let so = 0;
    const month = months.map(([was, is, once], i) => {
      const r = i + 2;
      so += was - is - once;
      return [
        { v: i + 1 },
        { v: round(was), s: 'money' },
        { v: round(is), s: 'money' },
        { v: round(once), s: 'money' },
        { v: was - is - once, f: `(B${r}-C${r})*${counts(col(1 + Math.floor(i / 12)), "'Business case'!")}-D${r}*${"'Business case'!"}${over}`, s: 'money' }, // prettier-ignore
        { v: so, f: i ? `F${r - 1}+E${r}` : `E${r}`, s: 'money' },
        { v: so < -1 ? i + 1 : 0, f: `IF(F${r}<-1,A${r},0)` },
      ];
    });
    const sums = month.map(r => r[5].v);
    const back = Math.max(...month.map(r => r[6].v));
    const worth = sum(cash.map((v, i) => v * factor[i]));
    const spent = sum(once.map((v, i) => v * factor[i]));
    grid[out] = [{ v: 'Worth in today’s money', s: 'bold' }, { v: worth, f: `${total}${now}`, s: 'boldMoney' }, { v: `Over ${n} years, against changing nothing`, s: 'note' }]; // prettier-ignore
    grid[out + 1] = [
      { v: 'Money back after, in months', s: 'bold' },
      { v: back === months.length ? 'not in time' : back ? back + 1 : 0, f: `IF(MAX(${M}G2:G${end})=${months.length},"not in time",IF(MAX(${M}G2:G${end})=0,0,MAX(${M}G2:G${end})+1))`, s: 'boldRight' }, // prettier-ignore
      { v: 'The month from which it stays in the black, before tax', s: 'note' },
    ];
    grid[out + 2] = [{ v: 'Most money tied up', s: 'bold' }, { v: Math.max(0, -Math.min(...sums)), f: `MAX(0,-MIN(${M}F2:F${end}))`, s: 'boldMoney' }, { v: 'The deepest point on the way, before tax', s: 'note' }]; // prettier-ignore
    grid[out + 3] = [
      { v: 'Worth against what is spent once', s: 'bold' },
      { v: spent ? worth / spent : 0, f: `IF(SUMPRODUCT(B${paid}:${last}${paid},B${weight}:${last}${weight})=0,0,B${out + 1}/-SUMPRODUCT(B${paid}:${last}${paid},B${weight}:${last}${weight}))`, s: 'ratio' }, // prettier-ignore
      { v: 'After the money itself is back', s: 'note' },
    ];

    /* ---- the other options, next steps, what it rests on ---- */
    const list = (name, headers, widths, rows) => ({
      name,
      widths,
      grid: [headers.map((h, i) => ({ v: h, s: i ? 'headRight' : 'head' })), ...rows],
      freeze: 1,
    });
    return [
      {
        name: 'Business case',
        widths: [40, ...Array(n + 1).fill(15), 3],
        grid,
        chart: {
          title: 'Money in and out against changing nothing, added up ($)',
          x: 'Months from the decision',
          sheet: 'Month by month',
          cats: `$A$2:$A$${end}`,
          values: `$F$2:$F$${end}`,
          points: sums,
          at: [n + 3, 3, n + 13, 23],
        },
      },
      list(
        'Month by month',
        [
          'Month',
          'If nothing changes',
          'With the change',
          'One-off, as planned',
          'In and out',
          'Added up',
          'In the red',
        ],
        [9, 18, 18, 18, 16, 16, 12],
        month,
      ),
      list(
        'Options',
        [
          'Option',
          'One-off ($)',
          'Pays back (months)',
          `Worth over ${n} years ($)`,
          `Cost in year ${n} ($)`,
          'On time',
        ],
        [34, 16, 20, 24, 20, 12],
        rows.map(x => [
          { v: x.name + (x.mine ? ' (recommended)' : ''), s: x.mine ? 'bold' : '' },
          { v: round(x.invest), s: 'money' },
          x.payback == null
            ? { v: x.id === 'stay' ? '' : 'not in time', s: 'right' }
            : { v: x.id === 'stay' ? '' : x.payback },
          { v: round(x.value), s: 'money' },
          { v: round(x.end.cost), s: 'money' },
          { v: x.end.fast, s: 'pct' },
        ]),
      ),
      {
        name: 'Next steps',
        widths: [18, 46, 90],
        freeze: 1,
        grid: [['When', 'What', ''].map(v => ({ v, s: 'head' })), ...agenda.map(x => x.map((v, i) => ({ v, s: i === 1 ? 'bold' : '' })))], // prettier-ignore
      },
      { name: 'What it rests on', widths: [120], grid: basis.map(v => [{ v, s: 'wrap' }]) },
    ];
  }
  return { sheets };
})();
if (typeof module !== 'undefined') module.exports = CASE;
