/*
 * Probe - SET TERMOUT and SPOOL, measured on Oracle Database 19c Enterprise Edition 19.3.0.0.0 (container `o19c`, captures wh9: four scripts run
 * with `sqlplus -s user/pwd @file < /dev/null`, one script piped on the standard input, and three interactive sessions driven through a
 * pseudo-terminal, two `-s` and one with the banner).
 *
 * What 19c does. TERMOUT OFF hides on the terminal what the commands of a SCRIPT print, the error report included, while the spool file still
 * receives it; the commands typed at the prompt print as usual, and TERMOUT OFF set at the prompt hides what a script run afterwards prints.
 * A script line is echoed (ECHO ON) on the terminal only if TERMOUT was ON before it ran, so `SET TERMOUT ON` itself is not echoed. Under `-s`
 * no command is echoed, ECHO ON included, and the spool file holds no command line. Without `-s` the spool file holds each typed line behind its
 * prompt, starting AFTER the line that opened it and ending with the `SPOOL OFF` line. Under TRIMSPOOL OFF (the default) the lines of a query
 * result are padded with blanks to LINESIZE in the spool file, blank lines and other output are not. The terminal side of a script result is
 * compared with its tabs expanded, since the simulator starts with TAB OFF (see TODO.md); ORA-00942 is compared by its code, its wording
 * being the 23ai one in the catalogue.
 *
 * The interactive `-s` session prints no prompt and no line number, and DISCONNECT and EXIT print nothing; the blank line the terminal added after
 * the launch is gone too (case i3).
 *
 * Discriminated with `git stash`: 8 of the 9 cases fail before the change (the script output was not hidden, the line that ran the script and the line
 * that opened the spool were recorded in it, `-s` echoed with ECHO ON, nothing was padded, the output a script printed before its SPOOL went into the
 * file, the interactive `-s` session printed `SQL> `, the line numbers and the farewell, and t4q lost the blank line that ends a result read from the
 * standard input). The witness that passes either way is `t4`: TERMOUT OFF read from the standard input hides nothing, which keeps a fix that would
 * hide every output after TERMOUT OFF from passing.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { resetAllOracleInstances } from '@/terminal/commands/database';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const CONNECT = 'system/oracle';
const pad = (line: string): string => line.padEnd(80);
const byCode = (line: string): string => line.replace(/^(ORA-\d{5}):.*$/, '$1');
const expandTabs = (line: string): string => {
  let column = 0;
  let expanded = '';
  for (const character of line) {
    if (character === '\t') {
      const width = 8 - (column % 8);
      expanded += ' '.repeat(width);
      column += width;
    } else {
      expanded += character;
      column += 1;
    }
  }
  return expanded;
};

const NESTED = 'PROMPT inner\nSET TERMOUT ON\nPROMPT inner-on';
const INNER_SCRIPT = 'SET TERMOUT OFF\nPROMPT inscript\nSET TERMOUT ON\nPROMPT inscript-on';

interface ScriptCase {
  readonly name: string;
  readonly script: string;
  readonly screen: readonly string[];
  readonly spool: readonly string[] | null;
}

const SCRIPT_CASES: readonly ScriptCase[] = [
  {
    name: 't1',
    script: 'SPOOL /tmp/wh9/t1.lst\nSET TERMOUT OFF\nSELECT 1 AS one FROM dual;\nSELECT * FROM nosuch;\nSET TERMOUT ON\nSELECT 2 AS two FROM dual;\nSPOOL OFF',
    screen: ['', '       TWO', '----------', '\t 2', '', '[exit 0]'],
    spool: ['', pad('       ONE'), pad('----------'), pad('         1'), '', 'SELECT * FROM nosuch', '              *', 'ERROR at line 1:', 'ORA-00942', '', '', '', pad('       TWO'), pad('----------'), pad('         2'), ''],
  },
  {
    name: 't2',
    script: 'SET ECHO ON\nSPOOL /tmp/wh9/t2.lst\nSET TERMOUT OFF\nPROMPT hidden\nSET TERMOUT ON\nPROMPT shown\nSPOOL OFF',
    screen: ['shown', '[exit 0]'],
    spool: ['hidden', 'shown'],
  },
  {
    name: 't3',
    script: 'SET TERMOUT OFF\n@/tmp/wh9/t3b.sql\nPROMPT outer',
    screen: ['inner-on', 'outer', '[exit 0]'],
    spool: null,
  },
  {
    name: 't5',
    script: 'PROMPT before\nSPOOL /tmp/wh9/t5.lst\nPROMPT during\nSPOOL OFF\nPROMPT after',
    screen: ['before', 'during', 'after', '[exit 0]'],
    spool: ['during'],
  },
];

const key = (k: string) => ({ key: k, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 150));

async function labServer(): Promise<LinuxServer> {
  resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); resetAllOracleInstances();
  const server = new LinuxServer('linux-server', 'DB', 0, 0);
  await server.executeCommand('mkdir -p /tmp/wh9');
  await server.executeCommand(`cat > /tmp/wh9/t3b.sql <<'LAB_EOF'\n${NESTED}\nLAB_EOF`);
  await server.executeCommand(`cat > /tmp/wh9/i1b.sql <<'LAB_EOF'\n${INNER_SCRIPT}\nLAB_EOF`);
  return server;
}

async function spoolFile(server: LinuxServer, path: string): Promise<string[]> {
  const text = await server.executeCommand(`cat ${path}; echo END`);
  return text.replace(/\nEND$/, '').split('\n');
}

async function terminal(server: LinuxServer, command: string) {
  const session = new LinuxTerminalSession('t', server);
  await session.init();
  const type = async (line: string): Promise<string[]> => {
    const before = session.lines.length;
    (session as unknown as { setInputBuf(v: string): void }).setInputBuf(line);
    session.handleKey(key('Enter'));
    await flush();
    return session.lines.slice(before + 1).map((l) => l.text);
  };
  await type(command);
  return Object.assign(type, { transcript: (): string[] => session.lines.map((l) => `${(l as { promptText?: string }).promptText ?? ''}${l.text}`) });
}

describe('SET TERMOUT and SPOOL in a script, as 19c prints them', () => {
  let server: LinuxServer;
  beforeEach(async () => { server = await labServer(); });

  for (const entry of SCRIPT_CASES) {
    it(entry.name, async () => {
      await server.executeCommand(`cat > /tmp/wh9/${entry.name}.sql <<'LAB_EOF'\n${entry.script}\nLAB_EOF`);
      const screen = await server.executeCommand(`sqlplus -s ${CONNECT} @/tmp/wh9/${entry.name}.sql < /dev/null; echo "[exit $?]"`);
      expect(screen.split('\n').map(byCode)).toEqual(entry.screen.map(expandTabs));
      if (entry.spool !== null) expect((await spoolFile(server, `/tmp/wh9/${entry.name}.lst`)).map(byCode)).toEqual(entry.spool);
    });
  }
});

describe('SET TERMOUT read from the standard input, as 19c prints it', () => {
  it('t4 - TERMOUT OFF does not hide a PROMPT that comes from the standard input', async () => {
    const server = await labServer();
    const screen = await server.executeCommand(`printf 'SET TERMOUT OFF\\nPROMPT typed\\n' | sqlplus -s ${CONNECT}; echo "[exit $?]"`);
    expect(screen.split('\n')).toEqual(['typed', '[exit 0]']);
  });

  it('t4q - TERMOUT OFF does not hide a query that comes from the standard input', async () => {
    const server = await labServer();
    const screen = await server.executeCommand(`printf 'SET TERMOUT OFF\\nSELECT 3 AS three FROM dual;\\n' | sqlplus -s ${CONNECT}; echo "[exit $?]"`);
    expect(screen.split('\n')).toEqual(['', '     THREE', '----------', '\t 3', '', '[exit 0]'].map(expandTabs));
  });
});

describe('SET TERMOUT and SPOOL at the prompt, as 19c prints them', () => {
  it('i1 - under -s the spool holds no command line and a prompt-level TERMOUT OFF hides a script run afterwards', async () => {
    const server = await labServer();
    const type = await terminal(server, `sqlplus -s ${CONNECT}`);
    await type('SPOOL /tmp/wh9/i1.lst');
    await type('SELECT 1 AS one FROM dual;');
    await type('SET TERMOUT OFF');
    expect(await type('PROMPT typed')).toEqual(['typed']);
    expect(await type('@/tmp/wh9/i1b.sql')).toEqual(['inscript-on']);
    await type('SPOOL OFF');
    await type('EXIT');
    expect(await spoolFile(server, '/tmp/wh9/i1.lst')).toEqual(['', pad('       ONE'), pad('----------'), pad('         1'), '', 'typed', 'inscript', 'inscript-on']);
  });

  it('i2 - with the banner the spool starts after the SPOOL line and holds each typed line behind its prompt', async () => {
    const server = await labServer();
    const type = await terminal(server, `sqlplus ${CONNECT}`);
    await type('SPOOL /tmp/wh9/i2.lst');
    await type('SET ECHO ON');
    expect(await type('@/tmp/wh9/i1b.sql')).toEqual(['SQL> SET TERMOUT OFF', 'SQL> PROMPT inscript-on', 'inscript-on']);
    await type('SPOOL OFF');
    await type('EXIT');
    expect(await spoolFile(server, '/tmp/wh9/i2.lst')).toEqual([
      'SQL> SET ECHO ON',
      'SQL> @/tmp/wh9/i1b.sql',
      'SQL> SET TERMOUT OFF',
      'SQL> PROMPT inscript',
      'inscript',
      'SQL> SET TERMOUT ON',
      'SQL> PROMPT inscript-on',
      'inscript-on',
      'SQL> SPOOL OFF',
    ]);
  });

  it('i3 - under -s no prompt and no line number is printed, and DISCONNECT and EXIT say nothing', async () => {
    const server = await labServer();
    const type = await terminal(server, `sqlplus -s ${CONNECT}`);
    const start = type.transcript().length;
    for (const line of ['SELECT 1 AS one', 'FROM dual', '/', 'DISCONNECT', 'PROMPT x', 'EXIT']) await type(line);
    expect(type.transcript().slice(start, start + 12)).toEqual([
      'SELECT 1 AS one', 'FROM dual', '/', '', '       ONE', '----------', '\t 1', '',
      'DISCONNECT', 'PROMPT x', 'x', 'EXIT',
    ].map(expandTabs));
    expect(type.transcript().slice(start + 12).filter((line) => line.startsWith('Disconnected'))).toEqual([]);
  });
});
