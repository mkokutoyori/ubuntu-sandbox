/**
 * docs/PRD-OpenSSL.md §7 — le verrou : un certificat qui sait devenir un
 * FICHIER.
 *
 * Tout `src/network/pki/` manipulait des objets TypeScript et rien ne
 * savait les écrire ni les relire. C'est ce qui bloquait `openssl req`
 * (rien à écrire), `openssl x509 -in` (rien à lire),
 * `ssl_certificate` de nginx (rien à charger) et toute PKI de labo.
 *
 * L'armure est RÉELLE — étiquettes de la RFC 7468, base64 en colonnes
 * de 64 — parce que c'est elle que l'apprenant voit, que `cat` affiche
 * et sur laquelle porte l'exercice. La charge est le JSON canonique de
 * l'objet, PAS du DER : la signature étant simulée (même convention que
 * le reste de ce répertoire, « simulated crypto, real protocol shape »),
 * un DER exact ne serait de toute façon pas vérifiable par un vrai
 * openssl. Mieux vaut une charge honnêtement non-DER qu'un DER qui
 * prétendrait à une interopérabilité qu'il n'a pas.
 */

import {
  bytesToBase64, base64ToBytes, utf8ToBytes, bytesToUtf8, bytesToHex, hexToBytes, bytesToFileText, fileTextToBytes,
} from '@/crypto/encoding';
import { cipherNamed } from '@/crypto/cipher/namedCiphers';
import { evpBytesToKey } from '@/crypto/kdf';
import type { X509Certificate, X509CertificateFields } from './X509Certificate';
import { parseDer } from './der/Asn1';
import { encodeCrl, decodeCrl } from './der/CrlDer';
import { encodeCertificateRequest, decodeCertificateRequest } from './der/CsrDer';
import type { DsaDomain } from '@/crypto/dsa';
import type { DhParameters } from '@/crypto/dh/keys';
import { materialToPublicKey, publicKeyToMaterial } from '@/crypto/rsa';
import { encodeCertificate, decodeCertificate, decodeRsaPublicKey, encodeRsaPublicKey, dhParametersFrom, dsaDomainFrom, encodeDhParameters, encodeDsaDomain } from './der/X509Der';
import { encryptPrivateKeyPkcs8, decryptPrivateKeyPkcs8, type KeyEncryptionCipher } from './der/EncryptedKeyDer';
import {
  encodePrivateKeyPkcs8, decodePrivateKeyPkcs8, encodeDsaPrivateKey, encodeRsaPrivateKeyPkcs1, decodeDsaPrivateKey, decodeRsaPrivateKeyPkcs1,
  encodeEcPrivateKeySec1, decodeEcPrivateKeySec1, encodePublicKeySpki, decodePublicKeySpki,
} from './der/KeyDer';
import { decodeTrustedCertificate, encodeTrustedCertificate } from './CertificateTrust';
import type { PkiPrivateKey, PkiPublicKey, PkiSignatureAlgorithm } from './PkiKeyPair';
import { CertificateRevocationList, type CrlFields } from './CertificateRevocationList';

export type PemLabel =
  | 'CERTIFICATE'
  | 'TRUSTED CERTIFICATE'
  | 'X509 CERTIFICATE'
  | 'PRIVATE KEY'
  | 'RSA PRIVATE KEY'
  | 'EC PRIVATE KEY'
  | 'DSA PRIVATE KEY'
  | 'DSA PARAMETERS'
  | 'X9.42 DH PARAMETERS'
  | 'ENCRYPTED PRIVATE KEY'
  | 'PUBLIC KEY'
  | 'RSA PUBLIC KEY'
  | 'RSA-PSS PUBLIC KEY'
  | 'RSA-PSS PRIVATE KEY'
  | 'EC PARAMETERS'
  | 'CERTIFICATE REQUEST'
  | 'NEW CERTIFICATE REQUEST'
  | 'X509 CRL'
  | 'OCSP REQUEST'
  | 'OCSP RESPONSE'
  | 'DH PARAMETERS'
  | 'PKCS7'
  | 'CMS';

const LINE_WIDTH = 64;

/** Une demande de signature, telle que `openssl req -new` la produit. */
export interface CertificateRequest {
  readonly subject: string;
  readonly publicKey: PkiPublicKey;
  readonly signatureAlgorithm: PkiSignatureAlgorithm;
  readonly signature: string;
  readonly extensions?: X509CertificateFields['extensions'];
  readonly attributes?: readonly RequestAttribute[];
}

export interface RequestAttribute {
  readonly type: string;
  readonly value: string;
}

function armour(label: PemLabel, payload: unknown): string {
  const b64 = bytesToBase64(utf8ToBytes(JSON.stringify(payload)));
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += LINE_WIDTH) lines.push(b64.slice(i, i + LINE_WIDTH));
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

/**
 * Le corps d'un bloc, ou `null`. Trois échecs distincts et reconnus
 * comme tels (§7.3) : pas d'armure, une fin qui ne correspond pas au
 * début, un base64 ou un JSON corrompu. Aucun ne lève : c'est ce qui
 * permet à `openssl x509 -in` de rendre le message d'openssl plutôt que
 * de faire tomber le shell.
 */
function unarmour(pem: string, label: PemLabel): unknown | null {
  const begin = `-----BEGIN ${label}-----`;
  const end = `-----END ${label}-----`;
  const from = pem.indexOf(begin);
  if (from === -1) return null;
  const to = pem.indexOf(end, from);
  if (to === -1) return null;
  const body = pem.slice(from + begin.length, to).replace(/\s+/g, '');
  if (body.length === 0) return null;
  try {
    return JSON.parse(bytesToUtf8(base64ToBytes(body)));
  } catch {
    return null;
  }
}

// ─── Certificats ────────────────────────────────────────────────────

function armourBytes(label: PemLabel, bytes: Uint8Array): string {
  const b64 = bytesToBase64(bytes);
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += LINE_WIDTH) lines.push(b64.slice(i, i + LINE_WIDTH));
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function unarmourBytes(pem: string, label: PemLabel): Uint8Array | null {
  const begin = `-----BEGIN ${label}-----`;
  const end = `-----END ${label}-----`;
  const from = pem.indexOf(begin);
  if (from === -1) return null;
  const to = pem.indexOf(end, from);
  if (to === -1) return null;
  const body = pem.slice(from + begin.length, to).replace(/\s+/g, '');
  if (body.length === 0) return null;
  try { return base64ToBytes(body); } catch { return null; }
}

export function derFromPem(pem: string): string | null {
  const begin = pem.indexOf('-----BEGIN ');
  if (begin === -1) return null;
  const labelEnd = pem.indexOf('-----', begin + 11);
  if (labelEnd === -1) return null;
  const bytes = unarmourBytes(pem, pem.slice(begin + 11, labelEnd) as PemLabel);
  return bytes === null ? null : bytesToFileText(bytes);
}

export function isDerText(text: string): boolean {
  return text.length > 0 && !text.includes('-----BEGIN ') && text.charCodeAt(0) === 0x30;
}

export function armourDer(text: string, label: PemLabel): string {
  return armourBytes(label, fileTextToBytes(text));
}

export function certToPem(cert: X509Certificate): string {
  return armourBytes('CERTIFICATE', encodeCertificate(cert));
}

export function trustedCertToPem(cert: X509Certificate): string {
  return armourBytes('TRUSTED CERTIFICATE', encodeTrustedCertificate(cert));
}

export function pemToCert(pem: string): X509Certificate | null {
  const label = (/-----BEGIN ((?:TRUSTED |X509 )?CERTIFICATE)-----/.exec(pem)?.[1] ?? 'CERTIFICATE') as PemLabel;
  const bytes = unarmourBytes(pem, label);
  if (bytes === null) return null;
  try {
    if (bytes[0] === 0x7b) {
      const legacy = JSON.parse(bytesToUtf8(bytes)) as X509Certificate;
      return typeof legacy.subject === 'string' && typeof legacy.serialNumber === 'string' ? legacy : null;
    }
    return label === 'TRUSTED CERTIFICATE' ? decodeTrustedCertificate(bytes) : decodeCertificate(bytes);
  } catch {
    return null;
  }
}

export function fileTextToCert(text: string): X509Certificate | null {
  return pemToCert(isDerText(text) ? armourDer(text, 'CERTIFICATE') : text);
}

/**
 * Un fichier peut porter plusieurs blocs — c'est ainsi qu'une chaîne
 * (`fullchain.pem`) arrive à `ssl_certificate` sur une vraie machine.
 * L'ordre du fichier est conservé, parce qu'il porte le sens : la
 * feuille d'abord, puis ses émetteurs.
 */
export function splitPemChain(pem: string): string[] {
  const blocs: string[] = [];
  const re = /-----BEGIN ([A-Z0-9. ]+)-----[\s\S]*?-----END \1-----/g;
  for (const m of pem.matchAll(re)) blocs.push(m[0]);
  return blocs;
}

export function pemToCertChain(pem: string): X509Certificate[] {
  const out: X509Certificate[] = [];
  for (const bloc of splitPemChain(pem)) {
    const c = pemToCert(bloc);
    if (c) out.push(c);
  }
  return out;
}

// ─── Clés ───────────────────────────────────────────────────────────

/**
 * `-----BEGIN PRIVATE KEY-----` est la forme PKCS#8, celle qu'openssl 3
 * écrit par défaut ; `RSA PRIVATE KEY` est la forme historique que
 * `genrsa -traditional` demande encore.
 */
export function privateKeyToPem(key: PkiPrivateKey, traditional = false): string {
  const form = traditional ? traditionalFormOf(key) : null;
  return form === null ? armourBytes('PRIVATE KEY', encodePrivateKeyPkcs8(key)) : armourBytes(form.label, form.encode(key));
}

interface TraditionalForm {
  readonly label: Extract<PemLabel, 'RSA PRIVATE KEY' | 'RSA-PSS PRIVATE KEY' | 'EC PRIVATE KEY' | 'DSA PRIVATE KEY'>;
  readonly encode: (key: PkiPrivateKey) => Uint8Array;
  readonly decode: (bytes: Uint8Array) => PkiPrivateKey;
}

const TRADITIONAL_FORMS: Readonly<Partial<Record<PkiPrivateKey['algorithm'], TraditionalForm>>> = {
  rsa: { label: 'RSA PRIVATE KEY', encode: encodeRsaPrivateKeyPkcs1, decode: decodeRsaPrivateKeyPkcs1 },
  ecdsa: { label: 'EC PRIVATE KEY', encode: encodeEcPrivateKeySec1, decode: decodeEcPrivateKeySec1 },
  dsa: { label: 'DSA PRIVATE KEY', encode: encodeDsaPrivateKey, decode: decodeDsaPrivateKey },
};

function traditionalFormOf(key: PkiPrivateKey): Pick<TraditionalForm, 'label' | 'encode'> | null {
  const form = TRADITIONAL_FORMS[key.algorithm] ?? null;
  return form === null || key.pss === undefined ? form : { ...form, label: 'RSA-PSS PRIVATE KEY' };
}

export const hasTraditionalForm = (key: PkiPrivateKey): boolean => key.pss === undefined && traditionalFormOf(key) !== null;

export function pemToPrivateKey(pem: string): PkiPrivateKey | null {
  const decoders: readonly [PemLabel, (bytes: Uint8Array) => PkiPrivateKey][] = [
    ['PRIVATE KEY', decodePrivateKeyPkcs8], ...Object.values(TRADITIONAL_FORMS).map(({ label, decode }): [PemLabel, typeof decode] => [label, decode]),
  ];
  for (const [label, decode] of decoders) {
    const bytes = unarmourBytes(pem, label);
    if (bytes === null) continue;
    try {
      if (bytes[0] === 0x7b) {
        const legacy = JSON.parse(bytesToUtf8(bytes)) as PkiPrivateKey;
        if (typeof legacy.material === 'string') return legacy;
        continue;
      }
      return decode(bytes);
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * PKCS#8 CHIFFRÉ (`-----BEGIN ENCRYPTED PRIVATE KEY-----`).
 *
 * L'étiquette existait dans `PemLabel` et rien ne l'écrivait : `openssl
 * pkcs8 -topk8` rendait toujours une clé EN CLAIR, y compris sans
 * `-nocrypt`, alors que c'est précisément le drapeau qui sert à demander
 * le clair. Un TP y apprenait donc le contraire de ce que la commande
 * enseigne.
 *
 * Le chiffrement est RÉEL — AES-256-CBC sur une clé dérivée par PBKDF2,
 * les deux déjà présents dans `src/crypto/` et déjà servis par
 * `openssl enc`. L'enveloppe porte le sel, le nombre d'itérations et
 * l'IV, comme un vrai `EncryptedPrivateKeyInfo` : sans eux la clé serait
 * indéchiffrable, et les inventer à la lecture reviendrait à ne pas
 * chiffrer.
 */
export function encryptedPrivateKeyToPem(
  key: PkiPrivateKey, passphrase: string, random: (n: number) => Uint8Array,
  cipher: KeyEncryptionCipher = 'aes-256-cbc',
): string {
  return armourBytes('ENCRYPTED PRIVATE KEY', encryptPrivateKeyPkcs8(key, passphrase, random, undefined, cipher));
}

export function traditionalEncryptedKeyToPem(
  key: PkiPrivateKey, passphrase: string, cipher: KeyEncryptionCipher, random: (n: number) => Uint8Array,
): string {
  const name = cipher.toUpperCase();
  const spec = cipherNamed(cipher);
  if (spec === undefined) throw new Error(`unknown cipher ${cipher}`);
  const iv = random(spec.ivLen);
  const derived = evpBytesToKey(utf8ToBytes(passphrase), iv.subarray(0, 8), spec.keyLen);
  const form = traditionalFormOf(key);
  if (form === null) throw new Error(`no traditional form for a ${key.algorithm} key`);
  const { label } = form;
  const body = bytesToBase64(spec.seal(derived, iv, form.encode(key)));
  const lines = body.match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${label}-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: ${name},${bytesToHex(iv).toUpperCase()}\n\n${lines.join('\n')}\n-----END ${label}-----\n`;
}

function traditionalEncryptedKeyFromPem(pem: string, passphrase: string): PkiPrivateKey | null {
  const match = /-----BEGIN ((?:RSA|EC|DSA) PRIVATE KEY)-----\s*Proc-Type: 4,ENCRYPTED\s*DEK-Info: ([A-Z0-9-]+),([0-9A-Fa-f]+)\s*([\s\S]*?)-----END \1-----/.exec(pem);
  if (!match) return null;
  const spec = cipherNamed(match[2]);
  if (spec === undefined) return null;
  try {
    const iv = hexToBytes(match[3]);
    const derived = evpBytesToKey(utf8ToBytes(passphrase), iv.subarray(0, 8), spec.keyLen);
    const plain = spec.open(derived, iv, base64ToBytes(match[4].replace(/\s+/g, '')));
    return Object.values(TRADITIONAL_FORMS).find(({ label }) => label === match[1])?.decode(plain) ?? null;
  } catch {
    return null;
  }
}

export function pemToEncryptedPrivateKey(pem: string, passphrase: string): PkiPrivateKey | null {
  if (pem.includes('Proc-Type: 4,ENCRYPTED')) return traditionalEncryptedKeyFromPem(pem, passphrase);
  const bytes = unarmourBytes(pem, 'ENCRYPTED PRIVATE KEY');
  return bytes === null ? null : decryptPrivateKeyPkcs8(bytes, passphrase);
}

/** Une armure de clé chiffrée est-elle présente ? */
export function pemToPrivateKeyWithPassphrase(pem: string, passphrase: string | null): PkiPrivateKey | null {
  if (!isEncryptedPrivateKeyPem(pem)) return pemToPrivateKey(pem);
  return passphrase === null ? null : pemToEncryptedPrivateKey(pem, passphrase);
}

export function isEncryptedPrivateKeyPem(pem: string): boolean {
  return pem.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----') || pem.includes('Proc-Type: 4,ENCRYPTED');
}

export function publicKeyToPem(key: PkiPublicKey): string {
  return armourBytes('PUBLIC KEY', encodePublicKeySpki(key));
}

export function rsaPublicKeyToPem({ material, pss }: PkiPublicKey): string {
  return armourBytes(pss === undefined ? 'RSA PUBLIC KEY' : 'RSA-PSS PUBLIC KEY', encodeRsaPublicKey(materialToPublicKey(material)!));
}

function pemToRsaPublicKey(pem: string): PkiPublicKey | null {
  const bytes = unarmourBytes(pem, 'RSA PUBLIC KEY');
  try { return bytes === null ? null : { algorithm: 'rsa', material: publicKeyToMaterial(decodeRsaPublicKey(bytes)) }; } catch { return null; }
}

export function pemToPublicKey(pem: string): PkiPublicKey | null {
  const bytes = unarmourBytes(pem, 'PUBLIC KEY');
  if (bytes === null) return pemToRsaPublicKey(pem);
  try {
    if (bytes[0] === 0x7b) {
      const legacy = JSON.parse(bytesToUtf8(bytes)) as PkiPublicKey;
      return typeof legacy.material === 'string' ? legacy : null;
    }
    return decodePublicKeySpki(bytes);
  } catch {
    return null;
  }
}

// ─── Demandes de signature ──────────────────────────────────────────

export function csrToPem(csr: CertificateRequest): string {
  return armourBytes('CERTIFICATE REQUEST', encodeCertificateRequest(csr));
}

export function pemToCsr(pem: string): CertificateRequest | null {
  const bytes = unarmourBytes(pem, 'CERTIFICATE REQUEST') ?? unarmourBytes(pem, 'NEW CERTIFICATE REQUEST');
  if (bytes === null) return null;
  try {
    if (bytes[0] === 0x7b) {
      const legacy = JSON.parse(bytesToUtf8(bytes)) as CertificateRequest;
      return typeof legacy.subject === 'string' ? legacy : null;
    }
    return decodeCertificateRequest(bytes);
  } catch {
    return null;
  }
}

// ─── Liste de révocation ────────────────────────────────────────────

export function crlToPem(crl: CertificateRevocationList): string {
  return armourBytes('X509 CRL', encodeCrl(crl));
}

export function pemToCrl(pem: string): CertificateRevocationList | null {
  const bytes = unarmourBytes(pem, 'X509 CRL');
  if (bytes === null) return null;
  try {
    if (bytes[0] === 0x7b) {
      const o = JSON.parse(bytesToUtf8(bytes)) as CrlFields & { signature?: string };
      if (typeof o.issuer !== 'string' || !Array.isArray(o.revoked)) return null;
      return CertificateRevocationList.fromParsed({
        version: 2,
        issuer: o.issuer,
        thisUpdate: o.thisUpdate,
        nextUpdate: o.nextUpdate,
        signatureAlgorithm: o.signatureAlgorithm ?? 'sha256WithRSAEncryption',
        revoked: o.revoked,
      }, o.signature ?? '');
    }
    const decoded = decodeCrl(bytes);
    return CertificateRevocationList.fromParsed(decoded.fields, decoded.signature, decoded.tbs);
  } catch {
    return null;
  }
}

export function pemToCrls(pem: string): CertificateRevocationList[] {
  const out: CertificateRevocationList[] = [];
  for (const block of pem.match(/-----BEGIN X509 CRL-----[\s\S]*?-----END X509 CRL-----/g) ?? []) {
    const crl = pemToCrl(block);
    if (crl !== null) out.push(crl);
  }
  return out;
}

export type { DhParameters } from '@/crypto/dh/keys';

export function dsaParametersToPem(domain: DsaDomain): string {
  return armourBytes('DSA PARAMETERS', encodeDsaDomain(domain));
}

export function pemToDsaParameters(pem: string): DsaDomain | null {
  const bytes = unarmourBytes(pem, 'DSA PARAMETERS');
  try { return bytes === null ? null : dsaDomainFrom(parseDer(bytes)); } catch { return null; }
}

export function dhParametersToPem(parameters: DhParameters): string {
  return armourBytes(parameters.subprime === undefined ? 'DH PARAMETERS' : 'X9.42 DH PARAMETERS', encodeDhParameters(parameters));
}

export function pemToDhParameters(pem: string): DhParameters | null {
  const extended = unarmourBytes(pem, 'X9.42 DH PARAMETERS');
  const bytes = extended ?? unarmourBytes(pem, 'DH PARAMETERS');
  if (bytes === null) return null;
  try {
    if (bytes[0] === 0x7b) {
      const o = JSON.parse(bytesToUtf8(bytes)) as { p?: unknown; g?: unknown };
      if (typeof o.p !== 'string' || typeof o.g !== 'string' || !/^[0-9a-f]+$/.test(o.p) || !/^[0-9a-f]+$/.test(o.g)) return null;
      return { prime: BigInt(`0x${o.p}`), generator: BigInt(`0x${o.g}`) };
    }
    return dhParametersFrom(parseDer(bytes), extended !== null);
  } catch {
    return null;
  }
}
