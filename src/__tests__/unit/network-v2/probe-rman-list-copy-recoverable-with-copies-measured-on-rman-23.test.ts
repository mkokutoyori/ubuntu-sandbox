/**
 * LIST [RECOVERABLE] COPY ... RECOVERABLE with datafile copies PRESENT, measured on RMAN 23.26.4 (container ora_scratch, ARCHIVELOG, one BACKUP AS COPY of datafile 7, 9 forms): the output is
 * the one of LIST COPY without the `no datafile copy` notice: `specification does not match any control file copy in the repository`, the `List of Datafile Copies` table and the
 * `List of Archived Log Copies` section; `of datafile n` / `of tablespace t` / `of database` print the copy table alone, with no copy they print nothing at all; `of controlfile` prints the
 * control file notice; `recoverable tag 't'` prints the control file notice then the copies of that tag and no archived log section. The simulator answered `unknown command` as soon as one
 * copy existed. `of controlfile` with a control file copy present answers like the plain form (measured on a BACKUP AS COPY CURRENT CONTROLFILE). `list expired copy recoverable` lists the AVAILABLE copy too (RECOVERABLE overrides EXPIRED in the real tool, measured with a datafile copy of datafile 7): the control file notice, the archived log notice, then the datafile copy table; `of datafile n` prints the table alone.
 * Discriminated with git stash on src/terminal: 7 of the 8 cases fall (`unknown command`); the case with no copy passes either way (witness).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let run: (line: string) => string;
const NOTICE = 'specification does not match any control file copy in the repository';

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  for (const statement of ['SHUTDOWN IMMEDIATE', 'STARTUP MOUNT', 'ALTER DATABASE ARCHIVELOG;', 'ALTER DATABASE OPEN;', 'ALTER SYSTEM SWITCH LOGFILE;', 'ALTER SYSTEM SWITCH LOGFILE;']) lab.sql(lab.prod, statement);
  run = line => lab.rman(lab.prod, `CONNECT TARGET /;\n${line}`);
});

describe('LIST COPY RECOVERABLE with a datafile copy', () => {
  it('prints the control file notice, the copy table and the archived log copies', () => {
    run("BACKUP AS COPY DATAFILE 4 TAG LR1;");
    const out = run('LIST COPY RECOVERABLE;');
    const at = ['specification does not match any control file copy', 'List of Datafile Copies', 'Tag: LR1', 'List of Archived Log Copies for database with db_unique_name ORCL'].map(text => out.indexOf(text));
    expect(at.every(position => position >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(out).not.toContain('specification does not match any datafile copy');
  });

  it('LIST RECOVERABLE COPY is the same listing', () => {
    run("BACKUP AS COPY DATAFILE 4 TAG LR1;");
    const listing = (out: string): string => out.slice(out.indexOf(NOTICE));
    const reversed = listing(run('LIST RECOVERABLE COPY;'));
    expect(reversed).toContain('List of Datafile Copies');
    expect(reversed).toBe(listing(run('LIST COPY RECOVERABLE;')));
  });

  it('of datafile and of tablespace print the copy table alone', () => {
    run("BACKUP AS COPY DATAFILE 4 TAG LR1;");
    for (const scope of ['DATAFILE 4', 'TABLESPACE USERS']) {
      const out = run(`LIST COPY OF ${scope} RECOVERABLE;`);
      expect(out, scope).toContain('List of Datafile Copies');
      expect(out, scope).toContain('Tag: LR1');
      expect(out, scope).not.toContain('List of Archived Log Copies');
    }
  });

  it('of controlfile prints the control file notice', () => {
    run("BACKUP AS COPY DATAFILE 4 TAG LR1;");
    expect(run('LIST COPY OF CONTROLFILE RECOVERABLE;')).toContain(NOTICE);
  });

  it('of controlfile with a control file copy lists it like the plain form', () => {
    run('BACKUP AS COPY CURRENT CONTROLFILE TAG CC;');
    const body = (out: string): string => out.slice(out.indexOf('List of Control File Copies'));
    const recoverable = body(run('LIST COPY OF CONTROLFILE RECOVERABLE;'));
    expect(recoverable).toContain('Tag: CC');
    expect(recoverable).toBe(body(run('LIST COPY OF CONTROLFILE;')));
  });

  it('EXPIRED together with RECOVERABLE lists the available copy, after the two notices', () => {
    run('BACKUP AS COPY DATAFILE 4 TAG LR1;');
    const out = run('LIST EXPIRED COPY RECOVERABLE;');
    const at = [NOTICE, 'specification does not match any archived log in the repository', 'List of Datafile Copies', 'Tag: LR1'].map(text => out.indexOf(text));
    expect(at.every(position => position >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(run('LIST EXPIRED COPY OF DATAFILE 4 RECOVERABLE;')).toContain('Tag: LR1');
    expect(run('LIST EXPIRED COPY;')).not.toContain('Tag: LR1');
  });

  it('with a tag it prints the notice, the copies of the tag and no archived log section', () => {
    run("BACKUP AS COPY DATAFILE 4 TAG LR1;");
    const out = run("LIST COPY RECOVERABLE TAG 'LR1';");
    expect(out).toMatch(new RegExp(`${NOTICE}\\nList of Datafile Copies`));
    expect(out).toContain('Tag: LR1');
    expect(out).not.toContain('List of Archived Log Copies');
  });

  it('witness: with no copy at all, of datafile prints nothing', () => {
    const out = run('LIST COPY OF DATAFILE 4 RECOVERABLE;');
    expect(out).not.toContain('List of Datafile Copies');
    expect(out).not.toContain('RMAN-');
  });
});
