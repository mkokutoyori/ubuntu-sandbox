/*
 * The sandbox settings of a unit decide what its programs can do.
 *
 * Authority: systemd v249.11 src/core/namespace.c (protect_system_*_table, protect_home_*_table, `setup_one_tmp_dir()`), src/core/execute.c
 * (`apply_mount_namespace()` before the executable is looked up; the `+` prefix clears needs_sandboxing; `setup_exec_directory()`),
 * src/core/bpf-firewall.c (IPAddressAllow= wins over IPAddressDeny=); sudo 1.9.9 src/sudo.c `sudo_check_suid()`.
 *
 * Measured before the change: a unit did not run its program, so none of these settings could decide anything.
 *
 * 9 cases, all fall before the change: the WITNESS (without a setting the same programs write everywhere and reach the network) falls too,
 * because the programs were not run; once they are, it is what proves that each refusal comes from the setting under test.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { resetCounters, MACAddress } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(async () => {
  EquipmentRegistry.resetInstance(); resetCounters(); resetDeviceCounters(); MACAddress.resetCounter(); Logger.reset();
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  const peer = new LinuxServer('linux-server', 'PEER', 0, 0);
  new Cable('c').connect(server.getPorts()[0], peer.getPorts()[0]);
  await run('ip addr add 192.0.2.1/24 dev eth0');
  await peer.executeCommand('ip addr add 192.0.2.2/24 dev eth0');
});

async function reportOf(script: string, ...settings: string[]): Promise<string> {
  await run(`cat > /etc/systemd/system/box.service <<'EOF'\n[Service]\nType=oneshot\n${settings.join('\n')}\nExecStart=/bin/sh -c '${script}'\nEOF`);
  await run('systemctl daemon-reload');
  await run('systemctl start box');
  return run('journalctl -u box --no-pager -o cat');
}

describe('the sandbox of a unit decides what its programs can do', () => {
  it('ProtectSystem=full makes /usr and /etc read-only, and nothing else', async () => {
    const report = await reportOf('touch /usr/bin/x; touch /etc/x; touch /srv/x', 'ProtectSystem=full');
    expect(report).toContain("touch: cannot touch '/usr/bin/x': Read-only file system");
    expect(report).toContain("touch: cannot touch '/etc/x': Read-only file system");
    expect((await run('ls /srv')).trim()).toBe('x');
  });

  it('ProtectSystem=strict leaves ReadWritePaths= and StateDirectory= writable', async () => {
    await run('mkdir -p /srv/data');
    const report = await reportOf('touch /srv/x; touch /srv/data/x; touch $STATE_DIRECTORY/x', 'ProtectSystem=strict', 'ReadWritePaths=/srv/data', 'StateDirectory=box');
    expect(report).toContain("touch: cannot touch '/srv/x': Read-only file system");
    expect((await run('ls /srv/data /var/lib/box')).match(/^x$/gm)).toHaveLength(2);
  });

  it('ProtectHome=yes empties /home and hides a program that lives there', async () => {
    await run("printf '#!/bin/sh\\necho hello\\n' > /home/hello.sh; chmod 755 /home/hello.sh");
    expect(await reportOf('cat /home/hello.sh', 'ProtectHome=yes')).toContain('cat: /home/hello.sh: No such file or directory');
    await run("sed -i 's#^ExecStart=.*#ExecStart=/home/hello.sh#' /etc/systemd/system/box.service; systemctl daemon-reload; systemctl start box");
    expect(await run('systemctl status box --no-pager')).toContain('status=203/EXEC');
    expect(await run('cat /home/hello.sh')).toContain('echo hello');
  });

  it('PrivateTmp=yes gives the unit a /tmp of its own, removed when it stops', async () => {
    await run('echo mine > /tmp/mine');
    const report = await reportOf('ls /tmp; echo secret > /tmp/secret; ls /tmp', 'PrivateTmp=yes');
    expect(report).toContain('secret');
    expect(report).not.toContain('mine');
    expect((await run('ls /tmp')).trim()).toBe('mine');
  });

  it('NoNewPrivileges=yes takes sudo away', async () => {
    await run("echo 'www-data ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/www; chmod 440 /etc/sudoers.d/www");
    expect(await reportOf('sudo id -u', 'User=www-data', 'NoNewPrivileges=yes')).toContain('sudo: The "no new privileges" flag is set, which prevents sudo from running as root.');
    expect(await reportOf('sudo id -u', 'User=www-data')).toMatch(/^0$/m);
  });

  it('PrivateNetwork=yes and IPAddressDeny=any cut the network, IPAddressAllow= opens it again', async () => {
    const reach = 'ping -c 1 -W 1 192.0.2.2';
    expect(await reportOf(reach, 'PrivateNetwork=yes')).not.toContain('1 received');
    expect(await reportOf(reach, 'IPAddressDeny=any')).not.toContain('1 received');
    expect(await reportOf(reach, 'IPAddressDeny=any', 'IPAddressAllow=192.0.2.0/24')).toContain('1 received');
  });

  it('a path that does not exist fails with 226/NAMESPACE unless it starts with a dash', async () => {
    const refused = await reportOf('true', 'ReadWritePaths=/srv/none');
    expect(refused).toContain('Failed to set up mount namespacing: /srv/none: No such file or directory');
    expect(refused).toContain('status=226/NAMESPACE');
    await reportOf('echo fine', 'ReadWritePaths=-/srv/none');
    expect(await run('journalctl -u box --no-pager -o cat')).toContain('fine');
  });

  it('InaccessiblePaths= hides a directory, and the + prefix escapes the whole sandbox', async () => {
    await run('mkdir -p /srv/keys; echo key > /srv/keys/k');
    expect(await reportOf('cat /srv/keys/k', 'InaccessiblePaths=/srv/keys')).toContain('cat: /srv/keys/k: No such file or directory');
    await run("sed -i 's#^ExecStart=#ExecStart=+#' /etc/systemd/system/box.service; systemctl daemon-reload; systemctl start box");
    expect(await run('journalctl -u box --no-pager -o cat')).toMatch(/^key$/m);
  });

  it('WITNESS: without any setting the same programs write everywhere', async () => {
    await reportOf('touch /usr/bin/x; touch /etc/x; ping -c 1 192.0.2.2');
    expect((await run('ls /usr/bin/x /etc/x')).trim().split(/\s+/).sort()).toEqual(['/etc/x', '/usr/bin/x']);
    expect(await run('journalctl -u box --no-pager -o cat')).toContain('1 received');
  });
});
