import { concatBytes } from '@/crypto/encoding';
import { contextTag, der, TAG } from '@/network/pki/der/Asn1';
import { CONTENT_TYPE } from './Pkcs7Structure';

const INDEFINITE = 0x80;
const END_OF_CONTENTS = new Uint8Array(2);
const CONSTRUCTED = 0x20;
const WRITE_SIZE = 4096;

function indefinite(tag: number, ...parts: readonly Uint8Array[]): Uint8Array {
  return concatBytes([Uint8Array.of(tag, INDEFINITE), ...parts, END_OF_CONTENTS]);
}

export function writtenPieces(content: Uint8Array): readonly Uint8Array[] {
  const pieces: Uint8Array[] = [];
  for (let from = 0; from < content.length; from += WRITE_SIZE) pieces.push(content.subarray(from, from + WRITE_SIZE));
  return pieces;
}

export interface StreamedContent { readonly pieces: readonly Uint8Array[] }

export type EncodedContent = Uint8Array | StreamedContent | null;

export const isStreamed = (content: EncodedContent): content is StreamedContent => content !== null && 'pieces' in content;

const octetPieces = ({ pieces }: StreamedContent): readonly Uint8Array[] => pieces.filter((piece) => piece.length > 0).map(der.octetString);

export function messageSequence(content: EncodedContent, ...parts: readonly Uint8Array[]): Uint8Array {
  return isStreamed(content) ? indefinite(TAG.SEQUENCE, ...parts) : der.sequence(...parts);
}

export function messageWrapper(type: string, content: EncodedContent, structure: Uint8Array): Uint8Array {
  return messageSequence(content, der.oid(type), isStreamed(content) ? indefinite(contextTag(0, true), structure) : der.explicit(0, structure));
}

export function encapsulatedContent(type: string, content: EncodedContent): Uint8Array {
  if (content === null) return der.sequence(der.oid(type));
  if (!isStreamed(content)) return der.sequence(der.oid(type), der.explicit(0, der.octetString(content)));
  return indefinite(TAG.SEQUENCE, der.oid(type), indefinite(contextTag(0, true), indefinite(TAG.OCTET_STRING | CONSTRUCTED, ...octetPieces(content))));
}

export function encryptedContent(type: string, algorithm: Uint8Array, content: EncodedContent): Uint8Array {
  const field = content === null ? [] : isStreamed(content) ? [indefinite(contextTag(0, true), ...octetPieces(content))] : [der.implicit(0, content)];
  return messageSequence(content, der.oid(type), algorithm, ...field);
}

export function dataMessage(content: EncodedContent): Uint8Array {
  if (!isStreamed(content)) return der.sequence(der.oid(CONTENT_TYPE.data), ...(content === null ? [] : [der.explicit(0, der.octetString(content))]));
  return indefinite(TAG.SEQUENCE, der.oid(CONTENT_TYPE.data), indefinite(contextTag(0, true), indefinite(TAG.OCTET_STRING | CONSTRUCTED, ...octetPieces(content))));
}
