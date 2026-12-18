import { REFUGE } from './plan';

const OWNER = REFUGE.user;

export const SCHEMA_SCRIPT = [
  'SET ECHO OFF',
  `CREATE TABLESPACE ${REFUGE.tablespace} DATAFILE '${REFUGE.datafile}' SIZE 50M;`,
  `CREATE USER ${OWNER} IDENTIFIED BY "${REFUGE.password}" DEFAULT TABLESPACE ${REFUGE.tablespace} QUOTA UNLIMITED ON ${REFUGE.tablespace};`,
  `GRANT CREATE SESSION, CREATE TABLE, CREATE SEQUENCE, CREATE VIEW TO ${OWNER};`,
  `CREATE TABLE ${OWNER}.especes (espece_id NUMBER PRIMARY KEY, nom VARCHAR2(15) NOT NULL);`,
  `CREATE TABLE ${OWNER}.animaux (animal_id NUMBER PRIMARY KEY, nom VARCHAR2(15) NOT NULL, espece_id NUMBER NOT NULL REFERENCES ${OWNER}.especes (espece_id), arrivee DATE NOT NULL, statut VARCHAR2(10) NOT NULL);`,
  `CREATE TABLE ${OWNER}.adoptants (adoptant_id NUMBER PRIMARY KEY, nom VARCHAR2(25) NOT NULL, ville VARCHAR2(15));`,
  `CREATE TABLE ${OWNER}.adoptions (adoption_id NUMBER PRIMARY KEY, animal_id NUMBER NOT NULL REFERENCES ${OWNER}.animaux (animal_id), adoptant_id NUMBER NOT NULL REFERENCES ${OWNER}.adoptants (adoptant_id), jour DATE NOT NULL, frais NUMBER(6,2));`,
  `CREATE TABLE ${OWNER}.dons (don_id NUMBER PRIMARY KEY, donateur VARCHAR2(25) NOT NULL, montant NUMBER(8,2) NOT NULL, jour DATE NOT NULL);`,
  'EXIT',
].join('\n');

const SPECIES: readonly (readonly [number, string])[] = [
  [1, 'Chien'], [2, 'Chat'], [3, 'Lapin'], [4, 'Furet'], [5, 'Perroquet'],
];

const ANIMALS: readonly (readonly [number, string, number, string, string])[] = [
  [1, 'Rex', 1, '2026-01-04', 'ADOPTE'],
  [2, 'Minouche', 2, '2026-01-09', 'ADOPTE'],
  [3, 'Caramel', 3, '2026-01-15', 'PRESENT'],
  [4, 'Filou', 4, '2026-01-21', 'PRESENT'],
  [5, 'Coco', 5, '2026-02-02', 'PRESENT'],
  [6, 'Pirate', 2, '2026-02-08', 'ADOPTE'],
  [7, 'Bella', 1, '2026-02-14', 'PRESENT'],
  [8, 'Gribouille', 2, '2026-02-20', 'SOINS'],
  [9, 'Noisette', 3, '2026-03-01', 'PRESENT'],
  [10, 'Oscar', 1, '2026-03-07', 'ADOPTE'],
  [11, 'Plume', 2, '2026-03-12', 'PRESENT'],
  [12, 'Tornade', 1, '2026-03-19', 'SOINS'],
];

const ADOPTERS: readonly (readonly [number, string, string])[] = [
  [1, 'Claire Fontaine', 'Rennes'],
  [2, 'Moussa Diallo', 'Nantes'],
  [3, 'Julie Lambert', 'Angers'],
  [4, 'Hugo Leroy', 'Rennes'],
];

const ADOPTIONS: readonly (readonly [number, number, number, string, number])[] = [
  [1, 1, 1, '2026-02-01', 150],
  [2, 2, 2, '2026-02-11', 90],
  [3, 6, 3, '2026-03-02', 90],
  [4, 10, 4, '2026-03-25', 150],
];

const DONATIONS: readonly (readonly [number, string, number, string])[] = [
  [1, 'Boulangerie Le Fournil', 200, '2026-01-10'],
  [2, 'Anonyme', 50, '2026-01-28'],
  [3, 'Ecole Jules Verne', 120.5, '2026-02-17'],
  [4, 'Claire Fontaine', 30, '2026-03-03'],
  [5, 'Mairie de Rennes', 1500, '2026-03-20'],
];

const day = (iso: string): string => `DATE '${iso}'`;

export const SEED_SCRIPT = [
  'SET ECHO OFF',
  ...SPECIES.map(([id, name]) => `INSERT INTO ${OWNER}.especes VALUES (${id}, '${name}');`),
  ...ANIMALS.map(([id, name, species, arrival, status]) => `INSERT INTO ${OWNER}.animaux VALUES (${id}, '${name}', ${species}, ${day(arrival)}, '${status}');`),
  ...ADOPTERS.map(([id, name, city]) => `INSERT INTO ${OWNER}.adoptants VALUES (${id}, '${name}', '${city}');`),
  ...ADOPTIONS.map(([id, animal, adopter, when, fee]) => `INSERT INTO ${OWNER}.adoptions VALUES (${id}, ${animal}, ${adopter}, ${day(when)}, ${fee});`),
  ...DONATIONS.map(([id, donor, amount, when]) => `INSERT INTO ${OWNER}.dons VALUES (${id}, '${donor}', ${amount}, ${day(when)});`),
  'COMMIT;',
  'EXIT',
].join('\n');
