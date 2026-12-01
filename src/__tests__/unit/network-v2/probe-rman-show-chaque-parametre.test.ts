/**
 * `SHOW <parametre>` de RMAN n'existait que pour quatre parametres (RETENTION POLICY, DEFAULT DEVICE TYPE, CONTROLFILE
 * AUTOBACKUP, CHANNEL) ; BACKUP OPTIMIZATION, MAXSETSIZE, EXCLUDE, COMPRESSION ALGORITHM, ENCRYPTION ALGORITHM,
 * ENCRYPTION FOR DATABASE, ARCHIVELOG DELETION POLICY, ARCHIVELOG / DATAFILE BACKUP COPIES, DEVICE TYPE et CONTROLFILE
 * AUTOBACKUP FORMAT repondaient « RMAN-01009 unknown command » alors que `SHOW ALL` les imprimait et que `CONFIGURE`
 * les acceptait. Les quatre premiers recopiaient chacun le texte de la ligne de `SHOW ALL` (deux ecritures du meme fait).
 * Corrige : une seule liste de lignes de configuration (ShowCommand.configurationLines), filtree par parametre pour
 * `SHOW x` et rendue en entier pour `SHOW ALL` ; chaque `SHOW x` imprime donc exactement la ligne de `SHOW ALL`, sans
 * pouvoir diverger apres un `CONFIGURE`.
 * Non traite : `SHOW SNAPSHOT CONTROLFILE NAME` (le parametre n'est pas modelise, TODO.md [rman]).
 *
 * Discrimine par `git stash` sur src/terminal : 12 des 15 cas tombent avant. TEMOINS : SHOW RETENTION POLICY, SHOW
 * DEFAULT DEVICE TYPE et SHOW CONTROLFILE AUTOBACKUP, deja supportes.
 *
 * Mesure sur RMAN 23.26.4 (docker exec ora, rman target /) : chaque SHOW <parametre> imprime l'en-tete « RMAN
 * configuration parameters for database with db_unique_name <NAME> are: » ; une valeur par defaut se termine par
 * « ; # default » ; SHOW EXCLUDE et SHOW CHANNEL sans rien de stocke impriment « RMAN configuration has no stored or
 * default parameters » (le simulateur inventait « CONFIGURE EXCLUDE FOR TABLESPACE TEMP; # default, cleared if
 * explicit »). Discrimine par `git stash push -- src/terminal` : les 5 cas de la section « mesure sur RMAN reel »
 * tombent ; TEMOIN : le CONFIGURE explicite d'un parametre n'a pas de marque default.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

const PARAMETERS: ReadonlyArray<readonly [string, string]> = [
  ['RETENTION POLICY', 'CONFIGURE RETENTION POLICY'],
  ['DEFAULT DEVICE TYPE', 'CONFIGURE DEFAULT DEVICE TYPE'],
  ['CONTROLFILE AUTOBACKUP', 'CONFIGURE CONTROLFILE AUTOBACKUP O'],
  ['CONTROLFILE AUTOBACKUP FORMAT', 'CONFIGURE CONTROLFILE AUTOBACKUP FORMAT'],
  ['BACKUP OPTIMIZATION', 'CONFIGURE BACKUP OPTIMIZATION'],
  ['DEVICE TYPE', 'CONFIGURE DEVICE TYPE'],
  ['DATAFILE BACKUP COPIES', 'CONFIGURE DATAFILE BACKUP COPIES'],
  ['ARCHIVELOG BACKUP COPIES', 'CONFIGURE ARCHIVELOG BACKUP COPIES'],
  ['MAXSETSIZE', 'CONFIGURE MAXSETSIZE'],
  ['ENCRYPTION FOR DATABASE', 'CONFIGURE ENCRYPTION FOR DATABASE'],
  ['ENCRYPTION ALGORITHM', 'CONFIGURE ENCRYPTION ALGORITHM'],
  ['COMPRESSION ALGORITHM', 'CONFIGURE COMPRESSION ALGORITHM'],
  ['ARCHIVELOG DELETION POLICY', 'CONFIGURE ARCHIVELOG DELETION POLICY'],
];

const configureLines = (out: string): string[] => out.split('\n').filter((line) => line.startsWith('CONFIGURE '));

describe('SHOW <parameter>', () => {
  it.each(PARAMETERS)('SHOW %s prints its line of SHOW ALL and nothing else', (parameter, prefix) => {
    const all = configureLines(rman('SHOW ALL;'));
    const single = configureLines(rman(`SHOW ${parameter};`));
    expect(single.length).toBeGreaterThan(0);
    expect(single.every((line) => line.startsWith(prefix))).toBe(true);
    expect(single.every((line) => all.includes(line))).toBe(true);
    expect(rman(`SHOW ${parameter};`)).not.toContain('RMAN-01009');
  });

  it('a SHOW follows the CONFIGURE that changed the parameter, as SHOW ALL does', () => {
    const out = rman("CONFIGURE COMPRESSION ALGORITHM 'MEDIUM';", 'SHOW COMPRESSION ALGORITHM;', 'SHOW ALL;');
    const shown = configureLines(out).filter((line) => line.includes('COMPRESSION ALGORITHM') && line.includes('AS OF RELEASE'));
    expect(shown.length).toBe(2);
    expect(shown.every((line) => line.includes("'MEDIUM'"))).toBe(true);
  });

  describe('mesure sur RMAN reel', () => {
    const header = /^RMAN configuration parameters for database with db_unique_name \w+ are:$/m;

    it('a single-parameter SHOW prints the header before its line', () => {
      expect(rman('SHOW RETENTION POLICY;')).toMatch(header);
    });

    it('a default value ends with the default mark', () => {
      expect(rman('SHOW RETENTION POLICY;')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1; # default');
      expect(rman('SHOW MAXSETSIZE;')).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
      expect(rman('SHOW BACKUP OPTIMIZATION;')).toContain('CONFIGURE BACKUP OPTIMIZATION OFF; # default');
    });

    it('witness: a value set by CONFIGURE carries no default mark', () => {
      const out = rman('CONFIGURE RETENTION POLICY TO REDUNDANCY 3;', 'SHOW RETENTION POLICY;');
      expect(out).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 3;');
      expect(out).not.toContain('REDUNDANCY 3; # default');
    });

    it('SHOW EXCLUDE with nothing stored says so and invents no line', () => {
      const out = rman('SHOW EXCLUDE;');
      expect(out).toContain('RMAN configuration has no stored or default parameters');
      expect(out).not.toContain('CONFIGURE EXCLUDE');
    });

    it('SHOW CHANNEL with nothing stored says so', () => {
      expect(rman('SHOW CHANNEL;')).toContain('RMAN configuration has no stored or default parameters');
    });

    it('witness: SHOW EXCLUDE prints a tablespace stored by CONFIGURE EXCLUDE', () => {
      expect(rman('CONFIGURE EXCLUDE FOR TABLESPACE users;', 'SHOW EXCLUDE;')).toMatch(/CONFIGURE EXCLUDE FOR TABLESPACE (users|USERS);/);
    });
  });
});
