export const PROJECT_NAME = 'Syslog de zero a heros - Brulerie Mirabelle';

export const DOMAIN = 'mirabelle.lan';

export const BRULERIE = {
  router: { name: 'R-MIRABELLE', offices: '192.168.10.1', servers: '192.168.50.1', mask: '255.255.255.0' },
  offices: { prefix: 24, switch: '192.168.10.2', admin: '192.168.10.20', compta: '192.168.10.21' },
  servers: { prefix: 24, switch: '192.168.50.2', logs: '192.168.50.10', web: '192.168.50.20', files: '192.168.50.30' },
} as const;

export const WEBMASTER = { login: 'margot', fullName: 'Margot Lefort', password: 'Arabica-Moka-1904' } as const;

export const BRULERIE_DEVICES = [
  'R-MIRABELLE', 'SW-BUREAU', 'SW-SERVEURS', 'PC-ADMIN', 'PC-COMPTA', 'SRV-LOGS', 'SRV-WEB', 'SRV-FICHIERS',
] as const;

export const BRULERIE_LINKS = 7;

export const POSH_SYSLOG = { name: 'Posh-SYSLOG', version: '4.1.5', folder: 'C:\\Program Files\\PowerShell\\Modules\\Posh-SYSLOG\\4.1.5' } as const;
