/**
 * SHOW ERRORS against Oracle Database Free 23.26.4 (docker): the errors of a unit come out ordered by line and position and, at the same place, "PL/SQL: Statement ignored" before the PLS-00201 it accompanies (the dictionary view keeps them in the
 * other order by SEQUENCE: PLS-00201 first, the simulator's DBA_ERRORS already does that and stays as it was).
 * Discrimination (git stash -- src/database): 1 of 2 cases fails before; the witness (DBA_ERRORS by SEQUENCE) passes either way.
 * Not closed (TODO.md [oracle-plsql-compile]): an undeclared name in an expression (right side of :=, RETURN, conditions) is not a compilation error here, PLS-00103 has Oracle's long wording and a column the simulator does not give.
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
const UNIT = ['CREATE OR REPLACE PROCEDURE z_bad AS BEGIN undefined_proc; END;', '/'];

describe('SHOW ERRORS', () => {
  it('WITNESS: DBA_ERRORS keeps the order of SEQUENCE', async () => {
    expect(flat(await sql(...UNIT, "SELECT sequence || ':' || text s FROM dba_errors WHERE name = 'Z_BAD' ORDER BY sequence;"))).toContain("1:PLS-00201: identifier 'UNDEFINED_PROC' must be declared 2:PL/SQL: Statement ignored");
  });
  it('lists "Statement ignored" before the PLS-00201 at the same position', async () => {
    expect(flat(await sql(...UNIT, 'SHOW ERRORS'))).toMatch(/1\/26 PL\/SQL: Statement ignored 1\/26 PLS-00201: identifier 'UNDEFINED_PROC' must be declared/);
  });
});
