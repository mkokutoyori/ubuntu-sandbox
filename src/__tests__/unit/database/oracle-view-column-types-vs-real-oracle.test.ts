/**
 * Declared column types of the DBA_ / ALL_ / USER_ views against Oracle Database Free 23.26.4 (docker): the length of a character column and the precision of a number column come from DBA_TAB_COLUMNS of the real dictionary
 * (views/realColumnTypes.json, the columns whose declared type differed: OWNER and names are VARCHAR2(128) not (30), ALL_ERRORS.TYPE is VARCHAR2(19), NUMBER carries no precision where Oracle declares none). The declared length is the width SQL*Plus gives
 * the column, DESCRIBE prints it, so both used to disagree with a real session. Not closed (TODO.md [oracle-view-types]): the columns whose type CLASS differs (DATE for TIMESTAMP, VARCHAR2 for RAW / INTERVAL / CLOB).
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a column whose declared type already matched, ALL_ERRORS.TEXT) passes either way.
 * Extended to the V$, GV$, SYS. and other registered views (same reference, DESC of 783 views on both sides, PDB FREEPDB1 with CDB$ROOT for the views only the root has): 1306 more columns of another
 * length or precision (V$INSTANCE.INSTANCE_NAME VARCHAR2(16) not (30), V$DATAFILE.FILE# NUMBER not NUMBER(10), V$SYSTEM_PARAMETER.ISMODIFIED VARCHAR2(8) where V$PARAMETER has (10), X$DBGALERTEXT
 * and V$DIAG_ALERT_EXT of different lengths), now in the same realColumnTypes.json; V$SYSTEM_PARAMETER also says MODIFIED where V$PARAMETER says SYSTEM_MOD (measured after ALTER SYSTEM SET open_cursors).
 * Discrimination of that block (git stash -- src/database): 7 of 8 cases fail before; the witness (V$DATABASE.NAME, VARCHAR2(9) on both sides already) passes either way.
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
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('declared column types of the dictionary views', () => {
  it('WITNESS: ALL_ERRORS.TEXT was already VARCHAR2(4000)', async () => {
    expect(flat(await sql('DESC all_errors'))).toMatch(/TEXT (NOT NULL )?VARCHAR2\(4000\)/);
  });
  it('owner and names are VARCHAR2(128)', async () => {
    const out = flat(await sql('DESC all_errors'));
    expect(out).toMatch(/OWNER (NOT NULL )?VARCHAR2\(128\)/);
    expect(out).toMatch(/NAME (NOT NULL )?VARCHAR2\(128\)/);
  });
  it('ALL_ERRORS.TYPE is VARCHAR2(19)', async () => {
    expect(flat(await sql('DESC all_errors'))).toMatch(/TYPE (NOT NULL )?VARCHAR2\(19\)/);
  });
  it('a NUMBER column without precision prints NUMBER', async () => {
    expect(flat(await sql('DESC all_errors'))).toMatch(/SEQUENCE (NOT NULL )?NUMBER /);
  });
  it('the USER_ view follows its DBA_ model', async () => {
    expect(flat(await sql('DESC user_errors'))).toMatch(/NAME (NOT NULL )?VARCHAR2\(128\)/);
  });
});

describe('declared column types of the V$, GV$ and SYS. views', () => {
  it('WITNESS: V$DATABASE.NAME was already VARCHAR2(9)', async () => {
    expect(flat(await sql('DESC v$database'))).toMatch(/ NAME VARCHAR2\(9\) /);
  });
  it('V$INSTANCE declares the lengths of the reference', async () => {
    const out = flat(await sql('DESC v$instance'));
    expect(out).toMatch(/ INSTANCE_NUMBER NUMBER INSTANCE_NAME VARCHAR2\(16\) /);
    expect(out).toMatch(/ DATABASE_STATUS VARCHAR2\(17\) INSTANCE_ROLE VARCHAR2\(18\) /);
  });
  it('a SELECT of V$INSTANCE is as wide as the real one', async () => {
    const out = (await sql('SELECT instance_name, status FROM v$instance;')).split('\n');
    expect(out.slice(1, 3)).toEqual(['INSTANCE_NAME    STATUS', '---------------- ------------']);
  });
  it('V$DATAFILE and V$LOG declare NUMBER without precision and STATUS VARCHAR2(16)', async () => {
    expect(flat(await sql('DESC v$datafile'))).toMatch(/ FILE# NUMBER CREATION_CHANGE# NUMBER CREATION_TIME DATE TS# NUMBER /);
    expect(flat(await sql('DESC v$log'))).toMatch(/ STATUS VARCHAR2\(16\) /);
  });
  it('GV$INSTANCE starts with INST_ID NUMBER and keeps the V$ lengths', async () => {
    expect(flat(await sql('DESC gv$instance'))).toMatch(/ INST_ID NUMBER INSTANCE_NUMBER NUMBER INSTANCE_NAME VARCHAR2\(16\) /);
  });
  it('SYS.USER$ declares NUMBER without precision', async () => {
    expect(flat(await sql('DESC sys.user$'))).toMatch(/ USER# (NOT NULL )?NUMBER NAME /);
  });
  it('X$DBGALERTEXT and V$DIAG_ALERT_EXT have their own lengths', async () => {
    expect(flat(await sql('DESC x$dbgalertext'))).toMatch(/ MESSAGE_TEXT VARCHAR2\(2048\) /);
    expect(flat(await sql('DESC v$diag_alert_ext'))).toMatch(/ MESSAGE_TEXT VARCHAR2\(2051\) /);
  });
  it('V$SYSTEM_PARAMETER says MODIFIED in 8 columns where V$PARAMETER says SYSTEM_MOD in 10', async () => {
    const out = await sql(
      'ALTER SYSTEM SET open_cursors=301 SCOPE=MEMORY;',
      "SELECT name, ismodified FROM v$system_parameter WHERE name='open_cursors';",
      "SELECT name, ismodified FROM v$parameter WHERE name='open_cursors';",
    );
    expect(out).toContain('ISMODIFI\n--------\nopen_cursors\nMODIFIED\n');
    expect(out).toContain('ISMODIFIED\n----------\nopen_cursors\nSYSTEM_MOD\n');
  });
});
