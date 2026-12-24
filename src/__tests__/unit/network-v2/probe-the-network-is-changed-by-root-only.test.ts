/*
 * Probe — ip, ifconfig, route, arp, dhclient and tc change the network only for who holds CAP_NET_ADMIN.
 *
 * Measured first: `ip addr add`, `ip link set eth0 down`, `ip netns exec`, `ifconfig eth0 ADDRESS`, `route add default`, `arp -s`
 * and `dhclient` typed by an ordinary user all succeeded.
 *
 * Authority: iproute2 5.15.0 (lib/libnetlink.c, ip/ipnetns.c, lib/namespace.c), net-tools 2.10 (ifconfig.c, arp.c,
 * lib/inet_sr.c, lib/net-support.h for E_SOCK), isc-dhcp 4.4.1 (common/lpf.c).
 *
 * Discrimination (the probe run on commit 05b6e7c13): 5 of the 7 cases fall. Passing either way, the WITNESSES: looking is
 * free, and sudo changes everything.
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
  it('ip refuses to add, set or delete, and nothing changes', async () => {
    const before = await run('ip addr; ip route');
    for (const change of ['ip addr add 10.0.0.2/24 dev eth0', 'ip link set eth0 down', 'ip route add 10.5.0.0/24 dev eth0', 'ip -6 addr add fd00::1/64 dev eth0', 'ip link add d0 type dummy']) {
      expect([change, await run(`${change}; echo $?`)]).toEqual([change, 'RTNETLINK answers: Operation not permitted\n2']);
    }
    expect(await run('ip addr; ip route')).toBe(before);
  });

  it('an unknown device is said first, as the tool looks it up before asking the kernel', async () => {
    expect(await run('sudo true; ip addr add 10.0.0.2/24 dev nope; echo $?')).toBe('Cannot find device "nope"\n1');
    expect(await run('ip addr add 10.0.0.2/24 dev eth0')).toBe('RTNETLINK answers: Operation not permitted');
  });

  it('network namespaces', async () => {
    expect(await run('ip netns add x; echo $?')).toBe('mkdir /var/run/netns failed: Permission denied\n255');
    await run('sudo ip netns add x');
    expect(await run('ip netns')).toBe('x');
    expect(await run('ip netns exec x ip link; echo $?')).toBe('setting the network namespace "x" failed: Operation not permitted\n255');
    expect(await run('ip netns del x')).toBe('Cannot remove namespace file "/var/run/netns/x": Permission denied');
  });

  it('ifconfig, route and arp name the call the kernel refused', async () => {
    expect(await run('ifconfig eth0 10.0.0.2 netmask 255.255.255.0; echo $?')).toBe(
      'SIOCSIFADDR: Operation not permitted\nSIOCSIFFLAGS: Operation not permitted\nSIOCSIFNETMASK: Operation not permitted\n1',
    );
    expect(await run('route add default gw 10.0.0.1; echo $?')).toBe('SIOCADDRT: Operation not permitted\n7');
    expect(await run('arp -s 10.0.0.9 00:11:22:33:44:55; echo $?')).toBe('SIOCSARP: Operation not permitted\n255');
  });

  it('dhclient and tc', async () => {
    expect(await run('dhclient eth0')).toMatch(/^RTNETLINK answers: Operation not permitted\nOpen a socket for LPF: Operation not permitted\n/);
    expect(await run('tc qdisc add dev eth0 root netem delay 1ms; echo $?')).toBe('RTNETLINK answers: Operation not permitted\n2');
  });

  it('WITNESS: looking is free', async () => {
    expect(await run('ip -br link show eth0')).toMatch(/^eth0 /);
    expect(await run('ifconfig eth0')).toMatch(/^eth0: flags=/);
  });

  it('WITNESS: sudo changes everything', async () => {
    await run('sudo ip addr add 10.0.0.2/24 dev eth0; sudo ip route add 10.5.0.0/24 via 10.0.0.1');
    expect(await run('ip route')).toMatch(/^10\.5\.0\.0\/24 via 10\.0\.0\.1 dev eth0/m);
  });
});
