/**
 * Measured on RMAN 23.26.4 (docker exec ora, rman target / < script): a datafile number or a tablespace name the database does not hold is refused by BACKUP,
 * BACKUP AS COPY, BACKUP VALIDATE, RESTORE, RECOVER, VALIDATE and LIST BACKUP OF with the same stack after the banner lines: RMAN-03002 `failure of <verb> command at ...`,
 * then RMAN-20201 `datafile not found in the recovery catalog` and RMAN-06010 `error while looking up datafile: 999`, or RMAN-20202 `Tablespace not found in the
 * recovery catalog` and RMAN-06019 `could not translate tablespace name "NOSUCHTS"` (the first unknown one of a list decides). The simulator answered a successful
 * empty backup set for BACKUP DATAFILE 999 and BACKUP TABLESPACE nosuchts, "recovering datafile 999" for RECOVER, RMAN-06023 for VALIDATE and a silent "specification
 * does not match" for LIST, and printed only RMAN-06010/06019 for RESTORE.
 * With a recovery catalog connected the lookup line is wrapped: RMAN-06004 `Oracle error from recovery catalog database: RMAN-20201: datafile not found in the recovery
 * catalog` then RMAN-06010 (same for 20202 and 06019).
 * Inside a stored script the stack opens on RMAN-03015 `error occurred in stored script zz2` before the RMAN-03002 line, and no `starting full datafile backup set`
 * line precedes the failure (the lookup happens right after the channel is allocated).
 * Discriminated with `git stash push -- src/terminal`: 9 of the first 10 cases fall (before the lookup helper), and 5 of the 6 later ones (3 with a catalog, 2 in a script). WITNESS that passes either way: BACKUP DATAFILE 1 backs the file up.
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
  lab.sql(lab.dr, 'CREATE USER rman IDENTIFIED BY rman QUOTA UNLIMITED ON users;');
  lab.sql(lab.dr, 'GRANT RECOVERY_CATALOG_OWNER TO rman;');
  lab.sql(lab.dr, 'GRANT CONNECT, RESOURCE TO rman;');
  lab.rman(lab.prod, `CONNECT TARGET /;\nCONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;\nCREATE CATALOG;\nREGISTER DATABASE;`);
});

const withCatalog = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', `CONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;`, ...lines].join('\n'));

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const DATAFILE = /RMAN-03002: failure of (\w+) command at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d\nRMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/;
const TABLESPACE = /RMAN-03002: failure of (\w+) command at \d\d\/\d\d\/\d{4} \d\d:\d\d:\d\d\nRMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCHTS"/;

describe('unknown datafile or tablespace measured on RMAN 23.26', () => {
  it.each([
    ['BACKUP DATAFILE 999;', 'backup'],
    ['BACKUP DATAFILE 1,999;', 'backup'],
    ['BACKUP AS COPY DATAFILE 999;', 'backup'],
    ['BACKUP VALIDATE DATAFILE 999;', 'backup'],
    ['RESTORE DATAFILE 999;', 'restore'],
    ['RECOVER DATAFILE 999;', 'recover'],
    ['VALIDATE DATAFILE 999;', 'validate'],
    ['LIST BACKUP OF DATAFILE 999;', 'list'],
  ])('%s fails with the datafile stack', (command, verb) => {
    const match = DATAFILE.exec(rman(command));
    expect(match?.[1]).toBe(verb);
  });

  it('BACKUP TABLESPACE with an unknown name in the list fails with the tablespace stack', () => {
    expect(TABLESPACE.exec(rman('BACKUP TABLESPACE users, nosuchts;'))?.[1]).toBe('backup');
    expect(TABLESPACE.exec(rman('RESTORE TABLESPACE nosuchts;'))?.[1]).toBe('restore');
  });

  it('witness: a datafile the database holds is still backed up', () => {
    const out = rman('BACKUP DATAFILE 1;');
    expect(out).toContain('input datafile file number=00001');
    expect(out).not.toContain('RMAN-20201');
  });

  describe('with a recovery catalog connected', () => {
    it('the datafile lookup line is wrapped in RMAN-06004', () => {
      expect(withCatalog('BACKUP DATAFILE 999;')).toMatch(/RMAN-03002: failure of backup command at [^\n]+\nRMAN-06004: Oracle error from recovery catalog database: RMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
    });

    it('the tablespace lookup line is wrapped too', () => {
      expect(withCatalog('RESTORE TABLESPACE nosuchts;')).toMatch(/RMAN-06004: Oracle error from recovery catalog database: RMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCHTS"/);
    });

    it('LIST BACKUP OF DATAFILE is wrapped as well', () => {
      expect(withCatalog('LIST BACKUP OF DATAFILE 999;')).toMatch(/RMAN-03002: failure of list command at [^\n]+\nRMAN-06004: Oracle error from recovery catalog database: RMAN-20201/);
    });
  });

  describe('inside a stored script', () => {
    it('RMAN-03015 names the script before the failure of the command', () => {
      const out = withCatalog('CREATE SCRIPT zz2 { BACKUP DATAFILE 999; }', 'RUN { EXECUTE SCRIPT zz2; }');
      expect(out).toMatch(/RMAN-03015: error occurred in stored script zz2\nRMAN-03002: failure of backup command at [^\n]+\nRMAN-06004: Oracle error from recovery catalog database: RMAN-20201/);
    });

    it('no backup-set line precedes the failure, and a script that works has no RMAN-03015', () => {
      const failing = withCatalog('CREATE SCRIPT zz2 { BACKUP DATAFILE 999; }', 'RUN { EXECUTE SCRIPT zz2; }');
      expect(failing).not.toContain('starting full datafile backup set');
      expect(withCatalog('CREATE SCRIPT ok2 { SHOW MAXSETSIZE; }', 'RUN { EXECUTE SCRIPT ok2; }')).not.toContain('RMAN-03015');
    });

    it('witness: the same command outside a script has no RMAN-03015', () => {
      expect(withCatalog('BACKUP DATAFILE 999;')).not.toContain('RMAN-03015');
    });
  });
});
