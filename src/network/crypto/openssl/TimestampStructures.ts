import { bytesToHex, bytesToUtf8 } from '@/crypto/encoding';
import { bitStringBytes, children, contextTag, der, DerError, integerMagnitude, oidValue, parseDer, stringValue, TAG, type DerNode } from '@/network/pki/der/Asn1';
import { extensionNodes, type ExtensionNode } from '@/network/pki/der/X509Der';
import { Asn1ItemError, asn1ItemText } from './Asn1ItemPrint';
import { asn1LibraryError, readDerElement } from './Asn1Dump';
import { LIBRARY, namedError } from './namedErrors';
import type { QueuedError } from './OpenSslErrorQueue';
import { CONTENT_TYPE, readContentInfo } from './Pkcs7Structure';
import { algorithm, signedDataFrom, type SignedData } from './SignedData';

export const TIMESTAMP_CONTENT = '1.2.840.113549.1.9.16.1.4';

export interface Imprint { readonly algorithm: Uint8Array; readonly digest: Uint8Array }

export interface TimestampRequest {
  readonly version: number;
  readonly imprint: Imprint;
  readonly policy: string | null;
  readonly nonce: Uint8Array | null;
  readonly wantsCertificate: boolean;
  readonly extensions: readonly ExtensionNode[];
}

export interface Accuracy { readonly seconds: number | null; readonly millis: number | null; readonly micros: number | null }

export interface TimestampInfo {
  readonly version: number;
  readonly policy: string;
  readonly imprint: Imprint;
  readonly serial: Uint8Array;
  readonly time: string;
  readonly accuracy: Accuracy | null;
  readonly ordering: boolean;
  readonly nonce: Uint8Array | null;
  readonly authority: DerNode | null;
  readonly extensions: readonly ExtensionNode[];
}

export interface TimestampStatus { readonly status: number; readonly texts: readonly string[]; readonly failures: DerNode | null }

export interface TimestampResponse { readonly status: TimestampStatus; readonly token: Uint8Array | null }

const GRANTED_WITH_MODIFICATIONS = 1;

const smallInteger = (node: DerNode): number => Number.parseInt(bytesToHex(integerMagnitude(node)), 16);

export const encodedImprint = ({ algorithm: identifier, digest }: Imprint): Uint8Array => der.sequence(identifier, der.octetString(digest));

export const imprintOf = (identifier: string, digest: Uint8Array): Imprint => ({ algorithm: algorithm(identifier, der.null()), digest });

function imprintFrom(node: DerNode): Imprint {
  const [identifier, digest] = children(node);
  return { algorithm: identifier.raw, digest: digest.content };
}

export function encodedRequest(request: TimestampRequest): Uint8Array {
  return der.sequence(
    der.integer(BigInt(request.version)), encodedImprint(request.imprint), ...(request.policy === null ? [] : [der.oid(request.policy)]),
    ...(request.nonce === null ? [] : [request.nonce]), ...(request.wantsCertificate ? [der.boolean(true)] : []),
  );
}

export function requestFrom(node: DerNode): TimestampRequest {
  const [version, imprint, ...rest] = children(node);
  const field = (tag: number): DerNode | undefined => rest.find((candidate) => candidate.tag === tag);
  const extensions = field(contextTag(0, true));
  const policy = field(TAG.OID);
  return {
    version: smallInteger(version), imprint: imprintFrom(imprint), policy: policy === undefined ? null : oidValue(policy), nonce: field(TAG.INTEGER)?.raw ?? null,
    wantsCertificate: (field(TAG.BOOLEAN)?.content[0] ?? 0) !== 0, extensions: extensions === undefined ? [] : extensionNodes(extensions),
  };
}

function encodedAccuracy({ seconds, millis, micros }: Accuracy): Uint8Array {
  const content = (value: number): Uint8Array => der.integer(BigInt(value)).slice(2);
  return der.sequence(
    ...(seconds === null ? [] : [der.integer(BigInt(seconds))]), ...(millis === null ? [] : [der.implicit(0, content(millis))]),
    ...(micros === null ? [] : [der.implicit(1, content(micros))]),
  );
}

export function encodedInfo(info: TimestampInfo): Uint8Array {
  return der.sequence(
    der.integer(BigInt(info.version)), der.oid(info.policy), encodedImprint(info.imprint), info.serial, der.tagged(TAG.GENERALIZED_TIME, new TextEncoder().encode(info.time)),
    ...(info.accuracy === null ? [] : [encodedAccuracy(info.accuracy)]), ...(info.ordering ? [der.boolean(true)] : []), ...(info.nonce === null ? [] : [info.nonce]),
    ...(info.authority === null ? [] : [der.explicit(0, info.authority.raw)]),
  );
}

export function infoFrom(node: DerNode): TimestampInfo {
  const [version, policy, imprint, serial, time, ...rest] = children(node);
  const field = (tag: number): DerNode | undefined => rest.find((candidate) => candidate.tag === tag);
  const accuracy = field(TAG.SEQUENCE);
  const within = (tag: number): number | null => {
    const found = accuracy === undefined ? undefined : children(accuracy).find((candidate) => candidate.tag === tag);
    return found === undefined ? null : smallInteger({ ...found, tag: TAG.INTEGER });
  };
  const authority = field(contextTag(0, true));
  const extensions = field(contextTag(1, true));
  return {
    version: smallInteger(version), policy: oidValue(policy), imprint: imprintFrom(imprint), serial: serial.raw, time: stringValue(time),
    accuracy: accuracy === undefined ? null : { seconds: within(TAG.INTEGER), millis: within(contextTag(0, false)), micros: within(contextTag(1, false)) },
    ordering: (field(TAG.BOOLEAN)?.content[0] ?? 0) !== 0, nonce: field(TAG.INTEGER)?.raw ?? null,
    authority: authority === undefined ? null : children(authority)[0], extensions: extensions === undefined ? [] : extensionNodes(extensions),
  };
}

export function encodedResponse({ status, token }: TimestampResponse): Uint8Array {
  return der.sequence(der.sequence(
    der.integer(BigInt(status.status)), ...(status.texts.length === 0 ? [] : [der.sequence(...status.texts.map(der.utf8String))]),
    ...(status.failures === null ? [] : [status.failures.raw]),
  ), ...(token === null ? [] : [token]));
}

export function responseFrom(node: DerNode): TimestampResponse {
  const [statusNode, token] = children(node);
  const [status, ...rest] = children(statusNode);
  const texts = rest.find((candidate) => candidate.tag === TAG.SEQUENCE);
  return {
    status: {
      status: smallInteger(status), texts: texts === undefined ? [] : children(texts).map((text) => bytesToUtf8(text.content)),
      failures: rest.find((candidate) => candidate.tag === TAG.BIT_STRING) ?? null,
    },
    token: token?.raw ?? null,
  };
}

export function hasBit(bits: DerNode, bit: number): boolean {
  return (((bitStringBytes(bits).bytes[bit >> 3] ?? 0) << (bit & 7)) & 0x80) !== 0;
}

const tokenError = (reason: string, routine: string, line: number): QueuedError => namedError(LIBRARY.ts, reason, routine, '../crypto/ts/ts_asn1.c', line);
const RESPONSE_REFUSED = asn1LibraryError(100, 'asn1_item_embed_d2i', 'aux error', 'tasn_dec.c', 481, 'Type=TS_RESP');

type Parsed<T> = T | readonly QueuedError[];

export const isRefusal = <T extends object>(parsed: Parsed<T>): parsed is readonly QueuedError[] => Array.isArray(parsed);

export function parsedItem(item: string, bytes: Uint8Array): Parsed<DerNode> {
  const read = readDerElement(bytes);
  if ('errors' in read) return read.errors;
  try {
    const node = parseDer(read.element);
    asn1ItemText(item, node);
    return node;
  } catch (error) {
    if (error instanceof Asn1ItemError) return error.queue;
    if (error instanceof DerError || error instanceof TypeError) return [];
    throw error;
  }
}

export interface TimestampToken { readonly signed: SignedData; readonly info: TimestampInfo }

export function tokenFrom(encoded: Uint8Array): Parsed<TimestampToken> {
  const refusal = (reason: string, line: number): readonly QueuedError[] => [tokenError(reason, 'PKCS7_to_TS_TST_INFO', line)];
  const { type, content } = readContentInfo(encoded);
  if (type !== CONTENT_TYPE.signed) return refusal('bad pkcs7 type', 213);
  const signed = signedDataFrom(content!);
  if (signed.content === null) return refusal('detached content', 217);
  if (signed.contentType !== TIMESTAMP_CONTENT) return refusal('bad pkcs7 type', 223);
  const info = parsedItem('TS_TST_INFO', signed.content);
  return isRefusal(info) ? info : { signed, info: infoFrom(info) };
}

export interface ReceivedResponse { readonly response: TimestampResponse; readonly token: TimestampToken | null }

export function receivedResponse(bytes: Uint8Array): Parsed<ReceivedResponse> {
  const node = parsedItem('TS_RESP', bytes);
  if (isRefusal(node)) return node;
  const refusal = (reason: string, line: number, ...before: readonly QueuedError[]): readonly QueuedError[] =>
    [...before, tokenError(reason, 'ts_resp_set_tst_info', line), RESPONSE_REFUSED];
  const response = responseFrom(node);
  const granted = response.status.status <= GRANTED_WITH_MODIFICATIONS;
  if (response.token === null) return granted ? refusal('token not present', 151) : { response, token: null };
  if (!granted) return refusal('token present', 141);
  const token = tokenFrom(response.token);
  return isRefusal(token) ? refusal('pkcs7 to ts tst info failed', 147, ...token) : { response, token };
}

export function receivedToken(bytes: Uint8Array): Parsed<ReceivedResponse> {
  const node = parsedItem('PKCS7', bytes);
  if (isRefusal(node)) return node;
  const token = tokenFrom(node.raw);
  return isRefusal(token) ? token : { response: { status: { status: 0, texts: [], failures: null }, token: node.raw }, token };
}
