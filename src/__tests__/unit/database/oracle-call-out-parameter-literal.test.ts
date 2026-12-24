/**
 * CALL with a non-bind actual for an OUT / IN OUT parameter against Oracle Database Free 23.26.4 (docker), b140 battery: NULL gives ORA-06553 / PLS-306 printed twice, any other literal or expression gives
 * ORA-06577 "output parameter not a bind variable", the caret under the argument list (col 6), and the echoed statement keeps the typed :bind (the simulator echoed it without the colon and answered ORA-06576).
 * Discrimination (git stash -- src/database): 3 of 4 cases fail before; the witness (bind for the OUT parameter) passes either way.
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

const PROC = ['CREATE OR REPLACE PROCEDURE z_p (a IN NUMBER, b OUT VARCHAR2, c IN OUT DATE) AS BEGIN b := \'x\'; END;', '/'];
const CAPTION = 'ERROR at line 1:';

describe('CALL with a literal for an OUT parameter', () => {
  it('WITNESS: binds for the OUT and IN OUT parameters complete', async () => {
    const out = await sql(...PROC, 'variable v varchar2(10)', 'variable d varchar2(30)', 'call z_p(1,:v,:d);');
    expect(out).toContain('Call completed.');
  });
  it('NULL for an OUT parameter is PLS-306, printed twice', async () => {
    const out = await sql(...PROC, 'call z_p(1,null,null);');
    expect(out).toContain(`call z_p(1,null,null)\n     *\n${CAPTION}\nORA-06553: PLS-306: wrong number or types of arguments in call to 'Z_P'\nORA-06553: PLS-306: wrong number or types of arguments in call to 'Z_P'`);
  });
  it('a literal for an OUT parameter is ORA-06577', async () => {
    const out = await sql(...PROC, "call z_p(1,'x',sysdate);");
    expect(out).toContain(`call z_p(1,'x',sysdate)\n     *\n${CAPTION}\nORA-06577: output parameter not a bind variable`);
  });
  it('the echo keeps the typed colon of a bind', async () => {
    const out = await sql(...PROC, 'variable v varchar2(10)', 'call z_p(1,:v,sysdate);');
    expect(out).toContain(`call z_p(1,:v,sysdate)\n     *\n${CAPTION}\nORA-06577: output parameter not a bind variable`);
  });
});
