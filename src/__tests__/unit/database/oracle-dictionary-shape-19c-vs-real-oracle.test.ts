/**
 * Measured on Oracle 19c EE 19.9 (container ora19, non-CDB), batteries b184/b185 and a dump of
 * DBA_TAB_COLUMNS for the 763 dictionary views the simulator answers (views/realViewColumns.json).
 * The simulator carried 23ai-only columns (USER_TAB_COLUMNS.DATA_DEFAULT_VC, DOMAIN_*, VECTOR_INFO,
 * USER_USERS.MFA …, 474 columns of 171 views), lacked 2938 columns of 226 views and typed some as
 * VARCHAR2 where 19c has RAW / TIMESTAMP WITH TIME ZONE. Every view now has the column names, order,
 * types and NOT NULL flags of 19c; a column the simulator does not compute is NULL (CON_ID is 0).
 * ALTER TABLE ... DROP (c1, c2) is accepted; ALTER TABLE ... COMMENT is ORA-01735 at COMMENT.
 * 6 of 8 cases fail before the fix; two pass either way: the WITNESS (a view that already matched) and the CON_ID check (V$PARAMETER already carried it).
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x', ...lines);
const described = (...views: string[]) => lab(...views.map(view => `desc ${view}`));

describe('19c dictionary view shapes', () => {
  it('WITNESS: USER_SEQUENCES keeps its column list', async () => {
    expect(await described('user_sequences')).toContain('LAST_NUMBER');
  });
  it('USER_TAB_COLUMNS has no 23ai column', async () => {
    const out = await described('user_tab_columns');
    for (const column of ['DATA_DEFAULT_VC', 'DOMAIN_OWNER', 'VECTOR_INFO', 'JSON_MODIFIER', 'RESERVABLE_COLUMN']) expect(out).not.toContain(column);
    expect(out).toMatch(/LOW_VALUE\s+RAW\(2000\)/);
  });
  it('USER_USERS ends at its 19c columns', async () => {
    const out = await described('user_users');
    expect(out).not.toContain('MANDATORY_PROFILE_VIOLATION');
    expect(out).toContain('PASSWORD_CHANGE_DATE');
  });
  it('USER_JOBS dates are timestamps with time zone', async () => {
    expect(await described('user_jobs')).toMatch(/LAST_DATE\s+TIMESTAMP\(6\) WITH TIME ZONE/);
  });
  it('DBA_HIST_SQLSTAT has the columns that were missing', async () => {
    const out = await sql('desc dba_hist_sqlstat');
    for (const column of ['DBID', 'INSTANCE_NUMBER', 'OPTIMIZER_COST', 'SHARABLE_MEM']) expect(out).toContain(column);
  });
  it('a V$ view carries CON_ID 0', async () => {
    const out = await sql("select 'K' || count(*) from v$parameter where con_id <> 0;", "select 'T' || count(*) from v$parameter;");
    expect(out).toContain('K0');
    expect(out).not.toContain('T0');
  });
  it('ALTER TABLE ... DROP (c1, c2) drops both columns', async () => {
    const out = await lab('create table t (a number, b number, c number);', 'alter table t drop (a, b);', "select 'N' || count(*) from user_tab_columns where table_name = 'T';");
    expect(out).toContain('Table altered.');
    expect(out).toContain('N1');
  });
  it('ALTER TABLE ... COMMENT is ORA-01735 under COMMENT', async () => {
    const statement = "alter table t comment 'x'";
    const out = await lab('create table t (a number);', `${statement};`);
    expect(out).toContain('ORA-01735: invalid ALTER TABLE option');
    expect(out).toContain(`${statement}\n${' '.repeat(statement.indexOf('comment'))}*`);
  });
});
