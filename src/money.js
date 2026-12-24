// The money of the network. The model only counts, so every figure is in the currency of the user's own data. What the
// data leaves open comes from planning values in US dollars, and those are converted.
const MONEY = (() => {
  // sign, name, and how many of them a US dollar buys: Federal Reserve, release H.10, 18 December 2026
  const LIST = {
    USD: ['$', 'US dollars', 1],
    CAD: ['C$', 'Canadian dollars', 1.4418],
    EUR: ['€', 'Euros', 1 / 1.0693],
    GBP: ['£', 'British pounds', 1 / 1.2787],
    CHF: ['CHF ', 'Swiss francs', 0.8683],
    AUD: ['A$', 'Australian dollars', 1 / 0.6475],
  };
  const HOME = { CA: 'CAD', EU: 'EUR', GB: 'GBP', CH: 'CHF', AU: 'AUD' };
  const HINTS = {
    EUR: /€|\beuros?\b|\beur\b/i,
    GBP: /£|\bgbp\b/i,
    CAD: /\bca?\$|\bcad\b/i,
    AUD: /\bau?\$|\baud\b/i,
    CHF: /\bchf\b/i,
    USD: /\bus\$|\busd\b/i,
  };
  const known = code => (Object.hasOwn(LIST, code) ? code : 'USD');

  // the currency of what is on screen; the page says where to look
  let shown = () => 'USD';
  const speak = look => (shown = look);
  const sign = (code = shown()) => LIST[known(code)][0];
  const name = (code = shown()) => LIST[known(code)][1];
  const rate = code => LIST[known(code)][2];
  // from what a file says, such as “Charges (GBP)” or “€ 120”, or else from the country of the customers
  const guess = (text, home) =>
    Object.keys(HINTS).find(k => HINTS[k].test(text)) || (Object.hasOwn(HOME, home) ? HOME[home] : 'USD');
  // the sign in the number formats of Excel and PowerPoint
  const format = code => (sign(code) === '$' ? '$' : `"${sign(code)}"`);

  // “Running cost ($)” or “$ per unit” in the sign of the network
  const words = text =>
    sign() === '$' ? text : text.replace(/\(\$\)/g, `(${sign().trim()})`).replace(/^\$ (?=per)/, `${sign().trim()} `);

  return { LIST, words, speak, sign, name, rate, guess, format, has: code => Object.hasOwn(LIST, code) };
})();
if (typeof module !== 'undefined') module.exports = MONEY;
