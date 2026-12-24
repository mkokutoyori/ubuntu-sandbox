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
  clairval: topology({
    width: 640, height: 400,
    zones: [
      { x: 10, y: 10, w: 250, h: 100, label: 'Internet et opérateur', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 470, y: 95, w: 160, h: 190, label: 'DMZ', fill: '#fff1e0', stroke: '#e0a96b' },
      { x: 10, y: 285, w: 440, h: 110, label: 'Un VLAN par population', fill: '#eef7e8', stroke: '#9cc37f' },
    ],
    nodes: [
      { id: 'SITES', kind: 'cloud', x: 25, y: 35, sub: '198.51.100.0/24' },
      { id: 'R-OPC', kind: 'router', x: 170, y: 40, sub: 'opérateur' },
      { id: 'FGT-CLV', kind: 'firewall', x: 290, y: 120, sub: 'FortiGate' },
      { id: 'SW-CLV', kind: 'switch', x: 200, y: 205, sub: 'commutateur Cisco' },
      { id: 'SW-DMZ', kind: 'switch', x: 485, y: 125, sub: 'commutateur' },
      { id: 'SRV-RDV', kind: 'server', x: 485, y: 205, sub: '172.16.60.10' },
      { id: 'SRV-DOC', kind: 'server', x: 560, y: 205, sub: '172.16.60.20' },
      { id: 'PC-GUICHET', kind: 'pc', x: 25, y: 310, sub: 'VLAN 10' },
      { id: 'PC-CONSEIL', kind: 'pc', x: 135, y: 310, sub: 'VLAN 40' },
      { id: 'PC-VISITEUR', kind: 'pc', x: 245, y: 310, sub: 'VLAN 20' },
      { id: 'SRV-AD', kind: 'server', x: 360, y: 310, sub: 'VLAN 30' },
    ],
    links: [
      { from: 'SITES', to: 'R-OPC' },
      { from: 'R-OPC', to: 'FGT-CLV', toLabel: 'wan1' },
      { from: 'FGT-CLV', to: 'SW-CLV', fromLabel: 'port1', toLabel: 'trunk' },
      { from: 'FGT-CLV', to: 'SW-DMZ', fromLabel: 'port2' },
      { from: 'SW-DMZ', to: 'SRV-RDV' },
      { from: 'SW-DMZ', to: 'SRV-DOC' },
      { from: 'SW-CLV', to: 'PC-GUICHET' },
      { from: 'SW-CLV', to: 'PC-CONSEIL' },
      { from: 'SW-CLV', to: 'PC-VISITEUR' },
      { from: 'SW-CLV', to: 'SRV-AD' },
    ],
  }),
  siege: topology({
    width: 640, height: 430,
    zones: [
      { x: 150, y: 10, w: 340, h: 180, label: 'Internet et opérateurs', fill: '#f2f5f9', stroke: '#a9bad0' },
      { x: 10, y: 315, w: 250, h: 110, label: 'Siège', fill: '#eef7e8', stroke: '#9cc37f' },
      { x: 275, y: 315, w: 160, h: 110, label: 'Serveurs publics', fill: '#fff1e0', stroke: '#e0a96b' },
      { x: 450, y: 315, w: 180, h: 110, label: 'Filiale hébergée', fill: '#f3ecfa', stroke: '#b39ad0' },
    ],
    nodes: [
      { id: 'EXTERNE', kind: 'cloud', x: 395, y: 25, sub: '198.51.100.50' },
      { id: 'SW-ECH', kind: 'switch', x: 280, y: 35, sub: "point d'échange" },
      { id: 'R-OPN', kind: 'router', x: 175, y: 105, sub: 'AS 64501' },
      { id: 'R-OPS', kind: 'router', x: 390, y: 105, sub: 'AS 64502' },
      { id: 'FGT-SRG', kind: 'firewall', x: 285, y: 200, sub: 'AS 64500' },
      { id: 'SW-SRG', kind: 'switch', x: 90, y: 205, sub: 'commutateur' },
      { id: 'PC-SRG', kind: 'pc', x: 25, y: 340, sub: '10.70.10.10' },
      { id: 'SRV-SUP', kind: 'server', x: 155, y: 340, sub: '10.70.10.20' },
      { id: 'SRV-PUB', kind: 'server', x: 310, y: 340, sub: '203.0.113.10 (port2)' },
      { id: 'PC-FILIALE', kind: 'pc', x: 495, y: 340, sub: '10.80.10.10' },
    ],
    links: [
      { from: 'EXTERNE', to: 'SW-ECH' },
      { from: 'SW-ECH', to: 'R-OPN' },
      { from: 'SW-ECH', to: 'R-OPS' },
      { from: 'R-OPN', to: 'FGT-SRG', toLabel: 'wan1' },
      { from: 'R-OPS', to: 'FGT-SRG', toLabel: 'wan2' },
      { from: 'FGT-SRG', to: 'SW-SRG', fromLabel: 'port1' },
      { from: 'FGT-SRG', to: 'SRV-PUB' },
      { from: 'FGT-SRG', to: 'PC-FILIALE', fromLabel: 'port3' },
      { from: 'SW-SRG', to: 'PC-SRG' },
      { from: 'SW-SRG', to: 'SRV-SUP' },
    ],
  }),
  'inspection-ssl': boxes({
    width: 640, height: 130,
    items: [
      { id: 'poste', x: 10, y: 35, w: 120, h: 60, text: 'PC-GUICHET\nvoit « FortiGate CA »', fill: '#eef7e8', stroke: '#3f7d20' },
      { id: 'fgt', x: 250, y: 20, w: 140, h: 90, text: 'FortiGate\nle contenu est en clair\nantivirus, filtres…', fill: '#fdecea', stroke: '#c0392b' },
      { id: 'site', x: 510, y: 35, w: 120, h: 60, text: 'Le site\nautorité publique', fill: '#e8f1fb', stroke: '#2f6fb0' },
    ],
    arrows: [
      { from: 'poste', to: 'fgt', label: 'tunnel chiffré n° 1' },
      { from: 'fgt', to: 'site', label: 'tunnel chiffré n° 2' },
    ],
  }),
};

for (const [name, svg] of Object.entries(figures)) writeFileSync(join(here, `${name}.svg`), `${svg}\n`);
