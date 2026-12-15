/**
 * su - (login) builds the environment the way util-linux 2.39.3 does (login-utils/su-common.c modify_environment/run_shell, lib/logindefs.c logindefs_setenv) and then runs the
 * target's shell as a login shell, so /etc/profile and /etc/profile.d/*.sh are read and the session starts in the home directory.
 * Order measured in the source: keep TERM and clear the rest; set SHELL; PATH from /etc/login.defs (ENV_PATH for a uid other than 0, default /usr/local/bin:/bin:/usr/bin, the
 * last occurrence of a key wins and keys compare case-insensitively); HOME, USER, LOGNAME; then the PAM environment (pam_env reads /etc/environment) overwrites; then the login shell.
 * The stock ENV_SUPATH/ENV_PATH lines are those of /etc/login.defs in ubuntu:24.04 (login 1:4.13+dfsg1-4ubuntu3.2). A non-login su keeps what the caller exported on the same line.
 * Measured before the fix (git stash on LinuxCommandExecutor.ts and LoginDefs.ts): 8 of the 10 cases fail — the profile variable, USER/LOGNAME/HOME/cwd, the PAM PATH, the
 * ENV_PATH key, the stock ENV_PATH, the default PATH, the dropped caller variable with TERM kept, the exported variable a non-login su must keep, and
 * the status of `su -c` with its last line kept apart (util-linux returns the shell's status; the output was cut of its final newline and the status was 0). Pass either way: the
 * caller's environment intact after `su - … -c` (structural: the frame restores it) and the witness that a non-login `su -c` runs as the target in the caller's directory.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('su - reads the login profiles like util-linux 2.39.3', () => {
  let server: LinuxServer;
  beforeEach(async () => {
    server = new LinuxServer('linux-server', 'SRV1');
    await server.executeCommand('useradd -m -s /bin/bash alice');
    await server.executeCommand("printf 'export LAB_SID=ORCL\\nexport PATH=/opt/lab/bin:$PATH\\n' > /etc/profile.d/lab.sh");
  });

  it('runs the login shell: a /etc/profile.d variable, the identity and the home directory', async () => {
    expect(await server.executeCommand(`su - alice -c 'echo "$LAB_SID|$USER|$LOGNAME|$HOME|$(pwd)"'`)).toBe('ORCL|alice|alice|/home/alice|/home/alice');
  });

  it('PATH comes from the PAM environment, then the profile prepends to it', async () => {
    const environment = await server.executeCommand('grep ^PATH= /etc/environment');
    const pamPath = environment.replace(/^PATH="?/, '').replace(/"$/, '');
    expect(pamPath).toContain('/snap/bin');
    expect(await server.executeCommand("su - alice -c 'echo $PATH'")).toBe(`/opt/lab/bin:${pamPath}`);
  });

  it('without a PAM PATH, ENV_PATH of /etc/login.defs decides, last occurrence and any case', async () => {
    await server.executeCommand(': > /etc/environment');
    await server.executeCommand("printf 'ENV_PATH PATH=/first/bin\\nenv_path PATH=\"/second/bin\"\\n' >> /etc/login.defs");
    expect(await server.executeCommand("su - alice -c 'echo $PATH'")).toBe('/opt/lab/bin:/second/bin');
  });

  it('without a PAM PATH, the stock /etc/login.defs of Ubuntu 24.04 gives ENV_PATH', async () => {
    await server.executeCommand(': > /etc/environment');
    expect(await server.executeCommand("su - alice -c 'echo $PATH'")).toBe('/opt/lab/bin:/usr/local/bin:/usr/bin:/bin:/usr/local/games:/usr/games');
  });

  it('without a PAM PATH nor ENV_PATH, PATH is the compiled-in default', async () => {
    await server.executeCommand(': > /etc/environment');
    await server.executeCommand("sed -i '/^ENV_PATH/d' /etc/login.defs");
    expect(await server.executeCommand("su - alice -c 'echo $PATH'")).toBe('/opt/lab/bin:/usr/local/bin:/bin:/usr/bin');
  });

  it('a variable of the caller is dropped, TERM is kept', async () => {
    expect(await server.executeCommand(`export ROOT_ONLY=1 TERM=xterm-probe; su - alice -c 'echo "[$ROOT_ONLY] $TERM"'`)).toBe('[] xterm-probe');
  });

  it('the caller keeps its own environment and directory afterwards', async () => {
    expect(await server.executeCommand(`export ROOT_ONLY=1; cd /tmp; su - alice -c true; echo "$ROOT_ONLY $USER $(pwd)"`)).toBe('1 root /tmp');
  });

  it('su -c returns the status of the command and keeps its last line apart', async () => {
    expect(await server.executeCommand(`su - alice -c 'ls /root'; echo "status=$?"`)).toBe("ls: cannot open directory '/root': Permission denied\nstatus=2");
  });

  it('witness: a non-login su runs as the target in the caller directory', async () => {
    expect(await server.executeCommand(`cd /tmp; su alice -c 'id -un; pwd'`)).toBe('alice\n/tmp');
  });

  it('a non-login su keeps the variables the caller exported and the caller directory', async () => {
    expect(await server.executeCommand(`export ROOT_ONLY=1; cd /tmp; su alice -c 'echo "[$ROOT_ONLY] [$LAB_SID] $(pwd)"'`)).toBe('[1] [] /tmp');
  });
});
