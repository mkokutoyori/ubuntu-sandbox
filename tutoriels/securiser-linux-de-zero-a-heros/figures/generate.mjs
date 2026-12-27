import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const figures = {
  'chaines-netfilter': boxes({
    width: 780, height: 170,
    items: [
      { id: 'in', x: 20, y: 20, w: 120, h: 40, text: 'Carte réseau\nun paquet arrive', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'route', x: 175, y: 20, w: 120, h: 40, text: 'Routage\nest-il pour moi ?', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'forward', x: 330, y: 20, w: 120, h: 40, text: 'FORWARD\nil ne fait que passer', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'input', x: 175, y: 110, w: 120, h: 40, text: 'INPUT\nil entre', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'local', x: 330, y: 110, w: 120, h: 40, text: 'Processus locaux\nsshd, nginx…', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'output', x: 485, y: 110, w: 120, h: 40, text: 'OUTPUT\nil sort', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'out', x: 640, y: 110, w: 120, h: 40, text: 'Carte réseau\nle paquet repart', fill: '#f2f5f9', stroke: '#5b6770' },
    ],
    arrows: [
      { from: 'in', to: 'route' },
      { from: 'route', to: 'forward', label: 'non' },
      { from: 'route', to: 'input', vertical: true, label: 'oui' },
      { from: 'input', to: 'local' },
      { from: 'local', to: 'output' },
      { from: 'output', to: 'out' },
      { from: 'forward', to: 'out', vertical: true },
    ],
  }),
  'enveloppe-hybride': boxes({
    width: 690, height: 240,
    items: [
      { id: 'file', x: 20, y: 20, w: 150, h: 44, text: 'dossiers.tgz\ngros fichier', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'session', x: 20, y: 98, w: 150, h: 44, text: 'clé de session\ntirée au hasard', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'public', x: 20, y: 176, w: 150, h: 44, text: 'clinique.pub\nle cadenas', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'aes', x: 260, y: 20, w: 150, h: 44, text: 'AES\nrapide, sans limite', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'rsa', x: 260, y: 176, w: 150, h: 44, text: 'RSA\npetits messages', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'big', x: 500, y: 20, w: 170, h: 44, text: 'dossiers.tgz.enc', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'small', x: 500, y: 176, w: 170, h: 44, text: 'session.key.enc', fill: '#f2f5f9', stroke: '#5b6770' },
    ],
    arrows: [
      { from: 'file', to: 'aes' },
      { from: 'session', to: 'aes' },
      { from: 'session', to: 'rsa' },
      { from: 'public', to: 'rsa' },
      { from: 'aes', to: 'big' },
      { from: 'rsa', to: 'small' },
    ],
  }),
  'chaine-de-confiance': boxes({
    width: 690, height: 200,
    items: [
      { id: 'authority', x: 20, y: 20, w: 180, h: 44, text: 'Autorite des Tilleuls\nsa clé privée signe', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'certificate', x: 255, y: 20, w: 180, h: 44, text: 'certificat\nnom + clé publique', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'server', x: 490, y: 20, w: 180, h: 44, text: 'srv-tilleuls\nle présente', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'store', x: 20, y: 136, w: 180, h: 44, text: 'autorités connues\ndu système', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'browser', x: 490, y: 136, w: 180, h: 44, text: 'le navigateur\nvérifie la signature', fill: '#f2f5f9', stroke: '#5b6770' },
    ],
    arrows: [
      { from: 'authority', to: 'certificate' },
      { from: 'certificate', to: 'server' },
      { from: 'server', to: 'browser', vertical: true },
      { from: 'authority', to: 'store', vertical: true },
      { from: 'store', to: 'browser' },
    ],
  }),
  auditd: boxes({
    width: 690, height: 200,
    items: [
      { id: 'cat', x: 20, y: 20, w: 150, h: 44, text: 'cat, nginx, sudo\nles programmes', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'kernel', x: 270, y: 20, w: 150, h: 44, text: 'le noyau\nseul passage', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'file', x: 520, y: 20, w: 150, h: 44, text: 'patients.csv\nle disque', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'auditd', x: 270, y: 136, w: 150, h: 44, text: 'auditd\naudit.log', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'vault', x: 520, y: 136, w: 150, h: 44, text: 'SRV-SAUVEGARDE\nle coffre', fill: '#e8f1fb', stroke: '#2f6fb0' },
    ],
    arrows: [
      { from: 'cat', to: 'kernel' },
      { from: 'kernel', to: 'file' },
      { from: 'kernel', to: 'auditd', vertical: true },
      { from: 'auditd', to: 'vault' },
    ],
  }),
  coffre: boxes({
    width: 690, height: 200,
    items: [
      { id: 'server', x: 20, y: 20, w: 150, h: 44, text: 'SRV-TILLEULS\nla copie de travail', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'slot', x: 270, y: 20, w: 150, h: 44, text: 'la fente\ndéposer, rien d’autre', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'vault', x: 520, y: 20, w: 150, h: 44, text: 'SRV-SAUVEGARDE\nles archives', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'outside', x: 520, y: 136, w: 150, h: 44, text: 'hors de la clinique\ndisque débranché', fill: '#eef7e8', stroke: '#3f7d20' },
    ],
    arrows: [
      { from: 'server', to: 'slot' },
      { from: 'slot', to: 'vault' },
      { from: 'vault', to: 'outside', vertical: true },
    ],
  }),
  cloture: boxes({
    width: 690, height: 200,
    items: [
      { id: 'program', x: 20, y: 20, w: 150, h: 44, text: 'fiche\nlancé par root', fill: '#f2f5f9', stroke: '#5b6770' },
      { id: 'rights', x: 195, y: 20, w: 150, h: 44, text: 'les droits rwx\nqui demande ?', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'profile', x: 370, y: 20, w: 150, h: 44, text: 'le profil\nquel programme ?', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'file', x: 545, y: 20, w: 125, h: 44, text: 'patients.csv\noui, oui', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'denied', x: 370, y: 136, w: 150, h: 44, text: '/etc/shadow\noui, non : refusé', fill: '#fbe9e7', stroke: '#b3261e' },
    ],
    arrows: [
      { from: 'program', to: 'rights' },
      { from: 'rights', to: 'profile' },
      { from: 'profile', to: 'file' },
      { from: 'profile', to: 'denied', vertical: true },
    ],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
