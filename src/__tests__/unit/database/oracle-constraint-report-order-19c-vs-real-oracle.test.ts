/*
 * Measured on Oracle 19c (19.9, q212-q215): when one row breaks several constraints the error names the NEWEST
 * check (ORA-02290), the NEWEST foreign key (ORA-02291), the primary key before any unique key, and the
 * OLDEST of several unique keys. 3 of 4 cases fail before; the witness (oldest unique key) passes either way.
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

const named = (ddl: string, ...statements: string[]) => sql(ddl, ...statements);

describe('order in which constraints are reported', () => {
  it('witness: the oldest of several unique keys', async () => {
    const out = await named('create table t (a number constraint u1 unique, b number constraint u2 unique);', 'insert into t values (1, 1);', 'insert into t values (1, 1);');
    expect(out).toContain('(SYS.U1) violated');
  });
  it('the newest check', async () => {
    const out = await named('create table t (a number constraint ca check (a > 10), b number constraint cb check (b > 10));', 'alter table t add constraint cc check (a > 100);', 'insert into t values (1, 1);');
    expect(out).toContain('(SYS.CC) violated');
  });
  it('the newest foreign key', async () => {
    const out = await named('create table p (id number primary key);', 'create table t (c number constraint f1 references p(id), d number constraint f2 references p(id));', 'insert into t values (5, 6);');
    expect(out).toContain('(SYS.F2) violated');
  });
  it('the primary key before an older unique key', async () => {
    const out = await named('create table t (c number constraint u3 unique, a number constraint pk primary key);', 'insert into t values (1, 1);', 'insert into t values (1, 1);');
    expect(out).toContain('(SYS.PK) violated');
  });
});
