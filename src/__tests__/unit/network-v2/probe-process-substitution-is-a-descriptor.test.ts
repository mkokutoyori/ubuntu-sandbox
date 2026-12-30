/*
 * Probe — the descriptors of a process have names: `<( )` is /dev/fd/63, /dev/stdin is the standard input.
 *
 * Measured first: `echo <(true)` printed /tmp/.psub-63 and the file stayed in /tmp for ever, `echo b | cat /dev/stdin` answered
 * "No such file or directory", /etc/mtab and /proc/mounts were two generated files and /var/run a directory apart from /run.
 *
 * Authority: bash(1), Process Substitution; proc(5) for /proc/self/fd and /proc/self/mounts; the /dev links of
 * systemd-udevd (static-nodes) and the /etc/mtab, /var/run and /var/lock links of the jammy base-files and systemd packages.
 *
 * Discrimination (the probe run on commit 1a619634e): 3 of the 4 cases fall. The one that passes either way is the WITNESS:
 * the text of a substitution already reached the command.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('open descriptors have names', () => {
  it('a process substitution is /dev/fd/63 and leaves nothing on the disk', async () => {
    const before = await run('ls -A /tmp');
    expect(await run('echo <(true) <(true)')).toBe('/dev/fd/63 /dev/fd/62');
    expect(await run('cat <(cat <(echo un) <(echo deux))')).toBe('un\ndeux');
    expect(await run('ls -A /tmp')).toBe(before);
    expect(await run('ls /dev/fd')).toBe('0  1  2');
  });

  it('WITNESS: the text of a substitution reaches the command, both ways', async () => {
    expect(await run('diff <(echo a) <(echo a) && echo pareil')).toBe('pareil');
    await run('echo min | tee >(tr a-z A-Z > /root/maj)');
    expect(await run('cat /root/maj')).toBe('MIN');
  });

  it('/dev/stdin and /dev/fd/0 are the standard input of the command', async () => {
    expect(await run('echo b | cat /dev/stdin')).toBe('b');
    expect(await run("printf 'a\\nb\\n' | grep -c . /dev/fd/0")).toBe('2');
    expect(await run('diff /dev/stdin /etc/hostname < /etc/hostname; echo $?')).toBe('0');
  });

  it('the links that every Ubuntu ships are links', async () => {
    expect(await run('readlink /dev/fd /dev/stdin /dev/stdout /dev/stderr /etc/mtab /proc/mounts /var/run /var/lock')).toBe([
      '/proc/self/fd', '/proc/self/fd/0', '/proc/self/fd/1', '/proc/self/fd/2', '../proc/self/mounts', 'self/mounts', '/run', '/run/lock',
    ].join('\n'));
    expect(await run('head -n 1 /etc/mtab')).toMatch(/^\/dev\/sda1 \/ ext4 /);
  });
});
