/*
 * Three gaps measured while writing the security part of the Cisco book.
 *
 * Authorities: dnsmasq 2.86 (Ubuntu archive, src/option.c, rfc2131.c, dhcp.c, lease.c, dhcp-common.c, log.c), the version the simulator
 * announces; iputils 20211215 (ping/ping_common.c, fill()).
 *  - `dnsmasq` read neither `dhcp-range` nor `dhcp-option`, opened only port 53, ran as no process, and accepted any configuration;
 *  - `ping -p` printed its pattern and sent the default filling;
 *  - `ssh` dialled a second connection when the server closed the first one before speaking, so an `access-class` marked `log` wrote two lines.
 *
 * Measured on 07a1ad716: 9 of 11 cases fall. The two witnesses pass either way: a configuration without a range leaves port 67 alone, and a
 * bare TCP connection already wrote a single line, which is what cleared the access list and pointed at the ssh client.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { CiscoRouter } from '@/network/devices/CiscoRouter';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';
import { MACAddress } from '@/network/core/types';
import { sdbmHash } from '@/network/devices/linux/dnsmasq/DnsmasqDhcpService';

const RANGE = ['interface=eth0', 'dhcp-range=10.1.40.100,10.1.40.150,1h', 'dhcp-option=3,10.1.40.66'];
const CLIENT = '02:00:00:00:00:78';

async function type(device: { executeCommand(line: string): Promise<string> }, ...lines: string[]): Promise<string> {
  let last = '';
  for (const line of lines) last = await device.executeCommand(line);
  return last;
}

describe('dnsmasq hands out addresses', () => {
  let server: LinuxPC;
  let client: LinuxPC;

  beforeEach(async () => {
    server = new LinuxPC('linux-pc', 'SERVER');
    client = new LinuxPC('linux-pc', 'CLIENT');
    client.getPort('eth0')!.setMAC(new MACAddress(CLIENT));
    new Cable('c').connect(server.getPort('eth0')!, client.getPort('eth0')!);
    await type(server, 'sudo ip addr add 10.1.40.60/24 dev eth0', 'sudo ip link set eth0 up');
    await type(client, 'sudo ip link set eth0 up');
  });

  const serve = (...lines: string[]): Promise<string> => type(server, `printf '%s\\n' ${lines.map((line) => `'${line}'`).join(' ')} > /tmp/d.conf`, 'sudo dnsmasq -C /tmp/d.conf; echo "rc=$?"');
  const ask = (): Promise<string> => client.executeCommand('sudo dhclient -v eth0 2>&1; ip route');

  it('a neighbour receives an address of the range, the chosen router and a one-hour lease', async () => {
    expect(await serve(...RANGE)).toBe('rc=0');
    const answer = await ask();
    expect(answer).toMatch(/DHCPACK of 10\.1\.40\.1[0-4]\d from 10\.1\.40\.60/);
    expect(answer).toContain('default via 10.1.40.66 dev eth0');
  });

  it('the address is the one the SDBM hash of the card designates', async () => {
    await serve(...RANGE);
    expect(sdbmHash(CLIENT) % 51).toBe(11);
    expect(await ask()).toContain('bound to 10.1.40.111');
  });

  it('without dhcp-option the server names itself as the router', async () => {
    await serve('dhcp-range=10.1.40.100,10.1.40.150');
    expect(await ask()).toContain('default via 10.1.40.60 dev eth0');
  });

  it('an option behind a tag nobody carries is not sent, and an unmatched range serves nobody', async () => {
    await serve('dhcp-range=tag:nobody,10.1.40.100,10.1.40.150', 'dhcp-option=tag:nobody,3,10.1.40.66');
    expect(await ask()).not.toContain('DHCPOFFER of');
    expect(await server.executeCommand('journalctl -t dnsmasq-dhcp --no-pager')).toContain('no address range available for DHCP request via eth0');
  });

  it('journals the exchange and writes its lease file in the words of dnsmasq', async () => {
    await serve(...RANGE);
    await ask();
    const journal = await server.executeCommand('journalctl -t dnsmasq-dhcp --no-pager');
    expect(journal).toContain('DHCP, IP range 10.1.40.100 -- 10.1.40.150, lease time 1h');
    expect(journal).toContain(`DHCPDISCOVER(eth0) ${CLIENT}`);
    expect(journal).toContain(`DHCPOFFER(eth0) 10.1.40.111 ${CLIENT}`);
    expect(journal).toContain(`DHCPACK(eth0) 10.1.40.111 ${CLIENT} `);
    expect(await server.executeCommand('cat /var/lib/misc/dnsmasq.leases')).toMatch(new RegExp(`^\\d{10} ${CLIENT} 10\\.1\\.40\\.111 \\S+ \\S+$`, 'm'));
  });

  it('refuses a bad range with its line, and starts nothing', async () => {
    expect(await serve('interface=eth0', 'dhcp-range=10.1.40.100')).toBe('\ndnsmasq: bad dhcp-range at line 2 of /tmp/d.conf\nrc=1');
    expect(await server.executeCommand('sudo ss -ulnp')).not.toMatch(/0\.0\.0\.0:(?:67|53) /);
  });

  it('is a process: killing it closes both ports', async () => {
    await serve(...RANGE);
    expect(await server.executeCommand('sudo ss -ulnp')).toMatch(/:67 .*dnsmasq/);
    await type(server, 'sudo pkill dnsmasq');
    expect(await server.executeCommand('sudo ss -ulnp')).not.toMatch(/0\.0\.0\.0:(?:67|53) /);
    expect(await ask()).not.toContain('DHCPOFFER of');
  });

  it('witness: a configuration without a range answers DNS and leaves port 67 alone', async () => {
    await serve('address=/intranet.lan/10.1.40.9');
    const sockets = await server.executeCommand('ss -uln');
    expect(sockets).toMatch(/:53 /);
    expect(sockets).not.toMatch(/:67 /);
  });
});

describe('ping -p', () => {
  it('fills the datagram with the pattern after the timestamp', async () => {
    const a = new LinuxPC('linux-pc', 'A');
    const b = new LinuxPC('linux-pc', 'B');
    new Cable('c').connect(a.getPort('eth0')!, b.getPort('eth0')!);
    await type(a, 'sudo ip addr add 10.0.0.1/24 dev eth0', 'sudo ip link set eth0 up');
    await type(b, 'sudo ip addr add 10.0.0.2/24 dev eth0', 'sudo ip link set eth0 up');
    const capture = b.executeCommand('sudo tcpdump -n -x -c 2 -i eth0 icmp');
    await new Promise((resolve) => setTimeout(resolve, 30));
    await a.executeCommand('ping -c 1 -p feed 10.0.0.2');
    const hex = (await capture).replace(/\s+/g, ' ');
    expect(hex.match(/feed feed feed feed feed/g)?.length).toBeGreaterThanOrEqual(2);
  });
});

describe('one ssh is one connection', () => {
  async function guarded(): Promise<{ router: CiscoRouter; host: LinuxPC }> {
    const router = new CiscoRouter('R1');
    const host = new LinuxPC('linux-pc', 'H');
    new Cable('c').connect(router.getPort('GigabitEthernet0/0')!, host.getPort('eth0')!);
    await type(router, 'enable', 'configure terminal', 'ip domain-name x.y', 'crypto key generate rsa modulus 2048', 'username a privilege 15 secret b',
      'ip access-list standard A', 'permit 10.9.0.9', 'deny any log', 'exit', 'line vty 0 4', 'login local', 'transport input ssh', 'access-class A in',
      'exit', 'interface GigabitEthernet0/0', 'ip address 10.9.0.1 255.255.255.0', 'no shutdown', 'end');
    await type(host, 'sudo ip addr add 10.9.0.2/24 dev eth0', 'sudo ip link set eth0 up');
    return { router, host };
  }
  const refusals = async (router: CiscoRouter): Promise<number> =>
    ((await router.executeCommand('show logging')).match(/%SEC-6-IPACCESSLOGS: list A denied 10\.9\.0\.2/g) ?? []).length;

  it('an access-class marked log writes one line per refused ssh', async () => {
    const { router, host } = await guarded();
    expect(await host.executeCommand('ssh -o BatchMode=yes -o StrictHostKeyChecking=no a@10.9.0.1 exit')).toContain('port 22: Connection refused');
    expect(await refusals(router)).toBe(1);
  });

  it('witness: a bare TCP connection writes one line as well', async () => {
    const { router, host } = await guarded();
    await host.executeCommand('nc -vz -w 2 10.9.0.1 22');
    expect(await refusals(router)).toBe(1);
  });
});
