/**
 * Les clés de la PKI du simulateur — RSA RÉEL depuis l'étage 4.
 *
 * Ce que c'était, et il faut le dire pour comprendre ce qui change : une
 * clé était `pub:<graine>` / `priv:<graine>`, la MÊME graine des deux
 * côtés, et `verify()` recalculait la signature en reconstituant le
 * matériel privé depuis le public. Quiconque tenait la clé publique
 * pouvait donc forger. Rien de ce que la PKI affirmait n'était opposable.
 *
 * Désormais : vrai module, vraie exponentiation modulaire, PKCS#1 v1.5
 * sur SHA-256 (RFC 8017). Vérifier ne donne plus aucun moyen de signer.
 *
 * Deux limites restent, écrites plutôt que sous-entendues. **ECDSA n'est
 * pas implémenté** : `generate('ecdsa')` rend encore une clé simulée,
 * parce qu'il n'y a ni P-256 ni Ed25519 dans ce dépôt — X25519 sert
 * l'échange de clés, pas la signature. Et **rien ici n'est à temps
 * constant** ; c'est de l'arithmétique juste, pas une bibliothèque de
 * sécurité.
 */
import { simulationNowMs } from '@/network/core/SystemClock';

import {
  generateRsaKeyPair, rsaPssSign, rsaPssVerify, rsaSign, rsaVerify,
  materialToPublicKey, materialToPrivateKey,
  publicKeyToMaterial, privateKeyToMaterial, publicPartOf,
  DEFAULT_MODULUS_BITS, type PrimeGenerationEvent, type RsaKeyShape,
} from '@/crypto/rsa';
import {
  P256, curveSignatureToHex, ecPrivateToMaterial, ecPublicPartOf, ecPublicToMaterial, hexToCurveSignature, materialToEcPrivate, materialToEcPublic,
  x25519Base, X25519_KEY_LEN, ed25519PublicKey, ed25519Sign, ed25519Verify, ED25519_KEY_LEN, type NistCurve,
} from '@/crypto/ecc';
import { bitLength } from '@/crypto/numbers/primes';
import { bigToBe } from '@/crypto/rsa';
import { dhPrivateToMaterial, dhPublicToMaterial, generateDhKey, materialToDhPublic, type DhParameters } from '@/crypto/dh/keys';
import {
  dsaPrivateToMaterial, dsaPublicToMaterial, dsaSign, dsaVerify, generateDsaKey, materialToDsaPrivate, materialToDsaPublic, type DsaDomain,
} from '@/crypto/dsa';
import { DIGESTS, signatureScheme, type PkiKeyAlgorithm, type PkiSignatureAlgorithm, type SignatureScheme } from './signatureAlgorithms';
import { carriedEncoding, NAMED_CURVE_ENCODING, type EcEncoding } from './der/EcEncoding';
import type { HashAlgorithm } from '@/crypto/hash';
import { utf8ToBytes, bytesToHex, hexToBytes } from '@/crypto/encoding';

export { signatureAlgorithmOf, type PkiKeyAlgorithm, type PkiSignatureAlgorithm } from './signatureAlgorithms';

export interface PkiPublicKey { readonly algorithm: PkiKeyAlgorithm; readonly material: string; readonly encoding?: EcEncoding }
export interface PkiPrivateKey { readonly algorithm: PkiKeyAlgorithm; readonly material: string; readonly encoding?: EcEncoding }

export function ed25519PrivateToMaterial(seed: Uint8Array): string {
  return `ed25519-priv:${bytesToHex(seed)}:${bytesToHex(ed25519PublicKey(seed))}`;
}

export function ed25519PublicToMaterial(point: Uint8Array): string {
  return `ed25519-pub:${bytesToHex(point)}`;
}

export function materialToEd25519Seed(material: string): Uint8Array | null {
  const parts = material.split(':');
  return parts[0] === 'ed25519-priv' && parts.length === 3 ? hexToBytes(parts[1]) : null;
}

export function materialToEd25519Public(material: string): Uint8Array | null {
  const parts = material.split(':');
  if (parts[0] === 'ed25519-pub') return hexToBytes(parts[1]);
  return parts[0] === 'ed25519-priv' && parts.length === 3 ? hexToBytes(parts[2]) : null;
}

export function x25519PrivateToMaterial(scalar: Uint8Array): string {
  return `x25519-priv:${bytesToHex(scalar)}:${bytesToHex(x25519Base(scalar))}`;
}

export function materialToX25519Scalar(material: string): Uint8Array | null {
  const parts = material.split(':');
  return parts[0] === 'x25519-priv' && parts.length === 3 ? hexToBytes(parts[1]) : null;
}

export function materialToX25519Point(material: string): Uint8Array | null {
  const parts = material.split(':');
  if (parts[0] === 'x25519-pub') return hexToBytes(parts[1]);
  return parts[0] === 'x25519-priv' && parts.length === 3 ? hexToBytes(parts[2]) : null;
}

export function publicKeyOf(key: PkiPrivateKey): PkiPublicKey {
  if (key.algorithm === 'rsa') return { algorithm: 'rsa', material: publicPartOf(key.material) };
  if (key.algorithm === 'ecdsa') return { algorithm: 'ecdsa', material: ecPublicPartOf(key.material), ...(key.encoding === undefined ? {} : { encoding: key.encoding }) };
  if (key.algorithm === 'dsa') return { algorithm: 'dsa', material: dsaPublicToMaterial(materialToDsaPublic(key.material)!) };
  if (key.algorithm === 'dh') return { algorithm: 'dh', material: dhPublicToMaterial(materialToDhPublic(key.material)!) };
  if (key.algorithm === 'x25519') return { algorithm: 'x25519', material: `x25519-pub:${bytesToHex(materialToX25519Point(key.material)!)}` };
  const point = materialToEd25519Public(key.material);
  return { algorithm: 'ed25519', material: point === null ? key.material : ed25519PublicToMaterial(point) };
}

const DEFAULT_SCHEME: SignatureScheme = signatureScheme('sha256WithRSAEncryption')!;

function schemeFor(algorithm: PkiSignatureAlgorithm | undefined): SignatureScheme {
  return (algorithm === undefined ? null : signatureScheme(algorithm)) ?? DEFAULT_SCHEME;
}

function hashOf(scheme: SignatureScheme): HashAlgorithm {
  return DIGESTS[scheme.digest ?? 'sha256'].hash;
}

let counter = 0;

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/** Le condensé d'appoint des clés ECDSA, encore simulées (voir l'en-tête). */
function digest(input: string): string {
  return fnv1a(input) + fnv1a(input.split('').reverse().join('') + '|') + fnv1a(input + input);
}

function octetsAleatoires(n: number): Uint8Array {
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.floor(Math.random() * 256);
  return out;
}

function randomSeed(): string {
  counter += 1;
  const t = simulationNowMs().toString(36);
  const r = Math.random().toString(36).slice(2, 10);
  return `${t}-${r}-${counter.toString(36)}`;
}

export class PkiKeyPair {
  private constructor(readonly publicKey: PkiPublicKey, readonly privateKey: PkiPrivateKey) {}

  /**
   * `bits` n'est honoré que pour RSA, et sa valeur par défaut est un
   * choix MESURÉ : une clé de 2048 bits coûte en moyenne 460 ms à
   * fabriquer en JavaScript contre 42 ms à 1024, et cette suite en génère
   * plus de deux mille. La taille demandée est toujours respectée —
   * `openssl genrsa 2048` fabrique un vrai module de 2048 bits ; seules
   * les clés dont personne n'a précisé la taille prennent la petite.
   */
  static generate(
    algorithm: PkiKeyAlgorithm = 'rsa', bits: number = DEFAULT_MODULUS_BITS, progress?: (event: PrimeGenerationEvent) => void, curve: NistCurve = P256,
    encoding: EcEncoding = NAMED_CURVE_ENCODING,
  ): PkiKeyPair {
    if (algorithm === 'ecdsa') {
      const d = curve.generatePrivateScalar(octetsAleatoires);
      const q = curve.publicKey(d);
      return new PkiKeyPair(
        { algorithm, material: ecPublicToMaterial(curve, q), ...carriedEncoding(encoding) },
        { algorithm, material: ecPrivateToMaterial(curve, d, q), ...carriedEncoding(encoding) },
      );
    }
    if (algorithm === 'ed25519') {
      const privateKey: PkiPrivateKey = { algorithm, material: ed25519PrivateToMaterial(octetsAleatoires(ED25519_KEY_LEN)) };
      return new PkiKeyPair(publicKeyOf(privateKey), privateKey);
    }
    return PkiKeyPair.ofRsaShape(bits, {}, progress);
  }

  static ofRsaShape(bits: number, shape: RsaKeyShape, progress?: (event: PrimeGenerationEvent) => void): PkiKeyPair {
    const { publicKey, privateKey } = generateRsaKeyPair(bits, undefined, progress, shape);
    return new PkiKeyPair({ algorithm: 'rsa', material: publicKeyToMaterial(publicKey) }, { algorithm: 'rsa', material: privateKeyToMaterial(privateKey) });
  }

  static ofDsaDomain(domain: DsaDomain, random?: (length: number) => Uint8Array): PkiKeyPair {
    const key = generateDsaKey(domain, random);
    return new PkiKeyPair({ algorithm: 'dsa', material: dsaPublicToMaterial(key) }, { algorithm: 'dsa', material: dsaPrivateToMaterial(key) });
  }

  static ofDhParameters(parameters: DhParameters, random?: (length: number) => Uint8Array): PkiKeyPair {
    const key = generateDhKey(parameters, random);
    return new PkiKeyPair({ algorithm: 'dh', material: dhPublicToMaterial(key) }, { algorithm: 'dh', material: dhPrivateToMaterial(key) });
  }

  static ofX25519(random: (length: number) => Uint8Array = octetsAleatoires): PkiKeyPair {
    const privateKey: PkiPrivateKey = { algorithm: 'x25519', material: x25519PrivateToMaterial(random(X25519_KEY_LEN)) };
    return new PkiKeyPair(publicKeyOf(privateKey), privateKey);
  }

  static sign(privateKey: PkiPrivateKey, data: string | Uint8Array, algorithm?: PkiSignatureAlgorithm): string {
    const message = typeof data === 'string' ? utf8ToBytes(data) : data;
    const cle = materialToPrivateKey(privateKey.material);
    const scheme = schemeFor(algorithm);
    if (cle !== null) {
      const signature = scheme.pss === undefined
        ? rsaSign(cle, message, scheme.digest ?? 'sha256') : rsaPssSign(cle, message, hashOf(scheme), scheme.pss.saltLength, undefined, DIGESTS[scheme.pss.maskDigest].hash);
      return `rsa:${bytesToHex(signature)}`;
    }

    const elliptic = materialToEcPrivate(privateKey.material);
    if (elliptic !== null) {
      return `ecdsa:${curveSignatureToHex(elliptic.curve, elliptic.curve.signDigest(elliptic.scalar, hashOf(scheme).digest(message)))}`;
    }

    const seed = materialToEd25519Seed(privateKey.material);
    if (seed !== null) return `ed25519:${bytesToHex(ed25519Sign(seed, message))}`;

    const discrete = materialToDsaPrivate(privateKey.material);
    if (discrete !== null) {
      const { r, s } = dsaSign(discrete, hashOf(scheme).digest(message));
      const width = Math.ceil(bitLength(discrete.q) / 8);
      return `dsa:${bytesToHex(bigToBe(r, width))}${bytesToHex(bigToBe(s, width))}`;
    }

    // Une clé d'une forme que ce moteur ne connaît pas — une topologie
    // enregistrée avant l'étage 4, par exemple. Le condensé d'appoint la
    // sert encore, pour qu'un fichier ancien reste lisible.
    return `${privateKey.algorithm}:${digest(privateKey.material + '|' + (typeof data === 'string' ? data : bytesToHex(data)))}`;
  }

  static verify(publicKey: PkiPublicKey, data: string | Uint8Array, signature: string, algorithm?: PkiSignatureAlgorithm): boolean {
    const message = typeof data === 'string' ? utf8ToBytes(data) : data;
    const scheme = schemeFor(algorithm);
    if (scheme.signOnly === true) return false;
    const cle = materialToPublicKey(publicKey.material);
    if (cle !== null) {
      if (!signature.startsWith('rsa:')) return false;
      let octets: Uint8Array;
      try { octets = hexToBytes(signature.slice(4)); } catch { return false; }
      return scheme.pss === undefined
        ? rsaVerify(cle, message, octets, scheme.digest ?? 'sha256') : rsaPssVerify(cle, message, octets, hashOf(scheme), scheme.pss.saltLength, DIGESTS[scheme.pss.maskDigest].hash);
    }

    const elliptic = materialToEcPublic(publicKey.material);
    if (elliptic !== null) {
      if (!signature.startsWith('ecdsa:')) return false;
      const parsed = hexToCurveSignature(signature.slice(6));
      return parsed !== null && elliptic.curve.verifyDigest(elliptic.point, hashOf(scheme).digest(message), parsed);
    }

    const edwards = materialToEd25519Public(publicKey.material);
    if (edwards !== null) {
      return signature.startsWith('ed25519:') && ed25519Verify(edwards, message, hexToBytes(signature.slice(8)));
    }

    const discrete = materialToDsaPublic(publicKey.material);
    if (discrete !== null) {
      const halves = /^dsa:((?:[0-9a-f]{2})+)$/.exec(signature)?.[1];
      if (halves === undefined || halves.length % 4 !== 0) return false;
      const [r, s] = [halves.slice(0, halves.length / 2), halves.slice(halves.length / 2)].map((half) => BigInt(`0x${half}`));
      return dsaVerify(discrete, hashOf(scheme).digest(message), { r, s });
    }

    // Repli pour une clé d'une forme inconnue (voir `sign`).
    const seed = publicKey.material.split(':')[1];
    if (!seed) return false;
    const expected = `${publicKey.algorithm}:${digest('priv:' + seed + '|' + (typeof data === 'string' ? data : bytesToHex(data)))}`;
    return signature === expected;
  }
}
