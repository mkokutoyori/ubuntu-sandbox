/**
 * SQL*Plus site and user profiles, restricted mode, -H / -V and comment lines, measured on 11 December 2026 against Oracle
 * Database 19c 19.3 (doctorkirk/oracle-19c, SQL*Plus 19.3.0.0.0, `sqlplus -s / as sysdba` with the commands on standard
 * input); the 19c SQL*Plus User's Guide ("Configuring SQL*Plus", 2.2) gives the same rules. Real transcripts have their tabs
 * expanded to spaces (the real client starts with SET TAB ON, the simulator with OFF).
 *
 * What the real client does: after every successful connection (the command line, CONNECT, and also /NOLOG) it runs
 * $ORACLE_HOME/sqlplus/admin/glogin.sql, then the first login.sql found in the colon-separated directories of ORACLE_PATH
 * (neither their subdirectories, nor the current directory, nor SQLPATH); a failed CONNECT runs neither; their output comes
 * after the "Connected to:" banner and an error in them is printed and skipped. -R 1 refuses HOST, ! and EDIT, -R 2 also
 * SAVE, SPOOL and STORE, -R 3 also GET, @, @@ and START and skips login.sql (glogin.sql still runs, restricted), with
 * SP2-0738 naming the full command; the start script of the command line still runs under -R 3. A level other than 1, 2, 3,
 * like -H, -h and -help, prints the usage and exits 0; -V prints the release and version between blank lines. A line
 * starting with --, REM, REMA, REMAR or REMARK, or a /* ... *\/ comment on one or several lines, is ignored without touching
 * the buffer (REMARKS is SP2-0734), text after the closing *\/ runs, and a -- line inside a statement stays in the buffer.
 *
 * Two client details the cases cross on the way: SP2-0158 quotes the SET option as it was typed ("foo"), and GET loads the
 * file as it is, a final ";" included (both 19.3 and 23.26 list "  1* select 7 from dual;"; running that buffer with "/" is
 * ORA-00933 on a 19c server and a result on 23.26, and the simulator's SQL follows its 23.26 reference).
 *
 * The simulator had no glogin.sql, ran no profile, took the level of -R as the connect string, knew neither -H nor -R,
 * printed -V without its blank lines, answered SP2-0042 / SP2-0734 to every comment line, upper-cased the option of
 * SP2-0158 and dropped the ";" GET read.
 *
 * Discriminated with `git stash`: 15 of 19 cases fail before the change. Pass either way: the WITNESS (a plain connection
 * prints nothing); the two cases where no profile may run (the current directory; SQLPATH and a subdirectory of ORACLE_PATH),
 * which held before only because nothing ran at all; and the start script under -R 3, which ran before because -R was
 * ignored altogether.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { ShellFactory } from '@/shell/ShellFactory';
import { reinstallDefaultShells } from '@/shell/registerDefaults';
import type { IShell } from '@/shell/IShell';

reinstallDefaultShells();

const ORACLE_HOME = '/u01/app/oracle/product/19c/dbhome_1';
const REAL_USAGE = readFileSync(join(__dirname, 'fixtures', 'sqlplus-19.3-usage.txt'), 'utf8');
const REAL_GLOGIN = [
  '--', '-- Copyright (c) 1988, 2005, Oracle.  All Rights Reserved.', '--', '-- NAME', '--   glogin.sql', '--', '-- DESCRIPTION',
  '--   SQL*Plus global login "site profile" file', '--',
  '--   Add any SQL*Plus commands here that are to be executed when a', '--   user starts SQL*Plus, or uses the SQL*Plus CONNECT command.',
  '--', '-- USAGE', '--   This script is automatically run', '--', '',
].join('\n');

let server: LinuxServer;

beforeEach(() => {
  EquipmentRegistry.getInstance().clear(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances(); Logger.reset();
  server = new LinuxServer('linux-server', 'DB');
});

const run = async (command: string): Promise<string> => String(await server.executeCommand(command)).replace(/\s+$/, '');

const lab = async (): Promise<void> => {
  await run('echo exit | sqlplus -s / as sysdba');
  await run('mkdir -p /tmp/lp/cwd /tmp/lp/op /tmp/lp/sp /tmp/lp/op2/sub /tmp/lp/op3 /tmp/lp/scr');
  server.writeTextFile('/tmp/lp/cwd/login.sql', 'prompt FROM_CWD\n');
  server.writeTextFile('/tmp/lp/op/login.sql', 'prompt FROM_ORACLE_PATH\n');
  server.writeTextFile('/tmp/lp/sp/login.sql', 'prompt FROM_SQLPATH\n');
  server.writeTextFile('/tmp/lp/op2/sub/login.sql', 'prompt FROM_SUBDIR\n');
  server.writeTextFile('/tmp/lp/op3/login.sql', 'set foo\nselect 1 x from dual;\nprompt AFTER\n');
  server.writeTextFile('/tmp/lp/op/myscr.sql', 'prompt FROM_SCRIPT\n');
};

const withGloginPrompt = async (): Promise<void> => {
  await run(`echo 'prompt FROM_GLOGIN' >> ${ORACLE_HOME}/sqlplus/admin/glogin.sql`);
};

describe('glogin.sql and login.sql as SQL*Plus 19.3 runs them', () => {
  it('WITNESS: a plain connection with no ORACLE_PATH prints nothing', async () => {
    await lab();
    expect(await run('cd /tmp; echo exit | sqlplus -s / as sysdba')).toBe('');
  });

  it('the site profile is the real default glogin.sql', async () => {
    await lab();
    expect(`${await run(`cat ${ORACLE_HOME}/sqlplus/admin/glogin.sql`)}\n`).toBe(REAL_GLOGIN);
  });

  it('login.sql in the current directory is not run', async () => {
    await lab();
    expect(await run('cd /tmp/lp/cwd; unset ORACLE_PATH SQLPATH; echo exit | sqlplus -s / as sysdba')).toBe('');
  });

  it('login.sql of SQLPATH is not run, nor one in a subdirectory of ORACLE_PATH', async () => {
    await lab();
    expect(await run('cd /tmp; export SQLPATH=/tmp/lp/sp; echo exit | sqlplus -s / as sysdba')).toBe('');
    expect(await run('cd /tmp; unset SQLPATH; export ORACLE_PATH=/tmp/lp/op2; echo exit | sqlplus -s / as sysdba')).toBe('');
  });

  it('glogin.sql runs first, then the first login.sql of ORACLE_PATH', async () => {
    await lab();
    await withGloginPrompt();
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op SQLPATH=/tmp/lp/sp; echo exit | sqlplus -s / as sysdba')).toBe('FROM_GLOGIN\nFROM_ORACLE_PATH');
    expect(await run('cd /tmp; unset SQLPATH; export ORACLE_PATH=/tmp/lp/sp:/tmp/lp/op; echo exit | sqlplus -s / as sysdba')).toBe('FROM_GLOGIN\nFROM_SQLPATH');
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/scr:/tmp/lp/op; echo exit | sqlplus -s / as sysdba')).toBe('FROM_GLOGIN\nFROM_ORACLE_PATH');
  });

  it('their output follows the Connected to: banner, before the first prompt', async () => {
    await lab();
    await withGloginPrompt();
    const out = await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op; echo exit | sqlplus / as sysdba');
    expect(out.slice(out.indexOf('Connected to:'))).toBe([
      'Connected to:', 'Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production', 'Version 19.3.0.0.0', '',
      'FROM_GLOGIN', 'FROM_ORACLE_PATH',
      'SQL> Disconnected from Oracle Database 19c Enterprise Edition Release 19.0.0.0.0 - Production', 'Version 19.3.0.0.0',
    ].join('\n'));
  });

  it('/NOLOG runs them too, and a successful CONNECT runs them again', async () => {
    await lab();
    await withGloginPrompt();
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op; echo exit | sqlplus -s /nolog')).toBe('FROM_GLOGIN\nFROM_ORACLE_PATH');
    expect(await run("cd /tmp; export ORACLE_PATH=/tmp/lp/op; printf 'prompt BEFORE_CONNECT\\nconnect / as sysdba\\nprompt AFTER_CONNECT\\nexit\\n' | sqlplus -s /nolog"))
      .toBe('FROM_GLOGIN\nFROM_ORACLE_PATH\nBEFORE_CONNECT\nFROM_GLOGIN\nFROM_ORACLE_PATH\nAFTER_CONNECT');
  });

  it('a failed CONNECT runs neither', async () => {
    await lab();
    await withGloginPrompt();
    expect(await run("cd /tmp; export ORACLE_PATH=/tmp/lp/op; printf 'connect bad/bad\\nprompt AFTER_BAD\\nexit\\n' | sqlplus -s /nolog"))
      .toBe('FROM_GLOGIN\nFROM_ORACLE_PATH\nERROR:\nORA-01017: invalid username/password; logon denied\n\n\nAFTER_BAD');
  });

  it('an error in login.sql is printed and the rest of the profile runs', async () => {
    await lab();
    await withGloginPrompt();
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op3; echo exit | sqlplus -s / as sysdba'))
      .toBe('FROM_GLOGIN\nSP2-0158: unknown SET option "foo"\n\n         X\n----------\n         1\n\nAFTER');
  });

  it('a login.sql in the ORACLE_PATH of the interactive shell runs when sqlplus is launched from it', async () => {
    await lab();
    const bash = ShellFactory.create('bash', { device: server, user: 'root' });
    await bash.processLine('export ORACLE_PATH=/tmp/lp/op');
    const sqlplus = (await bash.processLine('sqlplus / as sysdba')).childShell as IShell;
    expect(sqlplus.getActivationBanner().join('\n')).toMatch(/Version 19\.3\.0\.0\.0\n\nFROM_ORACLE_PATH$/);
  });
});

describe('restricted mode -R as SQL*Plus 19.3 enforces it', () => {
  const levelScript = "printf 'host echo hi\\n!echo bang\\nedit /tmp/lp/q.sql\\nsave /tmp/lp/s1.sql\\nspool /tmp/lp/sp1.lst\\nspool off\\nstore set /tmp/lp/st1.sql\\nget /tmp/lp/q.sql\\n@/tmp/lp/op/myscr\\n@@/tmp/lp/op/myscr\\nstart /tmp/lp/op/myscr\\nexit\\n'";
  const restricted = (label: string): string => `SP2-0738: Restricted command "${label}" not available`;

  it('-R 2 refuses HOST, !, EDIT, SAVE, SPOOL and STORE, and runs scripts', async () => {
    await lab();
    server.writeTextFile('/tmp/lp/q.sql', 'select 7 from dual;\n');
    expect(await run(`cd /tmp; ${levelScript} | sqlplus -s -R 2 / as sysdba`)).toBe([
      ...['host', '! (HOST)', 'edit', 'save', 'spool', 'spool', 'store'].map(restricted),
      '  1* select 7 from dual;', 'FROM_SCRIPT', 'FROM_SCRIPT', 'FROM_SCRIPT',
    ].join('\n'));
  });

  it('-R 3 also refuses GET, @, @@ and START', async () => {
    await lab();
    expect(await run(`cd /tmp; ${levelScript} | sqlplus -s -R 3 / as sysdba`))
      .toBe(['host', '! (HOST)', 'edit', 'save', 'spool', 'spool', 'store', 'get', '@ (START)', '@@ (START)', 'start'].map(restricted).join('\n'));
  });

  it('the refusal names the full command whatever abbreviation was typed', async () => {
    await lab();
    expect(await run("cd /tmp; printf 'HOST ls\\nho ls\\ned\\nED /tmp/x\\nsav /tmp/lp/x\\nSPO /tmp/lp/x\\nspool\\nSTA /tmp/lp/op/myscr\\n@\\nstart\\nexit\\n' | sqlplus -s -R 3 / as sysdba"))
      .toBe(['host', 'host', 'edit', 'edit', 'save', 'spool', 'spool', 'start', '@ (START)', 'start'].map(restricted).join('\n'));
  });

  it('-R 3 skips login.sql but runs glogin.sql under the restriction, -R 2 runs both', async () => {
    await lab();
    await run(`printf 'host echo FROM_GLOGIN_HOST\\nprompt GL\\n' >> ${ORACLE_HOME}/sqlplus/admin/glogin.sql`);
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op; echo exit | sqlplus -s -R 3 / as sysdba')).toBe(`${restricted('host')}\nGL`);
    expect(await run('cd /tmp; export ORACLE_PATH=/tmp/lp/op; echo exit | sqlplus -s -RESTRICT 2 / as sysdba')).toBe(`${restricted('host')}\nGL\nFROM_ORACLE_PATH`);
  });

  it('the start script of the command line still runs under -R 3', async () => {
    await lab();
    expect(await run('cd /tmp; echo exit | sqlplus -s -R 3 / as sysdba @/tmp/lp/op/myscr')).toBe('FROM_SCRIPT');
  });
});

describe('-H, -V and an invalid -R level as SQL*Plus 19.3 prints them', () => {
  it('-H, -h, -help and a level other than 1, 2 or 3 print the real usage and exit 0', async () => {
    await lab();
    for (const options of ['-H', '-h', '-help', '-s -R 4', '-s -R 0', '-s -R x', '-s -R']) {
      expect(`${String(await server.executeCommand(`echo exit | sqlplus ${options} / as sysdba; echo "rc=$?"`))}\n`).toBe(`${REAL_USAGE}rc=0\n`);
    }
  });

  it('-V, -v and -version print the release between blank lines', async () => {
    for (const option of ['-V', '-v', '-version']) {
      expect(String(await server.executeCommand(`sqlplus ${option}; echo X`))).toBe('\nSQL*Plus: Release 19.0.0.0.0 - Production\nVersion 19.3.0.0.0\n\nX');
    }
  });
});

describe('comment lines as SQL*Plus 19.3 reads them', () => {
  it('--, REM[ARK] and /* */ lines are ignored, the buffer is kept, a -- line inside a statement stays', async () => {
    server.writeTextFile('/tmp/comments.sql', [
      'select 41 a from dual;', '-- dash comment', '--nospace', 'REM remark one', 'rem lower', 'REMARK full', 'REMA partial', 'REMARKS plural',
      '/* block one line */', '/* block', 'spanning */', 'prompt AFTER_BLOCKS', 'list', 'select 42 b -- trailing', 'from dual;',
      'select 43 c', '-- inside buffer', 'from dual;', 'list', '/* lead */ select 44 d from dual;', '-- ', '--', 'prompt END', '',
    ].join('\n'));
    expect(await run('cd /tmp; echo exit | sqlplus -s / as sysdba @/tmp/comments.sql')).toBe(
      '\n         A\n----------\n        41\n\nSP2-0734: unknown command beginning "REMARKS pl..." - rest of line ignored.\nAFTER_BLOCKS\n  1* select 41 a from dual\n\n         B\n----------\n        42\n\n\n         C\n----------\n        43\n\n  1  select 43 c\n  2  -- inside buffer\n  3* from dual\n\n         D\n----------\n        44\n\nEND',
    );
  });

  it('text after the closing */ runs as a command', async () => {
    expect(await run("cd /tmp; printf '/* block\\nmiddle\\nspanning */\\n/* closed */ prompt AFTERCLOSE\\nexit\\n' | sqlplus -s / as sysdba")).toBe('AFTERCLOSE');
  });
});
