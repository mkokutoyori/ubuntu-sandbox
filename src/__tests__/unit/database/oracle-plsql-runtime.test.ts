/**
 * PL/SQL runtime against Oracle Database Free 23.26.4 (docker), b173 battery: a missing element of an associative array raises NO_DATA_FOUND, PRAGMA EXCEPTION_INIT with a negative SQL code catches the SQL error,
 * assigning 123 to NUMBER(2) is ORA-06502 "number precision too large", PLS_INTEGER overflow is ORA-01426, and length('') is NULL.
 * Discrimination (git stash -- src/database): 3 of 6 cases fail before (NUMBER(2), PLS_INTEGER, length); the witness and the two cases already handled (missing element, EXCEPTION_INIT in this shape) pass either way.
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

const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);
const block = (declare: string, body: string) => sql(`declare ${declare} begin ${body} end;`, '/');

describe('PL/SQL runtime', () => {
  it('WITNESS: a present element of an associative array', async () => {
    expect(await block('type t is table of number index by pls_integer; a t;', 'a(1):=5; dbms_output.put_line(a(1));')).toContain('5');
  });
  it('a missing element is NO_DATA_FOUND', async () => {
    expect(await block('type t is table of number index by pls_integer; a t;', "begin dbms_output.put_line(a(9)); exception when no_data_found then dbms_output.put_line('ndf'); end;")).toContain('ndf');
  });
  it('EXCEPTION_INIT catches the SQL error', async () => {
    expect(await block('e exception; pragma exception_init(e,-1476);', "begin dbms_output.put_line(1/0); exception when e then dbms_output.put_line('caught'); end;")).toContain('caught');
  });
  it('NUMBER(2) overflow', async () => {
    expect(await block('n number(2);', 'n := 123;')).toContain('ORA-06502: PL/SQL: value or conversion error: number precision too large');
  });
  it('PLS_INTEGER overflow', async () => {
    expect(await block('n pls_integer;', 'n := 2147483647; n := n + 1;')).toContain('ORA-01426: numeric overflow');
  });
  it("length('') is NULL", async () => {
    expect(await block('', "dbms_output.put_line(nvl(to_char(length('')),'null'));")).toContain('null');
  });
});
