// Measured against Oracle 19.9 SQL*Plus: a numeric COLUMN ... FORMAT is as wide as its HEADING when the heading is longer
// (format 999, heading 'Ident' prints 'Ident'); the simulator cut the heading to the width of the format ('Iden').
// 2 of 4 cases fail before the fix; the witnesses (heading shorter than the format, character format keeping its width) pass either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

describe('numeric column heading width (19c)', () => {
  it('witness: a heading shorter than the format keeps the format width', async () => {
    const out = await sql('column a format 9999999 heading Id', 'select 1 a from dual;');
    expect(out).toContain('      Id\n-------');
  });
  it('witness: a character format keeps its width', async () => {
    const out = await sql('column c format a3 heading Ident', "select 'abcdef' c from dual;");
    expect(out).toContain('Ide\n---\nabc');
  });
  it('a longer heading widens a numeric format', async () => {
    const out = await sql('column a format 999 heading Ident', 'select 1 a from dual;');
    expect(out).toContain('Ident\n-----\n    1');
  });
  it('a longer heading widens a decimal format', async () => {
    const out = await sql('column a format 99.99 heading Hdrlong', 'select 1.5 a from dual;');
    expect(out).toContain('Hdrlong\n-------\n   1.50');
  });
});
