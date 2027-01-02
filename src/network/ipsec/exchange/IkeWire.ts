import { hexToBytes, sha256, utf8ToBytes } from '@/crypto';
import { ipv4ToBytes, u16, u32 } from '@/network/core/WireBytes';
import { UDP_PORT_IKE, UDP_PORT_IKE_NAT_T } from '@/network/core/types';
import type { IkePolicyProposal, IkeV2ProposalWire, IsakmpDeleteMessage, IsakmpDpdMessage, SATrafficSelector } from '../IPSecTypes';
import { selectorPairs } from '../SelectorPairs';
import { UNSET_SPI, isIkeDatagram, isIkeExchange, type IkeDatagram, type IkeExchangeKind, type IkeExchangeMessage, type IkeHeader } from './IkeExchange';

const HEADER_BYTES = 28;
const AES_BLOCK = 16;
const NONCE_BYTES = 32;
const NON_ESP_MARKER = [0, 0, 0, 0];
const FLAG_ENCRYPTED = 0x01;
const FLAG_INITIATOR = 0x08;
const FLAG_RESPONSE = 0x20;

const V1 = { sa: 1, proposal: 2, transform: 3, ke: 4, id: 5, cert: 6, hash: 8, sig: 9, nonce: 10, notify: 11, delete: 12, vid: 13, attributes: 14, natD: 20 } as const;
const V2 = { sa: 33, ke: 34, idi: 35, idr: 36, cert: 37, auth: 39, nonce: 40, notify: 41, delete: 42, vid: 43, tsi: 44, tsr: 45, sk: 46, cp: 47, eap: 48 } as const;

const EXCHANGE_TYPE: Readonly<Record<1 | 2, Partial<Record<IkeExchangeKind, number>>>> = {
  1: { main: 2, aggressive: 4, informational: 5, transaction: 6, quick: 32 },
  2: { 'sa-init': 34, auth: 35, 'create-child-sa': 36, informational: 37 },
};

const NOTIFY = {
  INVALID_KE_PAYLOAD: 17, NO_PROPOSAL_CHOSEN: 14, INVALID_ID_INFORMATION: 18, PAYLOAD_MALFORMED: 16, AUTHENTICATION_FAILED: 24,
  TS_UNACCEPTABLE: 38, R_U_THERE: 36136, R_U_THERE_ACK: 36137, NAT_DETECTION_SOURCE_IP: 16388, NAT_DETECTION_DESTINATION_IP: 16389,
} as const;

const PROPOSAL_REFUSALS: ReadonlySet<string> = new Set([
  'No matching policy', 'No matching IKEv2 proposal', 'No matching transform', 'PFS mismatch',
]);

export function ikeNotifyFor(reason: string, version: 1 | 2): number {
  if (PROPOSAL_REFUSALS.has(reason)) return NOTIFY.NO_PROPOSAL_CHOSEN;
  if (reason.startsWith('Unimplemented DH group') || reason === 'INVALID_KE_PAYLOAD') return NOTIFY.INVALID_KE_PAYLOAD;
  if (reason === 'TS_UNACCEPTABLE') return version === 2 ? NOTIFY.TS_UNACCEPTABLE : NOTIFY.INVALID_ID_INFORMATION;
  if (version === 1 && reason === 'PSK mismatch') return NOTIFY.PAYLOAD_MALFORMED;
  if (version === 1 && reason === 'Peer ID mismatch') return NOTIFY.INVALID_ID_INFORMATION;
  return NOTIFY.AUTHENTICATION_FAILED;
}

export const VENDOR_ID = {
  natTraversal: '4a131c81070358455c5728f20e95452f',
  deadPeerDetection: 'afcad71368a1f1c96b8696fc77570100',
  xauth: '09002689dfd6b712',
} as const;

const V1_ENCRYPTION: Readonly<Record<string, readonly [number, number?]>> = {
  des: [1], '3des': [5], aes: [7, 128], 'aes 128': [7, 128], 'aes 192': [7, 192], 'aes 256': [7, 256],
};
const V1_HASH: Readonly<Record<string, number>> = { md5: 1, sha: 2, sha1: 2, sha256: 4, sha384: 5, sha512: 6 };
const V1_AUTH: Readonly<Record<string, number>> = { 'pre-share': 1, 'rsa-sig': 3, 'rsa-encr': 4 };

const V2_ENCRYPTION: Readonly<Record<string, readonly [number, number?]>> = {
  des: [2], '3des': [3], 'aes-cbc-128': [12, 128], 'aes-cbc-192': [12, 192], 'aes-cbc-256': [12, 256], 'aes-gcm-128': [20, 128], 'aes-gcm-256': [20, 256],
};
const V2_INTEGRITY: Readonly<Record<string, readonly [number, number]>> = {
  md5: [1, 1], sha1: [2, 2], sha256: [12, 5], sha384: [13, 6], sha512: [14, 7],
};

interface Payload { readonly type: number; readonly body: readonly number[] }

function chain(payloads: readonly Payload[]): number[] {
  return payloads.flatMap(({ body }, index) => [payloads[index + 1]?.type ?? 0, 0, ...u16(body.length + 4), ...body]);
}

const attribute = (type: number, value: number): number[] =>
  (value < 0x10000 ? [...u16(0x8000 | type), ...u16(value)] : [...u16(type), ...u16(4), ...u32(value)]);

function v1Policy(policy: IkePolicyProposal, index: number, last: boolean): number[] {
  const [cipher, bits] = V1_ENCRYPTION[policy.encryption.toLowerCase()] ?? [7, 128];
  const attributes = [
    ...attribute(1, cipher), ...attribute(2, V1_HASH[policy.hash.toLowerCase()] ?? 2), ...attribute(4, policy.group),
    ...attribute(3, V1_AUTH[policy.auth] ?? 1), ...attribute(11, 1), ...attribute(12, policy.lifetime),
    ...(bits === undefined ? [] : attribute(14, bits)),
  ];
  return [last ? 0 : V1.transform, 0, ...u16(attributes.length + 8), index + 1, 1, 0, 0, ...attributes];
}

function v1SaPayload(policies: readonly IkePolicyProposal[]): Payload {
  const transforms = policies.flatMap((policy, index) => v1Policy(policy, index, index === policies.length - 1));
  return { type: V1.sa, body: [...u32(1), ...u32(1), 0, 0, ...u16(transforms.length + 8), 1, 1, 0, policies.length, ...transforms] };
}

function v2Transform(type: number, id: number, bits: number | undefined, last: boolean): number[] {
  const attributes = bits === undefined ? [] : attribute(14, bits);
  return [last ? 0 : 3, 0, ...u16(attributes.length + 8), type, 0, ...u16(id), ...attributes];
}

function pseudoRandomFunctions(proposal: IkeV2ProposalWire): readonly string[] {
  return proposal.prf !== undefined && proposal.prf.length > 0 ? proposal.prf : proposal.integrity;
}

function v2SaPayload(proposals: readonly IkeV2ProposalWire[]): Payload {
  const body = proposals.flatMap((proposal, index) => {
    const wanted: [number, number, number?][] = [
      ...proposal.encryption.map((name): [number, number, number?] => { const [id, bits] = V2_ENCRYPTION[name] ?? [12, 128]; return [1, id, bits]; }),
      ...pseudoRandomFunctions(proposal).map((name): [number, number] => [2, (V2_INTEGRITY[name] ?? V2_INTEGRITY.sha256)[1]]),
      ...proposal.integrity.filter((name) => name !== '').map((name): [number, number] => [3, (V2_INTEGRITY[name] ?? V2_INTEGRITY.sha256)[0]]),
      ...proposal.dhGroup.map((group): [number, number] => [4, group]),
    ];
    const transforms = wanted.flatMap(([type, id, bits], at) => v2Transform(type, id, bits, at === wanted.length - 1));
    return [index === proposals.length - 1 ? 0 : 2, 0, ...u16(transforms.length + 8), index + 1, 1, 0, wanted.length, ...transforms];
  });
  return { type: V2.sa, body };
}

function spiBytes(spi: string): number[] {
  return Array.from(hexToBytes(spi.replace(/^0x/, '').padStart(16, '0').slice(-16)));
}

function opaque(seed: string, length: number): number[] {
  const out: number[] = [];
  for (let block = 0; out.length < length; block++) out.push(...sha256(utf8ToBytes(`${seed}|${block}`)));
  return out.slice(0, length);
}

function seedOf(message: IkeExchangeMessage, purpose: string): string {
  const { header } = message;
  return `${purpose}|${header.initiatorSpi}|${header.responderSpi}|${header.messageId}|${message.kind}|${message.number}`;
}

function shareBytes(share: string): number[] {
  const hex = share.slice(share.indexOf(':') + 1);
  return Array.from(hexToBytes(hex.length % 2 === 0 ? hex : `0${hex}`));
}

function keyPayload(message: IkeExchangeMessage): Payload[] {
  const exchange = message.offer?.keyExchange ?? message.accept?.keyExchange;
  if (exchange === undefined) return [];
  const share = shareBytes(exchange.share);
  return message.header.version === 1
    ? [{ type: V1.ke, body: share }]
    : [{ type: V2.ke, body: [...u16(exchange.group), 0, 0, ...share] }];
}

function identityBytes(identity: string): number[] {
  return /^\d+(\.\d+){3}$/.test(identity) ? [1, 0, 0, 0, ...ipv4ToBytes(identity)] : [2, 0, 0, 0, ...utf8ToBytes(identity)];
}

function notifyV2(type: number, data: readonly number[] = []): Payload {
  return { type: V2.notify, body: [0, 0, ...u16(type), ...data] };
}

function selectedV2(message: IkeExchangeMessage): IkeV2ProposalWire[] {
  const chosen = message.accept?.chosenIkev2;
  if (chosen !== undefined) return [{ name: chosen.propName, encryption: [chosen.enc], integrity: [chosen.int], dhGroup: [chosen.grp], prf: chosen.prf === undefined ? [] : [chosen.prf] }];
  return message.offer?.ikev2Proposals ?? [];
}

function clearPayloads(message: IkeExchangeMessage): Payload[] {
  const { header, kind, number } = message;
  const v1 = header.version === 1;
  if (message.reject !== undefined) {
    const type = ikeNotifyFor(message.reject, header.version);
    const data = message.invalidKeGroup === undefined ? [] : u16(message.invalidKeGroup);
    return v1 ? [{ type: V1.notify, body: [...u32(1), 1, 0, ...u16(type)] }] : [notifyV2(type, data)];
  }
  const vendorIds = (message.vendorIds ?? []).map((hex): Payload => ({ type: v1 ? V1.vid : V2.vid, body: Array.from(hexToBytes(hex)) }));
  const nonce: Payload = { type: v1 ? V1.nonce : V2.nonce, body: opaque(seedOf(message, 'nonce'), NONCE_BYTES) };
  const natHashes = [0, 1].map((side) => opaque(seedOf(message, `nat-${side}`), 20));
  if (!v1) {
    return [
      v2SaPayload(selectedV2(message)), ...keyPayload(message), nonce,
      notifyV2(NOTIFY.NAT_DETECTION_SOURCE_IP, natHashes[0]), notifyV2(NOTIFY.NAT_DETECTION_DESTINATION_IP, natHashes[1]), ...vendorIds,
    ];
  }
  const natD = natHashes.map((body): Payload => ({ type: V1.natD, body }));
  if (kind === 'main') {
    if (number >= 3) return [...keyPayload(message), nonce, ...natD, ...vendorIds];
    const policies = message.accept?.chosenPolicy === undefined ? message.offer?.policies ?? [] : [message.accept.chosenPolicy];
    return [v1SaPayload(policies), ...vendorIds];
  }
  const policies = message.accept?.chosenPolicy === undefined ? message.offer?.policies ?? [] : [message.accept.chosenPolicy];
  const identity: Payload = { type: V1.id, body: identityBytes(message.offer?.identity ?? message.accept?.identity ?? '0.0.0.0') };
  const proof: Payload[] = number === 2 ? [{ type: V1.hash, body: opaque(seedOf(message, 'hash'), 32) }] : [];
  return [v1SaPayload(policies), ...keyPayload(message), nonce, identity, ...proof, ...(number === 2 ? natD : []), ...vendorIds];
}

function childProposalLength(message: IkeExchangeMessage): number {
  const sets = message.accept?.chosenTransform === undefined ? message.offer?.transforms ?? [] : [message.accept.chosenTransform];
  return sets.reduce((total, set) => total + 12 + set.transforms.length * 12, 8);
}

const CERTIFICATE_FIXED_BYTES = 640;

function trafficSelectorsLength(message: IkeExchangeMessage): number {
  const selector = message.offer?.trafficSelectors ?? message.accept?.narrowedSelectors;
  const pairs = selector === undefined ? [] : selectorPairs(selector);
  const distinct = (side: (pair: SATrafficSelector) => string): number => Math.max(1, new Set(pairs.map(side)).size);
  return 16 + 16 * (distinct((pair) => `${pair.srcAddress}/${pair.srcWildcard}`) + distinct((pair) => `${pair.dstAddress}/${pair.dstWildcard}`));
}

function certificateLength(message: IkeExchangeMessage): number {
  const payload = message.offer?.certPayload ?? message.accept?.certPayload ?? message.certPayload;
  if (payload === undefined) return 0;
  const sizeOf = (certificate: unknown): number => {
    const { subject = '', issuer = '' } = certificate as { subject?: string; issuer?: string };
    return CERTIFICATE_FIXED_BYTES + subject.length + issuer.length;
  };
  return [payload.cert, ...payload.chain ?? []].reduce<number>((sum, certificate) => sum + sizeOf(certificate), 0) + payload.authSignature.length / 2 + 13;
}

function encryptedShape(message: IkeExchangeMessage): { first: number; length: number } {
  const v1 = message.header.version === 1;
  const share = message.offer?.keyExchange ?? message.accept?.keyExchange;
  const keyLength = share === undefined ? 0 : shareBytes(share.share).length + 8;
  const certificate = certificateLength(message);
  switch (message.kind) {
    case 'main':
    case 'aggressive':
      return { first: message.kind === 'main' ? V1.id : V1.hash, length: 12 + 36 + certificate };
    case 'quick':
      return { first: V1.hash, length: message.number === 3 ? 36 : 36 + childProposalLength(message) + 36 + keyLength + 32 };
    case 'transaction':
      return { first: V1.hash, length: 36 + 28 };
    case 'auth': {
      if (message.eap !== undefined) return { first: V2.eap, length: message.eap.length / 2 + 4 + certificate };
      const first = message.header.fromInitiator ? V2.idi : V2.idr;
      const auth = message.offer?.authMode === 'eap' ? 0 : 40;
      return { first, length: 12 + auth + certificate + childProposalLength(message) + trafficSelectorsLength(message) };
    }
    case 'create-child-sa':
      return { first: V2.sa, length: childProposalLength(message) + 36 + keyLength + (message.rekeyIke === true ? 0 : trafficSelectorsLength(message)) };
    default:
      return { first: v1 ? V1.hash : 0, length: v1 ? 36 + 16 : 0 };
  }
}

function isEncrypted(message: IkeExchangeMessage): boolean {
  if (message.kind === 'main') return message.number >= 5 && message.reject === undefined;
  if (message.kind === 'aggressive') return message.number >= 3;
  if (message.kind === 'sa-init') return false;
  return message.kind !== 'informational' || message.header.responderSpi !== UNSET_SPI;
}

function headerBytes(header: IkeHeader, firstPayload: number, exchange: number, flags: number, length: number): number[] {
  return [
    ...spiBytes(header.initiatorSpi), ...spiBytes(header.responderSpi), firstPayload, header.version === 1 ? 0x10 : 0x20,
    exchange, flags, ...u32(header.messageId >>> 0), ...u32(length),
  ];
}

function encryptedDatagram(header: IkeHeader, exchange: number, flags: number, first: number, clearLength: number, seed: string): number[] {
  if (header.version === 1) {
    const body = Math.max(1, Math.ceil(clearLength / AES_BLOCK)) * AES_BLOCK;
    return [...headerBytes(header, first, exchange, flags | FLAG_ENCRYPTED, HEADER_BYTES + body), ...opaque(seed, body)];
  }
  const sealed = AES_BLOCK + Math.ceil((clearLength + 1) / AES_BLOCK) * AES_BLOCK + AES_BLOCK;
  return [...headerBytes(header, V2.sk, exchange, flags, HEADER_BYTES + 4 + sealed), first, 0, ...u16(sealed + 4), ...opaque(seed, sealed)];
}

function exchangeBytes(message: IkeExchangeMessage): number[] {
  const { header } = message;
  const isResponse = message.number % 2 === 0;
  const flags = header.version === 1 ? 0 : (header.fromInitiator ? FLAG_INITIATOR : 0) | (isResponse ? FLAG_RESPONSE : 0);
  const kind = header.version === 1 && message.reject !== undefined ? 'informational' : message.kind;
  const exchange = EXCHANGE_TYPE[header.version][kind] ?? 0;
  if (isEncrypted(message)) {
    const shape = message.reject === undefined
      ? encryptedShape(message)
      : { first: header.version === 1 ? V1.hash : V2.notify, length: header.version === 1 ? 52 : 8 };
    return encryptedDatagram(header, exchange, flags, shape.first, shape.length, seedOf(message, 'sealed'));
  }
  const payloads = clearPayloads(message);
  const body = chain(payloads);
  return [...headerBytes(header, payloads[0]?.type ?? 0, exchange, flags, HEADER_BYTES + body.length), ...body];
}

function informationalBytes(message: IsakmpDpdMessage | IsakmpDeleteMessage): number[] {
  const header: IkeHeader = message.header ?? { version: 1, initiatorSpi: UNSET_SPI, responderSpi: UNSET_SPI, messageId: 1, fromInitiator: true };
  const answers = message.type === 'isakmp-dpd' ? message.notify === 'R-U-THERE-ACK' : message.response === true;
  const flags = header.version === 1 ? 0 : (header.fromInitiator ? FLAG_INITIATOR : 0) | (answers ? FLAG_RESPONSE : 0);
  const first = header.version === 1 ? V1.hash : message.type === 'isakmp-delete' && !answers ? V2.delete : 0;
  const clear = header.version === 1 ? 36 + 32 : first === 0 ? 0 : 12;
  const seed = `${message.type}|${header.initiatorSpi}|${header.responderSpi}|${header.messageId}|${answers}`;
  return encryptedDatagram(header, EXCHANGE_TYPE[header.version].informational ?? 0, flags, first, clear, seed);
}

function sealedV1Types(message: IkeExchangeMessage): readonly number[] {
  if (message.reject !== undefined) return [V1.hash, V1.notify];
  switch (message.kind) {
    case 'main': case 'aggressive': {
      const certified = certificateLength(message) > 0;
      const identity = message.kind === 'main' ? [V1.id] : [];
      return certified ? [...identity, V1.cert, V1.sig] : [...identity, V1.hash];
    }
    case 'quick': {
      if (message.number === 3) return [V1.hash];
      const share = message.offer?.keyExchange ?? message.accept?.keyExchange;
      return [V1.hash, V1.sa, V1.nonce, ...(share === undefined ? [] : [V1.ke]), V1.id, V1.id];
    }
    case 'transaction': return [V1.hash, V1.attributes];
    default: return [V1.hash, V1.notify];
  }
}

export function isakmpPayloadTypes(message: IkeDatagram): readonly number[] {
  if (!isIkeExchange(message)) return [V1.hash, message.type === 'isakmp-delete' ? V1.delete : V1.notify];
  return isEncrypted(message) ? sealedV1Types(message) : clearPayloads(message).map(({ type }) => type);
}

const UNDECODED_PAYLOAD_BYTES = 64;

export function ikePayloadLength(payload: unknown): number {
  if ((payload as { type?: string } | null)?.type === 'nat-t-keepalive') return 1;
  if (payload instanceof Uint8Array) return payload.length;
  return isIkeDatagram(payload) ? ikeDatagramBytes(payload).length : UNDECODED_PAYLOAD_BYTES;
}

export function ikePortFor(payload: unknown): number {
  return isIkeDatagram(payload) && payload.natTraversalPort === true ? UDP_PORT_IKE_NAT_T : UDP_PORT_IKE;
}

export function ikeDatagramBytes(message: IkeDatagram): number[] {
  const bytes = isIkeExchange(message) ? exchangeBytes(message) : informationalBytes(message);
  return message.natTraversalPort === true ? [...NON_ESP_MARKER, ...bytes] : bytes;
}
