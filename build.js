// Puts everything into one page, index.html, that runs from any web server or straight from disk.
//   node build.js     (no packages needed)
const fs = require('fs');
const path = require('path');
const read = file => fs.readFileSync(path.join(__dirname, file), 'utf8');
const module_ = file => read('src/' + file).replace(/\nif \(typeof module[^\n]*\n?/, '\n'); // drop the Node export line
const put = (page, marker, text) => {
  if (page.split(marker).length !== 2) throw new Error('Expected one marker ' + marker);
  return page.replace(marker, () => text);
};

let page = read('src/page.html');
page = put(page, '/*@@STYLE@@*/', '\n' + read('src/style.css'));
page = put(page, '/*@@ENGINE@@*/', ['solver.js', 'model.js'].map(module_).join('\n')); // also the worker's code
page = put(
  page,
  '/*@@APP@@*/',
  ['samples.js', 'xlsx.js', 'validate.js', 'template.js', 'map.js', 'charts.js', 'app.js'].map(module_).join('\n'),
);
page = put(page, '/*@@BASEMAP@@*/ null', read('data/basemap.json').trim());
fs.writeFileSync(path.join(__dirname, 'index.html'), page);
console.log(`index.html: ${Math.round(page.length / 1024)} KB`);
