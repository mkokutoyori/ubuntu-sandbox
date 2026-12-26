import { aesGcmDecrypt, aesGcmEncrypt } from '@/crypto/cipher';
import { concatBytes } from '@/crypto/encoding';
import { children, der, integerValue, oidValue, parseDer, TAG } from '@/network/pki/der/Asn1';
import { objectByText, objectLongName } from '@/network/pki/der/objectIdentifiers';
import { algorithm } from './SignedData';
import { cipherFetchFailure, opensslCipherNamed, runCipher, type OpenSslCipher } from './OpenSslCiphers';
import type { QueuedError } from './OpenSslErrorQueue';
import { providerIsActive } from './OpenSslProviders';
import { writtenPieces, type StreamedContent } from './MessageEncoding';

const GCM_IV = 12;
const GCM_TAG = 16;
const NO_BYTES = new Uint8Array(0);
const RC2_VERSIONS: Readonly<Record<string, number>> = { 'RC2-CBC': 58, 'RC2-64-CBC': 120, 'RC2-40-CBC': 160 };
const RC2_BY_VERSION: Readonly<Record<number, string>> = { 58: 'rc2-cbc', 120: 'rc2-64-cbc', 160: 'rc2-40-cbc' };

const REGISTERED_NAMES: Readonly<Record<string, string>> = {
  'rc2-40-cbc': 'rc2-cbc', 'rc2-64-cbc': 'rc2-cbc', 'rc4-40': 'rc4', 'des-ede-ecb': 'des-ede', 'des-ede3-ecb': 'des-ede3',
  ...Object.fromEntries([128, 192, 256].flatMap((bits) => [1, 8].map((width) => [`aes-${bits}-cfb${width}`, `aes-${bits}-cfb`]))),
  'des-cfb1': 'des-cfb', 'des-cfb8': 'des-cfb', 'des-ede3-cfb1': 'des-cfb', 'des-ede3-cfb8': 'des-cfb',
};

export interface ContentCipher {
  readonly name: string;
  readonly keyLength: number;
  readonly ivLength: number;
  readonly authenticated: boolean;
  readonly cipher: OpenSslCipher | null;
}

export function contentCipherNamed(name: string): ContentCipher | null {
  const gcm = /^(?:id-)?aes-?(128|192|256)-gcm$/i.exec(name);
  if (gcm !== null) return { name: `aes-${gcm[1]}-gcm`, keyLength: Number(gcm[1]) / 8, ivLength: GCM_IV, authenticated: true, cipher: null };
  const cipher = opensslCipherNamed(name);
  return cipher === undefined ? null : { name: cipher.label.toLowerCase(), keyLength: cipher.keyLen, ivLength: cipher.ivLen, authenticated: false, cipher };
}

export function cipherIdentifier({ name }: ContentCipher): string | null {
  const registered = REGISTERED_NAMES[name] ?? name;
  const object = objectByText(registered) ?? objectByText(registered.toUpperCase());
  return object === undefined || object.oid === '' ? null : object.oid;
}

export function providerRefusal({ cipher }: ContentCipher): QueuedError | null {
  return cipher === null || providerIsActive(cipher.provider) ? null : cipherFetchFailure(cipher);
}

export function cipherAlgorithm(chosen: ContentCipher, iv: Uint8Array): Uint8Array {
  const oid = cipherIdentifier(chosen)!;
  if (chosen.authenticated) return algorithm(oid, der.sequence(der.octetString(iv), der.integer(BigInt(GCM_TAG))));
  const version = RC2_VERSIONS[chosen.name.toUpperCase()];
  if (version !== undefined) return algorithm(oid, der.sequence(der.integer(BigInt(version)), der.octetString(iv)));
  return algorithm(oid, ...(iv.length === 0 ? [] : [der.octetString(iv)]));
}

export interface ReadCipher { readonly chosen: ContentCipher; readonly nominalKeyLength: number; readonly iv: Uint8Array | null }

export function cipherFrom(encoded: Uint8Array): ReadCipher | null {
  const [identifier, parameters] = children(parseDer(encoded));
  const name = objectLongName(oidValue(identifier));
  if (parameters?.tag === TAG.SEQUENCE) {
    const [first, second] = children(parameters);
    if (first?.tag === TAG.OCTET_STRING) return found(name, first.content);
    const version = Number(integerValue(first));
    return found(RC2_BY_VERSION[version] ?? name, second?.content ?? null, contentCipherNamed(name)?.keyLength);
  }
  return found(name, parameters?.content ?? NO_BYTES);
}

function found(name: string, iv: Uint8Array | null, nominalKeyLength?: number): ReadCipher | null {
  const chosen = contentCipherNamed(name);
  return chosen === null ? null : { chosen, iv, nominalKeyLength: nominalKeyLength ?? chosen.keyLength };
}

export interface SealedContent { readonly ciphertext: Uint8Array; readonly tag: Uint8Array; readonly streamed: StreamedContent }

export function sealedContent(chosen: ContentCipher, key: Uint8Array, iv: Uint8Array, content: Uint8Array): SealedContent {
  if (chosen.cipher === null) {
    const { ciphertext, tag } = aesGcmEncrypt(key, iv, NO_BYTES, content);
    return { ciphertext, tag, streamed: { pieces: writtenPieces(ciphertext) } };
  }
  const { data } = runCipher(chosen.cipher, { encrypting: true, padding: true }, key, iv, content);
  const block = chosen.cipher.paddedBlock;
  const body = block === undefined ? data.length : content.length - (content.length % block);
  return { ciphertext: data, tag: NO_BYTES, streamed: { pieces: [...writtenPieces(data.subarray(0, body)), data.subarray(body)] } };
}

export interface OpenedContent { readonly data: Uint8Array; readonly errors: readonly QueuedError[] | null }

export function openedContent(chosen: ContentCipher, key: Uint8Array, iv: Uint8Array, ciphertext: Uint8Array, tag: Uint8Array): OpenedContent {
  if (chosen.cipher === null) {
    const data = aesGcmDecrypt(key, iv, NO_BYTES, ciphertext, tag);
    return data === null ? { data: NO_BYTES, errors: [] } : { data, errors: null };
  }
  const { data, error } = runCipher(chosen.cipher, { encrypting: false, padding: true }, key, iv, ciphertext);
  return { data, errors: error?.queue ?? null };
}

export function doublyWrappedKey({ cipher }: ContentCipher, wrapping: Uint8Array, iv: Uint8Array, key: Uint8Array, random: (length: number) => Uint8Array): Uint8Array | null {
  const block = cipher?.paddedBlock ?? 1;
  const length = Math.ceil((key.length + 4) / block) * block;
  if (cipher === null || length < 2 * block || key.length > 0xff) return null;
  const header = Uint8Array.of(key.length, key[0] ^ 0xff, key[1] ^ 0xff, key[2] ^ 0xff);
  const padded = concatBytes([header, key, random(length - 4 - key.length)]);
  const once = cipher.seal(wrapping, iv, padded, false);
  return cipher.seal(wrapping, once.slice(-block), once, false);
}

export function doublyUnwrappedKey({ cipher }: ContentCipher, wrapping: Uint8Array, iv: Uint8Array, wrapped: Uint8Array): Uint8Array | null {
  const block = cipher?.paddedBlock ?? 1;
  if (cipher === null || wrapped.length < 2 * block || wrapped.length % block !== 0) return null;
  const chaining = cipher.open(wrapping, iv, wrapped.slice(-2 * block), false).slice(-block);
  const plain = cipher.open(wrapping, iv, cipher.open(wrapping, chaining, wrapped, false), false);
  const complement = [1, 2, 3].every((at) => (plain[at] ^ plain[at + 3]) === 0xff);
  return !complement || wrapped.length < plain[0] - 4 ? null : plain.slice(4, 4 + plain[0]);
}
