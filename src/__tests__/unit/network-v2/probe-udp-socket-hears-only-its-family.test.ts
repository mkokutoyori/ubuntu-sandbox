/**
 * A UDP port hears the datagrams of the address family, and of the device, its sockets are bound to.
 *
 * Authority: Linux v6.8 `net/ipv4/udp.c` (`compute_score`: `inet_rcv_saddr`, `sk_bound_dev_if`, `ipv6_only_sock`),
 * `net/ipv6/udp.c` (`compute_score`: `sk->sk_family != PF_INET6` scores -1), RFC 4443 section 3.1 (code 4, no listener on
 * the port), nc(1) of netcat-openbsd (`-4`, `-6`), RFC 8415 section 7.2 (a DHCPv6 server listens on UDP 547, IPv6 only).
 *
 * Measured before: the listener table was indexed by port alone. `nc -4 -u -l 5000` received what `nc -6 -u` sent, the
 * sender got no ICMPv6 port unreachable, `nc -6 -u -l` was shown by `ss` as `0.0.0.0:5000`, and a DHCPv6 server as
 * `0.0.0.0:547`; dnsmasq answered over IPv6 without a socket of that family.
 *
 * Discrimination (this file on the parent tree): 7 cases, 6 fall. The one that passes either way is the witness: the same
 * family on both sides is served.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { IPv6Address, MACAddress, resetCounters } from '@/network/core/types';
import { Logger } from '@/network/core/Logger';
import { EquipmentRegistry } from '@/network/equipment/EquipmentRegistry';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import type { UdpDelivery } from '@/network/devices/EndHost';
import { DUAL_STACK } from '@/network/tcp/TcpStack';

const SERVER_4 = '10.0.0.2';
const SERVER_6 = 'fd00::2';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  MACAddress.resetCounter();
  Logger.reset();
  EquipmentRegistry.getInstance().clear();
});

async function lab(): Promise<{ pc: LinuxPC; srv: LinuxServer }> {
  const pc = new LinuxPC('linux-pc', 'PC', 0, 0);
  const srv = new LinuxServer('linux-server', 'SRV', 100, 0);
  for (const host of [pc, srv]) host.powerOn();
  new Cable('c1').connect(pc.getPort('eth0')!, srv.getPort('eth0')!);
  for (const [host, last] of [[pc, 1], [srv, 2]] as const) {
    await host.executeCommand(`sudo ip addr add 10.0.0.${last}/24 dev eth0`);
    await host.executeCommand(`sudo ip addr add fd00::${last}/64 dev eth0`);
  }
  return { pc, srv };
}

const heard = async (srv: LinuxServer): Promise<string> => (await srv.executeCommand('cat /tmp/heard')).trim();
const listening = async (srv: LinuxServer, port: number): Promise<string[]> =>
  (await srv.executeCommand('ss -uln')).split('\n').filter((line) => line.includes(`:${port} `)).map((line) => line.trim().split(/\s+/)[3]);

describe('nc -u -l', () => {
  it('with -4 leaves an IPv6 datagram to the ICMPv6 port unreachable', async () => {
    const { pc, srv } = await lab();
    await srv.executeCommand('nc -4 -u -l 5000 > /tmp/heard &');
    expect(await listening(srv, 5000)).toEqual(['0.0.0.0:5000']);
    await pc.executeCommand(`echo six | nc -6 -u -w1 ${SERVER_6} 5000`);
    expect(await heard(srv)).toBe('');
    expect(await srv.executeCommand('cat /proc/net/snmp6')).toMatch(/^Udp6NoPorts\s+1$/m);
  });

  it('with -6 is bound to [::] and hears IPv6 only', async () => {
    const { pc, srv } = await lab();
    await srv.executeCommand('nc -6 -u -l 5000 > /tmp/heard &');
    expect(await listening(srv, 5000)).toEqual(['[::]:5000']);
    await pc.executeCommand(`echo six | nc -6 -u -w1 ${SERVER_6} 5000`);
    expect(await heard(srv)).toBe('six');
  });

  it('WITNESS: the same family on both sides is served', async () => {
    const { pc, srv } = await lab();
    await srv.executeCommand('nc -4 -u -l 5000 > /tmp/heard &');
    await pc.executeCommand(`echo four | nc -4 -u -w1 ${SERVER_4} 5000`);
    expect(await heard(srv)).toBe('four');
  });
});

describe('the sockets of a machine', () => {
  it('a port bound on both families hears both, on one family that one', async () => {
    const { pc, srv } = await lab();
    const reached: string[] = [];
    const note = (name: string) => ({ sourceIP }: UdpDelivery): void => { reached.push(`${name} ${sourceIP}`); };
    srv.udpBind(6000, note('both'), 'both', { families: DUAL_STACK });
    srv.udpBind(6001, note('six'), 'six', { families: ['ipv6'] });
    srv.udpBind(6002, note('four'), 'four', { families: ['ipv4'] });
    for (const port of [6000, 6001, 6002]) {
      await pc.executeCommand(`echo x | nc -4 -u -w1 ${SERVER_4} ${port}`);
      await pc.executeCommand(`echo x | nc -6 -u -w1 ${SERVER_6} ${port}`);
    }
    expect(reached).toEqual(['both 10.0.0.1', 'both fd00::1', 'six fd00::1', 'four 10.0.0.1']);
  });

  it('a socket bound to a device does not hear another one', async () => {
    const { srv } = await lab();
    const reached: string[] = [];
    srv.udpBind(6000, ({ inPort }) => { reached.push(inPort); }, 'one', { families: ['ipv6'], boundDevice: 'eth0' });
    srv.sendUdpDatagram6(new IPv6Address('::1'), 6000, 7000, 'x', 1);
    expect(reached).toEqual([]);
  });

  it('a DHCPv6 server holds [::]:547 and no IPv4 socket', async () => {
    const { srv } = await lab();
    await srv.executeCommand('sudo apt-get install -y isc-dhcp-server');
    await srv.executeCommand('echo "subnet6 fd00::/64 { range6 fd00::100 fd00::200; }" | sudo tee /etc/dhcp/dhcpd6.conf');
    await srv.executeCommand('sudo systemctl start isc-dhcp-server6');
    expect(await listening(srv, 547)).toEqual(['[::]:547']);
  });

  it('a dnsmasq server holds both families and answers over both', async () => {
    const { pc, srv } = await lab();
    await srv.executeCommand('echo "address=/www.lab/10.0.0.9" | sudo tee /etc/dnsmasq.conf');
    await srv.executeCommand('sudo dnsmasq');
    expect((await listening(srv, 53)).filter((each) => !each.startsWith('127.'))).toEqual(['0.0.0.0:53', '[::]:53']);
    for (const server of [SERVER_4, SERVER_6]) expect(await pc.executeCommand(`dig +short @${server} www.lab`)).toBe('10.0.0.9');
  });
});
