// Which places a truck can drive between, and how far it is by ship between the others. Only networks with a mode that
// runs on the sea use it: there, trucks stay on their side of the water and ships carry what has to cross it.
const OCEANS = (() => {
  // Pieces of land that freight leaves by ship: name, south, north, west, east. The first box that holds a place counts.
  // Coarse on purpose. Britain and Ireland go with Europe, which has ferries and a tunnel; mountains, desert and jungle
  // part the Andes from the rest of South America, and India and Southeast Asia from China, as they do for freight.
  const LANDS = `
    Hawaii 18 23 -161 -154; Caribbean 16.2 23.4 -85 -59; Andes -18.4 1.5 -82 -68.7; Andes 1.5 13 -77.4 -60;
    South America -57 13 -77.4 -34; North America 7 84 -170 -52; Iceland 63 67 -25 -13; Madagascar -26 -11.5 43 51;
    West Africa 4 20 -18 16; Africa -36 20 8 52; North Africa 20 31.7 -18 34; North Africa 31.7 33.2 11.5 25.3;
    North Africa 31.7 36 -10 -1; North Africa 31.7 37.4 -1 11.5; Arabia 12 30.5 34 61; Sri Lanka 5.8 9.85 79.5 82; India 5 37.2 61 92.6;
    Europe 12 82 -25 61; Korea 33 38.6 124.5 129.7; Japan 30 41.6 129.7 142.2; Japan 41.3 45.6 139.3 146;
    Taiwan 21.8 25.4 119.9 122.1; Philippines 4.5 19 117 127; Sumatra 3 6 95 98.9; Sumatra 1.2 3 95 100.5;
    Sumatra -6 1.2 95 106.2; Java -9 -5.8 105 116.2; Borneo -4.5 7.2 108.8 119; Sulawesi -6 2 119 125.5;
    New Guinea -11 0 130 151; New Zealand -48 -34 166 179; Australia -44 -10 112 154;
    Southeast Asia 1.2 18 92.6 109.5; Southeast Asia 18 22.7 92.6 108; China 18 78 61 180`
    .split(';')
    .map(row => /^(\D+?) (-?\d.*)$/.exec(row.trim()))
    .map(([, name, box]) => [name, ...box.split(' ').map(Number)]);
  function landOf({ lat, lon }) {
    const land = LANDS.find(([, south, north, west, east]) => lat >= south && lat < north && lon >= west && lon < east);
    return land ? land[0] : `${Math.round(lat / 4)}, ${Math.round(lon / 4)}`; // some other island
  }
  const apart = (a, b) => landOf(a) !== landOf(b);

  // Ports, and after the bar the corners ships sail around
  const [PORTS, CORNERS] = `
    Vancouver 49.3 -123.1; Los Angeles 33.7 -118.2; Manzanillo 19.05 -104.3; Houston 29.3 -94.7; Veracruz 19.2 -96.1;
    Savannah 32 -80.9; New York 40.5 -74; Halifax 44.6 -63.5; Panama 9 -79.6; Santo Domingo 18.4 -69.9; Honolulu 21.3 -157.9;
    Cartagena 10.4 -75.5; Guayaquil -2.6 -80; Callao -12.05 -77.15; Santos -24 -46.3; Recife -8.05 -34.9;
    Buenos Aires -34.9 -57.5; Valparaiso -33 -71.6; Rotterdam 51.95 4; Hamburg 53.9 9; Algeciras 36.1 -5.4; Genoa 44.3 8.9;
    Piraeus 37.9 23.6; Istanbul 41 28.9; Jeddah 21.5 39.1; Dubai 25.2 55; Tangier 35.9 -5.6; Port Said 31.3 32.3; Lagos 6.4 3.4;
    Cape Town -33.9 18.4; Durban -29.9 31.1; Mombasa -4.1 39.7; Karachi 24.8 67; Mumbai 18.9 72.8; Chennai 13.1 80.4;
    Kolkata 21.6 88.1; Chittagong 22.2 91.8; Colombo 6.95 79.8; Singapore 1.25 103.8; Bangkok 13.1 100.9;
    Ho Chi Minh City 10.3 107; Haiphong 20.7 106.8; Shenzhen 22.4 114; Xiamen 24.4 118.1; Shanghai 31.2 122; Qingdao 36 120.4;
    Tianjin 38.9 117.9; Belawan 3.8 98.7; Jakarta -6.1 106.9; Surabaya -7.2 112.7; Kaohsiung 22.6 120.2; Manila 14.5 120.8;
    Cebu 10.3 123.9; Busan 35.1 129.1; Hakata 33.6 130.3; Kobe 34.6 135.2; Yokohama 35.4 139.7; Fremantle -32.1 115.7;
    Melbourne -38 144.8; Sydney -33.9 151.3; Brisbane -27.3 153.3; Auckland -36.8 174.8
    | Yucatan 21.8 -85.5; Florida 24.3 -81.3; Windward 20 -74; Guajira 13 -71.5; Trinidad 11.5 -60.5; Guiana 6.5 -50;
    Calcanhar -4.8 -35; Horn -56.5 -67; Ushant 48.8 -6; Dover 51 1.5; Skagerrak 57.8 8; Finisterre 43.3 -10; St Vincent 36.8 -9.3;
    Canaries 29 -15; Dakar 14.7 -18; Palmas 4 -7.5; Good Hope -35.5 19; Cap Bon 37.6 11.2; Crete 34.3 23.5; Aden 12.6 43.3;
    Guardafui 12.5 52; Ras al Hadd 22.5 60.3; Hormuz 26.4 56.7; Comorin 7.5 77; Dondra 5.7 80.6; Batticaloa 7.5 82.3;
    Sabang 6 95; Sunda -6.5 105; Hainan 17.5 110.5; Taiwan Strait 24.5 119.3; Wenzhou 27.5 121.6; Jeju 33 126;
    Shandong 37.7 123; Osumi 30.8 130.7; Luzon 20.5 121.5; Palau 8 133; Surigao 10.5 126.5; Bismarck -1 150; Solomon -10 156;
    Coral Sea -17.5 149; Torres -10.5 142; Timor -10 125; Leeuwin -35 115; Otway -39.2 143.5; Howe -37.7 150.2`
    .split('|')
    .map(part =>
      part
        .split(';')
        .map(row => /^(\D+?) (-?[\d.]+) (-?[\d.]+)$/.exec(row.trim()))
        .map(([, name, lat, lon]) => ({ name, lat: +lat, lon: +lon })),
    );
  // the legs of the sea lanes; several names in a row are one lane
  const LANES = `
    Vancouver, Los Angeles, Manzanillo, Panama, Guayaquil, Callao, Valparaiso, Horn, Buenos Aires, Santos, Recife, Calcanhar,
    Guiana, Trinidad, Guajira, Cartagena, Panama, Yucatan, Houston, Florida, Savannah, New York, Halifax, Ushant;
    Yucatan, Veracruz, Houston; Yucatan, Florida; Panama, Windward, New York, Ushant; Windward, Savannah; New York, St Vincent;
    New York, Santo Domingo, Windward; Santo Domingo, Guajira; Santo Domingo, Trinidad; Trinidad, Canaries; Florida, Ushant;
    Vancouver, Yokohama, Los Angeles, Honolulu, Yokohama; Honolulu, Sydney; Los Angeles, Auckland, Panama; Auckland, Valparaiso;
    Auckland, Sydney; Hamburg, Rotterdam, Dover, Ushant, Finisterre, St Vincent, Algeciras, Cap Bon, Crete, Port Said, Jeddah,
    Aden, Guardafui, Ras al Hadd, Hormuz, Dubai; Algeciras, Tangier, St Vincent, Canaries, Dakar, Palmas, Lagos, Cape Town,
    Good Hope, Durban, Mombasa, Guardafui; Dakar, Calcanhar, Canaries; Cape Town, Santos; Cape Town, Calcanhar; Cape Town, Palmas;
    Cap Bon, Genoa, Algeciras; Crete, Piraeus, Istanbul; Piraeus, Port Said; Ras al Hadd, Karachi, Mumbai, Ras al Hadd;
    Guardafui, Mumbai, Comorin, Colombo, Dondra, Batticaloa, Chennai, Kolkata, Chittagong; Guardafui, Comorin; Guardafui, Dondra;
    Comorin, Dondra, Sabang, Singapore; Batticaloa, Sabang, Belawan, Singapore; Chennai, Sabang, Kolkata; Chittagong, Sabang;
    Mombasa, Dondra, Durban; Singapore, Bangkok, Ho Chi Minh City, Singapore, Jakarta, Surabaya, Timor, Torres, Coral Sea, Brisbane;
    Jakarta, Sunda, Fremantle, Dondra; Sunda, Singapore; Sunda, Dondra; Durban, Sunda; Durban, Leeuwin, Fremantle; Surabaya, Singapore;
    Ho Chi Minh City, Hainan, Haiphong; Hainan, Shenzhen, Ho Chi Minh City; Singapore, Shenzhen, Xiamen, Taiwan Strait, Wenzhou,
    Shanghai, Shandong, Tianjin; Singapore, Manila, Shenzhen, Luzon, Osumi; Shenzhen, Taiwan Strait, Kaohsiung, Shenzhen;
    Singapore, Kaohsiung, Luzon, Manila, Cebu, Surigao, Palau, Bismarck, Solomon, Brisbane, Sydney, Howe, Otway, Melbourne;
    Shanghai, Jeju, Busan, Hakata, Shanghai, Osumi, Kobe, Yokohama, Osumi, Kaohsiung; Jeju, Shandong, Qingdao, Jeju, Hakata, Kobe;
    Palau, Luzon; Palau, Osumi; Solomon, Yokohama; Howe, Melbourne; Otway, Leeuwin; Manila, Surabaya; Cebu, Surabaya; Honolulu, Luzon`;

  const KM = (a, b) => {
    const rad = Math.PI / 180;
    const h =
      Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
      Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
    return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  // the shortest way between any two ports, worked out once
  let chart = null;
  function sail() {
    if (chart) return chart;
    const all = [...PORTS, ...CORNERS];
    const index = Object.fromEntries(all.map((p, i) => [p.name, i]));
    const km = all.map((_, i) => all.map((_, j) => (i === j ? 0 : Infinity)));
    for (const lane of LANES.split(';')) {
      const stops = lane.split(',').map(name => index[name.trim()]);
      for (let i = 1; i < stops.length; i++) {
        const [a, b] = [stops[i - 1], stops[i]];
        km[a][b] = km[b][a] = KM(all[a], all[b]);
      }
    }
    for (let k = 0; k < all.length; k++)
      for (let i = 0; i < all.length; i++)
        for (let j = 0; j < all.length; j++) km[i][j] = Math.min(km[i][j], km[i][k] + km[k][j]);
    return (chart = km);
  }
  const ROAD = 1.2; // road distance per straight-line distance
  const REACH = 3000; // km, no farther to a port
  const DEAR = 8; // a km on land costs about as much as this many at sea, so a port close by is worth a detour
  // the ports a place can use, and how far they are by land: those on its own piece of land, or else the nearest one
  const quays = new Map();
  function near(place) {
    const key = `${place.lat},${place.lon}`;
    if (quays.has(key)) return quays.get(key);
    const all = PORTS.map((p, i) => ({ i, km: ROAD * KM(place, p), mine: !apart(place, p) })).sort(
      (a, b) => a.km - b.km,
    );
    const mine = all.filter(p => p.mine);
    const found = mine.length ? mine.filter((p, i) => !i || p.km < REACH) : all.slice(0, 1);
    if (quays.size > 5000) quays.clear(); // places that were dragged over the map
    quays.set(key, found);
    return found;
  }
  // how goods get from one place to another by ship: km at sea, and km on land to and from the ports
  function route(a, b) {
    const km = sail();
    let best = { sea: Infinity, land: Infinity };
    for (const from of near(a))
      for (const to of near(b)) {
        const [sea, land] = [km[from.i][to.i], from.km + to.km];
        if (sea + DEAR * land < best.sea + DEAR * best.land) best = { sea, land };
      }
    return best;
  }
  return { landOf, apart, route, PORTS };
})();
if (typeof module !== 'undefined') module.exports = OCEANS;
