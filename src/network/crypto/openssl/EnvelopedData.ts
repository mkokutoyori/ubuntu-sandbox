import { concatBytes } from '@/crypto/encoding';
import { children, contextTag, der, DerError, expectTag, integerValue, oidValue, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { encryptedContent, messageSequence, messageWrapper, type EncodedContent } from './MessageEncoding';
import { CONTENT_TYPE } from './Pkcs7Structure';
import { encodedIdentifier, identifierFrom, type PartyIdentifier } from './SignedData';

export const AUTHENTICATED_ENVELOPE = '1.2.840.113549.1.9.16.1.23';

export interface AgreedKey { readonly identifier: PartyIdentifier; readonly encryptedKey: Uint8Array }

export type Originator =
  | { readonly kind: 'party'; readonly identifier: PartyIdentifier }
  | { readonly kind: 'ephemeral'; readonly algorithm: Uint8Array; readonly publicKey: Uint8Array };

export type Recipient =
  | { readonly kind: 'transport'; readonly version: number; readonly identifier: PartyIdentifier; readonly algorithm: Uint8Array; readonly encryptedKey: Uint8Array }
  | {
    readonly kind: 'agreement'; readonly version: number; readonly originator: Originator; readonly keyingMaterial: Uint8Array | null;
    readonly algorithm: Uint8Array; readonly keys: readonly AgreedKey[];
  }
  | { readonly kind: 'shared'; readonly version: number; readonly identifier: Uint8Array; readonly rawIdentifier: Uint8Array; readonly algorithm: Uint8Array; readonly encryptedKey: Uint8Array }
  | { readonly kind: 'password'; readonly version: number; readonly derivation: Uint8Array | null; readonly algorithm: Uint8Array; readonly encryptedKey: Uint8Array }
  | { readonly kind: 'other'; readonly raw: Uint8Array };

export interface EncryptedBody { readonly contentType: string; readonly algorithm: Uint8Array; readonly ciphertext: Uint8Array | null }

export interface EnvelopedData extends EncryptedBody {
  readonly version: number;
  readonly originatorInfo: Uint8Array | null;
  readonly recipients: readonly Recipient[];
  readonly attributes: Uint8Array | null;
  readonly tag: Uint8Array | null;
}

function encodedOriginator(originator: Originator): Uint8Array {
  if (originator.kind === 'party') return encodedIdentifier(originator.identifier);
  return der.implicit(1, joined(originator.algorithm, der.bitString(originator.publicKey)), true);
}

const joined = (...parts: readonly Uint8Array[]): Uint8Array => concatBytes(parts);

function encodedAgreedKey({ identifier, encryptedKey }: AgreedKey): Uint8Array {
  const party = identifier.kind === 'issuer' ? encodedIdentifier(identifier) : der.implicit(0, der.octetString(identifier.keyIdentifier), true);
  return der.sequence(party, der.octetString(encryptedKey));
}

function encodedRecipient(recipient: Recipient): Uint8Array {
  if (recipient.kind === 'other') return recipient.raw;
  const version = der.integer(BigInt(recipient.version));
  switch (recipient.kind) {
    case 'transport': return der.sequence(version, encodedIdentifier(recipient.identifier), recipient.algorithm, der.octetString(recipient.encryptedKey));
    case 'agreement': return der.implicit(1, joined(
      version, der.explicit(0, encodedOriginator(recipient.originator)),
      ...(recipient.keyingMaterial === null ? [] : [der.explicit(1, der.octetString(recipient.keyingMaterial))]),
      recipient.algorithm, der.sequence(...recipient.keys.map(encodedAgreedKey)),
    ), true);
    case 'shared': return der.implicit(2, joined(version, recipient.rawIdentifier, recipient.algorithm, der.octetString(recipient.encryptedKey)), true);
    case 'password': return der.implicit(3, joined(
      version, ...(recipient.derivation === null ? [] : [recipient.derivation]), recipient.algorithm, der.octetString(recipient.encryptedKey),
    ), true);
  }
}

export function encodedEnvelopedData(data: EnvelopedData, content: EncodedContent): Uint8Array {
  const authenticated = data.tag !== null;
  return messageWrapper(authenticated ? AUTHENTICATED_ENVELOPE : CONTENT_TYPE.enveloped, content, messageSequence(
    content, der.integer(BigInt(data.version)), ...(data.originatorInfo === null ? [] : [data.originatorInfo]), der.setOf(...data.recipients.map(encodedRecipient)),
    encryptedContent(data.contentType, data.algorithm, content), ...(data.attributes === null ? [] : [der.implicit(1, data.attributes, true)]),
    ...(data.tag === null ? [] : [der.octetString(data.tag)]),
  ));
}

export function encodedEncryptedData(body: EncryptedBody, content: EncodedContent): Uint8Array {
  return messageWrapper(CONTENT_TYPE.encrypted, content, messageSequence(content, der.integer(0n), encryptedContent(body.contentType, body.algorithm, content)));
}

function originatorFrom(node: DerNode): Originator {
  if (node.tag !== contextTag(1, true)) return { kind: 'party', identifier: identifierFrom(node) };
  const [algorithm, key] = children(node);
  return { kind: 'ephemeral', algorithm: algorithm.raw, publicKey: expectTag(key, TAG.BIT_STRING, 'publicKey').content.slice(1) };
}

function agreedKeyFrom(node: DerNode): AgreedKey {
  const [party, key] = children(node);
  const identifier: PartyIdentifier = party.tag === contextTag(0, true) ? { kind: 'key', keyIdentifier: children(party)[0].content } : identifierFrom(party);
  return { identifier, encryptedKey: expectTag(key, TAG.OCTET_STRING, 'encryptedKey').content };
}

function recipientFrom(node: DerNode): Recipient {
  const fields = children(node);
  const version = (): number => Number(integerValue(fields[0]));
  const key = (): Uint8Array => expectTag(fields.at(-1)!, TAG.OCTET_STRING, 'encryptedKey').content;
  switch (node.tag) {
    case TAG.SEQUENCE:
      return { kind: 'transport', version: version(), identifier: identifierFrom(fields[1]), algorithm: expectTag(fields[2], TAG.SEQUENCE, 'algorithm').raw, encryptedKey: key() };
    case contextTag(1, true): {
      const material = fields[2]?.tag === contextTag(1, true) ? children(fields[2])[0].content : null;
      return {
        kind: 'agreement', version: version(), originator: originatorFrom(children(fields[1])[0]), keyingMaterial: material,
        algorithm: fields.at(-2)!.raw, keys: children(fields.at(-1)!).map(agreedKeyFrom),
      };
    }
    case contextTag(2, true):
      return { kind: 'shared', version: version(), identifier: children(fields[1])[0].content, rawIdentifier: fields[1].raw, algorithm: fields[2].raw, encryptedKey: key() };
    case contextTag(3, true):
      return { kind: 'password', version: version(), derivation: fields[1].tag === contextTag(0, true) ? fields[1].raw : null, algorithm: fields.at(-2)!.raw, encryptedKey: key() };
    default: return { kind: 'other', raw: node.raw };
  }
}

export function encryptedBodyFrom(node: DerNode): EncryptedBody {
  const [type, algorithm, content] = children(expectTag(node, TAG.SEQUENCE, 'EncryptedContentInfo'));
  const ciphertext = content === undefined ? null : content.tag === contextTag(0, true) ? joined(...children(content).map((piece) => piece.content)) : content.content;
  return { contentType: oidValue(type), algorithm: expectTag(algorithm, TAG.SEQUENCE, 'contentEncryptionAlgorithm').raw, ciphertext };
}

export function envelopedDataFrom(node: DerNode, authenticated: boolean): EnvelopedData {
  const [version, ...rest] = children(expectTag(node, TAG.SEQUENCE, 'EnvelopedData'));
  const originatorInfo = rest[0]?.tag === contextTag(0, true) ? rest.shift()!.raw : null;
  const [recipients, body, ...trailer] = rest;
  if (recipients === undefined || body === undefined) throw new DerError('incomplete EnvelopedData');
  const attributes = trailer[0]?.tag === contextTag(1, true) ? trailer.shift()!.content : null;
  return {
    ...encryptedBodyFrom(body), version: Number(integerValue(version)), originatorInfo,
    recipients: children(expectTag(recipients, TAG.SET, 'recipientInfos')).map(recipientFrom), attributes,
    tag: authenticated ? expectTag(trailer[0], TAG.OCTET_STRING, 'mac').content : null,
  };
}
