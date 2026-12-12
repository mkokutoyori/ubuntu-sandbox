/**
 * Measured on RMAN 23.26.4 (Docker container `ora`, ARCHIVELOG, sequences 8 to 11): LIST ARCHIVELOG ALL prints
 * `List of Archived Log Copies for database with db_unique_name FREE`, a 69-character rule, a blank line, the header `Key     Thrd Seq     S Low Time ` (one trailing blank), its rule
 * `------- ---- ------- - ---------` and for each log its row (RECID, thread, sequence, `A`, the log's first time) followed by `        Name: path` and a blank line; no `Low SCN`, `Next SCN` or
 * path column. `FROM SEQUENCE n`, `UNTIL SEQUENCE n` (inclusive: `until sequence 10` lists 8, 9 and 10), `SEQUENCE n` and their combination select by sequence number; a range that matches
 * nothing answers `specification does not match any archived log in the repository`.
 * Not reproduced: `BACKED UP n TIMES TO DISK`, which needs the archived logs a backup set holds (the catalog keeps neither thread nor sequence per set).
 * LIST COPY OF ARCHIVELOG <range> prints the same listing as LIST ARCHIVELOG <range> (measured: ALL, FROM SEQUENCE, UNTIL SEQUENCE, a range that matches nothing), and a plain LIST COPY
 * appends the archived log copies after the datafile copies.
 * Discriminated with git stash on src/terminal: before the whole LIST ARCHIVELOG work every case falls (the old table had the 11g columns and the range clauses were refused as unknown commands);
 * before the LIST COPY change the 2 LIST COPY cases fall and the 3 LIST ARCHIVELOG cases are non-regression witnesses.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  for (let index = 0; index < 3; index++) lab.sql(lab.prod, 'ALTER SYSTEM SWITCH LOGFILE;');
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));
const sequences = (output: string): number[] => [...output.matchAll(/^\d+ +1 +(\d+) +A /gm)].map(match => Number(match[1]));

describe('LIST ARCHIVELOG', () => {
  it('prints the real heading, the header with one trailing blank and a Name line per log', () => {
    const output = rman('LIST ARCHIVELOG ALL;');
    expect(output).toContain('List of Archived Log Copies for database with db_unique_name ORCL\n=====================================================================\n\nKey     Thrd Seq     S Low Time \n------- ---- ------- - ---------\n');
    expect(output).toMatch(/\n1 {7}1 {4}1 {7}A \d\d-[A-Z]{3}-\d\d\n {8}Name: \S+\n\n/);
    expect(output).not.toContain('Low SCN');
    expect(sequences(output)).toEqual([1, 2, 3]);
  });

  it('selects by sequence number, UNTIL being inclusive', () => {
    expect(sequences(rman('LIST ARCHIVELOG FROM SEQUENCE 2;'))).toEqual([2, 3]);
    expect(sequences(rman('LIST ARCHIVELOG UNTIL SEQUENCE 2;'))).toEqual([1, 2]);
    expect(sequences(rman('LIST ARCHIVELOG SEQUENCE 2;'))).toEqual([2]);
    expect(sequences(rman('LIST ARCHIVELOG FROM SEQUENCE 2 UNTIL SEQUENCE 2;'))).toEqual([2]);
  });

  it('says so when the range holds no log', () => {
    expect(rman('LIST ARCHIVELOG SEQUENCE 99;')).toContain('specification does not match any archived log in the repository');
  });

  it('LIST COPY OF ARCHIVELOG answers like LIST ARCHIVELOG', () => {
    expect(rman('LIST COPY OF ARCHIVELOG ALL;').replace('LIST COPY OF ARCHIVELOG ALL;', 'LIST ARCHIVELOG ALL;')).toBe(rman('LIST ARCHIVELOG ALL;'));
    expect(sequences(rman('LIST COPY OF ARCHIVELOG FROM SEQUENCE 2;'))).toEqual([2, 3]);
    expect(sequences(rman('LIST COPY OF ARCHIVELOG UNTIL SEQUENCE 1;'))).toEqual([1]);
    expect(rman('LIST COPY OF ARCHIVELOG SEQUENCE 99;')).toContain('specification does not match any archived log in the repository');
  });

  it('a plain LIST COPY ends with the archived log copies', () => {
    const output = rman('LIST COPY;');
    expect(output).toContain('List of Archived Log Copies for database with db_unique_name ORCL');
    expect(output).not.toContain('specification does not match any archived log');
    expect(sequences(output)).toEqual([1, 2, 3]);
  });
});
