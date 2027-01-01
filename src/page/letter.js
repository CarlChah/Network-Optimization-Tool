// The decision as a short email to whoever has to say yes: what it is about, the proposal, what doing nothing costs, what
// is left if the numbers come out worse, and the one thing that is asked for. It can be changed before it is copied.
APP.letter = (() => {
  const { $, ready } = APP;
  const { escape, money } = CHARTS;
  const D = APP.decision;
  const box = $('#letter');
  let text = null; // { subject, body } as last written, until the dialog is closed

  const small = s => s[0].toLowerCase() + s.slice(1);

  function write(r) {
    const told = D.forBrief(r);
    const p = D.best(r);
    const moves = p.steps.flatMap(s => s.moves);
    const title = small(told.title.replace(/^Not now: /, ''));
    const wait = told.figures.find(f => /waiting/.test(f[1]));
    const all = (r.wrong || []).find(w => w.id === 'all');
    const quick = APP.inplace.summary();
    const buy = D.switched(r.trouble);
    const quotes = told.agenda.find(a => a[1] === D.ASK);
    const signed = told.agenda.find(a => /^Sign /.test(a[1]));
    const parts = [
      told.problem,
      buy &&
        `First, the buying: ${buy.how}. A year of that saves ${money(buy.saves)} against paying the tariff, and every figure below counts on it.`,
      moves.length
        ? `I compared the ways our warehouses could run over the next ${told.years} years. My proposal: ${title}. ${told.text}`
        : `I compared the ways our warehouses could run over the next ${told.years} years, and ${title}. ${told.text.replace(' at the pace you set', '')}`,
      moves.length && told.nothing + (wait ? ` Every month of waiting costs ${wait[0]}.` : ''),
      moves.length &&
        p.value > 0 &&
        all &&
        (all.value > 0
          ? `If demand and freight come out 20% lower, the moves cost double and everything runs a year late, all at once, we are still ${money(all.value)} better off.`
          : `The risk: if demand and freight come out 20% lower, the moves cost double and everything runs a year late, all at once, we lose ${money(-all.value)}.`),
      quick &&
        `${moves.length ? 'Whatever we decide about new warehouses' : 'What we can do'}: running today’s warehouses better is worth ${money(quick.won)} a year without moving one. For that we ${small(quick.how)}.`,
      quotes
        ? `To start I need your go-ahead to ask for quotes ${quotes[2]}. That commits us to nothing${signed ? `; the first contract would be signed in ${signed[0]}` : ''}.`
        : 'I would look at this again in a year, or sooner if freight, duties or demand change a lot.',
      APP.brief.madeUp()
        ? '(The figures are those of a sample network with made-up data.)'
        : (APP.net().assumed || []).length > 0 &&
          'Some costs are planning values until we have quotes. The brief lists each of them.',
    ];
    return { subject: `Our warehouses: ${title}`, body: parts.filter(Boolean).join('\n\n') };
  }

  function render() {
    if (!box.open) return;
    const { state, result: r } = D.ask();
    if (APP.inplace.can()) APP.inplace.ask();
    const busy = state === 'busy' || (APP.answerTo('inplace') || {}).state === 'busy';
    if (!busy && !text && r && r.rows) text = write(r);
    const rows = text && text.body.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 78)), 1);
    const mail = t => `mailto:?subject=${encodeURIComponent(t.subject)}&body=${encodeURIComponent(t.body.replace(/\n/g, '\r\n'))}`; // prettier-ignore
    box.innerHTML = `<div class="sheet-in"><header><div><h2 class="big">Email the proposal</h2><p>${text ? 'The decision in under a minute of reading. Change what you like, then copy it.' : busy ? 'Playing the options through the years…' : 'There is no decision to write about yet: no warehouse runs today.'}</p></div><button class="x" data-letter="close" aria-label="Close">×</button></header>
      ${text ? `<label>Subject<input type="text" name="subject" value="${escape(text.subject)}"></label><label>Message<textarea name="body" rows="${Math.min(18, rows)}">${escape(text.body)}</textarea></label><footer><span class="hint" role="status"></span><a class="btn" target="_blank" rel="noopener" href="${escape(mail(text))}" data-letter="mail">Open in your mail program</a><button class="btn primary" data-letter="copy">Copy the message</button></footer>` : ''}</div>`;
    const link = box.querySelector('[data-letter=mail]');
    if (link)
      box.querySelector('.sheet-in').addEventListener('input', e => {
        text = { ...text, [e.target.name]: e.target.value };
        link.href = mail(text);
      });
  }
  function open() {
    if (!ready()) return;
    text = null;
    if (!box.open) box.showModal();
    render();
  }
  async function copy() {
    let done = await navigator.clipboard?.writeText(text.body).then(
      () => true,
      () => false,
    );
    if (!done) {
      // a page inside another one may not use the clipboard that way: copy what is selected instead
      const area = document.createElement('textarea');
      area.value = text.body;
      box.append(area);
      area.select();
      done = document.execCommand('copy');
      area.remove();
    }
    if (!done) box.querySelector('[name=body]').select();
    box.querySelector('[role=status]').textContent = done ? 'Copied.' : 'Press Ctrl+C or ⌘C to copy the marked text.';
  }
  box.addEventListener('click', e => {
    if (e.target === box) return box.close();
    const what = e.target.closest('[data-letter]')?.dataset.letter;
    if (what === 'close') box.close();
    if (what === 'copy') copy();
  });
  APP.on('answer', () => !text && render());

  return { open };
})();
