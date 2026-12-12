/**
 * FOR DB_UNIQUE_NAME without a recovery catalog and REPORT UNRECOVERABLE with a scope, measured on RMAN 23.26.4 (container ora; read-only forms; 19 forms).
 * `show ... | list ... | report schema ... for db_unique_name <x>` in nocatalog mode is RMAN-03002 (verb) + RMAN-05037 `FOR DB_UNIQUE_NAME option cannot be used in nocatalog mode` whatever the target; a missing
 * name is a syntax error (`found ";": expecting one of: "all, double-quoted-string, identifier, single-quoted-string, "`); `report obsolete|need backup for ...` is a syntax error on the real tool.
 * `report unrecoverable tablespace a[, b] | datafile n[, m]` prints the same header as the unscoped form and RMAN-20202/06019 or RMAN-20201/06010 for an unknown name (`report` is the failing verb);
 * `report unrecoverable pluggable database x` is accepted on the real tool and left out here (unmeasured output with files). The simulator answered `unknown command` to the first two families.
 * Left out: `list db_unique_name of database` works in nocatalog mode on the real tool (DB Key 3, a number whose rule is unknown) and `list archivelog all summary` is a syntax error there (TODO.md).
 * Discriminated with git stash on src/terminal: 10 of the 12 cases fall; the two that pass either way are witnesses: the missing name (existing syntax error) and the garbage list line (no 05037 for a line that does not parse).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

describe('FOR DB_UNIQUE_NAME without a recovery catalog', () => {
  it.each([
    ['SHOW RETENTION POLICY FOR DB_UNIQUE_NAME FREE;', 'show'],
    ['SHOW ALL FOR DB_UNIQUE_NAME FREE;', 'show'],
    ['LIST BACKUP FOR DB_UNIQUE_NAME FREE;', 'list'],
    ['LIST BACKUP SUMMARY FOR DB_UNIQUE_NAME FREE;', 'list'],
    ['LIST COPY FOR DB_UNIQUE_NAME FREE;', 'list'],
    ['LIST ARCHIVELOG ALL FOR DB_UNIQUE_NAME FREE;', 'list'],
    ['REPORT SCHEMA FOR DB_UNIQUE_NAME FREE;', 'report'],
  ])('%s is RMAN-05037', (line, verb) => {
    expect(run(line)).toMatch(new RegExp(`RMAN-03002: failure of ${verb} command at [^\\n]*\\nRMAN-05037: FOR DB_UNIQUE_NAME option cannot be used in nocatalog mode\\s*$`));
  });

  it('WITNESS: a missing name is the existing syntax error', () => {
    expect(run('SHOW ALL FOR DB_UNIQUE_NAME;')).toContain('found ";": expecting one of: "all, double-quoted-string, identifier, single-quoted-string, "');
  });

  it('WITNESS: a line that does not parse keeps its own error', () => {
    expect(run('LIST GARBAGE FOR DB_UNIQUE_NAME FREE;')).not.toContain('RMAN-05037');
  });
});

describe('REPORT UNRECOVERABLE with a scope', () => {
  it('TABLESPACE and DATAFILE print the header', () => {
    expect(run('REPORT UNRECOVERABLE TABLESPACE SYSTEM;')).toMatch(/Report of files that need backup due to unrecoverable operations\nFile Type of Backup Required Name\n-+ -+ -+/);
    expect(run('REPORT UNRECOVERABLE DATAFILE 1;')).toContain('Report of files that need backup due to unrecoverable operations');
  });

  it('an unknown tablespace is RMAN-20202 + RMAN-06019, an unknown datafile RMAN-20201 + RMAN-06010', () => {
    expect(run('REPORT UNRECOVERABLE TABLESPACE NOSUCH;')).toMatch(/RMAN-03002: failure of report command at [^\n]*\nRMAN-20202: Tablespace not found in the recovery catalog\nRMAN-06019: could not translate tablespace name "NOSUCH"/);
    expect(run('REPORT UNRECOVERABLE DATAFILE 999;')).toMatch(/RMAN-20201: datafile not found in the recovery catalog\nRMAN-06010: error while looking up datafile: 999/);
  });

  it('a comma list is checked name by name', () => {
    expect(run('REPORT UNRECOVERABLE TABLESPACE SYSTEM, NOSUCH;')).toContain('RMAN-06019: could not translate tablespace name "NOSUCH"');
  });
});
