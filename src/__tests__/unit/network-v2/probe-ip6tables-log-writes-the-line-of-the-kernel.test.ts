/*
 * An IPv6 datagram met by `-j LOG` gave a line of our own: `SRC=fe80::…%eth0`, no MAC, LEN, TC, HOPLIMIT nor FLOWLBL, ICMPv6 as
 * `PROTO=58`. UFW writes these lines in /var/log/ufw.log for every refused IPv6 packet.
 *
 * Port of dump_ipv6_packet and dump_ipv6_mac_header, net/netfilter/nf_log_syslog.c, Linux 5.15.
 *
 * Measured against the commit before (5886aaaf8, in a worktree): 3 of the 4 cases fall. Passes either way: the IPv4 line (witness).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';

let left: LinuxServer;
let right: LinuxServer;
const FD1 = 'fd00:0000:0000:0000:0000:0000:0000:0001';
const FD2 = 'fd00:0000:0000:0000:0000:0000:0000:0002';
const logged = async (prefix: string): Promise<string[]> => (await right.executeCommand(`grep -o '${prefix}.*' /var/log/kern.log`)).split('\n').filter((line) => line !== '');

beforeEach(async () => {
  left = new LinuxServer('linux-server', 'L', 0, 0);
  right = new LinuxServer('linux-server', 'R', 200, 0);
  left.powerOn();
  right.powerOn();
  new Cable('c').connect(left.getPort('eth0')!, right.getPort('eth0')!);
  await left.executeCommand('ip -6 addr add fd00::1/64 dev eth0; ip addr add 10.0.0.1/24 dev eth0');
  await right.executeCommand('ip -6 addr add fd00::2/64 dev eth0; ip addr add 10.0.0.2/24 dev eth0');
});

describe('ip6tables -j LOG', () => {
  it('an echo request', async () => {
    await right.executeCommand("ip6tables -A INPUT -p icmpv6 --icmpv6-type echo-request -j LOG --log-prefix 'V6 '");
    await left.executeCommand('ping -6 -c 1 fd00::2');
    expect((await logged('V6 '))[0]).toMatch(new RegExp(
      `^V6 IN=eth0 OUT= MAC=([0-9a-f]{2}:){12}86:dd SRC=${FD1} DST=${FD2} LEN=104 TC=0 HOPLIMIT=64 FLOWLBL=\\d+ PROTO=ICMPv6 TYPE=128 CODE=0 ID=\\d+ SEQ=1 ?$`));
  });
  it('a connection request', async () => {
    await right.executeCommand("ip6tables -A INPUT -p tcp --dport 22 -j LOG --log-prefix 'V6 '");
    await left.executeCommand('nc -6 -zv -w 1 fd00::2 22');
    expect((await logged('V6 '))[0]).toMatch(/ HOPLIMIT=64 FLOWLBL=\d+ PROTO=TCP SPT=\d+ DPT=22 WINDOW=\d+ RES=0x00 SYN URGP=0 ?$/);
  });
  it('what the machine sends has no MAC', async () => {
    await right.executeCommand("ip6tables -A OUTPUT -p icmpv6 --icmpv6-type echo-request -j LOG --log-prefix 'V6 '; ping -6 -c 1 fd00::1");
    expect((await logged('V6 '))[0]).toMatch(new RegExp(`^V6 IN= OUT=eth0 SRC=${FD2} DST=${FD1} LEN=104 `));
  });
  it('witness: the IPv4 line', async () => {
    await right.executeCommand("iptables -A INPUT -p icmp -j LOG --log-prefix 'V4 '");
    await left.executeCommand('ping -c 1 10.0.0.2');
    expect((await logged('V4 '))[0]).toMatch(/^V4 IN=eth0 OUT= MAC=([0-9a-f]{2}:){12}08:00 SRC=10\.0\.0\.1 DST=10\.0\.0\.2 LEN=84 TOS=0x00 PREC=0x00 TTL=64 /);
  });
});
