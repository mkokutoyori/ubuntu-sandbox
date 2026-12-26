import { LIBRARY, namedError } from './namedErrors';
import type { QueuedError } from './OpenSslErrorQueue';

export type CmsSource = 'cms_smime' | 'cms_lib' | 'cms_sd' | 'cms_env' | 'cms_enc' | 'cms_pwri' | 'cms_ess' | 'cms_att' | 'cms_dd' | 'cms_rsa' | 'cms_ec';

export function cmsError(reason: string, routine: string, source: CmsSource, line: number, data?: string): QueuedError {
  return namedError(LIBRARY.cms, reason, routine, `../crypto/cms/${source}.c`, line, data);
}

export const NOT_ASYMMETRIC_CIPHER = namedError(
  LIBRARY.evp, 'operation not supported for this keytype', 'evp_pkey_asym_cipher_init', '../crypto/evp/asymcipher.c', 189,
);

export const CIPHER_PARAMETER_ERROR = namedError(LIBRARY.evp, 'cipher parameter error', 'evp_cipher_param_to_asn1_ex', '../crypto/evp/evp_lib.c', 165);
export const INVALID_CIPHER_KEY_LENGTH = namedError(LIBRARY.evp, 'invalid key length', 'EVP_CIPHER_CTX_set_key_length', '../crypto/evp/evp_enc.c', 1046);

const refusalOfLaterVersions = (code: number, reason: string, routine: string, source: CmsSource, line: number, data?: string): QueuedError => ({
  ...cmsError(reason, routine, source, line, data), code: 0x17000000 + code,
});

export const UNSUPPORTED_CONTENT_CIPHER = refusalOfLaterVersions(194, 'unsupported content encryption algorithm', 'ossl_cms_EncryptedContent_init_bio', 'cms_enc', 86);
export const UNSUPPORTED_SIGNATURE = refusalOfLaterVersions(195, 'unsupported signature algorithm', 'CMS_add1_signer', 'cms_sd', 407, 'pkey nid=408');
