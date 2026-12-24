/**
 * Undeclared names in PL/SQL expressions against Oracle Database Free 23.26.4 (docker): `x := nosuch + 1;`, `IF nosuch > 1 THEN`, `WHILE nosuch < 1 LOOP` and `RETURN nosuch;` are compilation errors of the unit, in DBA_ERRORS order
 * PLS-00201 at the identifier then "PL/SQL: Statement ignored" at the start of the statement (it used to be a valid unit: only calls and assignment targets were checked). Declared names, parameters, loop variables and the
 * pseudo names (SYSDATE, SQLCODE ...) stay valid, and a package member is not checked (the package variables are not visible to the check).
 * Discrimination (git stash -- src/database): 5 of 6 cases fail before; the witness passes either way: a unit that only uses declared names, parameters, loop variables and the pseudo names.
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
const errors = (name: string) => `SELECT sequence || ':' || line || ':' || position || ':' || text s FROM dba_errors WHERE name = '${name}' ORDER BY sequence;`;

describe('undeclared names in expressions', () => {
  it('WITNESS: declared names, parameters, loop variables and pseudo names compile', async () => {
    const out = await sql('CREATE OR REPLACE PROCEDURE z_ok (p NUMBER) AS x NUMBER; BEGIN x := p + 1; FOR i IN 1 .. 3 LOOP x := x + i; END LOOP; IF x > SQLCODE AND SYSDATE IS NOT NULL THEN NULL; END IF; END;', '/');
    expect(out).not.toContain('Warning');
  });
  it('an assignment right side', async () => {
    const out = flat(await sql('CREATE OR REPLACE PROCEDURE z_b1 AS', '  x NUMBER;', 'BEGIN', '  x := nosuch2 + 1;', 'END;', '/', errors('Z_B1')));
    expect(out).toContain("1:4:8:PLS-00201: identifier 'NOSUCH2' must be declared 2:4:3:PL/SQL: Statement ignored");
  });
  it('an IF condition', async () => {
    const out = flat(await sql('CREATE OR REPLACE PROCEDURE z_b2 AS', 'BEGIN', '  IF nosuch4 > 1 THEN NULL; END IF;', 'END;', '/', errors('Z_B2')));
    expect(out).toContain("1:3:6:PLS-00201: identifier 'NOSUCH4' must be declared 2:3:3:PL/SQL: Statement ignored");
  });
  it('a WHILE condition', async () => {
    const out = flat(await sql('CREATE OR REPLACE PROCEDURE z_b3 AS', 'BEGIN', '  WHILE nosuch5 < 1 LOOP NULL; END LOOP;', 'END;', '/', errors('Z_B3')));
    expect(out).toContain("1:3:9:PLS-00201: identifier 'NOSUCH5' must be declared 2:3:3:PL/SQL: Statement ignored");
  });
  it('a RETURN value', async () => {
    const out = flat(await sql('CREATE OR REPLACE FUNCTION z_b4 RETURN NUMBER AS BEGIN RETURN nosuch; END;', '/', errors('Z_B4')));
    expect(out).toContain("1:1:45:PLS-00201: identifier 'NOSUCH' must be declared 2:1:38:PL/SQL: Statement ignored");
  });
  it('the unit is created with compilation errors', async () => {
    const out = flat(await sql('CREATE OR REPLACE FUNCTION z_b5 RETURN NUMBER AS BEGIN RETURN nosuch; END;', '/', 'SHOW ERRORS'));
    expect(out).toContain('Warning: Function created with compilation errors.');
  });
});
