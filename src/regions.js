// What the setup offers: a made-up company in every part of the world, one that sells everywhere, and one in each of ten
// countries. They all start from the same rules, and what differs is what differs out there: where people live and what
// they buy, what space, people and trucks cost, what a border costs, and where only a ship or a plane gets through.
// Every figure is a planning assumption to start from and can be edited in the tool.
const REGIONS = (() => {
  /* ---------------- what things cost, by country ---------------- */
  // Running a warehouse with room for 100,000 pallets a year ($ thousand), handling a pallet ($), a truck ($ per km), and
  // how much people buy against the US.
  const LEVELS = `
    US 1150 7.4 1.45 1; CA 1100 8.2 1.45 1; MX 700 3.8 1.2 .4; EU 1250 8.2 1.45 .9; GB 1450 8.8 1.6 .9; CH 1900 11 1.9 1;
    NO 1600 11 1.9 1; TR 600 4 1.1 .35; BR 720 4.4 1.15 .35; AR 650 4.2 1.15 .4; CL 760 4.8 1.2 .45; UY 700 4.5 1.15 .45;
    PY 500 3 1.05 .2; BO 480 2.8 1.1 .15; CO 620 3.6 1.25 .25; PE 640 3.5 1.2 .25; EC 560 3.4 1.2 .2; VE 560 3 1.2 .1;
    CN 620 3.4 1 .4; HK 2400 7 1.3 .9; TW 1000 5 1.3 .8; JP 1500 7.6 2.2 .9; KR 1050 5.4 1.5 .85; VN 560 2.7 .95 .2;
    TH 580 3 .95 .3; MY 560 3.3 .95 .4; SG 1900 7 1.3 1; ID 560 2.6 .95 .2; PH 600 2.7 1.05 .18; KH 500 2.4 1 .1;
    IN 480 2.3 .8 .14; BD 440 2 .85 .08; AU 1450 9.4 1.7 1; NZ 1300 8.8 1.7 .9; AE 900 4.2 1.1 .9; SA 850 4.4 1.1 .6;
    EG 420 2.2 .9 .12; MA 520 3 1 .15; NG 620 2.6 1.3 .08; KE 560 2.5 1.2 .08; ZA 600 3.6 1.1 .25; IL 1300 7 1.6 .9`
    .split(';')
    .map(row => row.trim().split(' '));
  const LEVEL = Object.fromEntries(
    LEVELS.map(([code, ...v]) => [code, { space: +v[0], handling: +v[1], truck: +v[2], buys: +v[3] }]),
  );

  /* ---------------- what a border costs ---------------- */
  const CLUBS = {
    america: 'US CA MX',
    mercosur: 'BR AR UY PY BO',
    andes: 'CO PE EC CL MX',
    europe: 'EU GB CH NO TR',
    pacific: 'CN JP KR VN TH MY SG ID PH AU NZ KH',
  };
  const club = (a, b) => Object.values(CLUBS).some(list => list.includes(a) && list.includes(b));
  // pairs with an agreement across the clubs, and the share of the value that is left to pay
  const AGREED = `
    BR CL 0; AR CL 0; UY CL 0; PY CL 0; BO CL 0; BR CO .02; BR PE .02; AR CO .02; AR PE .02; CN CL 0; CN PE .01; US CL 0;
    US CO 0; US PE 0; US KR 0; US AU 0; US SG 0; EU JP 0; EU KR 0; EU CA 0; EU MX 0; EU VN .01; EU ZA .01; EU MA 0; EU EG .01;
    EU IL 0; GB JP 0; GB AU 0; GB CA 0; CA KR 0; MX JP 0; CA JP 0; CA VN .01; MX VN .01; IN VN .04; IN TH .04; IN MY .04;
    IN ID .04; IN SG .04; IN JP .03; IN KR .04; IN AU .03; IN AE .01; IN BD .03; TR EG 0; TR MA 0`;
  const agreed = {};
  for (const row of AGREED.split(';')) {
    const [a, b, rate] = row.trim().split(' ');
    agreed[a + b] = agreed[b + a] = +rate;
  }
  // everybody else pays what the country asks of all, as a share of the value
  const USUAL = {
    ...{ US: 0.05, CA: 0.04, MX: 0.07, EU: 0.045, GB: 0.04, CH: 0.01, NO: 0.01, TR: 0.08, BR: 0.14, AR: 0.14, UY: 0.1 },
    ...{ PY: 0.08, BO: 0.1, CL: 0.05, CO: 0.07, PE: 0.03, EC: 0.1, VE: 0.12, CN: 0.07, HK: 0, TW: 0.05, JP: 0.025 },
    ...{ KR: 0.06, VN: 0.08, TH: 0.08, MY: 0.05, ID: 0.08, PH: 0.06, SG: 0, KH: 0.1, IN: 0.12, BD: 0.14, AU: 0.03 },
    ...{ NZ: 0.03, AE: 0.05, SA: 0.06, EG: 0.12, MA: 0.1, NG: 0.12, KE: 0.12, ZA: 0.08, IL: 0.03 },
  };
  const FROM_CHINA = { US: 0.1, CA: 0.08, MX: 0.1, EU: 0.06, GB: 0.05 };
  function duties(codes) {
    const list = [];
    for (const from of codes)
      for (const to of codes) {
        if (from === to) continue;
        const friends = club(from, to);
        const rate = friends
          ? 0
          : (agreed[from + to] ?? (from === 'CN' && to in FROM_CHINA ? FROM_CHINA[to] : (USUAL[to] ?? 0.06)));
        list.push({ from_country: from, to_country: to, rate, fee: friends ? 5 : 7 });
      }
    return list;
  }

  /* ---------------- how goods travel ---------------- */
  // truck: $ per km; pace: km a day. The prices of the other land modes move with that of the truck.
  function land(modes, { truck, pace = 1 }) {
    const by = truck / modes.find(m => m.id === 'truck').cost_per_km;
    const round = v => +v.toPrecision(3);
    return modes.map(m => {
      const o = { ...m, speed_km_per_day: Math.round((m.speed_km_per_day * pace) / 10) * 10 };
      for (const k of ['cost_per_km', 'cost_per_trip', 'cost_per_unit', 'cost_per_unit_km', 'min_charge'])
        if (m[k]) o[k] = round(m[k] * by);
      return o;
    });
  }
  // A 40-foot container at about what the large routes from China cost over the years, goods that share one, and a plane.
  // The days count loading, the port and customs.
  const OVERSEAS = [
    {
      id: 'ocean container',
      cost_per_km: 0.15,
      cost_per_trip: 2000,
      vehicle_units: 22,
      speed_km_per_day: 650,
      handling_days: 7,
      ef_kg_per_km: 0.15,
      outbound: 1,
      over: 'sea',
    },
    {
      id: 'shared container',
      cost_per_unit: 140,
      cost_per_unit_km: 0.009,
      min_charge: 250,
      speed_km_per_day: 650,
      handling_days: 9,
      ef_kg_per_unit_km: 0.008,
      outbound: 1,
      over: 'sea',
    },
    {
      id: 'air freight',
      cost_per_unit: 260,
      cost_per_unit_km: 0.1,
      min_charge: 320,
      speed_km_per_day: 6000,
      handling_days: 1.5,
      ef_kg_per_unit_km: 0.25,
      outbound: 1,
    },
  ];

  /* ---------------- the networks ---------------- */
  // sources: name @ city, < where the goods were made if they come in through a port: product supply x price, in
  //   thousand pallets a year and $
  // sites: city, * if it runs today, room in thousand pallets a year, and how dear the place is within its country
  // promise: days that count as on time there; growth: yearly demand growth the plan starts with
  const LIST = [
    {
      id: 'global',
      name: 'Global',
      kind: 'region',
      text: 'Customers on six continents, plants on three. Ships, planes and borders in between.',
      growth: 5,
      promise: 5,
      truck: 1.3,
      perMillion: 1300,
      sources: `
        Plant Shenzhen: Packaged 190 x 690, Bulk 130 x 330; Plant Ho Chi Minh City: Packaged 110 x 675, Bulk 60 x 325;
        Plant Monterrey: Packaged 150 x 770, Bulk 70 x 400; Plant Katowice: Packaged 140 x 780, Bulk 60 x 410;
        Plant Pune: Packaged 80 x 680, Bulk 70 x 320; Plant Columbus: Packaged 90 x 830`,
      sites: `
        Chicago* 220 1.2; Rotterdam* 220 1.1; Shanghai* 200 1.2; Los Angeles 120 1.5; Atlanta 120; Dallas 110 .95;
        Warsaw 110 .65; Madrid 90 .8; Singapore 90; Tokyo 90 1.1; Mumbai 90 1.1; Dubai 70; São Paulo 90 1.1;
        Mexico City 90 1.1; Johannesburg 50; Sydney 50 1.1`,
      customers: `
        New York, Los Angeles, Chicago, Dallas, Houston, Washington, Atlanta, Miami, Boston, San Francisco, Seattle, Denver,
        Toronto, Montréal, Vancouver, Mexico City, Guadalajara, São Paulo, Rio de Janeiro, Buenos Aires, Santiago, Lima,
        Bogotá, London, Paris, Madrid, Milan, Berlin, Rome, Hamburg, Munich, Warsaw, Stockholm, Vienna, Dublin, Istanbul,
        Dubai, Riyadh, Cairo, Casablanca, Lagos, Nairobi, Johannesburg, Cape Town, Delhi, Mumbai, Bengaluru, Kolkata,
        Shanghai, Beijing, Guangzhou, Chengdu, Wuhan, Hong Kong, Taipei, Tokyo, Osaka, Seoul, Singapore, Bangkok, Jakarta,
        Manila, Ho Chi Minh City, Sydney, Melbourne, Brisbane, Auckland`,
    },
    {
      id: 'asia',
      name: 'Asia',
      kind: 'region',
      text: 'Large cities on islands and across borders, from Tokyo to Mumbai.',
      growth: 6,
      promise: 4,
      truck: 1.05,
      pace: 0.85,
      perMillion: 1700,
      sources: `
        Plant Dongguan: Packaged 190 x 690, Bulk 130 x 330; Plant Ho Chi Minh City: Packaged 120 x 675, Bulk 60 x 325;
        Plant Pune: Packaged 90 x 690, Bulk 70 x 320; Plant Nagoya: Packaged 110 x 800; Plant Surabaya: Bulk 90 x 325`,
      sites: `
        Shanghai* 200 1.2; Singapore* 120; Tokyo* 140 1.15; Osaka 90; Seoul 80 1.1; Tianjin 90; Shenzhen 120 1.2; Wuhan 100 .85;
        Bangkok 80; Ho Chi Minh City 80; Jakarta 80 1.05; Manila 70; Kuala Lumpur 70; Mumbai* 80 1.1; Delhi 90; Chennai 70`,
      customers: `
        Tokyo, Osaka, Nagoya, Fukuoka, Sapporo, Seoul, Busan, Taipei, Kaohsiung, Shanghai, Beijing, Tianjin, Guangzhou,
        Shenzhen, Hong Kong, Wuhan, Chengdu, Chongqing, Xi'an, Hangzhou, Nanjing, Qingdao, Shenyang, Zhengzhou, Manila, Cebu,
        Hanoi, Ho Chi Minh City, Bangkok, Phnom Penh, Kuala Lumpur, Singapore, Jakarta, Surabaya, Medan, Delhi, Mumbai,
        Bengaluru, Chennai, Hyderabad, Kolkata, Ahmedabad, Dhaka`,
    },
    {
      id: 'southAmerica',
      name: 'South America',
      kind: 'region',
      text: 'Long distances, high import duties, and the Andes in the way.',
      growth: 4,
      promise: 3,
      truck: 1.18,
      pace: 0.8,
      perMillion: 4200,
      sources: `
        Plant Campinas: Packaged 150 x 790, Bulk 90 x 410; Plant Manaus: Packaged 90 x 760; Plant Córdoba: Packaged 70 x 800,
        Bulk 50 x 415; Plant Medellín: Packaged 70 x 790, Bulk 30 x 410; Port of Santos < CN: Packaged 80 x 690, Bulk 70 x 330;
        Port of Callao @ Lima < CN: Packaged 50 x 695, Bulk 40 x 335`,
      sites: `
        São Paulo* 180 1.25; Buenos Aires* 90 1.1; Bogotá* 80 1.1; Curitiba 90; Belo Horizonte 90; Recife 70 .85;
        Salvador 60 .9; Porto Alegre 60; Goiânia 70 .85; Córdoba 60 .9; Santiago 70; Lima 70; Guayaquil 50; Cartagena 50 .95`,
      customers: `
        São Paulo, Rio de Janeiro, Belo Horizonte, Campinas, Curitiba, Porto Alegre, Brasília, Goiânia, Salvador, Recife,
        Fortaleza, Belém, Manaus, Vitória, Florianópolis, Campo Grande, Cuiabá, São Luís, Buenos Aires, Córdoba, Rosario,
        Mendoza, Tucumán, Montevideo, Asunción, Santa Cruz BO, La Paz, Santiago, Concepción, Antofagasta, Lima, Arequipa,
        Trujillo, Quito, Guayaquil, Bogotá, Medellín, Cali, Barranquilla, Bucaramanga, Caracas`,
    },

    {
      id: 'australia',
      name: 'Australia',
      kind: 'country',
      text: 'Five large cities, far apart, and nearly everything comes by sea.',
      growth: 4,
      promise: 3,
      truck: 1.7,
      pace: 1.15,
      perMillion: 12000,
      sources: `
        Port of Melbourne < CN: Packaged 110 x 690, Bulk 70 x 330; Port of Sydney < CN: Packaged 90 x 695, Bulk 60 x 335;
        Plant Adelaide: Packaged 70 x 800, Bulk 50 x 420`,
      sites: `
        Melbourne* 220; Sydney 150 1.2; Brisbane* 110; Adelaide 80 .85; Perth 60; Townsville 30 .9; Newcastle AU 80 .9;
        Canberra 50; Toowoomba 60 .85`,
      customers: `
        Sydney, Melbourne, Brisbane, Perth, Adelaide, Gold Coast, Newcastle AU, Canberra, Wollongong, Hobart, Geelong,
        Townsville, Cairns, Darwin, Toowoomba, Ballarat, Bendigo, Albury, Launceston, Mackay, Rockhampton, Bunbury, Dubbo,
        Mildura`,
    },
    {
      id: 'brazil',
      name: 'Brazil',
      kind: 'country',
      text: 'Most volume in the southeast, and a fast-growing northeast days away.',
      growth: 5,
      promise: 3,
      truck: 1.15,
      pace: 0.8,
      perMillion: 3200,
      sources: `
        Plant Campinas: Packaged 150 x 790, Bulk 90 x 410; Plant Manaus: Packaged 100 x 750; Plant Salvador: Packaged 50 x 800,
        Bulk 50 x 420; Port of Santos < CN: Packaged 70 x 680, Bulk 70 x 325; Port of Itajaí < CN: Packaged 50 x 680`,
      sites: `
        São Paulo* 270 1.3; Belo Horizonte* 130; Curitiba 90; Rio de Janeiro 90 1.2; Recife 80 .85; Salvador 70 .9;
        Fortaleza 60 .85; Goiânia 80 .85; Brasília 60; Porto Alegre 70; Vitória 60 .85; Belém 50 .9`,
      customers: `
        São Paulo, Rio de Janeiro, Belo Horizonte, Brasília, Porto Alegre, Recife, Fortaleza, Salvador, Curitiba, Campinas,
        Goiânia, Belém, Manaus, Vitória, Santos, Ribeirão Preto, Natal, São Luís, Maceió, João Pessoa, Teresina, Florianópolis,
        Londrina, Joinville, Aracaju, Campo Grande, Cuiabá, Uberlândia, Juiz de Fora, Caxias do Sul, Porto Velho, Palmas`,
    },
    {
      id: 'canada',
      name: 'Canada',
      kind: 'country',
      text: 'One long line of cities from Halifax to Vancouver.',
      growth: 4,
      promise: 2,
      truck: 1.45,
      perMillion: 9500,
      sources: `
        Plant Hamilton: Packaged 120 x 800, Bulk 60 x 430; Plant Montréal: Packaged 90 x 810, Bulk 50 x 430;
        Port of Vancouver < CN: Packaged 90 x 690, Bulk 80 x 330; Plant Columbus: Packaged 80 x 800`,
      sites: `
        Toronto* 190 1.2; Montréal 110; Vancouver 90 1.3; Calgary* 90 .9; Edmonton 70 .9; Winnipeg 60 .8; Ottawa 60;
        Moncton 40 .75; Québec City 50 .9; London ON 90 .85; Regina 40 .8`,
      customers: `
        Toronto, Montréal, Vancouver, Calgary, Edmonton, Ottawa, Winnipeg, Québec City, Hamilton, Halifax, Saskatoon, Regina,
        Thunder Bay, Kelowna, Victoria, London ON, Windsor, Moncton, St. John's`,
    },
    {
      id: 'china',
      name: 'China',
      kind: 'country',
      text: 'Dense markets on the coast and large ones a thousand kilometers inland.',
      growth: 5,
      promise: 2,
      truck: 1,
      pace: 1,
      perMillion: 820,
      sources: `
        Plant Dongguan: Packaged 170 x 690, Bulk 100 x 330; Plant Suzhou: Packaged 130 x 705, Bulk 60 x 340;
        Plant Chengdu: Packaged 80 x 680; Port of Ningbo < VN: Packaged 60 x 660, Bulk 70 x 315`,
      sites: `
        Shanghai* 220 1.35; Guangzhou* 140 1.1; Tianjin 120; Wuhan 120 .85; Chengdu 110 .85; Xi'an 90 .8; Zhengzhou 110 .8;
        Shenyang 80 .8; Jinan 90 .85; Changsha 90 .8; Hangzhou 110 1.1; Kunming 60 .8; Xiamen 70`,
      customers: `
        Shanghai, Beijing, Shenzhen, Guangzhou, Chongqing, Chengdu, Tianjin, Xi'an, Hangzhou, Wuhan, Dongguan, Zhengzhou,
        Qingdao, Nanjing, Foshan, Ningbo, Jinan, Suzhou, Changsha, Shenyang, Hefei, Shijiazhuang, Harbin, Dalian, Fuzhou, Kunming,
        Changchun, Xiamen, Nanning, Nanchang, Guiyang, Wuxi, Taiyuan, Ürümqi, Lanzhou, Hohhot`,
    },
    {
      id: 'germany',
      name: 'Germany',
      kind: 'country',
      text: 'Short distances, next-day orders, and costs that differ from east to west.',
      growth: 2,
      promise: 1.5,
      truck: 1.55,
      perMillion: 5200,
      sources: `
        Plant Stuttgart: Packaged 120 x 840, Bulk 50 x 430; Plant Leipzig: Packaged 90 x 800, Bulk 50 x 415;
        Plant Katowice: Packaged 90 x 765; Port of Hamburg < CN: Packaged 90 x 700, Bulk 80 x 335`,
      sites: `
        Frankfurt 180 1.15; Hamburg* 140; Leipzig 120 .72; Dortmund 140; Nuremberg 100 .9; Munich* 170 1.25; Hanover 110 .88;
        Berlin 90 .95; Kassel 110 .8; Stuttgart 90 1.15; Cologne 110 1.05; Erfurt 90 .72`,
      customers: `
        Dortmund, Berlin, Cologne, Hamburg, Munich, Stuttgart, Frankfurt, Mannheim, Düsseldorf, Hanover, Nuremberg, Bremen,
        Dresden, Bielefeld, Leipzig, Karlsruhe, Braunschweig, Aachen, Münster, Saarbrücken, Freiburg, Augsburg, Kiel, Osnabrück,
        Kassel, Erfurt, Koblenz, Chemnitz, Ulm, Würzburg, Magdeburg, Regensburg, Rostock`,
    },
    {
      id: 'india',
      name: 'India',
      kind: 'country',
      text: 'One market since the GST: fewer, larger warehouses against slow roads.',
      growth: 9,
      promise: 3,
      truck: 0.8,
      pace: 0.6,
      perMillion: 1900,
      sources: `
        Plant Pune: Packaged 160 x 690, Bulk 90 x 325; Plant Chennai: Packaged 130 x 695, Bulk 70 x 325;
        Plant Delhi: Packaged 90 x 710, Bulk 60 x 335; Port of Mundra < CN: Packaged 60 x 650, Bulk 80 x 305`,
      sites: `
        Mumbai* 80 1.3; Delhi* 80 1.15; Kolkata* 50; Chennai* 50 1.05; Bengaluru* 50 1.1; Ahmedabad* 40 .95; Lucknow* 40 .85;
        Hyderabad* 40; Jaipur* 30 .9; Patna* 30 .8; Nagpur 180 .78; Pune 150 .95; Chandigarh 150 .9; Indore 120 .82; Guwahati 40 .85`,
      customers: `
        Delhi, Mumbai, Kolkata, Bengaluru, Chennai, Hyderabad, Ahmedabad, Surat, Pune, Jaipur, Lucknow, Kochi, Indore, Kanpur,
        Nagpur, Coimbatore, Patna, Bhopal, Visakhapatnam, Agra, Vadodara, Nashik, Vijayawada, Ludhiana, Rajkot, Varanasi, Madurai,
        Raipur, Ranchi, Jodhpur, Bhubaneswar, Chandigarh, Guwahati`,
    },
    {
      id: 'japan',
      name: 'Japan',
      kind: 'country',
      text: 'Dear space, few drivers, and customers who expect it tomorrow.',
      growth: 1,
      promise: 1.5,
      truck: 2.2,
      pace: 0.95,
      perMillion: 3600,
      sources: `
        Plant Nagoya: Packaged 170 x 810, Bulk 80 x 420; Plant Fukuoka: Packaged 70 x 800, Bulk 40 x 415;
        Port of Yokohama @ Tokyo < CN: Packaged 90 x 690, Bulk 80 x 330; Port of Osaka < CN: Packaged 70 x 690, Bulk 50 x 330`,
      sites: `
        Tokyo* 240 1.5; Osaka 180 1.05; Nagoya* 180; Sendai 70 .75; Fukuoka 80 .8; Sapporo 60 .78; Hiroshima 60 .8; Okayama 70 .75;
        Utsunomiya 160 .75; Shizuoka 100 .85; Niigata 50 .72; Kanazawa 50 .75`,
      customers: `
        Tokyo, Osaka, Nagoya, Fukuoka, Sapporo, Sendai, Hiroshima, Okayama, Kumamoto, Shizuoka, Niigata, Hamamatsu, Utsunomiya,
        Kanazawa, Kagoshima, Toyama, Takamatsu, Nagasaki, Matsuyama, Nagano, Oita, Aomori, Morioka, Yamagata, Miyazaki, Akita,
        Asahikawa`,
    },
    {
      id: 'mexico',
      name: 'Mexico',
      kind: 'country',
      text: 'The capital in the middle, plants in the north, and ports on two oceans.',
      growth: 5,
      promise: 2,
      truck: 1.2,
      pace: 0.9,
      perMillion: 4600,
      sources: `
        Plant Monterrey: Packaged 160 x 760, Bulk 80 x 395; Plant Querétaro: Packaged 90 x 780, Bulk 50 x 405;
        Port of Manzanillo < CN: Packaged 80 x 680, Bulk 80 x 325; Plant Tijuana: Packaged 50 x 765`,
      sites: `
        Mexico City* 270 1.7; Monterrey* 120; Guadalajara 100; Querétaro 160 .82; Puebla 90 .9; León 80 .88; Hermosillo 50 .85;
        Culiacán 50 .85; Villahermosa 50 .8; Mérida 40 .85; Chihuahua 50 .9; Veracruz 60 .85; Tijuana 60 1.1`,
      customers: `
        Mexico City, Monterrey, Guadalajara, Puebla, Toluca, Tijuana, León, Querétaro, Ciudad Juárez, Torreón, Mérida,
        San Luis Potosí, Aguascalientes, Cuernavaca, Mexicali, Chihuahua, Hermosillo, Saltillo, Culiacán, Cancún, Morelia,
        Acapulco, Tampico, Veracruz, Reynosa, Villahermosa, Tuxtla Gutiérrez, Xalapa, Oaxaca, Durango MX, Pachuca, Mazatlán`,
    },
    {
      id: 'unitedKingdom',
      name: 'United Kingdom',
      kind: 'country',
      text: 'The Midlands reach most people in a day. What about the rest?',
      growth: 2,
      promise: 1.5,
      truck: 1.6,
      pace: 0.9,
      perMillion: 7200,
      sources: `
        Port of Felixstowe < CN: Packaged 120 x 700, Bulk 90 x 335; Plant Sheffield @ Sheffield UK: Packaged 90 x 830, Bulk 60 x 430;
        Plant Cardiff: Packaged 60 x 820, Bulk 30 x 425; Port of Southampton @ Southampton UK < EU: Packaged 90 x 790`,
      sites: `
        Reading UK* 220 1.6; Birmingham UK* 170 1.1; Milton Keynes 170 1.05; Leeds 150 .72; Manchester 110 .9; Glasgow 70 .72;
        Bristol UK 80 .92; Northampton UK 180 .85; Newcastle UK 60 .7; Peterborough UK 110 .88; Belfast 30 .75; Exeter UK 40 .85`,
      customers: `
        London, Birmingham UK, Manchester, Leeds, Glasgow, Newcastle UK, Liverpool, Southampton UK, Sheffield UK, Cardiff,
        Nottingham, Bristol UK, Leicester, Edinburgh, Belfast, Brighton UK, Middlesbrough, Reading UK, Bournemouth, Stoke-on-Trent,
        Preston UK, Swansea, Hull UK, Milton Keynes, Cambridge UK, Norwich UK, Plymouth UK, Aberdeen UK, Peterborough UK,
        Exeter UK, Dundee, Inverness`,
    },
    {
      id: 'unitedStates',
      name: 'United States',
      kind: 'country',
      text: 'Coast to coast in two days? Plants in the middle, ports on both sides.',
      growth: 4,
      promise: 2,
      truck: 1.45,
      perMillion: 1900,
      sources: `
        Plant Columbus: Packaged 170 x 820, Bulk 80 x 430; Plant Greenville: Packaged 110 x 815, Bulk 60 x 425;
        Port of Los Angeles < CN: Packaged 110 x 700, Bulk 90 x 330; Port of Newark < CN: Packaged 70 x 705, Bulk 40 x 335;
        Plant Laredo < MX: Packaged 90 x 770`,
      sites: `
        Columbus* 180 .9; Riverside* 150 1.4; Dallas* 110; Atlanta 120; Harrisburg 120; Memphis 110 .82; Kansas City 90 .85;
        Reno 80 .9; Denver 70 1.05; Seattle 70 1.25; Phoenix 90 .98; Orlando 80; Chicago 130 1.1; Albany 70`,
      customers: `
        New York, Los Angeles, Chicago, Dallas, Houston, Washington, Philadelphia, Atlanta, Miami, Phoenix, Boston, San Francisco,
        Detroit, Seattle, Minneapolis, San Diego, Tampa, Denver, Baltimore, St. Louis, Orlando, Charlotte, San Antonio, Portland,
        Austin, Pittsburgh, Sacramento, Las Vegas, Cincinnati, Kansas City, Columbus, Cleveland, Indianapolis, Nashville,
        Virginia Beach, Jacksonville, Milwaukee, Raleigh, Oklahoma City, Salt Lake City, New Orleans, Omaha, Albuquerque, Boise`,
    },
  ];

  /* ---------------- from a short line to numbers ---------------- */
  const parts = (text, mark) =>
    text
      .split(mark)
      .map(x => x.trim().replace(/\s+/g, ' '))
      .filter(Boolean);
  function sources(text) {
    return parts(text, ';').map(row => {
      const [, head, makes] = /^(.+?): (.+)$/.exec(row);
      const [where, country] = head.split(' < ');
      const [id, at = id.replace(/^(Plant|Port of) /, '')] = where.split(' @ ');
      return {
        id,
        at,
        country,
        makes: parts(makes, ',').map(x => {
          const [, product, units, price] = /^(\S+) (\d+) x (\d+)$/.exec(x);
          return [product, +units, +price];
        }),
      };
    });
  }
  // a building twice the size costs 1.6 times as much to run
  const sites = (text, countryOf) =>
    parts(text, ';').map(row => {
      const [, city, today, room, dear = 1] = /^(.+?)(\*?) (\d+)(?: ([\d.]+))?$/.exec(row);
      const at = LEVEL[countryOf(city)];
      return {
        city,
        existing: today ? 1 : 0,
        room: +room,
        running: Math.round((at.space * dear * (room / 100) ** 0.7) / 10) * 10,
        handling: +(at.handling * (1 + (dear - 1) / 2)).toFixed(1),
        moving: at.space / LEVEL.US.space, // what opening and closing one costs against the US
      };
    });
  const customers = text => parts(text, ',');

  return { LIST, LEVEL, duties, land, OVERSEAS, sources, sites, customers };
})();
if (typeof module !== 'undefined') module.exports = REGIONS;
