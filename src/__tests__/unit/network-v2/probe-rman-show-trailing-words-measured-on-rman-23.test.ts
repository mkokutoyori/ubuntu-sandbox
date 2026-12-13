/**
 * SHOW statements followed by a word, measured on RMAN 23.26.4 (container ora, 20 forms): after a complete SHOW target the only continuations are `for db_unique_name` and the end of the statement, so
 * `show device type disk`, `show retention policy to none`, `show maxsetsize 5`, `show db_unique_name of database` and `show all clear` stop with `found "<word>": expecting one of: "for, ;"` at the word
 * (an integer is named `integer`, `show controlfile autobackup format for device type disk` names `for device`), `show exclude for tablespace users` expects "db_unique_name", `show channel device type disk`
 * expects "for device, for, ;" and `show backup type` expects "optimization". The simulator answered `unknown command` or `identifier` with a bad identifier line.
 * Discriminated with git stash on src/terminal: 4 of the 5 cases fall; the witness (the complete forms still print their parameter) passes either way.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let run: (line: string) => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
});

const refusal = (line: string, word: string, list: string, column: number): void => {
  const out = run(line);
  expect(out).toContain(`RMAN-01009: syntax error: found "${word}": expecting one of: "${list}"`);
  expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
};

describe('SHOW with a word after the target', () => {
  it('names the word and expects for or the end', () => {
    refusal('SHOW DEVICE TYPE DISK;', 'disk', 'for, ;', 18);
    refusal('SHOW RETENTION POLICY TO NONE;', 'to', 'for, ;', 23);
    refusal('SHOW DB_UNIQUE_NAME OF DATABASE;', 'of', 'for, ;', 21);
    refusal('SHOW ALL CLEAR;', 'clear', 'for, ;', 10);
  });

  it('names an integer and a `for device`', () => {
    refusal('SHOW MAXSETSIZE 5;', 'integer', 'for, ;', 17);
    refusal('SHOW CONTROLFILE AUTOBACKUP FORMAT FOR DEVICE TYPE DISK;', 'for device', 'for, ;', 36);
  });

  it('expects db_unique_name after FOR', () => {
    refusal('SHOW EXCLUDE FOR TABLESPACE USERS;', 'tablespace', 'db_unique_name', 18);
  });

  it('a name after FOR is an identifier, not a keyword (measured again on 23.26.4, battery of 2,688 prefixes)', () => {
    const out = run('SHOW ALL FOR foo;');
    expect(out).toContain('RMAN-01009: syntax error: found "identifier": expecting one of: "db_unique_name"');
    expect(out).toContain('RMAN-01008: the bad identifier was: foo');
    expect(out).toContain('RMAN-01007: at line 1 column 14 file: standard input');
  });

  it('SHOW CHANNEL and SHOW BACKUP have their own expectations', () => {
    refusal('SHOW CHANNEL DEVICE TYPE DISK;', 'device', 'for device, for, ;', 14);
    refusal('SHOW BACKUP TYPE;', 'type', 'optimization', 13);
  });

  it('WITNESS: the complete forms still print their parameter', () => {
    expect(run('SHOW DEVICE TYPE;')).toContain('CONFIGURE DEVICE TYPE DISK PARALLELISM 1 BACKUP TYPE TO BACKUPSET; # default');
    expect(run('SHOW CHANNEL FOR DEVICE TYPE DISK;')).toContain('RMAN configuration parameters for database');
  });
});
