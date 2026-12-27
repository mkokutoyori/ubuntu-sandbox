/**
 * /var/log/apt/term.log and Requested-By of history.log (apt 2.4,
 * apt-pkg/deb/dpkgpm.cc: OpenLog, CloseLog, AptHistoryRequestingUser), and
 * /var/log/dpkg.log (dpkg 1.21.1: src/help.c log_action, src/unpack.c,
 * src/configure.c, src/remove.c, lib/dpkg/dbmodify.c modstatdb_note).
 *
 * Run on the tree before the change: all 4 cases fall.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { MACAddress, resetCounters } from '@/network/core/types';

let server: LinuxServer;
const run = async (command: string): Promise<string> => (await server.executeCommand(command)).replace(/\n$/, '');
const withoutStamps = (text: string): string[] => text.split('\n').map((line) => line.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d /, ''));

beforeEach(() => {
  resetCounters();
  MACAddress.resetCounter();
  server = new LinuxServer('linux-server', 'SRV1');
});

describe('the logs of apt and dpkg', () => {
  it('an installation goes from half-installed to installed in dpkg.log', async () => {
    await run('dpkg -r tree; rm -f /var/log/dpkg.log; apt-get install -y tree');
    const text = await run('cat /var/log/dpkg.log');
    expect(text).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d startup archives unpack\n/);
    expect(withoutStamps(text)).toEqual([
      'startup archives unpack', 'install tree:amd64 <none> 2.0.2-1', 'status half-installed tree:amd64 2.0.2-1', 'status unpacked tree:amd64 2.0.2-1',
      'startup packages configure', 'configure tree:amd64 2.0.2-1 <none>', 'status unpacked tree:amd64 2.0.2-1',
      'status half-configured tree:amd64 2.0.2-1', 'status installed tree:amd64 2.0.2-1',
    ]);
  });

  it('a removal ends at not-installed when nothing is left', async () => {
    await run('dpkg -r tree');
    expect(withoutStamps(await run('cat /var/log/dpkg.log'))).toEqual([
      'startup packages remove', 'status installed tree:amd64 2.0.2-1', 'remove tree:amd64 2.0.2-1 <none>', 'status half-configured tree:amd64 2.0.2-1',
      'status half-installed tree:amd64 2.0.2-1', 'status config-files tree:amd64 2.0.2-1', 'status not-installed tree:amd64 <none>',
    ]);
  });

  it('term.log keeps what dpkg showed, for the group adm', async () => {
    await run('dpkg -r tree; apt-get install -y tree');
    const lines = (await run('cat -A /var/log/apt/term.log')).split('\n');
    expect(lines[1]).toMatch(/^Log started: \d{4}-\d\d-\d\d {2}\d\d:\d\d:\d\d\$$/);
    expect(lines.slice(2, -1)).toEqual([
      'Selecting previously unselected package tree.^M$', 'Preparing to unpack .../tree_2.0.2-1_amd64.deb ...^M$', 'Unpacking tree (2.0.2-1) ...^M$',
      'Setting up tree (2.0.2-1) ...^M$',
    ]);
    expect(lines.at(-1)).toMatch(/^Log ended: /);
    expect(await run("stat -c '%a %U:%G' /var/log/apt/term.log")).toBe('640 root:adm');
  });

  it('history.log names the user behind sudo', async () => {
    await run("useradd -m -u 1500 zed; echo 'zed ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/zed; dpkg -r tree");
    await run("su zed -c 'sudo apt-get install -y tree'");
    expect((await run('cat /var/log/apt/history.log')).split('\n').slice(2, 5)).toEqual([
      'Commandline: apt-get install -y tree', 'Requested-By: zed (1500)', 'Install: tree:amd64 (2.0.2-1)',
    ]);
  });
});
