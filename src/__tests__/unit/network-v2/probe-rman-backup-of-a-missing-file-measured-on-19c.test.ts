/**
 * BACKUP when an archived log or a datafile it needs is gone from the disk, measured on Oracle 19.3 EE (container ora19): RMAN-06059 stops BACKUP ARCHIVELOG and BACKUP ... PLUS ARCHIVELOG before anything is written, RMAN-06056 stops the backup
 * of a missing datafile, SKIP INACCESSIBLE backs up the rest with RMAN-06061 / RMAN-06060, and a log marked EXPIRED by CROSSCHECK is left out silently. Before the fix the missing log was "backed up" and SKIP INACCESSIBLE was not evaluated.
 * Discriminated with git stash on src/terminal: 8 of the 9 cases fall, the one that passes either way is the witness.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const DATA = '/u01/app/oracle/oradata/ORCL';
const LOST_FILE = `${DATA}/soins01.dbf`;
let lab: RmanLab;
let lostLog: string;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const rman = (...lines: string[]): string => {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
};
const missingLogStack = (command: string): RegExp => new RegExp([
  `RMAN-03002: failure of ${command} command at .*`,
  'RMAN-06059: expected archived log not found, loss of archived log compromises recoverability',
  `ORA-19625: error identifying file ${lostLog}`,
  'ORA-27037: unable to obtain file status',
  'Linux-x86_64 Error: 2: No such file or directory',
  'Additional information: 7',
].join('\\n'));

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', `CREATE TABLESPACE soins DATAFILE '${LOST_FILE}' SIZE 50M;`,
    'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;');
  const names = [...rman('LIST ARCHIVELOG ALL;').matchAll(/Name: (\S+)/g)].map(match => match[1]);
  expect(names.length).toBeGreaterThanOrEqual(3);
  lostLog = names[1];
});

it('WITNESS — with every log on the disk, BACKUP ARCHIVELOG ALL succeeds', () => {
  const output = rman('BACKUP ARCHIVELOG ALL;');
  expect(output).toContain('backup set complete');
  expect(output).not.toContain('RMAN-0');
});

describe('an archived log removed with rm', () => {
  beforeEach(() => { lab.sh(lab.prod, `rm ${lostLog}`); });

  it('stops BACKUP ARCHIVELOG ALL, after the log switch, and nothing is backed up', () => {
    const output = rman('BACKUP ARCHIVELOG ALL;');
    expect(output).toContain('current log archived');
    expect(output).toMatch(missingLogStack('backup'));
    expect(output).not.toContain('backup set complete');
    expect(rman('LIST BACKUP;')).toContain('specification does not match any backup in the repository');
  });

  it('stops BACKUP DATABASE PLUS ARCHIVELOG under the name of the whole command', () => {
    const output = rman('BACKUP DATABASE PLUS ARCHIVELOG;');
    expect(output).toMatch(missingLogStack('backup plus archivelog'));
    expect(output).not.toContain('backup set complete');
  });

  it('is skipped aloud with SKIP INACCESSIBLE, and the others are backed up', () => {
    const output = rman('BACKUP ARCHIVELOG ALL SKIP INACCESSIBLE;');
    expect(output).toContain([
      `archived log ${lostLog} not found or out of sync with catalog`, `skipping inaccessible file ${lostLog}`,
      'RMAN-06061: warning: skipping archived log compromises recoverability',
    ].join('\n'));
    expect(output).toContain('backup set complete');
    expect(output).toContain('input archived log thread=1 sequence=1 ');
    expect(output).not.toContain('input archived log thread=1 sequence=2 ');
  });

  it('SKIP INACCESSIBLE after PLUS ARCHIVELOG covers the logs', () => {
    const output = rman('BACKUP DATABASE PLUS ARCHIVELOG SKIP INACCESSIBLE;');
    expect(output).toContain('RMAN-06061');
    expect(output).not.toContain('RMAN-06059');
  });

  it('is left out once CROSSCHECK has marked it EXPIRED, and DELETE EXPIRED forgets it', () => {
    const output = rman('CROSSCHECK ARCHIVELOG ALL;', 'BACKUP ARCHIVELOG ALL;');
    expect(output).toContain('validation failed for archived log');
    expect(output).toContain('backup set complete');
    expect(output).not.toContain('sequence=2 ');
    expect(rman('DELETE NOPROMPT EXPIRED ARCHIVELOG ALL;')).toContain('Deleted 1 EXPIRED objects');
  });
});

describe('a datafile removed with rm', () => {
  let fileNo: string;
  beforeEach(() => {
    fileNo = (new RegExp(`^(\\d+) .*${LOST_FILE}$`, 'm').exec(rman('REPORT SCHEMA;')) ?? [])[1];
    lab.sh(lab.prod, `rm ${LOST_FILE}`);
  });

  it('stops the backup with RMAN-06169 then RMAN-06056', () => {
    const output = rman(`BACKUP DATAFILE 1, ${fileNo};`);
    expect(output).toContain(`RMAN-06169: could not read file header for datafile ${fileNo} error reason 4`);
    expect(output).toMatch(new RegExp(`RMAN-03002: failure of backup command at .*\\nRMAN-06056: could not access datafile ${fileNo}`));
    expect(output).not.toContain('backup set complete');
  });

  it('is skipped aloud with SKIP INACCESSIBLE by BACKUP DATAFILE, DATABASE and INCREMENTAL', () => {
    for (const command of [`BACKUP DATAFILE 1, ${fileNo} SKIP INACCESSIBLE;`, 'BACKUP DATABASE SKIP INACCESSIBLE;', 'BACKUP INCREMENTAL LEVEL 0 DATABASE SKIP INACCESSIBLE;']) {
      const output = rman(command);
      expect(output).toContain(`could not access datafile ${fileNo}\nskipping inaccessible file ${fileNo}\nRMAN-06060: warning: skipping datafile compromises tablespace SOINS recoverability`);
      expect(output).toContain('backup set complete');
      expect(output).not.toContain(LOST_FILE);
    }
  });

  it('alone, leaves nothing to back up and no warning', () => {
    const output = rman(`BACKUP DATAFILE ${fileNo} SKIP INACCESSIBLE;`);
    expect(output).toContain(`skipping inaccessible file ${fileNo}\nFinished backup at`);
    expect(output).not.toContain('RMAN-06060');
  });
});
