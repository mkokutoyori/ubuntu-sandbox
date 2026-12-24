/**
 * Physical attributes of tables and indexes against Oracle Database Free 23.26.4 (docker): PCTFREE, INITRANS, MAXTRANS, LOGGING / NOLOGGING, CACHE, PARALLEL n, COMPRESS and ENABLE ROW MOVEMENT given to CREATE TABLE or ALTER TABLE are stored and shown by
 * DBA_TABLES (PCT_FREE 0 for BASIC COMPRESS, DEGREE '         2', CACHE '    Y', ROW_MOVEMENT ENABLED, COMPRESSION ENABLED / BASIC); PCTFREE, INITRANS, NOLOGGING and PARALLEL given to CREATE INDEX or ALTER INDEX are stored and shown by DBA_INDEXES
 * (ALTER INDEX accepts LOGGING, NOLOGGING, INITRANS, MAXTRANS and PARALLEL, and refuses PCTFREE and CACHE with ORA-02243); STORAGE (...) and ONLINE are accepted. They were swallowed by the parser and the dictionary kept the defaults.
 * Discrimination (git stash -- src/database): 6 of 7 cases fail before; the witness (the defaults of a plain table) passes either way.
 * Not closed: PCT_USED and SEGMENT_CREATED of a SYS table in a manual tablespace, ORA-10635 for SHRINK SPACE in SYSTEM.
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
const table = (name: string) => `SELECT pct_free || '/' || ini_trans || '/' || max_trans || '/' || logging || '/' || trim(degree) || '/' || trim(cache) || '/' || row_movement || '/' || compression s FROM user_tables WHERE table_name = '${name}';`;
const index = (name: string) => `SELECT pct_free || '/' || ini_trans || '/' || logging || '/' || degree s FROM user_indexes WHERE index_name = '${name}';`;

describe('physical attributes', () => {
  it('WITNESS: a plain table keeps the defaults', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER);', table('Z_A')))).toContain('10/1/255/YES/1/N/DISABLED/DISABLED');
  });
  it('CREATE TABLE PCTFREE INITRANS NOLOGGING', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER) PCTFREE 20 INITRANS 4 NOLOGGING;', table('Z_A')))).toContain('20/4/255/NO/1/N/DISABLED/DISABLED');
  });
  it('CREATE TABLE PARALLEL 2 CACHE ENABLE ROW MOVEMENT', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER) PARALLEL 2 CACHE ENABLE ROW MOVEMENT;', table('Z_A')))).toContain('10/1/255/YES/2/Y/ENABLED/DISABLED');
  });
  it('CREATE TABLE COMPRESS is BASIC and PCTFREE 0', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER) COMPRESS;', table('Z_A')))).toContain('0/1/255/YES/1/N/DISABLED/ENABLED');
  });
  it('ALTER TABLE PCTFREE NOLOGGING CACHE PARALLEL', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER);', 'ALTER TABLE z_a PCTFREE 5;', 'ALTER TABLE z_a NOLOGGING;', 'ALTER TABLE z_a CACHE;', 'ALTER TABLE z_a PARALLEL 4;', table('Z_A')))).toContain('5/1/255/NO/4/Y/DISABLED/DISABLED');
  });
  it('CREATE INDEX PCTFREE INITRANS NOLOGGING PARALLEL STORAGE ONLINE', async () => {
    expect(flat(await sql('CREATE TABLE z_a (a NUMBER);', 'CREATE INDEX z_i ON z_a (a) PCTFREE 20 INITRANS 4 NOLOGGING PARALLEL 2 STORAGE (INITIAL 64K) ONLINE;', index('Z_I')))).toContain('20/4/NO/2');
  });
  it('ALTER INDEX takes LOGGING, INITRANS and PARALLEL but not PCTFREE', async () => {
    const out = flat(await sql('CREATE TABLE z_a (a NUMBER);', 'CREATE INDEX z_i ON z_a (a);', 'ALTER INDEX z_i NOLOGGING;', 'ALTER INDEX z_i INITRANS 6;', 'ALTER INDEX z_i PARALLEL 3;', 'ALTER INDEX z_i PCTFREE 5;', index('Z_I')));
    expect(out).toContain('ORA-02243');
    expect(out).toContain('10/6/NO/3');
  });
});
