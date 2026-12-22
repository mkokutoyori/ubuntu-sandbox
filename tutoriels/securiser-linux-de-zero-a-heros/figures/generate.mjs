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
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
