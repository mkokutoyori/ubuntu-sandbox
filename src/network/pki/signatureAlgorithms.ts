import {
  MD4, MD5, RIPEMD160, SHA1, SHA224, SHA256, SHA384, SHA512, SHA512_224, SHA512_256, SHA3_224, SHA3_256, SHA3_384, SHA3_512, type HashAlgorithm,
} from '@/crypto/hash';
import type { RsaDigestName } from '@/crypto/rsa';

export type SignatureDigest = Exclude<RsaDigestName, 'md5sha1'>;
export type PkiKeyAlgorithm = 'rsa' | 'ecdsa' | 'ed25519' | 'ed448' | 'dsa' | 'dh' | 'x25519' | 'x448';
export type PkiSignatureAlgorithm = string;

export interface SignatureScheme {
  readonly name: PkiSignatureAlgorithm;
  readonly shortName: string;
  readonly key: PkiKeyAlgorithm;
  readonly oid: string;
  readonly digest: SignatureDigest | null;
  readonly signOnly?: boolean;
  readonly pss?: { readonly saltLength: number; readonly maskDigest: SignatureDigest };
}

export const DIGESTS: Readonly<Record<SignatureDigest, { readonly oid: string; readonly hash: HashAlgorithm }>> = {
  md4: { oid: '1.2.840.113549.2.4', hash: MD4 }, ripemd160: { oid: '1.3.36.3.2.1', hash: RIPEMD160 }, md5: { oid: '1.2.840.113549.2.5', hash: MD5 }, sha1: { oid: '1.3.14.3.2.26', hash: SHA1 }, sha224: { oid: '2.16.840.1.101.3.4.2.4', hash: SHA224 },
  sha256: { oid: '2.16.840.1.101.3.4.2.1', hash: SHA256 }, sha384: { oid: '2.16.840.1.101.3.4.2.2', hash: SHA384 },
  sha512: { oid: '2.16.840.1.101.3.4.2.3', hash: SHA512 }, 'sha512-224': { oid: '2.16.840.1.101.3.4.2.5', hash: SHA512_224 },
  'sha512-256': { oid: '2.16.840.1.101.3.4.2.6', hash: SHA512_256 }, 'sha3-224': { oid: '2.16.840.1.101.3.4.2.7', hash: SHA3_224 },
  'sha3-256': { oid: '2.16.840.1.101.3.4.2.8', hash: SHA3_256 }, 'sha3-384': { oid: '2.16.840.1.101.3.4.2.9', hash: SHA3_384 },
  'sha3-512': { oid: '2.16.840.1.101.3.4.2.10', hash: SHA3_512 },
};

const rsa = (name: string, shortName: string, arc: string, digest: SignatureDigest): SignatureScheme => ({ name, shortName, key: 'rsa', oid: arc, digest });
const ecdsa = (name: string, arc: string, digest: SignatureDigest): SignatureScheme => ({ name, shortName: name, key: 'ecdsa', oid: arc, digest });

const dsa = (name: string, shortName: string, arc: string, digest: SignatureDigest): SignatureScheme => ({ name, shortName, key: 'dsa', oid: arc, digest });

const PKCS1 = '1.2.840.113549.1.1';
const NIST_SIGNATURES = '2.16.840.1.101.3.4.3';
export const OID_RSASSA_PSS = `${PKCS1}.10`;
export const OID_MGF1 = `${PKCS1}.8`;

const SCHEMES: readonly SignatureScheme[] = [
  rsa('sha256WithRSAEncryption', 'RSA-SHA256', `${PKCS1}.11`, 'sha256'), rsa('md5WithRSAEncryption', 'RSA-MD5', `${PKCS1}.4`, 'md5'),
  rsa('md4WithRSAEncryption', 'RSA-MD4', `${PKCS1}.3`, 'md4'), rsa('ripemd160WithRSA', 'RSA-RIPEMD160', '1.3.36.3.3.1.2', 'ripemd160'),
  rsa('sha1WithRSAEncryption', 'RSA-SHA1', `${PKCS1}.5`, 'sha1'), rsa('sha224WithRSAEncryption', 'RSA-SHA224', `${PKCS1}.14`, 'sha224'),
  rsa('sha384WithRSAEncryption', 'RSA-SHA384', `${PKCS1}.12`, 'sha384'), rsa('sha512WithRSAEncryption', 'RSA-SHA512', `${PKCS1}.13`, 'sha512'),
  rsa('sha512-224WithRSAEncryption', 'RSA-SHA512/224', `${PKCS1}.15`, 'sha512-224'), rsa('sha512-256WithRSAEncryption', 'RSA-SHA512/256', `${PKCS1}.16`, 'sha512-256'),
  rsa('RSA-SHA3-224', 'id-rsassa-pkcs1-v1_5-with-sha3-224', `${NIST_SIGNATURES}.13`, 'sha3-224'),
  rsa('RSA-SHA3-256', 'id-rsassa-pkcs1-v1_5-with-sha3-256', `${NIST_SIGNATURES}.14`, 'sha3-256'),
  rsa('RSA-SHA3-384', 'id-rsassa-pkcs1-v1_5-with-sha3-384', `${NIST_SIGNATURES}.15`, 'sha3-384'),
  rsa('RSA-SHA3-512', 'id-rsassa-pkcs1-v1_5-with-sha3-512', `${NIST_SIGNATURES}.16`, 'sha3-512'),
  ecdsa('ecdsa-with-SHA256', '1.2.840.10045.4.3.2', 'sha256'), ecdsa('ecdsa-with-SHA1', '1.2.840.10045.4.1', 'sha1'),
  ecdsa('ecdsa-with-SHA224', '1.2.840.10045.4.3.1', 'sha224'), ecdsa('ecdsa-with-SHA384', '1.2.840.10045.4.3.3', 'sha384'),
  ecdsa('ecdsa-with-SHA512', '1.2.840.10045.4.3.4', 'sha512'),
  { name: 'ecdsa_with_SHA3-224', shortName: 'id-ecdsa-with-sha3-224', key: 'ecdsa', oid: `${NIST_SIGNATURES}.9`, digest: 'sha3-224', signOnly: true },
  { name: 'ecdsa_with_SHA3-256', shortName: 'id-ecdsa-with-sha3-256', key: 'ecdsa', oid: `${NIST_SIGNATURES}.10`, digest: 'sha3-256', signOnly: true },
  { name: 'ecdsa_with_SHA3-384', shortName: 'id-ecdsa-with-sha3-384', key: 'ecdsa', oid: `${NIST_SIGNATURES}.11`, digest: 'sha3-384', signOnly: true },
  { name: 'ecdsa_with_SHA3-512', shortName: 'id-ecdsa-with-sha3-512', key: 'ecdsa', oid: `${NIST_SIGNATURES}.12`, digest: 'sha3-512', signOnly: true },
  dsa('dsa_with_SHA256', 'dsa_with_SHA256', `${NIST_SIGNATURES}.2`, 'sha256'), dsa('dsa_with_SHA224', 'dsa_with_SHA224', `${NIST_SIGNATURES}.1`, 'sha224'),
  dsa('dsaWithSHA1', 'DSA-SHA1', '1.2.840.10040.4.3', 'sha1'), dsa('dsa_with_SHA384', 'id-dsa-with-sha384', `${NIST_SIGNATURES}.3`, 'sha384'),
  dsa('dsa_with_SHA512', 'id-dsa-with-sha512', `${NIST_SIGNATURES}.4`, 'sha512'), dsa('dsa_with_SHA3-224', 'id-dsa-with-sha3-224', `${NIST_SIGNATURES}.5`, 'sha3-224'),
  dsa('dsa_with_SHA3-256', 'id-dsa-with-sha3-256', `${NIST_SIGNATURES}.6`, 'sha3-256'), dsa('dsa_with_SHA3-384', 'id-dsa-with-sha3-384', `${NIST_SIGNATURES}.7`, 'sha3-384'),
  dsa('dsa_with_SHA3-512', 'id-dsa-with-sha3-512', `${NIST_SIGNATURES}.8`, 'sha3-512'),
  { name: 'ED25519', shortName: 'ED25519', key: 'ed25519', oid: '1.3.101.112', digest: null },
  { name: 'ED448', shortName: 'ED448', key: 'ed448', oid: '1.3.101.113', digest: null },
];

const BY_NAME: ReadonlyMap<string, SignatureScheme> = new Map(SCHEMES.map((scheme) => [scheme.name, scheme]));
const BY_OID: ReadonlyMap<string, SignatureScheme> = new Map(SCHEMES.map((scheme) => [scheme.oid, scheme]));

export interface PssRestrictions { readonly digest: SignatureDigest; readonly maskDigest: SignatureDigest; readonly saltLength: number }

export interface PssKey { readonly restrictions: PssRestrictions | null }

export const DEFAULT_PSS_RESTRICTIONS: PssRestrictions = { digest: 'sha1', maskDigest: 'sha1', saltLength: 20 };

export function pssKeyAllows({ restrictions }: PssKey, scheme: Pick<SignatureScheme, 'digest' | 'pss'>): boolean {
  if (scheme.pss === undefined) return false;
  return restrictions === null
    || (scheme.digest === restrictions.digest && scheme.pss.maskDigest === restrictions.maskDigest && scheme.pss.saltLength >= restrictions.saltLength);
}

const PSS_NAME = /^rsassaPss\(([a-z0-9-]+),(\d+)(?:,([a-z0-9-]+))?\)$/;

export function pssAlgorithmName(digest: SignatureDigest, saltLength: number, maskDigest: SignatureDigest = digest): PkiSignatureAlgorithm {
  return `rsassaPss(${digest},${saltLength}${maskDigest === digest ? '' : `,${maskDigest}`})`;
}

export function signatureScheme(name: PkiSignatureAlgorithm): SignatureScheme | null {
  const pss = PSS_NAME.exec(name);
  if (pss === null) return BY_NAME.get(name) ?? null;
  const digest = pss[1] as SignatureDigest;
  const maskDigest = (pss[3] as SignatureDigest | undefined) ?? digest;
  return { name, shortName: 'RSASSA-PSS', key: 'rsa', oid: OID_RSASSA_PSS, digest, pss: { saltLength: Number(pss[2]), maskDigest } };
}

export function signatureSchemeOfOid(oid: string): SignatureScheme | null {
  return BY_OID.get(oid) ?? null;
}

const DEFAULT_ALGORITHMS: Readonly<Partial<Record<PkiKeyAlgorithm, PkiSignatureAlgorithm>>> = {
  rsa: 'sha256WithRSAEncryption', ecdsa: 'ecdsa-with-SHA256', ed25519: 'ED25519', ed448: 'ED448', dsa: 'dsa_with_SHA256',
};

export const canSign = (key: PkiKeyAlgorithm): boolean => DEFAULT_ALGORITHMS[key] !== undefined;

export function signatureAlgorithmOf(key: PkiKeyAlgorithm, digest: SignatureDigest | null = null): PkiSignatureAlgorithm {
  const byDefault = DEFAULT_ALGORITHMS[key];
  if (byDefault === undefined) throw new Error(`a ${key} key does not sign`);
  if (digest === null || key === 'ed25519' || key === 'ed448') return byDefault;
  return SCHEMES.find((scheme) => scheme.key === key && scheme.digest === digest)?.name ?? byDefault;
}

export function signatureAlgorithmExists(key: PkiKeyAlgorithm, digest: SignatureDigest): boolean {
  return SCHEMES.some((scheme) => scheme.key === key && scheme.digest === digest);
}

export function digestOfSignature(name: PkiSignatureAlgorithm): SignatureDigest | null {
  return signatureScheme(name)?.digest ?? null;
}

export function digestByOid(oid: string): SignatureDigest | null {
  return (Object.keys(DIGESTS) as SignatureDigest[]).find((name) => DIGESTS[name].oid === oid) ?? null;
}
