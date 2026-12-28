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

const optionGamma = (spot, years) => Math.exp(-(blackScholes({ S: spot, K: 100, r: 0.03, sigma: 0.25, T: years }).d1 ** 2) / 2) / Math.sqrt(2 * Math.PI) / (spot * 0.25 * Math.sqrt(years));
const tranche = (from, to) => (loss) => 100 * Math.min(Math.max(loss - from, 0), to - from) / (to - from);
const prepaymentSpeed = (multiple) => (month) => multiple * Math.min(month, 30) * 0.2;

const ZERO_RATES = (years) => 5 - 2.6 * Math.exp(-years / 4);
const forwardRate = (years) => ZERO_RATES(years) + years * 2.6 * Math.exp(-years / 4) / 4;
const parRate = (years) => {
  const discount = (t) => Math.exp(-ZERO_RATES(t) / 100 * t);
  const payments = 200;
  const annuity = Array.from({ length: payments }, (_, k) => discount((k + 1) * years / payments) * years / payments).reduce((sum, value) => sum + value, 0);
  return 100 * (1 - discount(years)) / annuity;
};

const SHOCK_DAY = 20;
const WINDOW = 100;
const calmVariance = 1;
const shockSquared = 64;
const windowVolatility = (day) => Math.sqrt(day < SHOCK_DAY || day >= SHOCK_DAY + WINDOW ? calmVariance : calmVariance + (shockSquared - calmVariance) / WINDOW);
const ewmaVolatility = (day) => Math.sqrt(day < SHOCK_DAY ? calmVariance : calmVariance + 0.06 * (shockSquared - calmVariance) * 0.94 ** (day - SHOCK_DAY));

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
  'trois-lignes': boxes({
    width: 640, height: 116,
    items: [
      box('l1', 5, 28, 185, 60, '1. Les métiers\nprennent le risque', ORANGE),
      box('l2', 227, 28, 185, 60, '2. Risques et conformité\nmesurent et contestent', BLUE),
      box('l3', 449, 28, 185, 60, "3. L'audit interne\nvérifie les deux autres", GREEN),
    ],
    arrows: [{ from: 'l1', to: 'l2' }, { from: 'l2', to: 'l3' }],
  }),
  'cascade-tranches': curves({
    width: 620, height: 220, x: [0, 40], y: [0, 108], xLabel: 'perte du panier (%)', yLabel: 'part perdue (%)',
    lines: [
      { points: line(0, 40, 160, tranche(0, 5)), color: '#c0392b', label: { x: 5.6, y: 86, text: 'equity' } },
      { points: line(0, 40, 160, tranche(5, 20)), color: '#d9822b', label: { x: 15.4, y: 50, text: 'mezzanine' } },
      { points: line(0, 40, 160, tranche(20, 100)), color: '#3f7d20', label: { x: 32, y: 26, text: 'senior' } },
    ],
    xTicks: [[5, '5'], [10, '10'], [20, '20'], [30, '30']], yTicks: [[0, '0'], [50, '50'], [100, '100']],
  }),
  'courbes-de-taux': curves({
    width: 620, height: 230, x: [0, 20], y: [2, 6], xLabel: 'échéance (années)', yLabel: 'taux (%)',
    lines: [
      { points: line(0.1, 20, 100, forwardRate), color: '#c0392b', label: { x: 5.2, y: 5.55, text: 'à terme' } },
      { points: line(0.1, 20, 100, ZERO_RATES), color: '#2f6fb0', label: { x: 5.4, y: 4.62, text: 'zéro' } },
      { points: line(0.1, 20, 100, parRate), color: '#3f7d20', dashed: true, label: { x: 13, y: 4.3, text: 'au pair' } },
    ],
    xTicks: [[5, '5'], [10, '10'], [15, '15']], yTicks: [[3, '3'], [4, '4'], [5, '5']],
  }),
  psa: curves({
    width: 620, height: 220, x: [0, 60], y: [0, 14], xLabel: 'âge du prêt (mois)', yLabel: 'CPR (%)',
    lines: [
      { points: line(0, 60, 60, prepaymentSpeed(2)), color: '#c0392b', label: { x: 48, y: 12.5, text: '200 PSA' } },
      { points: line(0, 60, 60, prepaymentSpeed(1)), color: '#2f6fb0', label: { x: 48, y: 6.5, text: '100 PSA' } },
      { points: line(0, 60, 60, prepaymentSpeed(0.5)), color: '#3f7d20', label: { x: 48, y: 3.5, text: '50 PSA' } },
    ],
    xTicks: [[10, '10'], [20, '20'], [30, '30'], [40, '40'], [50, '50']], yTicks: [[3, '3'], [6, '6'], [12, '12']],
  }),
  fantome: curves({
    width: 620, height: 220, x: [0, 150], y: [0.8, 2.4], xLabel: 'jours', yLabel: 'volatilité estimée (%)',
    lines: [
      { points: line(0, 150, 600, windowVolatility), color: '#d9822b', label: { x: 66, y: 1.36, text: 'fenêtre de 100 jours' } },
      { points: line(0, 150, 600, ewmaVolatility), color: '#2f6fb0', label: { x: 34, y: 1.75, text: 'EWMA' } },
    ],
    marks: [{ x: SHOCK_DAY, label: 'le choc' }, { x: SHOCK_DAY + WINDOW, label: 'le fantôme' }],
    xTicks: [[0, '0'], [20, '20'], [70, '70'], [120, '120']], yTicks: [[1, '1'], [1.5, '1,5'], [2, '2']],
  }),
  sourire: curves({
    width: 620, height: 220, x: [70, 130], y: [10, 36], xLabel: "prix d'exercice (en % du cours)", yLabel: 'volatilité implicite (%)',
    lines: [
      { points: line(72, 128, 60, (k) => 33 - 0.42 * (k - 72) + 0.0034 * (k - 72) ** 2), color: '#c0392b', label: { x: 78, y: 32.4, text: 'actions' } },
      { points: line(72, 128, 60, (k) => 13 + 0.0095 * (k - 100) ** 2), color: '#2f6fb0', label: { x: 118, y: 14.4, text: 'devises' } },
    ],
    xTicks: [[80, '80'], [90, '90'], [100, '100'], [110, '110'], [120, '120']], yTicks: [[15, '15'], [20, '20'], [25, '25'], [30, '30']],
  }),
  gamma: curves({
    width: 620, height: 220, x: [60, 140], y: [0, 0.062], xLabel: "prix de l'action (prix d'exercice : 100)", yLabel: 'gamma',
    lines: [
      { points: line(60, 140, 200, (s) => optionGamma(s, 1 / 12)), color: '#d9822b', label: { x: 107, y: 0.045, text: 'un mois' } },
      { points: line(60, 140, 120, (s) => optionGamma(s, 1)), color: '#2f6fb0', label: { x: 69, y: 0.014, text: 'un an' } },
    ],
    xTicks: [[80, '80'], [100, '100'], [120, '120']], yTicks: [[0.02, '0,02'], [0.04, '0,04']],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
