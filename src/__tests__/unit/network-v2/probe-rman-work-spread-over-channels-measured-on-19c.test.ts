/**
 * Measured on Oracle 19.3 (PARALLELISM 1, 2 and 3): VALIDATE and BACKUP VALIDATE give each channel its own set of files and its own report, SPFILE and control file
 * go to separate channels and follow whenever datafile 1 is concerned; CROSSCHECK and DELETE close with one count per channel; RESTORE ... VALIDATE reads one
 * set per channel; a set lists its files by decreasing size, then in the order of the command; VALIDATE accepts lists and applies SKIP like BACKUP; a missing
 * datafile is refused with RMAN-06169 and RMAN-06056; two control file copies in one set are refused with RMAN-06184.
 *
 * Discrimination: without the change every case falls except the witness, which reads the three channels a BACKUP already used.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab } from '../../support/rmanLab';

type Lab = Awaited<ReturnType<typeof buildRmanLab>>;

const DATA = '/u01/app/oracle/oradata/ORCL';

describe('RMAN spreads its work over the channels, as on 19.3', () => {
  let lab: Lab;
  const sql = (text: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'Q'\n${text}\nQ`);
  const rman = (text: string): string => lab.sh(lab.prod, `rman target / <<'Q'\n${text}\nQ`);
  const inputsByChannel = (output: string): string[] => output.split('\n')
    .flatMap(line => /^channel (ORA_DISK_\d): specifying/.exec(line)?.[1] ?? /^input datafile file number=0*(\d+)/.exec(line)?.[1] ?? /^including current (SPFILE|control file)/.exec(line)?.[1] ?? []);
  const counts = (output: string, verb: string): number[] => [...output.matchAll(new RegExp(`^${verb} (\\d+) objects$`, 'gm'))].map(match => Number(match[1]));

  beforeEach(async () => {
    resetAllOracleInstances();
    lab = await buildRmanLab();
    sql(`create tablespace two datafile '${DATA}/two_a.dbf' size 5m, '${DATA}/two_b.dbf' size 5m;`);
    rman('configure device type disk parallelism 3;');
  }, 60_000);

  it('witness: a backup of the tablespace uses one channel per file', () => {
    expect(rman('backup tablespace two filesperset 1;')).toMatch(/channel ORA_DISK_2: specifying datafile\(s\) in backup set/);
  });

  it('VALIDATE gives each channel its files and its report', () => {
    const output = rman('validate tablespace two;');
    expect(inputsByChannel(output)).toEqual(['ORA_DISK_1', '5', 'ORA_DISK_2', '6']);
    expect(output.match(/^List of Datafiles$/gm)).toHaveLength(2);
    expect(output).toMatch(/channel ORA_DISK_1: validation complete[^\n]*\nList of Datafiles[\s\S]*two_a\.dbf[\s\S]*channel ORA_DISK_2: validation complete[^\n]*\nList of Datafiles[\s\S]*two_b\.dbf/);
  });

  it('VALIDATE DATABASE starts with the lightest set and reads SPFILE then control file on the free channels', () => {
    expect(inputsByChannel(rman('validate database;'))).toEqual([
      'ORA_DISK_1', '3', '4', 'ORA_DISK_2', '2', '5', 'ORA_DISK_3', '1', '6', 'ORA_DISK_1', 'SPFILE', 'ORA_DISK_2', 'control file',
    ]);
  });

  it('BACKUP VALIDATE DATABASE starts with the heaviest set and reads the control file first', () => {
    expect(inputsByChannel(rman('backup validate database;'))).toEqual([
      'ORA_DISK_1', '1', '6', 'ORA_DISK_2', '2', '5', 'ORA_DISK_3', '3', '4', 'ORA_DISK_1', 'control file', 'ORA_DISK_2', 'SPFILE',
    ]);
  });

  it('one channel reads the files by decreasing size and the system files follow datafile 1 alone', () => {
    rman('configure device type disk parallelism 1;');
    expect(inputsByChannel(rman('validate datafile 6, 5, 1;'))).toEqual(['ORA_DISK_1', '1', '6', '5', 'ORA_DISK_1', 'control file', 'SPFILE']);
    expect(inputsByChannel(rman('validate tablespace two, users;'))).toEqual(['ORA_DISK_1', '4', '5', '6']);
  });

  it('sections of two files are taken in turn and each file is reported once', () => {
    const output = rman('validate datafile 5, 6 section size 2M;');
    expect(output.match(/^validating blocks /gm)).toHaveLength(6);
    expect(output.match(/^List of Datafiles$/gm)).toHaveLength(2);
    expect(output).toMatch(/^5 +OK +0 +512 +638 /m);
  });

  it('CROSSCHECK and DELETE close with one count per channel', () => {
    rman('backup as copy tablespace two tag c1;\nbackup as copy tablespace users tag c1;\nbackup as copy tablespace two tag c1;');
    expect(counts(rman('crosscheck copy of database;'), 'Crosschecked')).toEqual([1, 2, 2]);
    const deleted = rman('delete noprompt copy tag c1;');
    expect(counts(deleted, 'Deleted')).toEqual([1, 2, 2]);
    expect(deleted).toContain('specification does not match any archived log in the repository');
    rman('configure controlfile autobackup off;\nbackup tablespace two filesperset 1 tag b1;');
    expect(counts(rman('delete noprompt backup tag b1;'), 'Deleted')).toEqual([1, 1]);
  });

  it('RESTORE ... VALIDATE opens a set on every channel before reading', () => {
    rman('backup tablespace two filesperset 1 tag b1;');
    const output = rman('restore tablespace two validate;');
    expect(output).toMatch(/channel ORA_DISK_1: starting validation[^\n]*\nchannel ORA_DISK_2: starting validation[^\n]*\nchannel ORA_DISK_1: reading[^\n]*\nchannel ORA_DISK_2: reading/);
  });

  it('SKIP is applied file by file and a missing file is refused', () => {
    lab.sh(lab.prod, `mv ${DATA}/two_b.dbf /tmp/two_b.dbf`);
    const skipped = rman('validate tablespace two skip inaccessible;');
    expect(skipped).toMatch(/could not access datafile 6\nskipping inaccessible file 6\nRMAN-06060: warning: skipping datafile compromises tablespace TWO recoverability/);
    expect(inputsByChannel(skipped)).toEqual(['ORA_DISK_1', '5']);
    const refused = rman('validate tablespace two;');
    expect(refused).toContain('RMAN-06169: could not read file header for datafile 6');
    expect(refused).toContain('RMAN-06056: could not access datafile 6');
  });

  it('two control file copies need two channels', () => {
    rman('backup as copy current controlfile;\nbackup as copy current controlfile;');
    expect(rman('validate controlfilecopy all;').match(/^List of Datafile Copies$/gm)).toHaveLength(2);
    rman('configure device type disk parallelism 1;');
    expect(rman('validate controlfilecopy all;')).toContain('RMAN-06184: duplicate object in backup specifier: DC 0');
  });
});
