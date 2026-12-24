import { ACCOUNTS_LAB, APPLICATION_SCRIPT, HOSTS, STARTING_LAB } from './plan';

export interface LabCheck {
  readonly device: string;
  readonly command: string;
  readonly expects: readonly RegExp[];
  readonly forbids?: readonly RegExp[];
}

const ORA = HOSTS.oracle.device;
const NO_LOSS = /(?<!\d)0% packet loss/;

export const asSysdba = (...statements: readonly string[]): string => `su - oracle -c "sqlplus -s / as sysdba" <<'SQL'\nSET HEADING OFF FEEDBACK OFF\n${statements.join('\n')}\nSQL`;
export const asUser = (logon: string, ...statements: readonly string[]): string => `sqlplus -s ${logon} <<'SQL'\nSET HEADING OFF FEEDBACK OFF\n${statements.join('\n')}\nSQL`;

const HOTEL_IS_OPEN: readonly LabCheck[] = [
  { device: HOSTS.admin.device, command: 'ping -c 2 srv-ora', expects: [NO_LOSS] },
  { device: HOSTS.vault.device, command: 'ping -c 2 srv-ora', expects: [NO_LOSS] },
  { device: ORA, command: asSysdba('SELECT name, open_mode FROM v$database;', 'SELECT COUNT(*) FROM hotel.reservations;'), expects: [/ORCL\s+READ WRITE/, /^\s+8$/m] },
];

export const LAB_HEALTH: Readonly<Record<string, readonly LabCheck[]>> = {
  [STARTING_LAB]: [
    ...HOTEL_IS_OPEN,
    { device: HOSTS.application.device, command: APPLICATION_SCRIPT, expects: [/^Marc Lefort\s+101/m] },
    { device: HOSTS.visitor.device, command: asUser(`tom/tom@${HOSTS.oracle.address}:1521/ORCL`, 'SELECT nom, carte FROM hotel.clients;'), expects: [/^Anne Dupin\s+4970-1012-3456-7890$/m] },
    { device: ORA, command: asSysdba("SELECT username FROM dba_users WHERE username IN ('SCOTT','HR','FCUBSLIVE');"), expects: [/^SCOTT$/m], forbids: [/^HR$/m, /^FCUBSLIVE$/m] },
  ],
  [ACCOUNTS_LAB]: [
    ...HOTEL_IS_OPEN,
    { device: HOSTS.application.device, command: APPLICATION_SCRIPT, expects: [/^Marc Lefort\s+101/m] },
    { device: ORA, command: asSysdba("SELECT username, account_status FROM dba_users WHERE username IN ('SCOTT','TOM');"), expects: [/^TOM\s*\n?\s*LOCKED/m], forbids: [/^SCOTT/m] },
    { device: ORA, command: asSysdba('CONNECT karim/"Neige-Bleue-26"', 'SELECT COUNT(*) FROM hotel.chambres;', 'SELECT * FROM hotel.factures;'), expects: [/^\s+8$/m, /ORA-00942/] },
  ],
};
