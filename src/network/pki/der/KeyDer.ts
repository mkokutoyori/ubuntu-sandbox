import { hexToBytes } from '@/crypto/encoding';
import { beToBig, materialToPrivateKey, modInverse, privateKeyToMaterial, rsaFactors } from '@/crypto/rsa';
import { ed25519PrivateToMaterial, materialToEd25519Seed, materialToX25519Scalar, x25519PrivateToMaterial, type PkiPrivateKey, type PkiPublicKey } from '../PkiKeyPair';
import { der, children, parseDer, bitStringBytes, integerValue, oidValue, contextTag, DerError } from './Asn1';
import { carriedEncoding, encodedPoint, NAMED_CURVE_ENCODING, pointFormOf } from './EcEncoding';
import { ecPrivateToMaterial, materialToEcPrivate, materialToEcPublic } from '@/crypto/ecc';
import { dsaPrivateKeyOf, dsaPrivateToMaterial, materialToDsaPrivate } from '@/crypto/dsa';
import { dhPrivateKeyOf, dhPrivateToMaterial, materialToDhPrivate } from '@/crypto/dh/keys';
import { curveIdentifier, curveOfIdentifier, dhAlgorithm, dhParametersFrom, isDhIdentifier, isRsaIdentifier, pssKeyFrom, rsaKeyAlgorithm, dsaAlgorithm, dsaDomainFrom, ecAlgorithm, OID, positiveInteger, positiveValue, encodeSubjectPublicKeyInfo, decodeSubjectPublicKeyInfo, type CurveChoice } from './X509Der';

const TWO_PRIMES = 0n;
const MULTIPLE_PRIMES = 1n;

export function encodeRsaPrivateKeyPkcs1({ material }: Pick<PkiPrivateKey, 'material'>): Uint8Array {
  const key = materialToPrivateKey(material);
  const factors = key === null ? null : rsaFactors(key);
  if (key === null || factors === null) throw new DerError('not an RSA private key');
  const { p, q, further } = factors;
  const others = further.map(({ prime, exponent, coefficient }) => der.sequence(...[prime, exponent, coefficient].map(positiveInteger)));
  return der.sequence(
    der.integer(others.length === 0 ? TWO_PRIMES : MULTIPLE_PRIMES),
    ...[key.n, key.e, key.d, p, q, key.d % (p - 1n), key.d % (q - 1n), modInverse(q, p)].map(positiveInteger),
    ...(others.length === 0 ? [] : [der.sequence(...others)]),
  );
}

const RSA_PRIVATE_KEY_FIELDS = 9;

export function decodeRsaPrivateKeyPkcs1(bytes: Uint8Array): PkiPrivateKey {
  const fields = children(parseDer(bytes));
  if (fields.length < RSA_PRIVATE_KEY_FIELDS) throw new DerError('not an RSA private key');
  const [version, n, e, d, p, q] = fields.slice(0, 6).map(positiveValue);
  const others = version === MULTIPLE_PRIMES ? children(fields[RSA_PRIVATE_KEY_FIELDS]).map((entry) => positiveValue(children(entry)[0])) : [];
  return { algorithm: 'rsa', material: privateKeyToMaterial({ n, e, d, ...(others.length === 0 ? {} : { p, q, others }) }) };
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
  return { algorithm: 'ecdsa', material: ecPrivateToMaterial(choice.curve, beToBig(fields[1].content)), ...carriedEncoding(encoding) };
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
    return der.sequence(der.integer(0n), rsaKeyAlgorithm(key.pss), der.octetString(encodeRsaPrivateKeyPkcs1(key)));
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
  if (isRsaIdentifier(oid)) return { ...decodeRsaPrivateKeyPkcs1(body.content), ...pssKeyFrom(algorithm) };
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

