import { IP_PROTO_UDP, type IPv4Packet, type UDPPacket } from '../../../core/types';
import { PathClock } from '../../../core/time/PathClock';
import { buildLegacyQueryMessage, nextDnsTransactionId } from '../../../dns/compat/DnsWireCompat';
import { decodeDnsMessage, encodeDnsMessage } from '../../../dns/wire/DnsMessageCodec';
import { DNS_PORT } from '../l3/FirewallDnsClient';
import { udpDatagram } from '../l3/FirewallEgress';
import type { EchoBurst, EchoProbeTarget, EchoSample } from './EchoProber';

const FIRST_SOURCE_PORT = 45000;
const SOURCE_PORTS = 4096;

export class DnsProber {
  private readonly pending = new Map<number, EchoSample>();
  private sent = 0;

  constructor(private readonly send: (iface: string, packet: IPv4Packet, gateway: string) => void) {}

  burst(target: EchoProbeTarget, domain: string, count: number, timeoutMs: number): EchoBurst {
    const samples: EchoSample[] = [];
    const identifiers: number[] = [];
    for (let probe = 0; probe < count; probe++) {
      const identifier = nextDnsTransactionId();
      const query = buildLegacyQueryMessage(identifier, domain, 'A');
      const sample: EchoSample = { sentAtMs: PathClock.now(), timeoutMs, roundTripMs: undefined };
      samples.push(sample);
      if (query === null) continue;
      this.pending.set(identifier, sample);
      identifiers.push(identifier);
      const sourcePort = FIRST_SOURCE_PORT + this.sent++ % SOURCE_PORTS;
      this.send(target.iface, udpDatagram(target.source, target.server, sourcePort, DNS_PORT, encodeDnsMessage(query)), target.gateway);
    }
    return { samples, close: () => { for (const identifier of identifiers) this.pending.delete(identifier); } };
  }

  observeReply(packet: IPv4Packet): boolean {
    const udp = packet.payload as UDPPacket | undefined;
    if (packet.protocol !== IP_PROTO_UDP || udp?.type !== 'udp' || udp.sourcePort !== DNS_PORT || !(udp.payload instanceof Uint8Array)) return false;
    const sample = this.pending.get(identifierOf(udp.payload));
    if (sample === undefined) return false;
    const elapsed = PathClock.now() - sample.sentAtMs;
    sample.roundTripMs = elapsed <= sample.timeoutMs ? elapsed : undefined;
    return true;
  }
}

function identifierOf(payload: Uint8Array): number {
  try {
    return decodeDnsMessage(payload).id;
  } catch {
    return -1;
  }
}
