/**
 * Segments, extents and the recycle bin against Oracle Database Free 23.26.4 (docker), one script on both sides: DBA_SEGMENTS listed one 'TABLE' segment per table (even a table never
 * inserted into, where 23ai defers the segment, and never an index segment), sized rows * 200 bytes with one extent; DBA_EXTENTS one 64K extent per table; a TRUNCATE emptied the segment (Oracle
 * keeps the minimum extent); DROP TABLE put only the table in the recycle bin (Oracle: the table and each of its indexes, whose BIN$ segments stay until PURGE) and FLASHBACK ... TO BEFORE DROP lost
 * the indexes. Reference figures for 2000 rows of 105 bytes: table 40 blocks in 5 extents, 20000 rows 384 blocks in 18 extents, 200000 rows 3200 blocks in 40 extents (16 extents of 8 blocks then
 * 128, the autoallocate rule), a primary key index 16 blocks in 2 extents at 2000 rows.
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
  await sql('CREATE USER zzg IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;', 'CREATE TABLE zzg.t (a NUMBER PRIMARY KEY, b VARCHAR2(100));');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = (text: string) => Number(/COUNT\(\*\)\s+-+\s+(\d+)/.exec(text)![1]);
const fill = (from: number, to: number) => `INSERT INTO zzg.t SELECT LEVEL + ${from - 1}, RPAD('x', 100, 'x') FROM dual CONNECT BY LEVEL <= ${to - from + 1};`;
const segments = async () => flat(await sql("SELECT segment_name || ' ' || segment_type || ' ' || blocks || ' ' || extents AS s FROM dba_segments WHERE owner = 'ZZG' AND segment_name NOT LIKE 'BIN$%' ORDER BY segment_type DESC, 1;"));

describe('deferred segment creation', () => {
  it('a table never inserted into has no segment, and DBA_TABLES says so', async () => {
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG';"))).toBe(0);
    expect(flat(await sql("SELECT segment_created FROM dba_tables WHERE owner = 'ZZG';"))).toContain('NO');
  });

  it('the first insert creates the table and its index segments (witness: rollback keeps them)', async () => {
    await sql("INSERT INTO zzg.t VALUES (1, 'a');", 'ROLLBACK;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG';"))).toBe(2);
    expect(flat(await sql("SELECT segment_created FROM dba_tables WHERE owner = 'ZZG';"))).toContain('YES');
  });
});

describe('segment sizes follow the autoallocate extents', () => {
  it('2000 rows: table 40 blocks in 5 extents', async () => {
    await sql(fill(1, 2000), 'COMMIT;');
    expect(await segments()).toMatch(/T TABLE 40 5/);
  });

  it('20000 rows: table 384 blocks in 18 extents, DBA_EXTENTS lists 16 of 64K then 128-block ones', async () => {
    await sql(fill(1, 20000), 'COMMIT;');
    expect(await segments()).toMatch(/T TABLE 384 18/);
    const extents = flat(await sql("SELECT extent_id, blocks FROM dba_extents WHERE owner = 'ZZG' AND segment_name = 'T' AND extent_id IN (15, 16) ORDER BY 1;"));
    expect(extents).toMatch(/15 8 16 128/);
  });

  it('an index segment exists, grows with the rows and is typed INDEX', async () => {
    await sql(fill(1, 2000), 'COMMIT;', 'CREATE INDEX zzg.ib ON zzg.t (b);');
    expect(await segments()).toMatch(/IB INDEX \d+ \d+/);
    const small = Number(/IB INDEX (\d+)/.exec(await segments())![1]);
    await sql(fill(2001, 20000), 'COMMIT;');
    expect(Number(/IB INDEX (\d+)/.exec(await segments())![1])).toBeGreaterThan(small);
  });

  it('DELETE does not shrink the segment but TRUNCATE brings it back to one extent', async () => {
    await sql(fill(1, 2000), 'COMMIT;', 'DELETE zzg.t;', 'COMMIT;');
    expect(await segments()).toMatch(/T TABLE 40 5/);
    await sql('TRUNCATE TABLE zzg.t;');
    expect(await segments()).toMatch(/T TABLE 8 1/);
  });
});

describe('DROP TABLE and the recycle bin', () => {
  it('the recycle bin holds the table and each index, and their BIN$ segments stay', async () => {
    await sql(fill(1, 100), 'COMMIT;', 'CREATE INDEX zzg.ib ON zzg.t (b);', 'DROP TABLE zzg.t;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'ZZG';"))).toBe(3);
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG' AND segment_name LIKE 'BIN$%';"))).toBe(3);
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG' AND segment_name IN ('T', 'IB');"))).toBe(0);
  });

  it('PURGE DBA_RECYCLEBIN removes the entries and their segments', async () => {
    await sql(fill(1, 100), 'COMMIT;', 'DROP TABLE zzg.t;', 'PURGE DBA_RECYCLEBIN;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'ZZG';"))).toBe(0);
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG';"))).toBe(0);
  });

  it('FLASHBACK TABLE TO BEFORE DROP brings the indexes back and empties the bin', async () => {
    await sql(fill(1, 100), 'COMMIT;', 'CREATE INDEX zzg.ib ON zzg.t (b);', 'DROP TABLE zzg.t;', 'FLASHBACK TABLE zzg.t TO BEFORE DROP;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_indexes WHERE owner = 'ZZG';"))).toBe(2);
    expect(count(await sql("SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'ZZG';"))).toBe(0);
  });

  it('DROP TABLE ... PURGE leaves nothing (witness)', async () => {
    await sql(fill(1, 100), 'COMMIT;', 'DROP TABLE zzg.t PURGE;');
    expect(count(await sql("SELECT COUNT(*) FROM dba_recyclebin WHERE owner = 'ZZG';"))).toBe(0);
    expect(count(await sql("SELECT COUNT(*) FROM dba_segments WHERE owner = 'ZZG';"))).toBe(0);
  });
});

describe('tablespace usage follows the segments', () => {
  it('DBA_FREE_SPACE is the datafile minus its 1 MB header minus the bytes of DBA_SEGMENTS, to the extent', async () => {
    await sql("CREATE SMALLFILE TABLESPACE zzts DATAFILE '/u01/app/oracle/oradata/ORCL/zzts01.dbf' SIZE 2M;", 'ALTER USER zzg QUOTA UNLIMITED ON zzts;', 'CREATE TABLE zzg.u (a NUMBER PRIMARY KEY) TABLESPACE zzts;', 'INSERT INTO zzg.u VALUES (1);', 'COMMIT;');
    const used = Number(/(\d+)/.exec(await sql("SELECT SUM(bytes) FROM dba_segments WHERE tablespace_name = 'ZZTS';"))![1]);
    const free = Number(/(\d+)/.exec(await sql("SELECT bytes FROM dba_free_space WHERE tablespace_name = 'ZZTS';"))![1]);
    expect(used).toBe(2 * 65536);
    expect(2 * 1024 * 1024 - 1024 * 1024 - free).toBe(used);
  });
});
