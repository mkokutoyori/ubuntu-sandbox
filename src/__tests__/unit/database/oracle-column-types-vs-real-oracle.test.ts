/**
 * Column type metadata against Oracle Database Free 23.26.4 (docker), one table of eleven column types read through USER_TAB_COLUMNS and DESCRIBE: NUMBER(5) has DATA_SCALE 0,
 * TIMESTAMP is TIMESTAMP(6) with scale 6 (TIMESTAMP(3) WITH TIME ZONE: length 13, scale 3), BINARY_DOUBLE has length 8, NUMBER(5,-2) keeps its negative scale and DESCRIBE prints NUMBER(5,-2),
 * NUMBER(*,2) parses (it was ORA-00900) and DESCRIBE prints NUMBER(38,2), TIMESTAMP(3) WITH TIME ZONE parses (precision before WITH).
 * Not closed: INTEGER (Oracle: DATA_PRECISION null, scale 0; the simulator keeps 38) and INTERVAL DAY(2) TO SECOND(3), recorded in TODO.md.
 * Discrimination (git stash -- src/database): 7 of 7 cases fail before, the witness included, because the shared CREATE TABLE was refused (ORA-00900) by NUMBER(*,2); the witness NUMBER(10,2) alone passed.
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
const CREATE = 'CREATE TABLE zct (a NUMBER(5), b NUMBER, c NUMBER(10,2), d NUMBER(*,2), g TIMESTAMP, h TIMESTAMP(3) WITH TIME ZONE, j NUMBER(5,-2), k BINARY_DOUBLE);';
const catalogue = async (column: string) => flat(await sql(CREATE, 'SET LINESIZE 200', 'COLUMN data_type FORMAT a32', `SELECT data_type, data_length, data_precision, data_scale FROM user_tab_columns WHERE table_name = 'ZCT' AND column_name = '${column}';`));

describe('USER_TAB_COLUMNS', () => {
  it('witness: NUMBER(10,2) is 22 / 10 / 2', async () => { expect(await catalogue('C')).toContain('NUMBER 22 10 2'); });
  it('NUMBER(5) has scale 0', async () => { expect(await catalogue('A')).toContain('NUMBER 22 5 0'); });
  it('NUMBER(5,-2) keeps its negative scale', async () => { expect(await catalogue('J')).toContain('NUMBER 22 5 -2'); });
  it('TIMESTAMP is TIMESTAMP(6) with scale 6', async () => { expect(await catalogue('G')).toContain('TIMESTAMP(6) 11 6'); });
  it('TIMESTAMP(3) WITH TIME ZONE has length 13 and scale 3', async () => { expect(await catalogue('H')).toContain('TIMESTAMP(3) WITH TIME ZONE 13 3'); });
  it('BINARY_DOUBLE has length 8', async () => { expect(await catalogue('K')).toContain('BINARY_DOUBLE 8'); });
});

describe('DESCRIBE', () => {
  it('prints NUMBER(5,-2), NUMBER(38,2), NUMBER and TIMESTAMP(3) WITH TIME ZONE like Oracle', async () => {
    const text = flat(await sql(CREATE, 'DESCRIBE zct'));
    expect(text).toContain('J NUMBER(5,-2)');
    expect(text).toContain('D NUMBER(38,2)');
    expect(text).toContain('B NUMBER ');
    expect(text).toContain('H TIMESTAMP(3) WITH TIME ZONE');
  });
});
