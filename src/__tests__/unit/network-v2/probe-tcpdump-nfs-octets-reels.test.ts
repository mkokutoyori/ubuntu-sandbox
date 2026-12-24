/**
 * Probe: an NFS session between two Linux machines is read by tcpdump through the NFS printer of tcpdump 4.99.4.
 *
 * Measured with a lab (an NFS server, a client and a Linux sniffer on a hub; the client mounts the export and creates, writes, reads, lists
 * and removes a file): the ONC RPC / NFSv3 bytes already cross the network as TCP segments, but `tcpdump -nn -v` printed only the TCP
 * header, with nothing for `NFS request xid ... lookup/write/read` and its reply. The printer (print-nfs.c, parsenfsfh.c and the NFS
 * branch of print-tcp.c at tag tcpdump-4.99.4) now reads the segments, and the xid map pairs each reply with its request.
 *
 * Discriminated with `git stash push -- src/network` (the new module stays, the hook of TcpdumpFormat.ts and the -u option of TcpdumpCli.ts
 * are reverted): the two NFS cases fall before the change; the witness (the capture holds TCP segments to port 2049) passes either way and
 * proves the lab sound.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { Hub } from '@/network/devices/Hub';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { installVirtualClock } from '../../support/ntpTime';

async function capture(): Promise<string> {
  const clock = installVirtualClock();
  const hub = new Hub('HUB', 4);
  const server = new LinuxServer('linux-server', 'NFS-SRV');
  const client = new LinuxServer('linux-server', 'NFS-CLI');
  const sniffer = new LinuxPC('linux-pc', 'SNIFFER');
  new Cable('a').connect(server.getPort('eth0')!, hub.getPort('eth0')!);
  new Cable('b').connect(client.getPort('eth0')!, hub.getPort('eth1')!);
  new Cable('c').connect(sniffer.getPort('eth0')!, hub.getPort('eth2')!);
  for (const [machine, address] of [[server, '10.0.0.1'], [client, '10.0.0.2'], [sniffer, '10.0.0.9']] as const) {
    await machine.executeCommand(`sudo ip addr add ${address}/24 dev eth0`);
    await machine.executeCommand('sudo ip link set eth0 up');
  }
  await server.executeCommand('mkdir -p /srv/share');
  await server.executeCommand(`sh -c 'echo "/srv/share 10.0.0.0/24(rw,sync,no_root_squash)" > /etc/exports'`);
  await server.executeCommand('systemctl start rpcbind');
  await server.executeCommand('systemctl start nfs-kernel-server');
  await client.executeCommand('mkdir -p /mnt/share');
  const pending = sniffer.executeCommand('sudo tcpdump -nn -v -c 2000 "tcp port 2049"');
  await new Promise((resolve) => setTimeout(resolve, 50));
  await client.executeCommand('mount -t nfs 10.0.0.1:/srv/share /mnt/share');
  await client.executeCommand(`sh -c 'echo hello > /mnt/share/report.txt'`);
  await client.executeCommand('cat /mnt/share/report.txt');
  await client.executeCommand('ls /mnt/share');
  await client.executeCommand('rm /mnt/share/report.txt');
  await clock.advance(5_000);
  return pending;
}

describe('tcpdump reads NFS in real bytes', () => {
  let output = '';
  beforeEach(async () => { output = await capture(); });

  it('witness: the capture holds TCP segments to port 2049', () => {
    expect(output).toMatch(/\.2049: Flags/);
  });

  it('prints the requests with their procedure and file handle', () => {
    expect(output).toMatch(/: NFS request xid \d+ \d+ lookup fh /);
    expect(output).toContain('"report.txt"');
    expect(output).toMatch(/NFS request xid \d+ \d+ write fh \S+ 6 \(6\) bytes @ 0 <(filesync|unstable|datasync)>/);
  });

  it('pairs each reply with its request through the xid map', () => {
    expect(output).toMatch(/: NFS reply xid \d+ reply ok \d+ lookup/);
    expect(output).toMatch(/: NFS reply xid \d+ reply ok \d+ write /);
    expect(output).toMatch(/NFS reply xid \d+ reply ok \d+ read/);
  });
});
