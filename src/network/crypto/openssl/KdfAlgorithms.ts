import { concatBytes, utf8ToBytes } from '@/crypto/encoding';
import { BLOCK_CIPHER_SUITES, canonicalCipherName, type BlockCipherSuite } from '@/crypto/cipher/namedCiphers';
import type { HashAlgorithm } from '@/crypto/hash';
import {
  hkdfExpand, hkdfExtract, keyBasedKdf, nFold, pbkdf2, pkcs12KdfOfBytes, scrypt, singleStepKdf, splitTlsPseudoRandom, sshKdf, tlsPseudoRandom, x942Kdf, x963Kdf,
} from '@/crypto/kdf';
import { hmac, kmac } from '@/crypto/mac';
import { der } from '@/network/pki/der/Asn1';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { fetchUnsupported, type QueuedError } from './OpenSslErrorQueue';
import { macAlgorithmNamed, providerFailure, requiredDigest } from './MacAlgorithms';
import { ParameterRefusal, ProviderParameters, type ParameterTypes } from './ProviderParameters';
import { ownEntry } from './ownEntry';

export interface KdfAlgorithm {
  readonly names: readonly string[];
  readonly types: ParameterTypes;
  configure(parameters: ProviderParameters): (length: number) => Uint8Array;
}

const PARAMETER_FAILURE = 'KDF parameter error';
const DERIVATION_FAILURE = 'EVP_KDF_derive failed';
const NOTHING = new Uint8Array(0);

const refuse = (summary: string, ...queue: readonly QueuedError[]): never => { throw new ParameterRefusal(summary, queue); };

const kdfFailure = (summary: string) => (code: number, routine: string, reason: string, file: string, line: number): never =>
  refuse(summary, providerFailure(code, routine, reason, `kdfs/${file}`, line));
const badParameter = kdfFailure(PARAMETER_FAILURE);
const cannotDerive = kdfFailure(DERIVATION_FAILURE);

function chosenDigest(parameters: ProviderParameters): HashAlgorithm | null {
  const name = parameters.text('digest');
  return name === undefined ? null : requiredDigest(name, PARAMETER_FAILURE).hash;
}

type HkdfMode = 'extract-and-expand' | 'extract-only' | 'expand-only';
const HKDF_MODES: Readonly<Record<string, HkdfMode>> = {
  extract_and_expand: 'extract-and-expand', extract_only: 'extract-only', expand_only: 'expand-only',
};

function hkdfMode(parameters: ProviderParameters): HkdfMode {
  const name = parameters.text('mode');
  if (name === undefined) return 'extract-and-expand';
  return HKDF_MODES[name.toLowerCase()] ?? badParameter(0x7d, 'hkdf_common_set_ctx_params', 'invalid mode', 'hkdf.c', 206);
}

function extracted(hash: HashAlgorithm, salt: Uint8Array, key: Uint8Array, length: number): Uint8Array {
  return length === hash.digestSize ? hkdfExtract(hash, salt, key) : cannotDerive(0x8b, 'HKDF_Extract', 'wrong output buffer size', 'hkdf.c', 444);
}

function expanded(hash: HashAlgorithm, key: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  try { return hkdfExpand(hash, key, info, length); } catch (error) {
    if (error instanceof RangeError) return refuse(DERIVATION_FAILURE);
    throw error;
  }
}

const HKDF_TYPES: ParameterTypes = { mode: 'text', properties: 'text', digest: 'text', key: 'bytes', salt: 'bytes' };

const HKDF: KdfAlgorithm = {
  names: ['hkdf'],
  types: { ...HKDF_TYPES, info: 'bytes' },
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const mode = hkdfMode(parameters);
    const info = concatBytes(parameters.allBytes('info'));
    return (length) => {
      if (hash === null) return cannotDerive(0x81, 'kdf_hkdf_derive', 'missing message digest', 'hkdf.c', 157);
      const key = parameters.bytes('key') ?? cannotDerive(0x80, 'kdf_hkdf_derive', 'missing key', 'hkdf.c', 161);
      const salt = parameters.bytes('salt') ?? NOTHING;
      if (mode === 'extract-only') return extracted(hash, salt, key, length);
      return expanded(hash, mode === 'expand-only' ? key : hkdfExtract(hash, salt, key), info, length);
    };
  },
};

const TLS13: KdfAlgorithm = {
  names: ['tls13-kdf'],
  types: { ...HKDF_TYPES, prefix: 'bytes', label: 'bytes', data: 'bytes' },
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const mode = hkdfMode(parameters);
    if (mode === 'extract-and-expand') badParameter(0x7d, 'kdf_tls1_3_set_ctx_params', 'invalid mode', 'hkdf.c', 683);
    const label = concatBytes([parameters.bytes('prefix') ?? NOTHING, parameters.bytes('label') ?? NOTHING]);
    const labelled = (algorithm: HashAlgorithm, key: Uint8Array, data: Uint8Array, length: number): Uint8Array => expanded(
      algorithm, key, concatBytes([Uint8Array.of(length >> 8, length & 0xff, label.length), label, Uint8Array.of(data.length), data]), length,
    );
    return (length) => {
      if (hash === null) return cannotDerive(0x81, 'kdf_tls1_3_derive', 'missing message digest', 'hkdf.c', 643);
      const key = parameters.bytes('key');
      if (mode === 'expand-only') return labelled(hash, key ?? NOTHING, parameters.bytes('data') ?? NOTHING, length);
      const previous = parameters.bytes('salt');
      const salt = previous === undefined || previous.length === 0 ? NOTHING
        : labelled(hash, previous.subarray(0, hash.digestSize), hash.digest(NOTHING), hash.digestSize);
      return extracted(hash, salt, key ?? new Uint8Array(hash.digestSize), length);
    };
  },
};

const PBKDF2_LEAST_ITERATIONS = 1000;
const PBKDF2_SHORTEST_SALT = 16;
const PBKDF2_SHORTEST_KEY = 14;
const PASSWORD_ITERATIONS = 2048;

const PBKDF2: KdfAlgorithm = {
  names: ['pbkdf2', '1.2.840.113549.1.5.12'],
  types: { properties: 'text', digest: 'text', pass: 'bytes', salt: 'bytes', iter: 'unsigned', pkcs5: 'integer' },
  configure: (parameters) => {
    const hash = chosenDigest(parameters) ?? requiredDigest('sha1', PARAMETER_FAILURE).hash;
    const strict = parameters.number('pkcs5') === 0;
    const salt = parameters.bytes('salt');
    if (strict && salt !== undefined && salt.length < PBKDF2_SHORTEST_SALT) badParameter(0x70, 'kdf_pbkdf2_set_ctx_params', 'invalid salt length', 'pbkdf2.c', 196);
    const iterations = parameters.number('iter') ?? PASSWORD_ITERATIONS;
    if (iterations < (strict && parameters.number('iter') !== undefined ? PBKDF2_LEAST_ITERATIONS : 1)) {
      badParameter(0x7b, 'kdf_pbkdf2_set_ctx_params', 'invalid iteration count', 'pbkdf2.c', 208);
    }
    return (length) => {
      const password = parameters.bytes('pass') ?? cannotDerive(0x82, 'kdf_pbkdf2_derive', 'missing pass', 'pbkdf2.c', 154);
      const seasoning = salt ?? cannotDerive(0x83, 'kdf_pbkdf2_derive', 'missing salt', 'pbkdf2.c', 159);
      if (strict && length < PBKDF2_SHORTEST_KEY) cannotDerive(0xab, 'pbkdf2_derive', 'key size too small', 'pbkdf2.c', 289);
      return pbkdf2(hash, password, seasoning, iterations, length);
    };
  },
};

const PKCS12_KDF: KdfAlgorithm = {
  names: ['pkcs12kdf'],
  types: { properties: 'text', digest: 'text', pass: 'bytes', salt: 'bytes', iter: 'unsigned', id: 'integer' },
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    return (length) => {
      const password = parameters.bytes('pass') ?? cannotDerive(0x82, 'kdf_pkcs12_derive', 'missing pass', 'pkcs12kdf.c', 210);
      const salt = parameters.bytes('salt') ?? cannotDerive(0x83, 'kdf_pkcs12_derive', 'missing salt', 'pkcs12kdf.c', 215);
      if (hash === null) return refuse(DERIVATION_FAILURE);
      return pkcs12KdfOfBytes(hash, password, salt, Math.max(1, parameters.number('iter') ?? 0), parameters.number('id') ?? 0, length);
    };
  },
};

const SCRYPT_DEFAULTS = { n: 1 << 20, r: 8, p: 1, memory: 1025 * 1024 * 1024 };

const SCRYPT: KdfAlgorithm = {
  names: ['scrypt', 'id-scrypt', '1.3.6.1.4.1.11591.4.11'],
  types: { pass: 'bytes', salt: 'bytes', n: 'unsigned', r: 'unsigned', p: 'unsigned', maxmem_bytes: 'unsigned', properties: 'text' },
  configure: (parameters) => {
    const n = parameters.number('n') ?? SCRYPT_DEFAULTS.n;
    const r = parameters.number('r') ?? SCRYPT_DEFAULTS.r;
    const p = parameters.number('p') ?? SCRYPT_DEFAULTS.p;
    const memory = parameters.number('maxmem_bytes') ?? SCRYPT_DEFAULTS.memory;
    if (n <= 1 || !Number.isInteger(Math.log2(n)) || r < 1 || p < 1 || memory < 1) refuse(PARAMETER_FAILURE);
    return (length) => {
      const password = parameters.bytes('pass') ?? cannotDerive(0x82, 'kdf_scrypt_derive', 'missing pass', 'scrypt.c', 161);
      const salt = parameters.bytes('salt') ?? cannotDerive(0x83, 'kdf_scrypt_derive', 'missing salt', 'scrypt.c', 166);
      if (128 * r * (p + n) + 32 * r * 4 > memory) {
        refuse(DERIVATION_FAILURE, {
          code: 0x030000ac, library: 'digital envelope routines', routine: 'scrypt_alg', reason: 'memory limit exceeded',
          file: '../providers/implementations/kdfs/scrypt.c', line: 482,
        });
      }
      return scrypt(password, salt, n, r, p, length);
    };
  },
};

const TLS1_PRF: KdfAlgorithm = {
  names: ['tls1-prf'],
  types: { properties: 'text', digest: 'text', secret: 'bytes', seed: 'bytes' },
  configure: (parameters) => {
    const split = parameters.text('digest')?.toLowerCase() === 'md5-sha1';
    const hash = chosenDigest(parameters);
    const seed = concatBytes(parameters.allBytes('seed'));
    return (length) => {
      if (hash === null) return cannotDerive(0x81, 'kdf_tls1_prf_derive', 'missing message digest', 'tls1_prf.c', 145);
      const secret = parameters.bytes('secret') ?? cannotDerive(0x84, 'kdf_tls1_prf_derive', 'missing secret', 'tls1_prf.c', 149);
      if (seed.length === 0) cannotDerive(0x8c, 'kdf_tls1_prf_derive', 'missing seed', 'tls1_prf.c', 153);
      return split ? splitTlsPseudoRandom(secret, seed, length) : tlsPseudoRandom(hash, secret, seed, length);
    };
  },
};

const SINGLE_STEP_TYPES: ParameterTypes = {
  secret: 'bytes', key: 'bytes', info: 'bytes', properties: 'text', digest: 'text', mac: 'text', salt: 'bytes', maclen: 'unsigned',
};
const KMAC_CUSTOM = utf8ToBytes('KDF');
const KMAC_SHAPES: Readonly<Record<string, { readonly bits: 128 | 256; readonly salt: number }>> = {
  'kmac-128': { bits: 128, salt: 168 - 4 }, 'kmac-256': { bits: 256, salt: 136 - 4 },
};

function macName(parameters: ProviderParameters): string | null {
  const name = parameters.text('mac');
  if (name === undefined) return null;
  const algorithm = macAlgorithmNamed(name);
  return algorithm === undefined ? refuse(PARAMETER_FAILURE, fetchUnsupported(`${name} : 0`, '<null>')) : algorithm.names[0];
}

const SSKDF: KdfAlgorithm = {
  names: ['sskdf'],
  types: SINGLE_STEP_TYPES,
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const mac = macName(parameters);
    if (parameters.number('maclen') === 0) refuse(PARAMETER_FAILURE);
    return (length) => {
      const secret = parameters.bytes('secret') ?? parameters.bytes('key') ?? cannotDerive(0x84, 'sskdf_derive', 'missing secret', 'sskdf.c', 355);
      const info = parameters.bytes('info') ?? NOTHING;
      const given = parameters.bytes('salt') ?? NOTHING;
      const shape = mac === null ? undefined : KMAC_SHAPES[mac];
      if (shape !== undefined) {
        const salt = given.length === 0 ? new Uint8Array(shape.salt) : given;
        const size = parameters.number('maclen') ?? length;
        if (![length, 20, 28, 32, 48, 64].includes(size)) refuse(DERIVATION_FAILURE);
        return singleStepKdf((message) => kmac(shape.bits, salt, message, size, { custom: KMAC_CUSTOM }), secret, info, length);
      }
      if (mac !== null && mac !== 'hmac') return cannotDerive(0x89, 'sskdf_derive', 'unsupported mac type', 'sskdf.c', 390);
      if (hash === null) return cannotDerive(0x81, 'sskdf_derive', 'missing message digest', 'sskdf.c', mac === null ? 407 : 370);
      if (mac === null) return singleStepKdf((message) => hash.digest(message), secret, info, length);
      return singleStepKdf((message) => hmac(hash, given.length === 0 ? new Uint8Array(hash.digestSize) : given, message), secret, info, length);
    };
  },
};

const X963: KdfAlgorithm = {
  names: ['x963kdf', 'x942kdf-concat'],
  types: SINGLE_STEP_TYPES,
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const mac = macName(parameters);
    return (length) => {
      const secret = parameters.bytes('secret') ?? parameters.bytes('key') ?? cannotDerive(0x84, 'x963kdf_derive', 'missing secret', 'sskdf.c', 425);
      if (mac !== null) cannotDerive(0x88, 'x963kdf_derive', 'not supported', 'sskdf.c', 430);
      if (hash === null) return cannotDerive(0x81, 'x963kdf_derive', 'missing message digest', 'sskdf.c', 437);
      return x963Kdf(hash, secret, parameters.bytes('info') ?? NOTHING, length);
    };
  },
};

const KBKDF: KdfAlgorithm = {
  names: ['kbkdf'],
  types: {
    info: 'bytes', salt: 'bytes', key: 'bytes', seed: 'bytes', digest: 'text', cipher: 'text', mac: 'text', mode: 'text', properties: 'text',
    'use-l': 'integer', 'use-separator': 'integer',
  },
  configure: (parameters) => {
    const mac = macName(parameters);
    if (mac !== null && mac !== 'hmac' && mac !== 'cmac') badParameter(0x97, 'kbkdf_set_ctx_params', 'invalid mac', 'kbkdf.c', 296);
    const key = parameters.bytes('key');
    const keyed = mac === null || key === undefined || key.length === 0 ? null : pseudoRandomFunction(mac as 'hmac' | 'cmac', key, parameters);
    const mode = parameters.text('mode')?.toLowerCase() ?? 'counter';
    if (mode !== 'counter' && mode !== 'feedback') badParameter(0x7d, 'kbkdf_set_ctx_params', 'invalid mode', 'kbkdf.c', 308);
    return (length) => {
      if (mac === null) {
        return key === undefined || key.length === 0
          ? cannotDerive(0x72, 'kbkdf_derive', 'no key set', 'kbkdf.c', 228) : cannotDerive(0x96, 'kbkdf_derive', 'missing mac', 'kbkdf.c', 233);
      }
      if (keyed === null) {
        return refuse(DERIVATION_FAILURE, ...(mac === 'hmac' ? [{
          code: 0x0300009f, library: 'digital envelope routines', routine: 'EVP_MD_get_size', reason: 'message digest is null', file: '../crypto/evp/evp_lib.c', line: 771,
        }] : []));
      }
      const initial = parameters.bytes('seed') ?? NOTHING;
      if (initial.length !== 0 && initial.length !== keyed(NOTHING).length) cannotDerive(0x9a, 'kbkdf_derive', 'invalid seed length', 'kbkdf.c', 247);
      return keyBasedKdf(keyed, {
        initial, label: parameters.bytes('salt') ?? NOTHING, context: parameters.bytes('info') ?? NOTHING, feedback: mode === 'feedback',
        withLength: (parameters.number('use-l') ?? 1) !== 0, withSeparator: (parameters.number('use-separator') ?? 1) !== 0,
      }, length);
    };
  },
};

function pseudoRandomFunction(name: 'hmac' | 'cmac', key: Uint8Array, parameters: ProviderParameters): (message: Uint8Array) => Uint8Array {
  const algorithm = macAlgorithmNamed(name)!;
  const forwarded = (['digest', 'cipher'] as const).filter((option) => ownEntry(algorithm.types, option) !== undefined).flatMap((option) => {
    const value = parameters.text(option);
    return value === undefined ? [] : [`${option}:${value}`];
  });
  const hexadecimalKey = Array.from(key, (byte) => byte.toString(16).padStart(2, '0')).join('');
  try {
    return algorithm.configure(ProviderParameters.parse([...forwarded, `hexkey:${hexadecimalKey}`], algorithm.types))();
  } catch (error) {
    if (error instanceof ParameterRefusal) return refuse(PARAMETER_FAILURE, ...error.queue);
    throw error;
  }
}

const SSHKDF: KdfAlgorithm = {
  names: ['sshkdf'],
  types: { properties: 'text', digest: 'text', key: 'bytes', xcghash: 'bytes', session_id: 'bytes', type: 'text' },
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const type = parameters.text('type');
    if (type !== undefined && type.length !== 1) refuse(PARAMETER_FAILURE);
    if (type !== undefined && !/[A-F]/.test(type)) badParameter(0x8a, 'kdf_sshkdf_set_ctx_params', 'value error', 'sshkdf.c', 171);
    return (length) => {
      const missing = (code: number, what: string, line: number): never => cannotDerive(code, 'kdf_sshkdf_derive', `missing ${what}`, 'sshkdf.c', line);
      if (hash === null) return missing(0x81, 'message digest', 110);
      const key = parameters.bytes('key') ?? missing(0x80, 'key', 114);
      const exchangeHash = parameters.bytes('xcghash') ?? missing(0x87, 'xcghash', 118);
      const session = parameters.bytes('session_id') ?? missing(0x85, 'session id', 122);
      return sshKdf(hash, key, exchangeHash, session, type ?? missing(0x86, 'type', 126), length);
    };
  },
};

const ODD_PARITY = (byte: number): number => {
  const high = byte & 0xfe;
  let ones = 0;
  for (let bits = high; bits > 0; bits >>= 1) ones += bits & 1;
  return high | (ones % 2 === 0 ? 1 : 0);
};

function tripleDesKeyFrom(raw: Uint8Array): Uint8Array {
  const key = new Uint8Array(24);
  for (let part = 0; part < 3; part++) {
    const chunk = raw.subarray(part * 7, part * 7 + 7);
    key.set(chunk, part * 8);
    key[part * 8 + 7] = chunk.reduce((last, byte, index) => last | ((byte & 1) << (index + 1)), 0);
  }
  return key.map(ODD_PARITY);
}

const KRB5: KdfAlgorithm = {
  names: ['krb5kdf'],
  types: { properties: 'text', cipher: 'text', key: 'bytes', constant: 'bytes' },
  configure: (parameters) => {
    const name = parameters.text('cipher');
    const canonical = name === undefined ? undefined : canonicalCipherName(name);
    if (name !== undefined && canonical === undefined) refuse(PARAMETER_FAILURE, fetchUnsupported(`${name} : 0`, '<null>'));
    return (length) => {
      const missing = (code: number, what: string, line: number): never => cannotDerive(code, 'krb5kdf_derive', `missing ${what}`, 'krb5kdf.c', line);
      if (canonical === undefined) return missing(0x9b, 'cipher', 117);
      const key = parameters.bytes('key') ?? missing(0x80, 'key', 121);
      const constant = parameters.bytes('constant') ?? missing(0x9c, 'constant', 125);
      return krb5Derived(BLOCK_CIPHER_SUITES[canonical], key, constant, length);
    };
  },
};

function krb5Derived(suite: BlockCipherSuite, key: Uint8Array, constant: Uint8Array, length: number): Uint8Array {
  const tripleDes = suite.family.blockSize === 8 && suite.keyLength === 24;
  const wrongSize = (): never => cannotDerive(0x8b, 'KRB5KDF', 'wrong output buffer size', 'krb5kdf.c', 366);
  if (key.length !== length && !(tripleDes && key.length === 24 && length === 21)) wrongSize();
  if (key.length !== suite.keyLength) refuse(DERIVATION_FAILURE);
  const primitive = suite.family.create(key);
  if (constant.length > primitive.blockSize) cannotDerive(0x9d, 'KRB5KDF', 'invalid constant length', 'krb5kdf.c', 386);
  let block = nFold(constant, primitive.blockSize);
  const parts: Uint8Array[] = [];
  for (let produced = 0; produced < length; produced += block.length) {
    block = primitive.encrypt(block);
    parts.push(block);
  }
  const raw = concatBytes(parts).slice(0, length);
  return tripleDes && length === 24 ? tripleDesKeyFrom(raw) : raw;
}

const KEY_WRAP_LENGTHS: Readonly<Record<string, number>> = { 'aes-128-wrap': 16, 'aes-192-wrap': 24, 'aes-256-wrap': 32, 'des3-wrap': 24 };

const X942: KdfAlgorithm = {
  names: ['x942kdf', 'x942kdf-asn1'],
  types: {
    properties: 'text', digest: 'text', secret: 'bytes', key: 'bytes', ukm: 'bytes', 'acvp-info': 'bytes', 'partyu-info': 'bytes', 'partyv-info': 'bytes',
    'supp-pubinfo': 'bytes', 'supp-privinfo': 'bytes', 'use-keybits': 'integer', cekalg: 'text',
  },
  configure: (parameters) => {
    const hash = chosenDigest(parameters);
    const wrap = parameters.text('cekalg')?.toLowerCase();
    const wrapLength = wrap === undefined ? 0 : KEY_WRAP_LENGTHS[wrap];
    if (wrapLength === undefined) {
      refuse(PARAMETER_FAILURE, ...(canonicalCipherName(wrap!) === undefined ? [fetchUnsupported(`${parameters.text('cekalg')} : 0`, '<null>')] : []),
        providerFailure(0x91, 'find_alg_id', 'unsupported cek alg', 'kdfs/x942kdf.c', 93));
    }
    const publicInfo = parameters.bytes('supp-pubinfo');
    const withKeyBits = publicInfo === undefined && (parameters.number('use-keybits') ?? 1) !== 0;
    return (length) => {
      const missing = (code: number, what: string, line: number): never => cannotDerive(code, 'x942kdf_derive', `missing ${what}`, 'x942kdf.c', line);
      const secret = parameters.bytes('secret') ?? parameters.bytes('key') ?? missing(0x84, 'secret', 433);
      if (hash === null) return missing(0x81, 'message digest', 438);
      if (wrap === undefined) return missing(0x90, 'cek alg', 442);
      const keyBits = new Uint8Array(4);
      new DataView(keyBits.buffer).setUint32(0, wrapLength * 8);
      const party = parameters.bytes('partyu-info') ?? parameters.bytes('ukm');
      const optional = [party, parameters.bytes('partyv-info'), withKeyBits ? keyBits : publicInfo, parameters.bytes('supp-privinfo')];
      const identifier = der.oid(objectByText(wrap === 'des3-wrap' ? 'id-smime-alg-CMS3DESwrap' : `id-${wrap.replace('aes-', 'aes')}`)!.oid);
      const accepted = parameters.bytes('acvp-info');
      return x942Kdf(hash, secret, (counter) => der.sequence(
        der.sequence(identifier, der.octetString(counter)), ...(accepted === undefined ? [] : [accepted]),
        ...optional.flatMap((value, tag) => (value === undefined ? [] : [der.explicit(tag, der.octetString(value))])),
      ), length);
    };
  },
};

const KDF_ALGORITHMS: readonly KdfAlgorithm[] = [HKDF, TLS13, SSKDF, PBKDF2, PKCS12_KDF, SSHKDF, X963, TLS1_PRF, KBKDF, X942, SCRYPT, KRB5];

export function kdfAlgorithmNamed(name: string): KdfAlgorithm | undefined {
  return KDF_ALGORITHMS.find((algorithm) => algorithm.names.includes(name.toLowerCase()));
}
