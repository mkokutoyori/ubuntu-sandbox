/**
 * Data Guard views against Oracle Database Free 23.26.4 (docker), one script on both sides: V$ARCHIVE_DEST kept 12 of its 43 columns and put the destination text in TARGET (Oracle:
 * PRIMARY for a local destination, STANDBY for a SERVICE one), a LOCATION destination was OPTIONAL (Oracle: MANDATORY unless OPTIONAL is written), V$ARCHIVE_DEST_STATUS held 7 columns
 * with DATABASE_MODE saying PRIMARY, V$DATABASE had 25 of 60 columns (no DATAGUARD_BROKER), V$DATAGUARD_CONFIG listed a primary row on a database with no Data Guard and named its columns
 * PROTECTION_MODE/CONFIGURATION_STATUS, V$DATAGUARD_STATUS typed FACILITY as a number, V$DATAGUARD_STATS and V$STANDBY_LOG lacked columns, and V$MANAGED_STANDBY did not exist.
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

beforeEach(() => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');
const count = (text: string) => Number(/COUNT\(\*\)\s+-+\s+(\d+)/.exec(text)![1]);
const described = async (view: string) => (await sql(`DESC ${view}`)).split('\n')
  .map(line => /^\s*([A-Z][A-Z0-9_$#]*)\s+(?:NOT NULL\s+)?[A-Z]/.exec(line)?.[1])
  .filter((name): name is string => !!name && name !== 'Name');

describe('V$ARCHIVE_DEST', () => {
  it('has the 41 columns of Oracle 19c', async () => {
    expect((await described('V$ARCHIVE_DEST')).length).toBe(41);
  });

  it('a local destination is PRIMARY, MANDATORY and its path is the DESTINATION', async () => {
    const row = flat(await sql("SELECT target, binding, destination FROM v$archive_dest WHERE dest_id = 1;"));
    expect(row).toMatch(/PRIMARY MANDATORY \/u01\/app\/oracle\/archivelog/);
  });

  it('a SERVICE destination is STANDBY and OPTIONAL, TRANSMIT_MODE follows ASYNC (witness of the target column)', async () => {
    await sql("ALTER SYSTEM SET log_archive_dest_2 = 'SERVICE=stby ASYNC DB_UNIQUE_NAME=STBY';");
    const row = flat(await sql("SELECT target, binding, destination, transmit_mode, db_unique_name FROM v$archive_dest WHERE dest_id = 2;"));
    expect(row).toMatch(/STANDBY OPTIONAL stby ASYNCHRONOUS STBY/);
  });

  it('OPTIONAL written on a LOCATION destination is kept', async () => {
    await sql("ALTER SYSTEM SET log_archive_dest_3 = 'LOCATION=/tmp OPTIONAL';");
    expect(flat(await sql("SELECT binding FROM v$archive_dest WHERE dest_id = 3;"))).toContain('OPTIONAL');
  });
});

describe('V$ARCHIVE_DEST_STATUS', () => {
  it('has the 21 columns of Oracle and a LOCAL OPEN row for the local destination', async () => {
    expect((await described('V$ARCHIVE_DEST_STATUS')).length).toBe(21);
    expect(flat(await sql("SELECT type, database_mode, recovery_mode, protection_mode FROM v$archive_dest_status WHERE dest_id = 1;")))
      .toMatch(/LOCAL OPEN IDLE MAXIMUM PERFORMANCE/);
  });
});

describe('V$DATABASE', () => {
  it('has the 59 columns of Oracle 19c and the broker is DISABLED by default', async () => {
    expect((await described('V$DATABASE')).length).toBe(59);
    expect(flat(await sql('SELECT dataguard_broker, guard_status, cdb FROM v$database;'))).toMatch(/DISABLED NONE YES/);
  });

  it('dg_broker_start = TRUE alone leaves DATAGUARD_BROKER DISABLED: only an enabled configuration turns it on', async () => {
    await sql('ALTER SYSTEM SET dg_broker_start = TRUE;');
    expect(flat(await sql('SELECT dataguard_broker FROM v$database;'))).toContain('DISABLED');
  });
});

describe('the other views', () => {
  it('V$DATAGUARD_CONFIG is empty without Data Guard', async () => {
    expect(count(await sql('SELECT COUNT(*) FROM v$dataguard_config;'))).toBe(0);
  });

  it('V$DATAGUARD_STATUS types FACILITY as text and V$MANAGED_STANDBY exists', async () => {
    expect(flat(await sql('SELECT facility, severity FROM v$dataguard_status WHERE ROWNUM = 1;'))).toMatch(/Log Transport Services Informational/);
    expect(count(await sql('SELECT COUNT(*) FROM v$managed_standby;'))).toBeGreaterThanOrEqual(0);
  });

  it('V$STANDBY_LOG, V$DATAGUARD_STATS and V$MANAGED_STANDBY have the columns of Oracle', async () => {
    for (const [view, expected] of [['V$STANDBY_LOG', 16], ['V$DATAGUARD_STATS', 8], ['V$MANAGED_STANDBY', 16], ['V$DATAGUARD_STATUS', 9], ['V$DATAGUARD_CONFIG', 5]] as const) {
      expect((await described(view)).length).toBe(expected);
    }
    expect(await described('V$DATAGUARD_CONFIG')).toContain('DEST_ROLE');
  });
});
