/**
 * Measured on Oracle 19.3 (docker exec ora19, trace/alert_ORCL.log read after two days of labs):
 * - ALTER DATABASE, CREATE / ALTER / DROP TABLESPACE, FLASHBACK DATABASE and CREATE CONTROLFILE leave the statement as typed, then `Completed: <statement>`,
 *   or `ORA-<number without leading zeros> signalled during: <statement>...`; ALTER SYSTEM, ALTER USER and CREATE TABLE leave no such line;
 * - SQL*Plus STARTUP leaves `ALTER DATABASE   MOUNT` (three blanks) and `ALTER DATABASE OPEN`, SHUTDOWN `ALTER DATABASE CLOSE NORMAL` and
 *   `ALTER DATABASE DISMOUNT`; a shutdown from MOUNT has `ORA-1109 signalled during: ALTER DATABASE CLOSE NORMAL...`;
 * - FLASHBACK DATABASE at the RMAN prompt leaves `RMAN flashback database to before scn <n + 1> in incarnation <k>` for a restore point, then
 *   `Flashback Restore Start`, `Flashback Restore Complete` and `Completed: ` with the same text;
 * - a statement typed at the RMAN prompt is written with its verb in lower case: `alter DATABASE OPEN`.
 * Discriminated with `git stash push -- src/database src/terminal src/adapters`: 6 of the 7 cases fall (only BACKUP CONTROLFILE was written, in capitals;
 * the rest was `Database mounted`, `Database opened`...). The case of the statements that leave nothing passes either way: non-regression.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';

const ALERT = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/alert_ORCL.log';

let lab: RmanLab;

const sql = (script: string): string => lab.sh(lab.prod, `sqlplus -s / as sysdba <<'Q'\n${script}\nQ`);
const alertLines = (): string[] => lab.sh(lab.prod, `cat ${ALERT}`).split('\n').filter((line) => !/^20\d\d-/.test(line));
const linesOf = (work: () => void): string[] => {
  const before = alertLines().length;
  work();
  return alertLines().slice(before);
};
const journal = (lines: readonly string[]): string[] => lines.filter((line) => /^(?:Completed: |ORA-\d+ signalled|(?:alter|create|drop|flashback)\b)/i.test(line));

beforeEach(async () => {
  resetAllOracleInstances();
  lab = await buildRmanLab();
});

describe('statements of the alert log measured on 19.3', () => {
  it('writes a tablespace statement as typed, then its completion', () => {
    const statement = "create tablespace z1 datafile '/u01/app/oracle/oradata/ORCL/z1.dbf' size 1m";
    expect(journal(linesOf(() => { sql(`${statement};\nalter tablespace z1 read only;\ndrop tablespace z1 including contents and datafiles;`); }))).toEqual([
      statement, `Completed: ${statement}`, 'alter tablespace z1 read only', 'Completed: alter tablespace z1 read only',
      'drop tablespace z1 including contents and datafiles', 'Completed: drop tablespace z1 including contents and datafiles',
    ]);
  });

  it('writes the error number of a refused statement, without its leading zeros', () => {
    expect(journal(linesOf(() => { sql('alter tablespace t14 read only;\nalter database open;'); }))).toEqual([
      'alter tablespace t14 read only', 'ORA-959 signalled during: alter tablespace t14 read only...',
      'alter database open', 'ORA-1531 signalled during: alter database open...',
    ]);
  });

  it('writes the four statements of SHUTDOWN IMMEDIATE and STARTUP', () => {
    expect(journal(linesOf(() => { sql('shutdown immediate\nstartup'); }))).toEqual([
      'ALTER DATABASE CLOSE NORMAL', 'Completed: ALTER DATABASE CLOSE NORMAL', 'ALTER DATABASE DISMOUNT', 'Completed: ALTER DATABASE DISMOUNT',
      'ALTER DATABASE   MOUNT', 'Completed: ALTER DATABASE   MOUNT', 'ALTER DATABASE OPEN', 'Completed: ALTER DATABASE OPEN',
    ]);
  });

  it('writes the refused close of a database that is only mounted', () => {
    sql('shutdown immediate\nstartup mount');
    expect(journal(linesOf(() => { sql('shutdown immediate'); }))).toEqual([
      'ALTER DATABASE CLOSE NORMAL', 'ORA-1109 signalled during: ALTER DATABASE CLOSE NORMAL...', 'ALTER DATABASE DISMOUNT', 'Completed: ALTER DATABASE DISMOUNT',
    ]);
  });

  it('writes the verb of an RMAN statement in lower case', () => {
    sql('shutdown immediate\nstartup mount');
    expect(journal(linesOf(() => { lab.sh(lab.prod, "rman target / <<'Q'\nALTER DATABASE OPEN;\nQ"); }))).toEqual(['alter DATABASE OPEN', 'Completed: alter DATABASE OPEN']);
  });

  it('writes the flashback of an RMAN session to a restore point', () => {
    sql('shutdown immediate\nstartup mount\nalter database archivelog;\nalter database open;\ncreate restore point g61 guarantee flashback database;\nshutdown immediate\nstartup mount');
    const lines = linesOf(() => { lab.sh(lab.prod, "rman target / <<'Q'\nflashback database to restore point g61;\nQ"); });
    const from = lines.findIndex((line) => line.startsWith('RMAN flashback'));
    expect(lines[from]).toMatch(/^RMAN flashback database to before scn \d+ in incarnation 1$/);
    expect(lines.slice(from + 1, from + 3)).toEqual(['Flashback Restore Start', 'Flashback Restore Complete']);
    expect(lines).toContain(`Completed: ${lines[from]}`);
  });

  it('leaves nothing for ALTER SYSTEM, ALTER USER and CREATE TABLE', () => {
    expect(linesOf(() => { sql('alter system checkpoint;\nalter user system account unlock;\ncreate table z1t (x int);'); }).filter((line) => /Completed: |signalled/.test(line))).toEqual([]);
  });
});
