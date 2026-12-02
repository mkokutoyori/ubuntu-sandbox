/**
 * DESCRIBE, SHOW and SET against Oracle Database Free 23.26.4 (docker), one script on both sides: NVARCHAR2, NCHAR, TIMESTAMP WITH TIME ZONE and INTERVAL columns described as VARCHAR2, TIMESTAMP and
 * INTERVAL DAY TO SECOND(4000); DESC of a synonym failed (ORA-04043), of a sequence answered ORA-04043 (Oracle: SP2-0381); the IN OUT mode was written IN OUT (Oracle: IN/OUT), a procedure was headed
 * by its upper-cased name (Oracle: as typed) and a package listed its members in declaration order (Oracle: by name); ORA-04043 read 'object ZZQ.NOSUCH does not exist' (Oracle: 'Object zzq.nosuch does not
 * exist.'); SHOW PARAMETER of an unknown name printed an empty table (Oracle: nothing) and SET with several options on one line applied the first only (SET PAGESIZE 100 LINESIZE 200 left LINESIZE 80).
 * Discrimination (git stash of the tracked sources): see the commit message.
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
  await sql('CREATE USER zzd IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    'CREATE TABLE zzd.t (id NUMBER(10) PRIMARY KEY, n NVARCHAR2(5), c NCHAR(2), ts TIMESTAMP(3), tz TIMESTAMP WITH TIME ZONE, i INTERVAL DAY TO SECOND, y INTERVAL YEAR TO MONTH, f FLOAT);',
    'CREATE SYNONYM zzd.syn FOR zzd.t;', 'CREATE SEQUENCE zzd.s;',
    'CREATE OR REPLACE PROCEDURE zzd.p (a IN NUMBER, b OUT VARCHAR2, c IN OUT DATE) AS BEGIN NULL; END;', '/',
    'CREATE OR REPLACE PACKAGE zzd.pk AS PROCEDURE p1 (x NUMBER); FUNCTION f1 RETURN NUMBER; END;', '/');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('DESCRIBE a table', () => {
  it('keeps the national types, the timestamp variants and the interval defaults', async () => {
    const out = flat(await sql('DESC zzd.t'));
    expect(out).toContain('N NVARCHAR2(5)');
    expect(out).toContain('C NCHAR(2)');
    expect(out).toContain('TS TIMESTAMP(3)');
    expect(out).toContain('TZ TIMESTAMP(6) WITH TIME ZONE');
    expect(out).toContain('I INTERVAL DAY(2) TO SECOND(6)');
    expect(out).toContain('Y INTERVAL YEAR(2) TO MONTH');
    expect(out).toContain('F FLOAT(126)');
  });

  it('DBA_TAB_COLUMNS says the same data types', async () => {
    const out = flat(await sql("SELECT column_name, data_type FROM dba_tab_columns WHERE owner = 'ZZD' AND table_name = 'T' AND column_name IN ('N', 'I') ORDER BY 1;"));
    expect(out).toContain('I INTERVAL DAY(2) TO SECOND(6) N NVARCHAR2');
  });

  it('a synonym describes its target', async () => {
    expect(flat(await sql('DESC zzd.syn'))).toContain('ID NOT NULL NUMBER(10)');
  });
});

describe('DESCRIBE other objects', () => {
  it('a procedure is headed as typed and IN OUT is IN/OUT', async () => {
    const out = flat(await sql('DESC zzd.p'));
    expect(out).toContain('PROCEDURE zzd.p');
    expect(out).toContain('C DATE IN/OUT');
  });

  it('a package lists its members by name', async () => {
    expect(flat(await sql('DESC zzd.pk'))).toMatch(/FUNCTION F1 RETURNS NUMBER PROCEDURE P1/);
  });

  it('a sequence is not describable and an unknown object keeps the case typed', async () => {
    expect(await sql('DESC zzd.s')).toContain('SP2-0381: DESCRIBE sequence is not available');
    expect(await sql('DESC zzd.nosuch')).toContain('ORA-04043: Object zzd.nosuch does not exist.');
  });
});

describe('SHOW and SET', () => {
  it('SHOW PARAMETER of an unknown name prints nothing, of a known one a 36-wide table', async () => {
    expect(flat(await sql('SHOW PARAMETER nosuchparameter'))).not.toContain('NAME TYPE VALUE');
    expect(flat(await sql('SHOW PARAMETER db_block_size'))).toMatch(/NAME TYPE VALUE -{36} -{11} -{30} db_block_size integer 8192/);
  });

  it('SET with several options on one line applies each of them', async () => {
    const out = flat(await sql('SET PAGESIZE 100 LINESIZE 200 FEEDBACK ON', 'SHOW LINESIZE', 'SHOW PAGESIZE'));
    expect(out).toContain('linesize 200 pagesize 100');
  });

  it('one option per line still works (witness)', async () => {
    expect(flat(await sql('SET LINESIZE 150', 'SHOW LINESIZE'))).toContain('linesize 150');
  });
});
