import { isEdwards } from '@/network/pki/rawKeys';
import { bitLength, materialToPrivateKey } from '@/crypto/rsa';
import { der, DerError, parseDer } from '@/network/pki/der/Asn1';
import { algorithmFrom, algorithmIdentifier } from '@/network/pki/der/X509Der';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { publicKeyOf } from '@/network/pki/PkiKeyPair';
import { pssAlgorithmName, signatureScheme, type SignatureDigest } from '@/network/pki/signatureAlgorithms';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { cmsError, UNSUPPORTED_SIGNATURE } from './CmsErrors';
import { signingCertificate, signingCertificateProblem } from './EssCertificates';
import { ProcessingFailure, SignatureFailure } from './MessageCommand';
import { carriesDigest, DEFAULT_MESSAGE_DIGEST, keySignatureAlgorithm, signatureErrors, signedDigest } from './MessageSignature';
import { findDigest, type OpenSslDigest } from './OpenSslDigests';
import { keyMismatchErrors, type QueuedError } from './OpenSslErrorQueue';
import { applyKeyOption, defaultSettings, settingsForKey, signingSalt, type KeyOperationSettings } from './OpenSslSigning';
import { CONTENT_TYPE } from './Pkcs7Structure';
import {
  algorithm, ATTRIBUTE, attribute, attributesOf, attributeValue, certificateIdentifier, digestIdentifier, digestOfAlgorithm, keyIdentifierOf,
  signedBytes, sortedAttributes, standardCapabilities, withCertificate, type PartyIdentifier, type SignedData, type SignerRecord,
} from './SignedData';

export interface SignerRequest {
  readonly certificate: X509Certificate;
  readonly key: PkiPrivateKey;
  readonly digest: OpenSslDigest | null;
  readonly keyOptions: readonly string[];
  readonly byKeyIdentifier: boolean;
  readonly withoutAttributes: boolean;
  readonly withoutCapabilities: boolean;
  readonly withoutCertificate: boolean;
  readonly advanced: boolean;
  readonly extraAttributes: readonly Uint8Array[];
}

export interface SigningContext { readonly now: number; readonly random: (length: number) => Uint8Array }

export class KeyOptionFailure extends ProcessingFailure {
  constructor(readonly option: string, errors: readonly QueuedError[]) { super(errors); }
}

const DATAFINAL = cmsError('cms datafinal error', 'CMS_final', 'cms_smime', 890);
const DIGESTS_WITH_PARAMETERS: ReadonlySet<string> = new Set(['md5', 'md5-sha1', 'blake2b512', 'blake2s256', 'sm3']);

export function cmsDigestAlgorithm(digest: OpenSslDigest): Uint8Array {
  return algorithm(digestIdentifier(digest), ...(DIGESTS_WITH_PARAMETERS.has(digest.name) ? [der.null()] : []));
}

export function partyIdentifier(certificate: X509Certificate, byKeyIdentifier: boolean): PartyIdentifier {
  if (!byKeyIdentifier) return certificateIdentifier(certificate);
  const keyIdentifier = keyIdentifierOf(certificate);
  if (keyIdentifier === null) throw new ProcessingFailure([cmsError('certificate has no keyid', 'ossl_cms_set1_keyid', 'cms_lib', 717)]);
  return { kind: 'key', keyIdentifier };
}

function signatureSettings(key: PkiPrivateKey, digest: OpenSslDigest, options: readonly string[]): KeyOperationSettings {
  const settings = settingsForKey(key, digest);
  for (const option of options) {
    const errors = applyKeyOption(settings, option, key.algorithm);
    if (errors !== null) throw new KeyOptionFailure(option, errors);
  }
  return settings;
}

function signatureIdentifier(key: PkiPrivateKey, digest: OpenSslDigest, settings: KeyOperationSettings): Uint8Array {
  if (settings.padding === 'pss') {
    const name = digest.rsaName as SignatureDigest;
    const salt = signingSalt(settings.saltLength, bitLength(materialToPrivateKey(key.material)!.n), digest.hash);
    return algorithmIdentifier(pssAlgorithmName(name, salt, (settings.mgf1?.rsaName ?? name) as SignatureDigest));
  }
  const identifier = keySignatureAlgorithm(key, digest);
  if (identifier === null) throw new ProcessingFailure([UNSUPPORTED_SIGNATURE]);
  return identifier;
}

type SignedInput = { readonly content: Uint8Array } | { readonly reused: true };

export function withSigner(data: SignedData, request: SignerRequest, input: SignedInput, { now, random }: SigningContext): SignedData {
  const { certificate, key } = request;
  if (publicKeyOf(key).material !== certificate.publicKey.material) {
    throw new ProcessingFailure([
      ...keyMismatchErrors(certificate.publicKey, key), cmsError('private key does not match certificate', 'CMS_add1_signer', 'cms_sd', 316),
    ]);
  }
  const identifier = partyIdentifier(certificate, request.byKeyIdentifier);
  if (isEdwards(key.algorithm) && request.digest === null) throw new ProcessingFailure([cmsError('no default digest', 'CMS_add1_signer', 'cms_sd', 361)]);
  const digest = request.digest ?? findDigest(DEFAULT_MESSAGE_DIGEST)!;
  const settings = signatureSettings(key, digest, request.keyOptions);
  const signatureAlgorithm = signatureIdentifier(key, digest, settings);
  const messageDigest = 'reused' in input ? reusedDigest(data, digest, request.withoutAttributes) : digest.hash.digest(input.content);
  const attributes = request.withoutAttributes ? null : sortedAttributes([
    ...(request.withoutCapabilities ? [] : [attribute(ATTRIBUTE.capabilities, standardCapabilities())]),
    ...(request.advanced ? [attribute(digest.name === 'sha1' ? ATTRIBUTE.signingCertificate : ATTRIBUTE.signingCertificateV2, signingCertificate(certificate, digest))] : []),
    ...request.extraAttributes, attribute(ATTRIBUTE.contentType, der.oid(data.contentType)), attribute(ATTRIBUTE.signingTime, der.time(now)),
    attribute(ATTRIBUTE.messageDigest, der.octetString(messageDigest)),
  ]);
  const unsigned = 'reused' in input && (attributes === null || request.keyOptions.length > 0);
  const signed = unsigned ? null : signedDigest(
    key, digest, attributes === null ? (input as { readonly content: Uint8Array }).content : signedBytes(attributes), attributes === null ? digest.label : digest.name, random, settings,
  );
  if (signed !== null && signed.ok === false) {
    const trail = attributes === null ? [cmsError('signfinal error', 'cms_SignerInfo_content_sign', 'cms_sd', 745)] : [];
    if ('reused' in input) throw new ProcessingFailure([...signed.errors, ...trail]);
    throw new SignatureFailure([...signed.errors, ...trail], DATAFINAL);
  }
  const record: SignerRecord = {
    version: identifier.kind === 'key' ? 3 : 1, identifier, digestAlgorithm: cmsDigestAlgorithm(digest), signedAttributes: attributes, signatureAlgorithm,
    signature: signed !== null && signed.ok ? signed.signature : new Uint8Array(0), unsignedAttributes: null,
  };
  const listed = data.digestAlgorithms.some((present) => digestOfAlgorithm(present)?.name === digest.name);
  return {
    ...data, digestAlgorithms: listed ? data.digestAlgorithms : [...data.digestAlgorithms, record.digestAlgorithm],
    certificates: request.withoutCertificate ? data.certificates : withCertificate(data.certificates, certificate), signers: [...data.signers, record],
    version: Math.max(data.version, record.version),
  };
}

function reusedDigest(data: SignedData, digest: OpenSslDigest, unneeded: boolean): Uint8Array {
  if (unneeded) return new Uint8Array(0);
  const failure = (reason: string, line: number): never => { throw new ProcessingFailure([cmsError(reason, 'cms_copy_messageDigest', 'cms_sd', line)]); };
  const twin = data.signers.find((signer) => signer.signedAttributes !== null && digestOfAlgorithm(signer.digestAlgorithm)?.name === digest.name);
  if (twin === undefined) return failure('no matching digest', 174);
  return attributeValue(twin.signedAttributes, ATTRIBUTE.messageDigest)?.content ?? failure('error reading messagedigest attribute', 163);
}

export function emptySignedData(contentType: string, others: readonly X509Certificate[]): SignedData {
  let certificates: readonly Uint8Array[] = [];
  for (const other of others) certificates = withCertificate(certificates, other);
  return { version: contentType === CONTENT_TYPE.data ? 1 : 3, digestAlgorithms: [], contentType, content: null, certificates, lists: null, signers: [] };
}

const SINGLE_ATTRIBUTES: readonly string[] = [
  ATTRIBUTE.contentType, ATTRIBUTE.messageDigest, ATTRIBUTE.signingTime, ATTRIBUTE.signingCertificate, ATTRIBUTE.signingCertificateV2, ATTRIBUTE.receiptRequest,
];
const REQUIRED_ATTRIBUTES: readonly string[] = [ATTRIBUTE.contentType, ATTRIBUTE.messageDigest];

function attributesAreAllowed({ signedAttributes, unsignedAttributes }: SignerRecord): boolean {
  const signed = attributesOf(signedAttributes);
  const count = (type: string): number => signed.filter((candidate) => candidate.type === type).length;
  return SINGLE_ATTRIBUTES.every((type) => count(type) <= 1) && signed.every(({ type, values }) => !SINGLE_ATTRIBUTES.includes(type) || values.length === 1)
    && (signed.length === 0 || REQUIRED_ATTRIBUTES.every((type) => count(type) === 1))
    && attributesOf(unsignedAttributes).every(({ type }) => !SINGLE_ATTRIBUTES.includes(type));
}

function settingsOfSignature(record: SignerRecord, digest: OpenSslDigest): KeyOperationSettings {
  const settings: KeyOperationSettings = { ...defaultSettings(), digest };
  try {
    const pss = signatureScheme(algorithmFrom(parseDer(record.signatureAlgorithm)))?.pss;
    return pss === undefined ? settings : { ...settings, padding: 'pss', saltLength: pss.saltLength, mgf1: findDigest(pss.maskDigest) };
  } catch (error) {
    if (error instanceof DerError) return settings;
    throw error;
  }
}

export function attributeSignatureErrors(record: SignerRecord, signer: X509Certificate, chain: readonly X509Certificate[] | null): readonly QueuedError[] | null {
  if (!attributesAreAllowed(record)) return [cmsError('attribute error', 'ossl_cms_si_check_attributes', 'cms_att', 280)];
  const digest = digestOfAlgorithm(record.digestAlgorithm);
  if (digest === null) return [cmsError('unknown digest algorithm', 'CMS_SignerInfo_verify', 'cms_sd', 869)];
  const errors = signatureErrors(signer.publicKey, digest, signedBytes(record.signedAttributes!), record.signature, settingsOfSignature(record, digest));
  if (errors !== null) return [...errors, cmsError('verification failure', 'CMS_SignerInfo_verify', 'cms_sd', 899)];
  if (chain === null) return null;
  const reference = (type: string) => attributeValue(record.signedAttributes, type);
  const problem = signingCertificateProblem(reference(ATTRIBUTE.signingCertificate), reference(ATTRIBUTE.signingCertificateV2), chain);
  return problem === null ? null : [problem];
}

export function contentSignatureErrors(data: SignedData, record: SignerRecord, signer: X509Certificate, content: Uint8Array): readonly QueuedError[] | null {
  const failure = (reason: string, line: number): QueuedError => cmsError(reason, 'CMS_SignerInfo_verify_content', 'cms_sd', line);
  const value = record.signedAttributes === null ? null : attributeValue(record.signedAttributes, ATTRIBUTE.messageDigest);
  if (record.signedAttributes !== null && value === null) return [failure('error reading messagedigest attribute', 958)];
  const digest = digestOfAlgorithm(record.digestAlgorithm);
  if (digest === null || !data.digestAlgorithms.some((present) => digestOfAlgorithm(present)?.name === digest.name)) {
    return [cmsError('no matching digest', 'ossl_cms_DigestAlgorithm_find_ctx', 'cms_lib', 458)];
  }
  if (value === null) {
    const errors = signatureErrors(signer.publicKey, digest, content, record.signature, settingsOfSignature(record, digest));
    return errors === null ? null : [...errors, failure('verification failure', 1003)];
  }
  const outcome = carriesDigest(value, digest, content);
  if (outcome === 'same') return null;
  return [outcome === 'wrong length' ? failure('messagedigest attribute wrong length', 975) : failure('verification failure', 980)];
}

