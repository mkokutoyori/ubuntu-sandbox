/**
 * more, at the keyboard and without a terminal.
 *
 * Measured before: `bash: more: command not found`, though `command -v
 * more` named /usr/bin/more. And less opened at the keyboard a file its
 * user may not read.
 *
 * Authority: text-utils/more.c of util-linux v2.37.2, ported. The fixture
 * more-2.37.2.json holds 123 sessions of /bin/more of the jammy package
 * (util-linux_2.37.2-4ubuntu3_amd64.deb) in a pseudo-terminal: options,
 * keys, window size, and every byte written after every key. The two
 * lines of its help that name ! and v are left out, these keys do nothing
 * here.
 *
 * Discrimination: MoreEngine does not exist in the parent commit, where
 * no case can pass but the WITNESS.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { parseMoreCommandLine } from '@/network/devices/linux/editors/MoreCommandLine';
import { MoreEngine, type MoreSource } from '@/network/devices/linux/editors/MoreEngine';
import type { EditorKeyInput } from '@/network/devices/linux/editors/EditorKeyInput';
import type { RemoteLessController } from '@/terminal/editors/RemoteEditorController';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

interface Sitting {
  readonly args: readonly string[]; readonly keys: readonly string[]; readonly rows: number; readonly cols: number;
  readonly screens: readonly string[]; readonly ended: boolean;
}

const FIXTURE = JSON.parse(readFileSync('src/__tests__/unit/network-v2/fixtures/more-2.37.2.json', 'utf8')) as { files: Record<string, string>; cases: Sitting[] };
const NAMED: Readonly<Record<string, string>> = { '\n': 'Enter', '\x7f': 'Backspace', '\x1b[A': 'ArrowUp', '\x1b[B': 'ArrowDown' };

const keyInput = (typed: string): EditorKeyInput => (typed < ' ' && NAMED[typed] === undefined
  ? { key: String.fromCharCode(typed.charCodeAt(0) + 96), ctrl: true } : { key: NAMED[typed] ?? typed });

const open = (name: string): MoreSource => {
  if (name === 'dir') return { kind: 'directory' };
  const text = FIXTURE.files[name];
  return text === undefined ? { kind: 'refused', reason: 'No such file or directory' } : { kind: 'text', text };
};

function replay({ args, keys, rows, cols }: Sitting): { screens: string[]; ended: boolean } {
  const parsed = parseMoreCommandLine(args);
  if (parsed.kind === 'answer') return { screens: [parsed.output], ended: true };
  if (parsed.kind === 'refusal') return { screens: [`${parsed.message}\n`], ended: true };
  const engine = new MoreEngine({ options: parsed.options, standardInput: null, open, toTerminal: true, rows, cols });
  const screens = [engine.written];
  for (const key of keys) {
    if (engine.exited) break;
    engine.applyKey(keyInput(key));
    screens.push(engine.written);
  }
  return { screens, ended: engine.exited };
}

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).trimEnd();

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  server.powerOn();
  await run('useradd -m -s /bin/bash lea; seq -f "ligne %g" 1 60 > /tmp/a; echo b > /tmp/b');
});

describe('the sessions of the real more', () => {
  it('are written byte for byte', () => {
    const plain = (screen: string): string => screen.replace(/!<cmd>[^\n]*\nv  [^\n]*\n/, '');
    const differences = FIXTURE.cases.filter((sitting) => {
      const said = replay(sitting);
      return said.ended !== sitting.ended || JSON.stringify(said.screens) !== JSON.stringify(sitting.screens.map(plain));
    });
    expect(differences).toEqual([]);
    expect(FIXTURE.cases.length).toBe(123);
  });
});

describe('without a terminal', () => {
  it('copies the files, with a banner when there are several', async () => {
    expect(await run('more /tmp/b')).toBe('b');
    expect(await run('more /tmp/b /tmp/b')).toBe('::::::::::::::\n/tmp/b\n::::::::::::::\nb\n::::::::::::::\n/tmp/b\n::::::::::::::\nb');
    expect(await run('cat /tmp/b | more')).toBe('b');
    expect(await run('more +59 /tmp/a')).toBe('ligne 59\nligne 60');
  });
  it('names what it cannot open', async () => {
    expect(await run('more /absent; echo $?')).toBe('more: cannot open /absent: No such file or directory\n0');
    expect(await run('su lea -c "more /etc/shadow"')).toBe('more: cannot open /etc/shadow: Permission denied');
    expect(await run('more; echo $?')).toBe("more: bad usage\nTry 'more --help' for more information.\n1");
    expect(await run('ls -l $(command -v more) > /dev/null; dpkg -l util-linux | tail -n 1')).toContain('util-linux');
  });
});

describe('at the keyboard', () => {
  const settle = async (): Promise<void> => { for (let turn = 0; turn < 10; turn++) await new Promise((done) => setTimeout(done, 5)); };
  const type = async (terminal: LinuxTerminalSession, text: string): Promise<void> => {
    terminal.setInput(text);
    terminal.handleKey({ key: 'Enter', ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
    await settle();
  };
  const pager = (terminal: LinuxTerminalSession): RemoteLessController => {
    const mode = terminal.currentInputMode;
    if (mode.type !== 'remote-editor') throw new Error(`no pager, but ${mode.type}`);
    return mode.controller as RemoteLessController;
  };
  const press = async (terminal: LinuxTerminalSession, key: string): Promise<void> => {
    pager(terminal).applyKey({ key });
    await settle();
  };

  it('pages, and leaves what was read in the terminal', async () => {
    const terminal = new LinuxTerminalSession('t', server);
    await type(terminal, 'more /tmp/a');
    const shown = pager(terminal).screen.rows.map((row) => row.text);
    expect(shown[0]).toBe('ligne 1');
    expect(shown.filter((row) => row !== '').pop()).toMatch(/^--More--\(\d+%\)$/);
    await press(terminal, 'Enter');
    await press(terminal, 'q');
    expect(terminal.currentInputMode.type).toBe('normal');
    const lines = terminal.lines.map((line) => line.text);
    expect(lines.filter((line) => line.startsWith('ligne ')).length).toBe(shown.filter((row) => row.startsWith('ligne ')).length + 1);
    expect(lines.some((line) => line.includes('--More--'))).toBe(false);
  });
  it('WITNESS: a file of one line opens no pager', async () => {
    const terminal = new LinuxTerminalSession('t', server);
    await type(terminal, 'less -F /tmp/b');
    expect(terminal.currentInputMode.type).toBe('normal');
  });
  it('a short file is only printed', async () => {
    const terminal = new LinuxTerminalSession('t', server);
    await type(terminal, 'more /tmp/b');
    expect(terminal.currentInputMode.type).toBe('normal');
    expect(terminal.lines.map((line) => line.text)).toContain('b');
  });
  it('less does not open what its user may not read', async () => {
    await run('mkdir -m 700 /srv/ferme; echo SECRET > /srv/ferme/f');
    const terminal = new LinuxTerminalSession('t', server);
    await type(terminal, 'su - lea');
    for (const file of ['/etc/shadow', '/srv/ferme/f']) {
      await type(terminal, `less ${file}`);
      expect(terminal.currentInputMode.type).toBe('normal');
      expect(terminal.lines.map((line) => line.text)).toContain(`${file}: Permission denied`);
    }
  });
});
