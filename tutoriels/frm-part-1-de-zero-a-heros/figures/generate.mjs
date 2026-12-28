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
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
