// A chart the way Office files describe it, so that Excel and PowerPoint draw it themselves and it can be edited there.
//   { type: 'line' | 'bar', title, x: 'title of the axis', step: labels to skip, format, size: of the text,
//     range: { min, max, step } of the values, plot: { x, y, w, h } of the area inside, as shares of the whole; with it,
//     whoever places the chart also writes what stands along the bottom,
//     cats: { ref, values }, series: [{ name, at: cell of the name, ref, values, color, width }] }
const OFFICE_CHART = (() => {
  const MONEY_ = typeof MONEY !== 'undefined' ? MONEY : require('./money.js');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const fill = color => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
  const list = (values, tag) =>
    `<c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${esc(v)}</c:v></c:pt>`).join('')}</c:${tag}>`;
  const numbers = (ref, values, format = 'General') =>
    `<c:numRef><c:f>${esc(ref)}</c:f><c:numCache><c:formatCode>${esc(format)}</c:formatCode>${list(values, 'numCache')}</c:numRef>`;
  const words = (ref, values) => `<c:strRef><c:f>${esc(ref)}</c:f><c:strCache>${list(values, 'strCache')}</c:strRef>`;
  const small = (size, color = '595959', bold = 0) =>
    `<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size * 100}" b="${bold}">${fill(color)}</a:defRPr></a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>`;
  const title = (text, size, bold) =>
    `<c:title><c:tx><c:rich><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="${size * 100}" b="${bold}"/></a:pPr><a:r><a:rPr lang="en-US" sz="${size * 100}" b="${bold}"/><a:t>${esc(text)}</a:t></a:r></a:p></c:rich></c:tx><c:overlay val="0"/></c:title>`;

  function xml({
    type = 'line',
    title: name,
    x,
    step,
    cats,
    series,
    format = `${MONEY_.format()}#,##0`,
    axisFormat = format,
    size = 9,
    range,
    plot,
    workbook,
  }) {
    // prettier-ignore
    const text = typeof cats.values[0] === 'string' ? words : numbers;
    const one = (s, i) => {
      const look =
        type === 'bar'
          ? `<c:spPr>${fill(s.color)}</c:spPr><c:invertIfNegative val="0"/>`
          : `<c:spPr><a:ln w="${Math.round((s.width || 2) * 12700)}" cap="rnd">${fill(s.color)}<a:round/></a:ln></c:spPr><c:marker><c:symbol val="none"/></c:marker>`;
      const label =
        type === 'bar'
          ? `<c:dLbls><c:numFmt formatCode="${esc(format)}" sourceLinked="0"/><c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr>${small(size, '15181D')}<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/><c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>`
          : '';
      const called = s.at ? words(s.at, [s.name]) : `<c:v>${esc(s.name)}</c:v>`;
      return `<c:ser><c:idx val="${i}"/><c:order val="${i}"/><c:tx>${called}</c:tx>${look}${label}<c:cat>${text(cats.ref, cats.values)}</c:cat><c:val>${numbers(s.ref, s.values, format)}</c:val>${type === 'bar' ? '' : '<c:smooth val="0"/>'}</c:ser>`;
    };
    const bounds = r => (r ? `<c:max val="${r.max}"/><c:min val="${r.min}"/>` : '');
    const axis = (id, other, side, more, { r, labels = 'low' } = {}) =>
      `<c:axId val="${id}"/><c:scaling><c:orientation val="minMax"/>${bounds(r)}</c:scaling><c:delete val="0"/><c:axPos val="${side}"/>${more}<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="${labels}"/><c:spPr><a:ln w="9525">${fill('A6A6A6')}</a:ln></c:spPr>${small(size)}<c:crossAx val="${other}"/><c:crosses val="autoZero"/>`;
    const grid = `<c:majorGridlines><c:spPr><a:ln w="6350">${fill('E3E3E3')}</a:ln></c:spPr></c:majorGridlines><c:numFmt formatCode="${esc(axisFormat)}" sourceLinked="0"/>`;
    const drawn =
      type === 'bar'
        ? `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series.map(one).join('')}<c:gapWidth val="60"/><c:overlap val="-4"/><c:axId val="111"/><c:axId val="222"/></c:barChart>`
        : `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series.map(one).join('')}<c:marker val="1"/><c:axId val="111"/><c:axId val="222"/></c:lineChart>`;
    const room = plot
      ? `<c:layout><c:manualLayout><c:layoutTarget val="inner"/><c:xMode val="edge"/><c:yMode val="edge"/>${Object.entries(plot).map(([k, v]) => `<c:${k} val="${v.toFixed(4)}"/>`).join('')}</c:manualLayout></c:layout>` // prettier-ignore
      : '<c:layout/>';
    const legend = type === 'bar' && series.length > 1 ? `<c:legend><c:legendPos val="t"/><c:overlay val="0"/>${small(size + 1, '15181D')}</c:legend>` : ''; // prettier-ignore
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><c:roundedCorners val="0"/><c:chart>${name ? title(name, size + 2, 1) : ''}<c:autoTitleDeleted val="${name ? 0 : 1}"/><c:plotArea>${room}${drawn}<c:catAx>${axis(111, 222, 'b', x ? title(x, size, 0) : '', { labels: plot ? 'none' : 'low' })}<c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/>${step ? `<c:tickLblSkip val="${step}"/>` : ''}<c:noMultiLvlLbl val="0"/></c:catAx><c:valAx>${axis(222, 111, 'l', grid, { r: range })}<c:crossBetween val="${type === 'bar' ? 'between' : 'midCat'}"/>${range ? `<c:majorUnit val="${range.step}"/>` : ''}</c:valAx></c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${workbook ? `<c:externalData r:id="${workbook}"><c:autoUpdate val="0"/></c:externalData>` : ''}</c:chartSpace>`;
  }
  return { xml };
})();
if (typeof module !== 'undefined') module.exports = OFFICE_CHART;
