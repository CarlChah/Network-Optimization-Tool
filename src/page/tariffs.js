// "What would a tariff cost us?": what a new tariff costs if the company keeps buying as it does, what is left of it
// with other suppliers, and what new sites add to that. Without a tariff under What if, it plays one as an example.
APP.tariffs = (() => {
  const { $, S, unit, short, sum, ready } = APP;
  const { escape, number, money, price, percent, listed } = CHARTS;
  const { count } = APP.dashboard;
  const SIZES = [10, 25, 50, 100];
  let size = 25; // of the example
  let last = '';

  const names = ids => escape(APP.list(ids));
  const units = v => `${number(+v.toPrecision(3))} ${escape(unit())}`;
  function what(r) {
    const [{ size: v }] = r.taxed;
    const same = r.taxed.every(t => t.size === v);
    const from = r.taxed.length > 3 ? `${r.taxed.length} countries` : listed(r.taxed.map(t => APP.nation(t.country)));
    return `A tariff of ${same ? `+${number(v)} points` : `up to +${number(r.now)} points`} on goods from ${escape(from)}`;
  }
  const comes = r =>
    r.rows.filter(x => x.after - x.before >= 1).sort((a, b) => b.after - b.before - a.after + a.before);
  // from how many points on at least a twentieth of the taxed goods is bought elsewhere
  const turns = r => r.steps.find(s => s.points && s.units < 0.95 * r.units);
  const sites = (a, b) => a.filter(id => !b.includes(id));

  function verdict(r) {
    const saves = r.pay - r.same;
    const lead = `${what(r)} ${r.example ? 'would cost' : 'costs'} <b>${money(r.pay)} a year if you keep buying as before</b>.`;
    const each = `A new supplier without the tariff may ask up to ${price(r.pay / r.units)} a unit more than the ones you have, and still be the cheaper one.`; // prettier-ignore
    if (!(r.pay > 0)) {
      const from = [...r.rows].sort((a, b) => b.before - a.before).map(x => x.id);
      return `<b>Nothing to do.</b> ${what(r)} does not touch what today’s warehouses buy: it comes from ${names(from)}.`;
    }
    const all = saves > 0.9 * r.pay;
    if (saves > 0.05 * r.pay) {
      const { extra, guess } = room(r);
      return `<b>Switch suppliers first.</b> ${lead} Buying ${units(sum(comes(r), x => x.after - x.before))} from ${names(comes(r).map(x => x.id))} instead ${all ? 'avoids nearly all of it' : `brings that down to <b>${money(r.same)}</b>`}, with the warehouses you have${guess ? `, <b>if they sell at the same price</b>. It pays as long as they ask no more than ${price(extra)} a unit extra` : ''}.`;
    }
    return r.alone.length
      ? `<b>Pay it, and look for new suppliers.</b> ${lead} Nobody else on the map makes ${escape(listed(r.alone))}. ${each}`
      : `<b>Pay it.</b> ${lead} The other suppliers cost more than the tariff or cannot deliver more, so switching saves ${saves > 1e-3 * r.pay ? `only ${money(saves)}` : 'nothing'}. ${each}`; // prettier-ignore
  }
  // what the new suppliers may ask on top of the price in the data before switching stops to pay
  function room(r) {
    const moved = r.rows.filter(x => Math.abs(x.after - x.before) >= 1);
    const extra = (r.pay - r.same) / sum(comes(r), x => x.after - x.before);
    return { extra, guess: APP.decision.unpriced(moved.map(x => x.id)) };
  }
  // does the tariff also change which sites are the best ones?
  function moves(r) {
    if (!r.best) return 'Working out what it means for the warehouses…';
    const [comes, goes] = [sites(r.best.open, r.calm.open), sites(r.calm.open, r.best.open)];
    if (!comes.length && !goes.length)
      return 'The best warehouses are the same ones with and without this tariff, so it is no reason to move.';
    const how = [goes.length && `${names(goes)} would be in it without the tariff`, comes.length && `${names(comes)} ${comes.length > 1 ? 'are' : 'is'} in it because of the tariff`].filter(Boolean); // prettier-ignore
    return `The tariff also changes the best network: ${how.join(', ')}.`;
  }

  const can = () => ready() && S.scenario.net.nodes.some(n => n.type === 'S');
  function ask() {
    const key = String(size);
    const a = APP.ask('tariffs', { kind: 'tariffs', options: { size } }, { again: last !== key });
    last = key;
    return a;
  }
  function draw(body) {
    if (!can()) return (body.innerHTML = '<p class="wait">Put on the map where the goods come from first.</p>');
    const a = ask();
    const r = a.result;
    if (a.state === 'error') return (body.innerHTML = `<p class="wait">This one stopped: ${escape(a.error)}</p>`);
    if (!r || (!r.before && r.taxed.length))
      return (body.innerHTML = `<p class="say"><b>${a.state === 'busy' ? 'Buying the same goods again, with the tariff…' : 'There is no plan to test a tariff on yet.'}</b></p>`); // prettier-ignore
    if (!r.taxed.length)
      return (body.innerHTML = APP.net().nodes.some(n => n.type === 'S' && n.country)
        ? '<p class="say"><b>No tariff touches this network.</b> All goods come from the country where most of them are sold. If they come in through a port, click it on the map and say where they were made.</p>'
        : '<p class="say"><b>The map does not say in which country the goods are made.</b> Click a source and fill that in, and this shows what a tariff on them would cost.</p>'); // prettier-ignore
    const change = '<button class="btn small" data-tariff="edit">Change the tariff</button>';
    if (!(r.pay > 0)) return (body.innerHTML = `<p class="say">${verdict(r)}</p><div class="knobs">${change}</div>`);

    const span = Math.max(r.pay, r.same, r.best ? r.best.cost : 0, 1);
    const row = (name, text, v, cls = '') =>
      `<tr><td><b>${name}</b></td><td class="asks-it">${text}</td><td class="run"><i class="${cls}" style="left:0;width:${((100 * Math.max(0, v)) / span).toFixed(2)}%"></i></td><td class="num"><b>${v < 0 ? `<span class="least">${money(-v)} less</span>` : money(v)}</b></td></tr>`;
    const to = comes(r);
    const table = [
      row('Pay it', 'keep buying as before', r.pay, 'sum'),
      row(
        'Switch suppliers',
        to.length && r.pay - r.same > 1e-3 * r.pay
          ? `more from ${names(to.map(x => x.id))}`
          : 'nothing better to switch to',
        r.same,
      ),
    ];
    if (r.best) {
      const [opens, closes] = [sites(r.best.open, r.open), sites(r.open, r.best.open)];
      if (opens.length || closes.length)
        table.push(row('And move warehouses', [opens.length && `open ${opens.length > 2 ? opens.length : names(opens)}`, closes.length && `close ${closes.length > 2 ? closes.length : names(closes)}`].filter(Boolean).join(', '), r.best.cost, 'then')); // prettier-ignore
    }
    const [more] = r.more;
    const turn = turns(r);
    const tip = [
      turn
        ? `Switching starts to pay at about ${number(turn.points)} points.`
        : `Up to ${number(r.steps.at(-1).points)} points, switching does not pay or nobody can deliver.`,
      turn &&
        r.pay - r.same > 0.05 * r.pay &&
        !room(r).guess &&
        `It still pays if the new suppliers ask up to ${price(room(r).extra)} a unit more than in the data.`,
      more &&
        `${escape(short(more.id))} is at its limit: ${units(more.qty)} more a year from there would save another ${money(more.saves)}.`,
      moves(r),
      APP.decision
        .guessed()
        .replace(/^, if a unit is worth (.*)$/, 'This counts on $1 a unit: what is worth more pays more.'),
    ].filter(Boolean);
    const list = [...r.rows].sort((x, y) => y.after + y.before - x.after - x.before).slice(0, 8);
    body.innerHTML = `<p class="say">${verdict(r)}</p>
      <div class="knobs">${r.example ? `<label>Example <select data-tariff="size">${SIZES.map(v => `<option value="${v}"${v === size ? ' selected' : ''}>+${v} points on everything from abroad</option>`).join('')}</select></label><button class="btn small" data-tariff="use" title="Puts it under What if, so that every plan from here on includes it">Plan with this tariff</button>` : change}${room(r).guess ? '<button class="btn small" data-tariff="prices" title="The data does not say, so they all sell at the value of the goods">Set what each source asks</button>' : ''}<button class="btn small" data-tariff="decide">Is it worth moving warehouses?</button></div>
      <div class="finding wins"><div class="facts"><table class="ways"><thead><tr><th colspan="2">What you can do</th><th class="run"></th><th class="num">Costs a year more than before</th></tr></thead><tbody>${table.join('')}</tbody></table>
        <table><thead><tr><th>Bought from, ${escape(unit())} a year</th><th class="num">Before</th><th class="num">Switched</th>${r.best ? '<th class="num">Best network</th>' : ''}</tr></thead><tbody>${list
          .map(
            x =>
              `<tr><td>${escape(short(x.id))} <small class="hint">${escape(APP.nation(x.country))}${x.points ? `, +${number(x.points)}` : ''}</small></td><td class="num">${number(x.before)}</td><td class="num">${x.after > x.before + 1 ? `<b>${number(x.after)}</b>` : number(x.after)}</td>${r.best ? `<td class="num">${number(x.best)}</td>` : ''}</tr>`,
          )
          .join('')}</tbody></table></div>
      <div class="facts stack"><h3>From what tariff does switching pay?</h3><div class="plot"></div><p class="hint">${tip.join(' ')}</p></div></div>`; // prettier-ignore
    CHARTS.climb(body.querySelector('.plot'), r.steps, { now: r.now });
  }

  $('#dock').addEventListener('change', e => {
    if (e.target.dataset.tariff !== 'size') return;
    size = +e.target.value;
    APP.dashboard.render();
  });
  $('#dock').addEventListener('click', e => {
    const b = e.target.closest('button[data-tariff]');
    if (!b) return;
    if (b.dataset.tariff === 'decide') return APP.questions.ask('decide');
    if (b.dataset.tariff === 'edit') return APP.panels.showSide('events');
    if (b.dataset.tariff === 'prices') return APP.tables.show('sources');
    const { taxed } = APP.answerTo('tariffs').result;
    APP.change(
      `New tariffs, +${size} points`,
      s => {
        for (const t of taxed) s.events.push(APP.panels.event({ kind: 'tariff', target: t.country, size: t.size }));
      },
      { panels: true },
    );
  });
  // the same in a line, and one more
  function gist() {
    const r = can() && APP.answerTo('tariffs').result;
    if (!r || !r.taxed.length)
      return ['No tariff touches this network', 'All goods come from where most of them are sold.'];
    if (!(r.pay > 0)) return ['Nothing to do', `${what(r)} does not touch what you buy.`.replace(/&amp;/g, '&')];
    const saves = r.pay - r.same;
    const points = Math.max(...r.taxed.map(t => t.size));
    const lead = `+${number(points)} points on goods from abroad ${r.example ? 'would cost' : 'cost'} ${money(r.pay)} a year`;
    return saves > 0.05 * r.pay
      ? [
          'Switch suppliers first',
          `${lead}, ${saves > 0.9 * r.pay ? 'and switching avoids nearly all of it' : `${money(r.same)} if you switch`}.`,
        ]
      : ['Pay it', `${lead}, and switching saves next to nothing.`];
  }
  return { draw, can, ask, gist };
})();
