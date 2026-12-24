// Does the model get what the company really paid? Today's network is priced and held against last year's bills, and
// the freight prices and warehouse costs are moved until both agree.
const BOOKS = (() => {
  const M = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const PARTS = { freight: ['Freight out'], warehouses: ['Running the sites', 'Handling'] };
  const round = v => +v.toPrecision(5);
  const scaled = (o, keys, by) => ({
    ...o,
    ...Object.fromEntries(keys.filter(k => +o[k]).map(k => [k, round(o[k] * by)])),
  });

  // what the model gets for today: { freight (to customers), warehouses }, or null if there is no today to price
  function today(net, goals = {}) {
    const p = M.today({ net, goals, sites: {}, blocked: [], events: [] });
    if (!p || !p.lanes || !p.served) return null;
    const of = names => p.terms.filter(t => names.includes(t.label)).reduce((s, t) => s + t.cost, 0);
    return { freight: of(PARTS.freight), warehouses: of(PARTS.warehouses), unmet: p.unmet / p.demand };
  }
  const zones = (text, by) =>
    String(text).replace(/:\s*(\d+(?:\.\d+)?)/g, (_, price) => `: ${Math.round(price * by * 100) / 100}`);
  function dearer(net, { freight = 1, warehouses = 1 }) {
    const MODE = ['cost_per_km', 'cost_per_trip', 'cost_per_unit_km', 'cost_per_unit', 'min_charge'];
    return {
      ...net,
      modes: net.modes.map(m => ({ ...scaled(m, MODE, freight), ...(m.zones && { zones: zones(m.zones, freight) }) })),
      facilities: net.facilities.map(f => scaled(f, ['fixed_cost', 'handling_cost'], warehouses)),
      ...(net.sizes && { sizes: net.sizes.map(s => scaled(s, ['fixed_cost', 'handling_cost'], warehouses)) }),
    };
  }

  // bills: { freight, warehouses } as paid last year; what is left out stays as it is
  // -> { net, before, after, by: { freight, warehouses } } with the factors that were needed
  function fit(net, bills, goals) {
    const before = today(net, goals);
    if (!before) return null;
    const by = { freight: 1, warehouses: 1 };
    let after = before;
    let out = net;
    // dearer freight can change which mode is used, so it takes a few rounds
    for (let i = 0; i < 6; i++) {
      let off = 0;
      for (const k of Object.keys(by))
        if (bills[k] > 0 && after[k] > 0) {
          off = Math.max(off, Math.abs(bills[k] / after[k] - 1));
          by[k] = Math.min(50, Math.max(0.02, (by[k] * bills[k]) / after[k]));
        }
      if (off < 0.002) break;
      out = dearer(net, by);
      after = today(out, goals) || after;
    }
    return { net: out, before, after, by };
  }
  return { today, fit, dearer };
})();
if (typeof module !== 'undefined') module.exports = BOOKS;
