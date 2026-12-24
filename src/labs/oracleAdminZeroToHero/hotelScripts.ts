import { APPLICATION_SCRIPT, HOSTS, HOTEL } from './plan';

const OWNER = HOTEL.user;

export const SCHEMA_SCRIPT = [
  'SET ECHO OFF',
  `CREATE TABLESPACE ${HOTEL.tablespace} DATAFILE '${HOTEL.datafile}' SIZE 20M;`,
  `CREATE USER ${OWNER} IDENTIFIED BY ${HOTEL.password} DEFAULT TABLESPACE ${HOTEL.tablespace} QUOTA UNLIMITED ON ${HOTEL.tablespace};`,
  `GRANT CONNECT, RESOURCE, CREATE VIEW TO ${OWNER};`,
  `CREATE TABLE ${OWNER}.chambres (chambre_id NUMBER PRIMARY KEY, categorie VARCHAR2(12) NOT NULL, prix_nuit NUMBER(6,2) NOT NULL);`,
  `CREATE TABLE ${OWNER}.clients (client_id NUMBER PRIMARY KEY, nom VARCHAR2(20) NOT NULL, courriel VARCHAR2(28), carte VARCHAR2(19));`,
  `CREATE TABLE ${OWNER}.reservations (reservation_id NUMBER PRIMARY KEY, client_id NUMBER NOT NULL REFERENCES ${OWNER}.clients (client_id), chambre_id NUMBER NOT NULL REFERENCES ${OWNER}.chambres (chambre_id), arrivee DATE NOT NULL, nuits NUMBER(3) NOT NULL);`,
  `CREATE TABLE ${OWNER}.factures (facture_id NUMBER PRIMARY KEY, reservation_id NUMBER NOT NULL REFERENCES ${OWNER}.reservations (reservation_id), montant NUMBER(8,2) NOT NULL, payee CHAR(1) NOT NULL);`,
  `CREATE TABLE ${OWNER}.employes (employe_id NUMBER PRIMARY KEY, nom VARCHAR2(20) NOT NULL, service VARCHAR2(12) NOT NULL, salaire NUMBER(7,2) NOT NULL, compte VARCHAR2(12));`,
  'EXIT',
].join('\n');

const ROOMS: readonly (readonly [number, string, number])[] = [
  [101, 'SIMPLE', 68], [102, 'SIMPLE', 68], [103, 'DOUBLE', 92], [104, 'DOUBLE', 92],
  [201, 'DOUBLE', 98], [202, 'DOUBLE', 98], [203, 'FAMILLE', 135], [301, 'SUITE', 210],
];

const GUESTS: readonly (readonly [number, string, string, string])[] = [
  [1, 'Anne Dupin', 'anne.dupin@exemple.fr', '4970-1012-3456-7890'],
  [2, 'Paul Roche', 'paul.roche@exemple.fr', '4970-2023-4567-8901'],
  [3, 'Ines Moreau', 'ines.moreau@exemple.fr', '4970-3034-5678-9012'],
  [4, 'Marc Lefort', 'marc.lefort@exemple.fr', '4970-4045-6789-0123'],
  [5, 'Sofia Rossi', 'sofia.rossi@exemple.it', '4970-5056-7890-1234'],
  [6, 'Jean Petit', 'jean.petit@exemple.fr', '4970-6067-8901-2345'],
];

const BOOKINGS: readonly (readonly [number, number, number, string, number])[] = [
  [1, 1, 301, '2026-12-24', 5],
  [2, 2, 103, '2026-12-26', 2],
  [3, 3, 203, '2026-12-27', 7],
  [4, 4, 101, '2026-12-28', 1],
  [5, 5, 201, '2026-12-28', 4],
  [6, 6, 102, '2026-12-29', 2],
  [7, 1, 301, '2027-02-13', 7],
  [8, 2, 104, '2027-03-05', 2],
];

const EMPLOYEES: readonly (readonly [number, string, string, number, string | null])[] = [
  [1, 'Odile Sapin', 'DIRECTION', 4200, 'ODILE'],
  [2, 'Karim Benali', 'RECEPTION', 2100, 'KARIM'],
  [3, 'Lucie Martin', 'COMPTA', 2600, 'LUCIE'],
  [4, 'Nadia Costa', 'RECEPTION', 2050, null],
  [5, 'Bruno Faure', 'CUISINE', 2450, null],
];

const day = (iso: string): string => `DATE '${iso}'`;
const text = (value: string | null): string => (value === null ? 'NULL' : `'${value}'`);
const priceOf = (roomId: number): number => ROOMS.find(([id]) => id === roomId)![2];
const PAID_INVOICES = 2;

export const SEED_SCRIPT = [
  'SET ECHO OFF',
  ...ROOMS.map(([id, category, price]) => `INSERT INTO ${OWNER}.chambres VALUES (${id}, '${category}', ${price});`),
  ...GUESTS.map(([id, name, mail, card]) => `INSERT INTO ${OWNER}.clients VALUES (${id}, '${name}', '${mail}', '${card}');`),
  ...BOOKINGS.map(([id, guest, room, arrival, nights]) => `INSERT INTO ${OWNER}.reservations VALUES (${id}, ${guest}, ${room}, ${day(arrival)}, ${nights});`),
  ...BOOKINGS.slice(0, 5).map(([id, , room, , nights]) => `INSERT INTO ${OWNER}.factures VALUES (${id}, ${id}, ${priceOf(room) * nights}, '${id <= PAID_INVOICES ? 'O' : 'N'}');`),
  ...EMPLOYEES.map(([id, name, service, salary, account]) => `INSERT INTO ${OWNER}.employes VALUES (${id}, '${name}', '${service}', ${salary}, ${text(account)});`),
  'COMMIT;',
  'EXIT',
].join('\n');

const SAMPLE_SCHEMAS_LEFT_OUT = ['hr', 'fcubslive'];

export const NEGLECTED_ACCOUNTS_SCRIPT = [
  'SET ECHO OFF',
  ...SAMPLE_SCHEMAS_LEFT_OUT.map((schema) => `DROP USER ${schema} CASCADE;`),
  'CREATE USER odile IDENTIFIED BY sapin DEFAULT TABLESPACE users;',
  'GRANT CREATE SESSION, SELECT ANY TABLE TO odile;',
  'CREATE USER karim IDENTIFIED BY karim DEFAULT TABLESPACE users;',
  'GRANT CREATE SESSION, SELECT ANY TABLE, UPDATE ANY TABLE TO karim;',
  'CREATE USER lucie IDENTIFIED BY compta DEFAULT TABLESPACE users;',
  'GRANT CREATE SESSION, SELECT ANY TABLE TO lucie;',
  'CREATE USER tom IDENTIFIED BY tom DEFAULT TABLESPACE users;',
  'GRANT DBA TO tom;',
  `GRANT SELECT ON ${OWNER}.employes TO PUBLIC;`,
  'EXIT',
].join('\n');

export const APPLICATION_BODY = [
  '#!/bin/bash',
  `# ${APPLICATION_SCRIPT} : la liste des arrivees, affichee a la reception`,
  `sqlplus -s ${HOTEL.user}/${HOTEL.password}@${HOSTS.oracle.hostname}:1521/ORCL <<'SQL'`,
  'SET LINESIZE 80 PAGESIZE 50',
  "SELECT c.nom, r.chambre_id, r.arrivee, r.nuits FROM reservations r JOIN clients c ON c.client_id = r.client_id WHERE r.arrivee >= DATE '2026-12-28' ORDER BY r.arrivee, r.chambre_id;",
  'SQL',
].join('\n');
