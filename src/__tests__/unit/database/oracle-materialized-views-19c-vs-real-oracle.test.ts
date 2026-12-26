/*
 * Materialized views against Oracle 19c 19.9 (batteries q259, q260):
 * DBA_SNAPSHOTS exists; DBA_MVIEWS.LAST_REFRESH_TYPE is COMPLETE after the
 * initial build and follows DBMS_MVIEW.REFRESH's method; the defining query
 * text is the original text; DBMS_MVIEW.REFRESH of an unknown view is
 * ORA-20000 wrapping ORA-01031 with the DBMS_SNAPSHOT trace. 4 of 5 cases
 * fail before the fix; the witness (DBA_MVIEWS lists the view) passes either way.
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

describe('materialized views 19c', () => {
  const lab = 'create user u1 identified by u1 quota unlimited on users;\ngrant create table to u1;\ncreate table u1.t (a number primary key);\ncreate materialized view log on u1.t with primary key;\ncreate materialized view u1.mf refresh fast as select a from u1.t;\n';
  it('witness: dba_mviews lists the view', async () => {
    expect(await sql(lab + "select mview_name from dba_mviews where owner='U1';")).toContain('MF');
  });
  it('initial build is a complete refresh, then follows the method', async () => {
    const out = await sql(lab + "select last_refresh_type from dba_mviews where owner='U1';\nexec dbms_mview.refresh('U1.MF','F');\nselect last_refresh_type from dba_mviews where owner='U1';");
    expect(out.match(/COMPLETE/g)?.length).toBe(1);
    expect(out).toContain('FAST');
  });
  it('dba_snapshots', async () => {
    const out = await sql(lab + "select name, master, type, refresh_method, fr_operations, cr_operations, status from dba_snapshots where owner='U1';");
    expect(out).toMatch(/MF\s+T\s+FAST\s+PRIMARY KEY\s+VALID\s+REGENERATE\s+VALID/);
  });
  it('original query text', async () => {
    const out = await sql(lab + "select query from dba_snapshots where owner='U1';");
    expect(out).toContain('select a from u1.t');
  });
  it('refresh of an unknown view', async () => {
    const out = await sql("exec dbms_mview.refresh('SYS.NOPE');");
    expect(out).toContain('ORA-20000: ORA-01031: insufficient privileges');
    expect(out).toContain('ORA-06512: at "SYS.DBMS_SNAPSHOT", line 16');
  });
});
