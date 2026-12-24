/**
 * Sonde : un ICMP « destination injoignable » recu pour une connexion TCP
 * deja synchronisee est une erreur douce. La connexion n'est pas coupee,
 * l'application en est informee, et le flux reprend des que la cause
 * disparait.
 *
 * Autorite : RFC 5927 §4.1 (docs/rfc/tcp/rfc5927.txt) : « most popular
 * TCP implementations treat all ICMP "hard errors" received for
 * connections in any of the synchronized states (ESTABLISHED,
 * FIN-WAIT-1, FIN-WAIT-2, CLOSE-WAIT, CLOSING, LAST-ACK, or TIME-WAIT) as
 * "soft errors" ». Linux v5.15 (net/ipv4/tcp_ipv4.c `tcp_v4_err`,
 * net/ipv6/tcp_ipv6.c `tcp_v6_err`) ne coupe que SYN-SENT et SYN-RECV, et ne
 * garde ailleurs que sk_err_soft : « If we've already connected we will keep
 * trying until we time out, or the user gives up. »
 *
 * Mesure avant le correctif : TcpStack.onIcmpUnreachable abattait toute
 * connexion citee par l'ICMP, quel que soit son etat. Sur le lab du livre
 * Syslog, fail2ban bannissait PC-ADMIN au milieu d'une authentification
 * SSH : le REJECT renvoyait un port-unreachable, le client coupait aussitot
 * (« Connection closed by srv-web port 22 ») sans FIN ni RST, et le
 * serveur gardait une connexion ESTABLISHED avec 52 octets jamais acquittes.
 *
 * Discrimination (`git stash`) : 3 des 4 cas tombent avant le correctif.
 * Passe des deux cotes : le TEMOIN, une tentative de connexion (SYN-SENT)
 * vers un port rejete reste refusee, l'erreur dure d'avant la
 * synchronisation, que la RFC 5927 et Linux gardent fatale.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { LinuxPC } from '@/network/devices/LinuxPC';
import { LinuxServer } from '@/network/devices/LinuxServer';
import { Cable } from '@/network/hardware/Cable';
import { EventBus } from '@/events/EventBus';
import { VirtualTimeScheduler } from '@/events/Scheduler';
import { resetCounters } from '@/network/core/types';
import { resetDeviceCounters } from '@/network/devices/DeviceFactory';
import { Logger } from '@/network/core/Logger';
import type { TcpSocket } from '@/network/tcp/TcpStack';
import type { TcpErrorReport } from '@/network/tcp/types';

beforeEach(() => {
  resetCounters();
  resetDeviceCounters();
  Logger.reset();
});

async function twoHosts() {
  const bus = new EventBus();
  const client = new LinuxPC('CLI', 0, 0);
  const server = new LinuxServer('linux-server', 'SRV', 0, 0);
  client.setEventBus(bus); server.setEventBus(bus);
  client.powerOn(); server.powerOn();
  const cable = new Cable('c1'); cable.setEventBus(bus);
  cable.connect(client.getPort('eth0')!, server.getPort('eth0')!);
  await client.executeCommand('sudo ifconfig eth0 10.0.0.1 netmask 255.255.255.0');
  await server.executeCommand('sudo ifconfig eth0 10.0.0.2 netmask 255.255.255.0');
  const scheduler = new VirtualTimeScheduler();
  client.setScheduler(scheduler);
  server.setScheduler(scheduler);
  return { client, server, scheduler };
}

async function rejectedMidSession() {
  const lab = await twoHosts();
  const received: string[] = [];
  lab.server.getTcpStack().listen(9300, { onAccept: (socket) => { socket.onData((data) => received.push(data as string)); } });
  const socket = lab.client.getTcpStack().connect('10.0.0.2', 9300)! as TcpSocket;
  const reports: TcpErrorReport[] = [];
  socket.onErrorReport((report) => reports.push(report));
  socket.send('avant');
  await lab.server.executeCommand('iptables -A INPUT -p tcp --dport 9300 -j REJECT');
  socket.send('pendant');
  return { ...lab, socket, received, reports };
}

describe('a hard ICMP error on a synchronized TCP connection is a soft error (RFC 5927 §4.1)', () => {
  it('keeps the connection established when the peer starts rejecting mid-session', async () => {
    const { socket, received } = await rejectedMidSession();
    expect(received.join('')).toBe('avant');
    expect(socket.state).toBe('established');
  });

  it('reports the ICMP error to the application instead of tearing the connection down', async () => {
    const { reports } = await rejectedMidSession();
    expect(reports).toContainEqual({ source: 'icmp', icmpType: 'destination-unreachable', code: 3, from: '10.0.0.2' });
  });

  it('delivers the held data once the rejecting rule is gone', async () => {
    const { server, scheduler, received } = await rejectedMidSession();
    await server.executeCommand('iptables -D INPUT -p tcp --dport 9300 -j REJECT');
    scheduler.advance(10_000);
    expect(received.join('')).toBe('avantpendant');
  });

  it('witness: a connection attempt to a rejected port is still refused', async () => {
    const { client, server } = await twoHosts();
    server.getTcpStack().listen(9301, { onAccept: () => {} });
    await server.executeCommand('iptables -A INPUT -p tcp --dport 9301 -j REJECT');
    expect(client.getTcpStack().connectOutcome('10.0.0.2', 9301)).toBe('refused');
  });
});
