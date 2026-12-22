/**
 * What belongs to one bash process stays in it, and only the environment passes to a child.
 *
 * Authority: bash 5.2.15 sources. variables.c initialize_shell_variables: a child reads functions from BASH_FUNC_name%% whose value
 * starts with "() {"; print_cmd.c named_function_string gives that value; builtins/declare.def and builtins/setattr.def give the
 * listings and the refusals; execute_cmd.c execute_intern_function refuses to redefine a readonly function.
 *
 * Measured before: every terminal of a machine shared one alias table and one function table, a su shell and a script read the
 * caller's, `export -f` had no effect, and arrays, attributes, positional parameters and descriptors were lost at the end of
 * each typed line.
 *
 * Discriminated with git stash: 30 of 42 cases fall. The 12 others pass either way: the five named "witness"; a closed descriptor
 * and an unset array (nothing survived the line at all); `bash -c` and an alias (aliases are off in a non-interactive shell); the
 * child, the script and the new body of an exported function (every function leaked into every child); `export -p` listing no
 * BASH_FUNC variable (there was none).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

function machine(): LinuxServer {
  return new LinuxServer('linux-server', 'S1', 0, 0);
}

async function type(server: LinuxServer, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await server.executeCommand(line);
  return last.trim();
}

describe('two terminals are two shells', () => {
  it.each([
    ['an alias', "alias zz='echo ALIAS'", 'zz', 'ALIAS', 'bash: zz: command not found'],
    ['a function', 'ff() { echo FUNC; }', 'ff', 'FUNC', 'bash: ff: command not found'],
    ['an array', 'arr=(a b)', 'echo [${arr[1]}]', '[b]', '[]'],
    ['positional parameters', 'set -- p1 p2', 'echo $# $2', '2 p2', '0'],
    ['a disabled builtin', 'enable -n pwd', 'enable -n', 'enable -n pwd', ''],
    ['witness: a shell variable', 'v=1', 'echo [$v]', '[1]', '[]'],
  ])('%s', async (_what, define, read, here, elsewhere) => {
    const server = machine();
    const a = server.openShellSession({ user: 'root' });
    const b = server.openShellSession({ user: 'root' });
    await server.executeCommandInSession(define, a);
    expect((await server.executeCommandInSession(read, a)).trim()).toBe(here);
    expect((await server.executeCommandInSession(read, b)).trim()).toBe(elsewhere);
  });
});

describe('from one typed line to the next', () => {
  it.each([
    ['an associative array', ['declare -A m=([k]=v)', 'echo ${m[k]}'], 'v'],
    ['the integer attribute', ['declare -i n', 'n=3+4', 'echo $n'], '7'],
    ['a readonly variable', ['readonly r=1', 'r=2; echo $r'], 'bash: r: readonly variable'],
    ['a name reference', ['t=x; declare -n ref=t', 'ref=y', 'echo $t'], 'y'],
    ['a shifted parameter', ['set -- a b c', 'shift', 'echo $1 $#'], 'b 2'],
    ['a descriptor open for writing', ['exec 5>/tmp/five', 'echo w >&5', 'cat /tmp/five'], 'w'],
    ['a descriptor open for reading', ['echo one > /tmp/in; exec 6</tmp/in', 'read -u 6 x', 'echo $x'], 'one'],
    ['a closed descriptor', ['exec 5>/tmp/five', 'exec 5>&-', 'echo w >&5'], 'bash: 5: Bad file descriptor'],
    ['the standard output of the shell', ['exec 1>/tmp/out', 'echo hidden', 'exec 1>/dev/tty', 'cat /tmp/out'], 'hidden'],
    ['an unset array', ['a=(1 2)', 'unset a', 'echo [${a[1]}]'], '[]'],
    ['witness: an exported scalar', ['export E=1', 'printenv E'], '1'],
  ])('%s', async (_what, lines, expected) => {
    expect(await type(machine(), ...lines)).toBe(expected);
  });

  it('a redirected standard output shows nothing until the terminal is reopened', async () => {
    const server = machine();
    await server.executeCommand('exec 1>/tmp/out');
    expect(await server.executeCommand('echo hidden')).toBe('');
    expect(await server.executeCommand('hostname')).toBe('');
    await server.executeCommand('exec 1>/dev/tty');
    expect((await server.executeCommand('echo shown')).trim()).toBe('shown');
  });
});

describe('a child shell receives the environment only', () => {
  const caller = "ff() { echo FUNC; }; alias zz='echo ALIAS'";
  it.each([
    ['bash -c does not see a function', [caller, 'bash -c ff'], 'bash: line 1: ff: command not found'],
    ['bash -c does not see an alias', [caller, 'bash -c zz'], 'bash: line 1: zz: command not found'],
    ['a script does not see a function', [caller, 'echo ff > /tmp/s.sh', 'bash /tmp/s.sh'], '/tmp/s.sh: line 1: ff: command not found'],
    ['env bash keeps the line of the child', ['env bash -c zork'], 'bash: line 1: zork: command not found'],
    ['bash -c does not change the caller', [caller, 'bash -c "ff() { echo OTHER; }"', 'ff'], 'FUNC'],
    ['witness: a subshell sees both', [caller, '(ff)'], 'FUNC'],
    ['witness: a sourced file runs in the shell', [caller, 'echo ff > /tmp/s.sh', '. /tmp/s.sh'], 'FUNC'],
  ])('%s', async (_what, lines, expected) => {
    expect(await type(machine(), ...lines)).toBe(expected);
  });

  it('a su shell starts without the caller functions and aliases, and gives them back', async () => {
    const server = machine();
    await type(server, caller, 'su');
    expect(await type(server, 'ff')).toBe('bash: ff: command not found');
    expect(await type(server, 'zz')).toBe('bash: zz: command not found');
    await server.executeCommand('exit');
    expect(await type(server, 'ff')).toBe('FUNC');
  });

  it('an interactive su shell reads ~/.bashrc', async () => {
    const server = machine();
    await type(server, `echo "alias qq='echo RC'" >> ~/.bashrc`, 'su');
    expect(await type(server, 'qq')).toBe('RC');
  });
});

describe('export -f', () => {
  const define = 'g() { local a=1; if true; then echo $a; fi; for i in 1 2; do echo $i; done; }';
  it.each([
    ['the child runs the function', [`${define}; export -f g`, 'bash -c g'], '1\n1\n2'],
    ['a script runs it too', [`${define}; export -f g`, 'echo g > /tmp/s.sh', 'bash /tmp/s.sh'], '1\n1\n2'],
    ['the value in the environment', ['f() { echo A; }; export -f f', "printenv 'BASH_FUNC_f%%'"], '() {  echo A\n}'],
    ['a new body is exported again', ['f() { echo A; }; export -f f', 'f() { echo B; }', 'bash -c f'], 'B'],
    ['export -nf withdraws it', ['f() { echo A; }; export -f f', 'export -nf f', 'bash -c f'], 'bash: line 1: f: command not found'],
    ['dash does not read it', ['f() { echo A; }; export -f f', 'sh -c f'], 'sh: line 1: f: command not found'],
    ['set does not show the variable', ['f() { echo A; }; export -f f', 'export -p | grep -c FUNC_'], '0'],
    ['env -i drops it', ['f() { echo A; }; export -f f', 'env -i bash -c f'], 'bash: line 1: f: command not found'],
    ['declare -F names the attribute', ['f() { echo A; }; export -f f', 'declare -F'], 'declare -fx f'],
    ['a name with a slash', ['a/b() { :; }', 'export -f a/b'], 'bash: export: a/b: cannot export'],
    ['witness: a name that is no function', ['export -f nope'], 'bash: export: nope: not a function'],
  ])('%s', async (_what, lines, expected) => {
    expect(await type(machine(), ...lines)).toBe(expected);
  });
});

describe('a readonly function', () => {
  it.each([
    ['is not redefined', 'f() { echo B; }', 'bash: f: readonly function'],
    ['is not unset', 'unset -f f', 'bash: unset: f: cannot unset: readonly function'],
    ['does not lose the attribute', 'declare -f +r f', 'bash: declare: f: readonly function'],
    ['is listed with it', 'readonly -f', 'f () \n{ \n    echo A\n}\ndeclare -fr f'],
  ])('%s', async (_what, line, expected) => {
    expect(await type(machine(), 'f() { echo A; }; readonly -f f', line)).toBe(expected);
  });
});
