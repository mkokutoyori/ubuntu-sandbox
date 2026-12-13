/**
 * Battery b175 against Oracle Database 19c 19.9 (docker, non-CDB): an anonymous block that fails rolls back every change it made (statement-level atomicity), SQLERRM(n) answers the message file's text ("(.)" for the
 * placeholders, "-n: non-ORACLE exception" for an unknown code, the code 100 and 0 special cases), DBMS_OUTPUT.DISABLE silences the buffer, DBMS_OUTPUT.ENABLE(10) is raised to the 2000 byte minimum, and SQL%ROWCOUNT is NULL
 * until a statement has run in the block.
 * Discrimination (git stash -- src/database): 6 of 8 cases fail before; the witnesses (a successful block keeps its insert, ENABLE(10) is accepted) pass either way.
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


const sql = (...lines: string[]) => server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\nset linesize 150\nset pagesize 0\nset serveroutput on\n${lines.join('\n')}\nEXIT\nEOF`);

const lab = (...lines: string[]) => sql('create user c##z_t identified by x quota unlimited on users;', 'grant create session, create table to c##z_t;', 'connect c##z_t/x',
  'set serveroutput on', 'create table t (id number primary key, v varchar2(5));', "insert into t values (1, 'a');", 'commit;', ...lines);

describe('19c PL/SQL call semantics', () => {
  it('WITNESS: a successful block keeps its insert', async () => {
    const out = await lab("begin insert into t values (2, 'b'); end;", '/', "select 'N' || count(*) from t;");
    expect(out).toContain('N2');
  });
  it('a failing block undoes its earlier insert', async () => {
    const out = await lab("declare x number; begin insert into t values (2, 'b'); select id into x from t; end;", '/', "select 'N' || count(*) from t;");
    expect(out).toContain('ORA-01422');
    expect(out).toContain('N1');
  });
  it('SQLERRM of a constraint code uses the message file placeholders', async () => {
    const out = await lab("begin dbms_output.put_line('X' || sqlerrm(-1) || 'X'); dbms_output.put_line('X' || sqlerrm(-2291) || 'X'); end;", '/');
    expect(out).toContain('XORA-00001: unique constraint (.) violatedX');
    expect(out).toContain('XORA-02291: integrity constraint (.) violated - parent key not foundX');
  });
  it('SQLERRM of 100, 0 and a positive code', async () => {
    const out = await lab("begin dbms_output.put_line('X' || sqlerrm(100) || 'X'); dbms_output.put_line('X' || sqlerrm(0) || 'X'); dbms_output.put_line('X' || sqlerrm(12345) || 'X'); end;", '/');
    expect(out).toContain('XORA-01403: no data foundX');
    expect(out).toContain('XORA-0000: normal, successful completionX');
    expect(out).toContain('X -12345: non-ORACLE exceptionX');
  });
  it('SQLERRM of an unknown negative code', async () => {
    expect(await lab("begin dbms_output.put_line('X' || sqlerrm(-99999) || 'X'); end;", '/')).toContain('X 99999: non-ORACLE exceptionX');
  });
  it('DBMS_OUTPUT.DISABLE silences the buffer', async () => {
    const out = await lab("begin dbms_output.disable; dbms_output.put_line('invisible'); end;", '/');
    expect(out).not.toContain('invisible');
    expect(out).toContain('PL/SQL procedure successfully completed.');
  });
  it('DBMS_OUTPUT.ENABLE(10) is raised to the minimum buffer', async () => {
    const out = await lab("begin dbms_output.enable(10); dbms_output.put_line(rpad('x', 20, 'x')); end;", '/');
    expect(out).toContain('xxxxxxxxxxxxxxxxxxxx');
    expect(out).not.toContain('ORU-10027');
  });
  it('SQL%ROWCOUNT is NULL before any statement of the block', async () => {
    const out = await lab("begin dbms_output.put_line('X' || sql%rowcount || 'X'); update t set v = 'q'; dbms_output.put_line('Y' || sql%rowcount || 'Y'); end;", '/');
    expect(out).toContain('XX');
    expect(out).toContain('Y1Y');
  });
});
