import { IPAddress } from '@/network/core/types';
import type { ControlPlaneUdpEndpoint } from '@/network/devices/udp/ControlPlaneUdpEndpoint';
import { hexToBytes } from '@/crypto/encoding';
import { DtlsHelloGate } from '@/network/tls/dtls/DtlsHelloGate';
import { legacySuiteByOpensslName } from '@/network/tls/legacy/legacyCipherSuites';
import { randomHex } from '@/network/tls/legacy/LegacyHandshake';
import type { DtlsSessionSecrets } from '@/network/tls/dtls/DtlsResumedChannel';
import type { AsaSslSession } from './AsaSslSession';

const OWNER = 'webvpn';
const SESSION_ID_BYTES = 32;
const MASTER_SECRET = /^[0-9A-Fa-f]{96}$/;
const PREFERRED_SUITES = [
  'ECDHE-RSA-AES256-GCM-SHA384', 'AES256-GCM-SHA384', 'ECDHE-RSA-AES128-GCM-SHA256', 'AES128-GCM-SHA256', 'DHE-RSA-AES256-SHA', 'AES256-SHA', 'DHE-RSA-AES128-SHA', 'AES128-SHA',
];

export function agreedSecrets(offered: string, master: string, sessionId: string = randomHex(SESSION_ID_BYTES)): DtlsSessionSecrets | undefined {
  const names = offered.split(':');
  const suite = legacySuiteByOpensslName(PREFERRED_SUITES.find((name) => names.includes(name)) ?? '');
  return suite === undefined || !MASTER_SECRET.test(master) ? undefined : { sessionId, master: hexToBytes(master), suite };
}

export class AsaDatagramGate {
  private port?: number;
  private readonly hellos = new DtlsHelloGate();
  private readonly bound = new Map<string, AsaSslSession>();

  constructor(private readonly udp: () => ControlPlaneUdpEndpoint, private readonly sessions: () => readonly AsaSslSession[]) {}

  listenOn(port: number | undefined): void {
    if (this.port === port) return;
    if (this.port !== undefined) this.udp().udpClose(this.port);
    this.port = port;
    this.bound.clear();
    if (port !== undefined) this.udp().udpBind(port, ({ sourceIP, udp }) => { if (udp.payload instanceof Uint8Array) this.receive(sourceIP.toString(), udp.sourcePort, udp.payload); }, OWNER);
  }

  private receive(address: string, sourcePort: number, datagram: Uint8Array): void {
    const peer = `${address}:${sourcePort}`;
    const reply = (bytes: Uint8Array): void => { this.udp().sendUdpDatagramTo(new IPAddress(address), sourcePort, this.port ?? 0, bytes); };
    const verdict = this.hellos.judge(datagram, peer);
    if (verdict?.kind === 'challenge') { reply(verdict.datagram); return; }
    if (verdict?.kind === 'proven') {
      const session = this.sessions().find(({ datagramSecrets }) => datagramSecrets?.sessionId === verdict.hello.sessionId);
      if (session === undefined) return;
      for (const [known, each] of this.bound) if (each === session || !this.sessions().includes(each)) this.bound.delete(known);
      this.bound.set(peer, session);
      session.openDatagrams(verdict.hello.random, sourcePort, reply);
    }
    this.bound.get(peer)?.receiveDatagram(datagram);
  }
}
