/**
 * A program asks whether its standard output is a terminal, and the answer
 * is no when the shell captures or redirects it.
 *
 * Measured before: `ls` wrote columns inside `$(ls /)`, `(ls /) > file` and
 * `{ ls /; } > file`; `grep --color=auto` coloured its output even through a
 * pipe, so that `grep … | awk` received escape sequences; the terminal
 * showed the `[K` that grep writes after each colour.
 *
 * Authority: bash 5.2, GNU grep 3.7 (src/grep.c, option --color) and
 * coreutils 8.32 run on the same lines.
 *
 * Discrimination (worktree of the parent commit): 15 of the 19 cases fall.
 * The three witnesses, and the terminal found again afterwards, pass either
 * way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { parseAnsiToSegments } from '@/terminal/core/OutputFormatter';

const ESCAPE = '\x1b';
let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  server = new LinuxServer('linux-server', 'vm', 0, 0);
  await run('mkdir -p /tmp/d; touch /tmp/d/a /tmp/d/b /tmp/d/c');
});

describe('ls writes one name per line when nobody looks', () => {
  it.each([
    ['a substitution', 'x=$(ls /tmp/d); echo "$x"'],
    ['backquotes', 'x=`ls /tmp/d`; echo "$x"'],
    ['a redirected subshell', '(ls /tmp/d) > /tmp/o; cat /tmp/o'],
    ['a redirected group', '{ ls /tmp/d; } > /tmp/o; cat /tmp/o'],
    ['a redirected loop', 'for i in 1; do ls /tmp/d; done > /tmp/o; cat /tmp/o'],
    ['a redirected function', 'f() { ls /tmp/d; }; f > /tmp/o; cat /tmp/o'],
  ])('in %s', async (_, command) => {
    expect(await run(command)).toBe('a\nb\nc');
  });

  it('WITNESS: columns on the terminal, a line each in a pipe', async () => {
    expect(await run('ls /tmp/d')).toMatch(/^a\s+b\s+c$/);
    expect(await run('ls /tmp/d | cat')).toBe('a\nb\nc');
  });

  it('is a terminal again afterwards', async () => {
    expect(await run('x=$(ls /tmp/d); ls /tmp/d')).toMatch(/^a\s+b\s+c$/);
  });
});

describe('the shell knows it too', () => {
  it.each([
    ['[ -t 1 ] in a substitution', 'x=$([ -t 1 ] || echo no); echo $x'],
    ['[[ -t 1 ]] in a substitution', 'x=$([[ -t 1 ]] || echo no); echo $x'],
    ['[ -t 1 ] in a redirected group', '{ [ -t 1 ] || echo no; } > /tmp/o; cat /tmp/o'],
    ['[ -t 1 ] in a child shell', "sh -c '[ -t 1 ] || echo no' | cat"],
  ])('%s', async (_, command) => {
    expect(await run(command)).toBe('no');
  });

  it('and a child shell hands it to its programs', async () => {
    expect(await run('sh -c "ls /tmp/d" | cat')).toBe('a\nb\nc');
    expect(await run('printf \'ls /tmp/d\' > /tmp/s.sh; x=$(bash /tmp/s.sh); echo "$x"')).toBe('a\nb\nc');
  });

  it('WITNESS: on the terminal, it is one', async () => {
    expect(await run('[ -t 1 ] && [[ -t 1 ]] && echo tty')).toBe('tty');
  });
});

describe('grep --color=auto', () => {
  it.each([
    ['a pipe', 'grep --color=auto root /etc/group | cat'],
    ['a substitution', 'x=$(grep --color=auto root /etc/group); echo "$x"'],
    ['a file', 'grep --color=auto root /etc/group > /tmp/o; cat /tmp/o'],
  ])('is plain in %s', async (_, command) => {
    expect(await run(command)).toBe('root:x:0:');
  });

  it('WITNESS: always means always', async () => {
    expect(await run('grep --color=always root /etc/group | cat')).toContain(ESCAPE);
  });
});

describe('the terminal', () => {
  it('erases to the end of the line instead of showing [K', () => {
    const text = parseAnsiToSegments(`${ESCAPE}[01;31m${ESCAPE}[Kroot${ESCAPE}[m${ESCAPE}[K:x`).map((segment) => segment.text).join('');
    expect(text).toBe('root:x');
  });
});
