/*
 * Probe - DBVERIFY (`dbv`), measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `ora19`, captures cag9, cag22, cag23: datafiles,
 * copies of users01.dbf damaged with dd, control file, redo log, tempfile, text file, directory, every keyword).
 *
 * What 19c does. Everything goes to standard error; a finished verification exits 0 even with corrupt pages, a refusal exits 1 with a DBV- message
 * after an empty line, a command line error prints the LRM- message then DBV-00001. A block of zeros, a damaged header, a damaged tail (influx) and a
 * damaged body have four wordings, and a corrupt page leaves the count of its kind. The header fields of a damaged block depend on bytes the
 * simulator does not hold: the probe pins their layout and what the block address and the checkpoint give, not the checksums.
 *
 * Discriminated by restoring the parent's sources: 8 of the 9 cases fail (`dbv: command not found`). `WITNESS` passes either way: RMAN VALIDATE counts
 * the blocks of the same datafile, the figures dbv must print.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

const DATA = '/u01/app/oracle/oradata/ORCL';
const USERS = `${DATA}/users01.dbf`;
const RELEASE = /^DBVERIFY: Release 19\.0\.0\.0\.0 - Production on \w{3} \w{3} \d\d \d\d:\d\d:\d\d \d{4}$/;
const TABLE = `create table t1 (id number primary key, v varchar2(100)) tablespace users;
insert into t1 select level, rpad('x',90,'y') from dual connect by level<=2000;
commit;
alter system checkpoint;`;

describe('dbv, as 19.3 answers it', () => {
  let server: LinuxServer;
  const sh = (command: string): Promise<string> => server.executeCommand(command);
  const dbv = async (args: string): Promise<{ lines: string[]; status: string }> => {
    const lines = (await sh(`dbv ${args} 2>/tmp/err; echo "rc=$?"; cat /tmp/err`)).replace(/\n$/, '').split('\n');
    expect(lines.slice(1, 6)).toEqual(['', expect.stringMatching(RELEASE), '', 'Copyright (c) 1982, 2019, Oracle and/or its affiliates.  All rights reserved.', '']);
    return { status: lines[0], lines: lines.slice(6) };
  };
  const count = (lines: readonly string[], label: string): number => Number(lines.find((line) => line.startsWith(`Total Pages ${label}`))?.split(':')[1]);

  beforeEach(async () => {
    resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
    server = new LinuxServer('linux-server', 'DB', 0, 0);
    await sh(`sqlplus -s / as sysdba <<'EOF'\n${TABLE}\nEOF`);
  });

  it('WITNESS RMAN VALIDATE counts the blocks of the datafile', async () => {
    const validated = await sh("rman target / <<'EOF'\nvalidate datafile 4;\nEOF");
    expect(validated).toMatch(/^4 {4}OK {5}0 {14}12376 {8}12800/m);
    expect(validated).toMatch(/Data {7}0 {14}216 /);
    expect(validated).toMatch(/Index {6}0 {14}80 /);
    expect(validated).toMatch(/Other {6}0 {14}128 /);
  });

  it('verifies a datafile with the counts of VALIDATE', async () => {
    const { lines, status } = await dbv(`file=${USERS}`);
    expect(status).toBe('rc=0');
    expect(lines).toEqual([
      `DBVERIFY - Verification starting : FILE = ${USERS}`, '', '', 'DBVERIFY - Verification complete', '',
      'Total Pages Examined         : 12800', 'Total Pages Processed (Data) : 216', 'Total Pages Failing   (Data) : 0', 'Total Pages Processed (Index): 80',
      'Total Pages Failing   (Index): 0', 'Total Pages Processed (Other): 128', 'Total Pages Processed (Seg)  : 0', 'Total Pages Failing   (Seg)  : 0',
      'Total Pages Empty            : 12376', 'Total Pages Marked Corrupt   : 0', 'Total Pages Influx           : 0', 'Total Pages Encrypted        : 0',
      expect.stringMatching(/^Highest block SCN {12}: (\d+) \(0\.\1\)$/),
    ]);
  });

  it('verifies the range START to END, one dot per FEEDBACK pages', async () => {
    const { lines } = await dbv(`file=${USERS} start=1 end=640 feedback=200`);
    expect(lines.slice(0, 4)).toEqual([`DBVERIFY - Verification starting : FILE = ${USERS}`, '....', '', 'DBVERIFY - Verification complete']);
    expect([count(lines, 'Examined'), count(lines, 'Processed (Data)'), count(lines, 'Processed (Index)'), count(lines, 'Processed (Other)')]).toEqual([640, 216, 80, 127]);
  });

  it('writes the report to LOGFILE', async () => {
    const { lines, status } = await dbv(`file=${USERS} logfile=/tmp/dbv.log`);
    expect([status, lines]).toEqual(['rc=0', []]);
    const log = (await sh('cat /tmp/dbv.log')).split('\n');
    expect(log.slice(4, 10)).toEqual(['', '', `DBVERIFY - Verification starting : FILE = ${USERS}`, '', 'DBVERIFY - Verification complete', '']);
  });

  it('describes the four kinds of damaged block', async () => {
    await sh(`cp ${USERS} /tmp/u.dbf; dd if=/dev/zero of=/tmp/u.dbf bs=8192 seek=150 count=1 conv=notrunc; dd if=/dev/urandom of=/tmp/u.dbf bs=8192 seek=160 count=1 conv=notrunc`);
    await sh('echo garbage | dd of=/tmp/u.dbf bs=1 seek=$((170*8192+4000)) conv=notrunc; echo garbage | dd of=/tmp/u.dbf bs=1 seek=$((181*8192-8)) conv=notrunc');
    const { lines, status } = await dbv('file=/tmp/u.dbf');
    expect(status).toBe('rc=0');
    const at = (block: number): string[] => {
      const start = lines.findIndex((line) => line.startsWith(`Page ${block} is `));
      return lines.slice(start, start + 6);
    };
    expect(at(150).slice(0, 4)).toEqual(['Page 150 is marked corrupt', 'Corrupt block relative dba: 0x01000096 (file 4, block 150)', 'Completely zero block found during dbv: ', '']);
    expect(at(160).slice(0, 4)).toEqual(['Page 160 is marked corrupt', 'Corrupt block relative dba: 0x010000a0 (file 4, block 160)', 'Bad header found during dbv: ', 'Data in bad block:']);
    expect(at(170).slice(0, 5)).toEqual([
      'Page 170 is marked corrupt', 'Corrupt block relative dba: 0x010000aa (file 4, block 170)', 'Bad check value found during dbv: ', 'Data in bad block:',
      ' type: 6 format: 2 rdba: 0x010000aa',
    ]);
    expect(at(180).slice(0, 3)).toEqual([
      'Page 180 is influx - most likely media corrupt', 'Corrupt block relative dba: 0x010000b4 (file 4, block 180)', 'Fractured block found during dbv: ',
    ]);
    expect(['Marked Corrupt', 'Influx', 'Examined'].map((label) => count(lines, label))).toEqual([4, 1, 12800]);
    expect(count(lines, 'Processed (Data)') + count(lines, 'Processed (Index)')).toBe(292);
  });

  it('refuses a file it cannot verify', async () => {
    await sh(`echo text > /tmp/t.dbf; cp ${USERS} /tmp/z.dbf; dd if=/dev/zero of=/tmp/z.dbf bs=8192 count=1 conv=notrunc`);
    const refusal = async (args: string): Promise<string[]> => { const { lines, status } = await dbv(args); return [status, ...lines]; };
    expect(await refusal('file=/tmp/nope.dbf')).toEqual(['rc=1', '', 'DBV-00100: Specified File (/tmp/nope.dbf) not accessible']);
    expect(await refusal('file=/tmp/t.dbf')).toEqual(['rc=1', '', 'DBV-00102: File I/O error on File (/tmp/t.dbf) during the following operation: read (-1)']);
    expect(await refusal('file=/tmp')).toEqual(['rc=1', '', 'DBV-00102: File I/O error on File (/tmp) during the following operation: read (-2)']);
    expect(await refusal('file=/tmp/z.dbf')).toEqual(['rc=1', '', 'DBV-00107: Unknown header format (0) (0)']);
    expect(await refusal(`file=${USERS} blocksize=4096`)).toEqual(['rc=1', '', 'DBV-00103: Specified BLOCKSIZE (4096) differs from actual (8192)']);
    expect(await refusal(`file=${DATA}/control01.ctl`)).toEqual(['rc=1', '', 'DBV-00103: Specified BLOCKSIZE (8192) differs from actual (16384)']);
    expect(await refusal(`file=${DATA}/redo01.log`)).toEqual(['rc=1', '', 'DBV-00103: Specified BLOCKSIZE (8192) differs from actual (512)']);
    expect(await refusal(`file=${DATA}/temp01.dbf`)).toEqual(['rc=0', `DBVERIFY: Skipping temporary file ${DATA}/temp01.dbf`]);
  });

  it('refuses a command line it cannot read', async () => {
    const refusal = async (args: string): Promise<string[]> => { const { lines, status } = await dbv(args); return [status, ...lines]; };
    const parse = (code: number): string[] => ['', `DBV-00001: Illegal command line syntax - parse error = (${code})`];
    expect(await refusal('fil=x')).toEqual(['rc=1', "LRM-00101: unknown parameter name 'fil'", ...parse(101)]);
    expect(await refusal(USERS)).toEqual(['rc=1', `LRM-00108: invalid positional parameter value '${USERS}'`, ...parse(108)]);
    expect(await refusal(`file=${USERS} start=x`)).toEqual(['rc=1', "LRM-00104: 'x' is not a legal integer for 'start'", ...parse(104)]);
    expect(await refusal(`file=${USERS} blocksize=0`)).toEqual(['rc=1', "LRM-00122: value '0' for 'blocksize' must be between '1' and '2147483647'", ...parse(102)]);
    expect(await refusal('file=')).toEqual(['rc=1', "LRM-00118: syntax error at '=' at the end of input", ...parse(110)]);
    expect(await refusal(`file=${USERS} blocksize=1000`)).toEqual(['rc=1', '', 'DBV-00003: Illegal BLOCKSIZE (1000) value']);
    expect(await refusal(`file=${USERS} start=20 end=5`)).toEqual(['rc=1', '', 'DBV-00002: Illegal START (20) or END (5) value']);
    expect(await refusal(`file=${USERS} high_scn=abc`)).toEqual(['rc=1', '', 'DBV-00009: Illegal highest block scn number specified']);
    expect(await refusal(`file=${USERS} logfile=/nope/x.log`)).toEqual(['rc=1', '', 'DBV-00101: Logfile (/nope/x.log) not accessible']);
    expect(await refusal('segment_id=4.4.130')).toEqual(['rc=1', '', 'DBV-00004: File must be specified']);
  });

  it('verifies one segment, and reports the pages above HIGH_SCN', async () => {
    await sh("sqlplus -s / as sysdba <<'EOF'\ncreate user c_dbv identified by x;\ngrant dba to c_dbv;\nEOF");
    const header = /(\d+\.\d+)/.exec(await sh("sqlplus -s / as sysdba <<'EOF'\nset pages 0\nselect header_file||'.'||header_block from dba_segments where segment_name='T1';\nEOF"))![1];
    const { lines, status } = await dbv(`userid=c_dbv/x segment_id=4.${header}`);
    expect([status, lines[0]]).toEqual(['rc=0', `DBVERIFY - Verification starting : SEGMENT_ID = 4.${header}`]);
    expect([count(lines, 'Processed (Seg)'), count(lines, 'Processed (Index)'), count(lines, 'Processed (Data)') + 1]).toEqual([1, 0, count(lines, 'Examined')]);
    expect((await dbv('userid=c_dbv/x segment_id=4.4.9999')).lines).toEqual(['DBVERIFY - Verification starting : SEGMENT_ID = 4.4.9999', 'Specified SEGMENT_ID does not exist']);
    expect((await dbv(`userid=c_dbv/bad file=${USERS}`)).lines).toEqual(['', 'DBV-00111: OCI failure (2942) (ORA-01017: invalid username/password; logon denied', ')']);
    const exceeding = (await dbv(`file=${USERS} high_scn=1 start=2 end=2`)).lines;
    expect(exceeding[1]).toMatch(/^Page 2 SCN (\d+) \(0\.\1\) exceeds highest scn to check 1 \(0\.1\)$/);
    expect(exceeding.at(-2)).toBe('Total Pages Exceeding Highest Block SCN Specified: 1');
  });

  it('prints its keywords without arguments, and nothing without ORACLE_HOME', async () => {
    const { lines, status } = await dbv('');
    expect([status, lines.length, lines[0], lines[12]]).toEqual(['rc=0', 13, 'Keyword     Description                    (Default)', '            (scn_wrap.scn_base OR scn)           ']);
    expect(await sh(`export ORACLE_HOME=; dbv file=${USERS}; echo "rc=$?"`)).toBe('rc=3');
  });
});
