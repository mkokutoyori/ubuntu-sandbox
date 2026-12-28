import { BLOCK_CIPHERS, cipherNamed, type NamedCipher } from '@/crypto/cipher/namedCiphers';
import { utf8ToBytes } from '@/crypto/encoding';
import { MD5, SHA1, SHA224, SHA256, SHA384, SHA512, SHA512_224, SHA512_256, type HashAlgorithm } from '@/crypto/hash';
import { evpBytesToKey, pbkdf2, pkcs12Kdf, PKCS12_IV_ID, PKCS12_KEY_ID } from '@/crypto/kdf';
import { scrypt } from '@/crypto/kdf/scrypt';
import { children, der, DerError, integerValue, oidValue, TAG, type DerNode } from './Asn1';
import { objectByText } from './objectIdentifiers';

export const OID_PBES2 = '1.2.840.113549.1.5.13';
export const OID_PBKDF2 = '1.2.840.113549.1.5.12';
export const OID_SCRYPT = '1.3.6.1.4.1.11591.4.11';
const OID_HMAC_SHA256 = '1.2.840.113549.2.9';
const OID_HMAC_SHA1 = '1.2.840.113549.2.7';
const SALT_LENGTH = 8;

export const DEFAULT_PBE_ITERATIONS = 2048;

const PRF_HASHES: Readonly<Record<string, HashAlgorithm>> = {
  [OID_HMAC_SHA1]: SHA1, '1.2.840.113549.2.8': SHA224, [OID_HMAC_SHA256]: SHA256, '1.2.840.113549.2.10': SHA384, '1.2.840.113549.2.11': SHA512,
  '1.2.840.113549.2.6': MD5, '1.3.6.1.5.5.8.1.1': MD5, '1.3.6.1.5.5.8.1.2': SHA1, '1.2.840.113549.2.12': SHA512_224, '1.2.840.113549.2.13': SHA512_256,
};

export type KeyDerivationChoice =
  | { readonly kind: 'pbkdf2'; readonly prf: string }
  | { readonly kind: 'scrypt'; readonly cost: number; readonly blockSize: number; readonly parallelism: number };

const DEFAULT_DERIVATION: KeyDerivationChoice = { kind: 'pbkdf2', prf: OID_HMAC_SHA256 };

export function pseudoRandomFunctionNamed(name: string): string | null {
  const oid = objectByText(name)?.oid;
  return oid !== undefined && PRF_HASHES[oid] !== undefined ? oid : null;
}

interface PbeScheme { readonly cipher: string; readonly derivation: 'pkcs12' | 'pbkdf1'; readonly hash: HashAlgorithm; readonly legacy: string | null }

const pkcs12 = (cipher: string, legacy: string | null = null): PbeScheme => ({ cipher, derivation: 'pkcs12', hash: SHA1, legacy });
const pbkdf1 = (cipher: string, hash: HashAlgorithm): PbeScheme => ({ cipher, derivation: 'pbkdf1', hash, legacy: 'PBKDF1 : 0' });

const PBE_SCHEMES: Readonly<Record<string, PbeScheme>> = {
  '1.2.840.113549.1.12.1.1': pkcs12('rc4', 'RC4 : 37'), '1.2.840.113549.1.12.1.2': pkcs12('rc4-40', 'RC4-40 : 0'),
  '1.2.840.113549.1.12.1.3': pkcs12('des-ede3-cbc'), '1.2.840.113549.1.12.1.4': pkcs12('des-ede-cbc'),
  '1.2.840.113549.1.12.1.5': pkcs12('rc2-cbc', 'RC2-CBC : 4'), '1.2.840.113549.1.12.1.6': pkcs12('rc2-40-cbc', 'RC2-40-CBC : 0'),
  '1.2.840.113549.1.5.3': pbkdf1('des-cbc', MD5), '1.2.840.113549.1.5.6': pbkdf1('rc2-64-cbc', MD5),
  '1.2.840.113549.1.5.10': pbkdf1('des-cbc', SHA1), '1.2.840.113549.1.5.11': pbkdf1('rc2-64-cbc', SHA1),
};

export interface PasswordSealed { readonly algorithm: Uint8Array; readonly ciphertext: Uint8Array }

function requiredCipher(name: string): NamedCipher {
  const cipher = cipherNamed(name);
  if (cipher === undefined) throw new DerError(`unsupported cipher ${name}`);
  return cipher;
}

function cipherIdentifier(name: string): string | undefined {
  return (objectByText(name) ?? objectByText(name.toUpperCase()))?.oid;
}

let cipherNames: ReadonlyMap<string, string> | null = null;

function cipherNameOf(oid: string): string | undefined {
  cipherNames ??= new Map(Object.keys(BLOCK_CIPHERS).flatMap((name) => {
    const identifier = cipherIdentifier(name);
    return identifier === undefined ? [] : [[identifier, name] as const];
  }));
  return cipherNames.get(oid);
}

export function isPasswordScheme(name: string): boolean {
  const oid = cipherIdentifier(name);
  return oid !== undefined && (PBE_SCHEMES[oid] !== undefined || cipherNameOf(oid) !== undefined);
}

export function legacyAlgorithmOf(oid: string): { readonly algorithm: string; readonly properties: string } | null {
  const scheme = PBE_SCHEMES[oid];
  return scheme === undefined || scheme.legacy === null ? null : { algorithm: scheme.legacy, properties: scheme.derivation === 'pbkdf1' ? '<null>' : '' };
}

function derivedSecrets(scheme: PbeScheme, password: string | null, salt: Uint8Array, iterations: number): { readonly key: Uint8Array; readonly iv: Uint8Array } {
  const { keyLen, ivLen } = requiredCipher(scheme.cipher);
  if (scheme.derivation === 'pkcs12') {
    return {
      key: pkcs12Kdf(scheme.hash, password, salt, iterations, PKCS12_KEY_ID, keyLen),
      iv: ivLen === 0 ? new Uint8Array(0) : pkcs12Kdf(scheme.hash, password, salt, iterations, PKCS12_IV_ID, ivLen),
    };
  }
  const derived = evpBytesToKey(utf8ToBytes(password ?? ''), salt, keyLen + ivLen, scheme.hash, iterations);
  return { key: derived.slice(0, keyLen), iv: derived.slice(keyLen) };
}

export function sealWithPassword(
  plain: Uint8Array, password: string | null, random: (length: number) => Uint8Array, iterations: number, scheme: string,
  derivation: KeyDerivationChoice = DEFAULT_DERIVATION,
): PasswordSealed {
  const oid = cipherIdentifier(scheme);
  if (oid === undefined) throw new DerError(`unsupported encryption scheme ${scheme}`);
  const pbe = PBE_SCHEMES[oid];
  if (pbe !== undefined) {
    const salt = random(SALT_LENGTH);
    const { key, iv } = derivedSecrets(pbe, password, salt, iterations);
    return {
      ciphertext: requiredCipher(pbe.cipher).seal(key, iv, plain),
      algorithm: der.sequence(der.oid(oid), der.sequence(der.octetString(salt), der.integer(BigInt(iterations)))),
    };
  }
  const cipher = requiredCipher(cipherNameOf(oid) ?? scheme);
  const salt = random(SALT_LENGTH);
  const iv = random(cipher.ivLen);
  const key = derivedKey(derivation, password ?? '', salt, iterations, cipher.keyLen);
  return {
    ciphertext: cipher.seal(key, iv, plain),
    algorithm: der.sequence(der.oid(OID_PBES2), der.sequence(derivationIdentifier(derivation, salt, iterations), der.sequence(der.oid(oid), der.octetString(iv)))),
  };
}

function derivedKey(derivation: KeyDerivationChoice, password: string, salt: Uint8Array, iterations: number, length: number): Uint8Array {
  if (derivation.kind === 'pbkdf2') return pbkdf2(PRF_HASHES[derivation.prf], utf8ToBytes(password), salt, iterations, length);
  return scrypt(utf8ToBytes(password), salt, derivation.cost, derivation.blockSize, derivation.parallelism, length);
}

function derivationIdentifier(derivation: KeyDerivationChoice, salt: Uint8Array, iterations: number): Uint8Array {
  if (derivation.kind === 'scrypt') {
    const { cost, blockSize, parallelism } = derivation;
    return der.sequence(der.oid(OID_SCRYPT), der.sequence(der.octetString(salt), ...[cost, blockSize, parallelism].map((value) => der.integer(BigInt(value)))));
  }
  const prf = derivation.prf === OID_HMAC_SHA1 ? [] : [der.sequence(der.oid(derivation.prf), der.null())];
  return der.sequence(der.oid(OID_PBKDF2), der.sequence(der.octetString(salt), der.integer(BigInt(iterations)), ...prf));
}

function pbes2Key(derivation: DerNode, password: string, length: number): Uint8Array {
  const [identifier, parameters] = children(derivation);
  const fields = children(parameters);
  const salt = fields[0].content;
  if (oidValue(identifier) === OID_SCRYPT) {
    const [cost, blockSize, parallelism] = fields.slice(1, 4).map((field) => Number(integerValue(field)));
    return scrypt(utf8ToBytes(password), salt, cost, blockSize, parallelism, length);
  }
  if (oidValue(identifier) !== OID_PBKDF2) throw new DerError('unsupported key derivation');
  const prf = fields.find((field) => field.tag === TAG.SEQUENCE);
  const hash = prf === undefined ? SHA1 : PRF_HASHES[oidValue(children(prf)[0])];
  if (hash === undefined) throw new DerError('unsupported PRF');
  return pbkdf2(hash, utf8ToBytes(password), salt, Number(integerValue(fields[1])), length);
}

export function openWithPassword(algorithm: DerNode, ciphertext: Uint8Array, password: string | null): Uint8Array {
  const [identifier, parameters] = children(algorithm);
  const oid = oidValue(identifier);
  const pbe = PBE_SCHEMES[oid];
  if (pbe !== undefined) {
    const [salt, iterations] = children(parameters);
    const { key, iv } = derivedSecrets(pbe, password, salt.content, Number(integerValue(iterations)));
    return requiredCipher(pbe.cipher).open(key, iv, ciphertext);
  }
  if (oid !== OID_PBES2) throw new DerError('unsupported encryption scheme');
  const [derivation, encryption] = children(parameters);
  const [cipherOid, iv] = children(encryption);
  const name = cipherNameOf(oidValue(cipherOid));
  if (name === undefined) throw new DerError('unsupported cipher');
  const cipher = requiredCipher(name);
  return cipher.open(pbes2Key(derivation, password ?? '', cipher.keyLen), iv?.content ?? new Uint8Array(0), ciphertext);
}
