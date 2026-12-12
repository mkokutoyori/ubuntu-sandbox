/**
 * PL/SQL runtime errors against Oracle Database Free 23.26.4 (docker), b124 battery of 24 blocks: assigning an element of a nested table or varray that was only declared is ORA-06531 (it worked), EXTEND on it too; assigning
 * beyond COUNT is ORA-06533 (it grew the table); RAISE of a user-defined exception nobody handled is ORA-06510 (the simulator invented ORA-20001: exception E); RAISE_APPLICATION_ERROR outside -20999..-20000 is ORA-21000;
 * a closed cursor closed again is "ORA-01001: cursor number is invalid or does not exist"; SELECT INTO two rows is "ORA-01422: exact fetch returned more than the requested number of rows (1)" without a line trace;
 * GOTO to an undefined label is a compile error (ORA-06550, PLS-00201 on the label, Statement ignored on the GOTO) where the simulator printed "[object Object]".
 * Discrimination (git stash -- src/database): 8 of 9 cases fail before; the witness (an associative array needs no constructor) passes either way.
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
const block = (...lines: string[]) => sql(...lines, '/');

describe('PL/SQL runtime errors', () => {
  it('WITNESS: an associative array is usable without a constructor', async () => {
    expect(await block('SET SERVEROUTPUT ON', 'DECLARE TYPE t IS TABLE OF NUMBER INDEX BY PLS_INTEGER; v t; BEGIN v(5) := 1; DBMS_OUTPUT.PUT_LINE(v(5)); END;')).toContain('PL/SQL procedure successfully completed.');
  });
  it('an element of an uninitialised nested table is ORA-06531', async () => {
    expect(await block('DECLARE TYPE t IS TABLE OF NUMBER; v t; BEGIN v(1) := 1; END;')).toContain('ORA-06531: Reference to uninitialized collection');
  });
  it('EXTEND on an uninitialised nested table is ORA-06531', async () => {
    expect(await block('DECLARE TYPE t IS TABLE OF NUMBER; v t; BEGIN v.EXTEND; END;')).toContain('ORA-06531: Reference to uninitialized collection');
  });
  it('an element beyond COUNT is ORA-06533', async () => {
    expect(await block('DECLARE TYPE t IS TABLE OF NUMBER; v t := t(); BEGIN v.EXTEND; v(5) := 1; END;')).toContain('ORA-06533: Subscript beyond count');
  });
  it('an unhandled user-defined exception is ORA-06510', async () => {
    expect(await block('DECLARE e EXCEPTION; BEGIN RAISE e; END;')).toContain('ORA-06510: PL/SQL: unhandled user-defined exception');
  });
  it('RAISE_APPLICATION_ERROR out of range is ORA-21000', async () => {
    expect(await block("BEGIN RAISE_APPLICATION_ERROR(-19999, 'bad'); END;")).toContain('ORA-21000: error number argument to raise_application_error of -19999 is out of\nrange');
  });
  it('a cursor closed twice', async () => {
    expect(await block('DECLARE c SYS_REFCURSOR; BEGIN OPEN c FOR SELECT 1 FROM dual; CLOSE c; CLOSE c; END;')).toContain('ORA-01001: cursor number is invalid or does not exist');
  });
  it('SELECT INTO two rows, without a line trace', async () => {
    const out = await block('DECLARE x NUMBER; BEGIN SELECT 1 INTO x FROM (SELECT 1 FROM dual UNION ALL SELECT 2 FROM dual); END;');
    expect(out).toContain('ORA-01422: exact fetch returned more than the requested number of rows (1)');
    expect(out).not.toContain('ORA-06512');
  });
  it('GOTO to an undefined label is a compile error', async () => {
    const out = await block('BEGIN GOTO nolabel; END;');
    expect(out).toContain("ORA-06550: line 1, column 12:\nPLS-00201: identifier 'NOLABEL' must be declared\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored");
    expect(out).not.toContain('[object Object]');
  });
});
