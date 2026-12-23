// Starting networks and the city list used to name places dropped on the map.
// All figures are illustrative planning assumptions, not quotes. Every one of them can be edited in the tool.
const SAMPLES = (() => {
  // name, country, latitude, longitude, metro population in millions (rounded)
  const CITIES = [
    ['New York', 'US', 40.71, -74.01, 19.5], ['Los Angeles', 'US', 34.05, -118.24, 12.9], ['Chicago', 'US', 41.88, -87.63, 9.3], ['Dallas', 'US', 32.78, -96.8, 8.1],
    ['Houston', 'US', 29.76, -95.37, 7.5], ['Washington', 'US', 38.91, -77.04, 6.3], ['Philadelphia', 'US', 39.95, -75.17, 6.2], ['Atlanta', 'US', 33.75, -84.39, 6.3],
    ['Miami', 'US', 25.76, -80.19, 6.2], ['Phoenix', 'US', 33.45, -112.07, 5.1], ['Boston', 'US', 42.36, -71.06, 4.9], ['San Francisco', 'US', 37.77, -122.42, 4.6],
    ['Riverside', 'US', 33.95, -117.4, 4.7], ['Detroit', 'US', 42.33, -83.05, 4.3], ['Seattle', 'US', 47.61, -122.33, 4.0], ['Minneapolis', 'US', 44.98, -93.27, 3.7],
    ['San Diego', 'US', 32.72, -117.16, 3.3], ['Tampa', 'US', 27.95, -82.46, 3.3], ['Denver', 'US', 39.74, -104.99, 3.0], ['Baltimore', 'US', 39.29, -76.61, 2.8],
    ['St. Louis', 'US', 38.63, -90.2, 2.8], ['Orlando', 'US', 28.54, -81.38, 2.8], ['Charlotte', 'US', 35.23, -80.84, 2.8], ['San Antonio', 'US', 29.42, -98.49, 2.7],
    ['Portland', 'US', 45.52, -122.68, 2.5], ['Austin', 'US', 30.27, -97.74, 2.5], ['Pittsburgh', 'US', 40.44, -80.0, 2.4], ['Sacramento', 'US', 38.58, -121.49, 2.4],
    ['Las Vegas', 'US', 36.17, -115.14, 2.3], ['Cincinnati', 'US', 39.1, -84.51, 2.3], ['Kansas City', 'US', 39.1, -94.58, 2.2], ['Columbus', 'US', 39.96, -83.0, 2.2],
    ['Cleveland', 'US', 41.5, -81.69, 2.2], ['Indianapolis', 'US', 39.77, -86.16, 2.1], ['Nashville', 'US', 36.16, -86.78, 2.1], ['Virginia Beach', 'US', 36.85, -75.98, 1.8],
    ['Jacksonville', 'US', 30.33, -81.66, 1.7], ['Milwaukee', 'US', 43.04, -87.91, 1.6], ['Raleigh', 'US', 35.78, -78.64, 1.5], ['Oklahoma City', 'US', 35.47, -97.52, 1.5],
    ['Louisville', 'US', 38.25, -85.76, 1.4], ['Richmond', 'US', 37.54, -77.44, 1.3], ['Memphis', 'US', 35.15, -90.05, 1.3], ['Salt Lake City', 'US', 40.76, -111.89, 1.3],
    ['Birmingham', 'US', 33.52, -86.8, 1.2], ['Buffalo', 'US', 42.89, -78.88, 1.2], ['Fresno', 'US', 36.74, -119.79, 1.2], ['Tulsa', 'US', 36.15, -95.99, 1.0],
    ['Tucson', 'US', 32.22, -110.97, 1.1], ['New Orleans', 'US', 29.95, -90.07, 1.0], ['Omaha', 'US', 41.26, -95.93, 1.0], ['El Paso', 'US', 31.76, -106.49, 0.9],
    ['Albuquerque', 'US', 35.08, -106.65, 0.9], ['Knoxville', 'US', 35.96, -83.92, 0.9], ['Albany', 'US', 42.65, -73.76, 0.9], ['Boise', 'US', 43.62, -116.2, 0.8],
    ['Des Moines', 'US', 41.59, -93.62, 0.7], ['Harrisburg', 'US', 40.27, -76.88, 0.6], ['Spokane', 'US', 47.66, -117.43, 0.6], ['Little Rock', 'US', 34.75, -92.29, 0.8],
    ['Savannah', 'US', 32.08, -81.09, 0.4], ['Reno', 'US', 39.53, -119.81, 0.5], ['Fargo', 'US', 46.88, -96.79, 0.3], ['Billings', 'US', 45.78, -108.5, 0.2], ['Anchorage', 'US', 61.22, -149.9, 0.4],
    ['Toronto', 'CA', 43.65, -79.38, 6.8], ['Montréal', 'CA', 45.5, -73.57, 4.5], ['Vancouver', 'CA', 49.28, -123.12, 2.9], ['Calgary', 'CA', 51.05, -114.07, 1.7],
    ['Edmonton', 'CA', 53.55, -113.49, 1.6], ['Ottawa', 'CA', 45.42, -75.7, 1.5], ['Winnipeg', 'CA', 49.9, -97.14, 0.9], ['Québec City', 'CA', 46.81, -71.21, 0.8],
    ['Hamilton', 'CA', 43.26, -79.87, 0.8], ['Halifax', 'CA', 44.65, -63.57, 0.5], ['Saskatoon', 'CA', 52.13, -106.67, 0.3], ['Regina', 'CA', 50.45, -104.62, 0.3], ['Thunder Bay', 'CA', 48.38, -89.25, 0.1],
    ['Mexico City', 'MX', 19.43, -99.13, 22.0], ['Monterrey', 'MX', 25.69, -100.32, 5.3], ['Guadalajara', 'MX', 20.66, -103.35, 5.3], ['Tijuana', 'MX', 32.51, -117.04, 2.2], ['Laredo', 'US', 27.51, -99.51, 0.3],
  ].map(([name, country, lat, lon, pop]) => ({ name, country, lat, lon, pop }));
  const city = name => CITIES.find(c => c.name === name);

  const PRODUCTS = [{ id: 'Packaged', value: 900, capacity_use: 1, cost_factor: 1 }, { id: 'Bulk', value: 450, capacity_use: 1.4, cost_factor: 1.15 }];
  // cost_per_unit and handling_days are charged once per lane: rail pays for the drayage and terminal time at both ends
  const MODES = [
    { id: 'truck', cost_per_unit_km: 0.11, cost_per_unit: 0, speed_km_per_day: 650, handling_days: 0.5, ef_kg_per_unit_km: 0.06, outbound: 1 },
    { id: 'rail', cost_per_unit_km: 0.05, cost_per_unit: 28, speed_km_per_day: 500, handling_days: 2, ef_kg_per_unit_km: 0.02, outbound: 0 },
    { id: 'express', cost_per_unit_km: 0.2, cost_per_unit: 4, speed_km_per_day: 1300, handling_days: 0.25, ef_kg_per_unit_km: 0.07, outbound: 1 },
  ];
  const DUTIES = [
    { from_country: 'CN', to_country: 'US', rate: 0.1, fee: 6 }, { from_country: 'CN', to_country: 'CA', rate: 0.08, fee: 6 }, { from_country: 'CN', to_country: 'MX', rate: 0.1, fee: 6 },
    { from_country: 'US', to_country: 'CA', rate: 0, fee: 4 }, { from_country: 'CA', to_country: 'US', rate: 0, fee: 4 },
    { from_country: 'MX', to_country: 'US', rate: 0, fee: 5 }, { from_country: 'US', to_country: 'MX', rate: 0, fee: 5 }, { from_country: 'MX', to_country: 'CA', rate: 0, fee: 8 }, { from_country: 'CA', to_country: 'MX', rate: 0, fee: 8 },
  ];
  // what a new place starts with when it is dropped on the map
  const newSite = (id, existing = 0, capacity = 120000, fixed = 1200000, handling = 7) => ({ id, capacity, fixed_cost: fixed, open_cost: existing ? 0 : 1500000, close_cost: 800000, existing, handling_cost: handling });
  const newDemand = (id, total, products) => { const mix = products.length === 1 ? [1] : products.map((_, i) => i === 0 ? 0.7 : 0.3 / (products.length - 1)); return products.map((p, i) => ({ customer: id, product: p.id, qty: Math.round(total * mix[i]) })); };

  function network(name, sources, sites, customers, perMillion) {
    const at = (cityName, id, type, country) => { const c = city(cityName); return { id, type, country: country || c.country, lat: c.lat, lon: c.lon }; };
    return {
      name, unit: 'pallets', products: structuredClone(PRODUCTS), modes: structuredClone(MODES), duties: structuredClone(DUTIES),
      nodes: [...sources.map(s => at(s.at, s.id, 'S', s.country)), ...sites.map(s => at(s[0], 'DC ' + s[0], 'W')), ...customers.map(c => at(c, c, 'C'))],
      facilities: sites.map(([c, existing, cap, fixed, handling]) => newSite('DC ' + c, existing, cap * 1000, fixed * 1000, handling)),
      supply: sources.flatMap(s => s.makes.map(([product, qty, price]) => ({ supplier: s.id, product, qty: qty * 1000, purchase_price: price }))),
      demand: customers.flatMap(c => newDemand(c, Math.round(city(c).pop * perMillion / 100) * 100, PRODUCTS)),
    };
  }

  const northAmerica = () => network('North America',
    [
      { id: 'Plant Columbus', at: 'Columbus', makes: [['Packaged', 210, 820], ['Bulk', 90, 430]] },
      { id: 'Plant Hamilton', at: 'Hamilton', makes: [['Packaged', 70, 800]] },
      { id: 'Plant Monterrey', at: 'Monterrey', makes: [['Packaged', 130, 770], ['Bulk', 45, 400]] },
      { id: 'Port of Los Angeles', at: 'Los Angeles', country: 'CN', makes: [['Packaged', 110, 700], ['Bulk', 90, 330]] },
      { id: 'Port of Savannah', at: 'Savannah', country: 'CN', makes: [['Bulk', 70, 330]] },
    ],
    [   // city, runs today, capacity (thousand a year), fixed cost ($ thousand a year), handling $ per unit
      ['Atlanta', 1, 120, 1300, 7.5], ['Chicago', 1, 150, 1600, 8], ['Riverside', 1, 150, 1900, 9], ['Toronto', 0, 60, 900, 8.5], ['Harrisburg', 0, 100, 1200, 7],
      ['Dallas', 0, 90, 1050, 6.8], ['Memphis', 0, 90, 950, 6.5], ['Indianapolis', 0, 90, 950, 6.6], ['Reno', 0, 60, 800, 7.4], ['Denver', 0, 55, 850, 7.6], ['Seattle', 0, 55, 950, 8.6],
    ],
    ['New York', 'Los Angeles', 'Chicago', 'Dallas', 'Houston', 'Washington', 'Philadelphia', 'Atlanta', 'Miami', 'Phoenix', 'Boston', 'San Francisco', 'Detroit', 'Seattle', 'Minneapolis', 'San Diego', 'Tampa', 'Denver',
      'St. Louis', 'Orlando', 'Charlotte', 'San Antonio', 'Portland', 'Pittsburgh', 'Sacramento', 'Las Vegas', 'Cincinnati', 'Kansas City', 'Cleveland', 'Nashville', 'Jacksonville', 'Raleigh', 'Oklahoma City', 'Salt Lake City',
      'New Orleans', 'Omaha', 'Albuquerque', 'Boise', 'Toronto', 'Montréal', 'Vancouver', 'Calgary', 'Edmonton', 'Winnipeg', 'Halifax'], 2100);

  const east = () => network('Eastern distributor',
    [
      { id: 'Plant Columbus', at: 'Columbus', makes: [['Packaged', 230, 820], ['Bulk', 100, 430]] },
      { id: 'Plant Hamilton', at: 'Hamilton', makes: [['Packaged', 110, 800]] },
      { id: 'Port of Savannah', at: 'Savannah', country: 'CN', makes: [['Bulk', 90, 330]] },
    ],
    [['Atlanta', 1, 150, 1500, 7.5], ['Chicago', 1, 160, 1700, 8], ['Toronto', 1, 90, 1150, 8.5], ['Harrisburg', 0, 140, 1350, 7], ['Memphis', 0, 120, 1100, 6.5], ['Indianapolis', 0, 130, 1150, 6.6], ['Charlotte', 0, 110, 1200, 7], ['Albany', 0, 90, 1250, 7.6]],
    ['New York', 'Philadelphia', 'Boston', 'Washington', 'Pittsburgh', 'Buffalo', 'Cleveland', 'Detroit', 'Cincinnati', 'Chicago', 'Milwaukee', 'Minneapolis', 'St. Louis', 'Louisville', 'Nashville', 'Memphis', 'Atlanta', 'Charlotte', 'Raleigh',
      'Richmond', 'Jacksonville', 'Orlando', 'Tampa', 'Miami', 'Birmingham', 'New Orleans', 'Toronto', 'Montréal', 'Ottawa', 'Québec City', 'Halifax'], 3000);

  const blank = () => ({ name: 'My network', unit: 'pallets', nodes: [], products: structuredClone(PRODUCTS), modes: structuredClone(MODES), duties: structuredClone(DUTIES), facilities: [], supply: [], demand: [] });

  return { CITIES, MODES, DUTIES, newSite, newDemand, templates: { northAmerica, east, blank } };
})();
if (typeof module !== 'undefined') module.exports = SAMPLES;
