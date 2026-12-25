/**
 * One damaged block, measured on Oracle 19.3 EE (container ora19): a block of a datafile overwritten with `dd bs=8192 seek=N count=1 conv=notrunc` is read from the cache until FLUSH BUFFER_CACHE, then a full scan is ORA-01578 + ORA-01110
 * while the primary key alone, another row and an INSERT still work; V$DATABASE_BLOCK_CORRUPTION has one row per block (CORRUPT, or ALL ZERO for /dev/zero, even in an unused block); BACKUP is ORA-19566, VALIDATE counts the block under Other,
 * RECOVER ... BLOCK repairs the asked block only, CORRUPTION LIST the others; LIST/ADVISE/REPAIR FAILURE name the block and its object; the alert log has the Corrupt Block Found stanza; DBA_SEGMENTS.HEADER_BLOCK is the first extent block + 2
 * in the file DBA_EXTENTS gives, and rows start at the block after the header.
 * Discriminated with git stash on src/terminal, src/database, src/network and src/adapters: 14 of the 17 cases fall (the last three are found while replaying the RMAN book: indexes of a table brought back by a restore, dd past the end of the file, rows of a rolled back DELETE). The three that pass either way are the witness, the rows, the primary key and INSERT that keep working, and the RESTORE + RECOVER of the whole file (non-regression).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const REFUGE = '/u01/app/oracle/oradata/ORCL/refuge01.dbf';
const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
const ROWS_PER_INSERT = 200;
let lab: RmanLab;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const sh = (command: string): string => lab.sh(lab.prod, command);
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
};
const damage = (block: number, source = '/dev/urandom'): string => sh(`dd if=${source} of=${REFUGE} bs=8192 seek=${block} count=1 conv=notrunc`);
const flush = (): string => sql('ALTER SYSTEM FLUSH BUFFER_CACHE;');
const firstNumber = (text: string): number => Number(/^\s*(\d+)\s*$/m.exec(text)?.[1]);
const blockOf = (id: number): number => firstNumber(sql(`SELECT dbms_rowid.rowid_block_number(rowid) FROM dons WHERE id = ${id};`));
const corrupt = (block: number): string => `ORA-01578: ORACLE data block corrupted (file # 5, block # ${block})\nORA-01110: data file 5: '${REFUGE}'`;
const registered = (): string[] => [...sql('SELECT file#, block#, blocks, corruption_type FROM v$database_block_corruption ORDER BY block#;').matchAll(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(CORRUPT|ALL ZERO)/gm)].map(found => found.slice(1).join(' '));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', `CREATE TABLESPACE refuge DATAFILE '${REFUGE}' SIZE 50M;`,
    'CREATE TABLE dons (id NUMBER PRIMARY KEY, nom VARCHAR2(200)) TABLESPACE refuge;',
    ...Array.from({ length: 5 }, (_, index) => `INSERT INTO dons SELECT level + ${index * ROWS_PER_INSERT}, rpad('x', 150, 'y') FROM dual CONNECT BY level <= ${ROWS_PER_INSERT};`), 'COMMIT;', 'ALTER SYSTEM CHECKPOINT;');
  rman("BACKUP DATAFILE 5 TAG 'AVANT';");
});

it('WITNESS — an undamaged table is read after a flush, and the file is found sound', () => {
  flush();
  expect(sql('SELECT COUNT(nom) FROM dons;')).toMatch(/\b1000\b/);
  expect(rman('VALIDATE DATAFILE 5;')).toMatch(/^5 +OK +0 /m);
  expect(registered()).toEqual([]);
});

describe('where the blocks are', () => {
  it('a datafile weighs its declared size plus one block, and cp keeps it', () => {
    expect(sh(`stat -c %s ${REFUGE}`).trim()).toBe(String(50 * 1048576 + 8192));
    sh(`cp ${REFUGE} /tmp/copie.dbf`);
    expect(sh('stat -c %s /tmp/copie.dbf').trim()).toBe(String(50 * 1048576 + 8192));
  });

  it('DBA_SEGMENTS and DBA_EXTENTS place the table in the same file, header two blocks in, rows from the next', () => {
    const [, file, first] = /^\s*(\d+)\s+(\d+)\s*$/m.exec(sql("SELECT file_id, block_id FROM dba_extents WHERE segment_name = 'DONS' AND extent_id = 0;"))!;
    const [, headerFile, header] = /^\s*(\d+)\s+(\d+)\s*$/m.exec(sql("SELECT header_file, header_block FROM dba_segments WHERE segment_name = 'DONS';"))!;
    expect([file, headerFile]).toEqual(['5', '5']);
    expect(Number(header)).toBe(Number(first) + 2);
    expect(blockOf(1)).toBe(Number(header) + 1);
    expect(blockOf(1000)).toBeGreaterThan(blockOf(1));
  });
});

describe('a damaged block of a table', () => {
  let bad: number;
  beforeEach(() => { sql('SELECT COUNT(nom) FROM dons;'); bad = blockOf(500); damage(bad); });

  it('is invisible while the table is cached, then ORA-01578 for a full scan', () => {
    expect(sql('SELECT COUNT(nom) FROM dons;')).toMatch(/\b1000\b/);
    flush();
    expect(sql('SELECT COUNT(nom) FROM dons;')).toContain(`ERROR at line 1:\n${corrupt(bad)}`);
    expect(sql('SELECT nom FROM dons WHERE id = 500;')).toContain(corrupt(bad));
    expect(sql("UPDATE dons SET nom = 'z' WHERE id = 500;")).toContain(corrupt(bad));
    expect(registered()).toEqual([`5 ${bad} 1 CORRUPT`]);
  });

  it('leaves the other rows, the primary key alone and INSERT at work', () => {
    flush();
    expect(sql('SELECT id FROM dons WHERE id = 1;')).not.toContain('ORA-');
    expect(sql('SELECT nom FROM dons WHERE id = 1;')).toContain('xyyyy');
    expect(sql('SELECT COUNT(id) FROM dons;')).toMatch(/\b1000\b/);
    expect(sql('SELECT COUNT(*) FROM dons;')).toMatch(/\b1000\b/);
    expect(sql("INSERT INTO dons VALUES (2000, 'neuf');")).toContain('1 row created');
  });

  it('a restart does not repair it', () => {
    sql('SHUTDOWN IMMEDIATE', 'STARTUP');
    expect(sql('SELECT COUNT(nom) FROM dons;')).toContain(corrupt(bad));
  });

  it('the alert log names the segment', () => {
    flush();
    sql('SELECT COUNT(nom) FROM dons;');
    const log = sh(`cat ${ALERT}`);
    expect(log).toMatch(new RegExp(`Corrupt Block Found\\n +TIME STAMP \\(GMT\\) = \\d\\d/\\d\\d/\\d{4} \\d\\d:\\d\\d:\\d\\d\\n +CONT = 0, TSN = \\d+, TSNAME = REFUGE\\n +RFN = 5, BLK = ${bad}, RDBA = ${5 * 4194304 + bad}\\n +OBJN = \\d+, OBJD = \\d+, OBJECT = DONS, SUBOBJECT = \\n +SEGMENT OWNER = SYS, SEGMENT TYPE = Table Segment`));
    expect(log).toContain('Checker run found 1 new persistent data failures');
  });

  it('a backup is refused with ORA-19566', () => {
    expect(rman('BACKUP DATAFILE 5;')).toContain(`ORA-19566: exceeded limit of 0 corrupt blocks for file ${REFUGE}`);
    expect(registered()).toEqual([`5 ${bad} 1 CORRUPT`]);
  });

  it('VALIDATE counts it under Other and points to the trace file', () => {
    const sound = /Data +0 +(\d+)/.exec(rman('VALIDATE DATAFILE 5 BLOCK 1;'));
    expect(sound).not.toBeNull();
    const out = rman('VALIDATE DATAFILE 5;');
    expect(out).toMatch(/^5 +FAILED +0 /m);
    expect(out).toMatch(/^ +Data +0 +\d+ *\n +Index +0 +\d+ *\n +Other +1 +\d+/m);
    expect(out).toMatch(/\n *\nvalidate found one or more corrupt blocks\nSee trace file \S+ORCL_ora_\d+\.trc for details\nFinished validate/);
  });

  it('VALIDATE ... BLOCK reads one block', () => {
    expect(rman(`VALIDATE DATAFILE 5 BLOCK ${bad + 1};`)).toMatch(/^5 +OK +0 +0 +1 +\d+ *\n.*\n.*\n.*\n +Data +0 +1 /m);
    expect(rman(`VALIDATE DATAFILE 5 BLOCK ${bad};`)).toMatch(/^5 +FAILED +0 +0 +1 /m);
  });

  it('RECOVER ... BLOCK brings the row back and empties the view', () => {
    flush();
    sql('SELECT COUNT(nom) FROM dons;');
    const out = rman(`RECOVER DATAFILE 5 BLOCK ${bad};`);
    expect(out).toMatch(/restoring block\(s\)\n.*specifying block\(s\) to restore from backup set\nrestoring blocks of datafile 00005\n.*reading from backup piece .*\n.*piece handle=.* tag=AVANT\n.*restored block\(s\) from backup piece 1\n.*block restore complete/);
    expect(registered()).toEqual([]);
    expect(sql('SELECT nom FROM dons WHERE id = 500;')).toContain('yyyy');
    expect(sh(`cat ${ALERT}`)).toMatch(/Started Block Media Recovery[\s\S]*Completed Block Media Recovery/);
  });

  it('RESTORE and RECOVER of the whole file clean it too', () => {
    flush();
    sql('ALTER DATABASE DATAFILE 5 OFFLINE;');
    rman('RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;');
    sql('ALTER DATABASE DATAFILE 5 ONLINE;');
    expect(sql('SELECT COUNT(nom) FROM dons;')).toMatch(/\b1000\b/);
  });

  it('LIST, ADVISE and REPAIR FAILURE name the object and run the block recovery', () => {
    flush();
    sql('SELECT COUNT(nom) FROM dons;');
    const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
    const run = (line: string): string => subShell.processLine(line).output.join('\n');
    expect(run('LIST FAILURE DETAIL;')).toMatch(new RegExp(`Block ${bad} in datafile 5: '${REFUGE}' is media corrupt\\n    Impact: Object DONS owned by SYS might be unavailable`));
    expect(run('ADVISE FAILURE;')).toContain(`Perform block media recovery of block ${bad} in file 5`);
    expect(run('REPAIR FAILURE NOPROMPT;')).toContain('repair failure complete');
    expect(run('LIST FAILURE;')).toContain('no failures found that match specification');
    expect(sql('SELECT COUNT(nom) FROM dons;')).toMatch(/\b1000\b/);
  });
});

describe('several blocks', () => {
  it('unused blocks are found by VALIDATE only; one is repaired, CORRUPTION LIST does the rest', () => {
    damage(6000); damage(6001); damage(6002, '/dev/zero');
    flush();
    expect(sql('SELECT COUNT(nom) FROM dons;')).toMatch(/\b1000\b/);
    expect(registered()).toEqual([]);
    rman('VALIDATE DATAFILE 5;');
    expect(registered()).toEqual(['5 6000 1 CORRUPT', '5 6001 1 CORRUPT', '5 6002 1 ALL ZERO']);
    expect(rman('LIST FAILURE DETAIL;')).toContain('Impact: Object   owned by   might be unavailable');
    rman('RECOVER DATAFILE 5 BLOCK 6000;');
    expect(registered()).toEqual(['5 6001 1 CORRUPT', '5 6002 1 ALL ZERO']);
    rman('RECOVER CORRUPTION LIST;');
    expect(registered()).toEqual([]);
    expect(rman('VALIDATE DATAFILE 5;')).toMatch(/^5 +OK +0 /m);
  });
});

it('a table dropped then brought back by a restore keeps its primary key index', () => {
  const before = sql("SELECT index_name FROM dba_indexes WHERE table_name = 'DONS';");
  rman('BACKUP DATABASE PLUS ARCHIVELOG;');
  sql("INSERT INTO dons SELECT level + 2000, 'soir' FROM dual CONNECT BY level <= 300;", 'COMMIT;');
  const scn = firstNumber(sql('SELECT current_scn FROM v$database;'));
  sql('DROP TABLE dons PURGE;', 'SHUTDOWN IMMEDIATE', 'STARTUP MOUNT');
  rman(`RUN { SET UNTIL SCN ${scn}; RESTORE DATABASE; RECOVER DATABASE; }`);
  sql('ALTER DATABASE OPEN RESETLOGS;');
  expect(before).toContain('SYS_C');
  expect(sql("SELECT index_name FROM dba_indexes WHERE table_name = 'DONS';")).toBe(before);
  expect(blockOf(2300)).toBeGreaterThan(blockOf(2001) - 1);
  expect(sql("SELECT id FROM dons WHERE nom = 'soir' FETCH FIRST 2 ROWS ONLY;")).toMatch(/2001\n +2002/);
});

it('dd beyond the end of the file grows it and keeps the damage already done', () => {
  const bad = blockOf(500);
  damage(bad); damage(9000);
  flush();
  expect(sql('SELECT COUNT(nom) FROM dons;')).toContain(corrupt(bad));
  expect(sh(`stat -c %s ${REFUGE}`).trim()).toBe(String(9001 * 8192));
});

it('a rolled back DELETE puts every row back at its address, in its order', () => {
  const read = (): string => sql('SELECT rowid, id FROM dons;');
  const before = read();
  sql('DELETE FROM dons WHERE id BETWEEN 100 AND 300;\nROLLBACK;');
  expect(read()).toBe(before);
  sh("sqlplus -s / as sysdba <<'Q'\nDELETE FROM dons;\nSHUTDOWN ABORT\nSTARTUP\nQ");
  expect(read()).toBe(before);
});
