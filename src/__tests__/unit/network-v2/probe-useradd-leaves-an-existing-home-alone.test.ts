/**
 * `useradd -m` creates the home only when it does not exist yet; an existing
 * directory keeps its owner and its mode, receives nothing from /etc/skel,
 * and useradd says so on two warning lines, exit status 0.
 *
 * AUTHORITY: shadow 4.8.1 (the version Ubuntu 22.04 ships), src/useradd.c:
 * create_home() does mkdir/chown/chmod(HOME_MODE) inside
 * `if (access (prefix_user_home, F_OK) != 0)` only, and main() prints
 * "%s: warning: the home directory %s already exists.\n%s: Not copying any
 * file from skel directory into it.\n" when home_added stays false.
 *
 * MEASURED BEFORE THE FIX (git stash of src/network): 2 of the 4 cases fall.
 * An existing /home/oracle owned by root was chmod-ed to HOME_MODE 0750 and
 * kept root:root, so the account could no longer enter its own home: the
 * Oracle/RMAN tutorial of the Lumiere lab broke on `ls /home/oracle/scripts`
 * (Permission denied) once the 0750 HOME_MODE arrived; useradd printed
 * nothing.
 * Pass either way: the WITNESS (a home that does not exist is created with
 * HOME_MODE and handed to the account), and the skel case, by accident on
 * the base: the copy of /etc/skel was attempted as the new account into the
 * directory just turned root 0750, and the permission check refused it.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';

let server: LinuxServer;

beforeEach(async () => {
  EquipmentRegistry.getInstance().clear();
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
  await server.executeCommand('groupadd -g 54321 oinstall');
});

const modeAndOwner = async (path: string): Promise<string> =>
  (await server.executeCommand(`stat -c '%A %U:%G' ${path}`)).trim();

describe('useradd -m and an existing home', () => {
  it('WITNESS: a home that does not exist is created with HOME_MODE and handed to the account', async () => {
    await server.executeCommand('useradd -u 54321 -g oinstall -m -d /home/oracle -s /bin/bash oracle');
    expect(await modeAndOwner('/home/oracle')).toBe('drwxr-x--- oracle:oinstall');
  });

  it('an existing home keeps its mode and its owner', async () => {
    await server.executeCommand('mkdir -p /home/oracle/scripts');
    await server.executeCommand('useradd -u 54321 -g oinstall -m -d /home/oracle -s /bin/bash oracle');
    expect(await modeAndOwner('/home/oracle')).toBe('drwxr-xr-x root:root');
  });

  it('useradd warns on two lines and succeeds', async () => {
    await server.executeCommand('mkdir -p /home/oracle');
    const out = await server.executeCommand('useradd -u 54321 -g oinstall -m -d /home/oracle -s /bin/bash oracle; echo "rc=$?"');
    expect(out.trim().split('\n')).toEqual([
      'useradd: warning: the home directory /home/oracle already exists.',
      'useradd: Not copying any file from skel directory into it.',
      'rc=0',
    ]);
  });

  it('nothing is copied from /etc/skel into a home useradd did not create', async () => {
    await server.executeCommand('mkdir -p /home/oracle/scripts');
    await server.executeCommand('useradd -u 54321 -g oinstall -m -d /home/oracle -s /bin/bash oracle');
    expect((await server.executeCommand('ls -A /home/oracle')).trim()).toBe('scripts');
  });
});
