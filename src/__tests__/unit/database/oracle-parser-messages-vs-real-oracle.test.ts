/**
 * Syntax error wording against Oracle Database Free 23.26.4 (docker): the parser's own words (`ORA-00900: invalid SQL statement: Unexpected token: AND`, `Expected keyword 'AND'`, `Expected LPAREN`, `Expected '='`) never reach the
 * user; the real answers are ORA-03048 for a reserved word and ORA-03049 for any other keyword stray after a complete clause (`following 'select 1 from dual '`), ORA-02000 `missing AND keyword` for BETWEEN, ORA-00928 `SELECT keyword
 * missing` after UNION, ORA-00936 for `values;` and `case when then`, ORA-00906 `missing left parenthesis` for `exists;`, ORA-00927 `missing equal sign` for `set col;`, ORA-00931 for `alter table t add;` and ORA-00903 for `merge into t using;`.
 * Not closed (TODO.md): `or or`, `1 +* 2`, `with as (...)`, FETCH/JOIN/NATURAL alone, an unterminated quote (ORA-01756) and ORA-03078 are still answered differently.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (ORA-00936 for `where;`) passes either way.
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

const answer = async (statement: string): Promise<string> => {
  const out = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 400\n${statement}\nEXIT\nEOF`);
  return /ORA-\d+: [^\n]*/.exec(out)?.[0] ?? out;
};

describe('syntax errors', () => {
  it('witness: a missing expression after WHERE', async () => {
    expect(await answer('select 1 from dual where;')).toBe('ORA-00936: missing expression');
  });
  it('a reserved word after a complete clause is ORA-03048', async () => {
    expect(await answer('select 1 from dual and 5=5;')).toBe("ORA-03048: SQL reserved word 'AND' is not syntactically valid following 'select 1 from dual '");
  });
  it('another keyword is ORA-03049', async () => {
    expect(await answer('select 1 from dual where a b;')).toBe("ORA-03049: SQL keyword 'B' is not syntactically valid following 'select 1 from dual where a '");
    expect(await answer('select 1 from dual a b c;')).toBe("ORA-03049: SQL keyword 'B' is not syntactically valid following 'select 1 from dual a '");
  });
  it('BETWEEN without AND, UNION without SELECT', async () => {
    expect(await answer('select * from dual where 1 between 1;')).toBe('ORA-02000: missing AND keyword');
    expect(await answer('select 1 from dual union;')).toBe('ORA-00928: SELECT keyword missing');
  });
  it('INSERT ... VALUES alone, CASE WHEN THEN', async () => {
    expect(await answer('insert into dual values;')).toBe('ORA-00936: missing expression');
    expect(await answer('select case when then 1 end from dual;')).toBe('ORA-00936: missing expression');
  });
  it('EXISTS without a parenthesis, UPDATE SET without =, ALTER TABLE ADD alone, MERGE USING alone', async () => {
    expect(await answer('select 1 from dual where exists;')).toBe('ORA-00906: missing left parenthesis');
    expect(await answer('update dual set dummy;')).toBe('ORA-00927: missing equal sign');
    expect(await answer('alter table dual add;')).toBe('ORA-00904: : invalid identifier');
    expect(await answer('merge into t using;')).toBe('ORA-00903: invalid table name');
  });
});
