/**
 * The `rman` command line and a session without target measured on RMAN 23.26.4 (container ora).
 * A bad argument prints the usage table (`Argument Value Description` ... `Quotes are not required ...`) then RMAN-00552 `syntax error in command line arguments`, the found/expecting lines and
 * `at line 2 column 1 file: command line arguments` for an unknown word, `at line 0 column 0` for an option missing its value (`target`, `log`, `cmdfile=`, `send`, `timeout`, `using`), column 10 for `timeout=abc`;
 * `cmdfile=<missing>` and `@<missing>` print the usage then RMAN-00556, `script=x` without `catalog` RMAN-00701; every one exits 1. `checksyntax` echoes the file then `The cmdfile has no syntax errors` and runs
 * nothing; `nocatalog` prints `using target database control file instead of recovery catalog` right after the connected line and not again at the first command.
 * Without a target (`rman` + commands on stdin) a statement is RMAN-03002 `failure of <command> command at <time>` + RMAN-06171 `not connected to target database`: <command> is the first word (`change ... unavailable`
 * says `unavailable`, `alter database` says `sql statement`, a RUN block names its first statement), backup/restore/recover/validate first print `Starting <command> at <date>`, crosscheck adds RMAN-12010.
 * The echo of a CONNECT statement masks the connect string (`RMAN> connect target *`).
 * The simulator printed the bare messages without usage, `cmdfile=...: No such file or directory`, ran checksyntax like a normal file, and answered every unconnected statement with `RMAN-03002: target database is
 * not connected`. Not built (TODO.md): msgno, trace, the `RMAN> 2> ` printed on the terminal when log= is used, `rman target / debug`, the notice RMAN prints after a CONNECT statement (22 probes feed their transcripts
 * through a CONNECT line that real RMAN does not see).
 * Discriminated with git stash on src/terminal and src/network: 21 of the 23 cases fall; the two witnesses (a valid cmdfile with options still runs, a heredoc body given as an argument is not an option) pass either way.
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
  lab.sh(lab.prod, "cd /tmp && printf 'show retention policy;\\n' > ok.rman");
});

const rman = (args: string): string => lab.sh(lab.prod, `cd /tmp && rman ${args} < /dev/null`);
const USAGE_HEAD = 'Argument     Value          Description\n-----------------------------------------------------------------------------\ntarget       quoted-string  connect-string for target database';
const USAGE_TAIL = 'Quotes are not required unless the string contains embedded white-space.\n\nRMAN-00571';
const IDENTIFIER_LIST = 'append, auxiliary, catalog, checksyntax, cmdfile, delete, log, maintenance, msgno, nocatalog, noecho, pipe, script, send, target, timeout, using, @, ;';

describe('rman command line', () => {
  it('refuses an unknown word with the usage table and the keywords it offers', () => {
    const out = rman('target / foo');
    expect(out).toContain(USAGE_HEAD);
    expect(out).toContain(USAGE_TAIL);
    expect(out).toContain('RMAN-00552: syntax error in command line arguments');
    expect(out).toContain(`RMAN-01009: syntax error: found "identifier": expecting one of: "${IDENTIFIER_LIST}"`);
    expect(out).toContain('RMAN-01008: the bad identifier was: foo\nRMAN-01007: at line 2 column 1 file: command line arguments');
  });

  it.each([
    ['target', 'double-quoted-string, identifier, single-quoted-string, '],
    ['target / log=', 'double-quoted-string, identifier, single-quoted-string'],
    ['target / cmdfile', 'double-quoted-string, identifier, single-quoted-string, '],
    ['target / send', 'double-quoted-string, single-quoted-string, '],
    ['target / timeout', 'integer, '],
    ['target / using', 'double-quoted-string, identifier, integer, single-quoted-string'],
  ])('rman %s lacks its value', (args, list) => {
    const out = rman(args);
    expect(out).toContain(USAGE_HEAD);
    expect(out).toContain(`RMAN-01009: syntax error: found "end-of-file": expecting one of: "${list}"\nRMAN-01007: at line 0 column 0 file: command line arguments`);
  });

  it('refuses a timeout that is not a number at column 10', () => {
    expect(rman('target / timeout=abc')).toContain('found "identifier": expecting one of: "integer"\nRMAN-01008: the bad identifier was: abc\nRMAN-01007: at line 0 column 10 file: command line arguments');
  });

  it('prints the usage table before RMAN-00556 for a missing cmdfile, before RMAN-00701 for script without catalog', () => {
    expect(rman('target / cmdfile=nosuch.rman')).toMatch(/Quotes are not required[^\n]*\n\nRMAN-00571[^]*RMAN-00556: could not open CMDFILE "nosuch.rman"/);
    expect(rman('target / @nosuch.rman')).toContain('RMAN-00556: could not open CMDFILE "nosuch.rman"');
    expect(rman('target / script=x')).toContain('RMAN-00701: SCRIPT requires that CATALOG be specified on the command line');
  });

  it('checks the syntax of a file without running it', () => {
    const out = rman('target / checksyntax cmdfile=ok.rman');
    expect(out).toContain('RMAN> show retention policy;\n2> \nThe cmdfile has no syntax errors\n');
    expect(out).not.toContain('CONFIGURE RETENTION POLICY');
  });

  it('announces the control file as repository right after the connected line with nocatalog, once', () => {
    const out = rman('target / nocatalog cmdfile=ok.rman');
    expect(out).toMatch(/connected to target database: \w+ \(DBID=\d+\)\nusing target database control file instead of recovery catalog\n\nRMAN> show retention policy;/);
    expect(out.match(/using target database control file instead of recovery catalog/g)).toHaveLength(1);
  });

  it('runs a valid cmdfile and accepts options with values (witness)', () => {
    const out = rman('target / cmdfile=ok.rman log=l.log append');
    expect(out).not.toContain('RMAN-00552');
    expect(lab.sh(lab.prod, 'cat /tmp/l.log')).toContain('CONFIGURE RETENTION POLICY TO REDUNDANCY 1;');
  });
});

describe('a session without target', () => {
  const noTarget = (statements: string[]): string => {
    lab.sh(lab.prod, `cd /tmp && printf '${statements.join('\\n').replace(/'/g, "'\\''")}\\n' > n.rman`);
    return lab.sh(lab.prod, 'cd /tmp && rman < n.rman');
  };

  it.each([
    ['show all;', 'show'], ['list backup;', 'list'], ['report schema;', 'report'], ['delete obsolete;', 'delete'],
    ['configure retention policy to redundancy 1;', 'configure'], ['sql \'select 1 from dual\';', 'sql'],
    ['alter database open;', 'sql statement'], ['change backupset 1 unavailable;', 'unavailable'],
  ])('%s is failure of %s command and RMAN-06171', (statement, command) => {
    expect(noTarget([statement])).toMatch(new RegExp(`RMAN-03002: failure of ${command} command at [^\\n]+\\nRMAN-06171: not connected to target database`));
  });

  it('announces backup, restore, recover and validate before the failure, and crosscheck adds RMAN-12010', () => {
    const out = noTarget(['backup database;', 'restore database;', 'recover database;', 'validate database;', 'crosscheck backup;', 'run { backup database; }']);
    for (const verb of ['backup', 'restore', 'recover', 'validate']) expect(out).toMatch(new RegExp(`Starting ${verb} at \\d\\d-[A-Z]{3}-\\d\\d\\n[^]*?RMAN-03002: failure of ${verb} command`));
    expect(out).toMatch(/RMAN-03002: failure of crosscheck command at [^\n]+\nRMAN-12010: automatic channel allocation initialization failed\nRMAN-06171/);
    expect(out.match(/Starting backup at/g)).toHaveLength(2);
  });

  it('masks the connect string in the echo', () => {
    expect(noTarget(['set echo on;', 'connect target /;'])).toContain('RMAN> connect target *\nconnected to target database');
  });

  it('still reads a heredoc body given as an argument (witness)', () => {
    expect(lab.sh(lab.prod, "rman target / <<'EOF'\nshow retention policy;\nEOF")).not.toContain('RMAN-00552');
  });
});
