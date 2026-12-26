export const PROJECT_NAME = 'Administrer et securiser un serveur Windows de zero a heros - Cabinet Arpege';

export const BOOK_OPENS_AT = Date.UTC(2026, 11, 21, 8, 10);

export const DOMAIN = 'arpege.lan';

export const ARPEGE = {
  router: { name: 'R-ARPEGE', offices: '192.168.10.1', servers: '192.168.20.1', internet: '203.0.113.1', mask: '255.255.255.0' },
  offices: { prefix: 24, switch: '192.168.10.2', admin: '192.168.10.10', accounting: '192.168.10.20' },
  servers: { prefix: 24, switch: '192.168.20.2', windows: '192.168.20.10', backup: '192.168.20.20', controller: '192.168.20.30' },
  internet: { prefix: 24, attacker: '203.0.113.66' },
} as const;

export const ADMINISTRATOR_PASSWORD = 'Arpege2020';

export const ARPEGE_DEVICES = [
  'R-ARPEGE', 'SW-POSTES', 'SW-SERVEURS', 'PC-ADMIN', 'PC-COMPTA', 'SRV-ARPEGE', 'SRV-SAUVEGARDE', 'PC-PIRATE',
] as const;

export const ARPEGE_DOMAIN_DEVICES = [...ARPEGE_DEVICES, 'SRV-DOMAINE'] as const;

export const ARPEGE_LINKS = 7;

export const STAFF = [
  { login: 'marie', fullName: 'Marie Lefort', password: 'Compta2020', description: 'Comptable', groups: ['Administrators'] },
  { login: 'paul', fullName: 'Paul Garnier', password: 'azerty', description: 'Collaborateur', groups: [] },
  { login: 'stagiaire', fullName: 'Stagiaire ete 2023', password: 'stagiaire', description: 'Compte oublie', groups: ['Administrators'] },
] as const;

export const HARDENED_PASSWORDS = {
  administrator: 'Le-coffre-du-cabinet-est-ferme-2024',
  technician: 'Cle-du-placard-a-balais-42',
  marie: 'Trois-cafes-sans-sucre!',
  paul: 'Le-chat-de-Marie-dort!',
  julien: 'Des-velos-pour-tous-2024',
  sophie: 'Un-bureau-pres-de-la-fenetre!',
} as const;

export const DOMAIN_PASSWORDS = {
  administrator: 'Une-clef-pour-tout-le-cabinet!',
  restoration: 'Dans-le-coffre-et-nulle-part-ailleurs',
  domainAdministrator: 'Rien-que-pour-le-domaine-2026',
  support: 'La-trousse-du-depanneur-7',
} as const;
