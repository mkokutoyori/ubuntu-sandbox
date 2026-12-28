const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const MARGIN = { left: 46, right: 14, top: 14, bottom: 34 };
const HALO = 'paint-order="stroke" stroke="#fff" stroke-width="3"';

export function curves({ width, height, x, y, xLabel, yLabel, lines, marks = [], spans = [], dots = [], areas = [], xTicks = [], yTicks = [], zeroLine = false }) {
  const plotWidth = width - MARGIN.left - MARGIN.right;
  const plotHeight = height - MARGIN.top - MARGIN.bottom;
  const px = (value) => Number((MARGIN.left + (value - x[0]) / (x[1] - x[0]) * plotWidth).toFixed(1));
  const py = (value) => Number((MARGIN.top + (y[1] - value) / (y[1] - y[0]) * plotHeight).toFixed(1));
  const path = (points) => points.map(([a, b], index) => `${index === 0 ? 'M' : 'L'}${px(a)} ${py(b)}`).join(' ');
  const text = (tx, ty, content, extra = '', color = '#1d2327') => `<text x="${tx}" y="${ty}" font-size="10.5" fill="${color}" ${HALO} ${extra}>${escape(content)}</text>`;
  const bottom = MARGIN.top + plotHeight;
  const parts = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, sans-serif">`];
  for (const area of areas) {
    const floor = area.floor ?? y[0];
    parts.push(`<path d="${path([[area.points[0][0], floor], ...area.points, [area.points.at(-1)[0], floor]])} Z" fill="${area.color}" opacity=".35"/>`);
  }
  if (zeroLine) parts.push(`<path d="M${MARGIN.left} ${py(0)} H${width - MARGIN.right}" stroke="#a9bad0" stroke-dasharray="4 4"/>`);
  parts.push(`<path d="M${MARGIN.left} ${MARGIN.top} V${bottom} H${width - MARGIN.right}" fill="none" stroke="#2c3a44" stroke-width="1.4"/>`);
  parts.push(text(width - MARGIN.right, height - 6, xLabel, 'text-anchor="end" font-style="italic"'));
  parts.push(`<text transform="translate(13 ${MARGIN.top + plotHeight / 2}) rotate(-90)" font-size="10.5" text-anchor="middle" font-style="italic" fill="#1d2327">${escape(yLabel)}</text>`);
  for (const [value, label] of xTicks) parts.push(`<path d="M${px(value)} ${bottom} v4" stroke="#2c3a44"/>`, text(px(value), bottom + 15, label, 'text-anchor="middle"'));
  for (const [value, label] of yTicks) parts.push(`<path d="M${MARGIN.left - 4} ${py(value)} h4" stroke="#2c3a44"/>`, text(MARGIN.left - 7, py(value) + 3.5, label, 'text-anchor="end"'));
  for (const line of lines) {
    parts.push(`<path d="${path(line.points)}" fill="none" stroke="${line.color}" stroke-width="2.2" stroke-linejoin="round"${line.dashed ? ' stroke-dasharray="6 4"' : ''}/>`);
    if (line.label) parts.push(text(px(line.label.x), py(line.label.y), line.label.text, 'font-weight="700"', line.color));
  }
  for (const mark of marks) {
    parts.push(`<path d="M${px(mark.x)} ${MARGIN.top + 14} V${bottom}" stroke="#c0392b" stroke-width="1.3" stroke-dasharray="4 3"/>`, text(px(mark.x) + 4, MARGIN.top + 12, mark.label));
  }
  for (const span of spans) {
    const [from, to, level] = [px(span.from), px(span.to), py(span.y)];
    parts.push(`<path d="M${from} ${level} H${to} M${from} ${level - 4} v8 M${to} ${level - 4} v8" stroke="#3f7d20" stroke-width="1.5"/>`, text((from + to) / 2, level - 7, span.label, 'text-anchor="middle"'));
  }
  for (const dot of dots) {
    parts.push(`<circle cx="${px(dot.x)}" cy="${py(dot.y)}" r="4" fill="#c0392b"/>`, text(px(dot.x) + (dot.dx ?? 7), py(dot.y) + (dot.dy ?? 4), dot.label));
  }
  parts.push('</svg>');
  return parts.join('');
}
