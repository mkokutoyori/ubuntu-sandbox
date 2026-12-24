/**
 * CATALOG and CHANGE ... UNCATALOG measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4, container ora, ARCHIVELOG, no db_recovery_file_dest; nonexistent paths only, no file was cataloged there; 13 cases).
 * `catalog start with` / `catalog recovery area` without NOPROMPT print the unknown-file list and ask `Do you really want to catalog the above files (enter YES or NO)? `, NO prints nothing, an invalid
 * answer prints the invalid-response line, NOPROMPT skips the question; `catalog recovery area` opens with `searching for all files in the recovery area` and without db_recovery_file_dest is RMAN-03002 +
 * ORA-19801 + the Help line; `catalog controlfilecopy` and `catalog archivelog` of a missing file are the datafile-copy stack (RMAN-03009, ORA-19625, ORA-27037, OS error), `catalog datafilecopy ... tag ... level 0`
 * is accepted; `change backuppiece|archivelog|controlfilecopy '<missing>' uncatalog` are RMAN-03002 failure of uncatalog + RMAN-20260/06092, RMAN-20240/06046, RMAN-20220/06090; bare `catalog`, `catalog start`
 * and `catalog start with` are syntax errors at columns 8, 14 and 19. The simulator answered `unknown command` to most of these and cataloged without asking.
 * The `default channel` wording of RMAN-03009 depends on channel state (TODO.md). Discriminated with git stash on src/terminal and src/database: 10 of the 13 cases fall; the three witnesses are NOPROMPT cataloging and the
 * empty directory (same result before: no question exists to skip or ask) and the missing backup piece (the RMAN-06214 list existed).
 * The product announces itself as 19.3, whose RMAN prints no `Help:` line and no long ORA-12154 text (no such line in the 19.3 captures; texts of its oraus.msg): both were dropped from the expectations.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { CatalogCommand } from '@/terminal/subshells/rman/commands/CatalogCommand';
import type { RmanCommandContext } from '@/terminal/subshells/rman/commands/types';
import { ReactiveRmanSubShell } from '@/terminal/subshells/rman/ReactiveRmanSubShell';

let lab: RmanLab;
let run: (line: string) => string;
let prompt: () => string;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;']) lab.sql(lab.prod, statement);
  lab.prod.executeCommand('mkdir -p /u01/elsewhere');
  const shell = ReactiveRmanSubShell.create(lab.prod, ['target', '/']).subShell;
  run = line => shell.processLine(line).output.join('\n');
  prompt = () => shell.getPrompt();
});

const backupPiece = (): string => {
  run('BACKUP DATABASE;');
  return /(\/\S+\.bkp)/.exec(run('LIST BACKUP;'))?.[1] ?? '';
};

describe('CATALOG START WITH asks before cataloging', () => {
  it('lists the unknown files, asks, and catalogs nothing until YES', () => {
    const piece = backupPiece();
    lab.prod.executeCommand(`cp ${piece} /u01/elsewhere/copy.bkp`);
    const listing = run("CATALOG START WITH '/u01/elsewhere';");
    expect(listing).toMatch(/searching for all files that match the pattern \/u01\/elsewhere\n\nList of Files Unknown to the Database\n=+\nFile Name: \/u01\/elsewhere\/copy\.bkp\n/);
    expect(prompt()).toBe('Do you really want to catalog the above files (enter YES or NO)? ');
    expect(run('LIST BACKUP;')).not.toContain('/u01/elsewhere/copy.bkp');
    expect(run('maybe')).toBe('"maybe" is an invalid response - please re-enter.');
    const answered = run('YES');
    expect(answered).toMatch(/cataloging files\.\.\.\ncataloging done\n\nList of Cataloged Files\n=+\nFile Name: \/u01\/elsewhere\/copy\.bkp/);
    expect(prompt()).toBe('RMAN> ');
    expect(run('LIST BACKUP;')).toContain('/u01/elsewhere/copy.bkp');
  });

  it('NO prints nothing and catalogs nothing', () => {
    const piece = backupPiece();
    lab.prod.executeCommand(`cp ${piece} /u01/elsewhere/copy.bkp`);
    run("CATALOG START WITH '/u01/elsewhere';");
    expect(run('NO')).toBe('');
    expect(prompt()).toBe('RMAN> ');
    expect(run('LIST BACKUP;')).not.toContain('/u01/elsewhere/copy.bkp');
  });

  it('WITNESS: NOPROMPT catalogs at once', () => {
    const piece = backupPiece();
    lab.prod.executeCommand(`cp ${piece} /u01/elsewhere/copy.bkp`);
    expect(run("CATALOG START WITH '/u01/elsewhere' NOPROMPT;")).toContain('cataloging done');
    expect(prompt()).toBe('RMAN> ');
  });

  it('nothing unknown means no question', () => {
    const out = run("CATALOG START WITH '/u01/elsewhere';");
    expect(out).toContain('no files found to be unknown to the database');
    expect(prompt()).toBe('RMAN> ');
  });
});

describe('CATALOG RECOVERY AREA', () => {
  it('opens with its own searching line', () => {
    expect(run('CATALOG RECOVERY AREA NOPROMPT;')).toContain('searching for all files in the recovery area');
  });

  it('without db_recovery_file_dest is RMAN-03002 + ORA-19801 + the Help line', () => {
    const noArea = { ctx: { getSpfileParam: () => undefined, now: () => new Date(0) } } as unknown as RmanCommandContext;
    const result = new CatalogCommand('RECOVERY_AREA').execute([], noArea);
    expect(result.ok).toBe(false);
    const error = result.ok === false ? result.error : null;
    expect(error?.preamble).toEqual(['searching for all files in the recovery area', '']);
    expect(error?.message).toMatch(/^RMAN-03002: failure of catalog command at [^\n]*\nORA-19801: initialization parameter DB_RECOVERY_FILE_DEST is not set$/);
  });
});

describe('missing files', () => {
  it('catalog controlfilecopy and catalog archivelog of a missing file are the datafile-copy stack', () => {
    for (const kind of ['CONTROLFILECOPY', 'ARCHIVELOG']) {
      const out = run(`CATALOG ${kind} '/nonexistent/x';`);
      expect(out).toMatch(/RMAN-03009: failure of catalog command on \S+ channel at [^\n]*\nORA-19625: error identifying file \/nonexistent\/x\nORA-27037: unable to obtain file status\nLinux-x86_64 Error: 2: No such file or directory\nAdditional information: 7/);
    }
  });

  it('catalog datafilecopy accepts TAG and LEVEL after the name', () => {
    const out = run("CATALOG DATAFILECOPY '/nonexistent/d.dbf' TAG t1 LEVEL 0;");
    expect(out).toContain('ORA-19625: error identifying file /nonexistent/d.dbf');
    expect(out).not.toContain('expects a quoted path');
  });

  it('WITNESS: a missing backup piece keeps its failed-objects list', () => {
    expect(run("CATALOG BACKUPPIECE '/nonexistent/p.bkp';")).toContain('RMAN-06214: Backup Piece    /nonexistent/p.bkp');
  });

  it('change backuppiece, archivelog and controlfilecopy of a missing name fail the uncatalog', () => {
    expect(run("CHANGE BACKUPPIECE '/nonexistent/p.bkp' UNCATALOG;")).toMatch(/RMAN-03002: failure of uncatalog command at [^\n]*\nRMAN-20260: backup piece not found in the repository\nRMAN-06092: error while looking up backup piece$/);
    expect(run("CHANGE ARCHIVELOG '/nonexistent/a.arc' UNCATALOG;")).toMatch(/RMAN-20240: archived log not found in the repository\nRMAN-06046: archived log name: \/nonexistent\/a\.arc$/);
    expect(run("CHANGE CONTROLFILECOPY '/nonexistent/c.ctl' UNCATALOG;")).toMatch(/RMAN-20220: control file copy not found in the repository\nRMAN-06090: error while looking up control file copy: \/nonexistent\/c\.ctl$/);
  });
});

describe('syntax errors', () => {
  it.each([
    ['catalog;', 'archivelog, backuppiece, backup, controlfilecopy, datafilecopy, db_recovery_file_dest, device, preplugin, recovery, start', 8],
    ['catalog start;', 'with', 14],
    ['catalog start with;', 'double-quoted-string, single-quoted-string', 19],
  ])('%s', (line, expected, column) => {
    const out = run(line);
    expect(out).toContain(`RMAN-01009: syntax error: found ";": expecting one of: "${expected}"`);
    expect(out).toContain(`RMAN-01007: at line 1 column ${column} file: standard input`);
  });
});
