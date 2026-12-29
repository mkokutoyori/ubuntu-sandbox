export const PROJECT_NAME = 'La PKI de zero a heros - Fruitiere de Combelune';

export const DOMAIN = 'combelune.example';

export const COMBELUNE = {
  router: { name: 'R-COMBELUNE', offices: '192.168.50.1', servers: '192.168.60.1', internet: '203.0.113.1', mask: '255.255.255.0' },
  offices: { prefix: 24, switch: '192.168.50.2', admin: '192.168.50.10', blanche: '192.168.50.20' },
  servers: { prefix: 24, switch: '192.168.60.2', authority: '192.168.60.10', web: '192.168.60.20', domain: '192.168.60.30' },
  internet: { prefix: 24, pasture: '203.0.113.20', client: '203.0.113.50', forger: '203.0.113.66' },
} as const;

export const COMBELUNE_DEVICES = [
  'R-COMBELUNE', 'R-ALPAGE', 'SW-BUREAUX', 'SW-SERVEURS', 'SW-INTERNET',
  'PC-ADMIN', 'PC-BLANCHE', 'SRV-AC', 'SRV-WEB', 'SRV-DOMAINE', 'AC-RACINE', 'PC-CLIENT', 'PC-FAUSSAIRE',
] as const;

export const OFFLINE_DEVICE = 'AC-RACINE';
