// Puts everything into one page, index.html, that runs from any web server or straight from disk.
//   node build.js     (no packages needed)
const fs = require('fs');
const path = require('path');

// the engine also runs in a background worker, so it must not touch the page
const ENGINE = [
  'simplex.js',
  'solver.js',
  'rounds.js',
  'oceans.js',
  'model.js',
  'analysis.js',
  'decision.js',
  'simulate.js',
];
const PAGE = [
  ...[
    'money.js',
    'cities.js',
    'states.js',
    'places.js',
    'local.js',
    'regions.js',
    'samples.js',
    'validate.js',
    'office-chart.js',
    'xlsx.js',
    'distance.js',
    'template.js',
    'shipments.js',
    'books.js',
    'update.js',
    'quotes.js',
    'case.js',
    'slides.js',
    'study.js',
    'map.js',
    'charts.js',
    'paper.js',
    'brief.js',
  ],
  ...[
    'app',
    'press',
    'place',
    'panels',
    'tables',
    'dashboard',
    'decision',
    'offer',
    'hold',
    'inplace',
    'tariffs',
    'questions',
    'answers',
    'impact',
    'live',
    'today',
    'data',
    'brief',
    'present',
    'letter',
    'start',
    'tour',
    'command',
  ].map(f => `page/${f}.js`),
];

const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const code = files => files.map(f => read('src/' + f).replace(/\nif \(typeof module[^\n]*\n?/, '\n')).join('\n'); // drop the Node export line
const put = (page, marker, text) => {
  if (page.split(marker).length !== 2) throw new Error('Expected one marker ' + marker);
  return page.replace(marker, () => text);
};

let page = read('src/page/page.html');
page = put(page, '/*@@STYLE@@*/', '\n' + read('src/page/style.css'));
page = put(page, '/*@@ENGINE@@*/', code(ENGINE));
page = put(page, '/*@@APP@@*/', code(PAGE));
page = put(page, '/*@@BASEMAP@@*/ null', read('data/basemap.json').trim());
page = put(page, '/*@@PLACES@@*/ null', read('data/places.json').trim());
page = put(page, '/*@@SITECOSTS@@*/ null', read('data/site-costs.json').trim());
fs.writeFileSync(path.join(__dirname, 'index.html'), page);
console.log(`index.html: ${Math.round(page.length / 1024)} KB`);
