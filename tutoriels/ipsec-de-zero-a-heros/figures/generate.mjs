import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology, boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const PAPER = { fill: '#ffffff', stroke: '#8a9aa6' };
const CLEAR = { fill: '#fff1e0', stroke: '#d9822b' };
const SEALED = { fill: '#e8f1fb', stroke: '#2f6fb0' };
const SECRET = { fill: '#fdecea', stroke: '#c0392b' };
const SAFE = { fill: '#eef7e8', stroke: '#3f7d20' };
const MUTED = { fill: '#f2f5f9', stroke: '#a9bad0' };

const row = (y, h, x, segments) => {
  let at = x;
  return segments.map(([id, w, text, style]) => {
    const item = { id, x: at, y, w, h, text, ...style };
    at += w;
    return item;
  });
};
const bar = (id, x, y, w, text, style) => ({ id, x, y, w, h: 16, text, ...style });
const caption = (id, x, y, w, text) => ({ id, x, y, w, h: 18, text, fill: '#ffffff', stroke: '#ffffff' });

const figures = {
  moulins: topology({
    width: 640, height: 545,
    zones: [
      { x: 5, y: 5, w: 630, h: 245, label: '', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 5, y: 280, w: 160, h: 180, label: 'Tréval (le siège)' },
      { x: 171, y: 280, w: 95, h: 180, label: 'Ancelin' },
      { x: 272, y: 280, w: 95, h: 180, label: 'Brézac' },
      { x: 373, y: 280, w: 95, h: 180, label: 'Kermaric' },
      { x: 474, y: 280, w: 161, h: 260, label: "L'hôtel", fill: '#fff1e0', stroke: '#e0a96b' },
    ],
    nodes: [
      { id: 'Internet', kind: 'cloud', x: 545, y: 20, sub: 'les opérateurs' },
      { id: 'SRV-EXTRANET', kind: 'server', x: 40, y: 20, sub: '203.0.113.22' },
      { id: 'R-OUEST', kind: 'router', x: 40, y: 130, sub: 'opérateur' },
      { id: 'COEUR', kind: 'switch', x: 180, y: 85, sub: 'concentrateur' },
      { id: 'ECOUTE', kind: 'pc', x: 282, y: 15, sub: '198.18.0.9' },
      { id: 'R-EST', kind: 'router', x: 282, y: 160, sub: 'opérateur' },
      { id: 'R-NORD', kind: 'router', x: 440, y: 110, sub: 'opérateur' },
      { id: 'FGT-TREVAL', kind: 'firewall', x: 48, y: 305, sub: '203.0.113.2' },
      { id: 'PC-DIRECTION', kind: 'pc', x: 11, y: 385, sub: '10.10.0.10' },
      { id: 'SRV-ERP', kind: 'server', x: 88, y: 385, sub: '10.10.0.20' },
      { id: 'R-ANCELIN', kind: 'router', x: 181, y: 305, sub: '203.0.113.14' },
      { id: 'PC-ANCELIN', kind: 'pc', x: 181, y: 385, sub: '10.30.0.10' },
      { id: 'GW-BREZAC', kind: 'server', x: 282, y: 305, sub: '203.0.113.18' },
      { id: 'SRV-LABO', kind: 'server', x: 282, y: 385, sub: '10.40.0.10' },
      { id: 'R-KERMARIC', kind: 'router', x: 383, y: 305, sub: '203.0.113.10' },
      { id: 'PC-KERMARIC', kind: 'pc', x: 383, y: 385, sub: '10.20.0.10' },
      { id: 'BOX-HOTEL', kind: 'router', x: 518, y: 305, sub: '203.0.113.6' },
      { id: 'SW-HOTEL', kind: 'switch', x: 518, y: 385 },
      { id: 'NOMADE-WIN', kind: 'pc', x: 478, y: 465, sub: 'Solène, .20' },
      { id: 'NOMADE-LNX', kind: 'pc', x: 558, y: 465, sub: 'Yannick, .21' },
    ],
    links: [
      ['R-OUEST', 'SRV-EXTRANET'], ['R-OUEST', 'COEUR'], ['COEUR', 'ECOUTE'], ['COEUR', 'R-NORD'], ['COEUR', 'R-EST'],
      ['R-OUEST', 'FGT-TREVAL'], ['FGT-TREVAL', 'PC-DIRECTION'], ['FGT-TREVAL', 'SRV-ERP'],
      ['R-EST', 'R-ANCELIN'], ['R-ANCELIN', 'PC-ANCELIN'], ['R-EST', 'GW-BREZAC'], ['GW-BREZAC', 'SRV-LABO'],
      ['R-NORD', 'R-KERMARIC'], ['R-KERMARIC', 'PC-KERMARIC'],
      ['R-NORD', 'BOX-HOTEL'], ['BOX-HOTEL', 'SW-HOTEL'], ['SW-HOTEL', 'NOMADE-WIN'], ['SW-HOTEL', 'NOMADE-LNX'],
    ].map(([from, to]) => ({ from, to })),
  }),

  'chiffrement-symetrique': boxes({
    width: 640, height: 150,
    items: [
      { id: 'clair', x: 5, y: 80, w: 100, h: 50, text: 'La recette\nen clair', ...CLEAR },
      { id: 'fermer', x: 140, y: 80, w: 90, h: 50, text: 'AES\nchiffrer', ...SAFE },
      { id: 'chiffre', x: 265, y: 80, w: 110, h: 50, text: 'fd7c 85ac…\ndu charabia', ...SEALED },
      { id: 'ouvrir', x: 410, y: 80, w: 90, h: 50, text: 'AES\ndéchiffrer', ...SAFE },
      { id: 'relu', x: 535, y: 80, w: 100, h: 50, text: 'La recette\nen clair', ...CLEAR },
      { id: 'cle1', x: 140, y: 10, w: 90, h: 34, text: 'la clé\n+ un IV', ...SECRET },
      { id: 'cle2', x: 410, y: 10, w: 90, h: 34, text: 'la MÊME clé\n+ le même IV', ...SECRET },
    ],
    arrows: [
      { from: 'clair', to: 'fermer' }, { from: 'fermer', to: 'chiffre' }, { from: 'chiffre', to: 'ouvrir' }, { from: 'ouvrir', to: 'relu' },
      { from: 'cle1', to: 'fermer', vertical: true }, { from: 'cle2', to: 'ouvrir', vertical: true },
    ],
  }),

  hmac: boxes({
    width: 640, height: 220,
    items: [
      { id: 'message', x: 5, y: 60, w: 110, h: 50, text: 'Le message', ...CLEAR },
      { id: 'calcul1', x: 155, y: 60, w: 100, h: 50, text: 'HMAC\nSHA-256', ...SAFE },
      { id: 'cle1', x: 155, y: 5, w: 100, h: 28, text: "clé d'intégrité", ...SECRET },
      { id: 'sceau', x: 295, y: 60, w: 100, h: 50, text: 'Le sceau\n32 octets', ...SEALED },
      { id: 'recu', x: 5, y: 160, w: 110, h: 50, text: 'Le message reçu', ...CLEAR },
      { id: 'calcul2', x: 155, y: 160, w: 100, h: 50, text: 'HMAC\nSHA-256, même clé', ...SAFE },
      { id: 'sceau2', x: 295, y: 160, w: 100, h: 50, text: 'Le sceau\nrecalculé', ...SEALED },
      { id: 'compare', x: 455, y: 110, w: 170, h: 50, text: 'Identiques ?\noui : on ouvre ; non : poubelle', ...PAPER },
    ],
    arrows: [
      { from: 'message', to: 'calcul1' }, { from: 'cle1', to: 'calcul1', vertical: true }, { from: 'calcul1', to: 'sceau' },
      { from: 'recu', to: 'calcul2' }, { from: 'calcul2', to: 'sceau2' },
      { from: 'sceau', to: 'compare' }, { from: 'sceau2', to: 'compare' },
    ],
  }),

  'diffie-hellman': boxes({
    width: 640, height: 300,
    items: [
      { id: 'commun', x: 220, y: 5, w: 200, h: 36, text: 'Pot commun, public\njaune (g = 5, p = 23)', fill: '#fff7cc', stroke: '#c9a800' },
      { id: 'ya', x: 20, y: 65, w: 180, h: 44, text: 'Yannick garde son rouge\nsecret : a = 6', ...SECRET },
      { id: 'ba', x: 440, y: 65, w: 180, h: 44, text: 'Brézac garde son bleu\nsecret : b = 15', fill: '#dfe9fb', stroke: '#2f55b0' },
      { id: 'yb', x: 20, y: 140, w: 180, h: 44, text: 'Orange (jaune + rouge)\nA = 5^6 mod 23 = 8', fill: '#ffe2c4', stroke: '#d9822b' },
      { id: 'bb', x: 440, y: 140, w: 180, h: 44, text: 'Vert (jaune + bleu)\nB = 5^15 mod 23 = 19', fill: '#e0f2d4', stroke: '#3f7d20' },
      { id: 'espion', x: 245, y: 200, w: 150, h: 40, text: "L'espion voit 5, 23, 8, 19\net reste devant ses pots", ...MUTED },
      { id: 'yc', x: 20, y: 245, w: 180, h: 48, text: 'Marron (vert + rouge)\n19^6 mod 23 = 2', fill: '#e8d9cc', stroke: '#7a5230' },
      { id: 'bc', x: 440, y: 245, w: 180, h: 48, text: 'Le même marron\n(orange + bleu) 8^15 mod 23 = 2', fill: '#e8d9cc', stroke: '#7a5230' },
    ],
    arrows: [
      { from: 'ya', to: 'yb', vertical: true }, { from: 'ba', to: 'bb', vertical: true },
      { from: 'yb', to: 'bb', label: 'en public : 8 à droite, 19 à gauche' },
      { from: 'bb', to: 'yb', leftward: true },
      { from: 'yb', to: 'yc', vertical: true }, { from: 'bb', to: 'bc', vertical: true },
    ],
  }),

  'homme-du-milieu': boxes({
    width: 640, height: 130,
    items: [
      { id: 'yannick', x: 5, y: 40, w: 130, h: 54, text: 'Yannick\ncroit parler à Brézac', ...SAFE },
      { id: 'espion', x: 245, y: 40, w: 150, h: 54, text: 'ECOUTE\ndéchiffre, lit, modifie,\nchiffre à nouveau', ...SECRET },
      { id: 'brezac', x: 505, y: 40, w: 130, h: 54, text: 'Brézac\ncroit parler à Yannick', ...SAFE },
      caption('s1', 140, 8, 100, 'secret n° 1'),
      caption('s2', 400, 8, 100, 'secret n° 2'),
    ],
    arrows: [
      { from: 'yannick', to: 'espion', label: '40 tonnes' }, { from: 'espion', to: 'brezac', label: '400 tonnes' },
    ],
  }),

  'modes-esp': boxes({
    width: 640, height: 300,
    items: [
      caption('t0', 5, 0, 200, "Le paquet d'origine"),
      ...row(20, 34, 150, [['o1', 80, 'En-tête IP', PAPER], ['o2', 60, 'TCP', CLEAR], ['o3', 110, 'Données', CLEAR]]),
      caption('t1', 5, 78, 200, 'ESP, mode transport'),
      ...row(98, 34, 80, [['a1', 80, 'En-tête IP', PAPER], ['a2', 80, 'ESP\nSPI, n°', MUTED], ['a3', 60, 'TCP', SEALED], ['a4', 110, 'Données', SEALED], ['a5', 80, 'Remorque', SEALED], ['a6', 60, 'Sceau', SAFE]]),
      bar('b1', 240, 134, 250, 'chiffré', SEALED),
      bar('b2', 160, 152, 330, 'protégé par le sceau', SAFE),
      caption('t2', 5, 188, 200, 'ESP, mode tunnel'),
      ...row(208, 34, 0, [['c1', 125, 'NOUVEL en-tête IP\npasserelle → passerelle', PAPER], ['c2', 80, 'ESP\nSPI, n°', MUTED], ['c3', 80, 'En-tête IP', SEALED], ['c4', 60, 'TCP', SEALED], ['c5', 110, 'Données', SEALED], ['c6', 80, 'Remorque', SEALED], ['c7', 60, 'Sceau', SAFE]]).map((item) => ({ ...item, x: item.x + 5 })),
      bar('d1', 210, 244, 330, 'chiffré : même les adresses intérieures', SEALED),
      bar('d2', 130, 262, 410, 'protégé par le sceau', SAFE),
    ],
  }),

  'modes-ah': boxes({
    width: 640, height: 200,
    items: [
      caption('t1', 5, 0, 200, 'AH, mode transport'),
      ...row(20, 34, 80, [['a1', 90, 'En-tête IP', PAPER], ['a2', 110, 'AH\nSPI, n°, sceau', SAFE], ['a3', 70, 'TCP', CLEAR], ['a4', 130, 'Données', CLEAR]]),
      bar('b1', 80, 56, 400, 'protégé par le sceau, adresses IP comprises ; rien de chiffré', SAFE),
      caption('t2', 5, 100, 200, 'AH, mode tunnel'),
      ...row(120, 34, 40, [['c1', 120, 'NOUVEL en-tête IP', PAPER], ['c2', 110, 'AH\nSPI, n°, sceau', SAFE], ['c3', 90, 'En-tête IP', CLEAR], ['c4', 70, 'TCP', CLEAR], ['c5', 130, 'Données', CLEAR]]),
      bar('d1', 40, 156, 520, 'protégé par le sceau, adresses IP comprises ; rien de chiffré', SAFE),
    ],
  }),

  'paquet-esp': boxes({
    width: 640, height: 120,
    items: [
      ...row(20, 50, 5, [
        ['spi', 75, 'SPI\n4 octets', MUTED], ['seq', 85, 'Numéro\n4 octets', MUTED], ['iv', 85, 'IV\n16 octets', PAPER],
        ['msg', 105, 'Le contenu\n16 octets', SEALED], ['pad', 95, 'Bourrage\n14 octets', SEALED], ['trail', 85, 'Long., type\n2 octets', SEALED], ['icv', 95, 'Sceau (ICV)\n16 octets', SAFE],
      ]),
      bar('chiffre', 250, 74, 285, 'chiffré', SEALED),
      bar('scelle', 5, 94, 530, 'protégé par le sceau', SAFE),
    ],
  }),

  'paire-de-sa': boxes({
    width: 640, height: 170,
    items: [
      { id: 'kermaric', x: 5, y: 15, w: 130, h: 140, text: 'R-KERMARIC\n203.0.113.10', ...MUTED },
      { id: 'brezac', x: 505, y: 15, w: 130, h: 140, text: 'GW-BREZAC\n203.0.113.18', ...MUTED },
      { id: 'aller', x: 200, y: 25, w: 240, h: 46, text: 'SA aller : SPI 0xc0ffee01\nclés n° 1 (chiffrement, intégrité)', ...SEALED },
      { id: 'retour', x: 200, y: 98, w: 240, h: 46, text: 'SA retour : SPI 0x7a11e5e1\nclés n° 2 (chiffrement, intégrité)', ...SAFE },
      { id: 'k1', x: 135, y: 38, w: 0, h: 20, text: '', ...MUTED }, { id: 'b1', x: 505, y: 38, w: 0, h: 20, text: '', ...MUTED },
      { id: 'k2', x: 135, y: 111, w: 0, h: 20, text: '', ...MUTED }, { id: 'b2', x: 505, y: 111, w: 0, h: 20, text: '', ...MUTED },
    ],
    arrows: [
      { from: 'k1', to: 'aller' }, { from: 'aller', to: 'b1' },
      { from: 'b2', to: 'retour', leftward: true }, { from: 'retour', to: 'k2', leftward: true },
    ],
  }),

  'spd-et-sad': boxes({
    width: 640, height: 220,
    items: [
      { id: 'paquet', x: 5, y: 85, w: 100, h: 46, text: 'Un paquet sort\nde la, vers là', ...CLEAR },
      { id: 'spd', x: 140, y: 85, w: 130, h: 46, text: 'SPD : le règlement\nque faire de lui ?', ...MUTED },
      { id: 'protect', x: 320, y: 85, w: 90, h: 46, text: 'PROTECT\nà protéger', ...SAFE },
      { id: 'bypass', x: 320, y: 10, w: 90, h: 46, text: 'BYPASS\nlaisser passer', ...PAPER },
      { id: 'discard', x: 320, y: 160, w: 90, h: 46, text: 'DISCARD\njeter', ...SECRET },
      { id: 'sad', x: 450, y: 85, w: 95, h: 46, text: 'SAD : les clés\nSPI, algorithmes', ...MUTED },
      { id: 'esp', x: 580, y: 85, w: 55, h: 46, text: 'ESP\npart', ...SEALED },
      { id: 'ike', x: 445, y: 160, w: 105, h: 46, text: 'IKE\nnégocie une SA', ...CLEAR },
    ],
    arrows: [
      { from: 'paquet', to: 'spd' }, { from: 'spd', to: 'protect' }, { from: 'spd', to: 'bypass' }, { from: 'spd', to: 'discard' },
      { from: 'protect', to: 'sad' }, { from: 'sad', to: 'esp' }, { from: 'sad', to: 'ike', vertical: true, dashed: true, label: 'pas de SA ?' },
    ],
  }),

  'phases-ike': boxes({
    width: 640, height: 290,
    items: [
      { id: 'a', x: 5, y: 5, w: 110, h: 280, text: 'R-KERMARIC', ...MUTED },
      { id: 'b', x: 525, y: 5, w: 110, h: 280, text: 'GW-BREZAC', ...MUTED },
      { id: 'p1a', x: 150, y: 10, w: 340, h: 36, text: '1. Quels algorithmes ? Voici ma moitié Diffie-Hellman\nen clair, port UDP 500', ...CLEAR },
      { id: 'p1b', x: 150, y: 58, w: 340, h: 36, text: '2. Qui es-tu ? Prouve-le\nchiffré avec la clé qui vient de naître', ...SEALED },
      { id: 'sa1', x: 180, y: 106, w: 280, h: 36, text: 'Phase 1 : la SA IKE\nle bureau des négociateurs', ...SAFE },
      { id: 'p2', x: 150, y: 164, w: 340, h: 36, text: '3. Quel trafic protéger ? Avec quelles clés ?\nchiffré dans la SA IKE', ...SEALED },
      { id: 'sa2', x: 180, y: 212, w: 280, h: 36, text: 'Phase 2 : la paire de SA ESP\nle tunnel des données', ...SAFE },
      { id: 'data', x: 150, y: 258, w: 340, h: 26, text: 'La farine voyage : ESP, protocole 50', ...PAPER },
    ],
    arrows: [
      { from: 'p1a', to: 'p1b', vertical: true }, { from: 'p1b', to: 'sa1', vertical: true }, { from: 'sa1', to: 'p2', vertical: true }, { from: 'p2', to: 'sa2', vertical: true },
    ],
  }),

  'ikev1-ikev2': boxes({
    width: 640, height: 290,
    items: [
      caption('v1', 10, 4, 300, 'IKEv1, mode principal : neuf messages'),
      bar('v1a', 10, 30, 300, '1 et 2 : quels algorithmes ?', { ...CLEAR, h: 34 }),
      bar('v1b', 10, 80, 300, '3 et 4 : Diffie-Hellman', { ...CLEAR, h: 34 }),
      bar('v1c', 10, 130, 300, '5 et 6 : qui es-tu ? Prouve-le', { ...SEALED, h: 34 }),
      bar('v1d', 10, 180, 300, '7, 8 et 9 : quoi protéger ? (mode rapide)', { ...SEALED, h: 34 }),
      bar('v1e', 10, 240, 300, 'Le premier paquet ESP', { ...SAFE, h: 34 }),
      caption('v2', 330, 4, 300, 'IKEv2 : quatre messages'),
      bar('v2a', 330, 30, 300, '1 et 2 : IKE_SA_INIT\nalgorithmes et Diffie-Hellman', { ...CLEAR, h: 84 }),
      bar('v2b', 330, 130, 300, '3 et 4 : IKE_AUTH\nidentités, preuves et premier tunnel', { ...SEALED, h: 84 }),
      bar('v2c', 330, 240, 300, 'Le premier paquet ESP', { ...SAFE, h: 34 }),
    ],
    arrows: [
      { from: 'v1a', to: 'v1b', vertical: true }, { from: 'v1b', to: 'v1c', vertical: true }, { from: 'v1c', to: 'v1d', vertical: true }, { from: 'v1d', to: 'v1e', vertical: true },
      { from: 'v2a', to: 'v2b', vertical: true }, { from: 'v2b', to: 'v2c', vertical: true },
    ],
  }),

  'politique-ou-route': boxes({
    width: 640, height: 250,
    items: [
      caption('pol', 10, 4, 620, 'Par politique : une liste, à la porte de sortie (Cisco, Huawei)'),
      { id: 'p1', x: 10, y: 36, w: 130, h: 56, text: 'Paquet vers\n10.30.0.10', ...PAPER },
      { id: 'p2', x: 180, y: 36, w: 130, h: 56, text: 'Route\npar défaut', ...MUTED },
      { id: 'p3', x: 350, y: 36, w: 130, h: 56, text: 'La crypto ACL\nle reconnaît', ...CLEAR },
      { id: 'p4', x: 520, y: 36, w: 110, h: 56, text: 'ESP', ...SEALED },
      caption('rou', 10, 130, 620, 'Par route : le tunnel est une interface (FortiGate)'),
      { id: 'r1', x: 10, y: 162, w: 130, h: 56, text: 'Paquet vers\n10.30.0.10', ...PAPER },
      { id: 'r2', x: 180, y: 162, w: 130, h: 56, text: 'Route vers\nVPN-ANCELIN', ...CLEAR },
      { id: 'r3', x: 350, y: 162, w: 130, h: 56, text: 'La politique\nautorise', ...MUTED },
      { id: 'r4', x: 520, y: 162, w: 110, h: 56, text: 'ESP', ...SEALED },
    ],
    arrows: [
      { from: 'p1', to: 'p2' }, { from: 'p2', to: 'p3' }, { from: 'p3', to: 'p4' },
      { from: 'r1', to: 'r2' }, { from: 'r2', to: 'r3' }, { from: 'r3', to: 'r4' },
    ],
  }),

  'taille-esp': boxes({
    width: 640, height: 130,
    items: [
      caption('avant', 5, 4, 300, 'Le ping, à la sortie du poste : 84 octets'),
      { id: 'nu', x: 185, y: 28, w: 230, h: 34, text: 'Le paquet d’origine : 84', ...CLEAR },
      ...row(82, 40, 5, [
        ['ip', 60, 'IP\n20', PAPER], ['esp', 50, 'ESP\n8', MUTED], ['iv', 70, 'Vecteur\n16', MUTED],
        ['corps', 230, 'Le paquet d’origine, chiffré\n84', SEALED],
        ['pad', 100, 'Remplissage\n10 + 2', SEALED], ['icv', 65, 'Sceau\n16', SAFE], ['tot', 55, '= 156', SECRET],
      ]),
    ],
    arrows: [],
  }),

  'trou-noir-mtu': boxes({
    width: 640, height: 200,
    items: [
      { id: 'srv', x: 5, y: 60, w: 110, h: 70, text: 'SRV-ERP\nle catalogue', ...PAPER },
      { id: 'fgt', x: 285, y: 60, w: 120, h: 70, text: 'FGT-TREVAL\nmaximum 1 446', ...SAFE },
      { id: 'pc', x: 525, y: 60, w: 110, h: 70, text: 'PC-KERMARIC\nattend…', ...PAPER },
      { id: 'gros', x: 140, y: 20, w: 125, h: 34, text: '1 500 octets, DF', ...CLEAR },
      { id: 'icmp', x: 140, y: 140, w: 125, h: 44, text: 'ICMP « 1 446 ! »\njeté par le filtre', ...SECRET },
    ],
    arrows: [
      { from: 'srv', to: 'fgt' }, { from: 'fgt', to: 'pc', dashed: true, label: 'rien' }, { from: 'fgt', to: 'icmp', dashed: true },
    ],
  }),
  'arbre-depannage': boxes({
    width: 640, height: 400,
    items: [
      ...[
        ['q1', '1. Les passerelles\nse joignent ?', 'Opérateur, câble, adresse,\nroute par défaut'],
        ['q2', '2. Quelqu’un demande\nle tunnel ?', 'Avant IKE : route, liste d’accès,\nNAT, carte non posée'],
        ['q3', '3. La phase 1\nest debout ?', 'UDP 500 filtré, version, algorithmes,\nclé, identité'],
        ['q4', '4. La phase 2, pour\nce réseau, est debout ?', 'Réseaux en miroir, algorithmes\nESP, PFS'],
        ['q5', '5. Les compteurs montent\ndans les deux sens ?', 'ESP filtré, route de retour,\npolitique, relais IP'],
      ].flatMap(([id, question, cause], index) => [
        { id, x: 40, y: 5 + index * 68, w: 220, h: 44, text: question, ...SEALED },
        { id: `${id}n`, x: 380, y: 5 + index * 68, w: 250, h: 44, text: cause, ...SECRET },
      ]),
      { id: 'fin', x: 40, y: 350, w: 220, h: 44, text: 'Le tunnel va bien :\nposte, serveur, taille des paquets', ...SAFE },
    ],
    arrows: [
      ...['q1', 'q2', 'q3', 'q4', 'q5'].map((id) => ({ from: id, to: `${id}n`, label: 'non' })),
      ...[['q1', 'q2'], ['q2', 'q3'], ['q3', 'q4'], ['q4', 'q5'], ['q5', 'fin']].map(([from, to]) => ({ from, to, vertical: true, label: 'oui' })),
    ],
  }),
  'dix-etapes': boxes({
    width: 640, height: 210,
    items: [
      { id: 'a', x: 5, y: 65, w: 90, h: 80, text: 'Le poste\nqui appelle', ...PAPER },
      { id: 'g1', x: 140, y: 40, w: 110, h: 44, text: 'Ma passerelle\nsortie : +1', ...SEALED },
      { id: 'g2', x: 390, y: 40, w: 110, h: 44, text: 'Sa passerelle\nentrée : +1', ...SEALED },
      { id: 'b', x: 545, y: 65, w: 90, h: 80, text: 'Le serveur\nqui répond', ...PAPER },
      { id: 'g3', x: 390, y: 126, w: 110, h: 44, text: 'Sa passerelle\nsortie : +1', ...SEALED },
      { id: 'g4', x: 140, y: 126, w: 110, h: 44, text: 'Ma passerelle\nentrée : +1', ...SEALED },
      caption('aller', 180, 10, 280, "L'aller : route, liste, NAT, chiffrement"),
      caption('retour', 180, 184, 280, 'Le retour : route, politique, chiffrement'),
    ],
    arrows: [
      { from: 'a', to: 'g1' }, { from: 'g1', to: 'g2', label: 'protocole 50' }, { from: 'g2', to: 'b' },
      { from: 'b', to: 'g3', leftward: true }, { from: 'g3', to: 'g4', leftward: true, label: 'protocole 50' }, { from: 'g4', to: 'a', leftward: true },
    ],
  }),
  'cinq-temps-audit': boxes({
    width: 640, height: 130,
    items: [
      { id: 'c1', x: 5, y: 35, w: 102, h: 60, text: 'Cadrer\nla grille', ...SEALED },
      { id: 'c2', x: 137, y: 35, w: 102, h: 60, text: 'Collecter\nles preuves', ...PAPER },
      { id: 'c3', x: 269, y: 35, w: 102, h: 60, text: 'Comparer\nles écarts', ...PAPER },
      { id: 'c4', x: 401, y: 35, w: 102, h: 60, text: 'Conclure\nles constats', ...PAPER },
      { id: 'c5', x: 533, y: 35, w: 102, h: 60, text: 'Suivre\nle contrôle', ...SEALED },
      caption('note', 100, 106, 440, "Et l'on recommence : un audit est une photographie"),
    ],
    arrows: [['c1', 'c2'], ['c2', 'c3'], ['c3', 'c4'], ['c4', 'c5']].map(([from, to]) => ({ from, to })),
  }),

  'nat-t': boxes({
    width: 640, height: 230,
    items: [
      { id: 'yan', x: 5, y: 70, w: 110, h: 60, text: 'NOMADE-LNX\n192.168.1.21', ...PAPER },
      { id: 'box', x: 245, y: 70, w: 130, h: 60, text: 'BOX-HOTEL\ndevient 203.0.113.6', ...CLEAR },
      { id: 'fgt', x: 525, y: 70, w: 110, h: 60, text: 'FGT-TREVAL\n203.0.113.2', ...SAFE },
      { id: 'nue', x: 440, y: 10, w: 195, h: 34, text: 'Réponse ESP nue : pour qui ?', ...SECRET },
      ...row(170, 40, 75, [
        ['ip', 90, 'IP\n20', PAPER], ['udp', 110, 'UDP 4500\n8', CLEAR], ['esp', 80, 'ESP\nSPI, n°', MUTED],
        ['corps', 150, 'Le paquet, chiffré', SEALED], ['icv', 70, 'Sceau', SAFE],
      ]),
    ],
    arrows: [{ from: 'yan', to: 'box' }, { from: 'box', to: 'fgt' }],
  }),

  certificat: boxes({
    width: 640, height: 260,
    items: [
      { id: 'ac', x: 225, y: 10, w: 190, h: 56, text: 'Moulins Root CA\nsigne avec ca.key', ...SECRET },
      { id: 'fgt', x: 10, y: 120, w: 180, h: 56, text: 'Certificat n° 1000\n203.0.113.2', ...SEALED },
      { id: 'ker', x: 230, y: 120, w: 180, h: 56, text: 'Certificat n° 1001\n203.0.113.10', ...SEALED },
      { id: 'bre', x: 450, y: 120, w: 180, h: 56, text: 'Certificat n° 1002\n203.0.113.18', ...SEALED },
      { id: 'kf', x: 10, y: 206, w: 180, h: 40, text: 'clé privée : reste au FortiGate', ...MUTED },
      { id: 'kk', x: 230, y: 206, w: 180, h: 40, text: 'clé privée : reste au routeur', ...MUTED },
      { id: 'kb', x: 450, y: 206, w: 180, h: 40, text: 'clé privée : reste à Brézac', ...MUTED },
    ],
    arrows: [{ from: 'ac', to: 'fgt', vertical: true }, { from: 'ac', to: 'ker', vertical: true }, { from: 'ac', to: 'bre', vertical: true }],
  }),

  'ike-eap': boxes({
    width: 640, height: 300,
    items: [
      { id: 'a', x: 5, y: 5, w: 100, h: 290, text: 'Solène\nWindows', ...MUTED },
      { id: 'b', x: 535, y: 5, w: 100, h: 290, text: 'Tréval\nFortiGate', ...MUTED },
      { id: 'e1', x: 130, y: 10, w: 380, h: 36, text: '1. IKE_SA_INIT : une recette, un secret commun\nen clair, port UDP 500', ...CLEAR },
      { id: 'e2', x: 130, y: 62, w: 380, h: 36, text: '2. Tréval montre son certificat, et le signe\nSolène vérifie, ou raccroche (13801)', ...SEALED },
      { id: 'e3', x: 130, y: 114, w: 380, h: 36, text: '3. EAP : « Votre nom ? »\n« solene »', ...SEALED },
      { id: 'e4', x: 130, y: 166, w: 380, h: 36, text: '4. EAP : un défi, puis la réponse au défi\nle mot de passe ne voyage jamais (691 si elle est fausse)', ...SEALED },
      { id: 'e5', x: 130, y: 218, w: 380, h: 36, text: '5. Une adresse prêtée, un serveur de noms\net la première phase 2', ...SAFE },
      caption('fin', 130, 268, 380, 'De 2 à 5, tout est chiffré, sur UDP 4500'),
    ],
    arrows: [['e1', 'e2'], ['e2', 'e3'], ['e3', 'e4'], ['e4', 'e5']].map(([from, to]) => ({ from, to, vertical: true })),
  }),

  'partage-ou-complet': boxes({
    width: 640, height: 250,
    items: [
      caption('par', 10, 4, 620, 'Tunnel partagé : deux chemins'),
      { id: 'p1', x: 10, y: 45, w: 120, h: 56, text: 'NOMADE-WIN', ...PAPER },
      { id: 'p2', x: 300, y: 24, w: 150, h: 40, text: 'Tréval', ...SAFE },
      { id: 'p3', x: 300, y: 82, w: 150, h: 40, text: 'Internet', ...CLEAR },
      caption('com', 10, 138, 620, 'Tunnel complet : tout passe par Tréval'),
      { id: 'c1', x: 10, y: 172, w: 120, h: 56, text: 'NOMADE-WIN', ...PAPER },
      { id: 'c2', x: 300, y: 172, w: 150, h: 56, text: 'Tréval\npolitique et NAT', ...SAFE },
      { id: 'c3', x: 520, y: 172, w: 110, h: 56, text: 'Internet', ...CLEAR },
    ],
    arrows: [{ from: 'p1', to: 'p2', label: 'chiffré' }, { from: 'p1', to: 'p3', label: 'en clair', dashed: true }, { from: 'c1', to: 'c2', label: 'chiffré' }, { from: 'c2', to: 'c3', dashed: true }],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
