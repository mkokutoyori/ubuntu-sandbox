import {
  aesKeyUnwrap, aesKeyUnwrapPadded, aesKeyWrap, aesKeyWrapPadded, chacha20Xor, tripleDesKeyUnwrap, tripleDesKeyWrap,
} from '@/crypto/cipher';
import { BLOCK_CIPHERS, LEGACY_CIPHERS, type NamedCipher } from '@/crypto/cipher/namedCiphers';
import { ModeLengthError, pkcs7Unpad } from '@/crypto/cipher/blockModes';
import { systemRandom } from '@/crypto/random';
import { BAD_DECRYPT, fetchUnsupported, WRONG_FINAL_BLOCK_LENGTH, type QueuedError } from './OpenSslErrorQueue';
import { ownEntry } from './ownEntry';

export interface OpenSslCipher extends NamedCipher {
  readonly label: string;
  readonly provider: 'default' | 'legacy';
}

export class CipherWriteError extends Error {
  constructor(readonly errors: readonly QueuedError[]) { super('error writing output file'); }
}

const AES_WRAP = 'aes_wrap_cipher_internal';
const TDES_WRAP = 'tdes_wrap_update';
const WRAP_UNIT = 8;

const providerError = (code: number, routine: string, reason: string, file: string, line: number): QueuedError => ({
  code: 0x1c800000 + code, library: 'Provider routines', routine, reason, file: `../providers/implementations/ciphers/${file}`, line,
});

const updateError = (encrypting: boolean): QueuedError => ({
  code: 0x030000bd, library: 'digital envelope routines', routine: encrypting ? 'EVP_EncryptUpdate' : 'EVP_DecryptUpdate', reason: 'update error',
  file: '../crypto/evp/evp_enc.c', line: encrypting ? 660 : 803,
});

const operationFailed = (encrypting: boolean): CipherWriteError =>
  new CipherWriteError([providerError(0x66, AES_WRAP, 'cipher operation failed', 'cipher_aes_wrp.c', 208), updateError(encrypting)]);

const invalidLength = (encrypting: boolean): CipherWriteError =>
  new CipherWriteError([providerError(0xe6, AES_WRAP, 'invalid input length', 'cipher_aes_wrp.c', encrypting ? 184 : 178), updateError(encrypting)]);

function aesWrapCipher(keyLen: number, padded: boolean): NamedCipher {
  return {
    keyLen, ivLen: padded ? 4 : 8,
    seal: (key, iv, data) => {
      if (data.length === 0) return data;
      if (!padded && data.length % WRAP_UNIT !== 0) throw invalidLength(true);
      if (!padded && data.length < 2 * WRAP_UNIT) throw operationFailed(true);
      return padded ? aesKeyWrapPadded(key, data, iv) : aesKeyWrap(key, data, iv);
    },
    open: (key, iv, data) => {
      if (data.length === 0) return data;
      if (data.length < 2 * WRAP_UNIT || data.length % WRAP_UNIT !== 0) throw invalidLength(false);
      const plain = padded ? aesKeyUnwrapPadded(key, data, iv) : aesKeyUnwrap(key, data, iv);
      if (plain === null) throw operationFailed(false);
      return plain;
    },
  };
}

const TRIPLE_DES_FAILURE = [providerError(0x66, TDES_WRAP, 'cipher operation failed', 'cipher_tdes_wrap.c', 164)];

const TRIPLE_DES_WRAP: NamedCipher = {
  keyLen: 24, ivLen: 0,
  seal: (key, _iv, data) => {
    if (data.length === 0) return data;
    if (data.length % WRAP_UNIT !== 0) throw new CipherWriteError(TRIPLE_DES_FAILURE);
    return tripleDesKeyWrap(key, data, systemRandom(WRAP_UNIT));
  },
  open: (key, _iv, data) => {
    if (data.length === 0) return data;
    const plain = tripleDesKeyUnwrap(key, data);
    if (plain === null) throw new CipherWriteError(TRIPLE_DES_FAILURE);
    return plain;
  },
};

const CHACHA20: NamedCipher = (() => {
  const run = (key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array =>
    chacha20Xor(key, new DataView(iv.buffer, iv.byteOffset).getUint32(0, true), iv.subarray(4, 16), data);
  return { keyLen: 32, ivLen: 16, seal: run, open: run };
})();

const KEY_WRAPS: Readonly<Record<string, NamedCipher>> = {
  ...Object.fromEntries([128, 192, 256].flatMap((bits) => [
    [`aes-${bits}-wrap`, aesWrapCipher(bits / 8, false)] as const, [`aes-${bits}-wrap-pad`, aesWrapCipher(bits / 8, true)] as const,
  ])),
  'des3-wrap': TRIPLE_DES_WRAP,
};

const ALIASES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(['aes', 'camellia', 'aria'].flatMap((family) => [128, 192, 256].map((bits) => [`${family}${bits}`, `${family}-${bits}-cbc`]))),
  ...Object.fromEntries([128, 192, 256].flatMap((bits) => [
    [`aes${bits}-wrap`, `aes-${bits}-wrap`], [`id-aes${bits}-wrap`, `aes-${bits}-wrap`], [`id-aes${bits}-wrap-pad`, `aes-${bits}-wrap-pad`],
  ])),
  bf: 'bf-cbc', blowfish: 'bf-cbc', cast: 'cast5-cbc', 'cast-cbc': 'cast5-cbc', des: 'des-cbc', des3: 'des-ede3-cbc', desx: 'desx-cbc',
  'des-ede': 'des-ede-ecb', 'des-ede3': 'des-ede3-ecb', 'id-smime-alg-cms3deswrap': 'des3-wrap', rc2: 'rc2-cbc', 'rc2-128': 'rc2-cbc',
  'rc2-40': 'rc2-40-cbc', 'rc2-64': 'rc2-64-cbc', seed: 'seed-cbc', sm4: 'sm4-cbc',
};

const DEFAULT_CIPHERS: Readonly<Record<string, NamedCipher>> = { ...BLOCK_CIPHERS, ...KEY_WRAPS, chacha20: CHACHA20 };

const FETCH_NUMBERS: Readonly<Record<string, number>> = {
  'RC2-CBC': 4, 'DES-ECB': 1, 'DES-CBC': 8, 'BF-CBC': 11, 'CAST5-CBC': 18, RC4: 37, 'DES-CFB': 38, 'SEED-CFB': 49, 'SEED-CBC': 53,
  'SEED-OFB': 61, 'DES-OFB': 66, 'SEED-ECB': 74,
};

export const AEAD_CIPHER_NAMES: ReadonlySet<string> = new Set([
  ...['aes', 'aria'].flatMap((family) => [128, 192, 256].flatMap((bits) => [`${family}-${bits}-gcm`, `${family}-${bits}-ccm`])),
  ...[128, 192, 256].flatMap((bits) => [`aes-${bits}-ocb`, `id-aes${bits}-gcm`, `id-aes${bits}-ccm`]), 'chacha20-poly1305',
]);

export const XTS_CIPHER_NAMES: ReadonlySet<string> = new Set(['aes-128-xts', 'aes-256-xts']);

const LISTED_ONLY_BY_PROVIDER: ReadonlySet<string> = new Set(['aes-128-wrap', 'aes-192-wrap', 'aes-256-wrap', 'aes-128-wrap-pad', 'aes-192-wrap-pad', 'aes-256-wrap-pad']);
const SPELLED: Readonly<Record<string, string>> = { 'id-smime-alg-cms3deswrap': 'id-smime-alg-CMS3DESwrap' };

export function opensslCipherNamed(name: string): OpenSslCipher | undefined {
  const lowered = name.toLowerCase();
  const canonical = ownEntry(ALIASES, lowered) ?? lowered;
  const provider = ownEntry(DEFAULT_CIPHERS, canonical) === undefined ? 'legacy' : 'default';
  const cipher = ownEntry(provider === 'default' ? DEFAULT_CIPHERS : LEGACY_CIPHERS, canonical);
  if (cipher === undefined) return undefined;
  return { ...cipher, provider, label: canonical === 'chacha20' ? 'ChaCha20' : canonical.toUpperCase() };
}

const DEFAULT_FETCH_NUMBERS: Readonly<Record<string, number>> = {
  'aes-128-cbc': 62, 'aes-128-cfb': 24, 'aes-128-ecb': 5, 'aes-128-ofb': 3, 'aes-192-cbc': 50, 'aes-192-cfb': 12, 'aes-192-ecb': 52, 'aes-192-ofb': 73,
  'aes-256-cbc': 26, 'aes-256-cfb': 36, 'aes-256-ecb': 43, 'aes-256-ofb': 34, 'aria-128-cbc': 67, 'aria-128-cfb': 54, 'aria-128-ctr': 42, 'aria-128-ecb': 77,
  'aria-128-ofb': 44, 'aria-192-cbc': 51, 'aria-192-cfb': 78, 'aria-192-ctr': 75, 'aria-192-ecb': 33, 'aria-192-ofb': 79, 'aria-256-cbc': 6, 'aria-256-cfb': 45,
  'aria-256-ctr': 55, 'aria-256-ecb': 13, 'aria-256-ofb': 70, 'camellia-128-cbc': 14, 'camellia-128-cfb': 29, 'camellia-128-ctr': 17, 'camellia-128-ecb': 47,
  'camellia-128-ofb': 68, 'camellia-192-cbc': 48, 'camellia-192-cfb': 20, 'camellia-192-ctr': 35, 'camellia-192-ecb': 30, 'camellia-192-ofb': 60,
  'camellia-256-cbc': 64, 'camellia-256-cfb': 28, 'camellia-256-ctr': 71, 'camellia-256-ecb': 76, 'camellia-256-ofb': 63, 'des-ede': 72, 'des-ede3-cbc': 27,
  'id-aes128-wrap': 15, 'id-aes128-wrap-pad': 41, 'id-aes192-wrap': 58, 'id-aes192-wrap-pad': 82, 'id-aes256-wrap': 31, 'id-aes256-wrap-pad': 57,
  'id-smime-alg-cms3deswrap': 16, 'sm4-cbc': 56, 'sm4-cfb': 65, 'sm4-ctr': 59, 'sm4-ecb': 10, 'sm4-ofb': 19,
};

export function unavailableCipher(name: string): QueuedError {
  return fetchUnsupported(`${name} : ${ownEntry(DEFAULT_FETCH_NUMBERS, name.toLowerCase()) ?? 0}`, '<null>');
}

export function cipherFetchFailure(cipher: OpenSslCipher): QueuedError {
  return fetchUnsupported(`${cipher.label} : ${FETCH_NUMBERS[cipher.label] ?? 0}`, '');
}

export function listedCipherNames(): readonly string[] {
  const names = [...Object.keys(DEFAULT_CIPHERS), ...Object.keys(LEGACY_CIPHERS), ...Object.keys(ALIASES)].filter((name) => !LISTED_ONLY_BY_PROVIDER.has(name));
  return [...new Set(names)].map((name) => SPELLED[name] ?? name).sort();
}

export interface CipherOutcome {
  readonly data: Uint8Array;
  readonly error: { readonly summary: string; readonly queue: readonly QueuedError[] } | null;
}

export function runCipher(
  cipher: OpenSslCipher, { encrypting, padding }: { readonly encrypting: boolean; readonly padding: boolean }, key: Uint8Array, iv: Uint8Array, body: Uint8Array,
): CipherOutcome {
  const block = cipher.paddedBlock;
  const failure = (data: Uint8Array, queue: readonly QueuedError[], summary = 'bad decrypt'): CipherOutcome => ({ data, error: { summary, queue } });
  try {
    if (block === undefined) return { data: encrypting ? cipher.seal(key, iv, body) : cipher.open(key, iv, body), error: null };
    if (encrypting && padding) return { data: cipher.seal(key, iv, body, true), error: null };
    const whole = body.subarray(0, body.length - (body.length % block));
    const data = encrypting ? cipher.seal(key, iv, whole, false) : cipher.open(key, iv, whole, false);
    if (body.length !== whole.length || (padding && body.length === 0)) return failure(data, [WRONG_FINAL_BLOCK_LENGTH]);
    if (!padding) return { data, error: null };
    try { return { data: pkcs7Unpad(data, block), error: null }; } catch { return failure(data.subarray(0, data.length - block), [BAD_DECRYPT]); }
  } catch (error) {
    if (error instanceof CipherWriteError) return failure(new Uint8Array(0), error.errors, error.message);
    if (error instanceof ModeLengthError) return failure(new Uint8Array(0), [WRONG_FINAL_BLOCK_LENGTH]);
    throw error;
  }
}
