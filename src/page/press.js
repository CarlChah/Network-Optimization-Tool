// A new answer redraws its panel, also while a button in it is held down. The browser then drops the click, because the
// button that was pressed is gone when the mouse lets go. The same button in the new panel gets it instead.
(function () {
  const isSame = (a, b) =>
    a.id === b.id &&
    JSON.stringify(a.dataset) === JSON.stringify(b.dataset) &&
    (a.id || Object.keys(a.dataset).length > 0 || a.textContent === b.textContent);
  let pressed = null;
  document.addEventListener(
    'mousedown',
    e => (pressed = e.button === 0 && e.target.closest ? e.target.closest('button') : null),
    true,
  );
  document.addEventListener(
    'mouseup',
    e => {
      const old = pressed;
      pressed = null;
      if (!old || old.isConnected) return;
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const now = under && under.closest('button');
      if (now && isSame(old, now)) now.click();
    },
    true,
  );
})();
