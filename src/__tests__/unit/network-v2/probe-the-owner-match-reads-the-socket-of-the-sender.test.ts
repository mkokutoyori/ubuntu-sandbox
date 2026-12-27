/*
 * -m owner and LOG --log-uid. Authority: net/netfilter/xt_owner.c and nf_log_syslog.c (nf_log_dump_sk_uid_gid) of Linux 5.15,
 * extensions/libxt_owner.c of iptables 1.8.7. Before, a rule with -m owner was accepted, listed and never matched, --log-uid was saved
 * and wrote nothing, and a user name was kept as typed where iptables stores its number.
 *
 * DISCRIMINATION
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let client: LinuxServer;
let server: LinuxServer;
const run = async (command: string): Promise<string> => (await client.executeCommand(command)).trimEnd();
const as = (user: string, command: string): Promise<string> => run(`su ${user} -c '${command}'`);

beforeEach(async () => {
  client = new LinuxServer('linux-server', 'CLIENT');
  server = new LinuxServer('linux-server', 'SERVER');
  new Cable('c1').connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await run('ip addr add 10.0.0.1/24 dev eth0; ip -6 addr add 2001:db8::1/64 dev eth0; useradd -m alice; useradd -m bob; groupadd -g 2000 devs; usermod -aG devs bob');
  await server.executeCommand('ip addr add 10.0.0.2/24 dev eth0; ip -6 addr add 2001:db8::2/64 dev eth0; systemctl start nginx');
});

const reached = async (user: string): Promise<boolean> => (await as(user, 'ping -c 1 -W 1 10.0.0.2')).includes(' 0% packet loss');

describe('-m owner', () => {
  it('WITNESS everyone reaches the server without a rule', async () => {
    expect([await reached('alice'), await reached('bob')]).toEqual([true, true]);
  });

  it('refuses one user and lets the other pass', async () => {
    await run('iptables -A OUTPUT -m owner --uid-owner alice -j DROP');
    expect([await reached('alice'), await reached('bob')]).toEqual([false, true]);
  });

  it('decides on TCP: only root may open a web page', async () => {
    await run('iptables -A OUTPUT -p tcp --dport 80 -m owner ! --uid-owner root -j REJECT');
    expect(await run('curl -s -o /dev/null -w "%{http_code}" http://10.0.0.2/')).toBe('200');
    expect(await as('alice', 'curl -s -o /dev/null http://10.0.0.2/; echo $?')).toBe('7');
  });

  it('a group is the primary one, unless --suppl-groups', async () => {
    await run('iptables -A OUTPUT -m owner --gid-owner devs -j DROP');
    expect(await reached('bob')).toBe(true);
    await run('iptables -F OUTPUT; iptables -A OUTPUT -m owner --gid-owner 1999-2001 --suppl-groups -j DROP');
    expect([await reached('alice'), await reached('bob')]).toEqual([true, false]);
  });

  it('a packet of the kernel has no owner', async () => {
    await run('iptables -A OUTPUT -m owner --uid-owner 0-65535 -j DROP');
    expect(await server.executeCommand('ping -c 1 10.0.0.1')).toContain(' 0% packet loss');
  });

  it('stores numbers and refuses what libxt_owner and the kernel refuse', async () => {
    await run('iptables -A OUTPUT -m owner ! --uid-owner alice -j ACCEPT');
    expect(await run('iptables -S OUTPUT | tail -1')).toBe(`-A OUTPUT -m owner ! --uid-owner ${await run('id -u alice')} -j ACCEPT`);
    expect(await run('iptables -L OUTPUT | tail -1')).toMatch(/! owner UID match alice$/);
    expect(await run('iptables -A OUTPUT -m owner --uid-owner nobodyx -j DROP 2>&1 | head -1')).toBe('iptables v1.8.7 (nf_tables): owner: Bad value for "--uid-owner" option: "nobodyx"');
    expect(await run('iptables -A OUTPUT -m owner -j DROP 2>&1 | head -1')).toBe('iptables v1.8.7 (nf_tables): owner: At least one of --uid-owner, --gid-owner or --socket-exists is required');
    expect(await run('iptables -A INPUT -m owner --uid-owner 0 -j DROP 2>&1; echo $?')).toBe('iptables v1.8.7 (nf_tables):  RULE_APPEND failed (Invalid argument): rule in chain INPUT\n4');
  });
});

describe('--log-uid', () => {
  it('names the sender, over IPv4 and IPv6, and nobody for the kernel', async () => {
    await run('iptables -A OUTPUT -j LOG --log-uid --log-prefix "OUT4 "; ip6tables -A OUTPUT -p icmpv6 -j LOG --log-uid --log-prefix "OUT6 "');
    const id = await run('id -u alice; id -g alice');
    const [uid, gid] = id.split('\n');
    await as('alice', 'ping -c 1 10.0.0.2');
    await as('alice', 'ping -6 -c 1 2001:db8::2');
    await server.executeCommand('ping -c 1 10.0.0.1');
    const log = await run('dmesg');
    expect(log).toMatch(new RegExp(`OUT4 IN= OUT=eth0 .*TYPE=8 .*UID=${uid} GID=${gid} *$`, 'm'));
    expect(log).toMatch(new RegExp(`OUT6 IN= OUT=eth0 .*TYPE=128 .*UID=${uid} GID=${gid} *$`, 'm'));
    expect(log).toMatch(/OUT4 IN= OUT=eth0 .*TYPE=0 CODE=0 ID=\d+ SEQ=1 *$/m);
  });
});
