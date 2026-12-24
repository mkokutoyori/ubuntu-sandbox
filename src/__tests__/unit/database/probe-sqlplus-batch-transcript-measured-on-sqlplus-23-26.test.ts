/**
 * SQL*Plus reading its commands from standard input (`printf '…' | sqlplus …`), measured on 11 December 2026 against the real
 * client (SQL*Plus 23.26.4.0.0, gvenzl/oracle-free, `docker exec` without a tty, so standard input is a pipe). The STRUCTURE comes
 * from those captures; the TEXTS are the 19c texts the simulator announces (banner, greeting and ORA- wording from the 19c captures
 * of probe-sqlplus-login-banner-measured-on-the-19c-reference). The 23ai-only `Help: https://docs.oracle.com/error-help/…` line
 * after each message is not reproduced (absent from every 19c capture). SP2-0306 and its CONNECT usage, SP2-0546 and SP2-0751 come
 * from the 23.26 captures: the 19c image was no longer reachable, and their usage lists only privileges that exist since 12.2.
 *
 * What the real client writes, line by line:
 * - the banner and the logon greeting, then for each line read a prompt WITHOUT a newline (the input is not echoed), then what the
 *   line printed: `SQL> ` before a command, `  2  ` inside a statement, nothing in -S;
 * - a substitution variable or ACCEPT is a prompt of its own (`Enter value for x: `, the PROMPT text): the value is read on the
 *   next line and the next output follows on the same line; SPOOL records the prompt followed by the value;
 * - at end of input: an unterminated buffer is dropped, the session commits and says `Disconnected from …`; at a substitution
 *   prompt it first prints a blank line and SP2-0546; at an ACCEPT prompt it ends at once;
 * - a refused logon re-reads a user name from standard input (`Enter user-name: `): a line holding blanks, or `/nolog`, answers
 *   SP2-0306 and the CONNECT usage and counts as an attempt; -L answers SP2-0751 and exits 1;
 * - a hidden read (password, ACCEPT HIDE) does not read the pipe once SQL*Plus has read a line: it prints its prompt and a newline
 *   and gets an empty value; the one read BEFORE any line (`sqlplus system`) receives the rest of the pipe at once;
 * - CONNECT without a password asks for it, CONNECT alone asks for the user name, CONNECT with blanks answers SP2-0306.
 *
 * The simulator printed none of the banner, prompts or farewell in batch, a fake `SQL*Plus: Release 19.0.0.0.0 - Production`
 * banner when no statement was piped, `Enter value for x: ` followed by a newline, and stopped at a refused logon.
 *
 * The strings below are what `executeCommand` returns: the bytes of the pipe less their final newline.
 *
 * Discriminated with `git stash`: 32 of 39 cases fail before the change. Pass either way, WITNESSES: the -S transcripts of a query,
 * of SHOW USER and of `exit 3` (the statements always ran, only the transcript around them was missing), the -S SP2-0640 of
 * /nolog, the commit at end of input, and the interactive `select &x` value step (the output lines were already right). Also
 * passes either way: ACCEPT in -S, which the former model (the PROMPT text glued to the next output line) rendered right only
 * there, where no command prompt comes between the two.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

const PRODUCT = 'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production';
const HEADER = '\nSQL*Plus: Release 19.0.0.0.0 - Production on Thu Dec 10 11:50:29 2026\nVersion 19.3.0.0.0\n\nCopyright (c) 1982, 2019, Oracle.  All rights reserved.\n\n';
const SYSDBA = `${HEADER}\nConnected to:\n${PRODUCT}\nVersion 19.3.0.0.0\n\n`;
const FAREWELL = `Disconnected from ${PRODUCT}\nVersion 19.3.0.0.0`;
const DENIED = 'ERROR:\nORA-01017: invalid username/password; logon denied\n\n\n';
const USAGE = 'SP2-0306: Invalid option.\n'
  + 'Usage: CONN[ECT] [{logon|/|proxy} [AS {SYSDBA|SYSOPER|SYSASM|SYSBACKUP|SYSDG|SYSKM|SYSRAC}] [edition=value]]\n'
  + 'where <logon> ::= <username>[/<password>][@<connect_identifier>]\n'
  + '      <proxy> ::= <proxyuser>[<username>][/<password>][@<connect_identifier>]';
const ONE = '\n         1\n----------\n         1\n\n';

let server: LinuxServer;

beforeEach(() => {
  resetAllOracleInstances();
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-10T11:50:29Z') });
  server = new LinuxServer('linux-server', 'DB');
  server.getSystemClock().set(Date.parse('2026-12-10T11:50:29Z'));
});

afterEach(() => {
  vi.useRealTimers();
});

const run = async (command: string): Promise<string> => String(await server.executeCommand(command));
const status = async (command: string): Promise<string> => (await run(`${command}; echo "[$?]"`)).split('\n').pop()!;

describe('the transcript around the statements', () => {
  it('a query: banner, greeting, a prompt before each line read, the farewell at end of input', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus / as sysdba")).toBe(`${SYSDBA}SQL> ${ONE}SQL> ${FAREWELL}`);
  });

  it('a statement over several lines prints the continuation prompts on one line', async () => {
    expect(await run("printf 'select 1\\nfrom dual\\n/\\n' | sqlplus / as sysdba")).toBe(`${SYSDBA}SQL>   2    3  ${ONE}SQL> ${FAREWELL}`);
  });

  it('an unterminated statement is dropped at end of input', async () => {
    expect(await run("printf 'select 1\\nfrom dual\\n' | sqlplus / as sysdba")).toBe(`${SYSDBA}SQL>   2    3  ${FAREWELL}`);
  });

  it('an error follows its prompt', async () => {
    expect(await run("printf 'select x from dual;\\n' | sqlplus / as sysdba"))
      .toBe(`${SYSDBA}SQL> select x from dual\n       *\nERROR at line 1:\nORA-00904: "X": invalid identifier\n\n\nSQL> ${FAREWELL}`);
  });

  it('an empty standard input prints one prompt and the farewell', async () => {
    expect(await run('sqlplus / as sysdba < /dev/null')).toBe(`${SYSDBA}SQL> ${FAREWELL}`);
  });

  it('a blank line re-prompts, and ends a statement', async () => {
    expect(await run("printf '\\nprompt hi\\n\\nselect 1\\n\\nfrom dual;\\n' | sqlplus / as sysdba"))
      .toBe(`${SYSDBA}SQL> SQL> hi\nSQL> SQL>   2  SQL> SP2-0042: unknown command "from dual" - rest of line ignored.\nSQL> ${FAREWELL}`);
  });

  it('a PL/SQL block', async () => {
    expect(await run("printf 'begin\\nnull;\\nend;\\n/\\n' | sqlplus / as sysdba"))
      .toBe(`${SYSDBA}SQL>   2    3    4  \nPL/SQL procedure successfully completed.\n\nSQL> ${FAREWELL}`);
  });

  it('SHOW USER shares its line with the prompt', async () => {
    expect(await run("printf 'show user\\n' | sqlplus / as sysdba")).toBe(`${SYSDBA}SQL> USER is "SYS"\nSQL> ${FAREWELL}`);
  });

  it('EXIT n prints the farewell and gives n', async () => {
    expect(await run("printf 'select 1 from dual;\\nexit 4\\n' | sqlplus / as sysdba")).toBe(`${SYSDBA}SQL> ${ONE}SQL> ${FAREWELL}`);
    expect(await status("printf 'select 1 from dual;\\nexit 4\\n' | sqlplus / as sysdba")).toBe('[4]');
  });

  it('/nolog: the banner, then CONNECT answers on the prompt line', async () => {
    expect(await run("printf 'connect / as sysdba\\nshow user\\n' | sqlplus /nolog")).toBe(`${HEADER}SQL> Connected.\nSQL> USER is "SYS"\nSQL> ${FAREWELL}`);
  });

  it('WITNESS: -S prints the query alone', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus -S / as sysdba")).toBe(ONE.slice(0, -1));
  });

  it('WITNESS: -S prints SHOW USER alone', async () => {
    expect(await run("printf 'show user\\n' | sqlplus -S / as sysdba")).toBe('USER is "SYS"');
  });

  it('WITNESS: -S exit 3 gives 3', async () => {
    expect(await status("printf 'select 1 from dual;\\nexit 3\\n' | sqlplus -S / as sysdba")).toBe('[3]');
  });

  it('WITNESS: -S /nolog answers SP2-0640', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus -S /nolog")).toBe('SP2-0640: Not connected');
  });

  it('WITNESS: end of input commits', async () => {
    await run("printf 'create table t43 (n number);\\ninsert into t43 values (1);\\n' | sqlplus -S / as sysdba");
    expect(await run("printf 'select count(*) from t43;\\n' | sqlplus -S / as sysdba")).toBe('\n  COUNT(*)\n----------\n         1\n');
  });
});

describe('substitution variables and ACCEPT are prompts of their own', () => {
  it('the value is read on the next line and the old/new lines follow on the prompt line', async () => {
    expect(await run("printf 'select &x from dual;\\n7\\n' | sqlplus / as sysdba"))
      .toBe(`${SYSDBA}SQL> Enter value for x: old   1: select &x from dual\nnew   1: select 7 from dual\n\n         7\n----------\n         7\n\nSQL> ${FAREWELL}`);
  });

  it('two variables, two prompts on one line', async () => {
    expect(await run("printf 'select &a + &b from dual;\\n1\\n2\\n' | sqlplus -S / as sysdba"))
      .toBe('Enter value for a: Enter value for b: old   1: select &a + &b from dual\nnew   1: select 1 + 2 from dual\n\n       1+2\n----------\n         3\n');
  });

  it('-S still prints the substitution prompt', async () => {
    expect(await run("printf 'select &x from dual;\\n7\\n' | sqlplus -S / as sysdba"))
      .toBe('Enter value for x: old   1: select &x from dual\nnew   1: select 7 from dual\n\n         7\n----------\n         7\n');
  });

  it('end of input at a substitution prompt: a blank line, SP2-0546, a prompt, the farewell', async () => {
    expect(await run("printf 'select &x from dual;\\n' | sqlplus / as sysdba"))
      .toBe(`${SYSDBA}SQL> Enter value for x: \nSP2-0546: User requested Interrupt or EOF detected.\nSQL> ${FAREWELL}`);
  });

  it('ACCEPT: its prompt, then the next command prompt', async () => {
    expect(await run('printf \'accept v prompt "Value: "\\n9\\nprompt [&v]\\n\' | sqlplus / as sysdba'))
      .toBe(`${SYSDBA}SQL> Value: SQL> [9]\nSQL> ${FAREWELL}`);
  });

  it('ACCEPT in -S', async () => {
    expect(await run('printf \'accept v prompt "Value: "\\n9\\nprompt [&v]\\n\' | sqlplus -S / as sysdba')).toBe('Value: [9]');
  });

  it('end of input at an ACCEPT prompt ends at once', async () => {
    expect(await run('printf \'accept v prompt "Value: "\\n\' | sqlplus / as sysdba')).toBe(`${SYSDBA}SQL> Value: ${FAREWELL}`);
  });

  it('ACCEPT HIDE does not read the pipe: an empty value, the next line is a command', async () => {
    expect(await run('printf \'accept v prompt "Value: " hide\\n9\\nprompt [&v]\\n\' | sqlplus -S / as sysdba'))
      .toBe('Value: \nSP2-0223: No lines in SQL buffer.\n[]');
  });

  it('SPOOL records the prompt followed by the value, in -S too', async () => {
    await run('printf \'spool /tmp/s43.lst\\nselect &x from dual;\\n7\\naccept v prompt "Value: "\\n9\\nprompt [&v]\\nspool off\\n\' | sqlplus -S / as sysdba');
    const spooled = await run('cat /tmp/s43.lst');
    expect(spooled).toMatch(/^Enter value for x: 7\nold {3}1: select &x from dual\n/);
    expect(spooled).toContain('\nValue: 9\n[9]');
  });
});

describe('a refused logon reads a user name from standard input', () => {
  it('the next line is a user name; one with blanks answers SP2-0306 and the usage', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus system/wrong@localhost/ORCLPDB1"))
      .toBe(`${HEADER}${DENIED}Enter user-name: ${USAGE}\nEnter user-name: `);
  });

  it('-S prints neither the banner nor the user-name prompts', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus -S system/wrong@localhost/ORCLPDB1")).toBe(`${DENIED}${USAGE}`);
  });

  it('-L gives up at once: SP2-0751, status 1', async () => {
    expect(await run("printf 'select 1 from dual;\\n' | sqlplus -L system/wrong@localhost/ORCLPDB1")).toBe(`${HEADER}${DENIED}SP2-0751: Unable to connect to Oracle.  Exiting SQL*Plus`);
    expect(await status("printf 'select 1 from dual;\\n' | sqlplus -L system/wrong@localhost/ORCLPDB1")).toBe('[1]');
  });

  it('/nolog typed as a user name is not a logon', async () => {
    expect(await run("printf '/nolog\\nshow user\\n' | sqlplus")).toBe(`${HEADER}Enter user-name: ${USAGE}\nEnter user-name: ${USAGE}\nEnter user-name: `);
  });

  it('three refusals: SP2-0157, status 1', async () => {
    expect(await status("printf 'a b\\nc d\\n' | sqlplus system/wrong@localhost/ORCLPDB1")).toBe('[1]');
    expect(await run("printf 'a b\\nc d\\n' | sqlplus system/wrong@localhost/ORCLPDB1"))
      .toBe(`${HEADER}${DENIED}Enter user-name: ${USAGE}\nEnter user-name: ${USAGE}\nSP2-0157: unable to CONNECT to ORACLE after 3 attempts, exiting SQL*Plus`);
  });

  it('a user name read from the pipe logs on', async () => {
    const out = await run("printf 'system/oracle@localhost/ORCLPDB1\\nshow user\\n' | sqlplus");
    expect(out.startsWith(`${HEADER}Enter user-name: `)).toBe(true);
    expect(out).toContain(`Connected to:\n${PRODUCT}\nVersion 19.3.0.0.0\n\nSQL> USER is "SYSTEM"\nSQL> ${FAREWELL}`);
  });

  it('no logon and no input: the user-name prompt, then the end', async () => {
    expect(await run('sqlplus < /dev/null')).toBe(`${HEADER}Enter user-name: `);
  });

  it('a password asked before any line is read receives the rest of the pipe', async () => {
    expect(await run("printf 'oracle\\nselect 1 from dual;\\n' | sqlplus system")).toBe(`${HEADER}Enter password: \n${USAGE}\nEnter user-name: `);
  });
});

describe('CONNECT asks for what it lacks', () => {
  it('without a password: a hidden read, empty from a pipe, ORA-01005; the next line is a command', async () => {
    expect(await run("printf 'connect system\\noracle\\nshow user\\n' | sqlplus /nolog"))
      .toBe(`${HEADER}SQL> Enter password: \nERROR:\nORA-01005: null password given; logon denied\n\n\nSQL> SP2-0042: unknown command "oracle" - rest of line ignored.\nSQL> USER is ""\nSQL> `);
  });

  it('alone: the user name is read from the next line', async () => {
    expect(await run("printf 'connect\\nsystem/oracle\\nshow user\\n' | sqlplus /nolog"))
      .toBe(`${HEADER}SQL> Enter user-name: Connected.\nSQL> USER is "SYSTEM"\nSQL> ${FAREWELL}`);
  });

  it('with blanks: SP2-0306 and the usage', async () => {
    expect(await run("printf 'connect a b\\nshow user\\n' | sqlplus -S /nolog")).toBe(`${USAGE}\nUSER is ""`);
  });
});

describe('the interactive client shows the same prompts', () => {
  const open = (): IShell => ShellFactory.create('sqlplus', { device: server, user: 'oracle', launchLine: 'sqlplus / as sysdba' } as never);

  it('a substitution variable becomes the prompt, not an output line', async () => {
    const shell = open();
    expect([...(await shell.processLine('select &x from dual;')).output]).toEqual([]);
    expect(shell.getPrompt()).toBe('Enter value for x: ');
  });

  it('WITNESS: the value runs the statement', async () => {
    const shell = open();
    await shell.processLine('select &x from dual;');
    expect([...(await shell.processLine('7')).output]).toEqual(['old   1: select &x from dual', 'new   1: select 7 from dual', '', '         7', '----------', '         7', '']);
  });

  it('ACCEPT … HIDE asks for a hidden value', async () => {
    const shell = open();
    expect((await shell.processLine('accept w prompt "Secret: " hide')).pendingInput).toEqual({ kind: 'password', promptText: 'Secret: ' });
    await shell.handleInput!('s3');
    expect([...(await shell.processLine('prompt [&w]')).output]).toEqual(['[s3]']);
  });

  it('CONNECT without a password asks for it', async () => {
    const shell = open();
    expect((await shell.processLine('connect system')).pendingInput).toEqual({ kind: 'password', promptText: 'Enter password: ' });
    expect([...(await shell.handleInput!('oracle')).output]).toEqual(['Connected.']);
    expect([...(await shell.processLine('show user')).output]).toEqual(['USER is "SYSTEM"']);
  });
});
