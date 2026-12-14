/**
 * PL/SQL calls against Oracle Database Free 23.26.4 (docker): CALL was SP2-0734 (unknown command) - it runs a procedure (`Call completed.`), a function with INTO :bind, answers ORA-06553 PLS-306 for a wrong
 * argument count and ORA-06576 for a name that is not a routine, a function without INTO or a call without parentheses, each with its marker under the routine name; a block calling a stored routine with the wrong
 * number of arguments or a function as a procedure ran as if nothing was wrong (PLS-00306, PLS-00221 now); a DBMS_OUTPUT line starting with `ORA-` (SQLERRM printed in a handler) was taken for the failure of the
 * block and printed under `ERROR at line 1:`; ALTER PROCEDURE/FUNCTION/PACKAGE ... COMPILE only said `altered` (it recompiles now, answers `Warning: ... altered with compilation errors.` and `Package body altered.`);
 * USER_PROCEDURES listed a unit that failed to compile and lacked the triggers; SHOW ERRORS PROCEDURE x heads its list with the bare name.
 * Not closed (TODO.md): the static errors of a block (PLS-00306, PLS-00221, PLS-00905) are raised when the block runs, with ORA-06512, where Oracle raises them at compile time as ORA-06550 with line and column
 * and runs nothing; the text of PLS-00103 lists what was expected; PLS-00230 (OUT parameter with a default) is not checked.
 * Discrimination (git stash -- src/database): 11 of 13 cases fail before; two pass either way: the witness (a procedure called from a block) and ALTER ... COMPILE of a clean unit (the stub already answered `altered`).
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
const UNITS = [
  'SET SERVEROUTPUT ON',
  "CREATE OR REPLACE PROCEDURE pc (x IN NUMBER) IS BEGIN DBMS_OUTPUT.PUT_LINE('pc ' || x); END;", '/',
  'CREATE OR REPLACE FUNCTION fc (x NUMBER) RETURN NUMBER IS BEGIN RETURN x * 2; END;', '/',
];

describe('CALL', () => {
  it('witness: a block calls the procedure', async () => {
    expect(await sql(...UNITS, 'BEGIN pc(3); END;', '/')).toContain('pc 3');
  });
  it('runs a procedure', async () => {
    const out = await sql(...UNITS, 'CALL pc(3);');
    expect(out).toContain('pc 3');
    expect(out).toContain('Call completed.');
  });
  it('a function needs INTO and fills the bind', async () => {
    const out = flat(await sql(...UNITS, 'VAR r NUMBER', 'CALL fc(2) INTO :r;', 'PRINT r'));
    expect(out).toContain('Call completed.');
    expect(out).toContain('R ---------- 4');
  });
  it('wrong argument count: ORA-06553 with its marker under the routine', async () => {
    expect(await sql(...UNITS, 'CALL pc(1, 2);')).toContain("call pc(1, 2)".replace('call', 'CALL') + "\n     *\nERROR at line 1:\nORA-06553: PLS-306: wrong number or types of arguments in call to 'PC'");
  });
  it('not a routine: ORA-06576 for an unknown name, a function without INTO and a call without parentheses', async () => {
    const out = await sql(...UNITS, 'CALL nothere(1);', 'CALL fc(2);', 'CALL pc;');
    expect(out.match(/ORA-06576: not a valid function or procedure name/g)).toHaveLength(3);
    expect(out).toContain('CALL nothere(1)\n     *');
  });
});

describe('calls from a block', () => {
  it('a missing, an extra and an unknown named argument are PLS-00306', async () => {
    const out = await sql(...UNITS, 'BEGIN pc(); END;', '/', 'BEGIN pc(1, 2); END;', '/', 'BEGIN pc(q => 1); END;', '/');
    expect(out.match(/PLS-00306: wrong number or types of arguments in call to 'PC'/g)).toHaveLength(3);
  });
  it('a function is not a procedure', async () => {
    expect(await sql(...UNITS, 'BEGIN fc(1); END;', '/')).toContain("PLS-00221: 'FC' is not a procedure or is undefined");
  });
  it('a DBMS_OUTPUT line that starts with ORA- is output, not an error', async () => {
    const out = await sql('SET SERVEROUTPUT ON', "DECLARE v NUMBER; BEGIN v := 1/0; EXCEPTION WHEN ZERO_DIVIDE THEN DBMS_OUTPUT.PUT_LINE(SQLERRM || ' ' || SQLCODE); END;", '/');
    expect(out).toContain('ORA-01476: divisor is equal to zero -1476\n\nPL/SQL procedure successfully completed.');
    expect(out).not.toContain('ERROR at line 1');
  });
});

describe('compilation', () => {
  const BAD = ['CREATE OR REPLACE PROCEDURE bad IS BEGIN x := ; END;', '/'];
  it('ALTER PROCEDURE ... COMPILE recompiles and keeps the answer of a clean unit', async () => {
    expect(await sql(...UNITS, 'ALTER PROCEDURE pc COMPILE;', 'ALTER FUNCTION fc COMPILE;')).toContain('Procedure altered.');
  });
  it('ALTER PROCEDURE ... COMPILE of a broken unit warns', async () => {
    expect(await sql(...BAD, 'ALTER PROCEDURE bad COMPILE;')).toContain('Warning: Procedure altered with compilation errors.');
  });
  it('ALTER PACKAGE ... COMPILE BODY says Package body altered.', async () => {
    const out = await sql('CREATE OR REPLACE PACKAGE pk IS PROCEDURE run; END pk;', '/', 'CREATE OR REPLACE PACKAGE BODY pk IS PROCEDURE run IS BEGIN NULL; END; END pk;', '/', 'ALTER PACKAGE pk COMPILE BODY;', 'ALTER PACKAGE pk COMPILE;');
    expect(out).toContain('Package body altered.');
    expect(out).toContain('Package altered.');
  });
  it('USER_PROCEDURES lists triggers and leaves out a unit that failed to compile', async () => {
    const out = flat(await sql(...UNITS, ...BAD, 'CREATE TABLE hr.t (a NUMBER);', 'CREATE OR REPLACE TRIGGER trg1 BEFORE INSERT ON hr.t BEGIN NULL; END;', '/', 'COLUMN object_name FORMAT a10', "SELECT object_name FROM user_procedures WHERE object_name IN ('PC', 'BAD', 'TRG1') ORDER BY 1;"));
    expect(out).toContain('PC TRG1');
    expect(out).not.toMatch(/OBJECT_NAME[\s-]+BAD/);
  });
  it('SHOW ERRORS PROCEDURE name heads the list with the bare name', async () => {
    expect(await sql(...BAD, 'SHOW ERRORS PROCEDURE bad')).toMatch(/Errors for PROCEDURE BAD:/);
  });
});
