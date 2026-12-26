import { hexToBytes } from '@/crypto/encoding';
import { modInverse, modPow } from '@/crypto/rsa/rsa';
import { ed25519PrivateToMaterial, materialToEd25519Seed, materialToX25519Scalar, x25519PrivateToMaterial, type PkiPrivateKey, type PkiPublicKey } from '../PkiKeyPair';
import { der, children, parseDer, bitStringBytes, integerMagnitude, integerValue, oidValue, unsignedIntegerBytes, contextTag, DerError } from './Asn1';
import { carriedEncoding, encodedPoint, NAMED_CURVE_ENCODING, pointFormOf } from './EcEncoding';
import { ecPrivateToMaterial, materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { dsaPrivateKeyOf, dsaPrivateToMaterial, materialToDsaPrivate } from '@/crypto/dsa';
import { dhPrivateKeyOf, dhPrivateToMaterial, materialToDhPrivate } from '@/crypto/dh/keys';
import { curveIdentifier, curveOfIdentifier, dhAlgorithm, dhParametersFrom, isDhIdentifier, dsaAlgorithm, dsaDomainFrom, ecAlgorithm, OID, positiveInteger, positiveValue, encodeSubjectPublicKeyInfo, decodeSubjectPublicKeyInfo, type CurveChoice } from './X509Der';

function bytesToBig(bytes: Uint8Array): bigint {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  return value;
}

function bigToBytes(value: bigint): Uint8Array {
  if (value === 0n) return Uint8Array.of(0);
  return hexToBytes(value.toString(16).padStart(Math.ceil(value.toString(16).length / 2) * 2, '0'));
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a;
  let y = b;
  while (y !== 0n) { [x, y] = [y, x % y]; }
  return x;
}

export function recoverRsaPrimes(n: bigint, e: bigint, d: bigint): { p: bigint; q: bigint } {
  const k = e * d - 1n;
  let t = k;
  let s = 0;
  while ((t & 1n) === 0n) { t >>= 1n; s++; }
  for (let g = 2n; g < 200n; g++) {
    let y = modPow(g, t, n);
    if (y === 1n || y === n - 1n) continue;
    for (let i = 1; i <= s; i++) {
      const z = (y * y) % n;
      if (z === 1n) {
        const p = gcd(y - 1n, n);
        if (p !== 1n && p !== n) return { p: p > n / p ? p : n / p, q: p > n / p ? n / p : p };
        break;
      }
      if (z === n - 1n) break;
      y = z;
    }
  }
  throw new DerError('cannot recover the RSA primes from n, e and d');
}

function rsaParts(material: string): { n: bigint; e: bigint; d: bigint } {
  const parts = material.split(':');
  if (parts[0] !== 'rsa-priv' || parts.length < 4) throw new DerError('not an RSA private key');
  return { n: bytesToBig(hexToBytes(parts[1])), e: BigInt(`0x${parts[2]}`), d: bytesToBig(hexToBytes(parts[3])) };
}

function integerOf(value: bigint): Uint8Array {
  return unsignedIntegerBytes(bigToBytes(value));
}

export function encodeRsaPrivateKeyPkcs1({ material }: Pick<PkiPrivateKey, 'material'>): Uint8Array {
  const { n, e, d } = rsaParts(material);
  const { p, q } = recoverRsaPrimes(n, e, d);
  return der.sequence(
    der.integer(0n), integerOf(n), integerOf(e), integerOf(d), integerOf(p), integerOf(q),
    integerOf(d % (p - 1n)), integerOf(d % (q - 1n)), integerOf(modInverse(q, p)),
  );
}

const RSA_PRIVATE_KEY_FIELDS = 9;

export function decodeRsaPrivateKeyPkcs1(bytes: Uint8Array): PkiPrivateKey {
  const fields = children(parseDer(bytes));
  if (fields.length < RSA_PRIVATE_KEY_FIELDS) throw new DerError('not an RSA private key');
  const n = bytesToBig(integerMagnitude(fields[1]));
  const e = integerValue(fields[2]);
  const d = bytesToBig(integerMagnitude(fields[3]));
  const width = Math.ceil(n.toString(16).length / 2);
  const pad = (value: bigint): string => value.toString(16).padStart(width * 2, '0');
  return { algorithm: 'rsa', material: `rsa-priv:${pad(n)}:${e.toString(16)}:${pad(d)}` };
}

function ecPrivateKey({ material, encoding = NAMED_CURVE_ENCODING }: PkiPrivateKey, withParameters: boolean): Uint8Array {
  const elliptic = materialToEcPrivate(material);
  if (elliptic === null) throw new DerError('not an EC private key');
  return der.sequence(
    der.integer(1n), der.octetString(hexToBytes(material.split(':')[1])),
    ...(withParameters ? [der.explicit(0, curveIdentifier(elliptic.curve, encoding))] : []),
    ...(encoding.withPublicKey ? [der.explicit(1, der.bitString(encodedPoint(elliptic, encoding.pointForm)))] : []),
  );
}

export const encodeEcPrivateKeySec1 = (key: PkiPrivateKey): Uint8Array => ecPrivateKey(key, true);

export function decodeEcPrivateKeySec1(bytes: Uint8Array, known?: CurveChoice): PkiPrivateKey {
  const fields = children(parseDer(bytes));
  const parameters = fields.find((field) => field.tag === contextTag(0, true));
  const point = fields.find((field) => field.tag === contextTag(1, true));
  const choice = parameters === undefined ? known : curveOfIdentifier(children(parameters)[0]);
  if (choice === undefined) throw new DerError('EC private key without its curve');
  const encoding = {
    ...choice.encoding, withPublicKey: point !== undefined,
    pointForm: point === undefined ? choice.encoding.pointForm : pointFormOf(bitStringBytes(children(point)[0]).bytes),
  };
  return { algorithm: 'ecdsa', material: ecPrivateToMaterial(choice.curve, bytesToBig(fields[1].content)), ...carriedEncoding(encoding) };
}

export function encodeDsaPrivateKey({ material }: PkiPrivateKey): Uint8Array {
  const key = materialToDsaPrivate(material);
  if (key === null) throw new DerError('not a DSA private key');
  return der.sequence(der.integer(0n), ...[key.p, key.q, key.g, key.y, key.x].map(positiveInteger));
}

export function decodeDsaPrivateKey(bytes: Uint8Array): PkiPrivateKey {
  const [version, ...fields] = children(parseDer(bytes));
  if (integerValue(version) !== 0n || fields.length !== 5) throw new DerError('not a DSA private key');
  const [p, q, g, y, x] = fields.map(positiveValue);
  return { algorithm: 'dsa', material: dsaPrivateToMaterial({ p, q, g, y, x }) };
}

export function encodePrivateKeyPkcs8(key: PkiPrivateKey): Uint8Array {
  if (key.algorithm === 'rsa') {
    return der.sequence(der.integer(0n), der.sequence(der.oid(OID.rsaEncryption), der.null()), der.octetString(encodeRsaPrivateKeyPkcs1(key)));
  }
  const discrete = materialToDsaPrivate(key.material);
  if (discrete !== null) return der.sequence(der.integer(0n), dsaAlgorithm(discrete), der.octetString(positiveInteger(discrete.x)));
  const exchange = materialToDhPrivate(key.material);
  if (exchange !== null) return der.sequence(der.integer(0n), dhAlgorithm(exchange), der.octetString(positiveInteger(exchange.x)));
  const scalar = materialToX25519Scalar(key.material);
  if (scalar !== null) return der.sequence(der.integer(0n), der.sequence(der.oid(OID.x25519)), der.octetString(der.octetString(scalar)));
  const seed = materialToEd25519Seed(key.material);
  if (seed !== null) return der.sequence(der.integer(0n), der.sequence(der.oid(OID.ed25519)), der.octetString(der.octetString(seed)));
  return der.sequence(der.integer(0n), ecAlgorithm(materialToEcPublic(key.material)!.curve, key.encoding), der.octetString(ecPrivateKey(key, false)));
}

export function decodePrivateKeyPkcs8(bytes: Uint8Array): PkiPrivateKey {
  const [, algorithm, body] = children(parseDer(bytes));
  const oid = oidValue(children(algorithm)[0]);
  if (oid === OID.rsaEncryption) return decodeRsaPrivateKeyPkcs1(body.content);
  if (oid === OID.ecPublicKey) return decodeEcPrivateKeySec1(body.content, curveOfIdentifier(children(algorithm)[1]));
  if (oid === OID.ed25519) return { algorithm: 'ed25519', material: ed25519PrivateToMaterial(parseDer(body.content).content) };
  if (oid === OID.dsa) {
    const key = dsaPrivateKeyOf(dsaDomainFrom(children(algorithm)[1]), positiveValue(parseDer(body.content)));
    return { algorithm: 'dsa', material: dsaPrivateToMaterial(key) };
  }
  if (isDhIdentifier(oid)) {
    const key = dhPrivateKeyOf(dhParametersFrom(children(algorithm)[1], oid === OID.dhPublicNumber), positiveValue(parseDer(body.content)));
    return { algorithm: 'dh', material: dhPrivateToMaterial(key) };
  }
  if (oid === OID.x25519) return { algorithm: 'x25519', material: x25519PrivateToMaterial(parseDer(body.content).content) };
  throw new DerError(`unsupported key algorithm ${oid}`);
}

export function encodePublicKeySpki(key: PkiPublicKey): Uint8Array {
  return encodeSubjectPublicKeyInfo(key);
}

export function decodePublicKeySpki(bytes: Uint8Array): PkiPublicKey {
  return decodeSubjectPublicKeyInfo(parseDer(bytes));
}

