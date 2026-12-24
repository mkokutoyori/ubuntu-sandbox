/**
 * 19c wording measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c, non-CDB), battery b54: ORA-00942 does not name the object, ORA-01722 is the bare "invalid number" (no "unable to convert string value" text, no ORA-03302 line) with the caret
 * under the offending literal (1 = 'a', DEFAULT 'x', 'abc' + 1), under the first operand of a WHERE on column data, under the function for TO_NUMBER(column) and under the argument for ROUND/SUM/CAST, ORA-00001 is the bare "unique constraint (S.C) violated"
 * (no table/columns suffix, no ORA-03301 line), ORA-00979 is "not a GROUP BY expression".
 * Discrimination (git stash -- src/database): 9 of 10 cases fail before; the witness (a plain SELECT) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { __setSuperuserIsOsdba } from '@/network/devices/linux/OracleOsAuthentication';

let server: LinuxServer;

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('set linesize 200', 'create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', 'create table zq(v varchar2(5), k number primary key);', "insert into zq values ('a', 1);", ...lines);
const caret = (statement: string, column: number, error: string) => `${statement}\n${' '.repeat(column)}*\nERROR at line 1:\n${error}`;
const INVALID = 'ORA-01722: invalid number';

describe('19c wording', () => {
  it('WITNESS: a plain SELECT works', async () => {
    expect(await lab('select k from zq;')).toMatch(/K\n-+\n\s+1/);
  });
  it('ORA-00942 does not name the object', async () => {
    const out = await lab('select 1 from nosuch;');
    expect(out).toContain(caret('select 1 from nosuch', 14, 'ORA-00942: table or view does not exist'));
  });
  it('a text literal compared with a number is ORA-01722 under the literal', async () => {
    expect(await lab("select * from zq where 1 = 'a';")).toContain(caret("select * from zq where 1 = 'a'", 27, INVALID));
  });
  it('a text default for a NUMBER column is ORA-01722 under the literal', async () => {
    expect(await lab("create table zd(a number default 'x');")).toContain(caret("create table zd(a number default 'x')", 33, INVALID));
  });
  it('arithmetic on a text literal is ORA-01722 under the literal', async () => {
    expect(await lab("select 'abc' + 1 from dual;")).toContain(caret("select 'abc' + 1 from dual", 7, INVALID));
  });
  it('arithmetic on column data is ORA-01722 under the start of the WHERE expression', async () => {
    expect(await lab('select * from zq where v + 1 > 0;')).toContain(caret('select * from zq where v + 1 > 0', 23, INVALID));
  });
  it('TO_NUMBER of a column points at the function, ROUND and SUM at their argument', async () => {
    const out = await lab('select to_number(v) from zq;', 'select round(v) from zq;', 'select sum(v) from zq;');
    expect(out).toContain(caret('select to_number(v) from zq', 7, INVALID));
    expect(out).toContain(caret('select round(v) from zq', 13, INVALID));
    expect(out).toContain(caret('select sum(v) from zq', 11, INVALID));
  });
  it('ORA-00001 is the bare message', async () => {
    const out = await lab('insert into zq values (\'b\', 1);');
    expect(out).toMatch(/ORA-00001: unique constraint \(C##Z_T\.SYS_C\d+\) violated\n/);
    expect(out).not.toContain('ORA-03301');
  });
  it('ORA-00979 is not a GROUP BY expression', async () => {
    expect(await lab('select v, k from zq group by v;')).toContain('ORA-00979: not a GROUP BY expression');
  });
  it('SAMPLE bounds say percentage', async () => {
    expect(await lab('select count(*) from zq sample (100);')).toContain('ORA-30562: SAMPLE percentage must be in the range [0.000001,100)');
  });
});
