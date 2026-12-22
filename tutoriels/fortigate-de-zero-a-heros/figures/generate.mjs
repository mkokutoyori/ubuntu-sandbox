import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { topology, boxes } from '../../../scripts/tutorial-pdf/diagram.mjs';

const here = dirname(fileURLToPath(import.meta.url));

const figures = {
  campus: topology({
    width: 640, height: 385,
    zones: [
      { x: 118, y: 10, w: 267, h: 108, label: 'Opérateur', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 340, y: 150, w: 290, h: 170, label: "Réseau de l'agence" },
    ],
    nodes: [
      { id: 'INTERNET', kind: 'cloud', x: 440, y: 30, sub: '198.51.100.10' },
      { id: 'R-ISP', kind: 'router', x: 255, y: 40, sub: 'routeur opérateur' },
      { id: 'FGT-01', kind: 'firewall', x: 255, y: 180, sub: 'FortiGate' },
      { id: 'SW-LAN', kind: 'switch', x: 420, y: 180, sub: 'commutateur' },
      { id: 'PC-ADMIN', kind: 'pc', x: 360, y: 255, sub: '192.168.10.10' },
      { id: 'PC-COMPTA', kind: 'pc', x: 500, y: 255, sub: '192.168.10.11' },
      { id: 'SRV-WEB', kind: 'server', x: 30, y: 268, sub: '192.168.20.10' },
      { id: 'PC-SALLE', kind: 'pc', x: 150, y: 305, sub: 'salle de réunion' },
      { id: 'SW-OPERATEUR', kind: 'switch', x: 135, y: 40, sub: 'commutateur opérateur' },
      { id: 'PORTABLE', kind: 'pc', x: 20, y: 10, sub: 'Marie, sous Linux' },
      { id: 'PORTABLE-WIN', kind: 'pc', x: 20, y: 90, sub: 'Paul, sous Windows' },
      { id: 'FGT-02', kind: 'firewall', x: 135, y: 175, sub: 'agence de Valmont' },
      { id: 'PC-VALMONT', kind: 'pc', x: 20, y: 175, sub: '10.50.0.10' },
    ],
    links: [
      { from: 'INTERNET', to: 'R-ISP', toLabel: 'Gi0/1' },
      { from: 'R-ISP', to: 'FGT-01', fromLabel: 'Gi0/0', toLabel: 'wan1' },
      { from: 'FGT-01', to: 'SW-LAN', fromLabel: 'port1', toLabel: 'eth0' },
      { from: 'FGT-01', to: 'SRV-WEB', fromLabel: 'port2', toLabel: 'eth0' },
      { from: 'FGT-01', to: 'PC-SALLE', fromLabel: 'port3' },
      { from: 'R-ISP', to: 'SW-OPERATEUR', fromLabel: 'Gi0/2' },
      { from: 'SW-OPERATEUR', to: 'FGT-02' },
      { from: 'FGT-02', to: 'PC-VALMONT' },
      { from: 'SW-OPERATEUR', to: 'PORTABLE' },
      { from: 'SW-OPERATEUR', to: 'PORTABLE-WIN' },
      { from: 'SW-LAN', to: 'PC-ADMIN' },
      { from: 'SW-LAN', to: 'PC-COMPTA' },
    ],
  }),
  couches: boxes({
    width: 560, height: 190,
    items: [
      { id: 'l7', x: 20, y: 10, w: 520, h: 34, text: 'Couche 7 — Application\nla requête web, le courrier, le fichier', fill: '#fdecea', stroke: '#c0392b' },
      { id: 'l4', x: 20, y: 52, w: 520, h: 34, text: 'Couche 4 — Transport\nTCP / UDP et le numéro de port (80, 443, 22…)', fill: '#fff1e0', stroke: '#d9822b' },
      { id: 'l3', x: 20, y: 94, w: 520, h: 34, text: 'Couche 3 — Réseau\nadresses IP source et destination', fill: '#e8f1fb', stroke: '#2f6fb0' },
      { id: 'l2', x: 20, y: 136, w: 520, h: 34, text: 'Couche 2 — Liaison\nadresses MAC de deux machines voisines', fill: '#eef7e8', stroke: '#3f7d20' },
    ],
  }),
  zones: topology({
    width: 640, height: 250,
    zones: [
      { x: 10, y: 20, w: 170, h: 200, label: 'Internet', fill: '#fdecea', stroke: '#d98880' },
      { x: 450, y: 20, w: 180, h: 95, label: 'DMZ', fill: '#fff1e0', stroke: '#e0a96b' },
      { x: 450, y: 125, w: 180, h: 100, label: 'LAN', fill: '#eef7e8', stroke: '#9cc37f' },
    ],
    nodes: [
      { id: 'Clients', kind: 'cloud', x: 55, y: 80, sub: 'visiteurs, robots' },
      { id: 'FortiGate', kind: 'firewall', x: 250, y: 100, sub: 'pare-feu' },
      { id: 'Serveur web', kind: 'server', x: 500, y: 40, sub: 'exposé' },
      { id: 'Postes', kind: 'pc', x: 500, y: 140, sub: 'employés' },
    ],
    links: [
      { from: 'Clients', to: 'FortiGate', toLabel: 'autorisé : web' },
      { from: 'FortiGate', to: 'Serveur web' },
      { from: 'FortiGate', to: 'Postes', toLabel: 'LAN → sortie autorisée' },
    ],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
