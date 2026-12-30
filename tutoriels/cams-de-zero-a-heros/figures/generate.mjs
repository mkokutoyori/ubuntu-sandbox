import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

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
  ['A', 'Risques et méthodes', 30, 36, RED],
  ['B', 'Cadre mondial, gouvernance', 20, 24, BLUE],
  ['C', 'Programme de conformité', 30, 36, GREEN],
  ['D', 'Outils et technologies', 20, 24, VIOLET],
];

const figures = {
  'poids-des-domaines': boxes({
    width: 620, height: 154,
    items: WEIGHTS.flatMap(([letter, title, weight, questions, style], index) => [
      box(`t${letter}`, 0, 6 + index * 36, 220, 28, `${letter}. ${title}`, PLAIN),
      box(`b${letter}`, 226, 6 + index * 36, weight * 12, 28, `${weight} %, environ ${questions} questions`, style),
    ]),
  }),
  'trois-etapes': boxes({
    width: 660, height: 90,
    items: [
      box('p', 10, 15, 180, 60, 'Placement\nles billets entrent\ndans le système', RED),
      box('e', 240, 15, 180, 60, 'Empilement\non multiplie les opérations\npour perdre la trace', ORANGE),
      box('i', 470, 15, 180, 60, "Intégration\nl'argent revient\navec une explication", GREEN),
    ],
    arrows: [{ from: 'p', to: 'e' }, { from: 'e', to: 'i' }],
  }),
  correspondance: boxes({
    width: 690, height: 90,
    items: [
      box('c', 10, 15, 130, 60, 'Un client\ninconnu', GREY),
      box('n', 190, 15, 140, 60, 'Petite banque\ncachée derrière', GREY),
      box('r', 380, 15, 130, 60, 'Banque cliente\nrespondent', BLUE),
      box('b', 560, 15, 120, 60, 'Correspondante\nà New York', GREEN),
    ],
    arrows: [{ from: 'c', to: 'n', dashed: true }, { from: 'n', to: 'r', dashed: true }, { from: 'r', to: 'b' }],
  }),
  'beneficiaire-effectif': boxes({
    width: 560, height: 262,
    items: [
      box('h', 170, 8, 220, 48, 'Une personne physique\nle bénéficiaire effectif', GREEN),
      box('f', 170, 86, 220, 40, 'Une fondation', GREY),
      box('c', 170, 152, 220, 40, "Coral Holdings\nsociété écran", ORANGE),
      box('n', 170, 218, 220, 40, 'Nacre Import\nle client', BLUE),
      box('q', 410, 86, 140, 40, "On ne s'arrête pas ici", PLAIN),
    ],
    arrows: [
      { from: 'h', to: 'f', vertical: true, dashed: true },
      { from: 'f', to: 'c', vertical: true },
      { from: 'c', to: 'n', vertical: true },
    ],
  }),
  risque: boxes({
    width: 660, height: 160,
    items: [
      box('i1', 10, 10, 170, 56, "Risque inhérent\nla cave près de l'eau", RED),
      box('k1', 245, 10, 170, 56, 'Contrôles\npompe, porte étanche', BLUE),
      box('r1', 480, 10, 170, 56, 'Risque résiduel\nla pompe en panne', ORANGE),
      box('i2', 10, 92, 170, 56, 'Risque inhérent\nvirements vers un pays opaque', RED),
      box('k2', 245, 92, 170, 56, 'Contrôles\nvigilance, surveillance', BLUE),
      box('r2', 480, 92, 170, 56, 'Risque résiduel\nà comparer à l\u2019appétit', ORANGE),
    ],
    arrows: [{ from: 'i1', to: 'k1' }, { from: 'k1', to: 'r1' }, { from: 'i2', to: 'k2' }, { from: 'k2', to: 'r2' }],
  }),
  'chaine-nacre': boxes({
    width: 660, height: 236,
    items: [
      box('l', 10, 8, 150, 42, 'Lena Voss', GREEN),
      box('k', 255, 8, 150, 42, 'Karim Doss', GREEN),
      box('p', 500, 8, 150, 42, 'Paul Aster', GREEN),
      box('c', 130, 100, 160, 42, 'Coral Holdings', ORANGE),
      box('b', 370, 100, 160, 42, 'Brisants', ORANGE),
      box('n', 250, 190, 160, 42, 'Nacre Import', BLUE),
      box('w1', 122, 65, 46, 20, '50 %', PLAIN),
      box('w2', 247, 65, 46, 20, '50 %', PLAIN),
      box('w3', 367, 65, 46, 20, '70 %', PLAIN),
      box('w4', 490, 65, 46, 20, '30 %', PLAIN),
      box('w5', 247, 156, 46, 20, '60 %', PLAIN),
      box('w6', 367, 156, 46, 20, '40 %', PLAIN),
    ],
    arrows: [
      { from: 'l', to: 'c', vertical: true },
      { from: 'k', to: 'c', vertical: true },
      { from: 'k', to: 'b', vertical: true },
      { from: 'p', to: 'b', vertical: true },
      { from: 'c', to: 'n', vertical: true },
      { from: 'b', to: 'n', vertical: true },
    ],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
