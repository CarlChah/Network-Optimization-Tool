// Cities used to name places dropped on the map, to find places in an uploaded file, and to build the sample networks:
// name, country, latitude, longitude, metro population in millions (rounded).
const CITIES = (() => {
  const NORTH_AMERICA = `
    New York,US,40.71,-74.01,19.5; Los Angeles,US,34.05,-118.24,12.9; Chicago,US,41.88,-87.63,9.3;
    Dallas,US,32.78,-96.8,8.1; Houston,US,29.76,-95.37,7.5; Washington,US,38.91,-77.04,6.3;
    Philadelphia,US,39.95,-75.17,6.2; Atlanta,US,33.75,-84.39,6.3; Miami,US,25.76,-80.19,6.2;
    Phoenix,US,33.45,-112.07,5.1; Boston,US,42.36,-71.06,4.9; San Francisco,US,37.77,-122.42,4.6;
    Riverside,US,33.95,-117.4,4.7; Detroit,US,42.33,-83.05,4.3; Seattle,US,47.61,-122.33,4.0;
    Minneapolis,US,44.98,-93.27,3.7; San Diego,US,32.72,-117.16,3.3; Tampa,US,27.95,-82.46,3.3;
    Denver,US,39.74,-104.99,3.0; Baltimore,US,39.29,-76.61,2.8; St. Louis,US,38.63,-90.2,2.8;
    Orlando,US,28.54,-81.38,2.8; Charlotte,US,35.23,-80.84,2.8; San Antonio,US,29.42,-98.49,2.7;
    Portland,US,45.52,-122.68,2.5; Austin,US,30.27,-97.74,2.5; Pittsburgh,US,40.44,-80.0,2.4;
    Sacramento,US,38.58,-121.49,2.4; Las Vegas,US,36.17,-115.14,2.3; Cincinnati,US,39.1,-84.51,2.3;
    Kansas City,US,39.1,-94.58,2.2; Columbus,US,39.96,-83.0,2.2; Cleveland,US,41.5,-81.69,2.2;
    Indianapolis,US,39.77,-86.16,2.1; Nashville,US,36.16,-86.78,2.1; Virginia Beach,US,36.85,-75.98,1.8;
    Jacksonville,US,30.33,-81.66,1.7; Milwaukee,US,43.04,-87.91,1.6; Raleigh,US,35.78,-78.64,1.5;
    Oklahoma City,US,35.47,-97.52,1.5; Louisville,US,38.25,-85.76,1.4; Richmond,US,37.54,-77.44,1.3;
    Memphis,US,35.15,-90.05,1.3; Salt Lake City,US,40.76,-111.89,1.3; Birmingham,US,33.52,-86.8,1.2;
    Buffalo,US,42.89,-78.88,1.2; Fresno,US,36.74,-119.79,1.2; Tulsa,US,36.15,-95.99,1.0;
    Tucson,US,32.22,-110.97,1.1; New Orleans,US,29.95,-90.07,1.0; Omaha,US,41.26,-95.93,1.0;
    El Paso,US,31.76,-106.49,0.9; Albuquerque,US,35.08,-106.65,0.9; Knoxville,US,35.96,-83.92,0.9;
    Albany,US,42.65,-73.76,0.9; Boise,US,43.62,-116.2,0.8; Des Moines,US,41.59,-93.62,0.7;
    Harrisburg,US,40.27,-76.88,0.6; Spokane,US,47.66,-117.43,0.6; Little Rock,US,34.75,-92.29,0.8;
    Savannah,US,32.08,-81.09,0.4; Reno,US,39.53,-119.81,0.5; Fargo,US,46.88,-96.79,0.3;
    Billings,US,45.78,-108.5,0.2; Anchorage,US,61.22,-149.9,0.4; Toronto,CA,43.65,-79.38,6.8;
    Montréal,CA,45.5,-73.57,4.5; Vancouver,CA,49.28,-123.12,2.9; Calgary,CA,51.05,-114.07,1.7;
    Edmonton,CA,53.55,-113.49,1.6; Ottawa,CA,45.42,-75.7,1.5; Winnipeg,CA,49.9,-97.14,0.9;
    Québec City,CA,46.81,-71.21,0.8; Hamilton,CA,43.26,-79.87,0.8; Halifax,CA,44.65,-63.57,0.5;
    Saskatoon,CA,52.13,-106.67,0.3; Regina,CA,50.45,-104.62,0.3; Thunder Bay,CA,48.38,-89.25,0.1;
    Mexico City,MX,19.43,-99.13,22.0; Monterrey,MX,25.69,-100.32,5.3; Guadalajara,MX,20.66,-103.35,5.3;
    Tijuana,MX,32.51,-117.04,2.2; Laredo,US,27.51,-99.51,0.3; Hartford,US,41.77,-72.67,1.2;
    Providence,US,41.82,-71.41,1.7; Rochester,US,43.16,-77.61,1.1; Syracuse,US,43.05,-76.15,0.7;
    Allentown,US,40.6,-75.48,0.9; Scranton,US,41.41,-75.66,0.6; Newark,US,40.74,-74.17,2.2;
    Greensboro,US,36.07,-79.79,0.8; Greenville,US,34.85,-82.39,1; Columbia,US,34,-81.03,0.9;
    Charleston,US,32.78,-79.93,0.8; Chattanooga,US,35.05,-85.31,0.6; Huntsville,US,34.73,-86.59,0.5;
    Mobile,US,30.69,-88.04,0.4; Baton Rouge,US,30.45,-91.15,0.9; Jackson,US,32.3,-90.18,0.6;
    Shreveport,US,32.53,-93.75,0.4; McAllen,US,26.2,-98.23,0.9; Corpus Christi,US,27.8,-97.4,0.4;
    Lubbock,US,33.58,-101.86,0.3; Amarillo,US,35.22,-101.83,0.3; Wichita,US,37.69,-97.34,0.6;
    Springfield,US,37.21,-93.29,0.5; Sioux Falls,US,43.55,-96.73,0.3; Madison,US,43.07,-89.4,0.7;
    Green Bay,US,44.51,-88.01,0.3; Grand Rapids,US,42.96,-85.67,1.1; Fort Wayne,US,41.08,-85.14,0.4;
    Toledo,US,41.65,-83.54,0.6; Dayton,US,39.76,-84.19,0.8; Lexington,US,38.04,-84.5,0.5;
    Bakersfield,US,35.37,-119.02,0.9; Stockton,US,37.96,-121.29,0.8; San Jose,US,37.34,-121.89,1.9;
    Colorado Springs,US,38.83,-104.82,0.8; Fort Worth,US,32.76,-97.33,2.5; Duluth,US,46.79,-92.1,0.3;
    Portland ME,US,43.66,-70.26,0.6; Burlington,US,44.48,-73.21,0.2; Honolulu,US,21.31,-157.86,1;
    Quad Cities,US,41.52,-90.58,0.4; Joliet,US,41.53,-88.08,0.7; Kelowna,CA,49.89,-119.5,0.2;
    Victoria,CA,48.43,-123.37,0.4; London ON,CA,42.98,-81.25,0.6; Windsor,CA,42.31,-83.04,0.4;
    Moncton,CA,46.09,-64.77,0.2; St. John's,CA,47.56,-52.71,0.2;`;
  const EUROPE = `
    London,GB,51.51,-0.13,14.8; Paris,EU,48.86,2.35,13.1; Madrid,EU,40.42,-3.7,6.9;
    Barcelona,EU,41.39,2.17,5.7; Milan,EU,45.46,9.19,4.9; Berlin,EU,52.52,13.4,4.7; Rome,EU,41.9,12.5,4.3;
    Athens,EU,37.98,23.73,3.6; Hamburg,EU,53.55,9.99,3.4; Birmingham UK,GB,52.48,-1.9,3.1;
    Lisbon,EU,38.72,-9.14,3; Budapest,EU,47.5,19.04,3; Naples,EU,40.85,14.27,3; Manchester,GB,53.48,-2.24,2.9;
    Munich,EU,48.14,11.58,2.9; Warsaw,EU,52.23,21.01,3.1; Vienna,EU,48.21,16.37,2.9;
    Stockholm,EU,59.33,18.07,2.4; Stuttgart,EU,48.78,9.18,2.8; Brussels,EU,50.85,4.35,3.3;
    Frankfurt,EU,50.11,8.68,2.7; Cologne,EU,50.94,6.96,3.6; Amsterdam,EU,52.37,4.9,2.9;
    Rotterdam,EU,51.92,4.48,2.7; Copenhagen,EU,55.68,12.57,2.1; Prague,EU,50.08,14.44,2.2;
    Bucharest,EU,44.43,26.1,2.3; Lyon,EU,45.76,4.84,2.3; Marseille,EU,43.3,5.37,1.9;
    Valencia,EU,39.47,-0.38,1.9; Turin,EU,45.07,7.69,1.7; Dublin,EU,53.35,-6.26,2; Glasgow,GB,55.86,-4.25,1.9;
    Leeds,GB,53.8,-1.55,1.9; Helsinki,EU,60.17,24.94,1.6; Oslo,NO,59.91,10.75,1.5; Zurich,CH,47.38,8.54,1.5;
    Lille,EU,50.63,3.06,1.5; Toulouse,EU,43.6,1.44,1.5; Bordeaux,EU,44.84,-0.58,1.4;
    Seville,EU,37.39,-5.99,1.5; Porto,EU,41.15,-8.61,1.7; Krakow,EU,50.06,19.94,1.5;
    Katowice,EU,50.26,19.02,2.6; Gdansk,EU,54.35,18.65,1.1; Wroclaw,EU,51.11,17.03,0.9;
    Poznan,EU,52.41,16.93,0.9; Sofia,EU,42.7,23.32,1.5; Zagreb,EU,45.81,15.98,1.1;
    Bratislava,EU,48.15,17.11,0.7; Leipzig,EU,51.34,12.37,1; Nuremberg,EU,49.45,11.08,1.3;
    Hanover,EU,52.37,9.73,1.3; Dortmund,EU,51.51,7.47,5.1; Gothenburg,EU,57.71,11.97,1.1;
    Bologna,EU,44.49,11.34,1; Bilbao,EU,43.26,-2.93,1; Zaragoza,EU,41.65,-0.89,0.8; Antwerp,EU,51.22,4.4,1.1;
    Le Havre,EU,49.49,0.11,0.3; Strasbourg,EU,48.57,7.75,0.8; Nantes,EU,47.22,-1.55,1; Geneva,CH,46.2,6.14,0.6;
    Basel,CH,47.56,7.59,0.6; Venlo,EU,51.37,6.17,0.1; Riga,EU,56.95,24.11,0.9; Vilnius,EU,54.69,25.28,0.8;
    Tallinn,EU,59.44,24.75,0.6; Palermo,EU,38.12,13.36,1.2; Genoa,EU,44.41,8.93,0.8; Verona,EU,45.44,10.99,0.7;
    Thessaloniki,EU,40.64,22.94,1.1; Belgrade,Serbia,44.79,20.45,1.7; Istanbul,TR,41.01,28.98,15.8;
    Ankara,TR,39.93,32.86,5.8; Kyiv,Ukraine,50.45,30.52,3;`;
  const WORLD = `
    Tokyo,JP,35.68,139.69,37; Osaka,JP,34.69,135.5,19; Seoul,KR,37.57,126.98,26; Busan,KR,35.18,129.08,3.4;
    Shanghai,CN,31.23,121.47,29; Beijing,CN,39.9,116.41,22; Shenzhen,CN,22.54,114.06,17.6;
    Guangzhou,CN,23.13,113.26,19; Ningbo,CN,29.87,121.54,9.4; Qingdao,CN,36.07,120.38,10;
    Chongqing,CN,29.56,106.55,17; Chengdu,CN,30.57,104.07,17; Wuhan,CN,30.59,114.31,12;
    Tianjin,CN,39.34,117.36,14; Xi'an,CN,34.34,108.94,13; Hong Kong,CN,22.32,114.17,7.5;
    Taipei,Taiwan,25.03,121.57,7; Manila,Philippines,14.6,120.98,14.7; Ho Chi Minh City,VN,10.82,106.63,9.6;
    Hanoi,VN,21.03,105.85,8.6; Bangkok,Thailand,13.76,100.5,11.2; Singapore,SG,1.35,103.82,6;
    Kuala Lumpur,Malaysia,3.14,101.69,8.8; Jakarta,Indonesia,-6.21,106.85,33; Delhi,IN,28.7,77.1,33;
    Mumbai,IN,19.08,72.88,21.7; Bengaluru,IN,12.97,77.59,14; Chennai,IN,13.08,80.27,12;
    Hyderabad,IN,17.39,78.49,11; Kolkata,IN,22.57,88.36,15.6; Pune,IN,18.52,73.86,7.3;
    Ahmedabad,IN,23.02,72.57,8.8; Dhaka,Bangladesh,23.81,90.41,23.9; Karachi,Pakistan,24.86,67.01,17.6;
    Dubai,United Arab Emirates,25.2,55.27,3.6; Riyadh,Saudi Arabia,24.71,46.68,7.7;
    Tel Aviv,Israel,32.09,34.78,4.4; Cairo,Egypt,30.04,31.24,22.6; Casablanca,Morocco,33.57,-7.59,3.9;
    Lagos,Nigeria,6.52,3.38,16.5; Nairobi,Kenya,-1.29,36.82,5.5; Johannesburg,South Africa,-26.2,28.05,6.4;
    Cape Town,South Africa,-33.92,18.42,4.9; Durban,South Africa,-29.86,31.02,3.2; Sydney,AU,-33.87,151.21,5.5;
    Melbourne,AU,-37.81,144.96,5.3; Brisbane,AU,-27.47,153.03,2.7; Perth,AU,-31.95,115.86,2.3;
    Adelaide,AU,-34.93,138.6,1.4; Auckland,New Zealand,-36.85,174.76,1.7; São Paulo,BR,-23.55,-46.63,22.8;
    Rio de Janeiro,BR,-22.91,-43.17,13.8; Belo Horizonte,BR,-19.92,-43.94,6.3; Curitiba,BR,-25.43,-49.27,3.8;
    Porto Alegre,BR,-30.03,-51.23,4.2; Recife,BR,-8.05,-34.88,4.3; Salvador,BR,-12.97,-38.5,4;
    Brasília,BR,-15.79,-47.88,4.9; Buenos Aires,Argentina,-34.6,-58.38,15.6; Santiago,Chile,-33.45,-70.67,6.9;
    Lima,Peru,-12.05,-77.04,11.4; Bogotá,Colombia,4.71,-74.07,11.6; Medellín,Colombia,6.24,-75.58,4.1;
    Panama City,Panama,8.98,-79.52,2; San José,Costa Rica,9.93,-84.08,1.5;
    Santo Domingo,Dominican Rep.,18.49,-69.93,3.6; Puebla,MX,19.04,-98.2,3.3; Querétaro,MX,20.59,-100.39,1.7;
    León,MX,21.12,-101.68,2; Ciudad Juárez,MX,31.69,-106.42,1.6; Mérida,MX,20.97,-89.59,1.3;`;
  return (NORTH_AMERICA + EUROPE + WORLD)
    .split(';')
    .map(row => row.trim().split(','))
    .filter(row => row.length === 5)
    .map(([name, country, lat, lon, pop]) => ({ name, country, lat: +lat, lon: +lon, pop: +pop }));
})();
if (typeof module !== 'undefined') module.exports = CITIES;
