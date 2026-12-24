/**
 * docs/PRD-OpenSSL.md §P2 — `enc`, symmetric encryption.
 *
 * Everything here is REAL: AES-CBC comes from `src/crypto/cipher/`, key
 * derivation from `src/crypto/kdf/` (PBKDF2). Like the real tool, `enc`
 * reads and writes raw bytes by default (`Salted__` ‖ salt ‖ ciphertext)
 * and the base64 armour only with `-a`.
 */

import { chacha20Xor } from '@/crypto/cipher';
import { createModeTransform, ModeLengthError, pkcs7Pad, pkcs7Unpad, type BlockMode } from '@/crypto/cipher/blockModes';
import {
  AES_FAMILY, ARIA_FAMILY, CAMELLIA_FAMILY, SM4_FAMILY, TRIPLE_DES_FAMILY, type BlockCipherFamily,
} from '@/crypto/cipher/blockCiphers';
import { pbkdf2, evpBytesToKey } from '@/crypto/kdf';
import { SHA256 } from '@/crypto/hash';
import {
  bytesToBase64, base64ToBytes, bytesToHex, hexToBytes, utf8ToBytes, bytesToUtf8, bytesToFileText, fileTextToBytes,
} from '@/crypto/encoding';
import { parseArgs } from './OpenSslArgs';
import { ok, fail, type OpenSslHost, type OpenSslResult } from './OpenSslHost';
import { finishWith, loaded, readInputText, refused, type Loaded } from './OpenSslIo';
import { passPhraseFailure, passPhraseSource } from './OpenSslKeys';
import { BAD_DECRYPT, WRONG_FINAL_BLOCK_LENGTH, fetchUnsupported, withErrors } from './OpenSslErrorQueue';

interface Algo {
  readonly keyLen: number;
  readonly ivLen: number;
  seal(key: Uint8Array, iv: Uint8Array, data: Uint8Array, padding?: boolean): Uint8Array;
  open(key: Uint8Array, iv: Uint8Array, data: Uint8Array, padding?: boolean): Uint8Array;
}

export interface EncSuite {
  readonly family: BlockCipherFamily;
  readonly keyLength: number;
  readonly mode: BlockMode;
}

function suiteAlgo(suite: EncSuite): Algo {
  const size = suite.family.blockSize;
  const padded = suite.mode === 'ecb' || suite.mode === 'cbc';
  return {
    keyLen: suite.keyLength,
    ivLen: suite.mode === 'ecb' ? 0 : size,
    seal: (key, iv, data, padding = true) => createModeTransform(suite.mode, suite.family.create(key), 'encrypt', iv).update(padded && padding ? pkcs7Pad(data, size) : data),
    open: (key, iv, data, padding = true) => {
      const plain = createModeTransform(suite.mode, suite.family.create(key), 'decrypt', iv).update(data);
      return padded && padding ? pkcs7Unpad(plain, size) : plain;
    },
  };
}

function chacha20Algo(): Algo {
  const run = (key: Uint8Array, iv: Uint8Array, data: Uint8Array): Uint8Array => {
    const counter = iv[0] | (iv[1] << 8) | (iv[2] << 16) | (iv[3] << 24);
    return chacha20Xor(key, counter >>> 0, iv.subarray(4, 16), data);
  };
  return { keyLen: 32, ivLen: 16, seal: (key, iv, data) => run(key, iv, data), open: (key, iv, data) => run(key, iv, data) };
}

const ENC_MODES: readonly BlockMode[] = ['cbc', 'ecb', 'ctr', 'cfb', 'ofb'];
const KEY_SIZES: readonly (readonly [string, number])[] = [['128', 16], ['192', 24], ['256', 32]];

function buildSuites(): Record<string, EncSuite> {
  const suites: Record<string, EncSuite> = {};
  for (const [name, family] of [['aes', AES_FAMILY], ['camellia', CAMELLIA_FAMILY], ['aria', ARIA_FAMILY]] as const) {
    for (const [bits, keyLength] of KEY_SIZES) {
      for (const mode of ENC_MODES) suites[`${name}-${bits}-${mode}`] = { family, keyLength, mode };
    }
  }
  for (const mode of ENC_MODES) {
    suites[`des-ede3-${mode}`] = { family: TRIPLE_DES_FAMILY, keyLength: 24, mode };
    suites[`des-ede-${mode}`] = { family: TRIPLE_DES_FAMILY, keyLength: 16, mode };
    suites[`sm4-${mode}`] = { family: SM4_FAMILY, keyLength: 16, mode };
  }
  suites['des3'] = suites['des-ede3-cbc'];
  suites['des-ede3'] = suites['des-ede3-ecb'];
  suites['des-ede'] = suites['des-ede-ecb'];
  suites['sm4'] = suites['sm4-cbc'];
  return suites;
}

export const ENC_SUITES: Readonly<Record<string, EncSuite>> = buildSuites();

export const ENC_ALGOS: Readonly<Record<string, Algo>> = {
  ...Object.fromEntries(Object.entries(ENC_SUITES).map(([name, suite]) => [name, suiteAlgo(suite)])),
  chacha20: chacha20Algo(),
};

const ENC_ALIASES: Readonly<Record<string, string>> = {
  aes128: 'aes-128-cbc', aes192: 'aes-192-cbc', aes256: 'aes-256-cbc',
  'aes-128': 'aes-128-cbc', 'aes-192': 'aes-192-cbc', 'aes-256': 'aes-256-cbc',
};

export function encAlgorithmNamed(name: string): string | undefined {
  const resolved = ENC_ALIASES[name] ?? name;
  return ENC_ALGOS[resolved] ? resolved : undefined;
}

export const ENC_AEAD_CIPHERS = [
  'aes-128-gcm', 'aes-192-gcm', 'aes-256-gcm', 'aes-128-ccm', 'aes-192-ccm', 'aes-256-ccm', 'chacha20-poly1305',
];

const LEGACY_PROVIDER_CIPHERS: Readonly<Record<string, readonly [string, number]>> = {
  rc4: ['RC4', 37], 'rc4-40': ['RC4-40', 0], des: ['DES-CBC', 8], 'des-cbc': ['DES-CBC', 8],
  'des-cfb': ['DES-CFB', 38], 'des-ofb': ['DES-OFB', 66], rc2: ['RC2-CBC', 4], 'rc2-cbc': ['RC2-CBC', 4],
  desx: ['DESX-CBC', 0], seed: ['SEED-CBC', 53], 'seed-cbc': ['SEED-CBC', 53], bf: ['BF-CBC', 11],
  'bf-cbc': ['BF-CBC', 11], blowfish: ['BF-CBC', 11], 'cast5-cbc': ['CAST5-CBC', 18], cast: ['CAST5-CBC', 18],
};

export function legacyProviderCipherError(host: OpenSslHost, name: string): string | null {
  const entry = LEGACY_PROVIDER_CIPHERS[name];
  return entry === undefined ? null : withErrors(host, `Error setting cipher ${entry[0]}`, [fetchUnsupported(`${entry[0]} : ${entry[1]}`, '')]);
}

export const ENC_KNOWN_UNIMPLEMENTED: readonly string[] = [];

const MAGIC = 'Salted__';

function passwordFrom(host: OpenSslHost, opts: Map<string, string | true>): Loaded<string | null> {
  const k = opts.get('-k');
  if (typeof k === 'string') return loaded(k);
  const pass = opts.get('-pass');
  if (typeof pass === 'string') {
    const source = passPhraseSource(host, pass);
    return source.ok === false ? refused(passPhraseFailure(host, pass, 'Error getting password', source.error)) : source;
  }
  const keyFile = opts.get('-kfile');
  if (typeof keyFile === 'string') {
    const readable = readInputText(host, keyFile, 'text');
    if (readable.ok === false) return refused(`${readable.error}\nenc: Use -help for summary.`);
    return loaded(readable.value.split('\n')[0].replace(/\r$/, ''));
  }
  if (typeof opts.get('-K') === 'string') return loaded(null);
  const stdin = host.stdin();
  return loaded(stdin === null ? null : stdin.trim());
}

interface SetHex {
  readonly bytes: Uint8Array | null;
  readonly notes: readonly string[];
}

function setHex(text: string, size: number): SetHex {
  const wanted = size * 2;
  const notes = text.length > wanted ? ['hex string is too long, ignoring excess']
    : text.length < wanted ? ['hex string is too short, padding with zero bytes to length'] : [];
  const digits = text.slice(0, wanted);
  if (!/^[0-9a-fA-F]*$/.test(digits)) return { bytes: null, notes: [...notes, 'non-hex digit'] };
  return { bytes: hexToBytes(digits.padEnd(wanted, '0')), notes };
}

interface CipherSecrets {
  readonly key: Uint8Array;
  readonly iv: Uint8Array;
}

interface GivenSecrets {
  readonly key?: Uint8Array;
  readonly iv?: Uint8Array;
  readonly notes: readonly string[];
}

function givenSecrets(algo: Algo, opts: Map<string, string | true>, withPassword: boolean): Loaded<GivenSecrets> {
  const notes: string[] = [];
  const read = (option: string, size: number): Uint8Array | null => {
    const parsed = setHex(String(opts.get(option)), size);
    notes.push(...parsed.notes);
    return parsed.bytes;
  };
  const says = (last: string): Loaded<never> => refused([...notes, last].join('\n'));
  const ivGiven = typeof opts.get('-iv') === 'string';
  let iv: Uint8Array | undefined;
  if (ivGiven && algo.ivLen === 0) notes.push('warning: iv not used by this cipher');
  else if (ivGiven) {
    const parsed = read('-iv', algo.ivLen);
    if (parsed === null) return says('invalid hex iv value');
    iv = parsed;
  } else if (!withPassword && algo.ivLen > 0) return says('iv undefined');
  if (typeof opts.get('-K') !== 'string') return loaded({ iv, notes });
  const key = read('-K', algo.keyLen);
  return key === null ? says('invalid hex key value') : loaded({ key, iv, notes });
}

export function runEnc(
  host: OpenSslHost, argv: readonly string[], forced?: string,
): OpenSslResult {
  const { opts } = parseArgs('enc', argv);

  let name = forced === undefined ? undefined : encAlgorithmNamed(forced) ?? forced;
  if (name === undefined) {
    for (const a of [...Object.keys(ENC_ALGOS), ...Object.keys(ENC_ALIASES)]) {
      if (opts.has(`-${a}`)) name = encAlgorithmNamed(a);
    }
    if (name === undefined) {
      for (const flag of opts.keys()) {
        const candidate = flag.slice(1);
        if (ENC_AEAD_CIPHERS.includes(candidate)) return fail('enc: AEAD ciphers not supported\nenc: Use -help for summary.');
        const legacy = legacyProviderCipherError(host, candidate);
        if (legacy !== null) return fail(legacy);
        if (ENC_KNOWN_UNIMPLEMENTED.includes(candidate)) return fail(`openssl: '${candidate}' is not implemented in this simulator`);
      }
    }
  }
  if (name === undefined) return fail('openssl: enc: a cipher is required (e.g. -aes-256-cbc)');
  const algo = ENC_ALGOS[name];
  if (!algo) {
    if (ENC_AEAD_CIPHERS.includes(name)) return fail('enc: AEAD ciphers not supported\nenc: Use -help for summary.');
    return fail(legacyProviderCipherError(host, name) ?? `openssl: '${name}' is not implemented in this simulator`);
  }

  const passwordSource = passwordFrom(host, opts);
  if (passwordSource.ok === false) return fail(passwordSource.error);
  const password = passwordSource.value;
  const keyGiven = typeof opts.get('-K') === 'string';
  if (!keyGiven && (password === null || password === '')) {
    return fail('openssl: enc: a password is required (-k, -pass pass:… or stdin)');
  }

  const inPath = opts.get('-in');
  if (typeof inPath === 'string' && !opts.has('-P')) {
    const readable = readInputText(host, inPath, 'binary');
    if (readable.ok === false) return fail(readable.error);
  }
  const input = opts.has('-P') ? '' : typeof inPath === 'string' ? host.readFile(inPath) ?? '' : host.stdin();
  if (input === null) {
    return typeof inPath === 'string'
      ? fail(`${inPath}: No such file or directory`)
      : fail('openssl: enc: no input');
  }

  const decrypting = opts.has('-d');
  const armoured = opts.has('-a') || opts.has('-base64');
  const out = opts.get('-out');

  const iterations = Number(opts.get('-iter') ?? (opts.has('-pbkdf2') ? 10000 : 1));
  const given = givenSecrets(algo, opts, password !== null);
  if (given.ok === false) return fail(given.error);
  const notes = given.value.notes.join('\n');
  const derive = (salt: Uint8Array): CipherSecrets => {
    if (password === null) return { key: given.value.key!, iv: given.value.iv ?? new Uint8Array(0) };
    const total = algo.keyLen + algo.ivLen;
    const raw = opts.has('-pbkdf2')
      ? pbkdf2(SHA256, utf8ToBytes(password), salt, iterations, total)
      : evpBytesToKey(utf8ToBytes(password), salt, total);
    return { key: given.value.key ?? raw.subarray(0, algo.keyLen), iv: given.value.iv ?? raw.subarray(algo.keyLen, total) };
  };

  const givenSalt = opts.get('-S');
  let fixedSalt: Uint8Array | null = null;
  if (typeof givenSalt === 'string') {
    if (!/^[0-9a-fA-F]{1,16}$/.test(givenSalt)) return fail('invalid hex salt value');
    fixedSalt = hexToBytes(givenSalt.padEnd(16, '0'));
  }
  const headerless = fixedSalt !== null || opts.has('-nosalt') || password === null;
  const unusedSalt = opts.has('-nosalt') ? new Uint8Array(0) : password === null ? new Uint8Array(8) : null;
  const padding = !opts.has('-nopad');

  if (!decrypting) {
    const salt = fixedSalt ?? unusedSalt ?? host.randomBytes(8);
    const { key, iv } = derive(salt);
    let body: Uint8Array;
    try {
      body = algo.seal(key, iv, fileTextToBytes(input), padding);
    } catch (error) {
      if (!(error instanceof ModeLengthError)) throw error;
      return fail(joinedLines(notes, withErrors(host, 'bad encrypt', [WRONG_FINAL_BLOCK_LENGTH])));
    }

    if (opts.has('-P') || opts.has('-p')) {
      const trace = [
        ...(opts.has('-nosalt') ? [] : [`salt=${bytesToHex(salt).toUpperCase()}`]),
        `key=${bytesToHex(key).toUpperCase()}`,
        ...(algo.ivLen > 0 ? [`iv =${bytesToHex(iv).toUpperCase()}`] : []),
      ].join('\n');
      if (opts.has('-P')) return { ...ok(trace), stderr: notes };
      const content = assemble(salt, body, headerless, armoured, opts.has('-A'));
      if (typeof out === 'string') {
        return { ...finishWith(host, { path: out, mode: 'binary' }, content, notes), output: trace };
      }
      return { ...ok(`${trace}\n${content}`), stderr: notes };
    }

    return write(host, out, assemble(salt, body, headerless, armoured, opts.has('-A')), notes);
  }

  // ── decryption ──
  let raw: Uint8Array;
  try {
    raw = armoured ? base64ToBytes(input.replace(/\s+/g, '')) : fileTextToBytes(input);
  } catch {
    return fail('error reading input file');
  }
  let salt = fixedSalt ?? unusedSalt ?? new Uint8Array(8);
  let body = raw;
  if (!headerless) {
    const header = bytesToUtf8(raw.subarray(0, 8));
    if (header !== MAGIC) return fail('bad magic number');
    salt = raw.subarray(8, 16);
    body = raw.subarray(16);
  }
  const { key, iv } = derive(salt);
  let plain: Uint8Array;
  try {
    plain = algo.open(key, iv, body, padding);
  } catch (error) {
    return fail(joinedLines(notes, withErrors(host, 'bad decrypt', [error instanceof ModeLengthError ? WRONG_FINAL_BLOCK_LENGTH : BAD_DECRYPT])));
  }
  return write(host, out, bytesToFileText(plain), notes);
}

function joinedLines(...texts: readonly string[]): string {
  return texts.filter((text) => text !== '').join('\n');
}

function assemble(
  salt: Uint8Array, body: Uint8Array, withoutSalt: boolean, armoured: boolean, singleLine: boolean,
): string {
  let all = body;
  if (!withoutSalt) {
    all = new Uint8Array(16 + body.length);
    all.set(utf8ToBytes(MAGIC), 0);
    all.set(salt, 8);
    all.set(body, 16);
  }
  if (!armoured) return bytesToFileText(all);
  const encoded = bytesToBase64(all);
  return `${singleLine ? encoded : (encoded.match(/.{1,64}/g) ?? []).join('\n')}\n`;
}

function write(
  host: OpenSslHost, out: string | true | undefined, content: string, trace: string,
): OpenSslResult {
  return finishWith(host, { path: typeof out === 'string' ? out : undefined, mode: 'binary' }, content, trace);
}
