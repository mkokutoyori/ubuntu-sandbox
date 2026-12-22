import { concatBytes } from '@/crypto/encoding';
import { encodeRecords, decodeCompleteRecords } from '@/network/http/https/TlsRecordWire';
import { encryptApplicationData, decryptApplicationData } from '@/network/http/https/ApplicationDataCipher';
import type { TlsRecord } from '@/network/tls/recordLayer';
import type { TlsServerSession } from '@/network/tls/TlsServerSession';
import type { TlsClientSession } from '@/network/tls/TlsClientSession';
import { decodeTpkt, encodeTpkt, wireBytes } from './RdpNegotiation';
import { RdpRc4Direction, type RdpSessionKeys } from './RdpStandardSecurity';

export interface RdpChannel {
  seal(pdu: unknown): Uint8Array;
  open(data: unknown): unknown[];
}

const PDU_END = 0x0a;
const TPKT_PAYLOAD_LIMIT = 0x8000;

class PduStream {
  private pending = new Uint8Array(0);

  static frame(pdu: unknown): Uint8Array {
    return new TextEncoder().encode(`${JSON.stringify(pdu)}\n`);
  }

  push(bytes: Uint8Array): unknown[] {
    this.pending = concatBytes([this.pending, bytes]) as Uint8Array<ArrayBuffer>;
    const pdus: unknown[] = [];
    for (let end = this.pending.indexOf(PDU_END); end !== -1; end = this.pending.indexOf(PDU_END)) {
      try { pdus.push(JSON.parse(new TextDecoder().decode(this.pending.subarray(0, end)))); } catch { pdus.push(null); }
      this.pending = this.pending.slice(end + 1);
    }
    return pdus;
  }
}

export class TlsRecordInbox {
  private pending = new Uint8Array(0);

  push(data: unknown): TlsRecord[] {
    const joined = concatBytes([this.pending, wireBytes(data)]);
    const { records, bytesConsumed } = decodeCompleteRecords(joined);
    this.pending = joined.slice(bytesConsumed) as Uint8Array<ArrayBuffer>;
    return records;
  }
}

type Traffic = Parameters<typeof encryptApplicationData>[0];

class TlsChannel implements RdpChannel {
  private readonly inbox = new TlsRecordInbox();
  private readonly pdus = new PduStream();
  private sentSequence = 0;
  private receivedSequence = 0;

  constructor(private readonly outgoing: Traffic, private readonly incoming: Traffic) {}

  seal(pdu: unknown): Uint8Array {
    const { records, nextSeq } = encryptApplicationData(this.outgoing, this.sentSequence, PduStream.frame(pdu));
    this.sentSequence = nextSeq;
    return encodeRecords(records);
  }

  open(data: unknown): unknown[] {
    const records = this.inbox.push(data);
    if (records.length === 0) return [];
    const { plaintext, nextSeq } = decryptApplicationData(this.incoming, this.receivedSequence, records);
    this.receivedSequence = nextSeq;
    return this.pdus.push(plaintext);
  }
}

export const tlsServerChannel = (tls: TlsServerSession): RdpChannel => new TlsChannel(tls.serverTraffic(), tls.clientTraffic());
export const tlsClientChannel = (tls: TlsClientSession): RdpChannel => new TlsChannel(tls.clientTraffic(), tls.serverTraffic());

class TpktInbox {
  private pending = new Uint8Array(0);

  push(data: unknown): Uint8Array[] {
    this.pending = concatBytes([this.pending, wireBytes(data)]) as Uint8Array<ArrayBuffer>;
    const payloads: Uint8Array[] = [];
    for (let next = decodeTpkt(this.pending); next !== null; next = decodeTpkt(this.pending)) {
      payloads.push(next.payload.slice());
      this.pending = this.pending.slice(next.consumed);
    }
    return payloads;
  }
}

export class StandardSecurityChannel implements RdpChannel {
  private readonly inbox = new TpktInbox();
  private readonly pdus = new PduStream();
  private readonly outgoing: RdpRc4Direction;
  private readonly incoming: RdpRc4Direction;

  constructor(keys: RdpSessionKeys, side: 'client' | 'server') {
    const [mine, theirs] = side === 'client' ? [keys.clientToServer, keys.serverToClient] : [keys.serverToClient, keys.clientToServer];
    this.outgoing = new RdpRc4Direction(mine, keys.sign);
    this.incoming = new RdpRc4Direction(theirs, keys.sign);
  }

  seal(pdu: unknown): Uint8Array {
    const bytes = PduStream.frame(pdu);
    const packets: Uint8Array[] = [];
    for (let at = 0; at < bytes.length; at += TPKT_PAYLOAD_LIMIT) {
      packets.push(encodeTpkt(this.outgoing.encrypt(bytes.subarray(at, at + TPKT_PAYLOAD_LIMIT))));
    }
    return concatBytes(packets);
  }

  open(data: unknown): unknown[] {
    return this.inbox.push(data).flatMap((packet) => {
      const plaintext = this.incoming.decrypt(packet);
      return plaintext === null ? [] : this.pdus.push(plaintext);
    });
  }
}

export function encodePlainPdu(pdu: unknown): Uint8Array {
  return encodeTpkt(PduStream.frame(pdu));
}

export function decodePlainPdu<T>(data: unknown): T | null {
  const packet = decodeTpkt(wireBytes(data));
  if (packet === null) return null;
  return (new PduStream().push(packet.payload)[0] ?? null) as T | null;
}
