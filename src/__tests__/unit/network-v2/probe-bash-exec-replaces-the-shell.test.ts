/**
 * `exec COMMAND` replaces the shell: nothing after it runs, the EXIT trap is lost with the image, and a failed exec ends a
 * non-interactive shell or any subshell.
 *
 * Measured on a LinuxPC before the change: `exec` ran its command as `command` does and the shell carried on, so
 * `bash -c 'exec echo a; echo b'` printed `a` and `b`, a script went on past `exec`, the EXIT trap fired after
 * `exec true`; `exec nosuch` printed `nosuch: command not found` and the next command ran; `exec /etc/passwd` and a
 * directory printed one line and carried on with status 0; `-c`, `-l`, `-a name`, `--help` and an unknown option were each
 * taken for the command (`-c: command not found`); `$(exec nosuch; echo inner)` captured the error text as its value.
 *
 * Authorities, bash 5.2.15 (Debian 5.2.15-2; patches 16 to 21 up to the announced 5.2.21 do not touch these files):
 * builtins/exec.def exec_builtin (internal_getopt "cla:", CASE_HELPOPT, builtin_usage and EX_USAGE; no operand is success
 * and the redirections stay; restricted after the options; search_for_command unless the name has a slash, else file_isdir
 * gives "%s: cannot execute: %s" with EISDIR and status 126, else sh_notfound "%s: not found" and 127; full_pathname;
 * after shell_execve a non-executable file adds "%s: cannot execute: %s"; failed_exec exits when subshell_environment is
 * set or the shell is not interactive and execfail is unset); execute_cmd.c shell_execve (file_isdir: "%s: Is a
 * directory", executable_file == 0: file_error, 127 for ENOENT and 126 otherwise); builtins/bashgetopt.c internal_getopt
 * (ISHELP, "--", sh_invalidopt "%s: invalid option", sh_needarg "%s: option requires an argument"); builtins/common.h
 * CASE_HELPOPT and help.def builtin_help ("%s: %s" with the short doc, then the long doc, status 2); general.c
 * full_pathname and lib/sh/makepath.c sh_makepath (MP_DOCWD | MP_RMDOT: the working directory, one leading "./" dropped).
 *
 * 27 of the 30 cases fail before the change. Pass either way: the WITNESS (`exec printenv HOME` prints the variable), and
 * two non-regression cases, `exec` with only a redirection (applyExecRedirections) and the restricted `exec ls` refusal.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

describe('bash exec replaces the shell', () => {
  let pc: LinuxPC;
  beforeEach(() => {
    pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
    pc.powerOn();
  });

  it('WITNESS: exec runs its command', async () => {
    expect(await pc.executeCommand("bash -c 'exec printenv HOME'")).toBe('/home/user');
  });

  it('nothing after a successful exec runs', async () => {
    expect(await pc.executeCommand("bash -c 'exec echo a; echo b'")).toBe('a');
  });

  it('the shell ends with the status of the command it became', async () => {
    expect(await pc.executeCommand("bash -c 'exec false; echo b'; echo rc=$?")).toBe('rc=1');
  });

  it('a script stops at exec', async () => {
    expect(await pc.executeCommand("printf 'exec echo s1\\necho s2\\n' > /tmp/e.sh; bash /tmp/e.sh")).toBe('s1');
  });

  it('exec inside a function ends the whole shell', async () => {
    expect(await pc.executeCommand("bash -c 'f() { exec printenv HOME; echo in-f; }; f; echo after'")).toBe('/home/user');
  });

  it('the EXIT trap is lost with the image', async () => {
    expect(await pc.executeCommand("bash -c 'trap \"echo bye\" EXIT; exec true'; echo rc=$?")).toBe('rc=0');
  });

  it('a command not found ends a non-interactive shell with 127', async () => {
    expect(await pc.executeCommand("bash -c 'exec nosuch; echo after'; echo rc=$?"))
      .toBe('bash: line 1: exec: nosuch: not found\nrc=127');
  });

  it('a failed exec exits through exit_shell, so the EXIT trap runs', async () => {
    expect(await pc.executeCommand("bash -c 'trap \"echo bye\" EXIT; exec nosuch'"))
      .toBe('bash: line 1: exec: nosuch: not found\nbye');
  });

  it('execfail keeps a non-interactive shell alive', async () => {
    expect(await pc.executeCommand("bash -c 'shopt -s execfail; exec nosuch; echo after $?'"))
      .toBe('bash: line 1: exec: nosuch: not found\nafter 127');
  });

  it('an interactive shell survives a failed exec', async () => {
    expect(await pc.executeCommand('exec nosuch; echo rc=$?')).toBe('bash: exec: nosuch: not found\nrc=127');
  });

  it('a subshell ends at a failed exec, even when interactive', async () => {
    expect(await pc.executeCommand('(exec nosuch; echo after); echo rc=$?')).toBe('bash: exec: nosuch: not found\nrc=127');
  });

  it('a command substitution ends at a failed exec and its error goes to stderr', async () => {
    expect(await pc.executeCommand("bash -c 'x=$(exec nosuch; echo inner); echo outer[$x]'"))
      .toBe('bash: line 1: exec: nosuch: not found\nouter[]');
  });

  it('a missing path is a file error with 127 and no second line', async () => {
    expect(await pc.executeCommand("bash -c 'exec /nosuch; echo after'; echo rc=$?"))
      .toBe('bash: line 1: /nosuch: No such file or directory\nrc=127');
  });

  it('a relative path is reported as its full pathname', async () => {
    expect(await pc.executeCommand("bash -c 'exec ./nosuch'")).toBe('bash: line 1: /home/user/nosuch: No such file or directory');
  });

  it('a file without the execute bit is refused twice with 126', async () => {
    expect(await pc.executeCommand("bash -c 'exec /etc/passwd; echo after'; echo rc=$?")).toBe([
      'bash: line 1: /etc/passwd: Permission denied',
      'bash: line 1: exec: /etc/passwd: cannot execute: Permission denied',
      'rc=126',
    ].join('\n'));
  });

  it('a directory path is refused twice with 126', async () => {
    expect(await pc.executeCommand("mkdir -p /tmp/dd; bash -c 'exec /tmp/dd'; echo rc=$?")).toBe([
      'bash: line 1: /tmp/dd: Is a directory',
      'bash: line 1: exec: /tmp/dd: cannot execute: Is a directory',
      'rc=126',
    ].join('\n'));
  });

  it('a name not in PATH that is a directory cannot be executed', async () => {
    expect(await pc.executeCommand("mkdir -p /tmp/zdir; cd /tmp; bash -c 'exec zdir'; echo rc=$?"))
      .toBe('bash: line 1: exec: zdir: cannot execute: Is a directory\nrc=126');
  });

  it('an unknown option prints the usage with status 2', async () => {
    expect(await pc.executeCommand("bash -c 'exec -x ls'; echo rc=$?")).toBe([
      'bash: line 1: exec: -x: invalid option',
      'exec: usage: exec [-cl] [-a name] [command [argument ...]] [redirection ...]',
      'rc=2',
    ].join('\n'));
  });

  it('-a without its argument prints the usage with status 2', async () => {
    expect(await pc.executeCommand("bash -c 'exec -a'; echo rc=$?")).toBe([
      'bash: line 1: exec: -a: option requires an argument',
      'exec: usage: exec [-cl] [-a name] [command [argument ...]] [redirection ...]',
      'rc=2',
    ].join('\n'));
  });

  it('--help prints the long help with status 2', async () => {
    expect(await pc.executeCommand("bash -c 'exec --help' | head -2; echo rc=${PIPESTATUS[0]}")).toBe([
      'exec: exec [-cl] [-a name] [command [argument ...]] [redirection ...]',
      '    Replace the shell with the given command.',
      'rc=2',
    ].join('\n'));
  });

  it('-c runs the command with an empty environment', async () => {
    expect(await pc.executeCommand("bash -c 'exec -c printenv'; echo rc=$?")).toBe('rc=0');
  });

  it('-a NAME is an option, not the command', async () => {
    expect(await pc.executeCommand("bash -c 'exec -a foo printenv HOME'")).toBe('/home/user');
  });

  it('-- ends the options', async () => {
    expect(await pc.executeCommand("bash -c 'exec -- echo dd; echo z'")).toBe('dd');
  });

  it('options without a command keep the redirections, as exec alone does', async () => {
    expect(await pc.executeCommand("bash -c 'exec -c >/tmp/ec; echo hi'; cat /tmp/ec")).toBe('hi');
  });

  it('non-regression: exec with only a redirection rewires the shell', async () => {
    expect(await pc.executeCommand("bash -c 'exec >/tmp/eo; echo hi'; cat /tmp/eo")).toBe('hi');
  });

  it('a restricted shell takes exec with options and no command', async () => {
    expect(await pc.executeCommand("bash -r -c 'exec -c; echo rc=$?'")).toBe('rc=0');
  });

  it('non-regression: a restricted shell refuses exec COMMAND', async () => {
    expect(await pc.executeCommand("bash -r -c 'exec ls'; echo rc=$?")).toBe('bash: line 1: exec: restricted\nrc=1');
  });

  it('a pipeline stage ends at a failed exec, the shell goes on', async () => {
    expect(await pc.executeCommand("bash -c 'exec nosuch | cat; echo after'")).toBe('bash: line 1: exec: nosuch: not found\nafter');
  });

  it('trap --help answers through the same option scanner', async () => {
    expect(await pc.executeCommand('trap --help | head -1')).toBe('trap: trap [-lp] [[arg] signal_spec ...]');
  });

  it('mapfile -d without its argument is refused by the scanner', async () => {
    expect(await pc.executeCommand('mapfile -d; echo rc=$?')).toBe([
      'bash: mapfile: -d: option requires an argument',
      'mapfile: usage: mapfile [-d delim] [-n count] [-O origin] [-s count] [-t] [-u fd] [-C callback] [-c quantum] [array]',
      'rc=2',
    ].join('\n'));
  });
});
