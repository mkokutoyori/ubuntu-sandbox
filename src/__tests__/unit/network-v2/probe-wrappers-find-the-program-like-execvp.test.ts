/**
 * Probe: a command that runs another (env, nice, timeout, stdbuf, find -exec, xargs, ip netns exec) finds the
 * program in the PATH of the command, as execvp does, and runs a script it finds there.
 *
 * Authority: glibc 2.39 posix/execvpe.c (a name without '/' is tried in each PATH element, CS_PATH
 * "/bin:/usr/bin" when PATH is unset — sysdeps/unix/confstr.h —, EACCES is remembered and the search goes
 * on, EACCES is reported only when nothing could be executed), coreutils 9.4 src/env.c, nice.c, timeout.c,
 * stdbuf.c (after execvp: status 127 for ENOENT, 126 otherwise; env alone adds "use -[v]S to pass options in
 * shebang lines" for ENOENT on a name holding a space), findutils 4.9.0 find/exec.c (the child prints
 * "find: 'p': strerror" and _exit(1)), iproute2 6.1.0 lib/exec.c ("exec of \"%s\" failed: %s", status 1).
 *
 * Measured before the fix: a wrapper asked execvp only about a name holding a '/', and for a bare name it ran
 * the command and then read its output: env, stdbuf and find took any status 127 whose text said "not found"
 * for their own failure, so `stdbuf -oL bash -c nosuch` blamed bash itself, nice, timeout and ip netns exec
 * printed bash's message for a program they had failed to execute, and a mode 644 file was "No such file or
 * directory". The synchronous dispatcher, which every wrapper uses, ran a script only from a path holding a
 * '/', so a #! script on the PATH ran from the shell but from none of them, and the script lookup read the
 * PATH of the shell, never the one given to the command (`PATH=/opt/b:$PATH hz`, `env PATH=… hz`). Once it
 * read the right PATH, it still took the first file found, so a mode 644 copy earlier in the PATH answered
 * "Permission denied" where execvp, and bash, go on to the executable one.
 * 15 of the 20 cases fall on the base. Pass either way: the two WITNESSES (the script runs from the shell, the
 * other one is not found outside its PATH), and three failures whose text was already right — `env nosuch`
 * and `env "no such"` (the old read-back caught them), `env -i ls -d /` (a command of the simulator is found
 * whatever the PATH, with CS_PATH or without).
 */
import { describe, it, expect } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

async function machineWithScripts(): Promise<LinuxPC> {
  const pc = new LinuxPC('PC1', 0, 0);
  await pc.executeCommand(`printf '#!/bin/sh\\necho hi "$@"\\n' > /tmp/hy`);
  await pc.executeCommand('sudo cp /tmp/hy /usr/local/bin/hy; sudo chmod 755 /usr/local/bin/hy');
  await pc.executeCommand('sudo mkdir -p /opt/b; sudo cp /tmp/hy /opt/b/hz; sudo chmod 755 /opt/b/hz');
  return pc;
}

describe('a wrapper finds its program in the PATH, as execvp does', () => {
  it('WITNESS: the script on the PATH runs from the shell', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('hy a; echo rc=$?')).toBe('hi a\nrc=0');
  });

  it('WITNESS: a script outside the PATH is not found', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('hz a; echo rc=$?')).toBe('bash: hz: command not found\nrc=127');
  });

  for (const wrapper of ['env', 'nice', 'timeout 5', 'stdbuf -oL']) {
    it(`${wrapper} runs the script it finds on the PATH`, async () => {
      const pc = await machineWithScripts();
      expect(await pc.executeCommand(`${wrapper} hy a; echo rc=$?`)).toBe('hi a\nrc=0');
    });
  }

  it('find -exec runs the script it finds on the PATH', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('find /tmp -maxdepth 0 -exec hy {} \\;')).toBe('hi /tmp');
  });

  it('xargs runs the script it finds on the PATH', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('echo a | xargs hy')).toBe('hi a');
  });

  it('a PATH given to the command is the one searched', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('PATH=/opt/b:$PATH hz a; echo rc=$?')).toBe('hi a\nrc=0');
  });

  it('a PATH given by env is the one its execvp searches', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env PATH=/opt/b:/usr/bin hz a; echo rc=$?')).toBe('hi a\nrc=0');
  });

  it('timeout reports the program it could not run', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('timeout 5 nosuch; echo rc=$?')).toBe('timeout: failed to run command ‘nosuch’: No such file or directory\nrc=127');
  });

  it('nice reports the program it could not run', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('nice nosuch; echo rc=$?')).toBe('nice: ‘nosuch’: No such file or directory\nrc=127');
  });

  it('sudo ip netns exec reports the program it could not run', async () => {
    const pc = await machineWithScripts();
    await pc.executeCommand('sudo ip netns add ns1');
    expect(await pc.executeCommand('sudo ip netns exec ns1 nosuch; echo rc=$?')).toBe('exec of "nosuch" failed: No such file or directory\nrc=1');
  });

  it('stdbuf does not take the failure of its child for its own', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('stdbuf -oL bash -c nosuch; echo rc=$?')).toBe('bash: line 1: nosuch: command not found\nrc=127');
  });

  it('find -exec does not take the failure of its child for its own', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('find /tmp -maxdepth 0 -exec bash -c nosuch \\;')).toBe('bash: line 1: nosuch: command not found');
  });

  it('a file found without the execute bit is EACCES, status 126', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env PATH=/tmp hy; echo rc=$?')).toBe('env: ‘hy’: Permission denied\nrc=126');
  });

  it('a file without the execute bit does not hide an executable one further on the PATH', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env PATH=/tmp:/usr/local/bin hy a; echo rc=$?')).toBe('hi a\nrc=0');
  });

  it('env reports a program it cannot find', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env nosuch; echo rc=$?')).toBe('env: ‘nosuch’: No such file or directory\nrc=127');
  });

  it('env hints at -S for a name holding a space', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env "no such"; echo rc=$?')).toBe('env: ‘no such’: No such file or directory\nenv: use -[v]S to pass options in shebang lines\nrc=127');
  });

  it('env -i runs a command of the system', async () => {
    const pc = await machineWithScripts();
    expect(await pc.executeCommand('env -i ls -d /; echo rc=$?')).toBe('/\nrc=0');
  });
});
