/**
 * SET DESCRIBE against Oracle Database Free 23.26.4 (docker): SHOW DESCRIBE answers `describe ANNOTATION OFF DEPTH 1 LINENUM OFF INDENT ON`, SET DESCRIBE LINENUM ON numbers the columns of DESCRIBE (a 5 wide number and a name column 10 narrower),
 * DEPTH takes 1 to 50 or ALL (50) and refuses 0 with SP2-0547, several options go in one command. ANNOTATION, DEPTH and INDENT are stored and shown but have nothing to act on here (DESCRIBE has no nested object columns to indent or cut):
 * recorded in TODO.md [oracle-sqlplus-display]. The whole command was SP2-0158 here.
 * Discrimination (git stash -- src/database): 4 of 6 cases fail before; the witnesses pass either way: a plain DESCRIBE and the return to it when LINENUM is turned off.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nSET LINESIZE 100\n${lines.join('\n')}\nEXIT\nEOF`);
const rows = (text: string) => text.split('\n').map(line => line.trimEnd());
const TABLE = 'CREATE TABLE z_d (id NUMBER NOT NULL, nm VARCHAR2(10));';

describe('SET DESCRIBE', () => {
  it('WITNESS: a plain DESCRIBE has no line numbers', async () => {
    expect(rows(await sql(TABLE, 'DESC z_d'))).toContain(' ID                                                    NOT NULL NUMBER');
  });
  it('SHOW DESCRIBE starts at the defaults', async () => {
    expect(await sql('SHOW DESCRIBE')).toContain('describe ANNOTATION OFF DEPTH 1 LINENUM OFF INDENT ON');
  });
  it('LINENUM ON numbers the columns', async () => {
    const out = rows(await sql(TABLE, 'SET DESCRIBE LINENUM ON', 'DESC z_d'));
    expect(out).toContain('    1      ID                                          NOT NULL NUMBER');
    expect(out).toContain('    2      NM                                                   VARCHAR2(10)');
    expect(out).toContain('           Name                                        Null?    Type');
  });
  it('several options in one command, DEPTH ALL is 50', async () => {
    expect(await sql('SET DESCRIBE DEPTH ALL INDENT OFF ANNOTATION ON', 'SHOW DESCRIBE')).toContain('describe ANNOTATION ON DEPTH 50 LINENUM OFF INDENT OFF');
  });
  it('DEPTH 0 is SP2-0547', async () => {
    expect(await sql('SET DESCRIBE DEPTH 0')).toContain('SP2-0547: depth option 0 out of range (1 through 50)');
  });
  it('turning LINENUM off restores the plain layout', async () => {
    expect(rows(await sql(TABLE, 'SET DESCRIBE LINENUM ON', 'SET DESCRIBE LINENUM OFF', 'DESC z_d'))).toContain(' ID                                                    NOT NULL NUMBER');
  });
});
