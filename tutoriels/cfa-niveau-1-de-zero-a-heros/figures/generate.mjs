import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';
import { curves } from '../../../scripts/tutorial-pdf/plot.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const BLUE = { fill: '#e8f1fb', stroke: '#2f6fb0' };
const GREEN = { fill: '#eef7e8', stroke: '#3f7d20' };
const ORANGE = { fill: '#fff1e0', stroke: '#d9822b' };
const RED = { fill: '#fdecea', stroke: '#c0392b' };
const VIOLET = { fill: '#f3effa', stroke: '#7a4fa0' };
const GREY = { fill: '#f2f5f9', stroke: '#a9bad0' };
const PLAIN = { fill: '#ffffff', stroke: '#ffffff' };
const INK = { blue: '#2f6fb0', green: '#3f7d20', orange: '#d9822b', red: '#c0392b', violet: '#7a4fa0', grey: '#8a97a6' };

const box = (id, x, y, w, h, text, style) => ({ id, x, y, w, h, text, ...style });
const range = (from, to, count) => Array.from({ length: count + 1 }, (_, i) => from + (to - from) * i / count);
const line = (from, to, count, f) => range(from, to, count).map((x) => [x, f(x)]);

const WEIGHTS = [
  ['Éthique', '10–15 %', 12.5, VIOLET],
  ['Méthodes quantitatives', '11–14 %', 12.5, BLUE],
  ['Économie', '6–9 %', 7.5, BLUE],
  ['États financiers', '11–14 %', 12.5, BLUE],
  ["Finance d'entreprise", '6–9 %', 7.5, BLUE],
  ['Actions', '11–14 %', 12.5, GREEN],
  ['Obligations', '11–14 %', 12.5, GREEN],
  ['Dérivés et risques', '6–9 %', 7.5, GREEN],
  ['Alternatifs', '6–9 %', 7.5, GREEN],
  ['Portefeuille', '8–12 %', 10, ORANGE],
];

const STOCKS = { mean: 9, risk: 18 };
const BONDS = { mean: 4, risk: 6 };
const CORRELATION = 0.2;
const RISK_FREE = 3;
const mixture = (weight) => [
  Math.sqrt((weight * STOCKS.risk) ** 2 + ((1 - weight) * BONDS.risk) ** 2 + 2 * weight * (1 - weight) * CORRELATION * STOCKS.risk * BONDS.risk),
  weight * STOCKS.mean + (1 - weight) * BONDS.mean,
];
const sharpe = ([risk, mean]) => (mean - RISK_FREE) / risk;
const WEIGHTS_GRID = range(0, 1, 200);
const tangent = WEIGHTS_GRID.map(mixture).reduce((best, point) => (sharpe(point) > sharpe(best) ? point : best));
const minimumVariance = WEIGHTS_GRID.map(mixture).reduce((best, point) => (point[0] < best[0] ? point : best));

const REGRESSION_POINTS = [[2, 3], [-3, -5], [5, 6], [1, 2], [-1, 0], [4, 4], [6, 9], [-2, -3]];
const averageOf = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;
const centre = [0, 1].map((axis) => averageOf(REGRESSION_POINTS.map((point) => point[axis])));
const slope = REGRESSION_POINTS.reduce((sum, [x, y]) => sum + (x - centre[0]) * (y - centre[1]), 0)
  / REGRESSION_POINTS.reduce((sum, [x]) => sum + (x - centre[0]) ** 2, 0);
const REGRESSION = { slope, intercept: centre[1] - slope * centre[0] };

const figures = {
  'poids-des-matieres': boxes({
    width: 640, height: 330,
    items: WEIGHTS.flatMap(([title, label, weight, style], index) => [
      box(`t${index}`, 0, 4 + index * 32, 190, 26, title, PLAIN),
      box(`b${index}`, 196, 4 + index * 32, weight * 32, 26, label, style),
    ]),
  }),
  'le-reseau-de-la-finance': boxes({
    width: 640, height: 210,
    items: [
      box('e', 5, 76, 120, 54, 'Épargnants\nont de l’argent', GREY),
      box('g', 175, 10, 130, 54, 'Gérants, fonds\n(buy side)', BLUE),
      box('b', 175, 142, 130, 54, 'Banques\ndépôts et prêts', ORANGE),
      box('m', 355, 10, 130, 54, 'Marchés\nactions, obligations', VIOLET),
      box('c', 515, 76, 120, 54, 'Entreprises, États\nont des projets', GREEN),
    ],
    arrows: [{ from: 'e', to: 'g' }, { from: 'e', to: 'b' }, { from: 'g', to: 'm' }, { from: 'm', to: 'c' }, { from: 'b', to: 'c' }],
  }),
  'arbre-de-scenarios': boxes({
    width: 640, height: 226,
    items: [
      box('r', 5, 84, 110, 54, 'Aujourd’hui\nE = 1,50', GREY),
      box('a', 195, 30, 140, 50, 'Taux en baisse\n60 % · E = 1,82', GREEN),
      box('b', 195, 144, 140, 50, 'Taux stables\n40 % · E = 1,02', ORANGE),
      box('a1', 430, 4, 200, 44, '2,00 euros\n0,6 × 0,7 = 42 %', GREEN),
      box('a2', 430, 58, 200, 44, '1,40 euro\n0,6 × 0,3 = 18 %', GREEN),
      box('b1', 430, 118, 200, 44, '1,50 euro\n0,4 × 0,4 = 16 %', ORANGE),
      box('b2', 430, 174, 200, 44, '0,70 euro\n0,4 × 0,6 = 24 %', ORANGE),
    ],
    arrows: [{ from: 'r', to: 'a' }, { from: 'r', to: 'b' }, { from: 'a', to: 'a1' }, { from: 'a', to: 'a2' }, { from: 'b', to: 'b1' }, { from: 'b', to: 'b2' }],
  }),
  'frontiere-efficiente': curves({
    width: 620, height: 270, x: [0, 20], y: [2, 10], xLabel: 'risque (écart type, %)', yLabel: 'rendement attendu (%)',
    lines: [
      { points: WEIGHTS_GRID.map(mixture), color: INK.blue, label: { x: 13.5, y: 6.6, text: 'frontière' } },
      { points: line(0, 18, 1, (risk) => RISK_FREE + sharpe(tangent) * risk), color: INK.green, label: { x: 13, y: 9.4, text: 'droite de marché' } },
    ],
    dots: [
      { x: 0, y: RISK_FREE, label: 'sans risque', dx: 6, dy: 16 },
      { x: minimumVariance[0], y: minimumVariance[1], label: 'variance minimale', dx: 9, dy: -1 },
      { x: tangent[0], y: tangent[1], label: 'portefeuille de marché', dx: -128, dy: -4 },
      { x: STOCKS.risk, y: STOCKS.mean, label: 'actions', dx: -22, dy: 18 },
      { x: BONDS.risk, y: BONDS.mean, label: 'obligations', dx: 5, dy: 15 },
    ],
    xTicks: [[5, '5'], [10, '10'], [15, '15']], yTicks: [[3, '3'], [6, '6'], [9, '9']],
  }),
  'cycle-economique': curves({
    width: 620, height: 240, x: [0, 10], y: [0, 10], xLabel: 'temps', yLabel: 'activité (PIB réel)',
    lines: [
      { points: line(0, 10, 1, (t) => 2.6 + 0.48 * t), color: INK.grey, dashed: true, label: { x: 7.2, y: 7.1, text: 'tendance' } },
      { points: line(0, 10, 160, (t) => 2.6 + 0.48 * t - 1.7 * Math.cos(Math.PI * t / 4)), color: INK.blue },
    ],
    dots: [
      { x: 1, y: 1.88, label: 'reprise', dx: 8, dy: 6 }, { x: 3, y: 5.24, label: 'expansion', dx: -64, dy: 0 },
      { x: 5, y: 6.2, label: 'ralentissement', dx: 6, dy: -7 }, { x: 7, y: 4.76, label: 'contraction', dx: -30, dy: 20 },
    ],
  }),
  'structure-du-capital': curves({
    width: 620, height: 240, x: [0, 10], y: [0, 10], xLabel: 'part de la dette', yLabel: 'valeur de l’entreprise',
    lines: [
      { points: line(0, 9.4, 1, () => 3.4), color: INK.grey, dashed: true, label: { x: 6.3, y: 2.6, text: 'MM sans impôt' } },
      { points: line(0, 9.4, 1, (debt) => 3.4 + 0.6 * debt), color: INK.green, dashed: true, label: { x: 6.2, y: 8.6, text: 'MM avec impôt' } },
      { points: line(0, 9.4, 120, (debt) => 3.4 + 0.6 * debt - 0.0085 * debt ** 3), color: INK.blue, label: { x: 7.6, y: 5.4, text: 'compromis' } },
    ],
    marks: [{ x: Math.sqrt(0.6 / 0.0255), label: 'structure optimale' }],
  }),
  'prix-rendement': curves({
    width: 620, height: 260, x: [0, 14], y: [50, 180], xLabel: 'rendement (%)', yLabel: 'prix',
    lines: [
      { points: line(0.4, 13.5, 120, (rate) => 6 * (1 - (1 + rate / 100) ** -10) / (rate / 100) + 100 * (1 + rate / 100) ** -10), color: INK.blue, label: { x: 2.4, y: 146, text: 'prix réel' } },
      { points: line(1.2, 11, 1, (rate) => 100 - 7.36 * (rate - 6)), color: INK.orange, dashed: true, label: { x: 6.4, y: 66, text: 'droite de la duration' } },
    ],
    marks: [{ x: 6, label: 'coupon = rendement : prix de 100' }],
  }),
  'trois-courbes': curves({
    width: 620, height: 240, x: [0, 10], y: [1, 7], xLabel: 'échéance (années)', yLabel: 'taux (%)',
    lines: [
      { points: line(0.5, 9.6, 80, (years) => 2 + 0.5 * years - 0.022 * years ** 2 + (0.5 - 0.044 * years) * years), color: INK.orange, label: { x: 4.4, y: 6.3, text: 'à terme' } },
      { points: line(0.5, 9.6, 80, (years) => 2 + 0.5 * years - 0.022 * years ** 2), color: INK.blue, label: { x: 8.3, y: 5.15, text: 'comptant' } },
      { points: line(0.5, 9.6, 80, (years) => 2 + 0.5 * years - 0.022 * years ** 2 - 0.055 * years), color: INK.green, dashed: true, label: { x: 8.3, y: 3.6, text: 'au pair' } },
    ],
    marks: [],
  }),
  'callable-putable': curves({
    width: 620, height: 260, x: [0, 12], y: [62, 150], xLabel: 'taux (%)', yLabel: 'prix',
    lines: [
      { points: line(0.8, 11.5, 100, (rate) => 6 * (1 - (1 + rate / 100) ** -10) / (rate / 100) + 100 * (1 + rate / 100) ** -10), color: INK.grey, label: { x: 3.4, y: 134, text: 'sans option' } },
      { points: line(0.8, 11.5, 100, (rate) => { const plain = 6 * (1 - (1 + rate / 100) ** -10) / (rate / 100) + 100 * (1 + rate / 100) ** -10; return plain - 3 * Math.log(1 + Math.exp((plain - 103) / 3)); }), color: INK.orange, label: { x: 1.0, y: 108, text: 'callable' } },
      { points: line(0.8, 11.5, 100, (rate) => { const plain = 6 * (1 - (1 + rate / 100) ** -10) / (rate / 100) + 100 * (1 + rate / 100) ** -10; return plain + 3 * Math.log(1 + Math.exp((97 - plain) / 3)); }), color: INK.green, label: { x: 9.4, y: 102, text: 'putable' } },
    ],
    marks: [],
  }),
  'profits-options': curves({
    width: 620, height: 260, x: [15, 35], y: [-5, 9], xLabel: 'cours à l’échéance', yLabel: 'profit',
    lines: [
      { points: line(15, 34.5, 1, () => 0), color: INK.grey, dashed: true },
      { points: line(15, 34.5, 78, (stock) => Math.max(0, stock - 25) - 1.5), color: INK.blue, label: { x: 29.6, y: 6.2, text: 'achat de call' } },
      { points: line(15, 34.5, 78, (stock) => Math.max(0, 25 - stock) - 2), color: INK.orange, label: { x: 17.6, y: 7.4, text: 'achat de put' } },
    ],
    marks: [{ x: 25, label: 'prix d’exercice' }],
  }),
  'regression': curves({
    width: 620, height: 270, x: [-4, 7], y: [-7, 11], xLabel: 'rendement du marché (%)', yLabel: 'rendement de Merisier (%)', zeroLine: true,
    lines: [{ points: line(-3.8, 6.7, 1, (market) => REGRESSION.intercept + REGRESSION.slope * market), color: INK.blue, label: { x: 1.9, y: 7.2, text: 'droite de régression' } }],
    dots: REGRESSION_POINTS.map(([x, y]) => ({ x, y, label: '' })),
    xTicks: [[-2, '−2'], [0, '0'], [2, '2'], [4, '4'], [6, '6']], yTicks: [[-5, '−5'], [0, '0'], [5, '5'], [10, '10']],
  }),
  'monopole': curves({
    width: 620, height: 270, x: [0, 105], y: [0, 215], xLabel: 'quantité', yLabel: 'prix (euros)',
    lines: [
      { points: line(0, 100, 1, (quantity) => 200 - 2 * quantity), color: INK.blue, label: { x: 66, y: 82, text: 'demande' } },
      { points: line(0, 50, 1, (quantity) => 200 - 4 * quantity), color: INK.orange, label: { x: 4, y: 82, text: 'revenu marginal (MR)' } },
      { points: line(0, 100, 1, () => 40), color: INK.green, label: { x: 82, y: 48, text: 'coût marginal (MC)' } },
      { points: [[0, 120], [40, 120], [40, 0]], color: INK.grey, dashed: true },
    ],
    dots: [{ x: 40, y: 40, label: 'MR = MC', dx: 8, dy: -8 }, { x: 40, y: 120, label: 'prix du monopole : 120', dx: 9, dy: -4 }],
    xTicks: [[40, '40'], [80, '80'], [100, '100']], yTicks: [[40, '40'], [120, '120'], [200, '200']],
  }),
  'courbe-en-j': curves({
    width: 620, height: 220, x: [0, 10], y: [-6, 6], xLabel: 'temps', yLabel: 'solde commercial', zeroLine: true,
    lines: [{ points: [...line(0, 1.5, 1, () => -2), ...line(1.5, 9.6, 100, (t) => -2 - 2.6 * Math.sin(Math.min(1, (t - 1.5) / 6) * Math.PI) ** 2 + 6 * Math.min(1, Math.max(0, (t - 1.5) / 6.5)) ** 3)], color: INK.blue }],
    marks: [{ x: 1.5, label: 'la monnaie baisse' }],
  }),
  'diversification': curves({
    width: 620, height: 240, x: [0, 52], y: [0, 45], xLabel: 'nombre d’actions', yLabel: 'risque (%)',
    lines: [
      { points: line(1, 50, 98, (count) => Math.sqrt(16 ** 2 + (40 ** 2 - 16 ** 2) / count)), color: INK.blue, label: { x: 9, y: 24, text: 'risque total' } },
      { points: line(1, 50, 1, () => 16), color: INK.orange, dashed: true, label: { x: 36, y: 11, text: 'risque systématique' } },
    ],
    marks: [],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
