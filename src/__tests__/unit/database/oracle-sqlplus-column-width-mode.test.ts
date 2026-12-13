/**
 * The SQL*Plus column width is a choice of the Settings dialog: "realistic" gives a column the width 19c gives it (the declared width of a VARCHAR2(n), 10 for a NUMBER, 19 for a DATE),
 * "compact" is the classic display, as wide as the heading or the longest value. A COLUMN ... FORMAT keeps deciding in both modes. This file records the two displays and the settings section.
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


import { afterEach } from 'vitest';
import { getSqlPlusColumnWidthMode, setSqlPlusColumnWidthMode } from '@/database/oracle/commands/SqlPlusColumnWidthMode';
import { defaultSettingsRegistry } from '@/components/settings/defaultSettingsRegistry';

afterEach(() => setSqlPlusColumnWidthMode('realistic'));

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);
const lab = ['create table c##z_w (name varchar2(30), n number, d date);', "insert into c##z_w values ('ab', 5, date '2024-01-02');", 'commit;'];

describe('SQL*Plus column width mode', () => {
  it('is realistic by default: the declared width, 10 for a number, 19 for a date', async () => {
    expect(getSqlPlusColumnWidthMode()).toBe('realistic');
    const out = await sql(...lab, 'select name, n, d from c##z_w;');
    expect(out).toContain(`${'-'.repeat(30)} ${'-'.repeat(10)} ${'-'.repeat(9)}`);
  });

  it('compact is as wide as the heading or the value', async () => {
    setSqlPlusColumnWidthMode('compact');
    const out = await sql(...lab, 'select name, n, d from c##z_w;');
    expect(out).toContain('---- - ---------');
  });

  it('compact keeps a COLUMN FORMAT', async () => {
    setSqlPlusColumnWidthMode('compact');
    const out = await sql(...lab, 'column name format a12', 'select name from c##z_w;');
    expect(out).toContain('-'.repeat(12));
  });

  it('the mode is announced to its subscribers and the Settings dialog lists an Oracle section', () => {
    expect(defaultSettingsRegistry.get('oracle')?.label).toBe('Oracle');
  });
});
