/**
 * LATERAL, CROSS APPLY and OUTER APPLY measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), batteries b83-b85: an inline view that reads the columns of the tables on its left (comma LATERAL, JOIN LATERAL, CROSS APPLY, OUTER APPLY) runs once per left row; a correlated scalar subquery over DUAL may read the outer column in its select list and WHERE.
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness (an uncorrelated inline view cross join) passes either way.
 * Not reproduced, recorded in TODO.md [oracle-lateral]: OUTER APPLY / LEFT JOIN LATERAL over DUAL with a correlated WHERE answer no row at all on 19.9, and the null-extended column of an empty OUTER APPLY prints with width 1.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'create table t (id number, v varchar2(10));', "insert into t values (1,'a');", "insert into t values (2,'b');", 'commit;', ...lines);

const rows = (out: string): string[] => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => /^\d+( \d+)?$/.test(line));

describe('19c LATERAL and APPLY', () => {
  it('WITNESS: an uncorrelated inline view cross join', async () => {
    expect(rows(await lab('select t.id, l.x from t, (select 7 x from dual) l order by 1;'))).toEqual(['1 7', '2 7']);
  });
  it('comma LATERAL reads the left row', async () => {
    expect(rows(await lab('select t.id, l.x from t, lateral (select id * 10 x from dual) l order by 1;'))).toEqual(['1 10', '2 20']);
  });
  it('CROSS APPLY', async () => {
    expect(rows(await lab('select t.id, l.x from t cross apply (select id + 1 x from dual) l order by 1;'))).toEqual(['1 2', '2 3']);
  });
  it('JOIN LATERAL ... ON', async () => {
    expect(rows(await lab('select t.id, l.x from t join lateral (select t2.id x from t t2 where t2.id > t.id) l on 1 = 1 order by 1;'))).toEqual(['1 2']);
  });
  it('OUTER APPLY keeps the left row', async () => {
    expect(rows(await lab('select t.id, l.x from t outer apply (select t2.id x from t t2 where t2.id > t.id) l order by 1;'))).toEqual(['1 2', '2']);
  });
  it('a correlated scalar subquery over DUAL', async () => {
    expect(rows(await lab('select t.id, (select t.id from dual where t.id > 1) from t order by 1;'))).toEqual(['1', '2 2']);
  });
});
