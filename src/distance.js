// Distances are kilometres inside. Companies in the US and the UK think in miles, so the page and the files speak miles
// for them: a distance is shown, and read back, in the unit of the network.
const DISTANCE = (() => {
  const MODEL_ = typeof MODEL !== 'undefined' ? MODEL : require('./model.js');
  const MILE = 1.609344;
  const round = v => +(+v || 0).toPrecision(4);
  // zone prices are a text such as "240: 7.9, 480: 8.4": distance, then price
  const zones = (text, by) =>
    by === 1
      ? text
      : String(text ?? '').replace(/(\d+(?:\.\d+)?)(\s*[:=])/g, (all, far, mark) => round(far * by) + mark);

  // far: a distance or a speed; per: a price or an emission per distance
  function speak(unit) {
    const by = unit === 'miles' ? MILE : 1;
    return {
      unit: by === 1 ? 'km' : 'miles',
      one: by === 1 ? 'km' : 'mile',
      title: by === 1 ? 'km' : 'Miles',
      show: { far: v => round(v / by), per: v => round(v * by), zones: v => zones(v, 1 / by) },
      read: { far: v => v * by, per: v => v / by, zones: v => zones(v, by) },
    };
  }
  // what the user chose for this network, or what its customers' country uses
  const of = net => speak(net.distance || (['US', 'GB'].includes(MODEL_.homeOf(net)) ? 'miles' : 'km'));

  return { speak, of };
})();
if (typeof module !== 'undefined') module.exports = DISTANCE;
