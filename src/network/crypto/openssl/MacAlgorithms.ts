import { AES_FAMILY, ARIA_FAMILY, type BlockCipherFamily } from '@/crypto/cipher/blockCiphers';
import { BLOCK_CIPHER_SUITES, canonicalCipherName } from '@/crypto/cipher/namedCiphers';
import { gmacWith, poly1305 } from '@/crypto/cipher';
import { systemRandom } from '@/crypto/random';
import { blake2b, blake2s } from '@/crypto/hash';
import { blockCipherCmac, hmac, kmac, sipHash, type SipHashShape } from '@/crypto/mac';
import { findDigest, legacyDigestErrors } from './OpenSslDigests';
import { fetchUnsupported, type QueuedError } from './OpenSslErrorQueue';
import { ParameterRefusal, type ParameterTypes, type ProviderParameters } from './ProviderParameters';

export type MacFunction = (message: Uint8Array) => Uint8Array;

export interface MacAlgorithm {
  readonly names: readonly string[];
  readonly types: ParameterTypes;
  configure(parameters: ProviderParameters): () => MacFunction;
}

export const PARAMETER_FAILURE = 'MAC parameter error';
const INITIALIZATION_FAILURE = 'EVP_MAC_Init failed';
const COMPLETION_FAILURE = 'EVP_MAC_final failed';

export function providerFailure(code: number, routine: string, reason: string, file: string, line: number): QueuedError {
  return { code: 0x1c800000 + code, library: 'Provider routines', routine, reason, file: `../providers/implementations/${file}`, line };
}

const refuse = (summary: string, ...queue: readonly QueuedError[]): never => { throw new ParameterRefusal(summary, queue); };

export function requiredDigest(name: string, summary: string) {
  const digest = findDigest(name);
  if (digest !== null) return digest;
  const legacy = legacyDigestErrors(name);
  const number = /: (\d+)\)/.exec(legacy?.[0].data ?? '')?.[1] ?? '0';
  return refuse(summary, fetchUnsupported(`${name} : ${number}`, '<null>'));
}

const HMAC: MacAlgorithm = {
  names: ['hmac'],
  types: { digest: 'text', properties: 'text', key: 'bytes', 'digest-noinit': 'integer', 'digest-oneshot': 'integer', 'tls-data-size': 'unsigned' },
  configure: (parameters) => {
    const name = parameters.text('digest');
    const digest = name === undefined ? null : requiredDigest(name, PARAMETER_FAILURE);
    const key = parameters.bytes('key');
    if (key !== undefined && digest?.extend !== undefined) refuse(PARAMETER_FAILURE);
    return () => {
      if (digest === null || key === undefined) return refuse(INITIALIZATION_FAILURE);
      return (message) => hmac(digest.hash, key, message);
    };
  },
};

const CMAC: MacAlgorithm = {
  names: ['cmac'],
  types: { cipher: 'text', properties: 'text', key: 'bytes' },
  configure: (parameters) => {
    const name = parameters.text('cipher');
    const canonical = name === undefined ? undefined : canonicalCipherName(name);
    if (name !== undefined && canonical === undefined) refuse(PARAMETER_FAILURE, fetchUnsupported(`${name} : 0`, '<null>'));
    const suite = canonical === undefined ? undefined : BLOCK_CIPHER_SUITES[canonical];
    const key = parameters.bytes('key');
    if (key !== undefined && (suite === undefined || suite.mode !== 'cbc')) refuse(PARAMETER_FAILURE);
    if (key !== undefined && suite !== undefined && key.length !== suite.keyLength) {
      refuse(PARAMETER_FAILURE, {
        code: 0x03000082, library: 'digital envelope routines', routine: 'EVP_CIPHER_CTX_set_key_length', reason: 'invalid key length',
        file: '../crypto/evp/evp_enc.c', line: 1012,
      });
    }
    return () => {
      if (key === undefined || suite === undefined) return refuse(INITIALIZATION_FAILURE);
      const primitive = suite.family.create(key);
      return (message) => blockCipherCmac((block) => primitive.encrypt(block), primitive.blockSize, message);
    };
  },
};

const GCM_IV_LENGTH = 12;
const GCM_FAMILIES: Readonly<Record<string, BlockCipherFamily>> = { aes: AES_FAMILY, aria: ARIA_FAMILY };

const GMAC: MacAlgorithm = {
  names: ['gmac', '1.0.9797.3.4'],
  types: { cipher: 'text', properties: 'text', key: 'bytes', iv: 'bytes' },
  configure: (parameters) => {
    const name = parameters.text('cipher');
    const match = /^(aes|aria)-(128|192|256)-gcm$/.exec((name ?? '').toLowerCase().replace(/^id-aes(\d+)-gcm$/, 'aes-$1-gcm'));
    if (match === null) {
      return refuse(PARAMETER_FAILURE, name === undefined || canonicalCipherName(name) !== undefined
        ? providerFailure(0x7d, 'gmac_set_ctx_params', 'invalid mode', 'macs/gmac_prov.c', 218) : fetchUnsupported(`${name} : 0`, '<null>'));
    }
    const key = parameters.bytes('key');
    if (key !== undefined && key.length !== Number(match[2]) / 8) {
      refuse(PARAMETER_FAILURE, providerFailure(0x69, 'gmac_setkey', 'invalid key length', 'macs/gmac_prov.c', 109));
    }
    return () => {
      const primitive = GCM_FAMILIES[match[1]].create(key ?? new Uint8Array(Number(match[2]) / 8));
      return (message) => gmacWith((block) => primitive.encrypt(block), parameters.bytes('iv') ?? systemRandom(GCM_IV_LENGTH), message);
    };
  },
};

const KMAC_SHORTEST_KEY = 4;
const KMAC_LONGEST_KEY = 512;
const KMAC_LONGEST_CUSTOM = 512;
const KMAC_LONGEST_OUTPUT = 0xffffff / 8;

const kmacAlgorithm = (bits: 128 | 256, identifier: string): MacAlgorithm => ({
  names: [`kmac-${bits}`, `kmac${bits}`, identifier],
  types: { xof: 'integer', size: 'unsigned', key: 'bytes', custom: 'bytes' },
  configure: (parameters) => {
    const failure = (code: number, routine: string, reason: string, line: number): never => refuse(PARAMETER_FAILURE, providerFailure(code, routine, reason, 'macs/kmac_prov.c', line));
    const size = parameters.number('size') ?? bits / 4;
    if (size > KMAC_LONGEST_OUTPUT) failure(0xd9, 'kmac_set_ctx_params', 'invalid output length', 424);
    const key = parameters.bytes('key');
    if (key !== undefined && (key.length < KMAC_SHORTEST_KEY || key.length > KMAC_LONGEST_KEY)) failure(0x69, 'kmac_setkey', 'invalid key length', 249);
    const custom = parameters.bytes('custom') ?? new Uint8Array(0);
    if (custom.length > KMAC_LONGEST_CUSTOM) failure(0x6f, 'kmac_set_ctx_params', 'invalid custom length', 435);
    return () => {
      if (key === undefined) return refuse(INITIALIZATION_FAILURE, providerFailure(0x72, 'kmac_init', 'no key set', 'macs/kmac_prov.c', 284));
      return (message) => kmac(bits, key, message, size, { custom, extendable: (parameters.number('xof') ?? 0) !== 0 });
    };
  },
});

const SIPHASH: MacAlgorithm = {
  names: ['siphash'],
  types: { size: 'unsigned', key: 'bytes', 'c-rounds': 'unsigned', 'd-rounds': 'unsigned' },
  configure: (parameters) => {
    const given = parameters.number('size') ?? 0;
    const size = given === 0 ? 16 : given;
    const key = parameters.bytes('key');
    if ((size !== 8 && size !== 16) || (key !== undefined && key.length !== 16)) return refuse(PARAMETER_FAILURE);
    const shape: SipHashShape = {
      size, ...(parameters.number('c-rounds') ? { compressionRounds: parameters.number('c-rounds') } : {}),
      ...(parameters.number('d-rounds') ? { finalizationRounds: parameters.number('d-rounds') } : {}),
    };
    return () => (message) => (key === undefined ? refuse(COMPLETION_FAILURE) : sipHash(message, key, shape));
  },
};

const POLY1305: MacAlgorithm = {
  names: ['poly1305'],
  types: { key: 'bytes' },
  configure: (parameters) => {
    const key = parameters.bytes('key');
    if (key !== undefined && key.length !== 32) refuse(PARAMETER_FAILURE, providerFailure(0x69, 'poly1305_setkey', 'invalid key length', 'macs/poly1305_prov.c', 85));
    return () => (message) => poly1305(key ?? new Uint8Array(32), message);
  },
};

interface Blake2Shape { readonly names: readonly string[]; readonly longest: number; readonly field: number; compute(message: Uint8Array, size: number, key: Uint8Array, salt: Uint8Array, custom: Uint8Array): Uint8Array }

const blake2Algorithm = ({ names, longest, field, compute }: Blake2Shape): MacAlgorithm => ({
  names,
  types: { size: 'unsigned', key: 'bytes', custom: 'bytes', salt: 'bytes' },
  configure: (parameters) => {
    const failure = (code: number, reason: string, line: number, routine = 'blake2_mac_set_ctx_params'): never =>
      refuse(PARAMETER_FAILURE, providerFailure(code, routine, reason, 'macs/blake2_mac_impl.c', line));
    const size = parameters.number('size') ?? longest;
    if (size < 1 || size > longest) failure(0x71, 'not xof or invalid length', 203);
    const key = parameters.bytes('key');
    if (key !== undefined && (key.length === 0 || key.length > longest)) failure(0x69, 'invalid key length', 172, 'blake2_setkey');
    const custom = parameters.bytes('custom') ?? new Uint8Array(0);
    if (custom.length > field) failure(0x6f, 'invalid custom length', 220);
    const salt = parameters.bytes('salt') ?? new Uint8Array(0);
    if (salt.length > field) failure(0x70, 'invalid salt length', 232);
    return () => {
      if (key === undefined) return refuse(INITIALIZATION_FAILURE, providerFailure(0x72, 'blake2_mac_init', 'no key set', 'macs/blake2_mac_impl.c', 117));
      return (message) => compute(message, size, key, salt, custom);
    };
  },
});

const MAC_ALGORITHMS: readonly MacAlgorithm[] = [
  HMAC, CMAC, GMAC, kmacAlgorithm(128, '2.16.840.1.101.3.4.2.19'), kmacAlgorithm(256, '2.16.840.1.101.3.4.2.20'), SIPHASH, POLY1305,
  blake2Algorithm({
    names: ['blake2bmac', '1.3.6.1.4.1.1722.12.2.1'], longest: 64, field: 16,
    compute: (message, size, key, salt, custom) => blake2b(message, size, { key, salt, custom }),
  }),
  blake2Algorithm({
    names: ['blake2smac', '1.3.6.1.4.1.1722.12.2.2'], longest: 32, field: 8,
    compute: (message, size, key, salt, custom) => blake2s(message, size, key, { salt, custom }),
  }),
];

export function macAlgorithmNamed(name: string): MacAlgorithm | undefined {
  return MAC_ALGORITHMS.find((algorithm) => algorithm.names.includes(name.toLowerCase()));
}
