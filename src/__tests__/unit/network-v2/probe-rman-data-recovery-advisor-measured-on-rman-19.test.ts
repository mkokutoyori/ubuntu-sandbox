/**
 * Data Recovery Advisor and the loss of a datafile while the database is open, measured on RMAN 19.3 EE (container ora19): LIST FAILURE [DETAIL|n|ALL|LOW|CLOSED], ADVISE FAILURE (RMAN-07211 without a LIST before it),
 * REPAIR FAILURE [USING ADVISE OPTION n] [PREVIEW|NOPROMPT] (RMAN-06954, RMAN-06953, RMAN-06943, the two questions, the script really run), CHANGE FAILURE; a cached table is still readable after its file is gone, a change or a
 * read after FLUSH BUFFER_CACHE is ORA-01116 + ORA-27041, SHUTDOWN IMMEDIATE answers the same and leaves the database OPEN, ALTER SYSTEM CHECKPOINT terminates the instance (ORA-03113, ORA-63999 in the alert log);
 * the alert log tells the crash recovery and the media recovery; V$RECOVERY_PROGRESS keeps the row of the last recovery. The text of ADVISE FAILURE without a usable backup comes from the 19c backup guide, not from a capture.
 * Discriminated with git stash on src/terminal, src/database and src/adapters: 13 of the 14 cases fall. The one that passes either way is the witness (a healthy database answers LIST FAILURE and reads its table).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

const DATA = '/u01/app/oracle/oradata/ORCL';
const REFUGE = `${DATA}/refuge01.dbf`;
const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';
let lab: RmanLab;

const sql = (...statements: string[]): string => statements.map(statement => lab.sql(lab.prod, statement)).join('\n');
const sh = (command: string): string => lab.sh(lab.prod, command);
function openRman(): (...lines: string[]) => string {
  const { subShell } = ReactiveRmanSubShell.create(lab.prod, ['target', '/']);
  return (...lines) => lines.map(line => subShell.processLine(line).output.join('\n')).join('\n');
}
const rman = (...lines: string[]): string => openRman()(...lines);
const status = (): string => /\b(OPEN|MOUNTED|STARTED)\b/.exec(sql('SELECT status FROM v$instance;'))?.[1] ?? '';
const loseRefuge = (): void => { sh(`rm ${REFUGE}`); };

const LOST = [
  'ORA-01116: error in opening database file 5', `ORA-01110: data file 5: '${REFUGE}'`, 'ORA-27041: unable to open file',
  'Linux-x86_64 Error: 2: No such file or directory', 'Additional information: 3',
].join('\n');

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  sql('SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', `CREATE TABLESPACE refuge DATAFILE '${REFUGE}' SIZE 50M;`, 'CREATE TABLE chats (name VARCHAR2(20)) TABLESPACE refuge;', "INSERT INTO chats VALUES ('Felix');", 'COMMIT;');
});

it('WITNESS — a healthy database has no failure and reads its table', () => {
  expect(rman('LIST FAILURE;')).toContain('no failures found that match specification');
  expect(sql('SELECT name FROM chats;')).toContain('Felix');
});

describe('a datafile lost while the database is open', () => {
  beforeEach(() => { sql('SELECT name FROM chats;'); loseRefuge(); });

  it('a cached table is still read; a change, or a read once the cache is flushed, is ORA-01116', () => {
    expect(sql('SELECT name FROM chats;')).toContain('Felix');
    expect(sql("INSERT INTO chats VALUES ('Mina');")).toContain(LOST);
    sql('ALTER SYSTEM FLUSH BUFFER_CACHE;');
    expect(sql('SELECT name FROM chats;')).toContain(LOST);
  });

  it('SHUTDOWN IMMEDIATE is refused and the database stays open', () => {
    expect(sql('SHUTDOWN IMMEDIATE').trim()).toBe(LOST);
    expect(status()).toBe('OPEN');
  });

  it('a log switch goes through, a checkpoint terminates the instance', () => {
    sql('ALTER SYSTEM SWITCH LOGFILE;');
    expect(status()).toBe('OPEN');
    expect(sql('ALTER SYSTEM CHECKPOINT;')).toMatch(/ORA-03113: end-of-file on communication channel\nProcess ID: \d+\nSession ID: \d+ Serial number: \d+/);
    expect(sh(`cat ${ALERT}`)).toMatch(/ORA-63999: data file suffered media failure\nORA-01116: [\s\S]*terminating the instance due to ORA error/);
    expect(sql('STARTUP')).toContain('ORA-01157: cannot identify/lock data file 5');
  });
});

describe('LIST FAILURE', () => {
  it('DETAIL names the file and the tablespace under the parent failure', () => {
    loseRefuge();
    const out = rman('LIST FAILURE DETAIL;');
    const parent = /^(\d+) +HIGH +OPEN +\S+ +One or more non-system datafiles are missing$/m.exec(out)?.[1];
    expect(out).toContain(`Database Role: PRIMARY\n\nList of Database Failures\n=========================\n\nFailure ID Priority Status    Time Detected Summary\n---------- -------- --------- ------------- -------\n`);
    expect(out).toContain(`  Impact: See impact for individual child failures\n  List of child failures for parent failure ID ${parent}\n  Failure ID`);
    expect(out).toMatch(new RegExp(`^  \\d+ +HIGH +OPEN +\\S+ +Datafile 5: '${REFUGE}' is missing\\n    Impact: Some objects in tablespace REFUGE might be unavailable$`, 'm'));
  });

  it('a repaired failure is only listed by CLOSED, and a new loss takes the parent identifier back', () => {
    loseRefuge();
    const parent = /^(\d+) /m.exec(rman('LIST FAILURE;').split('-------\n').at(-1)!)?.[1];
    sh(`touch ${REFUGE}`);
    expect(rman('LIST FAILURE;')).toContain('no failures found');
    expect(rman('LIST FAILURE CLOSED;')).toMatch(new RegExp(`Datafile 5: '${REFUGE}' is missing\\n  Impact: Some objects in tablespace REFUGE might be unavailable\\n${parent} +HIGH +CLOSED +\\S+ +One or more non-system datafiles are missing\\n`));
    loseRefuge();
    expect(rman('LIST FAILURE;')).toMatch(new RegExp(`^${parent} +HIGH +OPEN `, 'm'));
  });

  it('CHANGE FAILURE asks, then a LOW failure leaves the default list', () => {
    loseRefuge();
    const run = openRman();
    run('CHANGE FAILURE ALL PRIORITY LOW;');
    expect(run('YES')).toContain('changed 1 failures to LOW priority');
    expect(run('LIST FAILURE;')).toContain('no failures found that match specification');
    expect(run('LIST FAILURE ALL;')).toMatch(/^\d+ +LOW +OPEN /m);
  });

  it('a lost control file is CRITICAL and the role is not printed in NOMOUNT', () => {
    sql('SHUTDOWN ABORT'); sh(`rm ${DATA}/control01.ctl`); sql('STARTUP');
    const out = rman('LIST FAILURE DETAIL;');
    expect(out).not.toContain('Database Role');
    expect(out).toMatch(new RegExp(`CRITICAL OPEN +\\S+ +Control file ${DATA}/control01\\.ctl is missing\\n  Impact: Database cannot be mounted`));
  });
});

describe('ADVISE and REPAIR FAILURE', () => {
  it('each command is refused when the one before it is missing', () => {
    expect(rman('ADVISE FAILURE;')).toContain('RMAN-07211: failure option not specified');
    expect(rman('REPAIR FAILURE;')).toContain('RMAN-06954: REPAIR command must be preceded by ADVISE command in same session');
    expect(rman('LIST FAILURE;', 'ADVISE FAILURE;', 'REPAIR FAILURE;')).toContain('RMAN-06953: no automatic repairs were listed by ADVISE FAILURE');
  });

  it('the advice names the manual action, the repair and its script file', () => {
    rman('BACKUP DATABASE;'); loseRefuge();
    const run = openRman();
    const out = run('LIST FAILURE;', 'ADVISE FAILURE;');
    expect(out).toContain(`Optional Manual Actions\n=======================\n1. If file ${REFUGE} was unintentionally renamed or moved, restore it\n\nAutomated Repair Options\n========================\nOption Repair Description\n------ ------------------\n1      Restore and recover datafile 5  \n  Strategy: The repair includes complete media recovery with no data loss\n`);
    const script = /Repair script: (\S+)/.exec(out)?.[1];
    expect(sh(`cat ${script}`)).toContain('restore ( datafile 5 );');
    expect(run('REPAIR FAILURE USING ADVISE OPTION 2;')).toContain('RMAN-06943: no automatic repair OPTION 2 was listed in ADVISE FAILURE');
  });

  it('without a backup of the file there is no automated option', () => {
    loseRefuge();
    const out = rman('LIST FAILURE;', 'ADVISE FAILURE;', 'REPAIR FAILURE;');
    expect(out).toContain(`Mandatory Manual Actions\n========================\n1. If file ${REFUGE} was unintentionally renamed or moved, restore it\n`);
    expect(out).not.toContain('Automated Repair Options');
    expect(out).toContain('RMAN-06953');
  });

  it('REPAIR FAILURE gives the file and its rows back, and offers to open a mounted database', () => {
    rman('BACKUP DATABASE;');
    sql("INSERT INTO chats VALUES ('Mina');", 'COMMIT;', 'SHUTDOWN ABORT');
    loseRefuge();
    sql('STARTUP');
    const run = openRman();
    expect(run('LIST FAILURE;', 'ADVISE FAILURE;', 'REPAIR FAILURE;')).toContain("   # restore and recover datafile\n   restore ( datafile 5 );\n   recover datafile 5;\n   sql 'alter database datafile 5 online';\n");
    expect(run('maybe')).toBe('"maybe" is an invalid response - please re-enter.');
    expect(run('YES')).toMatch(/^executing repair script\n\nStarting restore at \S+\nusing channel ORA_DISK_1\n\n[\s\S]*sql statement: alter database datafile 5 online\nrepair failure complete\n/);
    expect(run('YES')).toContain('database opened');
    expect(sql('SELECT name FROM chats ORDER BY name;')).toMatch(/Felix\nMina/);
  });
});

describe('what a recovery leaves behind', () => {
  it('the alert log tells the crash recovery', () => {
    sql('ALTER SYSTEM CHECKPOINT;', "INSERT INTO chats VALUES ('Mina');", 'COMMIT;', 'SHUTDOWN ABORT', 'STARTUP');
    expect(sh(`cat ${ALERT}`)).toMatch(/Beginning crash recovery of 1 threads\n Thread 1: Recovery starting at checkpoint rba \(logseq \d+ block \d+\), scn 0\n[\s\S]*Completed redo scan\n read \d+ KB redo, [1-9]\d* data blocks need recovery\n[\s\S]*Recovery of Online Redo Log: Thread 1 Group \d+ Seq \d+ Reading mem 0\n {2}Mem# 0: \S+redo0\d\.log\n[\s\S]*Completed crash recovery at\n/);
  });

  it('V$RECOVERY_PROGRESS and the alert log keep the last media recovery', () => {
    rman('BACKUP DATABASE;'); sql('SHUTDOWN ABORT'); loseRefuge();
    rman('STARTUP MOUNT;', 'RESTORE DATAFILE 5;', 'RECOVER DATAFILE 5;');
    expect(sql('SELECT type, item, units, sofar, total FROM v$recovery_progress;')).toMatch(/Media Recovery[\s\S]*Recovery ID +RCVID/);
    expect(sh(`cat ${ALERT}`)).toMatch(/alter database recover\n if needed datafile 5\n[\s\S]*Media Recovery Start\n[\s\S]*Media Recovery Complete \(ORCL\)/);
  });
});
