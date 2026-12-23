/**
 * Probe: file and tablespace numbers never move, and an Oracle Net answer
 * longer than one SDU crosses the wire whole.
 *
 * Authority: transcript p42 of Oracle 19.3 (FILE# takes the lowest free
 * number, RFILE# equals FILE# or 1024 in a bigfile tablespace, TS# is one
 * more than the highest ever given, V$BACKUP lists no tempfile); the NS
 * header, whose length field is 16 bits wide, for the packets.
 *
 * Measured before the change: FILE# and TS# were positions in the list of
 * tablespaces, so adding a file to USERS renumbered every later file and
 * the backups of file 5 named another file; a remote SELECT of more than
 * 64 KB answered ORA-03113, and so did REGISTER DATABASE of a database
 * holding a hundred backups.
 *
 * Discrimination (git stash): 5 of the 6 cases fall. The sixth, on the
 * cutting of a payload, reads a module that did not exist: it is
 * structural.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { NS_SDU_SIZE, readNsHeader } from '@/network/oracle-net/wire/NsPacket';
import { NsDataAssembler, encodeDataPackets } from '@/network/oracle-net/wire/NsStream';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const DATA = '/u01/app/oracle/oradata/ORCL';
let lab: RmanLab;

beforeEach(async () => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  resetAllOracleInstances();
  Logger.reset();
  lab = await buildRmanLab();
});

const sql = (text: string): string => lab.sql(lab.prod, text);
const pairs = (text: string): string[] => sql(text).split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(line => /^\d+ (?!rows selected)/.test(line));

const rman = (script: string): string => lab.sh(lab.prod, `rman target / <<'EOF'\n${script}\nEOF`);

describe('numbers', () => {
  it('keeps FILE# when an earlier tablespace grows', () => {
    sql(`CREATE TABLESPACE soins DATAFILE '${DATA}/soins01.dbf' SIZE 5M;`);
    expect(pairs('SELECT file_id, tablespace_name FROM dba_data_files ORDER BY 1;')).toContain('5 SOINS');
    sql(`ALTER TABLESPACE users ADD DATAFILE '${DATA}/users02.dbf' SIZE 5M;`);
    expect(pairs('SELECT file_id, tablespace_name FROM dba_data_files ORDER BY 1;')).toEqual(['1 SYSTEM', '2 SYSAUX', '3 UNDOTBS1', '4 USERS', '5 SOINS', '6 USERS']);
  });

  it('gives a freed FILE# to the next file and a new TS# to the next tablespace', () => {
    for (const name of ['a1', 'a2']) sql(`CREATE TABLESPACE ${name} DATAFILE '${DATA}/${name}.dbf' SIZE 5M;`);
    sql('DROP TABLESPACE a1 INCLUDING CONTENTS AND DATAFILES;');
    sql(`CREATE BIGFILE TABLESPACE a3 DATAFILE '${DATA}/a3.dbf' SIZE 10M;`);
    expect(pairs('SELECT file_id, relative_fno, tablespace_name FROM dba_data_files WHERE file_id > 4 ORDER BY 1;')).toEqual(['5 1024 A3', '6 6 A2']);
    expect(pairs('SELECT ts#, name FROM v$tablespace ORDER BY 1;')).toEqual(['0 SYSTEM', '1 SYSAUX', '2 UNDOTBS1', '3 TEMP', '4 USERS', '6 A2', '7 A3']);
  });

  it('are the same in every view of the files', () => {
    sql(`CREATE TABLESPACE soins DATAFILE '${DATA}/soins01.dbf' SIZE 5M;`);
    sql(`ALTER TABLESPACE users ADD DATAFILE '${DATA}/users02.dbf' SIZE 5M;`);
    const expected = ['1', '2', '3', '4', '5', '6'];
    for (const query of ['SELECT file# FROM v$datafile ORDER BY 1;', 'SELECT file# FROM v$backup ORDER BY 1;', 'SELECT file# FROM v$filestat ORDER BY 1;', "SELECT file_no FROM v$iostat_file WHERE filetype_name = 'Data File' AND file_no > 0 ORDER BY 1;"]) {
      expect(sql(query).split('\n').map(line => line.trim()).filter(line => /^\d+$/.test(line)), query).toEqual(expected);
    }
    expect(pairs('SELECT tablespace_id, rfno FROM v$filespace_usage ORDER BY 1, 2;')).toEqual(['0 1', '1 2', '2 3', '3 1', '4 4', '4 6', '5 5']);
  });

  it('let RMAN restore the file it saved, not its neighbour', () => {
    sql(`CREATE TABLESPACE soins DATAFILE '${DATA}/soins01.dbf' SIZE 5M;`);
    rman('backup datafile 5;');
    sql(`ALTER TABLESPACE users ADD DATAFILE '${DATA}/users02.dbf' SIZE 5M;`);
    const listed = rman('list backup of datafile 5;');
    expect(listed).toMatch(/^\s+5\s+Full.*soins01\.dbf/m);
    expect(rman('report schema;')).toMatch(/^5\s+5\s+SOINS/m);
  });
});

describe('Oracle Net packets', () => {
  it('cut a payload to the SDU and flag every packet but the last', () => {
    const payload = Uint8Array.from({ length: 100_000 }, (_, index) => index % 251);
    const packets = encodeDataPackets(payload, NS_SDU_SIZE);
    expect(packets.length).toBeGreaterThan(12);
    for (const packet of packets) expect(readNsHeader(packet)?.length).toBe(packet.length);
    expect(Math.max(...packets.map(packet => packet.length))).toBe(NS_SDU_SIZE);
    const assembler = new NsDataAssembler();
    const answers = packets.map(packet => assembler.accept(packet));
    expect(answers.slice(0, -1).every(answer => answer === null)).toBe(true);
    expect(answers.at(-1)).toEqual(payload);
  });

  it('carry a remote answer of more than 64 KB', () => {
    lab.sh(lab.dr, 'lsnrctl start');
    lab.sql(lab.dr, 'CREATE USER far IDENTIFIED BY far QUOTA UNLIMITED ON users; GRANT CONNECT, RESOURCE TO far;');
    const remote = (script: string): string => lab.sh(lab.prod, `sqlplus -s far/far@//${lab.drIp}:1521/ORCL <<'EOF'\nSET PAGESIZE 0 LINESIZE 200 FEEDBACK OFF\n${script}\nEOF`);
    remote("CREATE TABLE longue AS SELECT level n, RPAD('x', 150, 'x') t FROM dual CONNECT BY level <= 800;");
    expect(remote('SELECT count(*) FROM longue;')).toMatch(/800/);
    const out = remote('SELECT n, t FROM longue ORDER BY n;');
    expect(out).not.toContain('ORA-03113');
    expect(out.split('\n').filter(line => /x{150}/.test(line))).toHaveLength(800);
  });
});
