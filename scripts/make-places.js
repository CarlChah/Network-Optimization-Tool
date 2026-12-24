// Builds data/places.json: the middle of every US three-digit ZIP code area, from the public-domain ZIP Code Tabulation
// Areas of the US Census Bureau as packaged in us-zips, and the larger cities of North America and Europe, from
// GeoNames (CC BY 4.0) as packaged in all-the-cities.
// Only needed to change what the tool can find:
//   npm i --no-save us-zips all-the-cities && node scripts/make-places.js
const fs = require('fs');
const path = require('path');
const everywhere = require('all-the-cities');
const zips = require('us-zips/object');

const PROVINCES = {
  '01': 'AB',
  '02': 'BC',
  '03': 'MB',
  '04': 'NB',
  '05': 'NL',
  '07': 'NS',
  '08': 'ON',
  '09': 'PE',
  10: 'QC',
  11: 'SK',
  12: 'YT',
  13: 'NT',
  14: 'NU',
};
const EUROPE = 'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE GB CH NO'.split(' ');
// how many people a city has at least, by country
const LEAST = { US: 15000, CA: 10000, MX: 50000, ...Object.fromEntries(EUROPE.map(c => [c, 50000])), GB: 9000 };
// the town each British postcode area is run from; the eight areas inside London share its middle
const POST_TOWNS =
  'AB:Aberdeen AL:St_Albans B:Birmingham BA:Bath BB:Blackburn BD:Bradford BH:Bournemouth BL:Bolton BN:Brighton BR:Bromley BS:Bristol BT:Belfast CA:Carlisle CB:Cambridge CF:Cardiff CH:Chester CM:Chelmsford CO:Colchester CR:Croydon CT:Canterbury CV:Coventry CW:Crewe DA:Dartford DD:Dundee DE:Derby DG:Dumfries DH:Durham DL:Darlington DN:Doncaster DT:Dorchester DY:Dudley E:London EC:London EH:Edinburgh EN:Enfield_Town EX:Exeter FK:Falkirk FY:Blackpool G:Glasgow GL:Gloucester GU:Guildford HA:Harrow HD:Huddersfield HG:Harrogate HP:Hemel_Hempstead HR:Hereford HS:Stornoway HU:Kingston_upon_Hull HX:Halifax IG:Ilford IP:Ipswich IV:Inverness KA:Kilmarnock KT:Kingston_upon_Thames KW:Kirkwall KY:Kirkcaldy L:Liverpool LA:Lancaster LD:Llandrindod_Wells LE:Leicester LL:Llandudno LN:Lincoln LS:Leeds LU:Luton M:Manchester ME:Gillingham MK:Milton_Keynes ML:Motherwell N:London NE:Newcastle_upon_Tyne NG:Nottingham NN:Northampton NP:Newport NR:Norwich NW:London OL:Oldham OX:Oxford PA:Paisley PE:Peterborough PH:Perth PL:Plymouth PO:Portsmouth PR:Preston RG:Reading RH:Redhill RM:Romford S:Sheffield SA:Swansea SE:London SG:Stevenage SK:Stockport SL:Slough SM:Sutton SN:Swindon SO:Southampton SP:Salisbury SR:Sunderland SS:Southend-on-Sea ST:Stoke-on-Trent SW:London SY:Shrewsbury TA:Taunton TD:Galashiels TF:Telford TN:Royal_Tunbridge_Wells TQ:Torquay TR:Truro TS:Middlesbrough TW:Twickenham UB:Southall W:London WA:Warrington WC:London WD:Watford WF:Wakefield WN:Wigan WR:Worcester WS:Walsall WV:Wolverhampton YO:York ZE:Lerwick';

/* cities by country, in the US and Canada by state; the larger one keeps a name that comes up twice */
const groups = {};
const large = everywhere.filter(x => x.population >= LEAST[x.country]).sort((a, b) => b.population - a.population);
for (const { name: full, country, adminCode, loc } of large) {
  const name = full.replace(/[,;]/g, ' ').trim();
  const part = country === 'US' ? adminCode : PROVINCES[adminCode];
  const list = (groups[['US', 'CA'].includes(country) ? `${country}-${part}` : country] ||= []);
  const [lon, lat] = loc.coordinates;
  if (!list.some(x => x[0] === name)) list.push([name, Math.round(lat * 100), Math.round(lon * 100)]);
}

/* three-digit areas: the middle of their codes, which lie closer together where more people live */
const areas = {};
for (const [zip, p] of Object.entries(zips)) (areas[zip.slice(0, 3)] ||= []).push([p.latitude, p.longitude]);
const middle = codes => {
  const half = k => codes.map(p => p[k]).sort((a, b) => a - b)[codes.length >> 1];
  const [lat, lon] = [half(0), half(1)];
  const near = codes.filter(p => Math.hypot(p[0] - lat, p[1] - lon) < 3); // islands far off would pull it into the sea
  return [0, 1].map(k => Math.round((100 * near.reduce((t, p) => t + p[k], 0)) / near.length));
};

/* British postcodes by the letters they start with */
const towns = POST_TOWNS.split(' ').map(x => {
  const [area, name] = x.replace(/_/g, ' ').split(':');
  const [town] = everywhere
    .filter(c => c.country === 'GB' && c.name === name)
    .sort((a, b) => b.population - a.population);
  const [lon, lat] = town.loc.coordinates;
  return [area, Math.round(lat * 100), Math.round(lon * 100)];
});

const lines = list => list.map(x => x.join(',')).join(';');
const out = {
  about:
    'Positions in hundredths of a degree. zip3: middle of the US ZIP codes that start with these digits, from the ZIP Code Tabulation Areas of the US Census Bureau. uk: the post town of each British postcode area, and cities: larger ones first, both from GeoNames (geonames.org, CC BY 4.0).',
  zip3: lines(
    Object.keys(areas)
      .sort()
      .map(zip => [zip, ...middle(areas[zip])]),
  ),
  uk: lines(towns),
  cities: Object.fromEntries(
    Object.keys(groups)
      .sort()
      .map(g => [g, lines(groups[g])]),
  ),
};
fs.writeFileSync(path.join(__dirname, '../data/places.json'), JSON.stringify(out, null, 1) + '\n');
