export const PROJECT_NAME = 'Securiser un serveur Linux de zero a heros - Clinique des Tilleuls';

export const DOMAIN = 'tilleuls.lan';

export const TILLEULS = {
  router: { name: 'R-TILLEULS', offices: '192.168.10.1', servers: '192.168.20.1', internet: '203.0.113.1', mask: '255.255.255.0' },
  offices: { prefix: 24, switch: '192.168.10.2', admin: '192.168.10.10', reception: '192.168.10.20' },
  servers: { prefix: 24, switch: '192.168.20.2', clinic: '192.168.20.10', backup: '192.168.20.20' },
  internet: { prefix: 24, attacker: '203.0.113.66', laptop: '203.0.113.50' },
  tunnel: { prefix: 24, server: '10.8.0.1', laptop: '10.8.0.2' },
} as const;

export const ROOT_PASSWORD = 'tilleuls';

export const STAFF = [
  { login: 'camille', fullName: 'Camille Roussel', password: 'Camille2024', groups: ['sudo', 'veto'] },
  { login: 'julien', fullName: 'Julien Mercier', password: 'chaton', groups: ['veto'] },
  { login: 'stagiaire', fullName: 'Stagiaire ete 2023', password: 'stagiaire', groups: ['veto'] },
] as const;

export const CLINIC_DEVICES = [
  'R-TILLEULS', 'SW-POSTES', 'SW-SERVEURS', 'PC-ADMIN', 'PC-ACCUEIL', 'SRV-TILLEULS', 'SRV-SAUVEGARDE', 'PC-PIRATE',
] as const;

export const TELEWORK_DEVICES = ['SW-INTERNET', 'PORTABLE-CAMILLE'] as const;

export const CLINIC_LINKS = 7;
