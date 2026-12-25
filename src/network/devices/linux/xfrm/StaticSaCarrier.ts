import { computeIPv4Checksum, IP_PROTO_UDP, UDP_PORT_IKE_NAT_T } from '../../../core/types';
import type { ESPPacket, IPAddress, IPv4Packet, UDPPacket } from '../../../core/types';
import { computeEspIcv, IPSecEngine } from '../../../ipsec/IPSecEngine';
import type { IPSec_SA, SACryptoKeys } from '../../../ipsec/IPSecTypes';
import type { XfrmCarrier, XfrmCounters, XfrmEncapsulation, XfrmMode, XfrmSealed } from './XfrmTypes';

const IPV4_HEADER_BYTES = 20;

export interface StaticSaRequest {
  readonly source: IPAddress;
  readonly destination: IPAddress;
  readonly spi: number;
  readonly mode: XfrmMode;
  readonly keys: SACryptoKeys;
  readonly truncationBits: number | null;
  readonly replayWindow: number;
  readonly extendedSequence: boolean;
  readonly inboundSequence: number;
  readonly outboundSequence: number;
  readonly encapsulation: XfrmEncapsulation | null;
}

export function countersOfSa(sa: IPSec_SA, direction: 'in' | 'out' | 'both'): XfrmCounters {
  const inbound = direction !== 'out';
  const outbound = direction !== 'in';
  const packets = (inbound ? sa.pktsDecaps : 0) + (outbound ? sa.pktsEncaps : 0);
  return {
    bytes: (inbound ? sa.bytesDecaps : 0) + (outbound ? sa.bytesEncaps : 0),
    packets,
    usedAtMs: packets === 0 ? null : sa.lastActivityMs,
    inboundSequence: inbound ? sa.replayWindowLastSeq : 0,
    outboundSequence: outbound ? sa.outboundSeqNum : 0,
    inboundSequenceHigh: inbound ? sa.replayWindowLastSeqHigh : 0,
    outboundSequenceHigh: outbound ? sa.outboundSeqNumHigh : 0,
    replayBitmap: inbound ? [...sa.replayBitmap].map(word => word >>> 0) : [],
    replayed: inbound ? sa.pktsReplay : 0,
    integrityFailures: inbound ? sa.recvErrors - sa.pktsReplay : 0,
  };
}

function withChecksum(packet: IPv4Packet): IPv4Packet {
  return { ...packet, headerChecksum: computeIPv4Checksum({ ...packet, headerChecksum: 0 }) };
}

export class StaticSaCarrier implements XfrmCarrier {
  private readonly key: string;
  private readonly sa: IPSec_SA;

  constructor(private readonly engine: IPSecEngine, private readonly request: StaticSaRequest) {
    this.key = `static|${request.destination}|${request.spi}`;
    this.sa = engine.installStaticSA({
      key: this.key, source: request.source, destination: request.destination, spi: request.spi,
      mode: request.mode === 'tunnel' ? 'Tunnel' : 'Transport', cryptoKeys: request.keys,
      replayWindow: request.replayWindow, extendedSequence: request.extendedSequence,
      inboundSequence: request.inboundSequence, outboundSequence: request.outboundSequence,
      udpEncapsulated: request.encapsulation !== null,
    });
  }

  seal(packet: IPv4Packet): XfrmSealed {
    const sealed = this.engine.sealWithStaticSA(this.key, packet);
    return { pathMtu: sealed.pathMtu, packets: sealed.packets.map(outer => this.dressed(outer)) };
  }

  innerMtu(): number {
    return this.sa.ipMTU;
  }

  open(outer: IPv4Packet): IPv4Packet | null {
    const esp = outer.payload as ESPPacket;
    const verified = this.verified(esp);
    if (verified === null) {
      this.sa.recvErrors++;
      return null;
    }
    return this.engine.openWithStaticSA(this.key, { ...outer, payload: verified });
  }

  counters(): XfrmCounters {
    return countersOfSa(this.sa, 'both');
  }

  release(): void {
    this.engine.removeStaticSA(this.key);
  }

  private verified(esp: ESPPacket): ESPPacket | null {
    if (this.request.keys.espEncKey !== '' && esp.ciphertext === undefined) return null;
    if (this.request.truncationBits === null) return esp;
    const expected = computeEspIcv(this.request.keys, esp);
    if (expected === undefined) return esp;
    return esp.icv === expected.slice(0, this.request.truncationBits / 4) ? { ...esp, icv: expected } : null;
  }

  private dressed(outer: IPv4Packet): IPv4Packet {
    const encapsulated = outer.protocol === IP_PROTO_UDP ? outer.payload as UDPPacket : null;
    const esp = (encapsulated === null ? outer.payload : encapsulated.payload) as ESPPacket;
    if (esp.type !== 'esp') return outer;
    const signed: ESPPacket = this.request.truncationBits === null || esp.icv === undefined
      ? esp : { ...esp, icv: esp.icv.slice(0, this.request.truncationBits / 4) };
    const payload = encapsulated === null ? signed : {
      ...encapsulated,
      sourcePort: this.request.encapsulation?.sourcePort ?? UDP_PORT_IKE_NAT_T,
      destinationPort: this.request.encapsulation?.destinationPort ?? UDP_PORT_IKE_NAT_T,
      payload: signed,
    };
    const saved = this.request.mode === 'transport' ? IPV4_HEADER_BYTES : 0;
    return withChecksum({ ...outer, payload, totalLength: outer.totalLength - saved });
  }
}
