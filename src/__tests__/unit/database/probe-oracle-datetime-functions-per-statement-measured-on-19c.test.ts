/**
 * SYSDATE, SYSTIMESTAMP, CURRENT_TIMESTAMP and LOCALTIMESTAMP are read once per SQL statement, measured on ora19x (19.9.1,
 * capture kept beside the measurement script): `SELECT SYSTIMESTAMP - SYSTIMESTAMP FROM dual` prints
 * +000000000 00:00:00.000000, a SELECT over 300 000 rows counts one distinct SYSTIMESTAMP, CURRENT_TIMESTAMP and
 * LOCALTIMESTAMP, a scalar subquery sees the same SYSTIMESTAMP as its statement, and two PL/SQL assignments separated by
 * work read two different times.
 *
 * The simulator read the host clock at every evaluation: 245 distinct SYSTIMESTAMP values over 20 000 rows, and under load
 * SYSTIMESTAMP - SYSTIMESTAMP printed -000000000 00:00:00.001000.
 *
 * Discriminated with `git stash push -- src/database`: 2 of the 4 cases fail (the 20 000-row SELECT and the INSERT ...
 * SELECT). The scalar subquery case passes either way (the two reads fall in the same millisecond of an unloaded run, it
 * is kept as a non-regression of the freeze), and the WITNESS (PL/SQL reads the clock live between two statements, and two
 * statements see two times) passes either way and proves the freeze is released.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { getOracleDatabase, resetAllOracleInstances } from '@/terminal/commands/database';

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  resetDeviceCounters();
  Logger.reset();
  EquipmentRegistry.resetInstance();
  resetAllOracleInstances();
});

async function sysdba(statements: string[]): Promise<string[]> {
  const server = new LinuxServer('linux-server', 'srv-oracle', 0, 0);
  getOracleDatabase(server.id);
  const body = ['SET LINESIZE 300 PAGESIZE 0 FEEDBACK OFF HEADING OFF SERVEROUTPUT ON', ...statements, 'EXIT'].join('\n');
  const output = await server.executeCommand(`sqlplus -s / as sysdba <<'EOF'\n${body}\nEOF`);
  return String(output).split('\n').map((line) => line.trim()).filter((line) => line !== '');
}

describe('the datetime functions are read once per statement, as 19c reads them', () => {
  it('one SELECT over 20 000 rows sees one SYSTIMESTAMP, CURRENT_TIMESTAMP and LOCALTIMESTAMP', async () => {
    expect(await sysdba([
      "SELECT COUNT(DISTINCT TO_CHAR(SYSTIMESTAMP, 'HH24:MI:SS.FF6')) || '|' || COUNT(DISTINCT TO_CHAR(CURRENT_TIMESTAMP, 'HH24:MI:SS.FF6')) || '|' || COUNT(DISTINCT TO_CHAR(LOCALTIMESTAMP, 'HH24:MI:SS.FF6')) || '|' || COUNT(*) FROM (SELECT LEVEL FROM dual CONNECT BY LEVEL <= 20000);",
      'SELECT SYSTIMESTAMP - SYSTIMESTAMP FROM dual;',
    ])).toEqual(['1|1|1|20000', '+000000000 00:00:00.000000']);
  });

  it('an INSERT ... SELECT stamps every row with the same SYSTIMESTAMP', async () => {
    expect(await sysdba([
      'CREATE TABLE stamps (n NUMBER, at TIMESTAMP(6) WITH TIME ZONE);',
      'INSERT INTO stamps SELECT LEVEL, SYSTIMESTAMP FROM dual CONNECT BY LEVEL <= 5000;',
      'SELECT COUNT(DISTINCT at) || \'|\' || COUNT(*) FROM stamps;',
    ])).toEqual(['1|5000']);
  });

  it('a scalar subquery sees the SYSTIMESTAMP of its statement', async () => {
    expect(await sysdba([
      "SELECT CASE WHEN (SELECT SYSTIMESTAMP FROM dual) = SYSTIMESTAMP THEN 'same' ELSE 'differs' END FROM dual;",
    ])).toEqual(['same']);
  });

  it('WITNESS — PL/SQL reads the clock live between two statements, and two statements see two times', async () => {
    expect(await sysdba([
      'DECLARE a TIMESTAMP WITH TIME ZONE; b TIMESTAMP WITH TIME ZONE; BEGIN a := SYSTIMESTAMP; DBMS_SESSION.SLEEP(0.01); b := SYSTIMESTAMP; DBMS_OUTPUT.PUT_LINE(CASE WHEN b > a THEN \'advances\' ELSE \'frozen\' END); END;',
      '/',
      'CREATE TABLE marks (at TIMESTAMP(6) WITH TIME ZONE);',
      'INSERT INTO marks VALUES (SYSTIMESTAMP);',
      'EXEC DBMS_SESSION.SLEEP(0.01)',
      'INSERT INTO marks VALUES (SYSTIMESTAMP);',
      'SELECT COUNT(DISTINCT at) FROM marks;',
    ])).toEqual(['advances', '2']);
  });
});
