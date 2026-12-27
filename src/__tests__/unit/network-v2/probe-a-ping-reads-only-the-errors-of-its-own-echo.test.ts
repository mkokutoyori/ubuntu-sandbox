/**
 * An ICMP error that quotes another program's datagram does not belong to a ping (iputils ping.c, receive_error_msg and ping4_parse_reply: the quoted header must be an
 * echo of this socket). Seen while the books were rendered again: `ping -c 2` to a silent address printed `From 127.0.0.53 icmp_seq=2 Destination Port Unreachable`
 * and `+1 errors`, the refusal of a DNS query sent by chronyd in the meantime.
 * On the commit before (ff45c40ba): the first three cases fall, the last one passes either way (witness: an error that quotes the echo is still printed).
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { Cable } from '@/network/hardware/Cable';

let pc: LinuxPC;
let peer: LinuxPC;

beforeEach(async () => {
  pc = new LinuxPC('linux-pc', 'PC1', 0, 0);
  peer = new LinuxPC('linux-pc', 'PC2', 0, 0);
  new Cable('c1').connect(pc.getPort('eth0')!, peer.getPort('eth0')!);
  await pc.executeCommand('sudo ip addr add 10.0.0.1/24 dev eth0');
  await pc.executeCommand('sudo ip link set eth0 up');
  await peer.executeCommand('sudo ip addr add 10.0.0.2/24 dev eth0');
  await peer.executeCommand('sudo ip link set eth0 up');
});

async function pingWhile(target: string, meanwhile: string): Promise<string> {
  const ping = pc.executeCommand(`ping -c 1 -W 2 ${target}`);
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  await pc.executeCommand(meanwhile);
  return ping;
}

describe('a ping', () => {
  it('ignores the refusal of a UDP datagram sent to another port of the silent host', async () => {
    await peer.executeCommand('sudo iptables -A INPUT -p icmp -j DROP');
    const printed = await pingWhile('10.0.0.2', 'echo x | nc -u -w 1 10.0.0.2 9999');
    expect(printed).toContain('1 packets transmitted, 0 received, 100% packet loss');
    expect(printed).not.toContain('Unreachable');
  });

  it('ignores a refusal that comes from the machine itself', async () => {
    await peer.executeCommand('sudo iptables -A INPUT -p icmp -j DROP');
    expect(await pingWhile('10.0.0.2', 'echo x | nc -u -w 1 127.0.0.1 9999')).not.toContain('errors');
  });

  it('ignores the refusal of an IPv6 datagram in the same way', async () => {
    await pc.executeCommand('sudo ip -6 addr add 2001:db8::1/64 dev eth0');
    await peer.executeCommand('sudo ip -6 addr add 2001:db8::2/64 dev eth0');
    await peer.executeCommand('sudo ip6tables -A INPUT -p ipv6-icmp --icmpv6-type echo-request -j DROP');
    const printed = await pingWhile('2001:db8::2', 'echo x | nc -6 -u -w 1 2001:db8::2 9999');
    expect(printed).toContain('1 packets transmitted, 0 received, 100% packet loss');
    expect(printed).not.toContain('nreachable');
  });

  it('witness: prints the refusal of its own echo', async () => {
    await peer.executeCommand('sudo iptables -A INPUT -p icmp -j REJECT');
    expect(await pc.executeCommand('ping -c 1 -W 1 10.0.0.2')).toMatch(/From 10\.0\.0\.2 icmp_seq=1 Destination Port Unreachable[\s\S]*\+1 errors/);
  });
});
