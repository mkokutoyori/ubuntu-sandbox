// Measured against Oracle 19.9: TRUNCATE TABLE ... CASCADE, DROP|REUSE STORAGE and PRESERVE|PURGE MATERIALIZED VIEW LOG were
// parse errors or ignored (CASCADE never truncated the children); ORA-14705 names a non-cascading child that holds rows;
// an untyped virtual column (v AS (expr)) was a parse error in ALTER TABLE ADD; a virtual column over a virtual column (ORA-54012) was accepted;
// ALTER TABLE ... FLASHBACK ARCHIVE with no default archive succeeded instead of ORA-55608.
// 6 of 9 cases fail before the fix; three pass either way: the witnesses (plain TRUNCATE refused by ORA-02266, typed virtual column) and the untyped virtual column at CREATE TABLE (only ADD was broken).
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

const parentChild = (childRows: boolean) => [
  'create table c##z_p (id number primary key);',
  'create table c##z_c (id number, pid number references c##z_p on delete cascade);',
  'create table c##z_n (id number, pid number references c##z_p);',
  'insert into c##z_p values (1);',
  'insert into c##z_c values (1,1);',
  ...(childRows ? ['insert into c##z_n values (1,1);'] : []),
  'commit;',
];

describe('TRUNCATE CASCADE and virtual columns (19c)', () => {
  it('witness: plain TRUNCATE is refused by an enabled foreign key', async () => {
    expect(await sql(...parentChild(false), 'truncate table c##z_p;')).toContain('ORA-02266');
  });
  it('witness: a typed virtual column is computed', async () => {
    expect(await sql('create table c##z_w (a number, b number as (a*2));', 'insert into c##z_w (a) values (4);', 'select b from c##z_w;')).toMatch(/\n\s+8\n/);
  });
  it('CASCADE truncates the cascading child', async () => {
    const out = await sql(...parentChild(false), 'truncate table c##z_p cascade;', 'select count(*) from c##z_p;', 'select count(*) from c##z_c;');
    expect(out).toContain('Table truncated.');
    expect(out.match(/\n\s+0\n/g)).toHaveLength(2);
  });
  it('CASCADE is refused when a non-cascading child holds rows', async () => {
    const out = await sql(...parentChild(true), 'truncate table c##z_p cascade;');
    expect(out).toContain('ORA-14705');
    expect(out).toContain('"C##Z_N"');
  });
  it('STORAGE and materialized view log clauses are accepted', async () => {
    const out = await sql('create table c##z_s (a number);', 'truncate table c##z_s drop storage;', 'truncate table c##z_s reuse storage;', 'truncate table c##z_s preserve materialized view log;');
    expect(out.match(/Table truncated\./g)).toHaveLength(3);
  });
  it('an untyped virtual column takes the type of its expression', async () => {
    const out = await sql('create table c##z_v (id number, d as (id*2));', "select data_type from user_tab_cols where table_name = upper('c##z_v') and column_name = 'D';");
    expect(out).toContain('NUMBER');
  });
  it('an untyped virtual column can be added', async () => {
    const out = await sql('create table c##z_v (id number);', 'alter table c##z_v add (d as (id+1));', 'insert into c##z_v values (1);', 'select d from c##z_v;');
    expect(out).toMatch(/\n\s+2\n/);
  });
  it('a virtual column over a virtual column is refused', async () => {
    expect(await sql('create table c##z_v (id number, d as (id*2));', 'alter table c##z_v add (f as (d*3));')).toContain('ORA-54012');
  });
  it('flashback archive without a default archive is refused', async () => {
    expect(await sql('create table c##z_f (a number);', 'alter table c##z_f flashback archive;')).toContain('ORA-55608');
  });
});
