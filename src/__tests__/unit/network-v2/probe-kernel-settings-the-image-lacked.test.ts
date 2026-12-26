/**
 * Kernel settings an Ubuntu 22.04 kernel (5.15) exposes and this /proc/sys lacked, each with its effect. Sources, Linux v5.15
 * read outside the repository: net/ipv4/icmp.c (icmp_echo returns early under sysctl_icmp_echo_ignore_all; icmp_unreach drops
 * an error about a datagram sent to a broadcast address, with "%pI4 sent an invalid ICMP type %u, code %u error to a
 * broadcast: %pI4 on %s", only when icmp_ignore_bogus_error_responses is 0; defaults 0 and 1), net/ipv4/devinet.c (the
 * defaults: accept_source_route 1 in `default`, absent so 0 in `all`), include/linux/inetdevice.h (IN_DEV_SOURCE_ROUTE is an
 * AND of all and the device, IN_DEV_LOG_MARTIANS an OR), net/ipv4/route.c (ip_route_input_slow: multicast, limited-broadcast,
 * zero-network and loopback sources are martian, a failed reverse-path check too; ip_handle_martian_source prints
 * "IPv4: martian source %pI4 from %pI4, on dev %s" then the 14-byte link header as "ll header: 00000000: ..."), net/ipv4/
 * ip_input.c (ip_rcv_options drops a source-routed datagram when IN_DEV_SOURCE_ROUTE is off, logging "IPv4: source route
 * option %pI4 -> %pI4" under log_martians), fs/namei.c (may_follow_link: under protected_symlinks a link in a sticky,
 * world-writable directory is followed only by its owner or when it belongs to the directory's owner, root included, EACCES
 * otherwise) and the x86_64 layout of mm/util.c and arch/x86/mm/mmap.c (PIE base 0x555555554000, top of the stack
 * 0x7ffffffff000, mmap_base 128 MiB below it, randomised by randomize_va_space: non-zero randomises the PIE base, mmap_base and
 * the stack, above 1 also the break).
 * Measured before: `sysctl` answered "cannot stat" for the seven keys, ping was always answered, a spoofed loopback source
 * was delivered, and there was no /proc/<pid>/maps.
 * Discriminated with git stash on src/network: 11 of the 13 cases fall. Pass either way: the WITNESS that a plain ping is
 * answered when nothing is set, and the NON-REGRESSION that protected_symlinks 0 follows the link (the old code always did).
 */
import { describe, it, expect } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { CiscoSwitch } from '@/network/devices/CiscoSwitch';
import { Cable } from '@/network/hardware/Cable';
import {
  IPAddress, SubnetMask, createIPv4Packet, ETHERTYPE_IPV4, IP_PROTO_ICMP, IP_OPTION_LOOSE_SOURCE_ROUTE,
  type EthernetFrame, type ICMPPacket, type IPv4Option, type IPv4Packet,
} from '@/network/core/types';

function lab(): { server: LinuxServer; attacker: LinuxServer } {
  const server = new LinuxServer('linux-server', 'SRV');
  const attacker = new LinuxServer('linux-server', 'ATK');
  const sw = new CiscoSwitch('switch-cisco', 'SW', 4);
  server.powerOn();
  attacker.powerOn();
  new Cable('a').connect(attacker.getPort('eth0')!, sw.getPort('FastEthernet0/1')!);
  new Cable('b').connect(server.getPort('eth0')!, sw.getPort('FastEthernet0/2')!);
  const mask = new SubnetMask('255.255.255.0');
  attacker.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), mask);
  server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), mask);
  return { server, attacker };
}

const ECHO: ICMPPacket = { type: 'icmp', icmpType: 'echo-request', code: 0, id: 7, sequence: 1, dataSize: 8 };

function inject(server: LinuxServer, attacker: LinuxServer, packet: IPv4Packet): void {
  server.getPort('eth0')!.receiveFrame({
    srcMAC: attacker.getPort('eth0')!.getMAC(), dstMAC: server.getPort('eth0')!.getMAC(), etherType: ETHERTYPE_IPV4, payload: packet,
  });
}

function echoRepliesAt(attacker: LinuxServer): () => number {
  const port = attacker.getPort('eth0')!;
  let replies = 0;
  const original = port.receiveFrame.bind(port);
  (port as unknown as { receiveFrame: (frame: EthernetFrame) => unknown }).receiveFrame = (frame: EthernetFrame) => {
    const icmp = (frame.payload as IPv4Packet | undefined)?.payload as ICMPPacket | undefined;
    if (icmp?.type === 'icmp' && icmp.icmpType === 'echo-reply') replies++;
    return original(frame);
  };
  return () => replies;
}

function sourceRouted(pointer: number): IPv4Packet {
  const route: IPv4Option = { type: IP_OPTION_LOOSE_SOURCE_ROUTE, data: [pointer, 10, 0, 0, 9] };
  return createIPv4Packet(new IPAddress('10.0.0.1'), new IPAddress('10.0.0.2'), IP_PROTO_ICMP, 64, ECHO, 16, { ipOptions: [route] });
}

describe('kernel settings the image lacked', () => {
  it('the seven keys exist with the defaults of the kernel', async () => {
    expect(await new LinuxServer('linux-server', 'SRV').executeCommand('sysctl net.ipv4.icmp_echo_ignore_all net.ipv4.icmp_ignore_bogus_error_responses net.ipv4.conf.all.log_martians net.ipv4.conf.all.accept_source_route net.ipv4.conf.default.accept_source_route fs.protected_symlinks kernel.randomize_va_space')).toBe([
      'net.ipv4.icmp_echo_ignore_all = 0', 'net.ipv4.icmp_ignore_bogus_error_responses = 1', 'net.ipv4.conf.all.log_martians = 0',
      'net.ipv4.conf.all.accept_source_route = 0', 'net.ipv4.conf.default.accept_source_route = 1', 'fs.protected_symlinks = 1',
      'kernel.randomize_va_space = 2',
    ].join('\n'));
  });

  it('WITNESS: a ping is answered when nothing is set', async () => {
    const { attacker } = lab();
    expect(await attacker.executeCommand('ping -c 1 -W 1 10.0.0.2')).toContain('1 received');
  });

  it('icmp_echo_ignore_all silences the echo, and accepts only 0 or 1', async () => {
    const { server, attacker } = lab();
    await server.executeCommand('sysctl -w net.ipv4.icmp_echo_ignore_all=1');
    expect(await attacker.executeCommand('ping -c 1 -W 1 10.0.0.2')).toContain('0 received');
    expect(await server.executeCommand('sysctl -w net.ipv4.icmp_echo_ignore_all=2 2>&1'))
      .toBe('sysctl: setting key "net.ipv4.icmp_echo_ignore_all": Invalid argument');
  });

  it('a loopback source arriving on eth0 is dropped and, under log_martians, logged with its link header', async () => {
    const { server, attacker } = lab();
    await attacker.executeCommand('hping3 -1 -c 1 -a 127.0.0.1 10.0.0.2');
    expect(await server.executeCommand('dmesg')).not.toContain('martian');
    await server.executeCommand('sysctl -w net.ipv4.conf.all.log_martians=1');
    await attacker.executeCommand('hping3 -1 -c 1 -a 127.0.0.1 10.0.0.2');
    expect(await server.executeCommand('dmesg | tail -n 2')).toMatch(
      /\] IPv4: martian source 10\.0\.0\.2 from 127\.0\.0\.1, on dev eth0\n\[ *\d+\.\d+\] ll header: 00000000: ([0-9a-f]{2} ){13}[0-9a-f]{2}$/);
  });

  it('a source with no route back fails the reverse-path check and is logged as martian', async () => {
    const { server, attacker } = lab();
    await server.executeCommand('sysctl -w net.ipv4.conf.all.log_martians=1');
    expect(await attacker.executeCommand('hping3 -1 -c 1 -a 172.16.5.5 10.0.0.2')).toContain('0 packets received');
    expect(await server.executeCommand('dmesg | grep martian')).toContain('IPv4: martian source 10.0.0.2 from 172.16.5.5, on dev eth0');
  });

  it('a source-routed datagram is dropped while all.accept_source_route is 0, and logged under log_martians', async () => {
    const { server, attacker } = lab();
    await attacker.executeCommand('ping -c 1 -W 1 10.0.0.2');
    const replies = echoRepliesAt(attacker);
    await server.executeCommand('sysctl -w net.ipv4.conf.all.log_martians=1');
    inject(server, attacker, sourceRouted(8));
    expect(replies()).toBe(0);
    expect(await server.executeCommand('dmesg | tail -n 1')).toMatch(/\] IPv4: source route option 10\.0\.0\.1 -> 10\.0\.0\.2$/);
  });

  it('with accept_source_route, a host delivers an exhausted route and drops one that still names a next hop', async () => {
    const { server, attacker } = lab();
    await attacker.executeCommand('ping -c 1 -W 1 10.0.0.2');
    await server.executeCommand('sysctl -w net.ipv4.conf.all.accept_source_route=1');
    const delivered = (): number => server.getProtocolCounters().ipInDelivers;
    const before = delivered();
    inject(server, attacker, sourceRouted(4));
    expect(delivered()).toBe(before);
    inject(server, attacker, sourceRouted(8));
    expect(delivered()).toBe(before + 1);
  });

  it('an ICMP error about a broadcast is dropped and logged only when icmp_ignore_bogus_error_responses is 0', async () => {
    const { server, attacker } = lab();
    const original = createIPv4Packet(new IPAddress('10.0.0.2'), new IPAddress('10.0.0.255'), IP_PROTO_ICMP, 64, ECHO, 16);
    const error = { type: 'icmp', icmpType: 'destination-unreachable', code: 3, id: 0, sequence: 0, dataSize: 0, originalPacket: original } as ICMPPacket;
    const datagram = createIPv4Packet(new IPAddress('10.0.0.1'), new IPAddress('10.0.0.2'), IP_PROTO_ICMP, 64, error, 36);
    inject(server, attacker, datagram);
    expect(await server.executeCommand('dmesg')).not.toContain('invalid ICMP');
    await server.executeCommand('sysctl -w net.ipv4.icmp_ignore_bogus_error_responses=0');
    inject(server, attacker, datagram);
    expect(await server.executeCommand('dmesg | tail -n 1'))
      .toMatch(/\] icmp: 10\.0\.0\.1 sent an invalid ICMP type 3, code 3 error to a broadcast: 10\.0\.0\.255 on eth0$/);
  });

  it('a symlink planted in /tmp by another user is not followed, even by root', async () => {
    const { server } = lab();
    await server.executeCommand('useradd -m mallory; su mallory -c "ln -s /etc/shadow /tmp/piege"');
    expect(await server.executeCommand('cat /tmp/piege; echo rc=$?')).toBe('cat: /tmp/piege: Permission denied\nrc=1');
    expect(await server.executeCommand('echo x > /tmp/piege; echo rc=$?')).toBe('-bash: /tmp/piege: Permission denied\nrc=1');
    expect(await server.executeCommand('head -c 5 /etc/shadow')).toBe('root:');
  });

  it('turning protected_symlinks off follows the link again', async () => {
    const { server } = lab();
    await server.executeCommand('useradd -m mallory; su mallory -c "ln -s /etc/shadow /tmp/piege"; sysctl -w fs.protected_symlinks=0');
    expect(await server.executeCommand('head -c 5 /tmp/piege')).toBe('root:');
  });

  it('randomize_va_space 0 maps every process at the fixed x86_64 bases', async () => {
    const { server } = lab();
    await server.executeCommand('sysctl -w kernel.randomize_va_space=0');
    const out = await server.executeCommand('sleep 100 & sleep 100 & for p in $(jobs -p); do head -n 1 /proc/$p/maps; grep stack /proc/$p/maps; done');
    const lines = out.split('\n').filter((line) => /^[0-9a-f]+-/.test(line));
    expect(lines.filter((line) => line.startsWith('555555554000-'))).toHaveLength(2);
    expect(lines.filter((line) => /-7ffffffff000 rw-p 00000000 00:00 0 +\[stack\]$/.test(line))).toHaveLength(2);
  });

  it('randomize_va_space 2 maps two processes at two different bases', async () => {
    const { server } = lab();
    const out = await server.executeCommand('sleep 100 & sleep 100 & for p in $(jobs -p); do head -n 1 /proc/$p/maps; done');
    const bases = out.split('\n').filter((line) => /^[0-9a-f]+-/.test(line)).map((line) => line.split('-')[0]);
    expect(bases).toHaveLength(2);
    expect(bases[0]).not.toBe(bases[1]);
  });

  it('pmap and /proc/<pid>/maps show the same addresses', async () => {
    const { server } = lab();
    const pid = (await server.executeCommand('sleep 100 & echo $!')).split('\n').pop()!;
    const maps = (await server.executeCommand(`cat /proc/${pid}/maps`)).split('\n').map((line) => line.split('-')[0]);
    const pmap = (await server.executeCommand(`pmap ${pid}`)).split('\n').slice(1, -1).map((line) => line.split(' ')[0].replace(/^0+/, ''));
    expect(pmap).toEqual(maps);
  });
});
