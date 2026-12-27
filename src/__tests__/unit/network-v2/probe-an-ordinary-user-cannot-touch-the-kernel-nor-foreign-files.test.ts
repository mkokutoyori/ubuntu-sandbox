/*
 * Probe — sysctl, modprobe, swapoff and chown look at who is asking.
 *
 * Measured first: a simple user wrote kernel settings with `sysctl -w`, loaded modules and turned the swap off; `chown root
 * /etc/passwd` succeeded because nothing changed; `timedatectl set-timezone` appended the zone to /etc/timezone.
 *
 * Authority: procps 3.3.17 (sysctl.c, WriteSetting), kmod 29 (tools/modprobe.c), util-linux 2.37.2 (sys-utils/swapoff.c),
 * the kernel's setattr_prepare (fs/attr.c, chown_ok and chgrp_ok).
 *
 * iptables 1.8.7 (iptables/nft-cache.c, nft.c), nftables 1.0.2 (src/libnftables.c), systemd v249
 * (systemctl-logind.c, org.freedesktop.login1.policy).
 *
 * Discrimination (the probe run on commit 8b8d3a141): 7 of the 9 cases fall. Passing either way, the WITNESSES: root does
 * all of it, and an owner changes the group of its own file to one of its groups.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';

let machine: LinuxPC;
const run = (line: string): Promise<string> => machine.executeCommand(line);

beforeEach(() => {
  machine = new LinuxPC('linux-pc', 'PC1', 0, 0);
  machine.powerOn();
});

describe('an ordinary user', () => {
  it('reads a kernel setting but does not write it', async () => {
    const before = await run('cat /proc/sys/net/ipv4/ip_forward');
    expect(await run('sysctl -w net.ipv4.ip_forward=1; echo $?')).toBe('sysctl: permission denied on key "net.ipv4.ip_forward"\n1');
    expect(await run('cat /proc/sys/net/ipv4/ip_forward')).toBe(before);
  });

  it('does not load a module', async () => {
    expect(await run('modprobe dummy; echo $?')).toBe("modprobe: ERROR: could not insert 'dummy': Operation not permitted\n1");
  });

  it('does not turn the swap off', async () => {
    expect(await run('swapoff -a; echo $?')).toBe('swapoff: Not superuser.\n16');
  });

  it('does not chown a file of someone else, even to its present owner', async () => {
    expect(await run('chown root /etc/passwd; echo $?')).toMatch(/^chown: changing ownership of .\/etc\/passwd.: Operation not permitted\n1$/);
  });

  it('does not read nor write the packet filter', async () => {
    expect(await run('iptables -L; echo $?')).toMatch(/^iptables v1\.8\.7 \(nf_tables\): Could not fetch rule set generation id: Permission denied \(you must be root\)\n+4$/);
    expect(await run('nft list ruleset; echo $?')).toBe('Operation not permitted (you must be root)\nnetlink: Error: cache initialization failed: Operation not permitted\n1');
  });

  it('needs an administrator to halt, but may switch the machine off when sitting at it', async () => {
    expect(await run('systemctl halt')).toContain('Failed to halt system via logind: Interactive authentication required.');
    expect(machine.getIsPoweredOn()).toBe(true);
    await run('poweroff');
    expect(machine.getIsPoweredOn()).toBe(false);
  });

  it('WITNESS: gives its own file to one of its groups', async () => {
    expect(await run('touch /tmp/f; chgrp $(id -gn) /tmp/f; echo $?')).toBe('0');
  });
});

describe('root', () => {
  it('WITNESS: does all of it', async () => {
    expect(await run('sudo sysctl -w net.ipv4.ip_forward=1')).toBe('net.ipv4.ip_forward = 1');
    expect(await run('sudo modprobe dummy; echo $?')).toBe('0');
    expect(await run('sudo swapoff -a; echo $?')).toBe('0');
  });

  it('timedatectl rewrites /etc/timezone', async () => {
    await run('sudo timedatectl set-timezone Europe/Paris; sudo timedatectl set-timezone Africa/Douala');
    expect(await run('cat /etc/timezone')).toBe('Africa/Douala');
  });
});
