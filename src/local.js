// What a warehouse costs in one place against the US average: rents by market and wages by state, from
// data/site-costs.json. Outside the US nothing is known, and the average stands.
const LOCAL = (() => {
  const WHERE = typeof PLACES !== 'undefined' ? PLACES : require('./places.js');
  const REACH = 100; // km around a market in which its rent is taken
  let data = null;
  let list = null;
  const use = raw => {
    data = raw;
    list = null;
  };
  const km = (a, b) =>
    Math.hypot(a.lat - b.lat, (a.lon - b.lon) * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180)) * 111.2;
  function markets() {
    if (list || !data) return list || [];
    list = data.rent.markets.map(row => {
      const [name, city, rent, size] = row.split('|');
      const { lat, lon, state } = WHERE.find(WHERE.line(city));
      return { name, lat, lon, state, rent: +rent, size: +size };
    });
    return list;
  }
  const wages = () => Object.fromEntries(data.wage.states.split(';').map(x => x.split(' ')));
  const average = values => values.reduce((a, b) => a + b, 0) / values.length;

  // -> { rent, wage: 1.2 is a fifth above the US average, perFoot, perHour ($), market, state }, or null outside the US
  function at({ lat, lon, country = 'US' }) {
    if (!data || country !== 'US') return null;
    const city = WHERE.near(lat, lon);
    if (!city || city.nation !== 'US') return null;
    const { state } = city;
    const near = markets()
      .map(m => ({ m, d: km(m, { lat, lon }) }))
      .sort((a, b) => a.d - b.d)[0];
    const market = near.d <= REACH ? near.m : null;
    // away from the markets: what the ones in the same state ask on average
    const same = markets().filter(m => m.state === state);
    const perFoot = market ? market.rent : same.length ? average(same.map(m => m.rent)) : data.rent.us;
    const perHour = +wages()[state] || data.wage.us;
    return {
      rent: perFoot / data.rent.us,
      wage: perHour / data.wage.us,
      perFoot,
      perHour,
      market: market ? market.name : '',
      state,
    };
  }
  // What running a typical building costs there against the average: of $350,000 for people and $7 a pallet for space,
  // space is about 70% at the size of the usual site.
  const SPACE = 0.7;
  const running = place => {
    const here = at(place);
    return here ? SPACE * here.rent + (1 - SPACE) * here.wage : 1;
  };
  return { use, at, markets, running, km };
})();
if (typeof module !== 'undefined') module.exports = LOCAL;
