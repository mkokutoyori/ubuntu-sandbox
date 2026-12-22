/**
 * A script run as a program is a child process: the directory it moves to
 * is its own, and the shell that started it stays where it was (fork(2):
 * the child gets a copy of the working directory; bash(1), COMMAND
 * EXECUTION ENVIRONMENT: "changes made by the subshell cannot affect the
 * shell's execution environment").
 *
 * Measured before: a script reached by its path or through PATH and
 * holding `cd DIR` followed by any external command left the interactive
 * shell in DIR.
 *
 * Discrimination (worktree of the parent commit): 8 of 10 cases fall. Pass
 * either way: the WITNESS (`source` does move the shell) and `bash -c`,
 * which takes the synchronous path, where the directory was given back.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

describe('the working directory of a script', () => {
  let server: LinuxServer;
  const run = async (line: string): Promise<string> => (await server.executeCommand(line)).trim();

  beforeEach(async () => {
    server = new LinuxServer('linux-server', 'srv', 0, 0);
    await run('printf "#!/bin/bash\\ncd /tmp\\nls > /dev/null\\npwd\\n" > /usr/local/sbin/moves');
    await run('chmod 755 /usr/local/sbin/moves; cd /var/log');
  });

  it.each([
    ['through PATH', 'moves'],
    ['by its path', '/usr/local/sbin/moves'],
    ['by the interpreter', 'bash /usr/local/sbin/moves'],
    ['under sudo', 'sudo moves'],
    ['with -c', `bash -c 'cd /tmp; ls > /dev/null; pwd'`],
    ['on a line of commands', 'true; moves'],
    ['in a substitution', 'echo "$(moves)"'],
  ])('%s, the caller stays where it was', async (_name, line) => {
    expect(await run(line)).toBe('/tmp');
    expect(await run('pwd')).toBe('/var/log');
  });

  it('the rest of the line runs in the directory of the caller', async () => {
    expect(await run('moves > /dev/null; pwd')).toBe('/var/log');
    expect(await run('moves | cat; ls -d syslog')).toBe('/tmp\nsyslog');
  });

  it('a script that calls another keeps its own', async () => {
    await run('printf "#!/bin/bash\\ncd /etc\\nmoves\\npwd\\nls -d passwd\\n" > /usr/local/sbin/outer; chmod 755 /usr/local/sbin/outer');
    expect(await run('outer')).toBe('/tmp\n/etc\npasswd');
    expect(await run('pwd')).toBe('/var/log');
  });

  it('WITNESS: source runs in the shell itself and moves it', async () => {
    expect(await run('source /usr/local/sbin/moves')).toBe('/tmp');
    expect(await run('pwd')).toBe('/tmp');
  });
});
