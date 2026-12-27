/**
 * Without a name server that answers, glibc returns EAI_AGAIN and every client
 * prints gai_strerror(EAI_AGAIN), "Temporary failure in name resolution"; a name
 * the DNS denies is EAI_NONAME, "Name or service not known". The machine kept the
 * cause of a failed lookup for ping, wget, nc and traceroute only; ssh, scp, telnet,
 * rsync, radclient, ssh-keyscan, logger, openssl and mount.nfs wrote the second
 * sentence by hand.
 *
 * Before the change 9 of the 12 cases fall. The witnesses pass either way: ping,
 * and a name that a DNS server really denies, for ping and for ssh.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { IPAddress, SubnetMask } from '@/network/core/types';
import { Cable } from '@/network/hardware/Cable';

const AGAIN = 'Temporary failure in name resolution';
const DENIED = 'Name or service not known';

let server: LinuxServer;
const run = (line: string): Promise<string> => server.executeCommand(line);

beforeEach(() => {
  server = new LinuxServer('linux-server', 'SRV', 0, 0);
  server.powerOn();
});

describe('nobody answers the resolver', () => {
  it.each([
    ['ssh nosuch.example id', `ssh: Could not resolve hostname nosuch.example: ${AGAIN}`],
    ['scp /etc/hostname nosuch.example:/tmp', `ssh: Could not resolve hostname nosuch.example: ${AGAIN}`],
    ['telnet nosuch.example', `telnet: could not resolve nosuch.example/telnet: ${AGAIN}`],
    ['rsync /etc/hostname nosuch.example::m/', `nosuch.example 873: ${AGAIN}`],
    ['radclient nosuch.example auth x', `radclient: Failed to find IP address for host nosuch.example: ${AGAIN}`],
    ['ssh-keyscan -t rsa nosuch.example', `getaddrinfo nosuch.example: ${AGAIN}`],
    ['logger -n nosuch.example x', `logger: failed to resolve name nosuch.example port syslog: ${AGAIN}`],
    ['openssl s_client -connect nosuch.example:443', AGAIN],
    ['mount -t nfs nosuch.example:/x /mnt', `mount.nfs: Failed to resolve server nosuch.example: ${AGAIN}`],
  ])('%s', async (line, said) => {
    expect(await run(line)).toContain(said);
  });

  it('WITNESS ping', async () => {
    expect(await run('ping -c1 nosuch.example')).toBe(`ping: nosuch.example: ${AGAIN}`);
  });
});

describe('a server denies the name', () => {
  beforeEach(async () => {
    const dns = new LinuxServer('linux-server', 'DNS', 0, 0);
    dns.powerOn();
    new Cable('c').connect(server.getPorts()[0], dns.getPorts()[0]);
    server.configureInterface('eth0', new IPAddress('10.0.0.1'), new SubnetMask('255.255.255.0'));
    dns.configureInterface('eth0', new IPAddress('10.0.0.2'), new SubnetMask('255.255.255.0'));
    dns.dnsService.addRecord({ name: 'www.example', type: 'A', value: '10.0.0.2', ttl: 3600 });
    dns.dnsService.start();
    await run('rm /etc/resolv.conf; echo nameserver 10.0.0.2 > /etc/resolv.conf');
  });

  it('WITNESS ping', async () => {
    expect(await run('ping -c1 nosuch.example')).toBe(`ping: nosuch.example: ${DENIED}`);
  });

  it('WITNESS ssh', async () => {
    expect(await run('ssh nosuch.example id')).toBe(`ssh: Could not resolve hostname nosuch.example: ${DENIED}`);
  });
});
