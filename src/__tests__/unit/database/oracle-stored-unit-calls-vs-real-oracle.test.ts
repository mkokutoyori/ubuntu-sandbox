/**
 * Stored-unit calls against Oracle Database Free 23.26.4 (docker), b96/b97 batteries: EXEC of a FUNCTION is a compile error (ORA-06550 / PLS-00221 / PL/SQL: Statement ignored) with the synthesised
 * block echoed and the caret on the name (the simulator printed "[object Object]"); the same error in a typed block follows a success message after a blank line; DROP of a missing package echoes the statement
 * and answers "Object Z_PK does not exist." (23ai wording, from the catalogue); USER_ARGUMENTS.DEFAULT_VALUE is a LONG.
 * Discrimination (git stash -- src/database): 4 of 5 cases fail before; the witness (EXEC of a procedure) passes either way.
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
const FUNC = ['CREATE OR REPLACE FUNCTION z_f (x NUMBER DEFAULT 1) RETURN NUMBER IS BEGIN RETURN x; END;', '/'];
const PROC = ['CREATE OR REPLACE PROCEDURE z_p AS BEGIN NULL; END;', '/'];

describe('stored unit calls', () => {
  it('WITNESS: EXEC of a procedure completes', async () => {
    expect(await sql(...PROC, 'EXEC z_p')).toContain('PL/SQL procedure successfully completed.');
  });
  it('EXEC of a function is a compile error with the block echoed', async () => {
    const out = await sql(...FUNC, 'EXEC z_f(2)');
    expect(out).toContain("BEGIN z_f(2); END;\n\n      *\nERROR at line 1:\nORA-06550: line 1, column 7:\nPLS-00221: 'Z_F' is not a procedure or is undefined\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored");
    expect(out).not.toContain('[object Object]');
  });
  it('a typed block failing after a success message is preceded by a blank line', async () => {
    const out = await sql(...FUNC, 'BEGIN z_f(2); END;', '/');
    expect(out).toContain('Function created.\n\nBEGIN z_f(2); END;');
  });
  it('DROP PACKAGE of a missing package echoes the statement', async () => {
    expect(await sql('DROP PACKAGE z_nopk;')).toContain('DROP PACKAGE z_nopk\n*\nERROR at line 1:\nORA-04043: Object Z_NOPK does not exist.');
  });
  it('DEFAULT_VALUE of USER_ARGUMENTS is a LONG', async () => {
    expect(await sql('DESC user_arguments')).toMatch(/DEFAULT_VALUE\s+LONG/);
  });
});
