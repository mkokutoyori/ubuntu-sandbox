import { aesCmac } from '@/crypto/mac';
import { bytesToHex, hexToBytes } from '@/crypto/encoding';
import { MACAddress } from '../core/types';
import { ETHERTYPE_EAPOL, type SecureChannelId } from './MacsecSecY';

export const MKA_MULTICAST = '01:80:c2:00:00:03';
export const EAPOL_VERSION = 3;
export const EAPOL_TYPE_MKA = 5;
export const MKA_ALGORITHM_AGILITY = Uint8Array.from([0x00, 0x80, 0xc2, 0x01]);
export const MKA_ICV_LENGTH = 16;
const MI_LENGTH = 12;

export const PARAMETER_BASIC = 1;
export const PARAMETER_LIVE_PEERS = 1;
export const PARAMETER_POTENTIAL_PEERS = 2;
export const PARAMETER_SAK_USE = 3;
export const PARAMETER_DISTRIBUTED_SAK = 4;

export interface PeerId { readonly mi: string; readonly mn: number }

export interface MkpduBasic {
  readonly priority: number;
  readonly keyServer: boolean;
  readonly macsecDesired: boolean;
  readonly capability: number;
  readonly sci: SecureChannelId;
  readonly mi: string;
  readonly mn: number;
  readonly ckn: Uint8Array;
}

export interface MkpduSakUse {
  readonly latestAn: number;
  readonly latestTx: boolean;
  readonly latestRx: boolean;
  readonly serverMi: string;
  readonly kn: number;
  readonly lowestPn: number;
}

export interface MkpduDistributedSak {
  readonly an: number;
  readonly confidentialityOffset: number;
  readonly kn: number;
  readonly cipherSuite: string | null;
  readonly wrapped: Uint8Array;
}

export interface Mkpdu {
  readonly basic: MkpduBasic;
  readonly live: readonly PeerId[];
  readonly potential: readonly PeerId[];
  readonly sakUse?: MkpduSakUse;
  readonly distributedSak?: MkpduDistributedSak;
}

export interface EapolMka {
  readonly type: 'eapol-mka';
  readonly bytes: Uint8Array;
}

const pad4 = (length: number): number => (length + 3) & ~3;

function parameterHeader(type: number, byte2: number, length: number): Uint8Array {
  return Uint8Array.from([type, byte2, (length >> 8) & 0x0f, length & 0xff]);
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

function u32(value: number): Uint8Array {
  return Uint8Array.from([(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
}

function readU32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
}

function sciToBytes(sci: SecureChannelId): Uint8Array {
  return Uint8Array.from([...new MACAddress(sci.mac).getOctets(), (sci.port >> 8) & 0xff, sci.port & 0xff]);
}

function sciFromBytes(bytes: Uint8Array, at: number): SecureChannelId {
  return { mac: new MACAddress([...bytes.slice(at, at + 6)]).toString(), port: (bytes[at + 6] << 8) | bytes[at + 7] };
}

function peerList(type: number, peers: readonly PeerId[]): Uint8Array {
  const body = concat(peers.map((peer) => concat([hexToBytes(peer.mi), u32(peer.mn)])));
  return concat([parameterHeader(type, 0, body.length), body]);
}

function icvInput(destination: MACAddress, source: MACAddress, eapol: Uint8Array): Uint8Array {
  return concat([
    Uint8Array.from(destination.getOctets()), Uint8Array.from(source.getOctets()),
    Uint8Array.from([(ETHERTYPE_EAPOL >> 8) & 0xff, ETHERTYPE_EAPOL & 0xff]), eapol,
  ]);
}

export function encodeMkpdu(mkpdu: Mkpdu, ick: Uint8Array, destination: MACAddress, source: MACAddress): Uint8Array {
  const basic = mkpdu.basic;
  const basicBody = concat([
    sciToBytes(basic.sci), hexToBytes(basic.mi), u32(basic.mn), MKA_ALGORITHM_AGILITY, basic.ckn,
  ]);
  const flags = (basic.keyServer ? 0x80 : 0) | (basic.macsecDesired ? 0x40 : 0) | ((basic.capability & 0x03) << 4);
  const basicHeader = Uint8Array.from([1, basic.priority, flags | ((basicBody.length >> 8) & 0x0f), basicBody.length & 0xff]);
  const parts: Uint8Array[] = [basicHeader, basicBody, new Uint8Array(pad4(basicBody.length) - basicBody.length)];
  if (mkpdu.live.length > 0) parts.push(peerList(PARAMETER_LIVE_PEERS, mkpdu.live));
  if (mkpdu.potential.length > 0) parts.push(peerList(PARAMETER_POTENTIAL_PEERS, mkpdu.potential));
  if (mkpdu.sakUse) {
    const use = mkpdu.sakUse;
    const flagsByte = ((use.latestAn & 0x03) << 6) | (use.latestTx ? 0x20 : 0) | (use.latestRx ? 0x10 : 0);
    const body = concat([hexToBytes(use.serverMi), u32(use.kn), u32(use.lowestPn), new Uint8Array(12 + 8)]);
    parts.push(concat([parameterHeader(PARAMETER_SAK_USE, flagsByte, body.length), body]));
  }
  if (mkpdu.distributedSak) {
    const sak = mkpdu.distributedSak;
    const body = concat([u32(sak.kn), sak.cipherSuite === null ? new Uint8Array(0) : hexToBytes(sak.cipherSuite), sak.wrapped]);
    parts.push(concat([parameterHeader(PARAMETER_DISTRIBUTED_SAK, ((sak.an & 0x03) << 6) | ((sak.confidentialityOffset & 0x03) << 4), body.length), body, new Uint8Array(pad4(body.length) - body.length)]));
  }
  const params = concat(parts);
  const bodyLength = params.length + MKA_ICV_LENGTH;
  const header = Uint8Array.from([EAPOL_VERSION, EAPOL_TYPE_MKA, (bodyLength >> 8) & 0xff, bodyLength & 0xff]);
  const withoutIcv = concat([header, params]);
  return concat([withoutIcv, aesCmac(ick, icvInput(destination, source, withoutIcv))]);
}

export function decodeBasic(bytes: Uint8Array): MkpduBasic | null {
  if (bytes.length < 4 + 8 + MI_LENGTH + 4 + 4 + 1 || bytes[0] !== EAPOL_VERSION && bytes[0] < 2 || bytes[1] !== EAPOL_TYPE_MKA) return null;
  const at = 4;
  if (bytes[at] !== 1) return null;
  const length = ((bytes[at + 2] & 0x0f) << 8) | bytes[at + 3];
  if (length < 8 + MI_LENGTH + 4 + 4 + 1 || at + 4 + length > bytes.length) return null;
  const sciAt = at + 4;
  return {
    priority: bytes[at + 1], keyServer: (bytes[at + 2] & 0x80) !== 0, macsecDesired: (bytes[at + 2] & 0x40) !== 0,
    capability: (bytes[at + 2] >> 4) & 0x03, sci: sciFromBytes(bytes, sciAt),
    mi: bytesToHex(bytes.slice(sciAt + 8, sciAt + 8 + MI_LENGTH)), mn: readU32(bytes, sciAt + 8 + MI_LENGTH),
    ckn: bytes.slice(sciAt + 8 + MI_LENGTH + 4 + 4, sciAt + length),
  };
}

export function decodeMkpdu(bytes: Uint8Array, ick: Uint8Array, destination: MACAddress, source: MACAddress): Mkpdu | null {
  const basic = decodeBasic(bytes);
  if (basic === null || bytes.length < 4 + MKA_ICV_LENGTH) return null;
  const body = bytes.slice(0, bytes.length - MKA_ICV_LENGTH);
  const expected = aesCmac(ick, icvInput(destination, source, body));
  const received = bytes.slice(bytes.length - MKA_ICV_LENGTH);
  if (!expected.every((byte, index) => byte === received[index])) return null;
  const live: PeerId[] = [];
  const potential: PeerId[] = [];
  let sakUse: MkpduSakUse | undefined;
  let distributedSak: MkpduDistributedSak | undefined;
  const basicLength = ((bytes[6] & 0x0f) << 8) | bytes[7];
  let at = 4 + 4 + pad4(basicLength);
  while (at + 4 <= body.length) {
    const type = body[at];
    const length = ((body[at + 2] & 0x0f) << 8) | body[at + 3];
    const start = at + 4;
    if (start + length > body.length) return null;
    if (type === PARAMETER_LIVE_PEERS || type === PARAMETER_POTENTIAL_PEERS) {
      const list = type === PARAMETER_LIVE_PEERS ? live : potential;
      for (let offset = start; offset + 16 <= start + length; offset += 16) {
        list.push({ mi: bytesToHex(body.slice(offset, offset + MI_LENGTH)), mn: readU32(body, offset + MI_LENGTH) });
      }
    } else if (type === PARAMETER_SAK_USE && length >= 24) {
      const flags = body[at + 1];
      sakUse = {
        latestAn: (flags >> 6) & 0x03, latestTx: (flags & 0x20) !== 0, latestRx: (flags & 0x10) !== 0,
        serverMi: bytesToHex(body.slice(start, start + MI_LENGTH)), kn: readU32(body, start + MI_LENGTH), lowestPn: readU32(body, start + MI_LENGTH + 4),
      };
    } else if (type === PARAMETER_DISTRIBUTED_SAK && length >= 28) {
      const hasSuite = length > 28;
      distributedSak = {
        an: (body[at + 1] >> 6) & 0x03, confidentialityOffset: (body[at + 1] >> 4) & 0x03, kn: readU32(body, start),
        cipherSuite: hasSuite ? bytesToHex(body.slice(start + 4, start + 12)) : null,
        wrapped: body.slice(start + 4 + (hasSuite ? 8 : 0), start + length),
      };
    }
    at = start + pad4(length);
  }
  return { basic, live, potential, ...(sakUse ? { sakUse } : {}), ...(distributedSak ? { distributedSak } : {}) };
}
