/**
 * A command runs in the environment its shell hands it, and a child shell starts as bash 5.2 / dash 0.5.12 start.
 *
 * Measured on a LinuxPC before the change: the executor merged its own environment under the one the shell passed, so `unset`,
 * `env -i` and `env -u` never reached a child; coreutils chose their quotes from the executor's LANG, not the command's, so
 * `LANG=C mkdir` and `export LANG=C; mkdir` still printed ‘ ’; a child bash never raised SHLVL.
 *
 * Authorities: bash 5.2.15 variables.c (Debian 5.2.15-2) initialize_shell_variables — set_if_not PATH to DEFAULT_PATH_VALUE of
 * config-top.h, TERM to "dumb", HOSTNAME, SHELL from passwd, uidset, set_pwd, adjust_shell_level ("shell level (%d) too high,
 * resetting to 1"); dash 0.5.12 var.c defpathvar; POSIX XBD 8.2 for LC_ALL > LC_CTYPE > LANG; record_bash_diagnostics.py for
 * the oracle bench's environment.
 *
 * 9 of the 11 cases fail before the change. Pass either way: the WITNESS that a UTF-8 locale keeps the curly quotes, and the
 * shell's own UID and HOSTNAME under `env -i` (before, they leaked from the executor; now bash computes them).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

const BASH_DEFAULT_PATH = '/usr/local/bin:/usr/local/sbin:/usr/bin:/usr/sbin:/bin:/sbin:.';
const DASH_DEFAULT_PATH = '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin';

describe('the command environment reaches the child', () => {
  let pc: LinuxPC;
  beforeEach(() => {
    pc = new LinuxPC('linux-pc', 'pc1', 0, 0);
    pc.powerOn();
  });

  it('WITNESS: the machine locale is UTF-8 and mkdir quotes with ‘ ’', async () => {
    expect(await pc.executeCommand('mkdir /proc/x')).toBe('mkdir: cannot create directory ‘/proc/x’: No such file or directory');
  });

  it('a LANG=C prefix gives mkdir the POSIX quotes', async () => {
    expect(await pc.executeCommand('LANG=C mkdir /proc/x')).toBe("mkdir: cannot create directory '/proc/x': No such file or directory");
  });

  it('an exported LC_ALL=C outranks LANG', async () => {
    expect(await pc.executeCommand('export LC_ALL=C; mkdir /proc/x')).toBe("mkdir: cannot create directory '/proc/x': No such file or directory");
  });

  it('env -i empties the environment of a child bash', async () => {
    expect(await pc.executeCommand("env -i FOO=2 bash -c 'echo [$FOO][$LANG][$HOME]'")).toBe('[2][][]');
  });

  it('a variable exported by an earlier command line and then unset is not passed to a child', async () => {
    await pc.executeCommand('export FOO=1');
    expect(await pc.executeCommand("unset FOO; bash -c 'echo [$FOO]'")).toBe('[]');
  });

  it('a child bash without PATH or TERM takes the defaults of variables.c, unexported', async () => {
    expect(await pc.executeCommand("env -i bash -c 'echo [$PATH][$TERM]; printenv PWD SHLVL; printenv PATH TERM; echo rc=$?'")).toBe(`[${BASH_DEFAULT_PATH}][dumb]\n/home/user\n1\nrc=1`);
  });

  it('a child dash without PATH takes defpathvar', async () => {
    expect(await pc.executeCommand("env -i sh -c 'echo [$PATH]'")).toBe(`[${DASH_DEFAULT_PATH}]`);
  });

  it('a #!/bin/sh script started with env -i starts as dash: its PATH, no SHLVL', async () => {
    await pc.executeCommand("printf '#!/bin/sh\\necho [$PATH][$SHLVL]\\n' > /tmp/d.sh; chmod +x /tmp/d.sh");
    expect(await pc.executeCommand('env -i /tmp/d.sh')).toBe(`[${DASH_DEFAULT_PATH}][]`);
  });

  it('every bash raises SHLVL by one', async () => {
    expect(await pc.executeCommand("bash -c 'echo $SHLVL; bash -c \"echo \\$SHLVL\"; true'")).toBe('2\n3');
  });

  it('a shell level of 1000 is reset to 1 with the warning of adjust_shell_level', async () => {
    expect(await pc.executeCommand("SHLVL=999 bash -c 'echo $SHLVL' 2>&1")).toBe('bash: warning: shell level (1000) too high, resetting to 1\n1');
  });

  it('bash computes UID and HOSTNAME itself under env -i', async () => {
    expect(await pc.executeCommand("env -i bash -c 'echo [$UID][$HOSTNAME]'")).toBe('[1000][pc1]');
  });
});
