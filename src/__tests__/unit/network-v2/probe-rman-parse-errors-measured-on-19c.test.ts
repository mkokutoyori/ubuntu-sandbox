/**
 * Measured on RMAN 19.3.0.0.0 (container ora19; first captured on 23.26.4) (docker exec ora, rman target / < script):
 * - EXECUTE SCRIPT outside a RUN block is refused by the parser: RMAN-00558, RMAN-01009 `syntax error: found "execute": expecting one of: "advise, allocate, alter, ..."`
 *   (the list is the one captured on 19.3) and RMAN-01007 (the simulator answered RMAN-06002 as if the command had been understood);
 * - `--` is not a comment: a line that starts with it stops with RMAN-00558, RMAN-01006 `error signaled during parse` and RMAN-02001 `unrecognized punctuation
 *   symbol "-"` (the simulator said `found: unknown command: -- comment`), and after a command the command runs first, then the same stack is printed;
 * - `#` is the comment, and a statement after the failed one still runs.
 * - a stored script body that holds PRINT, EXIT, QUIT, CONNECT, REGISTER, UNREGISTER, IMPORT, SPOOL, LIST, RUN, DROP CATALOG or CREATE CATALOG stops at the parser
 *   with RMAN-01009 `found "list": expecting one of: "allocate, alter, ..."` (the list of the commands a script may hold) and RMAN-01007 at the LINE of the statement
 *   (comment lines count) and the COLUMN of the keyword; the lines that follow run on their own, so the closing brace is `found "}"` with the top-level list;
 *   SHOW, REPORT, RESYNC, SET, SQL, CHANGE, VALIDATE, STARTUP, EXECUTE, HOST, CATALOG, DELETE and CONFIGURE are accepted.
 * Discriminated with `git stash push -- src/terminal` on the three changes together: 11 of the 13 cases fall. WITNESSES that pass either way: the `#` comment, SHOW inside a script, and the
 * script created without a refused statement.
 * The top-level keyword list is the one captured on 19.3: it starts with `advise` and ends with `release`, without `rename`.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { buildRmanLab, type RmanLab } from '../../support/rmanLab';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';

let lab: RmanLab;

beforeEach(async () => {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  lab = await buildRmanLab();
  lab.sql(lab.prod, 'SELECT 1 FROM dual;');
  lab.sql(lab.dr, 'CREATE USER rman IDENTIFIED BY rman QUOTA UNLIMITED ON users;');
  lab.sql(lab.dr, 'GRANT RECOVERY_CATALOG_OWNER TO rman;');
  lab.sql(lab.dr, 'GRANT CONNECT, RESOURCE TO rman;');
  lab.rman(lab.prod, `CONNECT TARGET /;\nCONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;\nCREATE CATALOG;\nREGISTER DATABASE;`);
});

const rman = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', ...lines].join('\n'));

const withCatalog = (...lines: string[]): string => lab.rman(lab.prod, ['CONNECT TARGET /;', `CONNECT CATALOG rman/rman@${lab.drIp}:1521/ORCL;`, ...lines].join('\n'));

describe('RMAN parse errors measured on 23.26', () => {
  it('EXECUTE SCRIPT outside RUN is a syntax error with the expecting-one-of list', () => {
    const out = rman('EXECUTE SCRIPT a;');
    expect(out).toContain('RMAN-01009: syntax error: found "execute": expecting one of: "advise, allocate, alter, analyze,');
    expect(out).toContain('RMAN-01007: at line 1 column 1 file: standard input');
    expect(out).not.toContain('RMAN-06002');
  });

  it('a line that starts with -- stops with RMAN-01006 and RMAN-02001', () => {
    const out = rman('-- comment');
    expect(out).toContain('RMAN-00558: error encountered while parsing input commands');
    expect(out).toContain('RMAN-01006: error signaled during parse');
    expect(out).toContain('RMAN-02001: unrecognized punctuation symbol "-"');
    expect(out).not.toContain('unknown command');
  });

  it('a command followed by -- runs, then the punctuation stack follows', () => {
    const out = rman('SHOW MAXSETSIZE; -- x');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
    expect(out.indexOf('CONFIGURE MAXSETSIZE')).toBeLessThan(out.indexOf('RMAN-02001'));
  });

  it('EXECUTE SCRIPT written GLOBAL is refused the same way', () => {
    expect(rman('EXECUTE GLOBAL SCRIPT a;')).toContain('found "execute": expecting one of');
  });

  it('witness: # is the comment', () => {
    const out = rman('# nothing', 'SHOW MAXSETSIZE; # trailing');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
    expect(out).not.toContain('RMAN-02001');
  });

  it('witness: the command that follows a refused line still runs', () => {
    const out = rman('-- comment', 'SHOW MAXSETSIZE;');
    expect(out).toContain('RMAN-02001');
    expect(out).toContain('CONFIGURE MAXSETSIZE TO UNLIMITED; # default');
  });

  describe('stored script bodies', () => {
    it('LIST on one line is refused at its column', () => {
      const out = withCatalog('CREATE SCRIPT zz1 { LIST BACKUP SUMMARY; }');
      expect(out).toContain('RMAN-01009: syntax error: found "list": expecting one of: "advise, allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, comment, commit, configure, convert, copy, create, crosscheck,');
      expect(out).toContain('startup, switch, "');
      expect(out).toContain('RMAN-01007: at line 1 column 21 file: standard input');
    });

    it('the column follows the length of the script name', () => {
      expect(withCatalog('CREATE SCRIPT zz10 { PRINT SCRIPT a; }')).toContain('found "print"');
      expect(withCatalog('CREATE SCRIPT zz10 { PRINT SCRIPT a; }')).toContain('at line 1 column 22 file');
    });

    it('DROP CATALOG is named as two words', () => {
      expect(withCatalog('CREATE SCRIPT zz1 { DROP CATALOG; }')).toContain('found "drop catalog"');
    });

    it('a multi-line body is refused at the line and column of the statement, comment lines counted', () => {
      const out = withCatalog('CREATE SCRIPT mmx2 {', '  SHOW ALL;', '  # c', '  PRINT SCRIPT x;', '}');
      expect(out).toContain('found "print"');
      expect(out).toContain('RMAN-01007: at line 4 column 3 file: standard input');
    });

    it('the closing brace after a refused body is a syntax error of its own with the top-level list', () => {
      const out = withCatalog('CREATE SCRIPT mmx1 {', '  LIST BACKUP;', '}');
      expect(out).toContain('RMAN-01009: syntax error: found "}": expecting one of: "advise, allocate, alter, analyze, associate statistics, audit, backup, begin, @, call, catalog, change, comment, commit, configure, connect,');
      expect(out.split('RMAN-01007: at line 1 column 1 file: standard input').length).toBe(2);
    });

    it('the refused script is not stored', () => {
      expect(withCatalog('CREATE SCRIPT zz1 { LIST BACKUP; }', 'PRINT SCRIPT zz1;')).toContain('RMAN-20400: stored script not found');
    });

    it('witness: SHOW, REPORT and SET are accepted in a script body', () => {
      const out = withCatalog('CREATE SCRIPT ok1 { SHOW ALL; REPORT SCHEMA; SET ECHO ON; }');
      expect(out).toContain('created script ok1');
      expect(out).not.toContain('RMAN-01009');
    });
  });
});
