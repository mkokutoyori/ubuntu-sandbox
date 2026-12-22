/**
 * A copied set-user-ID binary runs with its owner's effective uid, unless the filesystem is mounted nosuid. Sources read
 * outside the repository: Linux v5.15 fs/exec.c (bprm_fill_uid: S_ISUID sets the euid to the file owner, skipped when
 * path_nosuid()), bash 5.1 shell.c (a shell whose euid differs from its uid sets the euid back to the uid unless -p is
 * given; dash 0.5.11 does the same), coreutils 8.32 src/id.c print_full_info ("uid=%s gid=%s euid=%s groups=..."), whoami.c
 * (getpwuid(geteuid())).
 * Measured before: `cp /usr/bin/bash x; chmod 4755 x` then `./x -p -c id` as a user printed the user's own ids, a setuid
 * copy of cat could not read /etc/shadow, and the audit actor never showed an euid different from its uid.
 * Discriminated with git stash on src/network and src/shell: 3 of the 5 cases fall. Pass either way: the WITNESS that bash
 * without -p drops the privilege, and the nosuid case, both of which the old code got right by never granting it.
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

async function lab(): Promise<LinuxServer> {
  const machine = new LinuxServer('linux-server', 'SRV');
  machine.powerOn();
  await machine.executeCommand('useradd -m camille');
  await machine.executeCommand('cp /usr/bin/bash /var/tmp/.cache-x; chmod 4755 /var/tmp/.cache-x');
  await machine.executeCommand('cp /usr/bin/cat /var/tmp/lire; chmod 4755 /var/tmp/lire');
  return machine;
}

describe('a copied setuid binary runs as its owner', () => {
  it('bash -p keeps the euid of root', async () => {
    const s = await lab();
    expect(await s.executeCommand('su camille -c "/var/tmp/.cache-x -p -c id"')).toBe(
      'uid=1004(camille) gid=1004(camille) euid=0(root) groups=1004(camille)',
    );
  });

  it('WITNESS: bash without -p sets its euid back to its uid', async () => {
    const s = await lab();
    expect(await s.executeCommand('su camille -c "/var/tmp/.cache-x -c id"')).toBe('uid=1004(camille) gid=1004(camille) groups=1004(camille)');
  });

  it('a setuid copy of cat reads /etc/shadow', async () => {
    const s = await lab();
    expect(await s.executeCommand('su camille -c "/var/tmp/lire /etc/shadow" | head -1 | cut -d: -f1')).toBe('root');
    expect(await s.executeCommand('su camille -c "cat /etc/shadow"')).toBe('cat: /etc/shadow: Permission denied');
  });

  it('the interactive privileged shell lasts until exit', async () => {
    const s = await lab();
    await s.executeCommand('su - camille');
    await s.executeCommand('/var/tmp/.cache-x -p');
    expect(await s.executeCommand('whoami; id -u; id -ru')).toBe('root\n0\n1004');
    expect(s.handleExit()).toEqual({ output: 'exit', inSu: true });
    expect(await s.executeCommand('whoami')).toBe('camille');
  });

  it('nosuid takes the privilege away', async () => {
    const s = await lab();
    await s.executeCommand('mkdir /mnt/u; mount -t tmpfs -o nosuid tmpfs /mnt/u; cp /var/tmp/.cache-x /mnt/u/x; chmod 4755 /mnt/u/x');
    expect(await s.executeCommand('su camille -c "/mnt/u/x -p -c id"')).toBe('uid=1004(camille) gid=1004(camille) groups=1004(camille)');
  });
});
