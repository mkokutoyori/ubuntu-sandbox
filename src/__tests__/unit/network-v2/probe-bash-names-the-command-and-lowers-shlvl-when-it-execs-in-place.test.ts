/**
 * bash puts `_` in the environment of every external command it finds, and lowers SHLVL when it execs one without forking.
 *
 * Measured on a LinuxPC before the change: `printenv _` printed nothing (exit 1) and `env` listed no `_`; SHLVL reached every
 * external command unchanged, so `bash -c 'printenv SHLVL'` printed 2 where bash 5.2 prints 1 and `env -i bash -c env`
 * printed SHLVL=1; `$_` was bound BEFORE the command ran and kept the export attribute, so a function read its own last
 * argument and `exec printenv _` printed the command's own argument; dash bound `$_` though dash has no such parameter.
 *
 * Authorities, bash 5.2.15 (Debian 5.2.15-2): execute_cmd.c execute_disk_command (put_command_name_into_env, and
 * adjust_shell_level(-1) when CMD_NO_FORK holds outside a pipe and outside SUBSHELL_PIPE), execute_simple_command (the async
 * fork sets CMD_NO_FORK; bind_lastarg after execution unsets the export attribute; execute_null_command binds an empty `_`;
 * `command` without -v/-V is a prefix that keeps the flags), execute_in_subshell (a lone simple command in `( … )` gets
 * CMD_NO_FORK); builtins/evalstring.c should_suppress_fork, should_optimize_fork, can_optimize_connection,
 * optimize_connection_fork, optimize_subshell_command (any signal trapped, EXIT or ERR trapped, a redirection, keep the fork;
 * DEBUG and RETURN do not); subst.c command_substitute (startup_state = 2, parse_and_execute_level = 0);
 * builtins/exec.def (adjust_shell_level(-1) unless -c or SUBSHELL_PAREN, no put_command_name_into_env); variables.c
 * initialize_shell_variables (set_if_not "_"); execute_in_subshell sets SUBSHELL_PAREN alone for `( … )`, clearing
 * SUBSHELL_PIPE, while command_substitute only adds SUBSHELL_COMSUB. dash 0.5.12 expand.c varvalue: no `_` parameter, no SHLVL handling.
 *
 * 19 of the 26 cases fail before the change. Pass either way: the two WITNESSES (a child bash raises SHLVL, a forked command
 * keeps the level of its shell), and five non-regression cases for the rules that KEEP the fork or the export (a redirection,
 * a trailing `||` list, a trapped signal, a pipeline stage, `$_` unexported after a command): before the change nothing was
 * ever lowered or exported, so they held by accident.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

describe('bash names the command and lowers SHLVL when it execs in place', () => {
  let pc: LinuxPC;
  beforeEach(() => {
    pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
    pc.powerOn();
  });

  it('WITNESS: a child bash raises SHLVL', async () => {
    expect(await pc.executeCommand("bash -c 'echo $SHLVL'")).toBe('2');
  });

  it('WITNESS: a command bash -c forks keeps the level of its shell', async () => {
    expect(await pc.executeCommand("bash -c 'printenv SHLVL; true'")).toBe('2');
  });

  it('an external command receives _ set to its full path', async () => {
    expect(await pc.executeCommand('printenv _')).toBe('/usr/bin/printenv');
  });

  it('env lists _ last, after the variables the shell exports', async () => {
    expect(await pc.executeCommand('env | grep -E "^(_|SHLVL)="')).toBe('SHLVL=1\n_=/usr/bin/env');
  });

  it('a PATH prefix decides the path that _ names', async () => {
    expect(await pc.executeCommand('PATH=/usr/bin printenv _')).toBe('/usr/bin/printenv');
  });

  it('a command substitution hands _ to its command', async () => {
    expect(await pc.executeCommand('x=$(printenv _); echo $x')).toBe('/usr/bin/printenv');
  });

  it('the last command of bash -c is exec-ed without a fork and sees SHLVL lowered', async () => {
    expect(await pc.executeCommand("bash -c 'printenv SHLVL'")).toBe('1');
  });

  it('env -i bash -c env: PWD, SHLVL 0 and _', async () => {
    expect(await pc.executeCommand('env -i bash -c env')).toBe('PWD=/home/user\nSHLVL=0\n_=/usr/bin/env');
  });

  it('a redirection keeps the fork', async () => {
    expect(await pc.executeCommand("bash -c 'printenv SHLVL > /tmp/o'; cat /tmp/o")).toBe('2');
  });

  it('the right side of a top-level && is exec-ed in place', async () => {
    expect(await pc.executeCommand("bash -c 'true && printenv SHLVL'")).toBe('1');
  });

  it('a list whose last element is itself an || list keeps the fork', async () => {
    expect(await pc.executeCommand("bash -c 'true; false || printenv SHLVL'")).toBe('2');
  });

  it('a trapped signal keeps the fork, even an ignored one', async () => {
    expect(await pc.executeCommand("bash -c 'trap \"\" INT; printenv SHLVL'")).toBe('2');
  });

  it('a DEBUG trap does not keep the fork', async () => {
    expect(await pc.executeCommand("bash -c 'trap : DEBUG; printenv SHLVL'")).toBe('1');
  });

  it('the last command of a command substitution is exec-ed in place', async () => {
    expect(await pc.executeCommand('echo $(printenv SHLVL)')).toBe('0');
  });

  it('a lone command in ( ) is exec-ed in place, a redirection included', async () => {
    expect(await pc.executeCommand('(printenv SHLVL > /tmp/p); cat /tmp/p; (printenv SHLVL)')).toBe('0\n0');
  });

  it('in ( ), the first command of a list forks and the last does not', async () => {
    expect(await pc.executeCommand('(printenv SHLVL; true); (true; printenv SHLVL)')).toBe('1\n0');
  });

  it('a pipeline stage is never exec-ed in place', async () => {
    expect(await pc.executeCommand('printenv SHLVL | cat')).toBe('1');
  });

  it('( ) clears the pipe flag of its stage, a command substitution in a stage keeps it', async () => {
    expect(await pc.executeCommand('(printenv SHLVL) | cat; echo $(printenv SHLVL) | cat')).toBe('0\n1');
  });

  it('an asynchronous command is exec-ed in its fork; the shell keeps its level', async () => {
    await pc.executeCommand('printenv SHLVL > /tmp/bg &');
    expect(await pc.executeCommand('cat /tmp/bg')).toMatch(/^0\n/);
    expect(await pc.executeCommand('echo $SHLVL')).toBe('1');
  });

  it('command is a prefix: its operand is exec-ed in place and named', async () => {
    expect(await pc.executeCommand("bash -c 'command printenv SHLVL _'")).toBe('1\n/usr/bin/printenv');
  });

  it('exec lowers SHLVL outside ( ), and inside a pipeline stage', async () => {
    expect(await pc.executeCommand("bash -c 'exec printenv SHLVL'; bash -c 'exec printenv SHLVL | cat'; (exec printenv SHLVL)")).toBe('1\n1\n1');
  });

  it('exec does not name the command: the first command sees the _ bash imported', async () => {
    expect(await pc.executeCommand("bash -c 'exec printenv _'")).toBe('/usr/bin/bash');
  });

  it('$_ loses the export attribute once a command has run', async () => {
    expect(await pc.executeCommand("bash -c 'true; exec printenv _'; echo rc=$?")).toBe('rc=1');
  });

  it('$_ is bound after the command: a function reads the previous command\'s last argument', async () => {
    expect(await pc.executeCommand('f() { echo [$_]; }; true x; f a; echo [$_]')).toBe('[x]\n[a]');
  });

  it('an assignment alone binds an empty $_', async () => {
    expect(await pc.executeCommand('true a; x=1; echo [$_]')).toBe('[]');
  });

  it('dash has no $_ parameter and leaves SHLVL alone', async () => {
    expect(await pc.executeCommand("sh -c 'true x; echo [$_]'; sh -c 'printenv SHLVL'")).toBe('[/usr/bin/sh]\n1');
  });
});
