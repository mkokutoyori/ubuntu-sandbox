export const PROJECT_NAME = 'IPsec de zero a heros - Les Moulins de Treval';

const POINT_TO_POINT = '255.255.255.252';
const LAN_MASK = '255.255.255.0';

export const MILLS = {
  pointToPointMask: POINT_TO_POINT,
  lanMask: LAN_MASK,
  core: { west: '198.18.0.1', east: '198.18.0.2', north: '198.18.0.3', listener: '198.18.0.9', mask: LAN_MASK, prefix: 24 },
  treval: { subnet: '203.0.113.0', public: '203.0.113.2', gateway: '203.0.113.1', network: '10.10.0.0', lanGateway: '10.10.0.1', desk: '10.10.0.10', server: '10.10.0.20' },
  hotel: { subnet: '203.0.113.4', public: '203.0.113.6', gateway: '203.0.113.5', lanGateway: '192.168.1.1', windows: '192.168.1.20', linux: '192.168.1.21' },
  extranet: { subnet: '203.0.113.20', public: '203.0.113.22', gateway: '203.0.113.21', prefix: 30 },
  kermaric: { subnet: '203.0.113.8', public: '203.0.113.10', gateway: '203.0.113.9', network: '10.20.0.0', lanGateway: '10.20.0.1', desk: '10.20.0.10' },
  ancelin: { subnet: '203.0.113.12', public: '203.0.113.14', gateway: '203.0.113.13', network: '10.30.0.0', lanGateway: '10.30.0.1', desk: '10.30.0.10' },
  brezac: { subnet: '203.0.113.16', public: '203.0.113.18', gateway: '203.0.113.17', network: '10.40.0.0', lanGateway: '10.40.0.1', server: '10.40.0.10' },
} as const;

export const BOOK_OPENS_AT = Date.UTC(2026, 11, 28, 7, 30);

export const SALES_ACCOUNT = { login: 'yannick', password: 'Froment1902' } as const;

export const RECIPE_FILE = 'recette-farine-de-treval.txt';
export const RECIPE = [
  'FARINE DE TREVAL - recette de 1902 - CONFIDENTIEL',
  'Froment tendre de Kermaric ........ 70 %',
  "Petit epeautre d'Ancelin .......... 22 %",
  'Seigle de Brezac ..................  8 %',
  'Le secret : torrefier le seigle 12 minutes a 160 degres.',
].join('\n');

export const MILLS_DEVICES = [
  'R-OUEST', 'R-NORD', 'R-EST', 'COEUR', 'ECOUTE',
  'FGT-TREVAL', 'SW-TREVAL', 'PC-DIRECTION', 'SRV-ERP',
  'SRV-EXTRANET',
  'BOX-HOTEL', 'SW-HOTEL', 'NOMADE-WIN', 'NOMADE-LNX',
  'R-KERMARIC', 'PC-KERMARIC',
  'R-ANCELIN', 'PC-ANCELIN',
  'GW-BREZAC', 'SRV-LABO',
] as const;

export const MILLS_LINKS = 19;
