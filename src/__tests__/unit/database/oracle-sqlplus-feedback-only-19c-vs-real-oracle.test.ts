/**
 * SET FEEDBACK ONLY measured on Oracle Database 19c 19.9 (docker, doctorkirk/oracle-19c), battery b114: the rows of a query are not displayed, only the feedback line ("1 row selected."), SHOW FEEDBACK reads "feedback ONLY SQL_ID OFF", and SET FEEDBACK ON turns the rows back on; the simulator ignored ONLY and displayed everything.
 * Discrimination (git stash -- src/database): 2 of 3 cases fail before; the witness (SET FEEDBACK ON displays the rows) passes either way.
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



const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\n${lines.join('\n')}\nEXIT\nEOF`);

describe('SET FEEDBACK ONLY', () => {
  it('hides the rows and keeps the feedback', async () => {
    const out = await sql('set feedback only', "select 'zorglub' c from dual;");
    expect(out).toContain('1 row selected.');
    expect(out).not.toContain('zorglub');
  });
  it('SHOW FEEDBACK says ONLY', async () => {
    expect(await sql('set feedback only', 'show feedback')).toContain('feedback ONLY SQL_ID OFF');
  });
  it('witness: SET FEEDBACK ON shows the rows again', async () => {
    expect(await sql('set feedback only', 'set feedback on', "select 'zorglub' c from dual;")).toContain('zorglub');
  });
});
