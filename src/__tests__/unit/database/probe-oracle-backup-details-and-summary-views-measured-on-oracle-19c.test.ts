/*
 * Probe - V$BACKUP_*_DETAILS and V$BACKUP_*_SUMMARY, measured on Oracle Database 19.3 (container ora19, captures cag1 to cag7: the definitions read in
 * V$FIXED_VIEW_DEFINITION, the shapes in DBA_TAB_COLUMNS, every row after a full, an incremental, an image copy and an archived log backup, and the
 * six summaries with nothing backed up).
 *
 * Measured before the change: ORA-00942 for SET, PIECE, DATAFILE, COPY, CONTROLFILE and SPFILE _DETAILS and for the six _SUMMARY views;
 * V$BACKUP_ARCHIVELOG_DETAILS answered with columns 19c does not have, so every column it does have was NULL; V$BACKUP_SET counted the copies of a
 * piece in PIECES, where 19c counts the pieces of one copy.
 *
 * Discrimination (the sources put back to the parent commit): 7 of the 8 cases fall; the WITNESS, which reads V$BACKUP_PIECE, passes either way.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

let lab: RmanLab;
let empty: string[][][];
const rman = (script: string): string => lab.sh(lab.prod, `rman target / <<'EOF'\n${script}\nEOF`);
const FIRST_RUN = 60000;

const rows = (query: string): string[][] => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'EOF'\nset heading off pagesize 0 linesize 1000 trimspool on numwidth 20 colsep |\n${query}\nEOF`)
  .split('\n').filter(line => line.includes('|')).map(line => line.split('|').map(cell => cell.trim()));
const same = (a: string, b: string): void => {
  const expected = rows(b);
  expect(expected.length, b).toBeGreaterThan(0);
  expect(rows(a), a).toEqual(expected);
};

beforeAll(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  vi.setConfig({ hookTimeout: FIRST_RUN, testTimeout: FIRST_RUN });
  lab = await buildRmanLab();
  lab.sh(lab.prod, "sqlplus -s / as sysdba <<'EOF'\nSHUTDOWN IMMEDIATE;\nSTARTUP MOUNT;\nALTER DATABASE ARCHIVELOG;\nALTER DATABASE OPEN;\nEOF");
  empty = [
    "select num_backupsets, output_bytes, compression_ratio, substr(output_bytes_display||'.', 1, 9) from v$backup_set_summary;",
    'select num_files_backed, num_distinct_files_backed, num_distinct_ts_backed, input_bytes, compression_ratio from v$backup_datafile_summary;',
    'select num_files_backed, num_distinct_files_backed, input_bytes, compression_ratio from v$backup_controlfile_summary;',
    "select num_files_backed, input_bytes, substr('['||input_bytes_display||']', 1, 20) from v$backup_archivelog_summary;",
    'select num_copies, num_distinct_copies, output_bytes from v$backup_copy_summary;',
    'select num_files_backed, num_distinct_files_backed, input_bytes from v$backup_spfile_summary;',
  ].map(rows);
  rman("backup copies 2 datafile 1 tag two format '/tmp/c_%U','/tmp/d_%U';\nbackup as copy datafile 4 tag img format '/tmp/img.dbf';\nalter system switch logfile;\nbackup archivelog all tag arc;\nbackup datafile 4 tag gone;");
}, FIRST_RUN);

describe('the views read the records of V$BACKUP_SET, V$BACKUP_PIECE and their companions', () => {
  it('answers one row of nothing for the summaries of an empty repository', () => {
    expect(empty).toEqual([
      [['0', '', '1', '.']],
      [['', '0', '0', '', '1']],
      [['', '1', '', '1']],
      [['0', '0', '[    0.00K]']],
      [['0', '', '']],
      [['0', '0', '']],
    ]);
  });

  it('WITNESS: the pieces are recorded', () => {
    expect(rows("select \"PIECE#\", \"COPY#\" from v$backup_piece where tag = 'TWO' order by 2;")).toEqual([['1', '1'], ['1', '2']]);
  });

  it('counts the pieces of one copy and the copies apart', () => {
    expect(rows("select s.pieces, d.pieces, d.num_copies, d.status from v$backup_set s, v$backup_set_details d where d.bs_key = s.recid and d.num_copies = 2;")).toEqual([['1', '1', '2', 'A']]);
    expect(rows("select \"PIECE#\", \"COPY#\", pieces_per_set from v$backup_piece_details where tag = 'TWO' order by 2;")).toEqual([['1', '1', '1'], ['1', '2', '1']]);
  });

  it('gives the size of the source files and of the pieces of one copy', () => {
    same('select bs_key, set_stamp, set_count, original_input_bytes from v$backup_set_details where controlfile_included = \'NO\' and backup_type = \'D\' order by 1;',
      'select s.recid, s.set_stamp, s.set_count, sum((f.datafile_blocks+1)*f.block_size) from v$backup_set s, v$backup_datafile f where f.set_stamp = s.set_stamp and f.set_count = s.set_count and s.controlfile_included = \'NO\' group by s.recid, s.set_stamp, s.set_count order by 1;');
    same('select bs_key, output_bytes from v$backup_set_details order by 1;',
      'select s.recid, sum(p.bytes) from v$backup_set s, v$backup_piece p where p.set_stamp = s.set_stamp and p.set_count = s.set_count and p."COPY#" = 1 group by s.recid order by 1;');
    expect(rows("select substr('['||size_bytes_display||']', 1, 20), 1 from v$backup_piece_details where tag = 'TWO';")).toEqual([['[  800.00M]', '1'], ['[  800.00M]', '1']]);
  });

  it('names the RMAN session that wrote the set', () => {
    same('select distinct session_key, session_recid, session_stamp from v$backup_set_details;', "select recid, recid, stamp from v$rman_status where row_type = 'SESSION';");
  });

  it('lists the files of the sets, then the image copies, with their tablespace', () => {
    expect(rows('select btype, "FILE#", "TS#", tsname, compression_ratio from v$backup_datafile_details where btype = \'IMAGECOPY\';')).toEqual([['IMAGECOPY', '4', '4', 'USERS', '1']]);
    same("select btype_key, id1, id2, \"FILE#\" from v$backup_datafile_details where btype = 'BACKUPSET' order by 1;",
      'select s.recid, f.set_stamp, f.set_count, f."FILE#" from v$backup_set s, v$backup_datafile f where f.set_stamp = s.set_stamp and f.set_count = s.set_count and f."FILE#" <> 0 order by 1;');
    same('select btype_key, "SEQUENCE#", "FIRST_CHANGE#", filesize from v$backup_archivelog_details order by 1, 2;',
      'select s.recid, r."SEQUENCE#", r."FIRST_CHANGE#", (r.blocks+1)*r.block_size from v$backup_set s, v$backup_redolog r where r.set_stamp = s.set_stamp and r.set_count = s.set_count order by 1, 2;');
    same('select count(*), sum(filesize) from v$backup_controlfile_details;', 'select count(*), sum((datafile_blocks+1)*block_size) from v$backup_datafile where "FILE#" = 0;');
    same('select count(*), sum(filesize) from v$backup_spfile_details;', 'select count(*), sum(bytes) from v$backup_spfile;');
  });

  it('adds the details up', () => {
    same('select num_backupsets, output_bytes, original_input_bytes from v$backup_set_summary;', 'select count(*), sum(output_bytes), sum(original_input_bytes) from v$backup_set_details;');
    same('select num_files_backed, num_distinct_files_backed, input_bytes from v$backup_datafile_summary;', 'select count(*), count(distinct "FILE#"), sum(filesize) from v$backup_datafile_details;');
    same('select num_copies, output_bytes from v$backup_copy_summary;', 'select count(*), sum(output_bytes) from v$backup_copy_details;');
  });

  it('forgets a set whose piece is deleted', () => {
    const before = rows('select count(*), 0 from v$backup_set_details;')[0][0];
    rman('delete noprompt backup tag gone;');
    expect(rows('select count(*), 0 from v$backup_set_details;')[0][0]).toBe(String(Number(before) - 1));
    expect(rows("select count(*), 0 from v$backup_piece_details where tag = 'GONE';")).toEqual([['0', '0']]);
  });
});
