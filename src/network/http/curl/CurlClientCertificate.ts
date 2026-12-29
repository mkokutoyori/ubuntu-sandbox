import type { X509Certificate } from '@/network/pki/X509Certificate';
import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import { fileTextToBytes } from '@/crypto/encoding';
import { decodePkcs12 } from '@/network/pki/der/Pkcs12Der';
import { armourDer, fileTextToCert, isDerText, pemToCertChain, pemToPrivateKey, pemToEncryptedPrivateKey, isEncryptedPrivateKeyPem } from '@/network/pki/pem';
import { privateKeyPairsWith } from '@/network/pki/keyPairing';
import type { CurlOptions } from './CurlArgs';

export interface CurlClientCredential {
  readonly cert: X509Certificate;
  readonly chain: readonly X509Certificate[];
  readonly key: PkiPrivateKey;
}

export type CurlClientCredentialResult =
  | { readonly ok: true; readonly credential: CurlClientCredential | null }
  | { readonly ok: false; readonly message: string };

const CERT_FAILURE_TAIL = '(no key found, wrong pass phrase, or wrong file format?)';
const NO_SUCH_FILE = 'error:80000002:system library::No such file or directory';
const DER_KEY_LABELS = ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY'] as const;

type CredentialFileType = 'PEM' | 'DER' | 'P12' | 'ENG';

function credentialFileType(type: string | null): CredentialFileType | null {
  if (type === null || type === '') return 'PEM';
  return (['PEM', 'DER', 'P12', 'ENG'] as const).find((known) => known === type.toUpperCase()) ?? null;
}

function refused(message: string): CurlClientCredentialResult {
  return { ok: false, message: `curl: (58) ${message}` };
}

function certificateFailure(kind: 'PEM' | 'ASN1', file: string, reason: string): CurlClientCredentialResult {
  return refused(`could not load ${kind} client certificate from ${file}, OpenSSL error ${reason}, ${CERT_FAILURE_TAIL}`);
}

function pkcs12Credential(file: string, passphrase: string | null, text: string | null): CurlClientCredentialResult {
  if (text === null) return refused(`could not open PKCS12 file '${file}'`);
  const decoded = decodePkcs12(fileTextToBytes(text), passphrase ?? '');
  if ('error' in decoded) {
    return refused(decoded.error === 'bad-password'
      ? 'could not parse PKCS12 file, check password, OpenSSL error error:11800071:PKCS12 routines::mac verify failure'
      : `error reading PKCS12 file '${file}'`);
  }
  const { certificates, key } = decoded.contents;
  const own = key === undefined ? undefined : certificates.find((certificate) => privateKeyPairsWith(certificate.publicKey, key));
  if (key === undefined) return refused(`unable to use private key from PKCS12 file '${file}'`);
  if (own === undefined) return refused(`private key from PKCS12 file '${file}' does not match certificate in same file`);
  return { ok: true, credential: { cert: own, chain: certificates.filter((certificate) => certificate !== own), key } };
}

function privateKeyOf(text: string, type: 'PEM' | 'DER', passphrase: string | null): PkiPrivateKey | null {
  if (type === 'DER') {
    if (!isDerText(text)) return null;
    for (const label of DER_KEY_LABELS) {
      const key = pemToPrivateKey(armourDer(text, label));
      if (key !== null) return key;
    }
    return null;
  }
  if (!isEncryptedPrivateKeyPem(text)) return pemToPrivateKey(text);
  return passphrase === null ? null : pemToEncryptedPrivateKey(text, passphrase);
}

export function loadCurlClientCredential(
  options: Pick<CurlOptions, 'cert' | 'certType' | 'key' | 'keyType' | 'keyPassphrase'>, readFile: (path: string) => string | null,
): CurlClientCredentialResult {
  if (options.cert === null) return { ok: true, credential: null };
  const certType = credentialFileType(options.certType);
  if (certType === null) return refused(`not supported file type '${options.certType}' for certificate`);
  if (certType === 'ENG') return refused("crypto engine not set, can't load certificate");
  const certText = readFile(options.cert);
  if (certType === 'P12') return pkcs12Credential(options.cert, options.keyPassphrase, certText);
  const kind = certType === 'PEM' ? 'PEM' : 'ASN1';
  if (certText === null) return certificateFailure(kind, options.cert, NO_SUCH_FILE);
  const single = certType === 'DER' && isDerText(certText) ? fileTextToCert(certText) : null;
  const certificates = certType === 'PEM' ? pemToCertChain(certText) : single === null ? [] : [single];
  if (certificates.length === 0) {
    return certificateFailure(kind, options.cert, certType === 'PEM' ? 'error:0480006C:PEM routines::no start line' : 'error:068000A8:asn1 encoding routines::wrong tag');
  }
  const keyType = options.key === null ? certType : credentialFileType(options.keyType);
  if (keyType === null) return refused('not supported file type for private key');
  if (keyType === 'ENG') return refused("crypto engine not set, can't load private key");
  if (keyType === 'P12') return refused('file type P12 for private key not supported');
  const keyText = options.key === null ? certText : readFile(options.key);
  const key = keyText === null ? null : privateKeyOf(keyText, keyType, options.keyPassphrase);
  if (key === null) return refused(`unable to set private key file: '${options.key ?? options.cert}' type ${options.keyType ?? 'PEM'}`);
  if (!privateKeyPairsWith(certificates[0].publicKey, key)) return refused('Private key does not match the certificate public key');
  return { ok: true, credential: { cert: certificates[0], chain: certificates.slice(1), key } };
}
