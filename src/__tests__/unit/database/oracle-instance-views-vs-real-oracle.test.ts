/**
 * Instance and storage views against Oracle Database Free 23.26.4 (docker): V$LOGFILE listed MEMBER before TYPE and STATUS and carried the TYPE ('ONLINE') in STATUS's place (real order: GROUP#, STATUS, TYPE, MEMBER,
 * IS_RECOVERY_DEST_FILE, CON_ID); V$VERSION answered two rows (the banner and `Version ...`) where Oracle has one row with BANNER, BANNER_FULL (banner, newline, version), BANNER_LEGACY and CON_ID; V$INSTANCE lacked
 * VERSION_LEGACY, VERSION_FULL, CON_ID, INSTANCE_MODE, EDITION, FAMILY and DATABASE_TYPE; the first group of a new database was CURRENT with sequence 0 (Oracle starts at 1); the tablespaces of a new database
 * carried invented properties - SYSTEM and UNDOTBS1 are MANUAL segment space management, TEMP is NOLOGGING, UNIFORM, 1 MB extents, NEXT_EXTENT is NULL for a system-allocated tablespace; 44 views of the column
 * ratchet (probe-oracle-view-columns-vs-real-oracle) lacked only CON_ID (V$LOG, V$PGASTAT, V$SGAINFO, V$OPTION, V$RESOURCE_LIMIT, ...): it is 0 for what belongs to the whole CDB and 1 for what belongs to the
 * session's container, as measured, and those views left the ratchet's known-different list.
 * Not closed (TODO.md): V$DATAFILE keeps three invented columns (TS#_NAME, AUTOEXTENSIBLE, RECOVER) that RMAN reads, and lacks 24 real ones; BIGFILE tablespaces by default; 262 other views differ.
 * Discrimination (git stash -- src/database): 7 of 8 cases fail before; the witness (V$LOGFILE has one row per member) passes either way.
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

describe('redo and version views', () => {
  it('witness: V$LOGFILE has one row per group member', async () => {
    expect(flat(await sql('SELECT COUNT(*) FROM v$logfile;'))).toContain('COUNT(*) ---------- 3');
  });
  it('V$LOGFILE columns follow the real order', async () => {
    expect(flat(await sql('DESC v$logfile'))).toMatch(/GROUP# .*STATUS .*TYPE .*MEMBER .*IS_RECOVERY_DEST_FILE .*CON_ID/);
  });
  it('V$LOGFILE: TYPE is ONLINE and STATUS is empty for a healthy member', async () => {
    expect(flat(await sql('SET LINESIZE 200', 'COLUMN member FORMAT a40', 'SELECT group#, status, type, is_recovery_dest_file FROM v$logfile WHERE group# = 1;'))).toMatch(/1 ONLINE NO/);
  });
  it('V$VERSION is one row with BANNER_FULL and BANNER_LEGACY', async () => {
    const out = await sql('SELECT COUNT(*) FROM v$version;', 'SELECT banner_legacy FROM v$version;');
    expect(flat(out)).toContain('COUNT(*) ---------- 1');
    expect(out).toContain('Enterprise Edition Release');
  });
  it('V$INSTANCE carries the 23ai columns', async () => {
    expect(flat(await sql('DESC v$instance'))).toMatch(/VERSION_LEGACY .*VERSION_FULL .*CON_ID .*INSTANCE_MODE .*EDITION .*FAMILY .*DATABASE_TYPE/);
  });
  it('the first online group is CURRENT with sequence 1', async () => {
    expect(flat(await sql('SELECT group#, sequence#, status FROM v$log ORDER BY 1;'))).toMatch(/1 1 CURRENT 2 0 UNUSED 3 0 UNUSED/);
  });
});

describe('tablespaces and CON_ID', () => {
  it('SYSTEM and UNDOTBS1 are MANUAL, TEMP is NOLOGGING UNIFORM with 1 MB extents', async () => {
    const out = flat(await sql('SET LINESIZE 200', 'COLUMN tablespace_name FORMAT a10', 'SELECT tablespace_name, logging, allocation_type, segment_space_management, initial_extent, next_extent FROM dba_tablespaces ORDER BY 1;'));
    expect(out).toContain('SYSTEM LOGGING SYSTEM MANUAL 65536');
    expect(out).toContain('UNDOTBS1 LOGGING SYSTEM MANUAL 65536');
    expect(out).toContain('TEMP NOLOGGING UNIFORM MANUAL 1048576 1048576');
    expect(out).toContain('USERS LOGGING SYSTEM AUTO 65536');
  });
  it('views that only lacked CON_ID have it, 0 for the CDB and 1 for the session container', async () => {
    const out = flat(await sql('SELECT DISTINCT con_id FROM v$sgainfo;', 'SELECT DISTINCT con_id FROM v$nls_parameters;'));
    expect(out).toMatch(/CON_ID -+ 0 .*CON_ID -+ 1/);
  });
});
