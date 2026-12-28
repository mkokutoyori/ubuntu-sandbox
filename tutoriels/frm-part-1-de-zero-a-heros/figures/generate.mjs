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
      { points: line(0, 24, 2, (x) => 2 + x * 0.549), color: '#d9822b' },
    ],
    dots: [{ x: 0, y: 2, label: 'sans risque', dy: -8 }, { x: 11.0, y: 8.4, label: 'portefeuille de marché', dy: -10 }, { x: 8, y: 5, label: 'variance minimale', dy: 16 }],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
