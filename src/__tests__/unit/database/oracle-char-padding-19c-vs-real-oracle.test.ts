/*
 * Measured on Oracle 19c (q342/q343): a CHAR(n) value is blank-padded when stored or cast (LENGTH(c) is n, c || '|' keeps
 * the blanks); CHAR against a literal or another CHAR compares blank-padded, CHAR against a VARCHAR2 compares exactly;
 * timestamp +/- interval is a TIMESTAMP(9). 6 of 8 cases fail before; the IN case (the unpadded literal matches
 * either way) and the VARCHAR2 witness pass either way.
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


const sql = async (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x', 'create table t (id number, c char(3), v varchar2(5), ts timestamp);', "insert into t values (1, 'x', 'x', timestamp '2024-01-05 10:00:00.5');", "insert into t values (2, 'abc', 'abc ', null);"];
const lines = (out: string): string[] => out.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => line.length > 0);

describe('CHAR semantics', () => {
  it('stored blank-padded', async () => {
    expect(lines(await sql(...lab, "select length(c) || ':' || c || '|' from t where id = 1;"))).toContain('3:x |');
  });
  it('compares padded with a padded literal', async () => {
    expect(lines(await sql(...lab, "select count(*) from t where c = 'x  ';"))).toContain('1');
  });
  it('compares padded with a literal in IN', async () => {
    expect(lines(await sql(...lab, "select count(*) from t where c in ('x', 'zz');"))).toContain('1');
  });
  it('cast to CHAR pads', async () => {
    expect(lines(await sql(...lab, "select cast('ab' as char(4)) || '|' from dual;"))).toContain('ab |');
  });
  it('update pads', async () => {
    expect(lines(await sql(...lab, "update t set c = 'q' where id = 1;", "select length(c) from t where id = 1;"))).toContain('3');
  });
  it('timestamp minus interval is TIMESTAMP(9)', async () => {
    expect(lines(await sql(...lab, "select ts - interval '1' hour from t where id = 1;"))).toContain('05-JAN-24 09.00.00.500000000 AM');
  });
  it('witness: VARCHAR2 keeps its blanks', async () => {
    expect(lines(await sql(...lab, "select length(v) from t where id = 2;"))).toContain('4');
  });
  it('witness: CHAR = VARCHAR2 is exact', async () => {
    expect(lines(await sql(...lab, "select count(*) from t where c = v;"))).toContain('0');
  });
});
