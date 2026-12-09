/**
 * Declared column types of the DBA_ / ALL_ / USER_ views against Oracle Database Free 23.26.4 (docker): the length of a character column and the precision of a number column come from DBA_TAB_COLUMNS of the real dictionary
 * (views/realColumnTypes.json, the columns whose declared type differed: OWNER and names are VARCHAR2(128) not (30), ALL_ERRORS.TYPE is VARCHAR2(19), NUMBER carries no precision where Oracle declares none). The declared length is the width SQL*Plus gives
 * the column, DESCRIBE prints it, so both used to disagree with a real session. Not closed (TODO.md [oracle-view-types]): the columns whose type CLASS differs (DATE for TIMESTAMP, VARCHAR2 for RAW / INTERVAL / CLOB).
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (a column whose declared type already matched, ALL_ERRORS.TEXT) passes either way.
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
