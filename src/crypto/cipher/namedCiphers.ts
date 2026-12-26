import {
  AES_FAMILY, ARIA_FAMILY, BLOWFISH_FAMILY, CAMELLIA_FAMILY, CAST5_FAMILY, DES_FAMILY, DESX_FAMILY, RC2_FAMILY, SEED_FAMILY, SM4_FAMILY, TRIPLE_DES_FAMILY,
  type BlockCipherFamily,
} from './blockCiphers';
import { createModeTransform, pkcs7Pad, pkcs7Unpad, type BlockMode } from './blockModes';
import { Rc4 } from './rc4';

export interface NamedCipher {
  readonly keyLen: number;
  readonly ivLen: number;
  readonly paddedBlock?: number;
  seal(key: Uint8Array, iv: Uint8Array, data: Uint8Array, padding?: boolean): Uint8Array;
  open(key: Uint8Array, iv: Uint8Array, data: Uint8Array, padding?: boolean): Uint8Array;
}

export interface BlockCipherSuite {
  readonly family: BlockCipherFamily;
  readonly keyLength: number;
  readonly mode: BlockMode;
}

const MODES: readonly BlockMode[] = ['cbc', 'ecb', 'ctr', 'cfb', 'ofb'];
const SEGMENTED_MODES: readonly BlockMode[] = ['cfb1', 'cfb8'];
const CHAINED_MODES: readonly BlockMode[] = ['cbc', 'ecb', 'cfb', 'ofb'];
const KEY_SIZES: readonly (readonly [string, number])[] = [['128', 16], ['192', 24], ['256', 32]];

function blockCipher({ family, keyLength, mode }: BlockCipherSuite): NamedCipher {
  const size = family.blockSize;
  const padded = mode === 'ecb' || mode === 'cbc';
  return {
    keyLen: keyLength,
    ivLen: mode === 'ecb' ? 0 : size,
    ...(padded ? { paddedBlock: size } : {}),
    seal: (key, iv, data, padding = true) => createModeTransform(mode, family.create(key), 'encrypt', iv).update(padded && padding ? pkcs7Pad(data, size) : data),
    open: (key, iv, data, padding = true) => {
      const plain = createModeTransform(mode, family.create(key), 'decrypt', iv).update(data);
      return padded && padding ? pkcs7Unpad(plain, size) : plain;
    },
  };
}

function streamCipher(keyLen: number): NamedCipher {
  const run = (key: Uint8Array, _iv: Uint8Array, data: Uint8Array): Uint8Array => new Rc4(key).process(data);
  return { keyLen, ivLen: 0, seal: run, open: run };
}

function defaultSuites(): Record<string, BlockCipherSuite> {
  const suites: Record<string, BlockCipherSuite> = {};
  for (const [name, family] of [['aes', AES_FAMILY], ['camellia', CAMELLIA_FAMILY], ['aria', ARIA_FAMILY]] as const) {
    for (const [bits, keyLength] of KEY_SIZES) {
      for (const mode of [...MODES, ...SEGMENTED_MODES]) suites[`${name}-${bits}-${mode}`] = { family, keyLength, mode };
    }
  }
  for (const mode of CHAINED_MODES) {
    suites[`des-ede3-${mode}`] = { family: TRIPLE_DES_FAMILY, keyLength: 24, mode };
    suites[`des-ede-${mode}`] = { family: TRIPLE_DES_FAMILY, keyLength: 16, mode };
  }
  for (const mode of MODES) suites[`sm4-${mode}`] = { family: SM4_FAMILY, keyLength: 16, mode };
  for (const mode of SEGMENTED_MODES) suites[`des-ede3-${mode}`] = { family: TRIPLE_DES_FAMILY, keyLength: 24, mode };
  suites['des3'] = suites['des-ede3-cbc'];
  suites['des-ede3'] = suites['des-ede3-ecb'];
  suites['des-ede'] = suites['des-ede-ecb'];
  suites['sm4'] = suites['sm4-cbc'];
  return suites;
}

function legacyProvider(): Record<string, NamedCipher> {
  const ciphers: Record<string, NamedCipher> = {
    rc4: streamCipher(16), 'rc4-40': streamCipher(5),
    'rc2-40-cbc': blockCipher({ family: RC2_FAMILY, keyLength: 5, mode: 'cbc' }), 'rc2-64-cbc': blockCipher({ family: RC2_FAMILY, keyLength: 8, mode: 'cbc' }),
    'desx-cbc': blockCipher({ family: DESX_FAMILY, keyLength: 24, mode: 'cbc' }),
  };
  for (const mode of SEGMENTED_MODES) ciphers[`des-${mode}`] = blockCipher({ family: DES_FAMILY, keyLength: 8, mode });
  for (const mode of CHAINED_MODES) {
    ciphers[`des-${mode}`] = blockCipher({ family: DES_FAMILY, keyLength: 8, mode });
    ciphers[`rc2-${mode}`] = blockCipher({ family: RC2_FAMILY, keyLength: 16, mode });
    ciphers[`bf-${mode}`] = blockCipher({ family: BLOWFISH_FAMILY, keyLength: 16, mode });
    ciphers[`cast5-${mode}`] = blockCipher({ family: CAST5_FAMILY, keyLength: 16, mode });
    ciphers[`seed-${mode}`] = blockCipher({ family: SEED_FAMILY, keyLength: 16, mode });
  }
  return ciphers;
}

export const BLOCK_CIPHER_SUITES: Readonly<Record<string, BlockCipherSuite>> = defaultSuites();
export const BLOCK_CIPHERS: Readonly<Record<string, NamedCipher>> = Object.fromEntries(
  Object.entries(BLOCK_CIPHER_SUITES).map(([name, suite]) => [name, blockCipher(suite)]),
);
export const LEGACY_CIPHERS: Readonly<Record<string, NamedCipher>> = legacyProvider();

const CIPHER_ALIASES: Readonly<Record<string, string>> = Object.fromEntries(['aes', 'camellia', 'aria'].flatMap((family) => KEY_SIZES.flatMap(([bits]) => [
  [`${family}${bits}`, `${family}-${bits}-cbc`], [`${family}-${bits}`, `${family}-${bits}-cbc`],
])).concat([['des3', 'des-ede3-cbc'], ['des-ede3', 'des-ede3-ecb'], ['des-ede', 'des-ede-ecb'], ['sm4', 'sm4-cbc']]));

export function canonicalCipherName(name: string): string | undefined {
  const lowered = name.toLowerCase();
  const resolved = CIPHER_ALIASES[lowered] ?? lowered;
  return BLOCK_CIPHERS[resolved] === undefined ? undefined : resolved;
}

export function cipherNamed(name: string): NamedCipher | undefined {
  const canonical = canonicalCipherName(name);
  return canonical === undefined ? LEGACY_CIPHERS[name.toLowerCase()] : BLOCK_CIPHERS[canonical];
}
