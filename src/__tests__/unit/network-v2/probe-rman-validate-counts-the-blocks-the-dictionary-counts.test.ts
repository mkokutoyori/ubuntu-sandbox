/**
 * Authority: the 19c RMAN reference, VALIDATE (rcmrf/VALIDATE.html), "List of Datafiles": Empty Blocks, Blocks Examined, and per Block Type (Data, Index, Other) the Blocks
 * Processed; in its example the four add up to Blocks Examined (file 1: 4140 + 41508 + 7653 + 4299 = 57600; file 2: 8918 + 2473 + 2178 + 6471 = 20040). The dictionary already answers the same questions: DBA_FREE_SPACE for the free
 * blocks of a file, DBA_EXTENTS for the blocks of its table and index segments, and the backup sets are sized from the same free space.
 * Measured before the fix, while preparing chapter 13 of the RMAN book: VALIDATE counted a file's used blocks from the length of its text image, so the 800 MB SYSTEM file of the Refuge
 * showed 102399 empty blocks out of 102400, while its level 0 backup was 1.4 GB; and the Data and Index rows were written as 0 whatever the file held, every used block going to Other.
 * Discriminated with git stash on src/terminal and src/database: 3 of the 5 cases fall. Pass either way: the witness, Blocks Examined equal to DBA_DATA_FILES.BLOCKS, and the sum of the
 * four counts equal to Blocks Examined, which the old rendering kept by putting everything in Other.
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
  lab.sql(lab.prod, 'CREATE TABLE probe_rows (id NUMBER, label VARCHAR2(100)) TABLESPACE users;');
  lab.sql(lab.prod, "INSERT INTO probe_rows SELECT level, RPAD('x', 90, 'x') FROM dual CONNECT BY level <= 3000;");
  lab.sql(lab.prod, 'COMMIT;');
  lab.sql(lab.prod, 'CREATE INDEX probe_rows_id ON probe_rows (id) TABLESPACE users;');
});

const number = (statement: string): number => Number(lab.sql(lab.prod, statement).match(/^\s*(\d+)\s*$/m)?.[1]);

function validated(): { empty: number; examined: number; data: number; index: number; other: number } {
  const out = lab.rman(lab.prod, ['CONNECT TARGET /;', 'VALIDATE DATAFILE 4;'].join('\n'));
  const row = out.match(/^4\s+OK\s+0\s+(\d+)\s+(\d+)\s+\d+\s*$/m);
  const kind = (name: string): number => Number(out.match(new RegExp(`^\\s+${name}\\s+0\\s+(\\d+)\\s*$`, 'm'))?.[1]);
  return { empty: Number(row?.[1]), examined: Number(row?.[2]), data: kind('Data'), index: kind('Index'), other: kind('Other') };
}

describe('VALIDATE counts the blocks the dictionary counts', () => {
  it('witness: Blocks Examined is the size of the file in blocks', () => {
    expect(validated().examined).toBe(number('SELECT blocks FROM dba_data_files WHERE file_id = 4;'));
  });

  it('Empty Blocks are the free blocks of DBA_FREE_SPACE', () => {
    expect(validated().empty).toBe(number('SELECT SUM(blocks) FROM dba_free_space WHERE file_id = 4;'));
  });

  it('Data counts the blocks of the table segments of the file', () => {
    const tables = number("SELECT SUM(blocks) FROM dba_extents WHERE file_id = 4 AND segment_type LIKE 'TABLE%';");
    expect(tables).toBeGreaterThan(0);
    expect(validated().data).toBe(tables);
  });

  it('Index counts the blocks of the index segments of the file', () => {
    const indexes = number("SELECT SUM(blocks) FROM dba_extents WHERE file_id = 4 AND segment_type LIKE 'INDEX%';");
    expect(indexes).toBeGreaterThan(0);
    expect(validated().index).toBe(indexes);
  });

  it('Data, Index, Other and Empty add up to Blocks Examined', () => {
    const counts = validated();
    expect(counts.data + counts.index + counts.other + counts.empty).toBe(counts.examined);
  });
});
