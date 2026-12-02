/**
 * Coherence between ALTER SESSION / ALTER SYSTEM / DROP USER ... CASCADE / column DDL and the views and objects that must show them, measured on Oracle Database Free 23.26.4 (docker)
 * with one script run on both sides: ALTER SESSION SET NLS_DATE_FORMAT did not reach NLS_SESSION_PARAMETERS or V$NLS_PARAMETERS, ALTER SYSTEM RESET was a no-op (V$SPPARAMETER kept
 * ISSPECIFIED TRUE), ALTER SYSTEM SET of a parameter that does not exist answered "System altered." where Oracle says ORA-02065, V$PARAMETER.ISMODIFIED said MODIFIED where Oracle says
 * SYSTEM_MOD for a change made by ALTER SYSTEM, DROP USER CASCADE left the user's stored procedures behind, and DBA_TAB_COLUMNS had no DATA_PRECISION column, a DATA_LENGTH fed by the
 * precision, no DATA_DEFAULT and a NULLABLE that ignored NOT NULL constraints. Discrimination (git stash of the tracked sources, 7 cases): 5 fall before the fix; the two witnesses are the default date format and DROP USER CASCADE with CREATE PROCEDURE (the leftover measured on the real database came from CREATE OR REPLACE, which this case does not exercise).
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

describe('session NLS', () => {
  it('the default date format shows in NLS_SESSION_PARAMETERS (witness)', async () => {
    expect(flat(await sql("SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_DATE_FORMAT';"))).toContain('DD-MON-RR');
  });

  it('ALTER SESSION SET NLS_DATE_FORMAT reaches NLS_SESSION_PARAMETERS and V$NLS_PARAMETERS', async () => {
    const answer = flat(await sql("ALTER SESSION SET nls_date_format = 'YYYY-MM-DD';", "SELECT value FROM nls_session_parameters WHERE parameter = 'NLS_DATE_FORMAT';", "SELECT value FROM v$nls_parameters WHERE parameter = 'NLS_DATE_FORMAT';"));
    expect(answer.match(/YYYY-MM-DD/g)?.length).toBe(2);
  });
});

describe('ALTER SYSTEM parameters', () => {
  it('SET shows in V$PARAMETER with ISMODIFIED SYSTEM_MOD and in V$SPPARAMETER as specified', async () => {
    await sql('ALTER SYSTEM SET open_cursors = 450 SCOPE = BOTH;');
    expect(flat(await sql("SELECT value, ismodified FROM v$parameter WHERE name = 'open_cursors';"))).toMatch(/450 SYSTEM_MOD/);
    expect(flat(await sql("SELECT isspecified FROM v$spparameter WHERE name = 'open_cursors';"))).toContain('TRUE');
  });

  it('RESET SCOPE=SPFILE removes the value from the spfile and keeps the running value', async () => {
    await sql('ALTER SYSTEM SET open_cursors = 450 SCOPE = BOTH;', 'ALTER SYSTEM RESET open_cursors SCOPE = SPFILE;');
    expect(flat(await sql("SELECT isspecified FROM v$spparameter WHERE name = 'open_cursors';"))).toContain('FALSE');
    expect(flat(await sql("SELECT value FROM v$parameter WHERE name = 'open_cursors';"))).toContain('450');
  });

  it('SET of a parameter that does not exist is ORA-02065 and creates nothing', async () => {
    expect(await sql('ALTER SYSTEM SET nosuchparam = 1;')).toMatch(/ORA-02065: illegal option for ALTER SYSTEM/);
    expect(flat(await sql("SELECT COUNT(*) FROM v$parameter WHERE name = 'nosuchparam';"))).toMatch(/COUNT\(\*\) -+ 0\b/);
  });
});

describe('DROP USER CASCADE', () => {
  it('drops the stored procedures of the user as well as its tables', async () => {
    await sql('CREATE USER zzd IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzd.t (a NUMBER);', 'CREATE PROCEDURE zzd.p AS BEGIN NULL; END;', '/');
    expect(flat(await sql("SELECT COUNT(*) FROM dba_objects WHERE owner = 'ZZD';"))).toMatch(/COUNT\(\*\) -+ 2\b/);
    await sql('DROP USER zzd CASCADE;');
    expect(flat(await sql("SELECT COUNT(*) FROM dba_objects WHERE owner = 'ZZD';"))).toMatch(/COUNT\(\*\) -+ 0\b/);
  });
});

describe('DBA_TAB_COLUMNS', () => {
  it('carries the length, precision, scale, nullability and default Oracle reports', async () => {
    await sql('CREATE USER zzd IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', "CREATE TABLE zzd.t (a NUMBER, b VARCHAR2(10) DEFAULT 'x' NOT NULL, c DATE, d NUMBER(5,2));");
    const answer = flat(await sql("SELECT column_name, data_length, data_precision, data_scale, nullable FROM dba_tab_columns WHERE owner = 'ZZD' AND table_name = 'T' ORDER BY column_id;"));
    expect(answer).toMatch(/A 22 Y/);
    expect(answer).toMatch(/B 10 N/);
    expect(answer).toMatch(/C 7 Y/);
    expect(answer).toMatch(/D 22 5 2 Y/);
    expect(flat(await sql("SELECT data_default FROM dba_tab_columns WHERE owner = 'ZZD' AND table_name = 'T' AND column_name = 'B';"))).toContain("'x'");
  });
});
