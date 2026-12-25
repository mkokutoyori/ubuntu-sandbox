const escape = (text) => String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const NODE_WIDTH = 74;
const NODE_HEIGHT = 44;
const HALO = 'paint-order="stroke" stroke="#fff" stroke-width="3"';
const COLORS = { firewall: '#c0392b', router: '#2f6fb0', switch: '#5b6770', pc: '#3f7d20', server: '#7a4fa0', cloud: '#8a9aa6' };

const SHAPES = {
  firewall: (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="6" fill="${c}"/><g stroke="#fff" stroke-width="1.5" opacity=".85">${[0, 1, 2].map((i) => `<line x1="${x + 6}" x2="${x + w - 6}" y1="${y + 9 + i * 10}" y2="${y + 9 + i * 10}"/>`).join('')}<line x1="${x + w / 2}" x2="${x + w / 2}" y1="${y + 4}" y2="${y + h - 4}" opacity=".5"/></g>`,
  router: (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${h / 2}" fill="${c}"/><path d="M${x + w / 2 - 9} ${y + h / 2} h18 M${x + w / 2} ${y + h / 2 - 9} v18" stroke="#fff" stroke-width="2"/>`,
  switch: (x, y, w, h, c) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="4" fill="${c}"/><g fill="#fff" opacity=".85">${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${x + 6 + i * ((w - 12) / 6)}" y="${y + h - 13}" width="${(w - 12) / 6 - 3}" height="7" rx="1"/>`).join('')}</g>`,
  pc: (x, y, w, h, c) => `<rect x="${x + 4}" y="${y}" width="${w - 8}" height="${h - 9}" rx="3" fill="${c}"/><rect x="${x + w / 2 - 12}" y="${y + h - 7}" width="24" height="5" rx="2" fill="${c}"/>`,
  server: (x, y, w, h, c) => `<rect x="${x + 8}" y="${y}" width="${w - 16}" height="${h}" rx="3" fill="${c}"/><g fill="#fff" opacity=".85">${[0, 1, 2].map((i) => `<rect x="${x + 13}" y="${y + 5 + i * ((h - 10) / 3)}" width="${w - 26}" height="${(h - 10) / 3 - 4}" rx="1.5"/>`).join('')}</g>`,
  cloud: (x, y, w, h, c) => `<g fill="${c}"><ellipse cx="${x + w / 2}" cy="${y + h / 2 + 4}" rx="${w / 2}" ry="${h / 2 - 4}"/><circle cx="${x + w * 0.32}" cy="${y + h * 0.4}" r="${h * 0.3}"/><circle cx="${x + w * 0.62}" cy="${y + h * 0.35}" r="${h * 0.36}"/></g>`,
};

const open = (width, height) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" font-family="Inter, sans-serif">`;

export function topology({ width, height, nodes, links, zones = [] }) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const center = (node) => [node.x + NODE_WIDTH / 2, node.y + NODE_HEIGHT / 2];
  const label = (x, y, text) => `<text x="${x}" y="${y}" font-size="9" text-anchor="middle" fill="#2b5a14" font-weight="600" ${HALO}>${escape(text)}</text>`;
  const parts = [open(width, height)];
  for (const zone of zones) {
    parts.push(`<rect x="${zone.x}" y="${zone.y}" width="${zone.w}" height="${zone.h}" rx="10" fill="${zone.fill ?? '#f4f8f1'}" stroke="${zone.stroke ?? '#b9cfa9'}" stroke-dasharray="5 4"/><text x="${zone.x + 10}" y="${zone.y + 16}" font-size="11" font-weight="700" fill="#4b6b3a">${escape(zone.label)}</text>`);
  }
  for (const link of links) {
    const [ax, ay] = center(byId.get(link.from));
    const [bx, by] = center(byId.get(link.to));
    parts.push(`<line x1="${ax}" y1="${ay}" x2="${bx}" y2="${by}" stroke="#2c3a44" stroke-width="2"/>`);
    if (link.fromLabel) parts.push(label(ax + (bx - ax) * 0.28, ay + (by - ay) * 0.28 - 4, link.fromLabel));
    if (link.toLabel) parts.push(label(ax + (bx - ax) * 0.72, ay + (by - ay) * 0.72 - 4, link.toLabel));
  }
  for (const node of nodes) {
    parts.push(SHAPES[node.kind](node.x, node.y, NODE_WIDTH, NODE_HEIGHT, COLORS[node.kind]));
    parts.push(`<text x="${node.x + NODE_WIDTH / 2}" y="${node.y + NODE_HEIGHT + 13}" font-size="11" font-weight="700" text-anchor="middle" fill="#1d2327" ${HALO}>${escape(node.id)}</text>`);
    if (node.sub) parts.push(`<text x="${node.x + NODE_WIDTH / 2}" y="${node.y + NODE_HEIGHT + 25}" font-size="9" text-anchor="middle" fill="#5b6770" ${HALO}>${escape(node.sub)}</text>`);
  }
  parts.push('</svg>');
  return parts.join('');
}

export function boxes({ width, height, items, arrows = [] }) {
  const parts = [`${open(width, height)}<defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0 0 L8 4 L0 8 z" fill="#2c3a44"/></marker></defs>`];
  const byId = new Map(items.map((item) => [item.id, item]));
  for (const arrow of arrows) {
    const from = byId.get(arrow.from);
    const to = byId.get(arrow.to);
    const x1 = arrow.vertical ? from.x + from.w / 2 : arrow.leftward ? from.x : from.x + from.w;
    const y1 = arrow.vertical ? from.y + from.h : from.y + from.h / 2;
    const x2 = arrow.vertical ? to.x + to.w / 2 : arrow.leftward ? to.x + to.w : to.x;
    const y2 = arrow.vertical ? to.y : to.y + to.h / 2;
    parts.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#2c3a44" stroke-width="2" marker-end="url(#arrow)"${arrow.dashed ? ' stroke-dasharray="6 4"' : ''}/>`);
    if (arrow.label) parts.push(`<text x="${(x1 + x2) / 2 + (arrow.vertical ? 6 : 0)}" y="${(y1 + y2) / 2 - (arrow.vertical ? 0 : 6)}" font-size="9.5" text-anchor="${arrow.vertical ? 'start' : 'middle'}" fill="#5b6770">${escape(arrow.label)}</text>`);
  }
  for (const item of items) {
    parts.push(`<rect x="${item.x}" y="${item.y}" width="${item.w}" height="${item.h}" rx="7" fill="${item.fill ?? '#eef7e8'}" stroke="${item.stroke ?? '#3f7d20'}" stroke-width="1.6"/>`);
    const lines = String(item.text).split('\n');
    lines.forEach((line, index) => parts.push(`<text x="${item.x + item.w / 2}" y="${item.y + item.h / 2 + (index - (lines.length - 1) / 2) * 13 + 4}" font-size="${index === 0 ? 11.5 : 9.5}" font-weight="${index === 0 ? 700 : 400}" text-anchor="middle" fill="#1d2327">${escape(line)}</text>`));
  }
  parts.push('</svg>');
  return parts.join('');
}
