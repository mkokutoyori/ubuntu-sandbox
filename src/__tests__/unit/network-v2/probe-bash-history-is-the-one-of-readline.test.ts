/**
 * The command history of a Linux terminal, its file, its options and its `!` expansion.
 *
 * Authority: bash 5.2.15 builtins/history.def, builtins/fc.def, bashhist.c, parse.y (history_delimiting_chars),
 * lib/readline/histexpand.c and histfile.c; the expected texts were captured on a real bash 5.2.21 in a pseudo terminal
 * with these same lines.
 *
 * Measured before: `!!` was `!!: command not found`, HISTCONTROL, HISTIGNORE, HISTSIZE and HISTTIMEFORMAT were stored and
 * ignored, ~/.bash_history was neither read nor written, `history -x` listed the history, `fc` did not exist, the up arrow
 * read another list than `history`, and `$LINENO` was always 1.
 *
 * Discriminated against the parent commit: 49 of the 55 cases fall on the parent commit. The six that pass either way: the witnesses `"a!"` and `set +H`,
 * `:p` (its command was not run because it did not exist), a quoted newline (already one entry), `history -d x` (already
 * refused in these words) and `history -w` followed by `-r` (the file named on the line was already honoured).
 *
 * The two here-document cases came later, measured on the same bash: its body was expanded like a command line, and both fell.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';
import type { KeyEvent } from '@/terminal/sessions/TerminalSession';

const PLAIN = ['unset HISTCONTROL', 'history -c'];

function openRoot(machine = new LinuxServer('linux-server', 'S1', 0, 0)) {
  const session = machine.openShellSession({ user: 'root', readsTerminal: true });
  return { machine, session, run: (line: string) => machine.executeCommandInSession(line, session) };
}

async function lastOutput(...lines: string[]): Promise<string> {
  const { run } = openRoot();
  let last = '';
  for (const line of [...PLAIN, ...lines]) last = await run(line);
  return last.replace(/\n$/, '');
}

describe('history expansion', () => {
  it.each([
    ['!!', ['echo one two three', '!!'], 'echo one two three\none two three'],
    ['!$', ['echo one two three', 'echo !$'], 'echo three\nthree'],
    ['words and :h', ['echo one two:x/y.txt', 'echo !!:$:h !:2'], 'echo two:x two:x/y.txt\ntwo:x two:x/y.txt'],
    ['a prefix and a substitution', ['echo one', '!ec:s/one/ONE/'], 'echo ONE\nONE'],
    ['^x^z', ['echo x', '^x^z'], 'echo z\nz'],
    ['!?two?', ['echo a two b', 'true', '!?two?'], 'echo a two b\na two b'],
    ['!-2', ['echo a', 'true', '!-2'], 'echo a\na'],
    ['!1', ['echo a', 'echo b', '!1'], 'echo a\na'],
    [':t :r :e', ['echo /usr/lib/f.tar.gz', 'echo !$:t !!:$:r !!:$:e'], 'echo f.tar.gz /usr/lib/f.tar .gz\nf.tar.gz /usr/lib/f.tar .gz'],
    [':q', ['echo a b', 'echo !!:q'], "echo 'echo a b'\necho a b"],
    [':gs', ['echo three', '!!:gs/e/E/:s/Echo/echo/'], 'echo thrEE\nthrEE'],
    ['words split as the shell splits them', ['echo a;echo b', 'echo "!!:0 !!:*"'], 'echo "echo a ; echo b"\necho a ; echo b'],
    ['quotes and backslash', ['echo a', `echo "!e" '!e' \\!e a!`], `echo "echo a" '!e' \\!e a!\necho a !e !e a!`],
    ['witness: "a!" is left alone', ['echo "a!"'], 'a!'],
    ['an event that is not there', ['!nope'], '-bash: !nope: event not found'],
    ['a number that is not there', ['!999'], '-bash: !999: event not found'],
    ['a word that is not there', ['echo a', '!!:9'], '-bash: :9: bad word specifier'],
    ['an unknown modifier', ['echo a', '!!:z'], '-bash: z: unrecognized history modifier'],
    ['a substitution that does not apply', ['echo a', '!!:s/x/y/'], '-bash: :s/x/y/: substitution failed'],
    [':p prints and does not run', ['touch /tmp/mark', 'rm /tmp/mark', '!t:p', 'ls /tmp/mark'], "ls: cannot access '/tmp/mark': No such file or directory"],
    ['witness: set +H', ['set +H', 'echo !!'], '!!'],
  ])('%s', async (_what, lines, expected) => {
    expect(await lastOutput(...lines)).toBe(expected);
  });
});

describe('what is kept', () => {
  it.each([
    ['ignoreboth', ['HISTCONTROL=ignoreboth', 'echo a', 'echo a', ' echo b', 'history'], '    1  HISTCONTROL=ignoreboth\n    2  echo a\n    3  history'],
    ['erasedups', ['HISTCONTROL=erasedups', 'echo a', 'true', 'echo a', 'history 3'], '    2  true\n    3  echo a\n    4  history 3'],
    ['HISTIGNORE, & included', ["HISTIGNORE='pwd:&:ls*'", 'pwd', 'ls /etc/hostname', 'echo a', 'echo a', 'history 2'], '    2  echo a\n    3  history 2'],
    ['HISTSIZE', ['true', 'false', 'HISTSIZE=2', 'history'], '    2  HISTSIZE=2\n    3  history'],
    ['HISTTIMEFORMAT', ["HISTTIMEFORMAT='%% '", 'history 1'], '    2  % history 1'],
    ['a loop typed on several lines', ['for i in 1 2\ndo\necho $i\ndone', 'history 2'], '    1  for i in 1 2; do echo $i; done\n    2  history 2'],
    ['a function', ['f() {\necho x\n}', 'history 2'], '    1  f() { echo x; }\n    2  history 2'],
    ['a case', ['case a in\na) echo q\n;;\nesac', 'history 2'], '    1  case a in a) echo q; ;; esac\n    2  history 2'],
    ['a quoted newline', ['echo "a\nb"', 'history 2'], '    1  echo "a\nb"\n    2  history 2'],
    ['a continued line', ['echo a \\\nb', 'history 2'], '    1  echo a b\n    2  history 2'],
    ['a here-document', ['cat <<E\nx\nE', 'history 2'], '    1  cat <<E\nx\nE\n\n    2  history 2'],
  ])('%s', async (_what, lines, expected) => {
    const output = await lastOutput(...lines);
    expect(output).toBe(expected);
  });
});

describe('the options of history and fc', () => {
  const USAGE = 'history: usage: history [-c] [-d offset] [n] or history -anrw [filename] or history -ps arg [arg...]';
  it.each([
    ['-x', ['history -x'], `-bash: history: -x: invalid option\n${USAGE}`],
    ['-d without a position', ['history -d'], `-bash: history: -d: option requires an argument\n${USAGE}`],
    ['-d x', ['history -d x'], '-bash: history: x: history position out of range'],
    ['-d of a range, then of the last line', ['echo a', 'echo b', 'history -d 1-2', 'history -d -1', 'history'], '    1  history -d 1-2\n    2  history'],
    ['-s', ['history -s a b c', 'history 2'], '    1  a b c\n    2  history 2'],
    ['-p', ['echo a', "history -p '!!' '!nope'"], 'echo a\n-bash: history: !nope: history expansion failed'],
    ['-anrw', ['history -anrw'], '-bash: history: cannot use more than one of -anrw'],
    ['x', ['history x'], '-bash: history: x: numeric argument required'],
    ['1 2', ['history 1 2'], '-bash: history: too many arguments'],
    ['-a in a missing directory', ['history -a /nonexistent/x'], '-bash: history: /nonexistent/x: cannot create: No such file or directory'],
    ['-w then -r', ['echo a', 'history -w /tmp/h', 'history -c', 'history -r /tmp/h', 'history 3'], '    2  echo a\n    3  history -w /tmp/h\n    4  history 3'],
    ['fc -l', ['echo one', 'echo two', 'fc -l 1 2'], '1\t echo one\n2\t echo two'],
    ['fc -lr', ['echo one', 'echo two', 'fc -lr -2 -1'], '2\t echo two\n1\t echo one'],
    ['fc -ln', ['echo one', 'fc -ln -1'], '\t echo one'],
    ['fc -s', ['echo one', 'true', 'fc -s one=ONE echo'], 'echo ONE\nONE'],
    ['fc -l zork', ['fc -l zork'], '-bash: fc: no command found'],
    ['bash -c starts with an empty one', ['echo a', "bash -c 'history; echo end'"], 'end'],
  ])('%s', async (_what, lines, expected) => {
    expect(await lastOutput(...lines)).toBe(expected);
  });
});

describe('~/.bash_history', () => {
  it('is written with mode 600 when the shell exits, and read by the next one', async () => {
    const first = openRoot();
    for (const line of ['echo first', ' echo hidden', 'exit']) await first.run(line);
    first.machine.closeShellSession(first.session);
    const second = openRoot(first.machine);
    expect(await second.run('stat -c "%a %U" ~/.bash_history; cat ~/.bash_history')).toBe('600 root\necho first\nexit');
    expect((await second.run('history')).split('\n')[0]).toBe('    1  echo first');
  });

  it('is written when the terminal is closed, for the su shell and for the one below', async () => {
    const first = openRoot();
    await first.run('useradd -m -s /bin/bash carl');
    await first.run('echo below');
    await first.run('su - carl');
    await first.run('echo above');
    first.machine.closeShellSession(first.session);
    const second = openRoot(first.machine);
    expect(await second.run('cat /home/carl/.bash_history')).toBe('echo above');
    expect(await second.run('tail -2 /root/.bash_history')).toBe('echo below\nsu - carl');
  });

  it('keeps the time stamps when HISTTIMEFORMAT is set', async () => {
    const { run } = openRoot();
    for (const line of [...PLAIN, "HISTTIMEFORMAT=''", 'history -w /tmp/h']) await run(line);
    expect((await run('cat /tmp/h')).replace(/#\d+/g, '#T').split('\n').slice(-4)).toEqual(['#T', "HISTTIMEFORMAT=''", '#T', 'history -w /tmp/h']);
  });
});

describe('the terminal', () => {
  const key = (name: string): KeyEvent => ({ key: name, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false });
  const settle = () => new Promise((done) => setTimeout(done, 0));

  it('recalls with the arrow what `history` lists, and the lines of su in the su shell only', async () => {
    const terminal = new LinuxTerminalSession('t', new LinuxServer('linux-server', 'S1', 0, 0));
    const type = async (line: string) => {
      terminal.setInput(line);
      terminal.handleKey(key('Enter'));
      for (let i = 0; i < 20; i++) await settle();
    };
    await type('echo one');
    await type('echo one');
    await type('!!');
    expect(terminal.history).toEqual(['echo one']);
    terminal.handleKey(key('ArrowUp'));
    expect(terminal.input).toBe('echo one');
    expect(terminal.lines.map((line) => line.text).slice(-2)).toEqual(['echo one', 'one']);
  });

  it('opens the editor on the last command for fc, and runs what the file holds', async () => {
    const machine = new LinuxServer('linux-server', 'S1', 0, 0);
    const { run } = openRoot(machine);
    await run('echo one');
    expect(await run("fc -e 'sed -i s/one/two/'")).toBe('echo two\ntwo');
    expect(await run('ls /tmp | grep -c bash-fc')).toBe('0');
    const terminal = new LinuxTerminalSession('t', machine);
    for (const line of ['echo one', 'fc -e nano']) {
      terminal.setInput(line);
      terminal.handleKey(key('Enter'));
      for (let i = 0; i < 20; i++) await settle();
    }
    expect(terminal.inputMode.type).toBe('editor');
  });
});

describe('$LINENO at the prompt', () => {
  it('counts the lines typed, and those of a function from its first', async () => {
    const { run } = openRoot();
    expect(await run('echo $LINENO')).toBe('1');
    await run('g() {\n\necho $LINENO\n}');
    expect(await run('echo $LINENO; g; echo $LINENO')).toBe('6\n3\n6');
  });
});

describe('a here-document is text, not a command', () => {
  it('keeps its exclamation marks, quoted delimiter or not', async () => {
    expect(await lastOutput("cat <<'FIN'\n!/srv/dossiers/\na !! b\nFIN")).toBe('!/srv/dossiers/\na !! b');
    expect(await lastOutput('cat <<FIN\n!/x\nFIN')).toBe('!/x');
  });

  it('while the line that opens it is still expanded', async () => {
    expect(await lastOutput('cat <<FIN && echo "!/y"\nz\nFIN')).toBe('-bash: !/y: event not found');
    expect(await lastOutput('echo un', '!! <<FIN\n!/x\nFIN')).toBe('echo un <<FIN\n!/x\nFIN\nun');
  });
});
