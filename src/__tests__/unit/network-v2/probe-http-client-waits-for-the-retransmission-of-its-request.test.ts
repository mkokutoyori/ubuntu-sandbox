/**
 * RFC 9293 section 3.8.1: a segment lost on the wire is retransmitted, and the
 * application waits for it. Measured before: `Http1ClientSession.sendAsync` gave
 * the answer 64 microtasks, so a lost request segment, or a lost acknowledgement
 * of the handshake, ended in `curl: (52) Empty reply from server` although TCP
 * sent it again one second later (15 of 40 requests at 20 % loss).
 *
 * On the previous commit the lossy case falls (each request had at least one chance
 * in five to fail, so 30 in a row pass once in 800). The other case is the
 * witness: without loss the same lab answers either way.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { IPAddress, SubnetMask } from '@/network/core/types';

describe('an HTTP request lost on the wire', () => {
  let pc: LinuxPC;

  beforeEach(async () => {
    pc = new LinuxPC('linux-pc', 'PC');
    const server = new LinuxServer('linux-server', 'SRV');
    pc.getPort('eth0')!.configureIP(new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    server.getPort('eth0')!.configureIP(new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    new Cable('c').connect(pc.getPort('eth0')!, server.getPort('eth0')!);
    await server.executeCommand('systemctl start nginx');
  });

  it('witness: without loss the page comes back', async () => {
    expect(await pc.executeCommand('curl -s http://10.0.0.2/')).toMatch(/nginx/i);
  });

  it('with 20 % loss no request ends in an empty reply', async () => {
    await pc.executeCommand('ping -c 1 10.0.0.2');
    await pc.executeCommand('sudo tc qdisc add dev eth0 root netem loss 20%');
    for (let request = 0; request < 30; request++) {
      expect(await pc.executeCommand('curl -sS http://10.0.0.2/')).not.toContain('Empty reply');
    }
  }, 60_000);
});
