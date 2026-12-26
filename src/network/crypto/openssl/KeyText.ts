import { materialToDhPrivate, materialToDhPublic, type DhParameters } from '@/crypto/dh/keys';
import { namedGroupOf } from '@/crypto/dh/modp';
import { materialToDsaPrivate, materialToDsaPublic, type DsaDomain, type DsaGenerationProof } from '@/crypto/dsa';
import { materialToEcPrivate, materialToEcPublic, type EcPublic } from '@/crypto/ecc';
import { hexToBytes } from '@/crypto/encoding';
import { bitLength } from '@/crypto/numbers/primes';
import { materialToPrivateKey, materialToPublicKey, modInverse, rsaFactors } from '@/crypto/rsa';
import { encodedPoint, NAMED_CURVE_ENCODING } from '@/network/pki/der/EcEncoding';
import {
  materialToEd25519Public, materialToEd25519Seed, materialToX25519Point, materialToX25519Scalar, type PkiPrivateKey, type PkiPublicKey,
} from '@/network/pki/PkiKeyPair';
import { curveOfEngine, curveTrailer } from './OpenSslCurves';
import { bytesSection, labeledBignumLines } from './OpenSslText';

export function fieldParametersLines({ prime, generator, subprime }: DhParameters, proof?: DsaGenerationProof): string[] {
  const group = namedGroupOf(prime, generator);
  if (group !== undefined) return [`GROUP: ${group}`];
  return [
    ...labeledBignumLines('P:   ', prime), ...(subprime === undefined ? [] : labeledBignumLines('Q:   ', subprime)), ...labeledBignumLines('G:   ', generator),
    ...(proof === undefined ? [] : proofLines(proof)),
  ];
}

function proofLines({ seed, counter, h, index }: DsaGenerationProof): string[] {
  return [...bytesSection('SEED:', seed), ...(index === null ? [] : [`gindex: ${index}`]), `pcounter: ${counter}`, ...(h === null ? [] : [`h: ${h}`])];
}

const domainLines = ({ p, q, g }: DsaDomain, proof?: DsaGenerationProof): string[] => fieldParametersLines({ prime: p, subprime: q, generator: g }, proof);

export function dsaParametersText(domain: DsaDomain, proof?: DsaGenerationProof): string[] {
  return [`DSA-Parameters: (${bitLength(domain.p)} bit)`, ...domainLines(domain, proof)];
}

function ellipticLines(elliptic: EcPublic, { encoding = NAMED_CURVE_ENCODING }: PkiPublicKey): string[] {
  return [...bytesSection('pub:', encodedPoint(elliptic, encoding.pointForm)), ...curveTrailer(curveOfEngine(elliptic.curve), encoding)];
}

export function publicKeyText(key: PkiPublicKey): string[] {
  const rsa = materialToPublicKey(key.material);
  if (rsa !== null) {
    return [`Public-Key: (${bitLength(rsa.n)} bit)`, ...labeledBignumLines('Modulus:', rsa.n), ...labeledBignumLines('Exponent:', rsa.e)];
  }
  const edwards = materialToEd25519Public(key.material);
  if (edwards !== null) return ['ED25519 Public-Key:', ...bytesSection('pub:', edwards)];
  const montgomery = materialToX25519Point(key.material);
  if (montgomery !== null) return ['X25519 Public-Key:', ...bytesSection('pub:', montgomery)];
  const exchange = materialToDhPublic(key.material);
  if (exchange !== null) {
    return [`DH Public-Key: (${bitLength(exchange.prime)} bit)`, ...labeledBignumLines('public-key:', exchange.y), ...fieldParametersLines(exchange)];
  }
  const discrete = materialToDsaPublic(key.material);
  if (discrete !== null) return [`Public-Key: (${bitLength(discrete.p)} bit)`, ...labeledBignumLines('pub: ', discrete.y), ...domainLines(discrete)];
  const elliptic = materialToEcPublic(key.material);
  if (elliptic === null) return [];
  return [`Public-Key: (${elliptic.curve.orderBits} bit)`, ...ellipticLines(elliptic, key)];
}

export function privateKeyText(key: PkiPrivateKey): string[] {
  const rsa = materialToPrivateKey(key.material);
  const factors = rsa === null ? null : rsaFactors(rsa);
  if (rsa !== null && factors !== null) {
    const { p, q, further } = factors;
    return [
      `Private-Key: (${bitLength(rsa.n)} bit, ${further.length + 2} primes)`,
      ...labeledBignumLines('modulus:', rsa.n), ...labeledBignumLines('publicExponent:', rsa.e),
      ...labeledBignumLines('privateExponent:', rsa.d), ...labeledBignumLines('prime1:', p), ...labeledBignumLines('prime2:', q),
      ...labeledBignumLines('exponent1:', rsa.d % (p - 1n)), ...labeledBignumLines('exponent2:', rsa.d % (q - 1n)),
      ...labeledBignumLines('coefficient:', modInverse(q, p)),
      ...further.flatMap(({ prime, exponent, coefficient }, index) => [
        ...labeledBignumLines(`prime${index + 3}:`, prime), ...labeledBignumLines(`exponent${index + 3}:`, exponent), ...labeledBignumLines(`coefficient${index + 3}:`, coefficient),
      ]),
    ];
  }
  const seed = materialToEd25519Seed(key.material);
  const edwards = materialToEd25519Public(key.material);
  if (seed !== null && edwards !== null) return ['ED25519 Private-Key:', ...bytesSection('priv:', seed), ...bytesSection('pub:', edwards)];
  const [scalar, montgomery] = [materialToX25519Scalar(key.material), materialToX25519Point(key.material)];
  if (scalar !== null && montgomery !== null) return ['X25519 Private-Key:', ...bytesSection('priv:', scalar), ...bytesSection('pub:', montgomery)];
  const exchange = materialToDhPrivate(key.material);
  if (exchange !== null) {
    return [
      `DH Private-Key: (${bitLength(exchange.prime)} bit)`, ...labeledBignumLines('private-key:', exchange.x), ...labeledBignumLines('public-key:', exchange.y),
      ...fieldParametersLines(exchange),
    ];
  }
  const discrete = materialToDsaPrivate(key.material);
  if (discrete !== null) {
    return [
      `Private-Key: (${bitLength(discrete.p)} bit)`, ...labeledBignumLines('priv:', discrete.x), ...labeledBignumLines('pub: ', discrete.y), ...domainLines(discrete),
    ];
  }
  const elliptic = materialToEcPrivate(key.material);
  if (elliptic === null) return [];
  return [
    `Private-Key: (${elliptic.curve.orderBits} bit)`, ...bytesSection('priv:', hexToBytes(key.material.split(':')[1])),
    ...ellipticLines(elliptic, key),
  ];
}


const ALGORITHM_NAMES: Readonly<Record<PkiPublicKey['algorithm'], string>> = {
  rsa: 'rsaEncryption', ecdsa: 'id-ecPublicKey', ed25519: 'ED25519', dsa: 'dsaEncryption',
  dh: 'dhKeyAgreement', x25519: 'X25519',
};

export const publicKeyAlgorithmName = ({ algorithm }: PkiPublicKey): string => ALGORITHM_NAMES[algorithm];

export function publicKeyBits(key: PkiPublicKey): number {
  const modulus = materialToPublicKey(key.material)?.n ?? materialToDsaPublic(key.material)?.p ?? materialToDhPublic(key.material)?.prime;
  return modulus === undefined ? materialToEcPublic(key.material)?.curve.orderBits ?? 256 : bitLength(modulus);
}

export function publicKeyTextLines(key: PkiPublicKey): string[] {
  return [
    '        Subject Public Key Info:', `            Public Key Algorithm: ${publicKeyAlgorithmName(key)}`, ...publicKeyText(key).map((row) => `                ${row}`),
  ];
}
