import { ecPointBytes, ecPointFromBytes, ecPrivateToMaterial, materialToEcPrivate, materialToEcPublic, type EcPrivate, type EcPublic } from '@/crypto/ecc';
import { concatBytes, equalBytes, utf8ToBytes } from '@/crypto/encoding';
import { SHA1 } from '@/crypto/hash';
import { bigEndian32, x963Kdf } from '@/crypto/kdf/counterKdf';
import { pbkdf2 } from '@/crypto/kdf';
import { beToBig, materialToPrivateKey, materialToPublicKey, rsaDecryptPkcs1, rsaEncryptPkcs1, rsaOaepDecrypt, rsaOaepEncrypt } from '@/crypto/rsa';
import { children, contextTag, der, integerValue, oidValue, parseDer, type DerNode } from '@/network/pki/der/Asn1';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { CIPHER_PARAMETER_ERROR, cmsError, NOT_ASYMMETRIC_CIPHER } from './CmsErrors';
import { partyIdentifier } from './CmsSigning';
import { cipherAlgorithm, cipherFrom, doublyUnwrappedKey, doublyWrappedKey, type ContentCipher } from './ContentEncryption';
import type { EnvelopedData, Recipient } from './EnvelopedData';
import { ProcessingFailure } from './MessageCommand';
import { CipherWriteError, opensslCipherNamed, type OpenSslCipher } from './OpenSslCiphers';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { rsaError, type QueuedError } from './OpenSslErrorQueue';
import { applyKeyOption, cipherRefusal, defaultSettings, type KeyOperationSettings } from './OpenSslSigning';
import { KeyOptionFailure } from './CmsSigning';
import { algorithm, digestIdentifier, digestOfAlgorithm, identifies, RSA_ENCRYPTION } from './SignedData';

const RSA_OAEP = '1.2.840.113549.1.1.7';
const MGF1 = '1.2.840.113549.1.1.8';
const EC_PUBLIC_KEY = '1.2.840.10045.2.1';
const STANDARD_DH_SHA1 = '1.3.133.16.840.63.0.2';
const PASSWORD_WRAP = '1.2.840.113549.1.9.16.3.9';
const PBKDF2 = '1.2.840.113549.1.5.12';
const PASSWORD_ITERATIONS = 2048;
const PASSWORD_SALT = 8;
const NO_IV = new Uint8Array(0);
const WRAP_IV = new Uint8Array(8).fill(0xa6);

type RandomBytes = (length: number) => Uint8Array;
type Opened = { readonly key: Uint8Array } | { readonly errors: readonly QueuedError[] };

function wrapIdentifier(cipher: OpenSslCipher): Uint8Array {
  return cipher.label === 'DES3-WRAP' ? algorithm(objectByText('id-smime-alg-CMS3DESwrap')!.oid, der.null()) : algorithm(objectByText(cipher.label.toLowerCase().replace(/^aes-/, 'id-aes'))!.oid);
}

const aesWrap = (keyLength: number): OpenSslCipher | null => ([16, 24, 32].includes(keyLength) ? opensslCipherNamed(`aes-${keyLength * 8}-wrap`)! : null);

function sealed(cipher: OpenSslCipher, wrapping: Uint8Array, key: Uint8Array): Uint8Array {
  return cipher.seal(wrapping, cipher.ivLen === 0 ? NO_IV : WRAP_IV, key);
}

function opened(cipher: OpenSslCipher, wrapping: Uint8Array, wrapped: Uint8Array, ...trail: readonly QueuedError[]): Opened {
  try {
    return { key: cipher.open(wrapping, cipher.ivLen === 0 ? NO_IV : WRAP_IV, wrapped) };
  } catch (error) {
    if (error instanceof CipherWriteError) return { errors: [...error.errors, ...trail] };
    throw error;
  }
}

function oaepParameters(hash: OpenSslDigest, mask: OpenSslDigest): Uint8Array {
  return der.sequence(
    ...(hash.name === 'sha1' ? [] : [der.explicit(0, algorithm(digestIdentifier(hash)))]),
    ...(mask.name === 'sha1' ? [] : [der.explicit(1, algorithm(MGF1, algorithm(digestIdentifier(mask))))]),
  );
}

function transportRecipient(certificate: X509Certificate, key: Uint8Array, options: readonly string[], byKeyIdentifier: boolean, random: RandomBytes): Recipient {
  const identifier = partyIdentifier(certificate, byKeyIdentifier);
  const rsa = materialToPublicKey(certificate.publicKey.material);
  if (rsa === null) throw new ProcessingFailure([NOT_ASYMMETRIC_CIPHER]);
  if (certificate.publicKey.pss !== undefined) throw new ProcessingFailure([cipherRefusal('encrypt')]);
  const settings: KeyOperationSettings = defaultSettings();
  for (const option of options) {
    const errors = applyKeyOption(settings, option, 'rsa', false);
    if (errors !== null) throw new KeyOptionFailure(option, errors);
  }
  const base = { kind: 'transport', version: byKeyIdentifier ? 2 : 0, identifier } as const;
  if (settings.padding !== 'oaep') return { ...base, algorithm: algorithm(RSA_ENCRYPTION, der.null()), encryptedKey: rsaEncryptPkcs1(rsa, key, random) };
  const hash = settings.oaep ?? findDigest('sha1')!;
  const mask = settings.mgf1 ?? hash;
  return { ...base, algorithm: algorithm(RSA_OAEP, oaepParameters(hash, mask)), encryptedKey: rsaOaepEncrypt(rsa, key, hash.hash, mask.hash, random) };
}

function agreedWrappingKey(own: EcPrivate, peer: EcPublic, identifier: Uint8Array, material: Uint8Array | null, length: number): Uint8Array {
  const shared = own.curve.ecdh(own.scalar, peer.point) ?? new Uint8Array(0);
  const info = der.sequence(
    identifier, ...(material === null ? [] : [der.explicit(0, der.octetString(material))]), der.explicit(2, der.octetString(bigEndian32(length * 8))),
  );
  return x963Kdf(SHA1, shared, info, length);
}

export interface StaticOriginator { readonly certificate: X509Certificate; readonly key: PkiPrivateKey }

function wrapFor(content: ContentCipher, chosen: OpenSslCipher | null): OpenSslCipher {
  if (chosen !== null) return chosen;
  if (content.name === 'des-ede3-cbc') return opensslCipherNamed('des3-wrap')!;
  return aesWrap(content.keyLength <= 16 ? 16 : content.keyLength <= 24 ? 24 : 32)!;
}

function agreementRecipient(
  peer: EcPublic, certificate: X509Certificate, key: Uint8Array, wrap: OpenSslCipher, originator: StaticOriginator | null, byKeyIdentifier: boolean, random: RandomBytes,
): Recipient {
  const scalar = originator === null ? peer.curve.generatePrivateScalar(random) : null;
  const own = materialToEcPrivate(scalar === null ? originator!.key.material : ecPrivateToMaterial(peer.curve, scalar));
  if (own === null || own.curve !== peer.curve) throw new ProcessingFailure([]);
  const identifier = wrapIdentifier(wrap);
  return {
    kind: 'agreement', version: 3, keyingMaterial: null, algorithm: algorithm(STANDARD_DH_SHA1, identifier),
    originator: originator === null
      ? { kind: 'ephemeral', algorithm: algorithm(EC_PUBLIC_KEY), publicKey: ecPointBytes(own) } : { kind: 'party', identifier: partyIdentifier(originator.certificate, false) },
    keys: [{ identifier: partyIdentifier(certificate, byKeyIdentifier), encryptedKey: sealed(wrap, agreedWrappingKey(own, peer, identifier, null, wrap.keyLen), key) }],
  };
}

export interface CertificateRecipientRequest {
  readonly certificate: X509Certificate;
  readonly keyOptions: readonly string[];
  readonly byKeyIdentifier: boolean;
  readonly wrap: OpenSslCipher | null;
  readonly originator: { readonly certificate: X509Certificate | null; readonly key: PkiPrivateKey | null };
}

export function certificateRecipient(request: CertificateRecipientRequest, cipher: ContentCipher, key: Uint8Array, random: RandomBytes): Recipient {
  const { certificate, keyOptions, byKeyIdentifier, originator } = request;
  const peer = materialToEcPublic(certificate.publicKey.material);
  if (peer === null) return transportRecipient(certificate, key, keyOptions, byKeyIdentifier, random);
  if ((originator.certificate === null) !== (originator.key === null)) throw new ProcessingFailure([]);
  if (keyOptions.length > 0) {
    const errors = applyKeyOption(defaultSettings(), keyOptions[0], 'ecdsa', false);
    if (errors !== null) throw new KeyOptionFailure(keyOptions[0], errors);
  }
  const fixed = originator.certificate === null || originator.key === null ? null : { certificate: originator.certificate, key: originator.key };
  return agreementRecipient(peer, certificate, key, wrapFor(cipher, request.wrap), fixed, byKeyIdentifier, random);
}

export function sharedKeyRecipient(secret: Uint8Array, identifier: Uint8Array): (key: Uint8Array) => Recipient {
  const wrap = aesWrap(secret.length);
  if (wrap === null) throw new ProcessingFailure([cmsError('invalid key length', 'CMS_add0_recipient_key', 'cms_env', 676)]);
  const rawIdentifier = der.sequence(der.octetString(identifier));
  return (key) => ({ kind: 'shared', version: 4, identifier, rawIdentifier, algorithm: wrapIdentifier(wrap), encryptedKey: sealed(wrap, secret, key) });
}

export function passwordRecipient(password: string, cipher: ContentCipher, random: RandomBytes): (key: Uint8Array) => Recipient {
  if (cipher.authenticated) {
    throw new ProcessingFailure([CIPHER_PARAMETER_ERROR, cmsError('cipher parameter initialisation error', 'CMS_add0_recipient_password', 'cms_pwri', 113)]);
  }
  const iv = random(cipher.ivLength);
  const salt = random(PASSWORD_SALT);
  const derivation = der.implicit(0, concatBytes([der.oid(PBKDF2), der.sequence(der.octetString(salt), der.integer(BigInt(PASSWORD_ITERATIONS)))]), true);
  return (key) => {
    const wrapping = pbkdf2(SHA1, utf8ToBytes(password), salt, PASSWORD_ITERATIONS, cipher.keyLength);
    const encryptedKey = doublyWrappedKey(cipher, wrapping, iv, key, random);
    if (encryptedKey === null) throw new ProcessingFailure([cmsError('error setting recipientinfo', 'cms_EnvelopedData_Encryption_init_bio', 'cms_env', 1142), CMS_FINAL_LIBRARY]);
    return { kind: 'password', version: 0, derivation, algorithm: algorithm(PASSWORD_WRAP, cipherAlgorithm(cipher, iv)), encryptedKey };
  };
}

export const CMS_FINAL_LIBRARY = cmsError('cms lib', 'CMS_final', 'cms_smime', 881);

export function envelopeVersion(recipients: readonly Recipient[]): number {
  if (recipients.some(({ kind }) => kind === 'password' || kind === 'other')) return 3;
  return recipients.some((recipient) => recipient.kind !== 'transport' || recipient.version !== 0) ? 2 : 0;
}

const NO_MATCH = (routine: string, line: number): QueuedError => cmsError('no matching recipient', routine, 'cms_smime', line);

const PRIVATE_DECRYPT = 'rsa_ossl_private_decrypt';

function transportRefusal({ encryptedKey }: Extract<Recipient, { kind: 'transport' }>, { material }: PkiPrivateKey): readonly QueuedError[] {
  const isTooLarge = beToBig(encryptedKey) >= (materialToPrivateKey(material)?.n ?? 0n);
  return [
    ...(isTooLarge ? [rsaError(0x84, PRIVATE_DECRYPT, 'data too large for modulus', 'rsa_ossl.c', 415)] : [
      rsaError(0x9f, 'RSA_padding_check_PKCS1_type_2', 'pkcs decoding error', 'rsa_pk1.c', 273), rsaError(0x72, PRIVATE_DECRYPT, 'padding check failed', 'rsa_ossl.c', 500),
    ]),
    cmsError('cms lib', 'cms_RecipientInfo_ktri_decrypt', 'cms_env', 590),
  ];
}

function transportedKey(recipient: Extract<Recipient, { kind: 'transport' }>, key: PkiPrivateKey): Uint8Array | null {
  const rsa = materialToPrivateKey(key.material);
  if (rsa === null) return null;
  const [identifier, parameters] = children(parseDer(recipient.algorithm));
  if (oidValue(identifier) !== RSA_OAEP) return rsaDecryptPkcs1(rsa, recipient.encryptedKey);
  const fields = parameters === undefined ? [] : children(parameters);
  const field = (number: number): DerNode | undefined => fields.find((node) => node.tag === contextTag(number, true));
  const [hashField, maskField] = [field(0), field(1)];
  const hash = hashField === undefined ? findDigest('sha1') : digestOfAlgorithm(children(hashField)[0].raw);
  const mask = maskField === undefined ? findDigest('sha1') : digestOfAlgorithm(children(children(maskField)[0])[1].raw);
  return hash === null || mask === null ? null : rsaOaepDecrypt(rsa, recipient.encryptedKey, hash.hash, mask.hash);
}

function agreedKey(
  recipient: Extract<Recipient, { kind: 'agreement' }>, own: EcPrivate, certificate: X509Certificate | null, peerCertificate: X509Certificate | null,
): Opened | null {
  const entry = recipient.keys.find(({ identifier }) => certificate === null || identifies(identifier, certificate));
  if (entry === undefined) return null;
  const { originator } = recipient;
  const peer = originator.kind === 'ephemeral' ? ecPointFromBytes(own.curve, originator.publicKey)
    : peerCertificate === null ? null : materialToEcPublic(peerCertificate.publicKey.material);
  const wrapping = children(parseDer(recipient.algorithm))[1];
  const name = oidValue(children(wrapping)[0]);
  const wrap = ['des3-wrap', 'aes-128-wrap', 'aes-192-wrap', 'aes-256-wrap'].map((candidate) => opensslCipherNamed(candidate)!)
    .find((candidate) => oidValue(children(parseDer(wrapIdentifier(candidate)))[0]) === name);
  if (peer === null || peer.curve !== own.curve || wrap === undefined) return { errors: [] };
  return opened(wrap, agreedWrappingKey(own, peer, wrapping.raw, recipient.keyingMaterial, wrap.keyLen), entry.encryptedKey);
}

export interface PrivateKeyRequest {
  readonly key: PkiPrivateKey; readonly certificate: X509Certificate | null; readonly peer: X509Certificate | null; readonly verbose: boolean;
}

export type Recovery = { readonly key: Uint8Array | null } | { readonly errors: readonly QueuedError[] };

export function recoveredByPrivateKey(data: EnvelopedData | null, { key, certificate, peer, verbose }: PrivateKeyRequest): Recovery {
  const failure = NO_MATCH('CMS_decrypt_set1_pkey_and_peer', 774);
  const errors: QueuedError[] = [];
  if (data === null) return { errors: [NOT_ENVELOPED, failure] };
  const own = materialToEcPrivate(key.material);
  let matched = false;
  let recovered: Uint8Array | null = null;
  for (const recipient of data.recipients) {
    if (own !== null && recipient.kind === 'agreement') {
      const outcome = agreedKey(recipient, own, certificate, peer);
      if (outcome === null) continue;
      if ('key' in outcome) return outcome;
      errors.push(...outcome.errors);
      if (certificate !== null) return { errors };
    } else if (own === null && recipient.kind === 'transport') {
      matched = true;
      if (certificate !== null && !identifies(recipient.identifier, certificate)) continue;
      const transported = transportedKey(recipient, key);
      recovered = transported ?? recovered;
      if (transported !== null && verbose) return { key: transported };
      if (transported === null) errors.push(...transportRefusal(recipient, key));
      if (certificate === null) continue;
      return verbose ? { errors: [...errors, cmsError('decrypt error', 'CMS_decrypt_set1_pkey_and_peer', 'cms_smime', 753)] } : { key: recovered };
    }
  }
  return matched && certificate === null && !verbose ? { key: recovered } : { errors: [...errors, failure] };
}

const NOT_ENVELOPED = cmsError('content type not enveloped data', 'cms_get_enveloped_type', 'cms_env', 58);

export function recoveredBySharedKey(data: EnvelopedData | null, secret: Uint8Array, identifier: Uint8Array | null): Recovery {
  const failure = NO_MATCH('CMS_decrypt_set1_key', 811);
  if (data === null) return { errors: [NOT_ENVELOPED, failure] };
  for (const recipient of data.recipients) {
    if (recipient.kind !== 'shared' || (identifier !== null && !equalBytes(recipient.identifier, identifier))) continue;
    const wrap = aesWrap(secret.length);
    const matching = wrap !== null && equalBytes(wrapIdentifier(wrap), algorithm(oidValue(children(parseDer(recipient.algorithm))[0])));
    const outcome: Opened = matching
      ? opened(wrap, secret, recipient.encryptedKey, cmsError('unwrap error', 'cms_RecipientInfo_kekri_decrypt', 'cms_env', 949))
      : { errors: [cmsError('invalid key length', 'cms_RecipientInfo_kekri_decrypt', 'cms_env', 915)] };
    if ('key' in outcome) return outcome;
    if (identifier !== null) return { errors: [...outcome.errors, cmsError('decrypt error', 'CMS_decrypt_set1_key', 'cms_smime', 804)] };
  }
  return { errors: [failure] };
}

export function recoveredByPassword(data: EnvelopedData | null, password: string): Recovery {
  const failure = NO_MATCH('CMS_decrypt_set1_password', 835);
  if (data === null) return { errors: [NOT_ENVELOPED, failure] };
  const errors: QueuedError[] = [];
  for (const recipient of data.recipients) {
    if (recipient.kind !== 'password') continue;
    const key = passwordUnwrappedKey(recipient, password);
    if (key !== null) return { key };
    errors.push(cmsError('unwrap failure', 'ossl_cms_RecipientInfo_pwri_crypt', 'cms_pwri', 383));
  }
  return { errors: [...errors, failure] };
}

function passwordUnwrappedKey(recipient: Extract<Recipient, { kind: 'password' }>, password: string): Uint8Array | null {
  const [, inner] = children(parseDer(recipient.algorithm));
  const cipher = inner === undefined ? null : cipherFrom(inner.raw);
  if (recipient.derivation === null || cipher === null || cipher.iv === null) return null;
  const [, parameters] = children(parseDer(recipient.derivation));
  const [salt, iterations] = children(parameters);
  const wrapping = pbkdf2(SHA1, utf8ToBytes(password), salt.content, Number(integerValue(iterations)), cipher.chosen.keyLength);
  return doublyUnwrappedKey(cipher.chosen, wrapping, cipher.iv, recipient.encryptedKey);
}
