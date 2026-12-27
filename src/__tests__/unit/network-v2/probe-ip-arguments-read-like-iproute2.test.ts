/**
 * The `ip` command reads its words as iproute2 6.1.0 does (tag v6.1.0 of github.com/iproute2/iproute2, the release ubuntu:24.04 ships and the
 * one `ss` already announces): ip/ip.c (global options, object table), lib/utils.c (matches, get_prefix, NEXT_ARG, invarg, duparg, duparg2),
 * ip/ipaddress.c, iplink.c, iplink_vlan.c, iplink_bond.c, link_veth.c, iproute.c, ipneigh.c, iprule.c, iptunnel.c, ipnetns.c. The sentences that
 * start with `Error:` and end the exit status 2 are the extended acknowledgements of Linux 5.15 (vlan_netlink.c, rtnetlink.c, neighbour.c,
 * fib_semantics.c, bond_main.c), the kernel the machine announces. The lines measured on a real ubuntu:24.04 are the `network` corpus of
 * probe-linux-coreutils-differential, which lost its 38 `ip` divergences in the same change.
 * Discriminated on the previous commit (2df14e25b): 20 of the 22 cases fall. The two that pass either way are the witnesses, `the lab itself
 * works` and `an address outside the wanted prefix length is refused`.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { GenericSwitch } from '@/network/devices/GenericSwitch';

let pc: LinuxPC;
const run = async (command: string): Promise<string> => (await pc.executeCommand(command)).trimEnd();
const root = (command: string): Promise<string> => run(`sudo ${command}`);
const withStatus = (command: string): Promise<string> => run(`sudo ${command}; echo rc=$?`);

beforeEach(async () => {
  pc = new LinuxPC('linux-pc', 'PC1');
  const lan = new GenericSwitch('switch-generic', 'SW');
  const server = new LinuxServer('linux-server', 'SRV');
  new Cable('a').connect(pc.getPort('eth0')!, lan.getPorts()[0]);
  new Cable('b').connect(server.getPort('eth0')!, lan.getPorts()[1]);
  await root('ip addr add 10.0.0.1/24 dev eth0');
  await root('ip link set eth0 up');
});

describe('the words are abbreviated as matches() allows', () => {
  it('the lab itself works', async () => {
    expect(await run('ip addr show eth0')).toContain('inet 10.0.0.1/24');
    expect(await run('ip route')).toBe('10.0.0.0/24 dev eth0 proto kernel scope link src 10.0.0.1');
  });

  it('ip a s, ip r s, ip ro ls, and ip l s which is a set', async () => {
    expect(await run('ip a s eth0')).toBe(await run('ip addr show eth0'));
    expect(await run('ip r s')).toBe(await run('ip route show'));
    expect(await run('ip l sh eth0')).toBe(await run('ip link show dev eth0'));
    expect(await run('ip l s eth0')).toBe('');
    expect(await run('ip ro ls')).toBe(await run('ip route list'));
  });

  it('ip a a, ip r a and ip a d change the machine', async () => {
    expect(await root('ip a a 10.9.0.1/24 dev eth0')).toBe('');
    expect(await run('ip -4 -o a s eth0')).toContain('10.9.0.1/24');
    expect(await root('ip r a 172.16.0.0/16 via 10.0.0.254')).toBe('');
    expect(await run('ip r')).toContain('172.16.0.0/16 via 10.0.0.254 dev eth0');
    expect(await root('ip a d 10.9.0.1/24 dev eth0')).toBe('');
    expect(await run('ip -4 -o a s eth0')).not.toContain('10.9.0.1/24');
  });

  it('a global option may be written in full or shortened', async () => {
    expect(await run('ip -stat link show eth0')).toBe(await run('ip -s link show eth0'));
    expect(await run('ip -family inet addr show eth0')).toBe(await run('ip -4 addr show eth0'));
    expect(await run('ip --oneline addr show eth0')).toBe(await run('ip -o addr show eth0'));
    expect(await run('ip -V')).toMatch(/^ip utility, iproute2-6\.1\.0/);
  });
});

describe('a complaint goes to stderr, with the status of the function that wrote it', () => {
  it('nothing reaches a pipe when the command fails', async () => {
    expect(await run('ip route add bogus 2>/dev/null; echo rc=$?')).toBe('rc=1');
    expect(await run('ip addr show dev nosuch 2>/dev/null; echo rc=$?')).toBe('rc=1');
    expect(await run('ip help 2>/dev/null | wc -l')).toBe('0');
  });

  it('usage, incomplete lines and wrong values exit 255, addresses exit 1, the kernel exits 2', async () => {
    expect(await withStatus('ip route add 10.0.0.0/33 dev lo')).toBe('Error: any valid prefix is expected rather than "10.0.0.0/33".\nrc=1');
    expect(await withStatus('ip route add 10.8.0.0/16 via')).toBe('Command line is not complete. Try option "help"\nrc=255');
    expect(await withStatus('ip link set eth0 promisc maybe')).toBe('Error: argument of "promisc" must be "on" or "off", not "maybe"\nrc=1');
    expect(await withStatus('ip route add 172.16.0.0/16 via 192.0.2.1')).toBe('Error: Nexthop has invalid gateway.\nrc=2');
    expect(await withStatus('ip addr add 10.0.0.1/24 dev eth0')).toBe('RTNETLINK answers: File exists\nrc=2');
  });

  it('an address outside the wanted prefix length is refused', async () => {
    expect(await root('ip addr add 10.0.0.1/33 dev eth0')).toBe('Error: any valid prefix is expected rather than "10.0.0.1/33".');
  });
});

describe('addresses', () => {
  it('10.8 is 10.8.0.0 and no length is a host, as get_addr_1 has always read them', async () => {
    expect(await root('ip route add 10.8/16 via 10.0.0.254')).toBe('');
    expect(await root('ip route add 192.0.2.7 via 10.0.0.254')).toBe('');
    const routes = await run('ip route');
    expect(routes).toContain('10.8.0.0/16 via 10.0.0.254 dev eth0');
    expect(routes).toContain('192.0.2.7 via 10.0.0.254 dev eth0');
  });

  it('an address list is filtered by scope, prefix and role', async () => {
    await root('ip addr add 10.0.0.2/24 dev eth0');
    expect(await run('ip -br -4 addr show scope host')).toMatch(/^lo\s+UNKNOWN\s+127\.0\.0\.1\/8$/);
    expect(await run('ip -4 -o addr show to 10.0.0.2/32')).toMatch(/10\.0\.0\.2\/24/);
    expect(await run('ip -4 -o addr show to 10.0.0.2/32')).not.toMatch(/10\.0\.0\.1\/24/);
    const secondary = await run('ip -4 addr show dev eth0 secondary');
    expect(secondary).toContain('10.0.0.2/24');
    expect(secondary).not.toContain('10.0.0.1/24');
  });

  it('a deletion without a length works and says so, one with another length does not', async () => {
    expect(await withStatus('ip addr del 10.0.0.1/16 dev eth0')).toBe('RTNETLINK answers: Cannot assign requested address\nrc=2');
    const warned = await withStatus('ip addr del 10.0.0.1 dev eth0');
    expect(warned).toContain('Warning: Executing wildcard deletion to stay compatible with old scripts.');
    expect(warned).toMatch(/rc=0$/);
    expect(await run('ip -4 addr show dev eth0')).not.toContain('10.0.0.1');
  });

  it('the computed broadcast address is accepted, another one is not silently dropped', async () => {
    expect(await root('ip addr add 10.5.0.1/24 broadcast + dev eth0')).toBe('');
    expect(await root('ip addr add 10.6.0.1/24 brd 10.6.0.255 dev eth0')).toBe('');
    expect(await withStatus('ip addr add 10.7.0.1/24 brd 10.7.0.9 dev eth0')).toBe('RTNETLINK answers: Operation not supported\nrc=2');
  });
});

describe('links', () => {
  it('the mtu, the queue and the type say what is wrong with them', async () => {
    expect(await withStatus('ip link set eth0 mtu 12')).toBe('Error: mtu less than device minimum.\nrc=2');
    expect(await withStatus('ip link set eth0 mtu 999999')).toBe('Error: mtu greater than device maximum.\nrc=2');
    expect(await withStatus('ip link add x0 type nosuchtype')).toBe('Error: Unknown device type.\nrc=2');
    expect(await withStatus('ip link add x0 type dummy extra')).toBe('Garbage instead of arguments "extra ...". Try "ip link help".\nrc=1');
  });

  it('a VLAN names the missing half', async () => {
    expect(await withStatus('ip link add link eth0 name eth0.7 type vlan')).toBe('Error: 8021q: VLAN properties not specified.\nrc=2');
    expect(await withStatus('ip link add link eth0 name eth0.7 type vlan id 4095')).toBe('Error: 8021q: Invalid VLAN id.\nrc=2');
    expect(await run('sudo ip link add link eth0 name eth0.7 type vlan bogus 2>&1 | head -1')).toBe('vlan: unknown command "bogus"?');
    expect(await root('ip link add link eth0 name eth0.7 type vlan id 7')).toBe('');
    expect(await run('ip -br link show type vlan')).toMatch(/^eth0\.7\s/);
  });

  it('attributes given at creation are applied', async () => {
    expect(await root('ip link add veth-a mtu 1400 type veth peer name veth-b')).toBe('');
    expect(await run('ip link show veth-a')).toContain('mtu 1400');
    expect(await run('ip link show veth-b')).toContain('mtu 1500');
    expect(await root('ip link add bond0 type bond mode active-backup miimon 100')).toBe('');
    expect(await run('cat /proc/net/bonding/bond0')).toContain('Bonding Mode: fault-tolerance (active-backup)');
  });

  it('a card that is up is not enslaved', async () => {
    await root('ip link add bond0 type bond');
    expect(await withStatus('ip link set eth1 up; sudo ip link set eth1 master bond0')).toBe('Error: Device can not be enslaved while up.\nrc=2');
    expect(await withStatus('ip link set eth1 down; sudo ip link set eth1 master bond0')).toBe('rc=0');
    expect(await run('ip link show eth1')).toMatch(/<[^>]*UP[^>]*>.*master bond0/);
  });
});

describe('routes', () => {
  it('src, dev, metric and proto are kept and select the route to delete', async () => {
    await root('ip addr add 10.0.0.2/24 dev eth0');
    expect(await root('ip route add 172.20.0.0/16 via 10.0.0.254 src 10.0.0.2 metric 5')).toBe('');
    expect(await root('ip route add 172.21.0.0/16 dev eth0 metric 7')).toBe('');
    expect(await run('ip route show 172.20.0.0/16')).toBe('172.20.0.0/16 via 10.0.0.254 dev eth0 src 10.0.0.2 metric 5');
    expect(await run('ip route show 172.21.0.0/16')).toBe('172.21.0.0/16 dev eth0 scope link metric 7');
    expect(await root('ip route add 172.22.0.0/16 via 10.0.0.254 src 10.77.0.1')).toBe('Error: Invalid prefsrc address.');
    expect(await root('ip route del 172.20.0.0/16 metric 6')).toBe('RTNETLINK answers: No such process');
    expect(await root('ip route del 172.20.0.0/16 metric 5')).toBe('');
  });

  it('a deletion removes one route, not every route to the prefix', async () => {
    await root('ip route add 172.30.0.0/16 via 10.0.0.253 metric 1');
    await root('ip route add 172.30.0.0/16 via 10.0.0.254 metric 2');
    await root('ip route del 172.30.0.0/16');
    expect(await run('ip route show 172.30.0.0/16')).toBe('172.30.0.0/16 via 10.0.0.254 dev eth0 metric 2');
  });

  it('flush removes what the selector names', async () => {
    await root('ip route add 172.16.0.0/16 via 10.0.0.254 table 100');
    await root('ip route add 172.17.0.0/16 via 10.0.0.254');
    expect(await withStatus('ip route flush')).toBe('"ip route flush" requires arguments.\nrc=1');
    expect(await root('ip route flush table 100')).toBe('');
    expect(await run('ip route show table 100')).toBe('');
    expect(await run('ip route')).toContain('172.17.0.0/16');
    expect(await root('ip route flush root 172.0.0.0/8')).toBe('');
    expect(await run('ip route')).not.toContain('172.17.0.0/16');
  });

  it('an attribute the engine does not carry is refused rather than dropped', async () => {
    expect(await withStatus('ip route add 172.16.0.0/16 via 10.0.0.254 mtu 1400')).toBe('RTNETLINK answers: Operation not supported\nrc=2');
    expect(await run('ip route')).not.toContain('172.16.0.0/16');
  });
});

describe('rules, neighbours, namespaces and batches', () => {
  it('a rule is filtered, refused twice and flushed', async () => {
    expect(await root('ip rule add from 10.0.0.0/24 lookup 100 pref 500')).toBe('');
    expect(await root('ip rule add from 10.0.0.0/24 lookup 100 pref 500')).toBe('RTNETLINK answers: File exists');
    expect(await run('ip rule show table 100')).toBe('500:\tfrom 10.0.0.0/24 lookup 100');
    await root('ip rule flush');
    expect(await run('ip rule')).toBe('0:\tfrom all lookup local');
  });

  it('a neighbour is added once, read by state and deleted', async () => {
    expect(await root('ip neigh add 10.0.0.9 lladdr 02:00:00:00:09:09 dev eth0')).toBe('');
    expect(await root('ip neigh add 10.0.0.9 lladdr 02:00:00:00:09:09 dev eth0')).toBe('RTNETLINK answers: File exists');
    expect(await run('ip neigh show nud permanent')).toBe('10.0.0.9 dev eth0 lladdr 02:00:00:00:09:09 PERMANENT');
    expect(await run('ip neigh show nud stale')).toBe('');
    expect(await run('ip neigh get 10.0.0.9 dev eth0')).toContain('02:00:00:00:09:09');
  });

  it('-n runs the line in the namespace, -batch reads a file and stops at the first failure', async () => {
    await root('ip netns add blue');
    expect(await root('ip -n blue route add 172.31.0.0/16 via 10.0.0.254')).toBe('');
    expect(await root('ip -n blue route show 172.31.0.0/16')).toBe('172.31.0.0/16 via 10.0.0.254 dev eth0');
    expect(await run('ip route show 172.31.0.0/16')).toBe('');
    await run("printf 'addr add 10.40.0.1/24 dev eth0\\n# a comment\\nroute add bogus\\naddr add 10.41.0.1/24 dev eth0\\n' > /tmp/net.batch");
    expect(await withStatus('ip -batch /tmp/net.batch')).toBe('Error: any valid prefix is expected rather than "bogus".\nCommand failed /tmp/net.batch:3\nrc=1');
    const addresses = await run('ip -4 addr show dev eth0');
    expect(addresses).toContain('10.40.0.1/24');
    expect(addresses).not.toContain('10.41.0.1/24');
  });
});
