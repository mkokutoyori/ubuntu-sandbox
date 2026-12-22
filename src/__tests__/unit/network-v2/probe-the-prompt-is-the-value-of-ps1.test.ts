/**
 * The prompt of a Linux terminal is what bash makes of PS1.
 *
 * Authority: bash 5.2.15 parse.y (decode_prompt_string, prompt_history_number), eval.c (execute_prompt_command), print_cmd.c
 * (indirection_level_string), subst.c (string_transform, array_transform), general.c (polite_directory_format, trim_pathname);
 * the expected texts were captured on a real bash 5.2.21 in a pseudo terminal, with these same lines.
 *
 * Measured before: the prompt was drawn from fixed parts, so `PS1='x> '` changed nothing, PROMPT_COMMAND never ran, PS2 was
 * always `> `, PS4 was printed raw, `${x@P}`, `${x@A}` and `${x@a}` gave the value back, and `sleep 50 &` made two history lines.
 *
 * Discriminated with git stash: 26 of the 30 cases fall on the parent commit. The four that pass either way are the three
 * witnesses (the skeleton value of PS1, PROMPT_COMMAND once unset, @Q) and `it leaves $? alone`, which held because nothing ran.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxTerminalSession } from '@/terminal/sessions/LinuxTerminalSession';

const ESC = String.fromCharCode(27);

async function promptAfter(...lines: string[]): Promise<string> {
  const machine = new LinuxServer('linux-server', 'S1', 0, 0);
  const session = machine.openShellSession({ user: 'root', readsTerminal: true });
  for (const line of lines) await machine.executeCommandInSession(line, session);
  return machine.shellPromptOf(session);
}

async function outputOf(...lines: string[]): Promise<string> {
  const machine = new LinuxServer('linux-server', 'S1', 0, 0);
  const session = machine.openShellSession({ user: 'root', readsTerminal: true });
  let last = '';
  for (const line of lines) last = await machine.executeCommandInSession(line, session);
  return last.replace(/\n$/, '');
}

describe('PS1 decides the prompt', () => {
  it.each([
    ['witness: the value of ~/.bashrc', ['cd /usr/share'], 'root@S1:/usr/share# '],
    ['plain text', ["PS1='x> '"], 'x> '],
    ['shell, versions, last directory', ['cd /usr/share', "PS1='\\s:\\v:\\V:\\W> '"], 'bash:5.2:5.2.21:share> '],
    ['command and history numbers, jobs', ['true', 'sleep 50 &', "PS1='\\#:\\!:\\j> '"], '4:4:1> '],
    ['unknown and octal escapes', ["PS1='\\w \\$ \\q\\101\\\\ > '"], '~ # \\qA\\ > '],
    ['a substitution, then its status', ["PS1='$(echo hi; false)$?> '"], 'hi1> '],
    ['user, short and full host name', ["PS1='\\u \\h \\H '"], 'root S1 S1 '],
    ['PROMPT_DIRTRIM', ['mkdir -p /srv/a/completions', 'cd /srv/a/completions', 'PROMPT_DIRTRIM=1', "PS1='\\w '"], '.../completions '],
    ['promptvars switched off', ['shopt -u promptvars', "PS1='$HOME '"], '$HOME '],
    ['no trace of its own', ["PS1='$(echo in)> '", 'set -x'], 'in> '],
    ['an empty value', ['PS1='], ''],
  ])('%s', async (_what, lines, expected) => {
    expect(await promptAfter(...lines)).toBe(expected);
  });

  it('carries the colours of the skeleton ~/.bashrc to the terminal, and plain text to the transcript', async () => {
    const terminal = new LinuxTerminalSession('t', new LinuxPC('linux-pc', 'PC1', 0, 0));
    expect(terminal.getStyledPrompt()).toBe(`${ESC}[01;32muser@PC1${ESC}[00m:${ESC}[01;34m~${ESC}[00m$ `);
    expect(terminal.getPrompt()).toBe('user@PC1:~$ ');
    expect(terminal.promptSegmentsOf('user@PC1:~$ ')?.map((segment) => segment.text)).toEqual(['user@PC1', ':', '~', '$ ']);
    expect(terminal.promptSegmentsOf('Password: ')).toBeNull();
  });

  it('reads PS2 for a line left open', async () => {
    const machine = new LinuxServer('linux-server', 'S1', 0, 0);
    const session = machine.openShellSession({ user: 'root', readsTerminal: true });
    expect(machine.continuationPromptOf(session)).toBe('> ');
    await machine.executeCommandInSession("PS2='more: '", session);
    expect(machine.continuationPromptOf(session)).toBe('more: ');
  });
});

describe('PROMPT_COMMAND runs before each prompt', () => {
  it.each([
    ['its output follows the command', ["PROMPT_COMMAND='echo [$?]'", '(exit 3)'], '[3]'],
    ['an array runs in order', ["PROMPT_COMMAND=('echo one' 'echo two')"], 'one\ntwo'],
    ['it leaves $? alone', ["PROMPT_COMMAND='false'", 'true', 'echo $?'], '0'],
    ['it acts on the shell itself', ["PROMPT_COMMAND='cd /tmp; Z=5'", 'echo $PWD $Z'], '/tmp 5'],
    ['witness: nothing once unset', ["PROMPT_COMMAND='echo x'", 'unset PROMPT_COMMAND', 'echo y'], 'y'],
  ])('%s', async (_what, lines, expected) => {
    expect(await outputOf(...lines)).toBe(expected);
  });
});

describe('the neighbours of the prompt', () => {
  it.each([
    ['PS4 is decoded', ["PS4='+\\u '", 'set -x', ': a'], '+root : a'],
    ['PS4 repeats its first character at each level', ['set -x', 'eval "echo a"'], "+ eval 'echo a'\n++ echo a\na"],
    ['a substitution traces one level deeper', ['set -x', 'echo $(echo in)'], '++ echo in\n+ echo in\nin'],
    ['$? after a substitution', ['echo $(false)$? $(true)$?'], '1 0'],
    ['@P', ["x='\\u:\\W'", 'echo "${x@P}"'], 'root:~'],
    ['@a', ['declare -ir n=4; declare -A h=([k]=v)', 'echo "${n@a} ${h[@]@a} ${PATH@a} [${nope@a}]"'], 'ir A x []'],
    ['@A of a scalar', ['declare -ir n=4; y=5', 'echo "${n@A} ${y@A}"'], "declare -ir n='4' y='5'"],
    ['@A of an array', ['a=(1 "b c")', 'echo "${a@A} ${a[@]@A}"'], `declare -a a='1' declare -a a=([0]="1" [1]="b c")`],
    ['@A of the positional parameters', ['set -- p "q r"', 'echo "${@@A}"'], "set -- 'p' 'q r'"],
    ['@K and @k of an array', ['a=(1 "b c")', 'echo "${a[@]@K}"; printf "<%s>" "${a[@]@k}"'], '0 "1" 1 "b c"\n<0><1><1><b c>'],
    ['a background job is one history line', ['sleep 50 &', 'history'], '    1  sleep 50 &\n    2  history'],
    ['witness: @Q', ['set -- p "q r"', 'echo "${@@Q}"'], "'p' 'q r'"],
  ])('%s', async (_what, lines, expected) => {
    expect(await outputOf(...lines)).toBe(expected);
  });
});
