export const PROJECT_NAME = 'Cisco de zero a heros - Le Musee des Automates';

export const MUSEUM = {
  mask: '255.255.255.0',
  flat: { network: '192.168.1.0', gateway: '192.168.1.1', core: '192.168.1.2', welcome: '192.168.1.3', workshop: '192.168.1.4', admin: '192.168.1.10', server: '192.168.1.20', tickets: '192.168.1.30', direction: '192.168.1.40', visitor: '192.168.1.50' },
  operator: { museumSide: '203.0.113.1', museum: '203.0.113.2', backup: '203.0.113.3', museumMask: '255.255.255.248', reserveSide: '203.0.113.17', reserve: '203.0.113.18', reserveMask: '255.255.255.252', webSide: '198.51.100.1', web: '198.51.100.10' },
  tickets: { vlan: 10, network: '10.1.10.0', gateway: '10.1.10.1' },
  direction: { vlan: 20, network: '10.1.20.0', gateway: '10.1.20.1' },
  visitors: { vlan: 40, network: '10.1.40.0', gateway: '10.1.40.1' },
  servers: { vlan: 50, network: '10.1.50.0', gateway: '10.1.50.1', server: '10.1.50.20' },
  admin: { vlan: 99, network: '10.1.99.0', gateway: '10.1.99.1', welcome: '10.1.99.3', workshop: '10.1.99.4', station: '10.1.99.10' },
  transit: { vlan: 100, network: '10.1.100.0', core: '10.1.100.1', router: '10.1.100.2', backup: '10.1.100.3', virtual: '10.1.100.6', mask: '255.255.255.248' },
  fibre: { network: '10.0.0.0', museum: '10.0.0.1', reserve: '10.0.0.2', mask: '255.255.255.252' },
  parking: { vlan: 999 },
  reserve: { network: '10.2.0.0', gateway: '10.2.0.1', desk: '10.2.0.10' },
  internet: { as: 64510, exchange: '198.18.0.3' },
  firstOperator: { as: 64501, exchange: '198.18.0.1', block: '203.0.113.0' },
  secondOperator: { as: 64502, exchange: '198.18.0.2', block: '198.18.2.0', museumSide: '198.19.2.1', museum: '198.19.2.2', museumMask: '255.255.255.252' },
  owned: { as: 64500, network: '192.0.2.0', main: '192.0.2.1', backup: '192.0.2.2' },
} as const;

export const BOOK_OPENS_AT = Date.UTC(2027, 0, 4, 7, 30);

export const MUSEUM_DEVICES = [
  'R-FAI', 'SW-OPERATEUR', 'SRV-INTERNET',
  'R-ORVALLE', 'R-SECOURS', 'SW-COEUR', 'SW-ACCUEIL', 'SW-ATELIER',
  'PC-RESEAU', 'SRV-MUSEE', 'PC-BILLETTERIE', 'PC-DIRECTION', 'PC-VISITEUR', 'PC-INTRUS',
  'R-RESERVES', 'SW-RESERVES', 'PC-RESERVES',
] as const;

export const MUSEUM_LINKS = 20;
