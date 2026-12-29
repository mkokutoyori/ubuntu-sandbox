/**
 * A command looks an account up once, and a permission check reads no file at all: a process carries its credentials, and `ls`, `ps` and `tar` keep the names they have already found.
 * Measured by counting the openings of /etc/passwd and /etc/group during one command. Before: 574 for `ls -l /etc`, 1822 for `tar tvf` of /etc, 277 for `ps`, 20 for `find`, 22 for `cat /etc/hostname`; half of the time of `ls -l` went there. An audit rule on /etc/group also logged a reading for every `cat` of any file.
 * Discrimination (this file against the sources of the parent commit, f0a9fd29f): 7 of 9 cases fall. Pass either way: `id opens the group file` (witness that the counter counts) and `an edited account file is followed by the very next command` (non-regression: the credentials still follow /etc/group).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import type { LinuxCommandExecutor } from '@/network/devices/linux/LinuxCommandExecutor';

let server: LinuxServer;
const run = (command: string) => server.executeCommand(command);
const executor = (): LinuxCommandExecutor => (server as unknown as { executor: LinuxCommandExecutor }).executor;

async function openings(command: string, path: string): Promise<number> {
  let count = 0;
  const stop = executor().vfs.onRead((read) => { if (read === path) count += 1; });
  await run(command);
  stop();
  return count;
}

beforeEach(() => { server = new LinuxServer('linux-server', 'SRV'); });

describe('a command looks an account up once', () => {
  it.each([
    ['ls -l /etc', '/etc/passwd', 6],
    ['ls -l /etc', '/etc/group', 6],
    ['tar tvf /tmp/e.tar', '/etc/passwd', 6],
    ['ps -eo pid,user,group,supgrp', '/etc/group', 20],
    ['find /etc -name "*.conf"', '/etc/group', 0],
    ['cat /etc/hostname', '/etc/group', 0],
  ])('%s opens %s at most %i times', async (command, path, most) => {
    await run('cd / && tar cf /tmp/e.tar etc');
    expect(await openings(command, path)).toBeLessThanOrEqual(most);
  });

  it('id opens the group file (witness)', async () => {
    expect(await openings('id', '/etc/group')).toBeGreaterThan(0);
  });

  it('the permission check of a file is not an audited reading of /etc/group', async () => {
    await run('systemctl start auditd; auditctl -w /etc/group -p r -k groups');
    await run('cat /etc/hostname; ls /etc');
    expect(await run("ausearch -k groups --format raw 2>&1 | grep -c 'comm=.cat.'")).toBe('0');
    await run('cat /etc/group');
    expect(await run("ausearch -k groups --format raw 2>&1 | grep -c 'comm=.cat.'")).toBe('1');
  });

  it('an edited account file is followed by the very next command', async () => {
    await run('useradd -m camille; echo secret > /srv/note; chgrp audio /srv/note; chmod 640 /srv/note');
    const asCamille = () => run('sudo -u camille cat /srv/note 2>&1');
    expect(await asCamille()).toContain('Permission denied');
    await run("sed -i 's/^audio:.*/&camille/' /etc/group");
    expect((await asCamille()).trim()).toBe('secret');
    expect(await run('ls -l /srv/note')).toContain(' root audio ');
    await run("sed -i 's/^audio:/sons:/' /etc/group");
    expect(await run('ls -l /srv/note')).toContain(' root sons ');
  });
});
