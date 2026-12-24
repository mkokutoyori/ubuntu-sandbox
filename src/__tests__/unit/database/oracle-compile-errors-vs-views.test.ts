/**
 * Compilation errors of a stored subprogram, measured on Oracle Database Free 23.26.4 (docker) with one script run on both sides: a procedure calling an undeclared name is stored
 * INVALID with "Warning: Procedure created with compilation errors.", DBA_ERRORS carries "PLS-00201: identifier 'XXX' must be declared" and "PL/SQL: Statement ignored" at the
 * position of the name, and SHOW ERRORS prints them; the simulator checked the syntax only and answered "Procedure created." with a VALID object.
 * Discrimination (git stash of the tracked sources, 4 cases): 2 fall before the fix; the two others (correct names compile, a replaced unit becomes VALID) pass either way and guard against false positives. Measured positions (line 3, column 3) are the real ones.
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

describe('undeclared identifiers', () => {
  it('a call to an undeclared name is a compilation error of the unit', async () => {
    const output = await sql('CREATE OR REPLACE PROCEDURE system.bad AS', 'BEGIN', '  xxx;', 'END;', '/');
    expect(output).toContain('Warning: Procedure created with compilation errors.');
    expect(flat(await sql("SELECT status FROM dba_objects WHERE owner = 'SYSTEM' AND object_name = 'BAD';"))).toContain('INVALID');
    const errors = flat(await sql("SELECT sequence, line, position, text FROM dba_errors WHERE owner = 'SYSTEM' AND name = 'BAD' ORDER BY sequence;"));
    expect(errors).toMatch(/1 3 3 PLS-00201: identifier 'XXX' must be declared/);
    expect(errors).toMatch(/2 3 3 PL\/SQL: Statement ignored/);
  });

  it('an assignment to an undeclared variable is one too', async () => {
    const output = await sql('CREATE OR REPLACE PROCEDURE system.bad2 AS', 'BEGIN', '  total := 1;', 'END;', '/');
    expect(output).toContain('Warning: Procedure created with compilation errors.');
    expect(flat(await sql("SELECT text FROM dba_errors WHERE owner = 'SYSTEM' AND name = 'BAD2' AND sequence = 1;"))).toContain("PLS-00201: identifier 'TOTAL' must be declared");
  });

  it('declared names, parameters, loop variables, stored procedures and RAISE_APPLICATION_ERROR compile (witness)', async () => {
    await sql('CREATE OR REPLACE PROCEDURE system.helper AS', 'BEGIN', '  NULL;', 'END;', '/');
    const output = await sql(
      'CREATE OR REPLACE PROCEDURE system.good(p_in IN NUMBER) AS', '  v_total NUMBER := 0;', 'BEGIN', '  FOR i IN 1 .. 3 LOOP', '    v_total := v_total + i;', '  END LOOP;',
      '  helper;', '  v_total := p_in;', '  IF v_total > 100 THEN', '    RAISE_APPLICATION_ERROR(-20001, \'too big\');', '  END IF;', 'END;', '/');
    expect(output).toContain('Procedure created.');
    expect(output).not.toContain('compilation errors');
    expect(flat(await sql("SELECT status FROM dba_objects WHERE owner = 'SYSTEM' AND object_name = 'GOOD';"))).toContain('VALID');
  });

  it('an invalid unit is VALID again once it is replaced by a correct one', async () => {
    await sql('CREATE OR REPLACE PROCEDURE system.fix AS', 'BEGIN', '  xxx;', 'END;', '/');
    await sql('CREATE OR REPLACE PROCEDURE system.fix AS', 'BEGIN', '  NULL;', 'END;', '/');
    expect(flat(await sql("SELECT status FROM dba_objects WHERE owner = 'SYSTEM' AND object_name = 'FIX';"))).toContain('VALID');
    expect(flat(await sql("SELECT COUNT(*) FROM dba_errors WHERE owner = 'SYSTEM' AND name = 'FIX';"))).toMatch(/COUNT\(\*\) -+ 0\b/);
  });
});
