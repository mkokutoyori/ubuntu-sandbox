/**
 * PL/SQL compile errors against Oracle Database Free 23.26.4 (docker), b160/b161 batteries: PLS-00103 carries the position of the offending token and Oracle's own "Encountered the symbol ... when expecting one
 * of the following" text (missing ';' before END, expression expected after := or an operator, END instead of END LOOP, end of file), stored with the blank line and 3-space indent that USER_ERRORS shows and
 * wrapped at 65 columns by SHOW ERRORS; PLS-00410 rejects a duplicate parameter; PLS-00201 in an anonymous block repeats the statement start in its second header; the ORA-00942 / ORA-00904 of embedded SQL come
 * before "SQL Statement ignored" in USER_ERRORS; a trigger reports the position inside its body; a multi-line cell is printed one line per newline group by group.
 * Discrimination (git stash -- src/database): 12 of 13 cases fail before; the witness (PLS-00201 position of a procedure) passes either way.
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

const CAPTION = 'ERROR at line 1:';
const PROC = (name: string, body: string) => [`create or replace procedure ${name} as ${body}`, '/', `show errors procedure ${name}`];

describe('PLS-00103 in stored units', () => {
  it('WITNESS: an undeclared identifier in a procedure keeps its position', async () => {
    const out = await sql(...PROC('p3', 'begin y := 1; end;'));
    expect(out).toContain("1/23     PL/SQL: Statement ignored\n1/23     PLS-00201: identifier 'Y' must be declared");
  });
  it('a missing semicolon before END', async () => {
    const out = await sql(...PROC('p1', 'begin null end;'));
    expect(out).toContain('1/28     PLS-00103: Encountered the symbol "END" when expecting one of the\n         following:\n         ;\n         The symbol ";" was substituted for "END" to continue.');
  });
  it('an expression expected after :=', async () => {
    const out = await sql(...PROC('p2', 'x number; begin x := ; end;'));
    expect(out).toContain('1/38     PLS-00103: Encountered the symbol ";" when expecting one of the\n         following:\n         ( - + case mod new not null <an identifier>\n         <a double-quoted delimited-identifier> <a bind variable>');
  });
  it('END instead of END LOOP', async () => {
    const out = await sql(...PROC('p9', 'begin loop null; end; end;'));
    expect(out).toContain('1/37     PLS-00103: Encountered the symbol ";" when expecting one of the\n         following:\n         loop\n         The symbol "loop" was substituted for ";" to continue.');
  });
  it('USER_ERRORS keeps the blank line and the indent of the list', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 160', ...PROC('p1', 'begin null end;'), "SELECT text FROM user_errors WHERE name = 'P1';");
    expect(out).toContain('PLS-00103: Encountered the symbol "END" when expecting one of the following:\n\n   ;\nThe symbol ";" was substituted for "END" to continue.');
  });
  it('a duplicate parameter is PLS-00410 and the unit is INVALID', async () => {
    const out = await sql('create or replace procedure p7(a number, a number) as begin null; end;', '/', 'show errors procedure p7', "select status from user_objects where object_name = 'P7';");
    expect(out).toContain('Warning: Procedure created with compilation errors.');
    expect(out).toContain('0/0      PL/SQL: Compilation unit analysis terminated\n1/1      PLS-00410: duplicate fields in RECORD,TABLE or argument list are\n         not permitted');
    expect(out).toContain('INVALID');
  });
  it('embedded SQL errors come before the "SQL Statement ignored" line in USER_ERRORS', async () => {
    const out = await sql('SET PAGESIZE 100 LINESIZE 160', 'create or replace procedure p4 as x number; begin select 1 into x from nosuch; end;', '/', "select sequence, line, position, text from user_errors where name = 'P4' order by sequence;");
    expect(out.indexOf('PL/SQL: ORA-00942')).toBeGreaterThan(-1);
    expect(out.indexOf('PL/SQL: ORA-00942')).toBeLessThan(out.indexOf('PL/SQL: SQL Statement ignored'));
  });
});

describe('PLS-00103 in anonymous blocks and triggers', () => {
  it.each([
    ['declare x number; begin x := ; end;', 29, 30, 'PLS-00103: Encountered the symbol ";" when expecting one of the following:\n( - + case mod new not null <an identifier>'],
    ['begin null end;', 11, 12, 'PLS-00103: Encountered the symbol "END" when expecting one of the following:\n;\nThe symbol ";" was substituted for "END" to continue.'],
    ['begin loop null; end; end;', 20, 21, 'PLS-00103: Encountered the symbol ";" when expecting one of the following:\nloop\nThe symbol "loop" was substituted for ";" to continue.'],
    ["declare x number; begin x := 'a' || ; end;", 36, 37, 'PLS-00103: Encountered the symbol ";" when expecting one of the following:\n( - + case mod new null <an identifier>'],
  ])('%s', async (block, caret, column, detail) => {
    const out = await sql(block, '/');
    expect(out).toContain(`${block}\n${' '.repeat(caret)}*\n${CAPTION}\nORA-06550: line 1, column ${column}:\n${detail}`);
  });
  it('an undeclared identifier repeats the statement position', async () => {
    const out = await sql('begin x := 1; end;', '/');
    expect(out).toContain("ORA-06550: line 1, column 7:\nPLS-00201: identifier 'X' must be declared\nORA-06550: line 1, column 7:\nPL/SQL: Statement ignored");
  });
  it('a trigger reports the position inside its body', async () => {
    const out = await sql('create table hr.z_t (id number);', 'create or replace trigger z_trg3 before insert on hr.z_t for each row declare x number; begin x := ; end;', '/', 'show errors trigger z_trg3');
    expect(out).toContain('1/30     PLS-00103: Encountered the symbol ";" when expecting one of the');
  });
});
