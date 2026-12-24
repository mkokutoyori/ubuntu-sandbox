/**
 * ALTER statements typed in RMAN (and SQL*Plus) measured on RMAN 23.26.4 / the same instance (container ora): RMAN runs a bare ALTER as SQL and answers a failure with RMAN-03002
 * `failure of sql statement command at <time>`, the ORA line and its Help line: `alter database;` and `alter database foo;` ORA-02231, `alter system;` ORA-00921, `alter system foo;` ORA-02065,
 * `alter session;` and `alter session foo;` ORA-00922. The Oracle engine accepted all of them (`Statement processed`, `System altered.`), SQL*Plus included; ALTER DATABASE and ALTER SYSTEM now refuse a first
 * word that is not an option of the statement, ALTER SESSION a first word that is not SET/CLOSE/ENABLE/DISABLE/FORCE/ADVISE/SYNC.
 * Not built (TODO.md): `alter;` alone is ORA-00921 (the simulator says ORA-00900) and the 23ai texts of ORA-00942 name the table.
 * Discriminated with git stash on src/terminal and src/database: 7 of the 8 cases fall; the witness (valid ALTER SYSTEM / ALTER SESSION forms) passes either way.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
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

const rman = (line: string): string => lab.rman(lab.prod, `CONNECT TARGET /;\n${line}`);

describe('ALTER in RMAN', () => {
  it.each([
    ['alter database;', 'ORA-02231: missing or invalid option to ALTER DATABASE', '02231'],
    ['alter database foo;', 'ORA-02231: missing or invalid option to ALTER DATABASE', '02231'],
    ['alter system;', 'ORA-00921: unexpected end of SQL command', '00921'],
    ['alter system foo;', 'ORA-02065: illegal option for ALTER SYSTEM', '02065'],
    ['alter session;', 'ORA-00922: missing or invalid option', '00922'],
    ['alter session foo;', 'ORA-00922: missing or invalid option', '00922'],
  ])('%s', (line, ora, code) => {
    const out = rman(line);
    expect(out).toMatch(/RMAN-03002: failure of sql statement command at [^\n]+\n/);
    expect(out).toContain(ora);
  });

  it('still accepts valid ALTER SYSTEM and ALTER SESSION forms (witness)', () => {
    expect(rman('alter system checkpoint;')).not.toContain('RMAN-03002');
    expect(rman('alter session enable parallel dml;')).not.toContain('RMAN-03002');
  });
});

describe('ALTER in SQL*Plus', () => {
  it('refuses an option that does not exist', () => {
    expect(lab.sql(lab.prod, 'ALTER DATABASE FOO;')).toContain('ORA-02231');
    expect(lab.sql(lab.prod, 'ALTER SYSTEM FOO;')).toContain('ORA-02065');
  });
});
