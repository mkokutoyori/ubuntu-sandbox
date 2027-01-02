import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology, boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const DESK = { fill: '#fff1e0', stroke: '#d9822b' };
const GEAR = { fill: '#e8f1fb', stroke: '#2f6fb0' };
const SAFE = { fill: '#eef7e8', stroke: '#3f7d20' };
const ALERT = { fill: '#fdecea', stroke: '#c0392b' };
const MUTED = { fill: '#f2f5f9', stroke: '#a9bad0' };
const pairs = (links) => links.map(([from, to]) => ({ from, to }));

const figures = {
  'musee-a-plat': topology({
    width: 640, height: 250,
    zones: [{ x: 5, y: 5, w: 630, h: 240, label: '192.168.1.0/24 : tout le monde', fill: '#fff1e0', stroke: '#e0a96b' }],
    nodes: [
      { id: 'Les commutateurs', kind: 'switch', x: 280, y: 45, sub: 'aucune règle' },
      { id: 'SRV-MUSEE', kind: 'server', x: 25, y: 160, sub: 'la caisse, .20' },
      { id: 'PC-BILLETTERIE', kind: 'pc', x: 150, y: 160, sub: 'Nour, .30' },
      { id: 'PC-DIRECTION', kind: 'pc', x: 280, y: 160, sub: 'Adèle, .40' },
      { id: 'PC-RESEAU', kind: 'pc', x: 405, y: 160, sub: 'vous, .10' },
      { id: 'PC-VISITEUR', kind: 'pc', x: 530, y: 160, sub: 'la galerie, .50' },
    ],
    links: pairs([['Les commutateurs', 'SRV-MUSEE'], ['Les commutateurs', 'PC-BILLETTERIE'], ['Les commutateurs', 'PC-DIRECTION'], ['Les commutateurs', 'PC-RESEAU'], ['Les commutateurs', 'PC-VISITEUR']]),
  }),
  musee: topology({
    width: 640, height: 560,
    zones: [
      { x: 5, y: 5, w: 630, h: 95, label: "Chez l'opérateur", fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 5, y: 110, w: 480, h: 445, label: 'Le musée' },
      { x: 492, y: 110, w: 143, h: 445, label: 'Les Réserves', fill: '#fff1e0', stroke: '#e0a96b' },
    ],
    nodes: [
      { id: 'SW-OPERATEUR', kind: 'switch', x: 150, y: 25 },
      { id: 'R-FAI', kind: 'router', x: 330, y: 25 },
      { id: 'SRV-INTERNET', kind: 'server', x: 525, y: 25, sub: '198.51.100.10' },
      { id: 'R-ORVALLE', kind: 'router', x: 235, y: 135, sub: 'le titulaire' },
      { id: 'R-SECOURS', kind: 'router', x: 75, y: 135, sub: 'la doublure' },
      { id: 'SW-COEUR', kind: 'switch', x: 155, y: 235 },
      { id: 'SRV-MUSEE', kind: 'server', x: 350, y: 235, sub: 'la caisse' },
      { id: 'SW-ACCUEIL', kind: 'switch', x: 65, y: 350 },
      { id: 'SW-ATELIER', kind: 'switch', x: 330, y: 350 },
      { id: 'PC-BILLETTERIE', kind: 'pc', x: 12, y: 460, sub: 'Nour' },
      { id: 'PC-VISITEUR', kind: 'pc', x: 108, y: 460, sub: 'la galerie' },
      { id: 'PC-INTRUS', kind: 'pc', x: 200, y: 460, sub: '…' },
      { id: 'PC-DIRECTION', kind: 'pc', x: 298, y: 460, sub: 'Adèle' },
      { id: 'PC-RESEAU', kind: 'pc', x: 396, y: 460, sub: 'vous' },
      { id: 'R-RESERVES', kind: 'router', x: 523, y: 185 },
      { id: 'SW-RESERVES', kind: 'switch', x: 523, y: 320 },
      { id: 'PC-RESERVES', kind: 'pc', x: 523, y: 460, sub: 'inventaire' },
    ],
    links: [
      ...pairs([['SW-OPERATEUR', 'R-FAI'], ['R-FAI', 'SRV-INTERNET'], ['SW-OPERATEUR', 'R-ORVALLE'], ['SW-OPERATEUR', 'R-SECOURS'], ['R-FAI', 'R-RESERVES'],
        ['R-ORVALLE', 'SW-COEUR'], ['R-SECOURS', 'SW-COEUR'], ['SW-COEUR', 'SRV-MUSEE'], ['SW-COEUR', 'SW-ATELIER'], ['SW-ACCUEIL', 'SW-ATELIER'],
        ['SW-ACCUEIL', 'PC-BILLETTERIE'], ['SW-ACCUEIL', 'PC-VISITEUR'], ['SW-ACCUEIL', 'PC-INTRUS'], ['SW-ATELIER', 'PC-DIRECTION'], ['SW-ATELIER', 'PC-RESEAU'],
        ['R-RESERVES', 'SW-RESERVES'], ['SW-RESERVES', 'PC-RESERVES']]),
      { from: 'SW-COEUR', to: 'SW-ACCUEIL', toLabel: 'deux câbles' },
      { from: 'R-ORVALLE', to: 'R-RESERVES', toLabel: 'la fibre' },
    ],
  }),
  'deux-operateurs': topology({
    width: 640, height: 390,
    zones: [
      { x: 5, y: 5, w: 630, h: 100, label: 'AS 64510 : le reste du monde', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 5, y: 115, w: 310, h: 105, label: 'AS 64501', fill: '#fff1e0', stroke: '#e0a96b' },
      { x: 325, y: 115, w: 310, h: 105, label: 'AS 64502', fill: '#fff1e0', stroke: '#e0a96b' },
      { x: 5, y: 230, w: 630, h: 158, label: 'AS 64500' },
    ],
    nodes: [
      { id: 'R-MONDE', kind: 'router', x: 280, y: 30, sub: '198.51.100.0/24' },
      { id: 'SRV-INTERNET', kind: 'server', x: 480, y: 30, sub: 'la Gazette' },
      { id: 'R-FAI', kind: 'router', x: 120, y: 145, sub: 'premier opérateur' },
      { id: 'R-FAI2', kind: 'router', x: 440, y: 145, sub: 'second opérateur' },
      { id: 'R-ORVALLE', kind: 'router', x: 120, y: 260, sub: 'le titulaire' },
      { id: 'R-SECOURS', kind: 'router', x: 440, y: 260, sub: 'la doublure' },
      { id: 'SW-COEUR', kind: 'switch', x: 280, y: 308, sub: 'le musée : 192.0.2.0/24' },
    ],
    links: pairs([['R-MONDE', 'SRV-INTERNET'], ['R-FAI', 'R-MONDE'], ['R-FAI2', 'R-MONDE'], ['R-FAI', 'R-FAI2'], ['R-ORVALLE', 'R-FAI'], ['R-SECOURS', 'R-FAI2'], ['R-ORVALLE', 'SW-COEUR'], ['R-SECOURS', 'SW-COEUR']]),
  }),
  modes: boxes({
    width: 640, height: 285,
    items: [
      ['user', 'R-ORVALLE>', 'regarder', MUTED], ['priv', 'R-ORVALLE#', 'tout regarder, tout lancer', SAFE],
      ['conf', 'R-ORVALLE(config)#', 'modifier la machine', DESK], ['if', 'R-ORVALLE(config-if)#', 'modifier une prise', ALERT],
    ].map(([id, prompt, role, style], index) => ({ id, x: 190, y: 8 + index * 76, w: 260, h: 42, text: `${prompt}\n${role}`, ...style })),
    arrows: [
      { from: 'user', to: 'priv', label: 'enable', vertical: true },
      { from: 'priv', to: 'conf', label: 'configure terminal', vertical: true },
      { from: 'conf', to: 'if', label: 'interface GigabitEthernet0/0', vertical: true },
    ],
  }),
  apprentissage: boxes({
    width: 640, height: 215,
    items: [
      { id: 'poste', x: 10, y: 15, w: 130, h: 44, text: 'PC-RESEAU\n…0084', ...DESK },
      { id: 'sw1', x: 220, y: 15, w: 200, h: 44, text: 'SW-COEUR note :\n…0084 → prise 23', ...GEAR },
      { id: 'tous', x: 500, y: 15, w: 130, h: 44, text: 'toutes les prises\nsauf la 23', ...MUTED },
      { id: 'serveur', x: 500, y: 85, w: 130, h: 44, text: 'SRV-MUSEE\n…0088', ...DESK },
      { id: 'sw2', x: 220, y: 85, w: 200, h: 44, text: 'SW-COEUR note :\n…0088 → prise 1', ...GEAR },
      { id: 'livre', x: 10, y: 85, w: 130, h: 44, text: 'la prise 23,\net elle seule', ...SAFE },
      { id: 'bilan', x: 120, y: 160, w: 400, h: 40, text: 'Désormais, la conversation ne passe que par les prises 1 et 23', ...SAFE },
    ],
    arrows: [
      { from: 'poste', to: 'sw1', label: '« .20 ? »' }, { from: 'sw1', to: 'tous', label: 'inonder' },
      { from: 'serveur', to: 'sw2', label: '« Moi ! »', leftward: true }, { from: 'sw2', to: 'livre', label: 'livrer', leftward: true },
    ],
  }),
  etiquette: boxes({
    width: 640, height: 120,
    items: [
      { id: 'poste', x: 5, y: 35, w: 100, h: 46, text: 'PC-RESEAU\ntrame ordinaire', ...DESK },
      { id: 'atelier', x: 150, y: 35, w: 110, h: 46, text: 'SW-ATELIER\ncolle « 99 »', ...GEAR },
      { id: 'trunk', x: 295, y: 35, w: 60, h: 46, text: '99\n+ la trame', ...ALERT },
      { id: 'coeur', x: 390, y: 35, w: 110, h: 46, text: 'SW-COEUR\nlit, décolle', ...GEAR },
      { id: 'piece', x: 545, y: 35, w: 90, h: 46, text: 'la pièce 99', ...SAFE },
      { id: 'titre', x: 230, y: 92, w: 190, h: 18, text: 'le trunk', fill: '#ffffff', stroke: '#ffffff' },
    ],
    arrows: pairs([['poste', 'atelier'], ['atelier', 'trunk'], ['trunk', 'coeur'], ['coeur', 'piece']]),
  }),
  tempete: boxes({
    width: 640, height: 250,
    items: [
      { id: 'nour', x: 5, y: 175, w: 110, h: 46, text: 'Nour\n« Qui est .1 ? »', ...DESK },
      { id: 'coeur', x: 260, y: 15, w: 130, h: 46, text: 'SW-COEUR\nrecopie', ...GEAR },
      { id: 'accueil', x: 170, y: 175, w: 120, h: 46, text: 'SW-ACCUEIL\nrecopie', ...GEAR },
      { id: 'atelier', x: 430, y: 175, w: 120, h: 46, text: 'SW-ATELIER\nrecopie', ...GEAR },
      { id: 'boucle', x: 288, y: 118, w: 112, h: 40, text: 'et encore,\net encore, et encore…', ...ALERT },
    ],
    arrows: [
      { from: 'nour', to: 'accueil' }, { from: 'accueil', to: 'atelier', label: 'copie' },
      { from: 'coeur', to: 'accueil', vertical: true, dashed: true }, { from: 'coeur', to: 'atelier', vertical: true, dashed: true },
    ],
  }),
  dora: boxes({
    width: 640, height: 250,
    items: [
      { id: 'c1', x: 5, y: 10, w: 130, h: 40, text: 'Le poste', ...DESK }, { id: 's1', x: 505, y: 10, w: 130, h: 40, text: 'Le standard', ...GEAR },
      { id: 'c2', x: 5, y: 70, w: 130, h: 40, text: 'Le poste', ...DESK }, { id: 's2', x: 505, y: 70, w: 130, h: 40, text: 'Le standard', ...GEAR },
      { id: 'c3', x: 5, y: 130, w: 130, h: 40, text: 'Le poste', ...DESK }, { id: 's3', x: 505, y: 130, w: 130, h: 40, text: 'Le standard', ...GEAR },
      { id: 'c4', x: 5, y: 190, w: 130, h: 40, text: 'Le poste\n10.1.10.11', ...SAFE }, { id: 's4', x: 505, y: 190, w: 130, h: 40, text: 'Le standard\nnote le bail', ...GEAR },
    ],
    arrows: [
      { from: 'c1', to: 's1', label: 'DISCOVER : « Il y a quelqu\'un ? Il me faut une adresse. »' },
      { from: 's2', to: 'c2', leftward: true, label: 'OFFER : « Je vous propose 10.1.10.11. »' },
      { from: 'c3', to: 's3', label: 'REQUEST : « À tous : je prends 10.1.10.11. »' },
      { from: 's4', to: 'c4', leftward: true, label: 'ACK : « C\'est noté. Voici aussi votre passerelle. »' },
    ],
  }),
  nat: boxes({
    width: 640, height: 175,
    items: [
      { id: 'nour', x: 5, y: 20, w: 120, h: 46, text: 'Nour\n10.1.10.11 : 50001', ...DESK },
      { id: 'vous', x: 5, y: 110, w: 120, h: 46, text: 'Vous\n10.1.99.10 : 38000', ...DESK },
      { id: 'r1', x: 235, y: 20, w: 170, h: 46, text: 'R-ORVALLE note\n50001 → Nour', ...GEAR },
      { id: 'r2', x: 235, y: 110, w: 170, h: 46, text: 'R-ORVALLE note\n38000 → vous', ...GEAR },
      { id: 'w1', x: 515, y: 20, w: 120, h: 46, text: 'Le site voit\n203.0.113.2 : 50001', ...SAFE },
      { id: 'w2', x: 515, y: 110, w: 120, h: 46, text: 'Le site voit\n203.0.113.2 : 38000', ...SAFE },
    ],
    arrows: pairs([['nour', 'r1'], ['r1', 'w1'], ['vous', 'r2'], ['r2', 'w2']]),
  }),
  hsrp: boxes({
    width: 640, height: 215,
    items: [
      { id: 'coeur', x: 5, y: 82, w: 130, h: 50, text: 'SW-COEUR\nne connaît que .6', ...GEAR },
      { id: 'virtuel', x: 215, y: 82, w: 160, h: 50, text: 'le personnage\n10.1.100.6', ...MUTED },
      { id: 'titulaire', x: 460, y: 15, w: 170, h: 54, text: 'R-ORVALLE, .2\npriorité 110 : en scène', ...SAFE },
      { id: 'doublure', x: 460, y: 145, w: 170, h: 54, text: 'R-SECOURS, .3\npriorité 100 : en coulisses', ...DESK },
    ],
    arrows: [{ from: 'coeur', to: 'virtuel' }, { from: 'virtuel', to: 'titulaire' }, { from: 'virtuel', to: 'doublure', dashed: true }],
  }),
  zones: boxes({
    width: 640, height: 200,
    items: [
      { id: 'dedans', x: 5, y: 25, w: 150, h: 48, text: 'zone INTERNE\nle musée, les Réserves', ...SAFE },
      { id: 'mur', x: 245, y: 25, w: 160, h: 48, text: 'R-ORVALLE\ninspecte et retient', ...GEAR },
      { id: 'dehors', x: 485, y: 25, w: 150, h: 48, text: 'zone INTERNET\ntout le monde', ...ALERT },
      { id: 'carnet', x: 245, y: 140, w: 160, h: 48, text: 'le carnet\nqui est sorti, vers où', ...DESK },
    ],
    arrows: [
      { from: 'dedans', to: 'mur', label: 'une demande' }, { from: 'mur', to: 'dehors', label: 'elle sort' },
      { from: 'mur', to: 'carnet', vertical: true, dashed: true, label: 'une réponse ? elle doit y figurer' },
    ],
  }),
  radius: boxes({
    width: 640, height: 190,
    items: [
      { id: 'vous', x: 5, y: 25, w: 120, h: 48, text: 'Adèle\nun nom, un secret', ...DESK },
      { id: 'routeur', x: 230, y: 25, w: 150, h: 48, text: 'R-ORVALLE\nne connaît personne', ...GEAR },
      { id: 'registre', x: 490, y: 25, w: 145, h: 48, text: 'SRV-MUSEE\nle registre', ...SAFE },
      { id: 'local', x: 230, y: 130, w: 150, h: 48, text: 'les comptes locaux\nla clé sous verre', ...ALERT },
    ],
    arrows: [
      { from: 'vous', to: 'routeur', label: 'SSH' }, { from: 'routeur', to: 'registre', label: 'qui est-ce ?' },
      { from: 'routeur', to: 'local', vertical: true, dashed: true, label: 'seulement si le registre se tait' },
    ],
  }),
  escalier: boxes({
    width: 640, height: 268,
    items: [
      ['Application', 'le service écoute-t-il ?'], ['Filtre', 'une liste, un pare-feu, le NAT'], ['Route', 'show ip route, traceroute'], ['Passerelle', 'répond-elle au ping ?'],
      ['Adresse', 'du bon réseau, avec le bon masque'], ['VLAN', 'la prise, puis le trunk'], ['Câble', 'connected, up/up, pas d\'erreurs'],
    ].map(([title, role], index) => ({ id: title, x: 385 - index * 62, y: 6 + index * 37, w: 245, h: 33, text: `${title}\n${role}`, ...(index === 6 ? SAFE : GEAR) })),
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
