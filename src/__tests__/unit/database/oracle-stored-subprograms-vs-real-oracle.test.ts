/**
 * Stored subprograms against Oracle Database Free 23.26.4 (docker), one script on both sides: CREATE FUNCTION refused DETERMINISTIC / PIPELINED / RESULT_CACHE / PARALLEL_ENABLE / AUTHID between RETURN and IS (ORA-24344 and
 * no function); DBA_ARGUMENTS was empty and DBA_PROCEDURES lacked OVERLOAD, SUBPROGRAM_ID, DETERMINISTIC from the declaration, the package row and IS_FUNCTION / IS_PROCEDURE; a package function called from SQL by its
 * three-part name (schema.pkg.fn) was a parse error; the position of PLS-00201 started at line 2 (Oracle: the line and column in the source without CREATE OR REPLACE) (Oracle: line 1, column 28 for a one-line unit); EXEC with an undeclared bind variable ran (Oracle: SP2-0552); a parameter type with a comma (NUMBER(10,2)) split the parameter list.
 * Discrimination (git stash of the tracked sources): 8 of 9 cases fail before the fix; the witness passes either way.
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

beforeEach(async () => {
  __setSuperuserIsOsdba(true);
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'ORA');
  await sql('CREATE USER zzs IDENTIFIED BY "Pw_12345" QUOTA UNLIMITED ON users;',
    "CREATE OR REPLACE PROCEDURE zzs.p1 (a IN NUMBER, b OUT VARCHAR2, c IN OUT DATE, d NUMBER DEFAULT 5, e NUMBER(10,2) DEFAULT 1) AS BEGIN b := 'x'; END;", '/',
    "CREATE OR REPLACE FUNCTION zzs.f1 (x NUMBER) RETURN VARCHAR2 DETERMINISTIC AS BEGIN RETURN 'v'; END;", '/',
    'CREATE OR REPLACE PACKAGE zzs.pk AS PROCEDURE pa (n IN NUMBER); FUNCTION pf (s VARCHAR2) RETURN NUMBER; PROCEDURE pa (n IN VARCHAR2); END;', '/',
    'CREATE OR REPLACE PACKAGE BODY zzs.pk AS PROCEDURE pa (n IN NUMBER) IS BEGIN NULL; END; FUNCTION pf (s VARCHAR2) RETURN NUMBER IS BEGIN RETURN 1; END; PROCEDURE pa (n IN VARCHAR2) IS BEGIN NULL; END; END;', '/');
});

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const flat = (text: string) => text.replace(/\s+/g, ' ');

describe('CREATE FUNCTION attributes', () => {
  it('witness: the procedure and the package exist and are VALID', async () => {
    const out = flat(await sql("SELECT object_name || ':' || status AS s FROM dba_objects WHERE owner = 'ZZS' AND object_type IN ('PROCEDURE', 'PACKAGE') ORDER BY 1;"));
    expect(out).toContain('P1:VALID');
    expect(out).toContain('PK:VALID');
  });
  it('accepts DETERMINISTIC and reports it', async () => {
    expect(flat(await sql("SELECT object_name || ':' || deterministic || ':' || object_type AS s FROM dba_procedures WHERE owner = 'ZZS' AND object_name = 'F1';"))).toContain('F1:YES:FUNCTION');
  });
});

describe('DBA_PROCEDURES and DBA_ARGUMENTS', () => {
  it('lists the package row, the members with their overload and subprogram id', async () => {
    const out = flat(await sql("SELECT NVL(procedure_name, '-') || ':' || NVL(TO_CHAR(overload), '-') || ':' || subprogram_id AS s FROM dba_procedures WHERE owner = 'ZZS' AND object_name = 'PK' ORDER BY subprogram_id, overload;"));
    expect(out).toContain('-:-:0 PA:1:1 PF:-:2 PA:2:3');
  });
  it('lists the return value first (position 0) and each parameter with its mode', async () => {
    const out = flat(await sql("SELECT NVL(argument_name, '-') || ':' || position || ':' || sequence || ':' || data_type || ':' || in_out || ':' || defaulted AS s FROM dba_arguments WHERE owner = 'ZZS' AND object_name = 'F1' ORDER BY sequence;"));
    expect(out).toContain('-:0:1:VARCHAR2:OUT:N X:1:2:NUMBER:IN:N');
  });
  it('shows IN/OUT, DEFAULTED and a precision-carrying type as one parameter', async () => {
    const out = flat(await sql("SELECT argument_name || ':' || data_type || ':' || in_out || ':' || defaulted AS s FROM dba_arguments WHERE owner = 'ZZS' AND object_name = 'P1' ORDER BY sequence;"));
    expect(out).toContain('C:DATE:IN/OUT:N D:NUMBER:IN:Y E:NUMBER:IN:Y');
  });
  it('keeps the overload number of package members in DBA_ARGUMENTS', async () => {
    const out = flat(await sql("SELECT package_name || '.' || object_name || ':' || NVL(TO_CHAR(overload), '-') || ':' || data_type AS s FROM dba_arguments WHERE owner = 'ZZS' AND package_name = 'PK' ORDER BY object_name, overload, sequence;"));
    expect(out).toContain('PK.PA:1:NUMBER PK.PA:2:VARCHAR2 PK.PF:-:NUMBER PK.PF:-:VARCHAR2');
  });
});

describe('calls and errors', () => {
  it('calls a package function from SQL by schema.package.function', async () => {
    expect(flat(await sql("SELECT zzs.pk.pf('a') AS x FROM dual;"))).toMatch(/X -+ 1/);
  });
  it('reports PLS-00201 at its line and column in a one-line unit', async () => {
    await sql('CREATE OR REPLACE PROCEDURE zzs.bad AS BEGIN undefined_proc; END;', '/');
    expect(flat(await sql("SELECT line || ':' || position || ':' || text AS s FROM dba_errors WHERE owner = 'ZZS' AND name = 'BAD' ORDER BY sequence;"))).toContain("1:28:PLS-00201: identifier 'UNDEFINED_PROC' must be declared 1:28:PL/SQL: Statement ignored");
  });
  it('refuses EXEC with an undeclared bind variable (SP2-0552)', async () => {
    expect(await sql('EXEC zzs.p1(1, :b, SYSDATE)')).toContain('SP2-0552: Bind variable "B" not declared.');
  });
});
