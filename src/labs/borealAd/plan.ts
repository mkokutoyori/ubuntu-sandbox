export const PROJECT_NAME = 'Boreal Industries - Windows Server et Active Directory, siege de Paris et site de Lyon';

export const DOMAIN = 'boreal.local';
export const NETBIOS = 'BOREAL';
export const DOMAIN_PASSWORD = 'DSRM@Bor3al!';
export const ADMIN = 'Administrator';

export const PARIS = {
  site: 'Default-First-Site-Name',
  gateway: '10.30.10.1',
  network: '10.30.10.0',
  dc1: '10.30.10.10',
  fs1: '10.30.10.20',
  scope: { start: '10.30.10.100', end: '10.30.10.200' },
} as const;

export const LYON = {
  site: 'LYON',
  gateway: '10.30.20.1',
  network: '10.30.20.0',
  dc2: '10.30.20.10',
  scope: { start: '10.30.20.100', end: '10.30.20.200' },
} as const;

export const SITE_LINK = { name: 'PARIS-LYON', cost: 100, frequencyMinutes: 15 } as const;

export const OU_ROOT = 'OU=Boreal,DC=boreal,DC=local';

export interface Employee {
  readonly sam: string;
  readonly name: string;
  readonly given: string;
  readonly surname: string;
  readonly department: 'Compta' | 'RH' | 'IT';
  readonly password: string;
}

export const EMPLOYEES: readonly Employee[] = [
  { sam: 'acompta', name: 'Awa Compta', given: 'Awa', surname: 'Compta', department: 'Compta', password: 'Compta@Bor3al1!' },
  { sam: 'rrh', name: 'Rene Ressources', given: 'Rene', surname: 'Ressources', department: 'RH', password: 'Rh@Bor3al1234!' },
  { sam: 'tit', name: 'Tidiane Admin', given: 'Tidiane', surname: 'Admin', department: 'IT', password: 'It@Bor3al12345!' },
];

export const SHARES = [
  { name: 'Compta', group: 'GG-Compta', path: 'C:\\Partages\\Compta' },
  { name: 'RH', group: 'GG-RH', path: 'C:\\Partages\\RH' },
] as const;
