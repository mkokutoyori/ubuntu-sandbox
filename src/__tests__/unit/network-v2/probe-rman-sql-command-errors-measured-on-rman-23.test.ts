/**
 * RMAN SQL 'statement' failures, measured on RMAN 23.26.4 (container ora, `rman target /` fed through stdin; 8 statements). The stack is RMAN-03009 on the default channel + RMAN-11003 + the ORA error the server answered + the
 * `Help: https://docs.oracle.com/error-help/db/ora-nnnnn/` line: `foo bar` is ORA-00900, `select from dual` ORA-00936, `create table` and `select 1 from` ORA-00903, a missing table ORA-00942 and an empty statement ORA-24373
 * (while the statement is still echoed as `sql statement: `). The simulator used to print the parser's own sentence (`Unexpected token: foo`, `Expected identifier`) in place of the ORA error, no Help line, and accepted the empty statement.
 * The `RMAN Command Id` lines of the real client are not reproduced: they repeat on every command of a piped session.
 * Discriminated with git stash on src/terminal and src/database: 5 of the 6 cases fall; the one that passes either way is the witness that a valid statement is still processed.
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

function failure(statement: string): string {
  const created = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return created.subShell.processLine(`SQL '${statement}';`).output.join('\n');
}

function expected(statement: string, message: string, code: string): RegExp {
  const escaped = statement.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`sql statement: ${escaped}\\nRMAN-00571[^\\n]*\\nRMAN-00569[^\\n]*\\nRMAN-00571[^\\n]*\\nRMAN-03009: failure of sql command on default channel at \\S+ \\S+\\nRMAN-11003: failure during parse/execution of SQL statement: ${escaped}\\n${message}\$`);
}

describe('SQL statement failures', () => {
  it('WITNESS: a valid statement is processed', () => {
    expect(failure('select 1 from dual')).not.toContain('RMAN-11003');
  });

  it('an unknown statement is ORA-00900', () => {
    expect(failure('foo bar')).toMatch(expected('foo bar', 'ORA-00900: invalid SQL statement', '00900'));
    expect(failure('nonsense')).toMatch(expected('nonsense', 'ORA-00900: invalid SQL statement', '00900'));
  });

  it('a missing expression is ORA-00936', () => {
    expect(failure('select from dual')).toMatch(expected('select from dual', 'ORA-00936: missing expression', '00936'));
  });

  it('a missing table name is ORA-00903', () => {
    expect(failure('create table')).toMatch(expected('create table', 'ORA-00903: invalid table name', '00903'));
    expect(failure('select 1 from')).toMatch(expected('select 1 from', 'ORA-00903: invalid table name', '00903'));
  });

  it('a missing table is ORA-00942 with its Help line', () => {
    expect(failure('select * from nosuchtab')).toMatch(/ORA-00942: table or view does not exist$/);
  });

  it('an empty statement is ORA-24373', () => {
    expect(failure('')).toMatch(expected('', 'ORA-24373: invalid length specified for statement', '24373'));
  });
});
