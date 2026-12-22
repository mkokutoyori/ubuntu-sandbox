/*
 * ifconfig read one form, `eth0 A netmask M`: `10.0.0.1/24`, mtu, hw ether, promisc, txqueuelen, add and del were refused with a
 * usage line, status 0. It showed `%eth0` in a link-local address and never PROMISC; `ip -4 addr` printed the link layer.
 *
 * Authority: net-tools 2.10, ifconfig.c (the loop of main, its messages and exit statuses) and lib/net-support.h;
 * iproute2 5.15 ip/ipaddress.c print_linkinfo (`if (!filter.family || filter.family == AF_PACKET || show_details)`).
 *
 * Measured against the commit before (b865a949d, in a worktree): 11 of the 13 cases fall. Pass either way: the form
 * of always (witness) and the link-local address, which this bench without a carrier does not show (non-regression).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';

let server: LinuxServer;
const run = (command: string): Promise<string> => server.executeCommand(command);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'S', 0, 0);
  server.powerOn();
});

describe('one line, several words', () => {
  it('address with its prefix', async () => {
    await run('ifconfig eth0 10.0.0.1/24');
    expect(await run('ifconfig eth0 | sed -n 2p')).toContain('inet 10.0.0.1  netmask 255.255.255.0  broadcast 10.0.0.255');
  });
  it('address, netmask, broadcast, mtu and up', async () => {
    await run('ifconfig eth0 10.1.0.1 netmask 255.255.0.0 broadcast 10.1.255.255 mtu 1400 up');
    expect(await run('ifconfig eth0 | head -2')).toBe('eth0: flags=4099<UP,BROADCAST,MULTICAST>  mtu 1400\n        inet 10.1.0.1  netmask 255.255.0.0  broadcast 10.1.255.255');
  });
  it('hardware address, promiscuous mode and queue', async () => {
    await run('ifconfig eth0 hw ether 02:aa:bb:cc:dd:ee promisc txqueuelen 9');
    expect(await run('ifconfig eth0')).toMatch(/^eth0: flags=4355<UP,BROADCAST,PROMISC,MULTICAST> [^]*ether 02:aa:bb:cc:dd:ee {2}txqueuelen 9 {2}\(Ethernet\)/);
  });
  it('add and del', async () => {
    await run('ifconfig eth0 10.0.0.1/24 add 10.0.0.9 add fd00::1/64');
    expect(await run('ip addr show eth0')).toMatch(/inet 10\.0\.0\.9\/24 .*secondary[^]*inet6 fd00::1\/64/);
    await run('ifconfig eth0 del 10.0.0.9');
    expect(await run('ip addr show eth0')).not.toContain('10.0.0.9');
  });
  it('witness: the form of always', async () => {
    await run('ifconfig eth0 10.0.0.1 netmask 255.255.255.0');
    expect(await run('ip addr show eth0')).toContain('inet 10.0.0.1/24 brd 10.0.0.255 scope global eth0');
  });
});

describe('what it cannot do', () => {
  it.each([
    ['ifconfig eth9', 'eth9: error fetching interface information: Device not found', 1],
    ['ifconfig eth9 10.0.0.1', 'SIOCSIFADDR: No such device\neth9: ERROR while getting interface flags: No such device', 1],
    ['ifconfig eth0 zorro', "zorro: Unknown host\nifconfig: `--help' gives usage information.", 1],
    ['ifconfig eth0 mtu 10', 'SIOCSIFMTU: Invalid argument', 1],
    ['ifconfig --zorro', "ifconfig: option `--zorro' not recognised.\nifconfig: `--help' gives usage information.", 1],
    ['ifconfig eth0 10.0.0.1/33', 'Usage: ifconfig [interface] [address [netmask mask]]', 3],
  ])('%s', async (command, text, status) => {
    expect(await run(`${command}; echo $?`)).toBe(`${text}\n${status}`);
  });
});

describe('what the listings show', () => {
  it('a link-local address without its zone', async () => {
    expect(await run('ifconfig eth0')).not.toContain('%eth0');
  });
  it('ip -4 addr leaves the link layer out, ip addr shows it', async () => {
    expect(await run('ip -4 addr show lo')).not.toContain('link/loopback');
    expect(await run('ip addr show lo')).toContain('link/loopback');
  });
});
