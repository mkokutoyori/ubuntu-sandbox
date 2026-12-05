/**
 * DBA_OBJECTS and DROP TYPE against Oracle Database Free 23.26.4 (docker), one script on both sides: user types were missing from DBA_OBJECTS and DROP TYPE was a parse error (ORA-04043 for an unknown type, ORA-02303 for a type
 * a table column still uses, FORCE bypasses it), the partitions of a table were not listed as TABLE PARTITION objects (SUBOBJECT_NAME = partition), a CLOB column created no LOB object nor its SYS_IL index (GENERATED Y),
 * system-named constraint indexes were not GENERATED, and the NAMESPACE of a trigger (3) and of a package body (2) was 1.
 * Discrimination (git stash of the tracked sources): 6 of 7 cases fail before the fix; the witness passes either way.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzq IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzq.t (id NUMBER PRIMARY KEY, s VARCHAR2(10), c CLOB);',
    'CREATE TABLE zzq.p (id NUMBER) PARTITION BY RANGE (id) (PARTITION p1 VALUES LESS THAN (10), PARTITION p2 VALUES LESS THAN (20));',
    'CREATE OR REPLACE TRIGGER zzq.tg BEFORE INSERT ON zzq.t BEGIN NULL; END;', '/',
    'CREATE OR REPLACE PACKAGE zzq.pk AS PROCEDURE x; END;', '/',
    'CREATE OR REPLACE PACKAGE BODY zzq.pk AS PROCEDURE x IS BEGIN NULL; END; END;', '/',
    'CREATE OR REPLACE TYPE zzq.ty AS OBJECT (a NUMBER);', '/');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const objects = async (where: string) => flat(await sql(`SELECT object_name || ':' || NVL(subobject_name, '-') || ':' || object_type || ':' || generated || ':' || namespace AS s FROM dba_objects WHERE owner = 'ZZQ' AND ${where} ORDER BY 1;`));

describe('DBA_OBJECTS', () => {
  it('witness: the table and its trigger are listed', async () => {
    expect(await objects("object_type IN ('TABLE', 'TRIGGER')")).toContain('T:-:TABLE:N:1');
  });
  it('lists the user type', async () => {
    expect(await objects("object_type = 'TYPE'")).toContain('TY:-:TYPE:N:1');
  });
  it('lists each partition as a TABLE PARTITION', async () => {
    const out = await objects("object_type = 'TABLE PARTITION'");
    expect(out).toContain('P:P1:TABLE PARTITION:N:1');
    expect(out).toContain('P:P2:TABLE PARTITION:N:1');
  });
  it('lists the LOB and its generated index for a CLOB column', async () => {
    expect(await objects("object_type = 'LOB'")).toMatch(/SYS_LOB\d{10}C00003\$\$:-:LOB:Y:8/);
    expect(await objects("object_name LIKE 'SYS_IL%'")).toMatch(/SYS_IL\d{10}C00003\$\$:-:INDEX:Y:4/);
  });
  it('flags the constraint index GENERATED and uses the trigger and body namespaces', async () => {
    expect(await objects("object_type = 'INDEX' AND object_name LIKE 'SYS_C%'")).toMatch(/SYS_C\d+:-:INDEX:Y:4/);
    expect(await objects("object_type = 'TRIGGER'")).toContain('TG:-:TRIGGER:N:3');
    expect(await objects("object_type = 'PACKAGE BODY'")).toContain('PK:-:PACKAGE BODY:N:2');
  });
});

describe('DROP TYPE', () => {
  it('drops a type and answers ORA-04043 for an unknown one', async () => {
    expect(await sql('DROP TYPE zzq.ty;')).toContain('Type dropped.');
    expect(await objects("object_type = 'TYPE'")).not.toContain('TY:-:TYPE');
    expect(await sql('DROP TYPE zzq.nosuch;')).toContain('ORA-04043');
  });
  it('refuses a type a table column uses (ORA-02303) unless FORCE', async () => {
    await sql('CREATE TABLE zzq.u (a zzq.ty);');
    expect(await sql('DROP TYPE zzq.ty;')).toContain('ORA-02303');
    expect(await sql('DROP TYPE zzq.ty FORCE;')).toContain('Type dropped.');
  });
});
