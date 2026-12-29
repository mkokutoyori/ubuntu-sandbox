import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology, boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const ROOT = { fill: '#fff3d6', stroke: '#b9770e' };
const ISSUING = { fill: '#e8f1fb', stroke: '#2f6fb0' };
const LEAF = { fill: '#eef7e8', stroke: '#3f7d20' };
const ALERT = { fill: '#fdecea', stroke: '#c0392b' };
const MUTED = { fill: '#f2f5f9', stroke: '#a9bad0' };
const pairs = (links) => links.map(([from, to]) => ({ from, to }));

const figures = {
  reseau: topology({
    width: 640, height: 535,
    zones: [
      { x: 5, y: 5, w: 630, h: 185, label: 'Internet, 203.0.113.0/24', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 5, y: 280, w: 200, h: 250, label: 'Les bureaux, 192.168.50.0/24' },
      { x: 215, y: 280, w: 290, h: 250, label: 'Les serveurs, 192.168.60.0/24' },
      { x: 515, y: 280, w: 120, h: 250, label: 'La cave', fill: '#fff1e0', stroke: '#e0a96b' },
    ],
    nodes: [
      { id: 'PC-CLIENT', kind: 'pc', x: 40, y: 105, sub: 'un client, .50' },
      { id: 'SW-INTERNET', kind: 'switch', x: 215, y: 25 },
      { id: 'R-ALPAGE', kind: 'router', x: 385, y: 105, sub: 'le chalet, .20' },
      { id: 'PC-FAUSSAIRE', kind: 'pc', x: 530, y: 105, sub: '…, .66' },
      { id: 'R-COMBELUNE', kind: 'router', x: 215, y: 210, sub: 'le DNS, .1' },
      { id: 'SW-BUREAUX', kind: 'switch', x: 65, y: 305 },
      { id: 'SW-SERVEURS', kind: 'switch', x: 320, y: 305 },
      { id: 'PC-ADMIN', kind: 'pc', x: 15, y: 435, sub: 'vous, .10' },
      { id: 'PC-BLANCHE', kind: 'pc', x: 115, y: 435, sub: 'Windows, .20' },
      { id: 'SRV-AC', kind: 'server', x: 225, y: 435, sub: 'l\'autorité, .10' },
      { id: 'SRV-WEB', kind: 'server', x: 320, y: 435, sub: 'la boutique, .20' },
      { id: 'SRV-DOMAINE', kind: 'server', x: 415, y: 435, sub: 'Windows, .30' },
      { id: 'AC-RACINE', kind: 'pc', x: 535, y: 375, sub: 'aucun câble' },
    ],
    links: pairs([['PC-CLIENT', 'SW-INTERNET'], ['SW-INTERNET', 'R-ALPAGE'], ['SW-INTERNET', 'PC-FAUSSAIRE'], ['SW-INTERNET', 'R-COMBELUNE'],
      ['R-COMBELUNE', 'SW-BUREAUX'], ['R-COMBELUNE', 'SW-SERVEURS'], ['SW-BUREAUX', 'PC-ADMIN'], ['SW-BUREAUX', 'PC-BLANCHE'],
      ['SW-SERVEURS', 'SRV-AC'], ['SW-SERVEURS', 'SRV-WEB'], ['SW-SERVEURS', 'SRV-DOMAINE']]),
  }),
  signature: boxes({
    width: 640, height: 190,
    items: [
      { id: 'doc', x: 5, y: 15, w: 110, h: 46, text: 'etiquette.txt\nle contenu', ...MUTED },
      { id: 'hash', x: 170, y: 15, w: 110, h: 46, text: 'l\'empreinte\nSHA-256', ...MUTED },
      { id: 'sig', x: 435, y: 15, w: 200, h: 46, text: 'etiquette.sig\nla signature', ...ROOT },
      { id: 'recu', x: 5, y: 125, w: 110, h: 46, text: 'etiquette.txt\nreçue', ...MUTED },
      { id: 'hash2', x: 170, y: 125, w: 110, h: 46, text: 'l\'empreinte\nrecalculée', ...MUTED },
      { id: 'ok', x: 435, y: 125, w: 200, h: 46, text: 'Verified OK\nseulement si tout concorde', ...LEAF },
    ],
    arrows: [
      { from: 'doc', to: 'hash', label: 'hacher' }, { from: 'hash', to: 'sig', label: 'clé privée d\'Anselme' },
      { from: 'recu', to: 'hash2', label: 'hacher' }, { from: 'hash2', to: 'ok', label: 'clé publique d\'Anselme' }, { from: 'sig', to: 'ok', vertical: true, label: 'elle voyage aussi' },
    ],
  }),
  imposteur: boxes({
    width: 640, height: 175,
    items: [
      { id: 'client', x: 5, y: 60, w: 130, h: 50, text: 'PC-CLIENT\n« Verified OK »', ...LEAF },
      { id: 'faux', x: 390, y: 10, w: 245, h: 60, text: 'PC-FAUSSAIRE\nson étiquette, sa signature,\nsa clé, nommée anselme.pub', ...ALERT },
      { id: 'vrai', x: 390, y: 105, w: 245, h: 60, text: 'SRV-WEB\nla vraie étiquette,\nla vraie clé d\'Anselme', ...ISSUING },
    ],
    arrows: [{ from: 'client', to: 'faux', label: 'croit parler à la boutique' }, { from: 'client', to: 'vrai', label: 'ne la verra jamais', dashed: true }],
  }),
  certificat: boxes({
    width: 640, height: 205,
    items: [
      { id: 'a', x: 5, y: 8, w: 300, h: 34, text: 'Titulaire\nqui suis-je ?', ...LEAF },
      { id: 'b', x: 5, y: 48, w: 300, h: 34, text: 'Clé publique\nla clé dont il est question', ...LEAF },
      { id: 'c', x: 5, y: 88, w: 300, h: 34, text: 'Dates et numéro de série\nde quand à quand, quelle plaque', ...LEAF },
      { id: 'd', x: 5, y: 128, w: 300, h: 34, text: 'Extensions\npour quels noms, pour quel métier', ...LEAF },
      { id: 'e', x: 5, y: 168, w: 300, h: 32, text: 'Émetteur\nqui l\'affirme', ...LEAF },
      { id: 'hash', x: 370, y: 80, w: 100, h: 48, text: 'l\'empreinte\nde tout', ...MUTED },
      { id: 'sig', x: 530, y: 80, w: 105, h: 48, text: 'la signature\nde l\'autorité', ...ROOT },
    ],
    arrows: [{ from: 'a', to: 'hash' }, { from: 'b', to: 'hash' }, { from: 'c', to: 'hash' }, { from: 'd', to: 'hash' }, { from: 'e', to: 'hash' }, { from: 'hash', to: 'sig' }],
  }),
  hierarchie: boxes({
    width: 640, height: 265,
    items: [
      { id: 'r', x: 200, y: 8, w: 240, h: 50, text: 'Combelune Racine R1\nhors ligne, au coffre, 20 ans', ...ROOT },
      { id: 'e', x: 200, y: 108, w: 240, h: 50, text: 'Combelune Emettrice E1\nen ligne, au guichet, 5 ans', ...ISSUING },
      { id: 'b', x: 5, y: 210, w: 200, h: 46, text: 'boutique\nserveur, 90 jours', ...LEAF },
      { id: 'a', x: 220, y: 210, w: 200, h: 46, text: 'artisans\nserveur, 90 jours', ...LEAF },
      { id: 'p', x: 435, y: 210, w: 200, h: 46, text: 'Anselme Vuillet\npersonne, 90 jours', ...LEAF },
    ],
    arrows: [{ from: 'r', to: 'e', vertical: true, label: 'signe, une fois' }, { from: 'e', to: 'b', vertical: true }, { from: 'e', to: 'a', vertical: true, label: 'signe tous les jours' }, { from: 'e', to: 'p', vertical: true }],
  }),
  demande: boxes({
    width: 640, height: 165,
    items: [
      { id: 'cle', x: 5, y: 8, w: 190, h: 46, text: 'la clé privée\nne quitte pas la machine', ...ALERT },
      { id: 'moi', x: 5, y: 95, w: 190, h: 56, text: 'le demandeur\nnom + clé publique', ...LEAF },
      { id: 'ac', x: 445, y: 95, w: 190, h: 56, text: 'l\'autorité\nlit, contrôle, inscrit, signe', ...ISSUING },
      { id: 'csr', x: 250, y: 68, w: 140, h: 40, text: 'demande.csr\nl\'aller', ...MUTED },
      { id: 'crt', x: 250, y: 120, w: 140, h: 40, text: 'certificat.crt\nle retour', ...ROOT },
    ],
    arrows: [{ from: 'moi', to: 'csr' }, { from: 'csr', to: 'ac' }, { from: 'ac', to: 'crt', leftward: true }, { from: 'crt', to: 'moi', leftward: true }],
  }),
  chaine: boxes({
    width: 640, height: 130,
    items: [
      { id: 'b', x: 5, y: 45, w: 175, h: 50, text: 'boutique\nmaillon 0', ...LEAF },
      { id: 'e', x: 230, y: 45, w: 175, h: 50, text: 'Emettrice E1\nmaillon 1', ...ISSUING },
      { id: 'r', x: 460, y: 45, w: 175, h: 50, text: 'Racine R1\nmagasin de confiance', ...ROOT },
      { id: 's', x: 80, y: 5, w: 250, h: 22, text: 'envoyés par le serveur', fill: '#ffffff', stroke: '#ffffff' },
      { id: 'c', x: 460, y: 5, w: 175, h: 22, text: 'déjà chez le client', fill: '#ffffff', stroke: '#ffffff' },
    ],
    arrows: [{ from: 'b', to: 'e', label: 'signé par' }, { from: 'e', to: 'r', label: 'signé par' }],
  }),
  croise: boxes({
    width: 640, height: 220,
    items: [
      { id: 'b', x: 5, y: 90, w: 125, h: 46, text: 'boutique\nsignée par E1', ...LEAF },
      { id: 'e1', x: 195, y: 165, w: 165, h: 46, text: 'Emettrice E1\nsignée par R1', ...ISSUING },
      { id: 'e2', x: 195, y: 15, w: 165, h: 46, text: 'Emettrice E1\nsignée par R2', ...ISSUING },
      { id: 'r1', x: 465, y: 165, w: 170, h: 46, text: 'Racine R1\nauto-signée', ...ROOT },
      { id: 'x', x: 465, y: 90, w: 170, h: 46, text: 'Racine R2\nsignée par R1', ...MUTED },
      { id: 'r2', x: 465, y: 15, w: 170, h: 46, text: 'Racine R2\nauto-signée', ...ROOT },
    ],
    arrows: [{ from: 'b', to: 'e1' }, { from: 'b', to: 'e2' }, { from: 'e1', to: 'r1' }, { from: 'e2', to: 'r2' }, { from: 'e2', to: 'x' }, { from: 'x', to: 'r1', vertical: true }],
  }),
  acme: boxes({
    width: 640, height: 245,
    items: [
      { id: 'r1', x: 5, y: 8, w: 190, h: 44, text: 'Le robot\nje voudrais ce nom', ...LEAF },
      { id: 'a1', x: 445, y: 8, w: 190, h: 44, text: 'L\'autorité\ntire un nombre au hasard', ...ISSUING },
      { id: 'r2', x: 5, y: 95, w: 190, h: 44, text: 'le pose sur le site,\nà l\'adresse convenue', ...LEAF },
      { id: 'a2', x: 445, y: 95, w: 190, h: 44, text: 'vient lire le site\nelle-même', ...ISSUING },
      { id: 'r3', x: 5, y: 185, w: 190, h: 44, text: 'installe, recharge,\net se rendort', ...LEAF },
      { id: 'a3', x: 445, y: 185, w: 190, h: 44, text: 'le nombre y est :\nelle signe', ...ROOT },
    ],
    arrows: [
      { from: 'r1', to: 'a1', label: 'la demande' }, { from: 'a1', to: 'r2', leftward: true, label: 'le défi' }, { from: 'a2', to: 'r2', leftward: true, label: 'GET, en HTTP' },
      { from: 'a2', to: 'a3', vertical: true }, { from: 'a3', to: 'r3', leftward: true, label: 'le certificat' },
    ],
  }),
  merkle: boxes({
    width: 640, height: 285,
    items: [
      { id: 't', x: 220, y: 8, w: 200, h: 42, text: 'la tête\nsignée et publiée', ...ROOT },
      { id: 'ab', x: 90, y: 88, w: 140, h: 38, text: 'AB', ...ISSUING },
      { id: 'cd', x: 410, y: 88, w: 140, h: 38, text: 'CD', ...ISSUING },
      { id: 'a', x: 5, y: 164, w: 140, h: 38, text: 'empreinte A', ...MUTED }, { id: 'b', x: 170, y: 164, w: 140, h: 38, text: 'empreinte B', ...MUTED },
      { id: 'c', x: 330, y: 164, w: 140, h: 38, text: 'empreinte C', ...MUTED }, { id: 'd', x: 495, y: 164, w: 140, h: 38, text: 'empreinte D', ...MUTED },
      { id: 'ca', x: 5, y: 240, w: 140, h: 38, text: 'boutique', ...LEAF }, { id: 'cb', x: 170, y: 240, w: 140, h: 38, text: 'artisans', ...LEAF },
      { id: 'cc', x: 330, y: 240, w: 140, h: 38, text: 'le routeur', ...LEAF }, { id: 'cd2', x: 495, y: 240, w: 140, h: 38, text: 'OCSP', ...LEAF },
    ],
    arrows: pairs([['t', 'ab'], ['t', 'cd'], ['ab', 'a'], ['ab', 'b'], ['cd', 'c'], ['cd', 'd'], ['a', 'ca'], ['b', 'cb'], ['c', 'cc'], ['d', 'cd2']]).map((arrow) => ({ ...arrow, vertical: true })),
  }),
  poignee: boxes({
    width: 640, height: 285,
    items: [
      { id: 'c1', x: 5, y: 8, w: 150, h: 40, text: 'Le client\nbonjour, ma moitié', ...LEAF },
      { id: 's1', x: 485, y: 8, w: 150, h: 40, text: 'Le serveur\nlit le nom demandé', ...ISSUING },
      { id: 'c2', x: 5, y: 78, w: 150, h: 40, text: 'secret commun', ...ROOT },
      { id: 's2', x: 485, y: 78, w: 150, h: 40, text: 'secret commun', ...ROOT },
      { id: 'c3', x: 5, y: 148, w: 150, h: 40, text: 'vérifie la chaîne,\nle nom, la preuve', ...LEAF },
      { id: 's3', x: 485, y: 148, w: 150, h: 40, text: 'signe\nla conversation', ...ISSUING },
      { id: 'c4', x: 5, y: 228, w: 150, h: 44, text: 'terminé\npuis la première requête', ...LEAF },
      { id: 's4', x: 485, y: 228, w: 150, h: 44, text: 'terminé\npuis la page', ...ISSUING },
    ],
    arrows: [
      { from: 'c1', to: 's1', label: 'Client Hello (en clair)' }, { from: 's2', to: 'c2', label: 'Server Hello (en clair)', leftward: true },
      { from: 's3', to: 'c3', label: 'Certificate, Certificate Verify, Finished (chiffrés)', leftward: true }, { from: 'c4', to: 's4', label: 'Finished, GET / (chiffrés)' },
    ],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
