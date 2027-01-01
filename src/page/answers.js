// "Your answers": every question of the setup with its answer in a line, all on one screen. They are worked out in the
// background, a few at a time, and stay where they are: after a change the cards say what is different now.
APP.answers = (() => {
  const { $, S } = APP;
  const { escape } = CHARTS;
  const { questions } = APP;
  const AT_ONCE = Math.max(1, Math.min(3, Math.floor((navigator.hardwareConcurrency || 4) / 2)));
  // id -> what its card says: { text, more, was, same }. "was" is the answer before the last change.
  let cards = {};
  let timer = 0;
  let plan = null; // the plan that the cards are about
  const asked = () => {
    const wanted = S.scenario.asked || [];
    return questions.QUESTIONS.map(q => q[0]).filter(id => wanted.includes(id));
  };

  function read(id) {
    if (questions.stateOf(id) !== 'done') return;
    const card = (cards[id] ||= {});
    if (card.for === S.plan) return;
    const [text, more] = questions.gist(id);
    Object.assign(card, {
      was: card.text && card.text !== text ? card.text : '',
      same: !!card.text && card.text === text,
      for: S.plan,
      text,
      more,
    });
  }
  // start what nobody has worked out yet, in the order of the questions
  function work() {
    if (!APP.current() || S.plan.draft || S.behind) return;
    const states = asked().map(id => [id, questions.stateOf(id)]);
    let free = AT_ONCE - states.filter(([, s]) => s === 'busy').length;
    for (const [id, state] of states) {
      if (free <= 0) break;
      if (state !== 'none') continue;
      questions.work(id);
      free--;
    }
  }
  const changed = () => asked().filter(id => cards[id] && cards[id].for === S.plan && cards[id].was && S.was).length;

  function cardOf(id) {
    const c = cards[id];
    const state = questions.stateOf(id);
    const fresh = c && c.for === S.plan && APP.current();
    const title = questions.titleOf(id);
    const note = !fresh
      ? c
        ? '<em class="wait-dot">Updating…</em>'
        : state === 'error'
          ? '<em>This one stopped. Open it to see why.</em>'
          : '<em class="wait-dot">Working it out…</em>'
      : c.was && S.was
        ? `<em class="was">Before your change: ${escape(c.was)}</em>`
        : c.same && S.was
          ? '<em>Same answer as before your change</em>'
          : '';
    return `<button class="reply${fresh ? '' : ' old'}${fresh && c.was && S.was ? ' changed' : ''}" data-q="${id}">
      <span class="ask-line">${escape(title)}</span>${c ? `<b>${escape(c.text)}</b><span>${escape(c.more)}</span>` : '<b class="blank"></b><span class="blank"></span>'}${note}</button>`;
  }
  function draw(body) {
    for (const id of asked()) read(id);
    if (S.plan && S.plan.need) {
      body.innerHTML = '<p class="wait">The answers appear once the map has a source, a warehouse and a customer.</p>';
      return;
    }
    const at = body.scrollTop;
    const many = asked().length + 1;
    body.innerHTML = `<div class="replies" style="--across: ${many < 5 ? many : many % 4 && many % 3 === 0 ? 3 : 4}">${asked().map(cardOf).join('')}<button class="reply add" data-more-questions><b>+ Ask something else</b><span>Pick from ${questions.QUESTIONS.length} questions</span></button></div>`;
    body.scrollTop = at;
  }
  // the same questions in a row, next to the one that is open
  function tabs(el) {
    const now = questions.asked();
    const list = asked().includes(now) || now === 'why' ? asked() : [...asked(), now].filter(Boolean);
    el.innerHTML = list
      .map(id => `<button data-q="${id}" aria-pressed="${id === now}">${escape(questions.titleOf(id))}</button>`)
      .join('');
  }

  const render = () => {
    if (S.view === 'answers' && !APP.dashboard.isSpecial()) APP.dashboard.render();
    APP.emit('answers');
  };
  function refresh() {
    for (const id of asked()) read(id);
    work();
    render();
  }
  $('#dock').addEventListener('click', e => e.target.closest('[data-more-questions]') && APP.start.open('ask'));
  APP.on('plan', ({ quick, complete }) => {
    clearTimeout(timer);
    if (quick || !complete) return render();
    if (plan !== S.plan) plan = S.plan;
    timer = setTimeout(refresh, 250); // whoever drags a slider is not done yet
  });
  APP.on('scenario', render);
  APP.on('asked', refresh);
  APP.on('answer', refresh);
  APP.on('curve', refresh);
  APP.on('long', () => {
    for (const id of ['decide', 'when']) if (cards[id]) cards[id].for = null;
    refresh();
  });
  APP.on('load', () => (cards = {}));
  return { draw, tabs, asked, changed };
})();
