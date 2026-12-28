import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';
import { blackScholes } from '../../../scripts/tutorial-pdf/exam/finance.ts';
import { curves } from '../../../scripts/tutorial-pdf/plot.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const BLUE = { fill: '#e8f1fb', stroke: '#2f6fb0' };
const GREEN = { fill: '#eef7e8', stroke: '#3f7d20' };
const ORANGE = { fill: '#fff1e0', stroke: '#d9822b' };
const RED = { fill: '#fdecea', stroke: '#c0392b' };
const VIOLET = { fill: '#f3effa', stroke: '#7a4fa0' };
const GREY = { fill: '#f2f5f9', stroke: '#a9bad0' };
const PLAIN = { fill: '#ffffff', stroke: '#ffffff' };

const box = (id, x, y, w, h, text, style) => ({ id, x, y, w, h, text, ...style });

const WEIGHTS = [
  ['Fondations de la gestion des risques', 20, BLUE],
  ['Analyse quantitative', 20, VIOLET],
  ['Marchés et produits financiers', 30, GREEN],
  ['Évaluation et modèles de risque', 30, ORANGE],
];

const density = (x) => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);
const range = (from, to, count) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);
const line = (from, to, count, f) => range(from, to, count).map((x) => [x, f(x)]);
const call = (x, k) => Math.max(x - k, 0);
const put = (x, k) => Math.max(k - x, 0);

const bondPrice = (percent) => Array.from({ length: 10 }, (_, k) => (k === 9 ? 103.75 : 3.75) / (1 + percent / 100) ** (k + 1)).reduce((sum, flow) => sum + flow, 0);
const callDelta = (spot, years) => blackScholes({ S: spot, K: 100, r: 0.03, sigma: 0.25, T: years }).deltaCall;

const twoStepPut = () => {
  const [spot, strike, rate, step] = [50, 52, 0.05, 0.5];
  const up = Math.exp(0.3 * Math.sqrt(step));
  const growth = Math.exp(rate * step);
  const p = (growth - 1 / up) / (up - 1 / up);
  const back = (high, low) => (p * high + (1 - p) * low) / growth;
  const node = (price, value) => [price, value].map((x) => x.toFixed(2).replace('.', ',')).join('\nput : ');
  const lowest = strike - spot / up ** 2;
  const [afterUp, afterDown] = [back(0, 2), back(2, lowest)];
  return {
    root: node(spot, back(afterUp, afterDown)), up: node(spot * up, afterUp), down: node(spot / up, afterDown),
    upUp: node(spot * up * up, 0), middle: node(spot, 2), downDown: node(spot / up ** 2, lowest),
  };
};
const TREE = twoStepPut();

const withLinks = (svg, links) => svg.replace('>', `>${links.map(([x1, y1, x2, y2]) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#2c3a44" stroke-width="1.6"/>`).join('')}`);

const figures = {
  'poids-des-domaines': boxes({
    width: 640, height: 154,
    items: WEIGHTS.flatMap(([title, weight, style], index) => [
      box(`t${index}`, 0, 6 + index * 36, 240, 28, title, PLAIN),
      box(`b${index}`, 246, 6 + index * 36, weight * 12, 28, `${weight} %`, style),
    ]),
  }),
  'pertes-attendues-et-inattendues': curves({
    width: 620, height: 230, x: [0, 10], y: [0, 0.3], xLabel: 'perte sur un an', yLabel: 'probabilité',
    lines: [{ points: line(0.01, 10, 160, (x) => 0.5 * x ** 1.5 * Math.exp(-x / 1.05) / 1.5), color: '#2f6fb0' }],
    marks: [{ x: 2.6, label: 'perte attendue' }, { x: 6.6, label: 'perte à 99,9 %' }],
    spans: [{ from: 2.6, to: 6.6, y: 0.03, label: 'perte inattendue : le capital' }],
  }),
  titrisation: boxes({
    width: 640, height: 190,
    items: [
      box('e', 5, 66, 110, 58, 'Emprunteurs\nmilliers de prêts', GREY),
      box('b', 155, 66, 100, 58, 'Banque\ncède les prêts', BLUE),
      box('s', 295, 66, 110, 58, 'Véhicule (SPV)\njuridiquement séparé', VIOLET),
      box('a', 455, 8, 175, 50, 'Tranche senior\ndernière touchée', GREEN),
      box('m', 455, 68, 175, 50, 'Tranche mezzanine', ORANGE),
      box('q', 455, 128, 175, 50, 'Tranche equity\npremière touchée', RED),
    ],
    arrows: [{ from: 'e', to: 'b' }, { from: 'b', to: 's' }, { from: 's', to: 'a' }, { from: 's', to: 'm' }, { from: 's', to: 'q' }],
  }),
  'frontiere-efficiente': curves({
    width: 620, height: 260, x: [0, 25], y: [0, 14], xLabel: 'risque (écart type, %)', yLabel: 'rendement espéré (%)',
    lines: [
      { points: range(2, 12, 80).map((m) => [Math.sqrt(64 + ((m - 5) * 2.2) ** 2), m]), color: '#2f6fb0' },
      { points: line(0, 24, 2, (x) => 2 + x * 0.5896), color: '#d9822b' },
    ],
    dots: [{ x: 0, y: 2, label: 'sans risque', dy: -8 }, { x: 12.57, y: 9.41, label: 'portefeuille de marché', dy: -10 }, { x: 8, y: 5, label: 'variance minimale', dy: 16 }],
  }),
  'loi-normale': curves({
    width: 620, height: 220, x: [-3.6, 3.6], y: [0, 0.45], xLabel: "nombre d'écarts types", yLabel: 'densité',
    areas: [{ points: line(-3.6, -1.645, 60, density), color: '#c0392b' }],
    lines: [{ points: line(-3.6, 3.6, 160, density), color: '#2f6fb0' }],
    marks: [{ x: -1.645, label: '−1,645' }],
    xTicks: [[-3, '−3'], [-2, '−2'], [-1, '−1'], [0, '0'], [1, '1'], [2, '2'], [3, '3']],
    dots: [{ x: -2.05, y: 0.02, label: '5 %', dx: -34, dy: -12 }],
  }),
  regression: curves({
    width: 620, height: 230, x: [-5, 6], y: [-6, 7], xLabel: 'rendement du marché (%)', yLabel: 'rendement du fonds (%)', zeroLine: true,
    lines: [{ points: [[-4.6, -4.62], [5.7, 5.68]], color: '#d9822b', label: { x: 3.1, y: 5.6, text: 'droite de régression' } }],
    dots: [[-4, -5.1], [-3.1, -2], [-2, -3], [-1.4, 0.4], [-1, -1.4], [0.2, 1.1], [0.8, -0.9], [1.5, 2.6], [2.2, 1], [3, 2.4], [3.9, 5], [4.8, 3.9]].map(([x, y]) => ({ x, y, label: '' })),
    xTicks: [[-4, '−4'], [-2, '−2'], [0, '0'], [2, '2'], [4, '4']],
  }),
  surapprentissage: curves({
    width: 620, height: 230, x: [0, 10], y: [0, 10], xLabel: 'complexité du modèle', yLabel: 'erreur',
    lines: [
      { points: line(0.3, 9.6, 80, (x) => 8.5 * Math.exp(-x / 2.6) + 0.5), color: '#2f6fb0', label: { x: 7.1, y: 1.7, text: 'entraînement' } },
      { points: line(0.3, 9.6, 80, (x) => 8.5 * Math.exp(-x / 2.6) + 1.5 + 0.055 * x * x), color: '#c0392b', label: { x: 7.4, y: 6.4, text: 'validation' } },
    ],
    marks: [{ x: 3.9, label: 'le bon modèle' }],
  }),
  ccp: withLinks(boxes({
    width: 640, height: 220,
    items: [
      box('ta', 45, 0, 190, 24, 'Sans chambre', PLAIN), box('tb', 395, 0, 190, 24, 'Avec une chambre', PLAIN),
      box('a1', 95, 34, 90, 40, 'Banque A', BLUE), box('b1', 180, 160, 90, 40, 'Banque B', BLUE), box('c1', 10, 160, 90, 40, 'Banque C', BLUE),
      box('a2', 445, 34, 90, 40, 'Banque A', BLUE), box('b2', 540, 160, 90, 40, 'Banque B', BLUE), box('c2', 350, 160, 90, 40, 'Banque C', BLUE),
      box('ccp', 440, 104, 100, 40, 'CCP', GREEN),
    ],
  }), [[140, 54, 225, 180], [140, 54, 55, 180], [55, 180, 225, 180], [490, 54, 490, 124], [490, 124, 585, 180], [490, 124, 395, 180]]),
  contango: curves({
    width: 620, height: 210, x: [0, 12], y: [70, 92], xLabel: 'échéance (mois)', yLabel: 'prix à terme',
    lines: [
      { points: line(0, 12, 40, (x) => 80 + 8 * (1 - Math.exp(-x / 7))), color: '#2f6fb0', label: { x: 8.2, y: 87.4, text: 'contango' } },
      { points: line(0, 12, 40, (x) => 80 - 7 * (1 - Math.exp(-x / 6))), color: '#d9822b', label: { x: 8.2, y: 76.6, text: 'déport (backwardation)' } },
    ],
    dots: [{ x: 0, y: 80, label: 'comptant', dx: 8, dy: 4 }], xTicks: [[3, '3'], [6, '6'], [9, '9'], [12, '12']],
  }),
  'gains-options': curves({
    width: 620, height: 230, x: [70, 130], y: [-10, 27], xLabel: "prix de l'action à l'échéance", yLabel: 'gain net', zeroLine: true,
    lines: [
      { points: line(70, 130, 60, (x) => call(x, 100) - 5), color: '#2f6fb0', label: { x: 118, y: 8, text: 'call acheté' } },
      { points: line(70, 130, 60, (x) => put(x, 100) - 5), color: '#d9822b', label: { x: 78, y: 8, text: 'put acheté' }, dashed: true },
    ],
    xTicks: [[80, '80'], [95, '95'], [100, '100'], [105, '105'], [120, '120']], yTicks: [[-5, '−5'], [0, '0'], [10, '10'], [20, '20']],
  }),
  'straddle-papillon': curves({
    width: 620, height: 230, x: [70, 130], y: [-13, 22], xLabel: "prix de l'action à l'échéance", yLabel: 'gain net', zeroLine: true,
    lines: [
      { points: line(70, 130, 60, (x) => call(x, 100) + put(x, 100) - 10), color: '#2f6fb0', label: { x: 120, y: 5, text: 'straddle' } },
      { points: line(70, 130, 60, (x) => call(x, 90) - 2 * call(x, 100) + call(x, 110) - 3), color: '#d9822b', label: { x: 102, y: 7.5, text: 'papillon' } },
    ],
    xTicks: [[80, '80'], [90, '90'], [100, '100'], [110, '110'], [120, '120']], yTicks: [[-10, '−10'], [0, '0'], [10, '10'], [20, '20']],
  }),
  'convexite-negative': curves({
    width: 620, height: 230, x: [1, 9], y: [62, 145], xLabel: 'taux (%)', yLabel: 'prix',
    lines: [
      { points: line(1, 9, 60, (y) => { const r = y / 100; return 5 * (1 - (1 + r) ** -10) / r + 100 * (1 + r) ** -10; }), color: '#2f6fb0', label: { x: 1.9, y: 134, text: 'obligation ordinaire' } },
      { points: line(1, 9, 60, (y) => 103 - 8.2 * Math.log(1 + Math.exp((y - 4.6) * 1.1)) / 1.1), color: '#d9822b', label: { x: 1.4, y: 95, text: 'MBS : le prix plafonne' } },
    ],
    xTicks: [[2, '2'], [4, '4'], [6, '6'], [8, '8']], yTicks: [[80, '80'], [100, '100'], [120, '120'], [140, '140']],
  }),
  'var-es': curves({
    width: 620, height: 230, x: [-4, 4], y: [0, 0.45], xLabel: 'gain (en écarts types)', yLabel: 'densité',
    areas: [{ points: line(-4, -1.645, 60, density), color: '#c0392b' }],
    lines: [{ points: line(-4, 4, 160, density), color: '#2f6fb0' }],
    marks: [{ x: -1.645, label: 'VaR 95 %' }, { x: -2.063, label: '' }],
    dots: [{ x: -2.063, y: 0.0, label: 'ES : moyenne de la zone rouge', dx: -122, dy: -48 }],
    xTicks: [[-3, '−3'], [-2, '−2'], [-1, '−1'], [0, '0'], [1, '1'], [2, '2'], [3, '3']],
  }),
  'duration-convexite': curves({
    width: 620, height: 240, x: [0, 10], y: [50, 145], xLabel: 'rendement (%)', yLabel: 'prix',
    lines: [
      { points: line(0, 10, 80, bondPrice), color: '#2f6fb0', label: { x: 7.4, y: 84, text: 'prix exact' } },
      { points: line(0, 9.6, 2, (x) => 100 - 8.21 * (x - 3.75)), color: '#d9822b', dashed: true, label: { x: 6.2, y: 66, text: 'estimation par la duration' } },
    ],
    dots: [{ x: 3.75, y: 100, label: "aujourd'hui", dy: -8 }],
    xTicks: [[2, '2'], [4, '4'], [6, '6'], [8, '8']], yTicks: [[60, '60'], [80, '80'], [100, '100'], [120, '120'], [140, '140']],
  }),
  arbre: withLinks(boxes({
    width: 640, height: 210,
    items: [
      box('s', 20, 84, 120, 44, TREE.root, BLUE),
      box('u', 250, 38, 120, 44, TREE.up, BLUE), box('d', 250, 130, 120, 44, TREE.down, BLUE),
      box('uu', 490, 2, 130, 44, TREE.upUp, GREEN), box('ud', 490, 84, 130, 44, TREE.middle, GREEN), box('dd', 490, 164, 130, 44, TREE.downDown, GREEN),
    ],
  }), [[140, 106, 250, 60], [140, 106, 250, 152], [370, 60, 490, 24], [370, 60, 490, 106], [370, 152, 490, 106], [370, 152, 490, 186]]),
  delta: curves({
    width: 620, height: 220, x: [60, 140], y: [0, 1.08], xLabel: "prix de l'action (prix d'exercice : 100)", yLabel: 'delta',
    lines: [
      { points: line(60, 140, 120, (s) => callDelta(s, 0.5)), color: '#2f6fb0', label: { x: 66, y: 0.2, text: 'six mois' } },
      { points: line(60, 140, 200, (s) => callDelta(s, 0.03)), color: '#d9822b', label: { x: 104, y: 0.45, text: 'dix jours' } },
    ],
    xTicks: [[80, '80'], [100, '100'], [120, '120']], yTicks: [[0.5, '0,5'], [1, '1']],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
