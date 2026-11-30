import { aesGcmEncrypt, aesGcmDecrypt, AES_GCM_TAG_SIZE } from '@/crypto/cipher';
import { MACAddress, type EthernetFrame } from '../core/types';
import { encodePacket, decodePacket } from '../ipsec/packetCodec';

export const ETHERTYPE_MACSEC = 0x88e5;
export const ETHERTYPE_EAPOL = 0x888e;

export type MacsecCipherSuite = 'gcm-aes-128' | 'gcm-aes-256';

export const CIPHER_SUITE_IDS: Readonly<Record<MacsecCipherSuite, string>> = {
  'gcm-aes-128': '0080c20001000001',
  'gcm-aes-256': '0080c20001000002',
};

export const SAK_BYTES: Readonly<Record<MacsecCipherSuite, number>> = { 'gcm-aes-128': 16, 'gcm-aes-256': 32 };

export interface SecureChannelId {
  readonly mac: string;
  readonly port: number;
}

export function sciKey(sci: SecureChannelId): string {
  return `${sci.mac.toLowerCase()}/${sci.port}`;
}

export function sciBytes(sci: SecureChannelId): Uint8Array {
  const out = new Uint8Array(8);
  out.set(new MACAddress(sci.mac).getOctets(), 0);
  out[6] = (sci.port >> 8) & 0xff;
  out[7] = sci.port & 0xff;
  return out;
}

export interface MacsecPdu {
  readonly type: 'macsec';
  readonly an: number;
  readonly pn: number;
  readonly sci: SecureChannelId;
  readonly shortLength: number;
  readonly confidential: boolean;
  readonly body: Uint8Array;
  readonly icv: Uint8Array;
}

function secTag(pdu: Pick<MacsecPdu, 'an' | 'pn' | 'sci' | 'shortLength' | 'confidential'>): Uint8Array {
  const tag = new Uint8Array(16);
  tag[0] = (ETHERTYPE_MACSEC >> 8) & 0xff;
  tag[1] = ETHERTYPE_MACSEC & 0xff;
  tag[2] = 0x20 | (pdu.confidential ? 0x0c : 0x00) | (pdu.an & 0x03);
  tag[3] = pdu.shortLength & 0x3f;
  tag[4] = (pdu.pn >>> 24) & 0xff;
  tag[5] = (pdu.pn >>> 16) & 0xff;
  tag[6] = (pdu.pn >>> 8) & 0xff;
  tag[7] = pdu.pn & 0xff;
  tag.set(sciBytes(pdu.sci), 8);
  return tag;
}

function additionalData(destination: MACAddress, source: MACAddress, pdu: Parameters<typeof secTag>[0]): Uint8Array {
  const tag = secTag(pdu);
  const out = new Uint8Array(12 + tag.length);
  out.set(destination.getOctets(), 0);
  out.set(source.getOctets(), 6);
  out.set(tag, 12);
  return out;
}

function nonce(pdu: Pick<MacsecPdu, 'sci' | 'pn'>): Uint8Array {
  const iv = new Uint8Array(12);
  iv.set(sciBytes(pdu.sci), 0);
  iv[8] = (pdu.pn >>> 24) & 0xff;
  iv[9] = (pdu.pn >>> 16) & 0xff;
  iv[10] = (pdu.pn >>> 8) & 0xff;
  iv[11] = pdu.pn & 0xff;
  return iv;
}

interface InnerPayload { etherType: number; payload: unknown; dot1q?: unknown }

function innerBytes(frame: EthernetFrame): Uint8Array {
  const inner: InnerPayload = { etherType: frame.etherType, payload: frame.payload, ...(frame.dot1q ? { dot1q: frame.dot1q } : {}) };
  return encodePacket(inner as never);
}

export function protectFrame(
  frame: EthernetFrame, key: Uint8Array, sci: SecureChannelId, an: number, pn: number, confidential: boolean,
): EthernetFrame {
  const plain = innerBytes(frame);
  const meta = { an, pn, sci, shortLength: plain.length < 48 ? plain.length : 0, confidential };
  const aad = additionalData(frame.dstMAC, frame.srcMAC, meta);
  const sealed = confidential
    ? aesGcmEncrypt(key, nonce(meta), aad, plain)
    : { ciphertext: plain, tag: aesGcmEncrypt(key, nonce(meta), new Uint8Array([...aad, ...plain]), new Uint8Array(0)).tag };
  const pdu: MacsecPdu = { type: 'macsec', ...meta, body: sealed.ciphertext, icv: sealed.tag };
  return { srcMAC: frame.srcMAC, dstMAC: frame.dstMAC, etherType: ETHERTYPE_MACSEC, payload: pdu as never };
}

export type ValidationFailure = 'icv' | 'malformed';

export function validateFrame(frame: EthernetFrame, key: Uint8Array): EthernetFrame | ValidationFailure {
  const pdu = frame.payload as unknown as MacsecPdu | undefined;
  if (!pdu || pdu.type !== 'macsec' || pdu.icv.length !== AES_GCM_TAG_SIZE) return 'malformed';
  const aad = additionalData(frame.dstMAC, frame.srcMAC, pdu);
  let plain: Uint8Array | null;
  if (pdu.confidential) {
    plain = aesGcmDecrypt(key, nonce(pdu), aad, pdu.body, pdu.icv);
  } else {
    const expected = aesGcmEncrypt(key, nonce(pdu), new Uint8Array([...aad, ...pdu.body]), new Uint8Array(0)).tag;
    plain = expected.every((byte, index) => byte === pdu.icv[index]) ? pdu.body : null;
  }
  if (plain === null) return 'icv';
  try {
    const inner = decodePacket(plain) as unknown as InnerPayload;
    return {
      srcMAC: frame.srcMAC, dstMAC: frame.dstMAC, etherType: inner.etherType, payload: inner.payload as never,
      ...(inner.dot1q ? { dot1q: inner.dot1q as never } : {}),
    };
  } catch {
    return 'malformed';
  }
}
