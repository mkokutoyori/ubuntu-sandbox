/*
 * Measured on Oracle 19c (q321): a self-referencing foreign key accepts a row that is its own parent; a table-level
 * PRIMARY KEY/UNIQUE/FOREIGN KEY on an unknown column is ORA-00904 with the caret on the column; "unique unique" on one
 * column is ORA-02259; ENABLE of a disabled constraint reports ORA-02437 with the caret on the statement start, and ENABLE
 * NOVALIDATE of a PRIMARY KEY/UNIQUE still needs a unique index, so duplicates are ORA-02299.
 * 5 of 7 cases fail before; the witnesses (parentless self-reference, novalidate check) pass either way.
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

const owner = ['create user u identified by x quota unlimited on users;', 'grant create session, create table to u;', 'connect u/x'];

describe('constraint definition and enabling', () => {
  it('a self-referencing foreign key accepts a row that references itself', async () => {
    const out = await sql(...owner, 'create table e (a number, b number, constraint pk_e primary key (a,b), constraint fk foreign key (a,b) references e(a,b));', 'insert into e values (1,1);');
    expect(out).toContain('1 row created.');
    expect(out).not.toContain('ORA-02291');
  });
  it('witness: a self-referencing row without a parent is refused', async () => {
    const out = await sql(...owner, 'create table e (a number primary key, b number, constraint fk foreign key (b) references e(a));', 'insert into e values (1, 2);');
    expect(out).toContain('ORA-02291');
  });
  it('a table-level key on an unknown column is ORA-00904', async () => {
    const out = await sql(...owner, 'create table h (a number, constraint pk primary key (b));');
    expect(out).toContain('create table h (a number, constraint pk primary key (b))\n                                                     *\nERROR at line 1:\nORA-00904: "B": invalid identifier');
  });
  it('unique twice on one column is ORA-02259', async () => {
    const out = await sql(...owner, 'create table j (a number unique unique);');
    expect(out).toContain('ORA-02259: duplicate UNIQUE/PRIMARY KEY specifications');
  });
  it('ENABLE of a disabled primary key over duplicates is ORA-02437 with the caret on the statement', async () => {
    const out = await sql(...owner, 'create table e (a number, constraint pk_e primary key (a));', 'alter table e disable constraint pk_e;', 'insert into e values (1);', 'insert into e values (1);', 'alter table e enable constraint pk_e;');
    expect(out).toContain('alter table e enable constraint pk_e\n*\nERROR at line 1:\nORA-02437: cannot validate (U.PK_E) - primary key violated');
  });
  it('ENABLE NOVALIDATE of a disabled unique key over duplicates is ORA-02299', async () => {
    const out = await sql(...owner, 'create table e (a number, constraint uq unique (a));', 'alter table e disable constraint uq;', 'insert into e values (1);', 'insert into e values (1);', 'alter table e enable novalidate constraint uq;');
    expect(out).toContain('ORA-02299: cannot validate (U.UQ) - duplicate keys found');
  });
  it('witness: ENABLE NOVALIDATE of a check constraint over violating rows succeeds', async () => {
    const out = await sql(...owner, 'create table e (a number, constraint ck check (a > 5));', 'alter table e disable constraint ck;', 'insert into e values (1);', 'alter table e enable novalidate constraint ck;');
    expect(out).toContain('Table altered.');
  });
});
