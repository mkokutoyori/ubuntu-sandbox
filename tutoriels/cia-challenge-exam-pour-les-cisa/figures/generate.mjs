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
  ['A', 'Professionnalisme et qualité', 20, BLUE],
  ['B', "La fonction et son plan d'audit", 15, VIOLET],
  ['C', 'Planifier une mission', 20, GREEN],
  ['D', 'Réaliser la mission', 25, ORANGE],
  ['E', 'Résultats et suivi', 20, RED],
];

const RISK_LEVELS = [
  ['modéré', 'élevé', 'critique'],
  ['faible', 'modéré', 'élevé'],
  ['faible', 'faible', 'modéré'],
];
const LEVEL_STYLE = { faible: GREEN, 'modéré': ORANGE, 'élevé': { fill: '#f9cfc4', stroke: '#c0392b' }, critique: { fill: '#eb8f80', stroke: '#8f2116' } };

const ladder = (steps, width) => boxes({
  width, height: steps.length * 58 + 6,
  items: steps.map(([text, style], index) => box(`s${index}`, 20 + index * 45, 6 + index * 58, width - 60 - (steps.length - 1) * 45, 42, text, style)),
  arrows: [],
});

const figures = {
  'poids-des-sections': boxes({
    width: 620, height: 190,
    items: WEIGHTS.flatMap(([letter, title, weight, style], index) => [
      box(`t${letter}`, 0, 6 + index * 36, 230, 28, `${letter}. ${title}`, PLAIN),
      box(`b${letter}`, 236, 6 + index * 36, weight * 14, 28, `${weight} %`, style),
    ]),
  }),
  rattachements: boxes({
    width: 620, height: 210,
    items: [
      box('conseil', 30, 10, 220, 50, "Conseil (comité d'audit)\ncharte, plan, budget, résultats, nomination", BLUE),
      box('dg', 370, 10, 220, 50, 'Directeur général\nle quotidien : locaux, congés, matériel', GREY),
      box('rai', 200, 140, 220, 50, "Responsable de l'audit interne\n", GREEN),
      box('f', 60, 88, 160, 22, 'rattachement fonctionnel', PLAIN),
      box('a', 400, 88, 170, 22, 'rattachement administratif', PLAIN),
    ],
    arrows: [
      { from: 'conseil', to: 'rai', vertical: true },
      { from: 'dg', to: 'rai', vertical: true, dashed: true },
    ],
  }),
  'trois-lignes': boxes({
    width: 640, height: 240,
    items: [
      box('gouv', 10, 10, 500, 52, 'Organe de gouvernance\nsurveille, délègue, rend des comptes aux parties prenantes', BLUE),
      box('dir', 10, 90, 320, 22, 'La direction : agir pour atteindre les objectifs, gérer les risques', PLAIN),
      box('l1', 10, 118, 155, 80, 'Première ligne\nproduits et services\ngère les risques', GREEN),
      box('l2', 175, 118, 155, 80, 'Deuxième ligne\nexpertise, soutien, suivi\nregard critique', ORANGE),
      box('l3', 355, 118, 155, 80, 'Troisième ligne\naudit interne\nassurance indépendante', VIOLET),
      box('ext', 530, 10, 100, 188, 'Prestataires\nexternes\nd’assurance', GREY),
      box('n', 10, 208, 500, 22, 'Alignement, communication, coordination, collaboration', PLAIN),
    ],
    arrows: [
      { from: 'gouv', to: 'dir', vertical: true },
      { from: 'l3', to: 'gouv', vertical: true, dashed: true },
    ].slice(0, 1),
  }),
  'programme-qualite': boxes({
    width: 640, height: 215,
    items: [
      box('q', 150, 8, 340, 42, "Programme d'assurance et d'amélioration qualité\ntoute la fonction, sous la responsabilité de son responsable", BLUE),
      box('i', 60, 84, 230, 34, 'Évaluations internes', GREEN),
      box('e', 390, 84, 210, 34, 'Évaluation externe', ORANGE),
      box('c', 10, 152, 160, 54, 'Surveillance continue\nà chaque mission', GREEN),
      box('p', 180, 152, 180, 54, 'Auto-évaluation périodique\nla fonction face aux Normes', GREEN),
      box('x', 390, 152, 210, 54, 'Au moins tous les 5 ans\ncomplète, ou auto-évaluation validée', ORANGE),
    ],
    arrows: [
      { from: 'q', to: 'i', vertical: true }, { from: 'q', to: 'e', vertical: true },
      { from: 'i', to: 'c', vertical: true }, { from: 'i', to: 'p', vertical: true }, { from: 'e', to: 'x', vertical: true },
    ],
  }),
  'matrice-des-risques': boxes({
    width: 520, height: 230,
    items: [
      ...RISK_LEVELS.flatMap((row, y) => row.map((level, x) => box(`c${y}${x}`, 140 + x * 120, 8 + y * 56, 112, 48, level, LEVEL_STYLE[level]))),
      ...['Probable', 'Possible', 'Rare'].map((text, y) => box(`p${y}`, 20, 8 + y * 56, 110, 48, text, PLAIN)),
      ...['Impact faible', 'Impact moyen', 'Impact fort'].map((text, x) => box(`i${x}`, 140 + x * 120, 182, 112, 30, text, PLAIN)),
    ],
  }),
  'du-risque-brut-au-risque-residuel': boxes({
    width: 640, height: 100,
    items: [
      box('b', 5, 20, 150, 56, 'Risque inhérent\nsans aucune action', RED),
      box('c', 235, 20, 160, 56, 'Actions de la direction\ncontrôles, assurance…', GREY),
      box('r', 475, 20, 160, 56, 'Risque résiduel\nce qui reste', ORANGE),
    ],
    arrows: [{ from: 'b', to: 'c', label: 'réduit par' }, { from: 'c', to: 'r', label: 'donne' }],
  }),
  'de-la-strategie-au-plan': ladder([
    ["Stratégie et objectifs de l'organisation", GREY],
    ["Stratégie de l'audit interne : vision, objectifs, initiatives", BLUE],
    ["Plan d'audit : les missions de l'année", GREEN],
    ['Ressources : budget, personnes, outils', ORANGE],
  ], 640),
  'plan-fonde-sur-les-risques': boxes({
    width: 640, height: 90,
    items: [
      box('u', 5, 15, 135, 60, "Univers d'audit\ntout l'auditable", GREY),
      box('e', 172, 15, 135, 60, 'Évaluation\nau moins annuelle', ORANGE),
      box('p', 339, 15, 135, 60, 'Plan et ressources\nproposés', GREEN),
      box('a', 506, 15, 128, 60, 'Conseil\napprouve', BLUE),
    ],
    arrows: [{ from: 'u', to: 'e' }, { from: 'e', to: 'p' }, { from: 'p', to: 'a' }],
  }),
  'planifier-une-mission': boxes({
    width: 640, height: 180,
    items: [
      box('c', 5, 10, 140, 58, "Comprendre\nl'activité", GREY),
      box('r', 170, 10, 140, 58, 'Évaluer les risques\ny compris la fraude', ORANGE),
      box('o', 335, 10, 140, 58, 'Objectifs\net périmètre', GREEN),
      box('k', 500, 10, 135, 58, "Critères\nd'évaluation", GREEN),
      box('m', 500, 112, 135, 58, 'Ressources\ntemps, personnes, outils', BLUE),
      box('w', 335, 112, 140, 58, 'Programme de travail\nqui fait quoi, comment', VIOLET),
      box('v', 170, 112, 140, 58, "Approbation\nresponsable de l'audit", RED),
    ],
    arrows: [
      { from: 'c', to: 'r' }, { from: 'r', to: 'o' }, { from: 'o', to: 'k' }, { from: 'k', to: 'm', vertical: true },
      { from: 'm', to: 'w', leftward: true }, { from: 'w', to: 'v', leftward: true },
    ],
  }),
  'triangle-de-la-fraude': boxes({
    width: 560, height: 180,
    items: [
      box('p', 190, 8, 180, 50, 'Pression\nune dette, un objectif intenable', RED),
      box('o', 10, 120, 200, 50, 'Occasion\nun contrôle absent ou contourné', ORANGE),
      box('r', 350, 120, 200, 50, 'Rationalisation\n« je rembourserai »', VIOLET),
      box('f', 230, 78, 100, 26, 'Fraude', PLAIN),
    ],
  }),
  'fiabilite-des-preuves': ladder([
    ["Obtenue directement par l'auditeur, ou d'une source indépendante", GREEN],
    ['Écrite, produite par un système bien contrôlé', BLUE],
    ['Écrite, produite par un système mal contrôlé', ORANGE],
    ['Orale, non corroborée', RED],
  ], 640),
  'anatomie-d-un-constat': boxes({
    width: 640, height: 175,
    items: [
      box('k', 5, 8, 150, 60, 'Critère\nce qui devrait être', BLUE),
      box('c', 5, 104, 150, 60, 'Condition\nce qui est', ORANGE),
      box('g', 205, 56, 110, 56, 'Écart\nle constat', RED),
      box('w', 365, 8, 130, 60, 'Cause racine\npourquoi ?', VIOLET),
      box('i', 365, 104, 130, 60, 'Effet\net alors ?', VIOLET),
      box('a', 535, 56, 100, 56, 'Action\nqui, quand', GREEN),
    ],
    arrows: [{ from: 'k', to: 'g' }, { from: 'c', to: 'g' }, { from: 'g', to: 'w' }, { from: 'g', to: 'i' }, { from: 'w', to: 'a' }, { from: 'i', to: 'a' }],
  }),
  'escalade-du-risque': ladder([
    ["1. Comprendre la position de la direction de l'activité", GREY],
    ["2. Le responsable de l'audit juge le risque inacceptable", ORANGE],
    ['3. Il en discute avec la direction générale', BLUE],
    ['4. Pas de solution ? Il porte le sujet au Conseil, qui décide', RED],
  ], 640),
  'escalade-du-suivi': ladder([
    ['1. Échéance dépassée : obtenir une explication, la documenter', GREY],
    ["2. En discuter avec le responsable de l'audit interne", BLUE],
    ['3. Inaction = risque accepté au-delà de la tolérance ?', ORANGE],
    ['4. Direction générale', VIOLET],
    ['5. Conseil, si rien ne change', RED],
  ], 640),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
