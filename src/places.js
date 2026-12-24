// Finds places: by US ZIP code, by Canadian postal code, by city with or without its state or country, or by one line
// such as “Dallas, TX 75201”. The positions come from data/places.json; nothing is looked up on the internet.
const PLACES = (() => {
  const METROS = typeof CITIES !== 'undefined' ? CITIES : require('./cities.js');
  const STATES = typeof US_STATES !== 'undefined' ? US_STATES : require('./states.js');
  const PROVINCES = {
    ...{ AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador' },
    ...{ NS: 'Nova Scotia', ON: 'Ontario', PE: 'Prince Edward Island', QC: 'Quebec', SK: 'Saskatchewan' },
    ...{ YT: 'Yukon', NT: 'Northwest Territories', NU: 'Nunavut' },
  };
  const NATIONS = {
    ...{ US: 'united states|usa|united states of america|america|us', CA: 'canada|can', MX: 'mexico|mex|mejico' },
    ...{ AT: 'austria|aut', BE: 'belgium|bel', BG: 'bulgaria|bgr', HR: 'croatia|hrv', CY: 'cyprus|cyp' },
    ...{ CZ: 'czechia|czech republic|cze', DK: 'denmark|dnk', EE: 'estonia|est', FI: 'finland|fin', FR: 'france|fra' },
    ...{ DE: 'germany|deutschland|deu|ger', GR: 'greece|grc|el', HU: 'hungary|hun', IE: 'ireland|irl' },
    ...{ IT: 'italy|italia|ita', LV: 'latvia|lva', LT: 'lithuania|ltu', LU: 'luxembourg|lux', MT: 'malta|mlt' },
    ...{ NL: 'netherlands|the netherlands|holland|nld', PL: 'poland|polska|pol', PT: 'portugal|prt' },
    ...{ RO: 'romania|rou', SK: 'slovakia|svk', SI: 'slovenia|svn', ES: 'spain|espana|esp', SE: 'sweden|swe' },
    ...{ GB: 'united kingdom|great britain|uk|england|scotland|wales|gbr', CH: 'switzerland|che', NO: 'norway|nor' },
  };
  // a place each Canadian postal district can stand for, where the city is not known
  const DISTRICTS =
    'A4756-5271 B4465-6357 C4624-6313 E4609-6478 G4681-7121 H4550-7357 J4561-7373 K4542-7570 L4359-7964 M4370-7942 N4298-8125 P4649-8099 R4990-9714 S5120-10580 T5227-11381 V4928-12312 X6245-11437 Y6072-13506';
  // spellings of one city; the second is the one used here
  const ALSO =
    'koln:cologne munchen:munich nurnberg:nuremberg wien:vienna praha:prague warszawa:warsaw krakow:cracow milano:milan roma:rome torino:turin napoli:naples firenze:florence venezia:venice genova:genoa lisboa:lisbon geneve:geneva antwerpen:antwerp gent:ghent bruxelles:brussels brussel:brussels kobenhavn:copenhagen goteborg:gothenburg bucuresti:bucharest athina:athens sevilla:seville hannover:hanover braunschweig:brunswick zurich:zuerich quebec:quebec_city newyorkcity:new_york nyc:new_york washingtondc:washington denhaag:the_hague sgravenhage:the_hague';
  const alias = Object.fromEntries(ALSO.split(' ').map(x => x.replace(/_/g, ' ').split(/:(.*)/)));
  const WORDS = { st: 'saint', ste: 'sainte', ft: 'fort', mt: 'mount' };
  const plain = s =>
    String(s ?? '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/['’.]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const key = s => {
    const name = plain(s)
      .split(' ')
      .map(w => WORDS[w] || w)
      .join(' ');
    return alias[name.replace(/ /g, '')] || name;
  };

  let data = null;
  let index = null; // { zip: { 752: [lat, lon] }, city: { name: [{ name, nation, state, lat, lon }] } }
  const use = raw => {
    data = raw;
    index = null;
  };
  function ready() {
    if (index) return index;
    index = { zip: {}, city: {}, list: [] };
    if (!data) return index;
    for (const row of data.zip3.split(';')) {
      const [zip, lat, lon] = row.split(',');
      index.zip[zip] = [lat / 100, lon / 100];
    }
    for (const [group, text] of Object.entries(data.cities)) {
      const [nation, state = ''] = group.split('-');
      text.split(';').forEach((row, rank) => {
        const [name, lat, lon] = row.split(',');
        const c = { name, nation, state, lat: lat / 100, lon: lon / 100, rank };
        index.list.push(c);
        for (const k of new Set([key(name), key(name.replace(/ (am|an der|upon|sur|del|de la) .*| \(.*/i, ''))]))
          (index.city[k] ||= []).push(c);
      });
    }
    return index;
  }
  const nation = v => {
    const s = plain(v);
    if (!s) return '';
    const code = s.toUpperCase();
    return NATIONS[code] ? code : Object.keys(NATIONS).find(k => NATIONS[k].split('|').includes(s)) || '?';
  };
  const region = v => {
    const us = STATES.find(v);
    if (us) return { nation: 'US', state: us.code };
    const s = plain(v);
    const ca = s && Object.keys(PROVINCES).find(k => k.toLowerCase() === s || plain(PROVINCES[k]) === s);
    return ca ? { nation: 'CA', state: ca } : null;
  };

  // “Dallas, TX 75201”, “Toronto ON M5V 2T6”, “Lyon, France” -> { city, state, zip, country }
  function line(text) {
    let s = String(text ?? '').trim();
    const out = { city: '', state: '', zip: '', country: '' };
    const parts = s.split(/\s*,\s*/).filter(Boolean);
    if (parts.length > 1 && nation(parts[parts.length - 1]) !== '?' && !region(parts[parts.length - 1]))
      out.country = parts.pop();
    s = parts.join(', ');
    const zip = /(?:^|[\s,])(\d{5}(?:-\d{4})?|[A-Za-z]\d[A-Za-z](?:\s?\d[A-Za-z]\d)?)$/.exec(s);
    if (zip) {
      out.zip = zip[1];
      s = s.slice(0, zip.index).replace(/[\s,]+$/, '');
    }
    const st = /^(.*?)[\s,]+([A-Za-z]{2})$/.exec(s);
    const long = s.split(/\s*,\s*/);
    if (st && region(st[2])) [out.city, out.state] = [st[1], st[2]];
    else if (long.length > 1 && region(long[long.length - 1])) {
      out.state = long.pop();
      out.city = long.join(', ');
    } else out.city = s;
    out.city = out.city.replace(/[\s,]+$/, '');
    return out;
  }

  // -> { lat, lon, nation, state, by: 'zip' or 'city' or 'area' } or null
  function find({ city = '', state = '', zip = '', country = '' }) {
    const { zip: zips, city: cities } = ready();
    let code = String(zip ?? '')
      .trim()
      .toUpperCase();
    const at = region(state);
    let where = nation(country);
    if (!where && at) where = at.nation;
    if (!where && /^[A-Z]\d[A-Z]/.test(code)) where = 'CA';
    if (where === 'US' || !where) {
      code = code.replace(/\.0$/, '');
      // a spreadsheet drops the zeros in front: 2139 is 02139
      if (/^\d{3,4}$/.test(code) && (where || at)) code = code.padStart(5, '0');
      if (/^\d{5}(-?\d{4})?$/.test(code)) {
        const first = +code.slice(0, 3);
        // some codes only hold post boxes: the nearest code in the same district
        for (let d = 0; d < 10; d++)
          for (const n of [first - d, first + d]) {
            const p = zips[String(n).padStart(3, '0')];
            if (p && Math.floor(n / 100) === Math.floor(first / 100))
              return { lat: p[0], lon: p[1], nation: 'US', state: at ? at.state : '', by: 'zip' };
          }
      }
    }
    const named = (city && cities[key(city)]) || [];
    const fits = named.filter(c => (!where || c.nation === where) && (!at || c.nation !== at.nation || c.state === at.state)); // prettier-ignore
    // of several with one name and no state to tell them apart, the one that is a metro area
    const metro = fits.length > 1 && !at && METROS.find(m => key(m.name) === key(city));
    const off = c => (metro ? Math.hypot(c.lat - metro.lat, c.lon - metro.lon) : c.rank);
    const best = fits.sort((a, b) => off(a) - off(b))[0];
    if (best) return { lat: best.lat, lon: best.lon, nation: best.nation, state: best.state, by: 'city' };
    if (where === 'CA' && /^[A-Z]\d[A-Z]/.test(code)) {
      const d = new RegExp(`${code[0]}(\\d{4})(-\\d+)`).exec(DISTRICTS);
      if (d) return { lat: d[1] / 100, lon: d[2] / 100, nation: 'CA', state: at ? at.state : '', by: 'area' };
    }
    // “Cologne, DE”: not Delaware but the country
    return state && !country && nation(state) !== '?' ? find({ city, zip, country: state }) : null;
  }

  // the known city closest to a point; larger ones win against a small one next to them
  function near(lat, lon) {
    let best = null;
    let least = Infinity;
    for (const c of ready().list) {
      const d = Math.hypot(c.lat - lat, (c.lon - lon) * Math.cos((lat * Math.PI) / 180)) * 111 + Math.min(40, c.rank * 2); // prettier-ignore
      if (d < least) [best, least] = [c, d];
    }
    return best;
  }
  return { use, find, line, near, nation, region, count: () => ready().list.length };
})();
if (typeof module !== 'undefined') module.exports = PLACES;
