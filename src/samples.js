// Starting networks, and what a new place starts with.
// All figures are illustrative planning assumptions, not quotes. Every one of them can be edited in the tool.
const SAMPLES = (() => {
  const PLACES = typeof CITIES !== 'undefined' ? CITIES : require('./cities.js');
  const WORLD = typeof REGIONS !== 'undefined' ? REGIONS : require('./regions.js');
  const SEA = typeof OCEANS !== 'undefined' ? OCEANS : require('./oceans.js');
  const city = name => PLACES.find(c => c.name === name);

  const PRODUCTS = [
    { id: 'Packaged', value: 900, capacity_use: 1, cost_factor: 1 },
    { id: 'Bulk', value: 450, capacity_use: 1.4, cost_factor: 1.15 },
  ];
  // A mode can charge per vehicle (trip and km), per unit (flat and km), or both. Trucks are priced at what one costs to
  // run, about $1.45 a km; small orders are cheaper as a part load, which is priced per pallet.
  // a box to the door, priced by how far it goes
  const PARCEL = {
    id: 'ground parcel',
    zones: '240: 7.9, 480: 8.4, 965: 9.1, 1600: 9.9, 2250: 10.8, 2900: 12.1, 9999: 13.6',
    speed_km_per_day: 800,
    handling_days: 1,
    ef_kg_per_unit_km: 0.0013,
    outbound: 1,
  };
  const MODES = [
    {
      id: 'truck',
      cost_per_km: 1.45,
      cost_per_trip: 140,
      vehicle_units: 26,
      speed_km_per_day: 650,
      handling_days: 0.5,
      ef_kg_per_km: 1.05,
      outbound: 1,
    },
    {
      id: 'part load',
      cost_per_unit: 38,
      cost_per_unit_km: 0.13,
      min_charge: 95,
      speed_km_per_day: 520,
      handling_days: 1,
      ef_kg_per_unit_km: 0.08,
      outbound: 1,
    },
    {
      id: 'rail',
      cost_per_km: 0.8,
      cost_per_trip: 900,
      vehicle_units: 26,
      speed_km_per_day: 500,
      handling_days: 2.5,
      ef_kg_per_km: 0.32,
      outbound: 0,
    },
    {
      id: 'express',
      cost_per_unit: 45,
      cost_per_unit_km: 0.24,
      min_charge: 120,
      speed_km_per_day: 1300,
      handling_days: 0.25,
      ef_kg_per_unit_km: 0.09,
      outbound: 1,
    },
  ];
  const DUTIES = [
    { from_country: 'CN', to_country: 'US', rate: 0.1, fee: 6 },
    { from_country: 'CN', to_country: 'CA', rate: 0.08, fee: 6 },
    { from_country: 'CN', to_country: 'MX', rate: 0.1, fee: 6 },
    { from_country: 'CN', to_country: 'EU', rate: 0.06, fee: 6 },
    { from_country: 'CN', to_country: 'GB', rate: 0.05, fee: 6 },
    { from_country: 'TR', to_country: 'EU', rate: 0, fee: 5 },
    { from_country: 'TR', to_country: 'GB', rate: 0, fee: 7 },
    { from_country: 'EU', to_country: 'GB', rate: 0, fee: 9 },
    { from_country: 'GB', to_country: 'EU', rate: 0, fee: 9 },
    { from_country: 'EU', to_country: 'CH', rate: 0, fee: 7 },
    { from_country: 'EU', to_country: 'NO', rate: 0, fee: 8 },
    { from_country: 'US', to_country: 'CA', rate: 0, fee: 4 },
    { from_country: 'CA', to_country: 'US', rate: 0, fee: 4 },
    { from_country: 'MX', to_country: 'US', rate: 0, fee: 5 },
    { from_country: 'US', to_country: 'MX', rate: 0, fee: 5 },
    { from_country: 'MX', to_country: 'CA', rate: 0, fee: 8 },
    { from_country: 'CA', to_country: 'MX', rate: 0, fee: 8 },
  ];
  // what a new place starts with when it is dropped on the map
  const newSite = (id, existing = 0, capacity = 120000, fixed = 1200000, handling = 7) => ({
    id,
    capacity,
    fixed_cost: fixed,
    open_cost: existing ? 0 : 1500000,
    close_cost: 800000,
    existing,
    handling_cost: handling,
  });
  const newDemand = (id, total, products, split) => {
    const mix =
      split || (products.length === 1 ? [1] : products.map((_, i) => (i === 0 ? 0.7 : 0.3 / (products.length - 1))));
    return products.map((p, i) => ({ customer: id, product: p.id, qty: Math.round(total * mix[i]) }));
  };

  // sites: city, runs today, capacity (thousand a year), fixed cost ($ thousand a year), handling ($ per unit), and
  // what it can hold if that is not everything
  // sources: [product, supply (thousand a year), price ($)]. Demand follows population: units per million people.
  function network({
    name,
    unit = 'pallets',
    sources,
    sites,
    customers,
    perMillion,
    products = PRODUCTS,
    mix,
    modes = MODES,
    duties = DUTIES,
    weigh = () => 1,
  }) {
    const at = (cityName, id, type, country) => {
      const c = city(cityName);
      return { id, type, country: country || c.country, lat: c.lat, lon: c.lon };
    };
    const markets = customers.split(',').map(c => c.trim());
    const plain = cityName => cityName.replace(/ UK$/, ''); // the list of cities tells Reading UK from the one in the US
    return {
      name,
      unit,
      products: structuredClone(products),
      modes: structuredClone(modes),
      duties: structuredClone(duties),
      nodes: [
        ...sources.map(s => at(s.at, s.id, 'S', s.country)),
        ...sites.map(s => at(s[0], 'DC ' + plain(s[0]), 'W')),
        ...markets.map(c => at(c, plain(c), 'C')),
      ],
      facilities: sites.map(([c, existing, cap, fixed, handling, only]) => ({
        ...newSite('DC ' + plain(c), existing, cap * 1000, fixed * 1000, handling),
        ...(only && { products: only }),
      })),
      supply: sources.flatMap(s =>
        s.makes.map(([product, qty, price]) => ({ supplier: s.id, product, qty: qty * 1000, purchase_price: price })),
      ),
      demand: markets.flatMap(c =>
        newDemand(
          plain(c),
          Math.max(100, Math.round((city(c).pop * weigh(city(c)) * perMillion) / 100) * 100),
          products,
          mix,
        ),
      ),
    };
  }

  const northAmerica = () =>
    network({
      name: 'North America',
      sources: [
        {
          id: 'Plant Columbus',
          at: 'Columbus',
          makes: [
            ['Packaged', 210, 820],
            ['Bulk', 90, 430],
          ],
        },
        { id: 'Plant Hamilton', at: 'Hamilton', makes: [['Packaged', 70, 800]] },
        {
          id: 'Plant Monterrey',
          at: 'Monterrey',
          makes: [
            ['Packaged', 130, 770],
            ['Bulk', 45, 400],
          ],
        },
        {
          id: 'Port of Los Angeles',
          at: 'Los Angeles',
          country: 'CN',
          makes: [
            ['Packaged', 110, 700],
            ['Bulk', 90, 330],
          ],
        },
        { id: 'Port of Savannah', at: 'Savannah', country: 'CN', makes: [['Bulk', 70, 330]] },
      ],
      sites: [
        ['Atlanta', 1, 120, 1300, 7.5],
        ['Chicago', 1, 150, 1600, 8],
        ['Riverside', 1, 150, 1900, 9],
        ['Toronto', 0, 60, 900, 8.5],
        ['Harrisburg', 0, 100, 1200, 7],
        ['Dallas', 0, 90, 1050, 6.8],
        ['Memphis', 0, 90, 950, 6.5],
        ['Indianapolis', 0, 90, 950, 6.6],
        ['Reno', 0, 60, 800, 7.4],
        ['Denver', 0, 55, 850, 7.6],
        ['Seattle', 0, 55, 950, 8.6],
      ],
      customers:
        'New York, Los Angeles, Chicago, Dallas, Houston, Washington, Philadelphia, Atlanta, Miami, Phoenix, Boston, ' +
        'San Francisco, Detroit, Seattle, Minneapolis, San Diego, Tampa, Denver, St. Louis, Orlando, Charlotte, ' +
        'San Antonio, Portland, Pittsburgh, Sacramento, Las Vegas, Cincinnati, Kansas City, Cleveland, Nashville, ' +
        'Jacksonville, Raleigh, Oklahoma City, Salt Lake City, New Orleans, Omaha, Albuquerque, Boise, Toronto, ' +
        'Montréal, Vancouver, Calgary, Edmonton, Winnipeg, Halifax',
      perMillion: 2100,
    });

  const east = () =>
    network({
      name: 'Eastern distributor',
      sources: [
        {
          id: 'Plant Columbus',
          at: 'Columbus',
          makes: [
            ['Packaged', 230, 820],
            ['Bulk', 100, 430],
          ],
        },
        { id: 'Plant Hamilton', at: 'Hamilton', makes: [['Packaged', 110, 800]] },
        { id: 'Port of Savannah', at: 'Savannah', country: 'CN', makes: [['Bulk', 90, 330]] },
      ],
      sites: [
        ['Atlanta', 1, 150, 1500, 7.5],
        ['Chicago', 1, 160, 1700, 8],
        ['Toronto', 1, 90, 1150, 8.5],
        ['Harrisburg', 0, 140, 1350, 7],
        ['Memphis', 0, 120, 1100, 6.5],
        ['Indianapolis', 0, 130, 1150, 6.6],
        ['Charlotte', 0, 110, 1200, 7],
        ['Albany', 0, 90, 1250, 7.6],
      ],
      customers:
        'New York, Philadelphia, Boston, Washington, Pittsburgh, Buffalo, Cleveland, Detroit, Cincinnati, Chicago, ' +
        'Milwaukee, Minneapolis, St. Louis, Louisville, Nashville, Memphis, Atlanta, Charlotte, Raleigh, Richmond, ' +
        'Jacksonville, Orlando, Tampa, Miami, Birmingham, New Orleans, Toronto, Montréal, Ottawa, Québec City, Halifax',
      perMillion: 3000,
    });

  const europe = () =>
    network({
      name: 'Europe',
      sources: [
        { id: 'Plant Stuttgart', at: 'Stuttgart', makes: [['Packaged', 120, 860]] },
        {
          id: 'Plant Katowice',
          at: 'Katowice',
          makes: [
            ['Packaged', 130, 780],
            ['Bulk', 60, 410],
          ],
        },
        {
          id: 'Plant Zaragoza',
          at: 'Zaragoza',
          makes: [
            ['Packaged', 80, 800],
            ['Bulk', 40, 420],
          ],
        },
        {
          id: 'Port of Rotterdam',
          at: 'Rotterdam',
          country: 'CN',
          makes: [
            ['Packaged', 90, 720],
            ['Bulk', 90, 340],
          ],
        },
        { id: 'Plant Istanbul', at: 'Istanbul', makes: [['Bulk', 70, 370]] },
      ],
      sites: [
        ['Frankfurt', 1, 175, 1900, 8.5],
        ['Lyon', 1, 105, 1250, 8.2],
        ['Birmingham UK', 1, 90, 1300, 8.8],
        ['Venlo', 0, 140, 1500, 7.4],
        ['Poznan', 0, 110, 850, 5.4],
        ['Bratislava', 0, 90, 780, 5.6],
        ['Verona', 0, 80, 1050, 7.2],
        ['Zaragoza', 0, 80, 820, 6],
        ['Gothenburg', 0, 50, 900, 8.9],
        ['Lille', 0, 100, 1250, 7.8],
      ],
      customers:
        'London, Paris, Madrid, Barcelona, Milan, Berlin, Rome, Athens, Hamburg, Birmingham UK, Lisbon, Budapest, ' +
        'Naples, Manchester, Munich, Warsaw, Vienna, Stockholm, Stuttgart, Brussels, Frankfurt, Dortmund, Amsterdam, ' +
        'Copenhagen, Prague, Bucharest, Lyon, Marseille, Valencia, Turin, Dublin, Glasgow, Helsinki, Oslo, Zurich, ' +
        'Toulouse, Bordeaux, Seville, Porto, Krakow, Gdansk, Sofia',
      perMillion: 2200,
    });

  // one site, small orders and fast growth: when to open the next ones is the question
  const growing = () =>
    network({
      name: 'Growing brand',
      sources: [
        {
          id: 'Port of Los Angeles',
          at: 'Los Angeles',
          country: 'CN',
          makes: [
            ['Packaged', 60, 640],
            ['Bulk', 30, 310],
          ],
        },
        {
          id: 'Port of Savannah',
          at: 'Savannah',
          country: 'CN',
          makes: [
            ['Packaged', 45, 655],
            ['Bulk', 20, 320],
          ],
        },
        { id: 'Plant Monterrey', at: 'Monterrey', makes: [['Packaged', 40, 700]] },
      ],
      sites: [
        ['Louisville', 1, 60, 850, 8],
        ['Reno', 0, 30, 380, 7.6],
        ['Dallas', 0, 35, 430, 7],
        ['Harrisburg', 0, 40, 520, 7.2],
        ['Atlanta', 0, 35, 460, 7.4],
        ['Riverside', 0, 40, 640, 9],
        ['Joliet', 0, 40, 540, 7.8],
      ],
      customers:
        'New York, Los Angeles, Chicago, Dallas, Houston, Washington, Philadelphia, Atlanta, Miami, Phoenix, Boston, ' +
        'San Francisco, Detroit, Seattle, Minneapolis, San Diego, Tampa, Denver, St. Louis, Charlotte, Portland, ' +
        'Las Vegas, Kansas City, Nashville, Austin, Salt Lake City',
      perMillion: 260,
    });

  // every larger market in the country, and food that only fits in a site with cold rooms
  const retailer = () =>
    network({
      name: 'National retailer',
      products: [
        { id: 'Household', value: 700, capacity_use: 1, cost_factor: 1 },
        { id: 'Bulky', value: 520, capacity_use: 1.5, cost_factor: 1.2 },
        { id: 'Chilled food', value: 1100, capacity_use: 1.2, cost_factor: 1.3 },
      ],
      mix: [0.55, 0.2, 0.25],
      sources: [
        {
          id: 'Port of Los Angeles',
          at: 'Los Angeles',
          country: 'CN',
          makes: [
            ['Household', 330, 480],
            ['Bulky', 90, 350],
          ],
        },
        {
          id: 'Port of Savannah',
          at: 'Savannah',
          country: 'CN',
          makes: [
            ['Household', 180, 490],
            ['Bulky', 60, 355],
          ],
        },
        { id: 'Port of Newark', at: 'Newark', country: 'CN', makes: [['Household', 160, 500]] },
        {
          id: 'Plant Monterrey',
          at: 'Monterrey',
          makes: [
            ['Household', 110, 530],
            ['Bulky', 110, 380],
          ],
        },
        { id: 'Plant Greenville', at: 'Greenville', makes: [['Bulky', 80, 410]] },
        { id: 'Food Fresno', at: 'Fresno', makes: [['Chilled food', 130, 760]] },
        { id: 'Food Madison', at: 'Madison', makes: [['Chilled food', 120, 740]] },
        { id: 'Food Allentown', at: 'Allentown', makes: [['Chilled food', 80, 790]] },
      ],
      sites: [
        ['Riverside', 1, 300, 3900, 8.6],
        ['Joliet', 1, 300, 3500, 7.8],
        ['Allentown', 1, 260, 3300, 7.9],
        ['Atlanta', 1, 260, 2900, 7.2],
        ['Fort Worth', 1, 220, 2500, 6.9],
        ['Memphis', 0, 240, 2200, 6.3, 'Household, Bulky'],
        ['Indianapolis', 0, 240, 2400, 6.5],
        ['Columbus', 0, 220, 2300, 6.6],
        ['Greensboro', 0, 200, 2000, 6.6],
        ['Savannah', 0, 220, 2000, 6.6, 'Household, Bulky'],
        ['Orlando', 0, 160, 1900, 7.1],
        ['Harrisburg', 0, 220, 2500, 7],
        ['Albany', 0, 140, 1800, 7.4],
        ['Kansas City', 0, 200, 2000, 6.5],
        ['Minneapolis', 0, 140, 1700, 7.4],
        ['Denver', 0, 140, 1800, 7.5],
        ['Salt Lake City', 0, 150, 1700, 7.1],
        ['Phoenix', 0, 180, 2100, 7.3],
        ['Reno', 0, 160, 1700, 7.2, 'Household, Bulky'],
        ['Stockton', 0, 160, 2200, 8.2],
        ['Seattle', 0, 140, 2100, 8.5],
        ['San Antonio', 0, 160, 1800, 6.8],
      ],
      customers: PLACES.filter(c => c.country === 'US' && !['Honolulu', 'Anchorage'].includes(c.name))
        .map(c => c.name)
        .join(','),
      perMillion: 4000,
    });

  // orders that go to people's homes, one box at a time: the price follows the distance zone, and a region that orders
  // enough gets a truck to a local hub first ("zone skip")
  const online = () =>
    network({
      name: 'Online shop',
      unit: 'orders',
      products: [
        { id: 'Small box', value: 45, capacity_use: 1, cost_factor: 1 },
        { id: 'Large box', value: 120, capacity_use: 3, cost_factor: 1.7 },
      ],
      mix: [0.8, 0.2],
      modes: [
        { ...MODES[0], vehicle_units: 1600, outbound: 0 },
        { ...MODES[2], vehicle_units: 1600 },
        PARCEL,
        {
          id: 'zone skip',
          cost_per_km: 1.45,
          cost_per_trip: 140,
          vehicle_units: 1600,
          cost_per_unit: 7.4,
          speed_km_per_day: 650,
          handling_days: 1.25,
          ef_kg_per_km: 1.05,
          outbound: 1,
        },
        {
          id: 'two-day air',
          zones: '240: 14, 480: 15, 965: 17.5, 1600: 21, 2250: 24.5, 2900: 27, 9999: 30',
          speed_km_per_day: 3000,
          handling_days: 0.5,
          ef_kg_per_unit_km: 0.006,
          outbound: 1,
        },
      ],
      duties: DUTIES.map(d => ({ ...d, fee: +(d.fee / 50).toFixed(2) })),
      sources: [
        {
          id: 'Port of Los Angeles',
          at: 'Los Angeles',
          country: 'CN',
          makes: [
            ['Small box', 3000, 17],
            ['Large box', 700, 44],
          ],
        },
        { id: 'Port of Savannah', at: 'Savannah', country: 'CN', makes: [['Small box', 1800, 17.5]] },
        {
          id: 'Plant Monterrey',
          at: 'Monterrey',
          makes: [
            ['Small box', 1200, 19],
            ['Large box', 600, 48],
          ],
        },
        { id: 'Plant Greensboro', at: 'Greensboro', makes: [['Large box', 500, 55]] },
      ],
      sites: [
        ['Columbus', 1, 5200, 5200, 2.9],
        ['Reno', 0, 1800, 2100, 2.8],
        ['Riverside', 0, 2000, 3000, 3.2],
        ['Phoenix', 0, 1800, 2200, 2.7],
        ['Dallas', 0, 2000, 2300, 2.6],
        ['Kansas City', 0, 1600, 1800, 2.5],
        ['Indianapolis', 0, 2000, 2200, 2.6],
        ['Atlanta', 0, 2000, 2200, 2.6],
        ['Harrisburg', 0, 2200, 2700, 2.9],
        ['Orlando', 0, 1400, 1800, 2.7],
        ['Seattle', 0, 1200, 1900, 3.3],
      ],
      customers:
        'New York, Los Angeles, Chicago, Dallas, Houston, Washington, Philadelphia, Atlanta, Miami, Phoenix, Boston, ' +
        'San Francisco, Riverside, Detroit, Seattle, Minneapolis, San Diego, Tampa, Denver, Baltimore, St. Louis, ' +
        'Charlotte, Orlando, San Antonio, Portland, Pittsburgh, Austin, Sacramento, Las Vegas, Cincinnati, Kansas City, ' +
        'Columbus, Cleveland, Indianapolis, Nashville, Raleigh, Milwaukee, Jacksonville, Oklahoma City, Memphis, ' +
        'Louisville, New Orleans, Buffalo, Salt Lake City, Albuquerque, Omaha, Boise, Billings',
      perMillion: 15000,
    });

  // a region or a country of regions.js
  function region(r) {
    const sources = WORLD.sources(r.sources);
    const sites = WORLD.sites(r.sites, name => city(name).country);
    const markets = WORLD.customers(r.customers);
    const places = [...sources.map(s => s.at), ...sites.map(s => s.city), ...markets].map(city);
    const ships = places.some(p => SEA.apart(p, places[0]));
    const modes = WORLD.land(MODES, r);
    const net = network({
      name: r.name,
      sources,
      sites: sites.map(s => [s.city, s.existing, s.room, s.running, s.handling]),
      customers: r.customers,
      perMillion: r.perMillion,
      modes: ships ? [...modes.map(m => ({ ...m, over: 'land' })), ...WORLD.OVERSEAS] : modes,
      duties: WORLD.duties([
        ...new Set([...sources.map(s => s.country), ...places.map(p => p.country)].filter(Boolean)),
      ]),
      weigh: r.kind === 'region' ? c => WORLD.LEVEL[c.country].buys : undefined,
    });
    const round = v => Math.round(v / 50000) * 50000;
    net.facilities.forEach((f, i) => {
      f.open_cost = round(f.open_cost * sites[i].moving);
      f.close_cost = round(f.close_cost * sites[i].moving);
    });
    net.promise = r.promise;
    return net;
  }

  const blank = () => ({
    name: 'My network',
    unit: 'pallets',
    nodes: [],
    products: structuredClone(PRODUCTS),
    modes: structuredClone(MODES),
    duties: structuredClone(DUTIES),
    facilities: [],
    supply: [],
    demand: [],
  });

  // What the setup offers: regions first, then one country at a time. Growth is the yearly demand growth the long-term
  // plan starts with, and the goals are what differs from the usual ones.
  const world = WORLD.LIST.map(r => ({
    ...Object.fromEntries(['id', 'name', 'kind', 'text', 'growth'].map(k => [k, r[k]])),
    make: () => region(r),
  }));
  const regions = [
    ...world.filter(r => r.kind === 'region'),
    {
      id: 'europe',
      name: 'Europe',
      kind: 'region',
      text: 'Cheaper labor in the east, customs at the edges.',
      make: europe,
      growth: 4,
    },
    {
      id: 'northAmerica',
      name: 'North America',
      kind: 'region',
      text: 'Plants in three countries, and two ports with goods from China.',
      make: northAmerica,
      growth: 5,
    },
  ];
  const ORDER = ['global', 'asia', 'europe', 'northAmerica', 'southAmerica'];
  const byName = (a, b) => (a.name < b.name ? -1 : 1);
  const list = [
    ...regions.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id)),
    ...world.filter(r => r.kind === 'country').sort(byName),
    // kinds of companies, all in the US: saved studies may hold one, and the tests use them
    { id: 'east', name: 'Eastern distributor', kind: 'company', make: east, growth: 3 },
    { id: 'growing', name: 'Growing brand', kind: 'company', make: growing, growth: 20 },
    { id: 'retailer', name: 'National retailer', kind: 'company', make: retailer, growth: 3 },
    {
      id: 'online',
      name: 'Online shop',
      kind: 'company',
      make: online,
      growth: 15,
      goals: { lostSale: 110, deliveries: 6 },
    },
  ];

  return {
    CITIES: PLACES,
    MODES,
    PARCEL,
    DUTIES,
    PRODUCTS,
    newSite,
    newDemand,
    list,
    templates: { northAmerica, east, europe, growing, retailer, online, blank },
  };
})();
if (typeof module !== 'undefined') module.exports = SAMPLES;
