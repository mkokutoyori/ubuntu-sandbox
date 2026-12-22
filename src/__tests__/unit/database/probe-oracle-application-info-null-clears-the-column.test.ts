/**
 * Authority: the 19c PL/SQL Packages reference, DBMS_APPLICATION_INFO (SET_CLIENT_INFO, SET_MODULE, SET_ACTION take a VARCHAR2 that is written to V$SESSION), and the SQL Language
 * reference, Nulls: "Oracle Database currently treats a character value with a length of zero as null"; a NULL argument therefore leaves the column NULL.
 * Measured before the fix, while making RMAN's SET COMMAND ID clear V$SESSION.CLIENT_INFO at the end of its job: in an anonymous block, a bare NULL argument reached the package as
 * the text 'NULL', so SET_CLIENT_INFO(NULL) wrote the four letters NULL into V$SESSION.CLIENT_INFO, and SET_MODULE(NULL, NULL) did the same to MODULE and ACTION. The call made from SQL
 * already passed an empty string for NULL; the anonymous block now does the same and the setters store an empty string as NULL.
 * Discriminated with git stash on src/database: 2 of the 3 cases fall. Passes either way: the witness, a value set through the package is read back in V$SESSION.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { SqlPlusSubShell } from '@/terminal/subshells/SqlPlusSubShell';

let run: (line: string) => string;

beforeEach(() => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'srv-info', 0, 0);
  const sqlplus = SqlPlusSubShell.create(server, ['/', 'as', 'sysdba']).subShell;
  sqlplus.processLine("SET PAGESIZE 0 FEEDBACK OFF LINESIZE 400 COLSEP '|'");
  run = line => sqlplus.processLine(line).output.join('\n').trim();
});

const own = (columns: string): string => run(`SELECT ${columns} FROM v$session WHERE sid = SYS_CONTEXT('USERENV', 'SID');`);

describe('DBMS_APPLICATION_INFO with a NULL argument', () => {
  it('WITNESS: a value set through the package is read back in V$SESSION', () => {
    run("EXEC DBMS_APPLICATION_INFO.SET_CLIENT_INFO('id=nightly')");
    expect(own("client_info, 'x'")).toMatch(/^id=nightly\s*\|x$/);
  });

  it('SET_CLIENT_INFO(NULL) clears CLIENT_INFO', () => {
    run("EXEC DBMS_APPLICATION_INFO.SET_CLIENT_INFO('id=nightly')");
    run('EXEC DBMS_APPLICATION_INFO.SET_CLIENT_INFO(NULL)');
    expect(own("NVL(client_info, '-'), 'x'")).toMatch(/^-\s*\|x$/);
  });

  it('SET_MODULE(NULL, NULL) clears MODULE and ACTION', () => {
    run("EXEC DBMS_APPLICATION_INFO.SET_MODULE('app', 'batch')");
    run('EXEC DBMS_APPLICATION_INFO.SET_MODULE(NULL, NULL)');
    expect(own("NVL(module, '-'), NVL(action, '-')")).toMatch(/^-\s*\|-$/);
  });
});
