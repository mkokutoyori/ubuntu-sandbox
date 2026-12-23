/**
 * Statements sent to a stopped instance, measured on SQL*Plus 19.3 (container ora19, captures p6, p13, p46 and p50): every SELECT, DML and ALTER DATABASE answers the echoed line, an asterisk under
 * its first column, `ERROR at line 1:`, ORA-01034, `Process ID: 0` and `Session ID: 0 Serial number: 0`. STARTUP and CREATE PFILE are served. The simulator answered the query from memory:
 * V$DATABASE said MOUNTED and the tables were readable while the instance was down.
 * The set operation over a database link comes from the same lab (chapter 25 of the RMAN book): `SELECT … FROM t@link MINUS SELECT … FROM t` answered ORA-00900 with a JavaScript message,
 * because the remote columns lost their type on the way.
 * Discriminated with git stash on src: 5 of the 8 cases fall; the two served statements (STARTUP, CREATE PFILE) and the reverse MINUS are witnesses and pass either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const prod = (statement: string): string => lab.sql(lab.prod, statement);
const numbers = (output: string): number[] => output.split('\n').filter((line) => /^\s+\d+$/.test(line)).map(Number);

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('a stopped instance serves no statement', () => {
  beforeEach(() => {
    prod('CREATE TABLE t (id NUMBER);');
    prod('SHUTDOWN IMMEDIATE;');
  });

  it.each([
    'SELECT name, open_mode FROM v$database',
    'SELECT count(*) FROM t',
    'ALTER DATABASE DATAFILE 5 ONLINE',
  ])('%s', (statement) => {
    expect(prod(`${statement};`)).toContain(`${statement}\n*\nERROR at line 1:\nORA-01034: ORACLE not available\nProcess ID: 0\nSession ID: 0 Serial number: 0`);
  });

  it('WITNESS: CREATE PFILE FROM SPFILE is served', () => {
    expect(prod("CREATE PFILE='/tmp/init.ora' FROM SPFILE;")).toContain('File created.');
  });

  it('WITNESS: STARTUP brings the data back', () => {
    expect(prod('STARTUP')).toContain('Database opened.');
    expect(numbers(prod('SELECT count(*) FROM t;'))).toEqual([0]);
  });
});

describe('a set operation reads one side through a database link', () => {
  beforeEach(() => {
    prod('CREATE TABLE t (id NUMBER);\nINSERT INTO t VALUES (1);\nCOMMIT;');
    lab.sql(lab.dr, 'CREATE TABLE t (id NUMBER);\nINSERT INTO t VALUES (1);\nINSERT INTO t VALUES (2);\nCOMMIT;');
    prod(`CREATE DATABASE LINK copie CONNECT TO system IDENTIFIED BY oracle USING '${lab.drIp}:1521/ORCL';`);
  });

  it('the remote table on the left', () => {
    expect(numbers(prod('SELECT id FROM sys.t@copie MINUS SELECT id FROM t;'))).toEqual([2]);
    expect(numbers(prod('SELECT id FROM sys.t@copie UNION ALL SELECT id FROM t;'))).toEqual([1, 2, 1]);
  });

  it('INSERT … SELECT … MINUS brings the missing rows back', () => {
    expect(prod('INSERT INTO t SELECT id FROM sys.t@copie MINUS SELECT id FROM t;')).toContain('1 row created.');
    expect(numbers(prod('SELECT id FROM t ORDER BY id;'))).toEqual([1, 2]);
  });

  it('WITNESS: the remote table on the right', () => {
    expect(prod('SELECT id FROM t MINUS SELECT id FROM sys.t@copie;')).toContain('no rows selected');
  });
});
