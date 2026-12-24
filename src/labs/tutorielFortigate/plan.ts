export const PROJECT_NAME = 'FortiGate de zero a heros - Campus';

export const CAMPUS = {
  wan: { fortigate: '203.0.113.2', gateway: '203.0.113.1', mask: '255.255.255.252', prefix: 30, network: '203.0.113.0' },
  internet: { address: '198.51.100.10', gateway: '198.51.100.1', prefix: 24 },
  lan: { network: '192.168.10.0', mask: '255.255.255.0', prefix: 24, gateway: '192.168.10.1', admin: '192.168.10.10', compta: '192.168.10.11' },
  dmz: { network: '192.168.20.0', mask: '255.255.255.0', prefix: 24, gateway: '192.168.20.1', web: '192.168.20.10' },
  valmont: { fortigate: '203.0.113.6', gateway: '203.0.113.5', mask: '255.255.255.252', network: '10.50.0.0', lanGateway: '10.50.0.1', host: '10.50.0.10', prefix: 24 },
  portable: { address: '203.0.113.10', prefix: 30, gateway: '203.0.113.9', mask: '255.255.255.252' },
  portableWindows: { address: '203.0.113.14', prefix: 30, gateway: '203.0.113.13', mask: '255.255.255.252' },
  dns: '8.8.8.8',
} as const;

export const CAMPUS_DEVICES = ['FGT-01', 'R-ISP', 'INTERNET', 'SW-LAN', 'PC-ADMIN', 'PC-COMPTA', 'SRV-WEB', 'PC-SALLE', 'FGT-02', 'PC-VALMONT', 'PORTABLE', 'SW-OPERATEUR', 'PORTABLE-WIN'] as const;
