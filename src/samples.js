// Starting networks, and what a new place starts with.
// All figures are illustrative planning assumptions, not quotes. Every one of them can be edited in the tool.
const SAMPLES = (() => {
  const PLACES = typeof CITIES !== 'undefined' ? CITIES : require('./cities.js');
  const city = name => PLACES.find(c => c.name === name);

  const PRODUCTS = [
    { id: 'Packaged', value: 900, capacity_use: 1, cost_factor: 1 },
    { id: 'Bulk', value: 450, capacity_use: 1.4, cost_factor: 1.15 },
  ];
  // A mode can charge per vehicle (trip and km), per unit (flat and km), or both. Trucks are priced at what one costs to
  // run, about $1.45 a km; small orders are cheaper as a part load, which is priced per pallet.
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
  const newDemand = (id, total, products) => {
    const mix = products.length === 1 ? [1] : products.map((_, i) => (i === 0 ? 0.7 : 0.3 / (products.length - 1)));
    return products.map((p, i) => ({ customer: id, product: p.id, qty: Math.round(total * mix[i]) }));
  };

  // sites: city, runs today, capacity (thousand a year), fixed cost ($ thousand a year), handling ($ per unit)
  // sources: [product, supply (thousand a year), price ($)]. Demand follows population: units per million people.
  function network({ name, sources, sites, customers, perMillion }) {
    const at = (cityName, id, type, country) => {
      const c = city(cityName);
      return { id, type, country: country || c.country, lat: c.lat, lon: c.lon };
    };
    const markets = customers.split(',').map(c => c.trim());
    return {
      name,
      unit: 'pallets',
      products: structuredClone(PRODUCTS),
      modes: structuredClone(MODES),
      duties: structuredClone(DUTIES),
      nodes: [
        ...sources.map(s => at(s.at, s.id, 'S', s.country)),
        ...sites.map(s => at(s[0], 'DC ' + s[0], 'W')),
        ...markets.map(c => at(c, c, 'C')),
      ],
      facilities: sites.map(([c, existing, cap, fixed, handling]) =>
        newSite('DC ' + c, existing, cap * 1000, fixed * 1000, handling),
      ),
      supply: sources.flatMap(s =>
        s.makes.map(([product, qty, price]) => ({ supplier: s.id, product, qty: qty * 1000, purchase_price: price })),
      ),
      demand: markets.flatMap(c =>
        newDemand(c, Math.max(100, Math.round((city(c).pop * perMillion) / 100) * 100), PRODUCTS),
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

  // what the start screen offers; growth is the yearly demand growth the long-term plan starts with
  const list = [
    {
      id: 'northAmerica',
      name: 'North America',
      text: 'Three warehouses serve 45 markets. Plants in three countries, two ports.',
      make: northAmerica,
      growth: 5,
    },
    {
      id: 'europe',
      name: 'Europe',
      text: 'Cheaper labor in the east, customs at the edges, 42 markets.',
      make: europe,
      growth: 4,
    },
    {
      id: 'east',
      name: 'Eastern distributor',
      text: 'A denser network where most orders arrive the next day.',
      make: east,
      growth: 3,
    },
    {
      id: 'growing',
      name: 'Growing brand',
      text: 'One warehouse, small orders, 20% growth a year. What opens next?',
      make: growing,
      growth: 20,
    },
  ];

  return {
    CITIES: PLACES,
    MODES,
    DUTIES,
    PRODUCTS,
    newSite,
    newDemand,
    list,
    templates: { northAmerica, east, europe, growing, blank },
  };
})();
if (typeof module !== 'undefined') module.exports = SAMPLES;
