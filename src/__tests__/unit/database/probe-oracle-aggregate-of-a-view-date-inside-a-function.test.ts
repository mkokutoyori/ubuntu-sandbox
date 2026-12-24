/**
 * A date of a V$ view is a Date object, where a date of a table is a text. An aggregate wrapped in a scalar function was replaced by its value only when that value was a text, a number or NULL:
 * on a Date the aggregate stayed in place and was evaluated on the first row of the group. `TO_CHAR(MAX(next_time), …)` then printed the oldest archived log, while `MAX(next_time)` alone was right.
 * Found writing chapter 25 of the RMAN book. A table created from the view keeps the same objects and gave the same wrong answer.
 * Discriminated with git stash on src/database: 4 of the 5 cases fall; the bare MAX is the witness and passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
const sql = (statement: string): string => lab.sql(lab.prod, statement);
const lastLine = (output: string): string => output.trimEnd().split('\n').at(-1)!.trim();
const day = (offset: number): string => {
  const text = lastLine(sql(`SELECT TO_CHAR(next_time, 'YYYY-MM-DD') FROM v$archived_log WHERE sequence# = (SELECT ${offset === 0 ? 'MIN' : 'MAX'}(sequence#) FROM v$archived_log);`));
  expect(text).toMatch(/^\d{4}-\d\d-\d\d$/);
  return text;
};

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE;\nSTARTUP MOUNT;\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;');
  for (let turn = 0; turn < 3; turn += 1) {
    sql('ALTER SYSTEM SWITCH LOGFILE;');
    lab.sh(lab.prod, "date -s '+9 days'");
  }
});

describe('an aggregate of a view date inside a function', () => {
  it('TO_CHAR(MAX(next_time)) names the most recent log', () => {
    expect(day(0)).not.toBe(day(1));
    expect(lastLine(sql("SELECT TO_CHAR(MAX(next_time), 'YYYY-MM-DD') FROM v$archived_log;"))).toBe(day(1));
  });

  it('TRUNC, ROUND of a difference and CASE see the same value', () => {
    expect(lastLine(sql('SELECT ROUND(MAX(next_time) - MIN(next_time)) FROM v$archived_log;'))).toBe('18');
    expect(lastLine(sql("SELECT TO_CHAR(TRUNC(MAX(next_time)), 'YYYY-MM-DD') FROM v$archived_log;"))).toBe(day(1));
  });

  it('a window function over the view date keeps its own row inside TO_CHAR', () => {
    const output = sql("SELECT TO_CHAR(MAX(next_time) OVER (), 'YYYY-MM-DD') AS last_day FROM v$archived_log;");
    expect(output.split('\n').filter((line) => line.trim() === day(1))).toHaveLength(3);
  });

  it('WITNESS: the bare MAX was right', () => {
    sql("ALTER SESSION SET nls_date_format = 'YYYY-MM-DD';");
    expect(lastLine(sql("ALTER SESSION SET nls_date_format = 'YYYY-MM-DD';\nSELECT MAX(next_time) FROM v$archived_log;"))).toBe(day(1));
  });

  it('a table created from the view answers the same', () => {
    sql('CREATE TABLE logs AS SELECT next_time FROM v$archived_log;');
    expect(lastLine(sql("SELECT TO_CHAR(MAX(next_time), 'YYYY-MM-DD') FROM logs;"))).toBe(day(1));
  });
});
