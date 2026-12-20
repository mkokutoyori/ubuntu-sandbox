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
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), svg);
