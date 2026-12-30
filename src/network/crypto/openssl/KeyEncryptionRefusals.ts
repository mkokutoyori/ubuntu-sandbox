import { children, oidValue, parseDer } from '@/network/pki/der/Asn1';
import { fileTextToBytes } from '@/crypto/encoding';
import { objectByText } from '@/network/pki/der/objectIdentifiers';
import { isPasswordScheme, legacyAlgorithmOf } from '@/network/pki/der/PasswordEncryption';
import { derFromPem } from '@/network/pki/pem';
import { LIBRARY, namedError } from './namedErrors';
import { fetchUnsupported, type QueuedError } from './OpenSslErrorQueue';
import { providerIsActive } from './OpenSslProviders';

export const KEY_ENCRYPTION_ERRORS: readonly QueuedError[] = [
  namedError(LIBRARY.pkcs12, 'encrypt error', 'PKCS12_item_i2d_encrypt_ex', '../crypto/pkcs12/p12_decr.c', 186),
  namedError(LIBRARY.pkcs12, 'encrypt error', 'PKCS8_set0_pbe_ex', '../crypto/pkcs12/p12_p8e.c', 80),
];

export function missingSchemeProvider(oid: string): QueuedError | null {
  const needed = legacyAlgorithmOf(oid);
  return needed === null || providerIsActive('legacy') ? null : fetchUnsupported(needed.algorithm, needed.properties);
}

export function schemeErrors(scheme: string): readonly QueuedError[] | null {
  if (!isPasswordScheme(scheme)) return [namedError(LIBRARY.evp, 'unknown pbe algorithm', 'EVP_PBE_CipherInit_ex', '../crypto/evp/evp_pbe.c', 109, `TYPE=${scheme}`)];
  const missing = missingSchemeProvider(objectByText(scheme)?.oid ?? '');
  return missing === null ? null : [missing];
}

export function keyDecryptionRefusal(pem: string): QueuedError | null {
  const bytes = pem.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----') ? derFromPem(pem) : null;
  if (bytes === null) return null;
  try { return missingSchemeProvider(oidValue(children(children(parseDer(fileTextToBytes(bytes)))[0])[0])); } catch { return null; }
}
