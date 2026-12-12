/**
 * SQL*Plus without a connection against Oracle Database Free 23.26.4 (docker, batteries b117, b118, `sqlplus -s /nolog`): a SQL statement, a PL/SQL block, COMMIT, ROLLBACK, ALTER SESSION, SHOW PARAMETER and SHOW SGA answer `SP2-0640: Not connected`
 * (the simulator answered `ERROR: ORA-01012: not logged on`); DESCRIBE, EXECUTE and SHOW RECYCLEBIN answer SP2-0640 and then `SP2-0641: "<COMMAND>" requires connection to server`, PRINT only the SP2-0641 line pair;
 * SHOW USER prints `USER is ""`; a CONNECT that fails ends with a blank line, and when it replaced a live session `Warning: You are no longer connected to ORACLE.` follows, after which the session is not connected.
 * Not closed (TODO.md): the 23ai wording of ORA-01017 (`invalid credential or not authorized; logon denied`; the simulator announces 19c), SHOW PDBS offline (SP2-0641 lines; SHOW ERRORS offline is closed by probe-sqlplus-show-errors-measured-on-23-26), SHOW SPPARAMETER (SP2-0614 / SP2-1539), SHOW RELEASE offline (`release 0`).
 * Discrimination (git stash -- src/database): 6 of 6 cases fail before.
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

const offline = (...lines: string[]) => server.executeCommand(`sqlplus -s /nolog <<'EOF'\n${lines.join('\n')}\nEXIT\nEOF`);
const answers = (out: string) => out.split('\n').map(line => line.trimEnd()).filter(line => /^(SP2-|ORA-|ERROR|USER |Warning)/.test(line));

describe('SQL*Plus without a connection', () => {
  it('a statement, COMMIT, ROLLBACK, ALTER SESSION', async () => {
    expect(answers(await offline('select 1 from dual;', 'commit;', 'rollback;', "alter session set nls_date_format='x';", 'create table t1 (a number);'))).toEqual(Array(5).fill('SP2-0640: Not connected'));
  });
  it('a PL/SQL block', async () => {
    expect(answers(await offline('begin null; end;', '/'))).toContain('SP2-0640: Not connected');
    expect(answers(await offline('begin null; end;', '/'))).not.toContain('ORA-01012: not logged on');
  });
  it('SHOW USER, SHOW PARAMETER, SHOW SGA', async () => {
    expect(answers(await offline('show user', 'show parameter nls', 'show sga'))).toEqual(['USER is ""', 'SP2-0640: Not connected', 'SP2-0640: Not connected']);
  });
  it('DESCRIBE, EXECUTE and PRINT name the command that needs the server', async () => {
    expect(answers(await offline('desc dual', 'exec null', 'print v'))).toEqual([
      'SP2-0640: Not connected', 'SP2-0641: "DESCRIBE" requires connection to server',
      'SP2-0640: Not connected', 'SP2-0641: "EXECUTE" requires connection to server',
      'SP2-0640: Not connected', 'SP2-0641: "PRINT" requires connection to server',
    ]);
  });
  it('SHOW RECYCLEBIN', async () => {
    expect(answers(await offline('show recyclebin'))).toEqual(['SP2-0640: Not connected', 'SP2-0641: "SHOW RECYCLEBIN" requires connection to server']);
  });
  it('a failed CONNECT from a live session disconnects it with a warning', async () => {
    const out = await server.executeCommand("sqlplus -s / as sysdba <<'EOF'\nconnect nobody/wrong\nselect 1 from dual;\nEXIT\nEOF");
    expect(answers(out)).toEqual(expect.arrayContaining(['Warning: You are no longer connected to ORACLE.', 'SP2-0640: Not connected']));
    expect(out).not.toContain('ORA-01012');
  });
});
