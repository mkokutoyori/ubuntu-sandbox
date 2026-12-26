import { equalBytes, utf8ToBytes } from '@/crypto/encoding';
import { children, contextTag, der, DerError, integerValue, oidValue, parseDer, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { cmsError } from './CmsErrors';
import { generalNameText } from './ExtensionText';
import type { QueuedError } from './OpenSslErrorQueue';
import { opensslHexDump } from './OpenSslText';
import { ATTRIBUTE, attributesOf, attributeValue, digestOfAlgorithm, signedBytes, type SignedData, type SignerRecord } from './SignedData';

export const RECEIPT_CONTENT = '1.2.840.113549.1.9.16.1.1';

const IDENTIFIER_LENGTH = 32;
const EMAIL_NAME = 1;

const addressNames = (addresses: readonly string[]): readonly Uint8Array[] => addresses.map((address) => (
  der.sequence(der.implicit(EMAIL_NAME, utf8ToBytes(address)))));

export interface ReceiptPolicy { readonly to: readonly string[]; readonly from: readonly string[]; readonly tier: -1 | 0 | 1 }

export function receiptRequest({ to, from, tier }: ReceiptPolicy, random: (length: number) => Uint8Array): Uint8Array {
  const origin = from.length > 0 ? der.implicit(1, parseDer(der.sequence(...addressNames(from))).content, true) : der.implicit(0, parseDer(der.integer(BigInt(tier))).content);
  return der.sequence(der.octetString(random(IDENTIFIER_LENGTH)), origin, der.sequence(...addressNames(to)));
}

interface ReceiptRequest { readonly identifier: Uint8Array; readonly from: DerNode; readonly to: DerNode }

function requestOf(signer: SignerRecord): ReceiptRequest | null {
  const value = attributeValue(signer.signedAttributes, ATTRIBUTE.receiptRequest);
  if (value === null || value.tag !== TAG.SEQUENCE) return null;
  const [identifier, from, to] = children(value);
  return { identifier: identifier.content, from, to };
}

const nameLines = (lists: DerNode): string[] => children(lists).flatMap((list) => children(list).map((name) => `    ${generalNameText(name)}`));

export function receiptRequestLines(data: SignedData): string[] {
  return data.signers.flatMap((signer, index) => {
    const title = `Signer ${index + 1}:`;
    const request = requestOf(signer);
    if (request === null) return [title, '  No Receipt Request'];
    const listed = request.from.tag === contextTag(1, true);
    const tier = listed ? null : Number(integerValue({ ...request.from, tag: TAG.INTEGER }));
    const from = listed ? ['  Receipts From List:', ...nameLines(request.from)]
      : [`  Receipts From${tier === 1 ? ': First Tier' : tier === 0 ? ': All' : ` Unknown (${tier})`}`];
    return [title, '  Signed Content ID:', ...opensslHexDump(request.identifier, '    '), ...from, '  Receipts To:', ...nameLines(request.to)];
  });
}

const receiptError = (reason: string, routine: string, line: number): QueuedError => cmsError(reason, routine, 'cms_ess', line);

export function receiptFor(signer: SignerRecord): Uint8Array | readonly QueuedError[] {
  const request = requestOf(signer);
  if (request === null) return [receiptError('no receipt request', 'ossl_cms_encode_Receipt', 393)];
  const type = attributeValue(signer.signedAttributes, ATTRIBUTE.contentType);
  if (type === null) return [receiptError('no content type', 'ossl_cms_encode_Receipt', 403)];
  return der.sequence(der.integer(1n), type.raw, der.octetString(request.identifier), der.octetString(signer.signature));
}

export function signedMessageDigest(signer: SignerRecord): Uint8Array | null {
  const digest = digestOfAlgorithm(signer.digestAlgorithm);
  return digest === null || signer.signedAttributes === null ? null : digest.hash.digest(signedBytes(signer.signedAttributes));
}

interface Receipt { readonly contentType: string; readonly identifier: Uint8Array; readonly signature: Uint8Array }

function receiptFrom(content: Uint8Array): Receipt | null {
  try {
    const [, type, identifier, signature] = children(parseDer(content));
    return { contentType: oidValue(type), identifier: identifier.content, signature: signature.content };
  } catch (error) {
    if (error instanceof DerError || error instanceof TypeError) return null;
    throw error;
  }
}

export function receiptProblem(receipt: SignedData, original: SignedData): QueuedError | null {
  const failure = (reason: string, line: number): QueuedError => receiptError(reason, 'ossl_cms_Receipt_verify', line);
  if (receipt.signers.length !== 1) return failure('need one signer', 271);
  if (receipt.contentType !== RECEIPT_CONTENT) return failure('not a signed receipt', 277);
  if (receipt.content === null) return failure('no content', 284);
  const decoded = receiptFrom(receipt.content);
  if (decoded === null) return failure('receipt decode error', 291);
  const signer = original.signers.find(({ signature }) => equalBytes(signature, decoded.signature));
  if (signer === undefined) return failure('no matching signature', 304);
  const value = attributeValue(receipt.signers[0].signedAttributes, ATTRIBUTE.signedDigest);
  if (value === null) return failure('no msgsigdigest', 318);
  const own = signedMessageDigest(signer);
  if (own === null) return failure('msgsigdigest error', 323);
  if (own.length !== value.content.length) return failure('msgsigdigest wrong length', 328);
  if (!equalBytes(own, value.content)) return failure('msgsigdigest verification failure', 333);
  const type = attributesOf(signer.signedAttributes).find((attribute) => attribute.type === ATTRIBUTE.contentType)?.values[0];
  if (type === undefined) return failure('no content type', 343);
  if (oidValue(type) !== decoded.contentType) return failure('content type mismatch', 350);
  const request = requestOf(signer);
  if (request === null) return failure('no receipt request', 357);
  return equalBytes(request.identifier, decoded.identifier) ? null : failure('contentidentifier mismatch', 363);
}
