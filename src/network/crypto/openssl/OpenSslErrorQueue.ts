import { bytesToHex } from '@/crypto/encoding';
import { errnoNumber, strerror, type Errno } from '@/network/core/Errno';
import type { OpenSslHost } from './OpenSslHost';

export interface QueuedError {
  readonly code: number;
  readonly library: string;
  readonly routine: string;
  readonly reason: string;
  readonly file: string;
  readonly line: number;
  readonly data?: string;
}

const SYSTEM_ERROR_FLAG = 0x80000000;
const BSS_FILE = '../crypto/bio/bss_file.c';
const FILE_STORE = '../providers/implementations/storemgmt/file_store.c';

export function systemFailure(errno: Errno, routine: string, file: string, line: number, data: string): QueuedError {
  return { code: SYSTEM_ERROR_FLAG + errnoNumber(errno), library: 'system library', routine, reason: strerror(errno), file, line, data };
}

const UNREGISTERED_SCHEME: QueuedError = {
  code: 0x16000069, library: 'STORE routines', routine: 'ossl_store_get0_loader_int', reason: 'unregistered scheme',
  file: '../crypto/store/store_register.c', line: 237, data: 'scheme=file',
};

export const DECODE_UNSUPPORTED: QueuedError = {
  code: 0x1608010c, library: 'STORE routines', routine: 'ossl_store_handle_load_result', reason: 'unsupported',
  file: '../crypto/store/store_result.c', line: 151,
};

export const BAD_DECRYPT: QueuedError = {
  code: 0x1c800064, library: 'Provider routines', routine: 'ossl_cipher_unpadblock', reason: 'bad decrypt',
  file: '../providers/implementations/ciphers/ciphercommon_block.c', line: 124,
};

export const WRONG_FINAL_BLOCK_LENGTH: QueuedError = {
  code: 0x1c80006b, library: 'Provider routines', routine: 'ossl_cipher_generic_block_final', reason: 'wrong final block length',
  file: '../providers/implementations/ciphers/ciphercommon.c', line: 443,
};

export const PKCS12_CIPHERFINAL: QueuedError = {
  code: 0x11800074, library: 'PKCS12 routines', routine: 'PKCS12_pbe_crypt_ex', reason: 'pkcs12 cipherfinal error',
  file: '../crypto/pkcs12/p12_decr.c', line: 86, data: 'maybe wrong password',
};

export const KEY_SIZE_TOO_SMALL: QueuedError = {
  code: 0x1c8000ab, library: 'Provider routines', routine: 'rsa_gen_set_params', reason: 'key size too small',
  file: '../providers/implementations/keymgmt/rsa_kmgmt.c', line: 514,
};

export const SIGNATURE_KEYTYPE_UNSUPPORTED: QueuedError = {
  code: 0x03000096, library: 'digital envelope routines', routine: 'evp_pkey_signature_init',
  reason: 'operation not supported for this keytype', file: '../crypto/evp/signature.c', line: 529,
};

export const UI_INTERRUPTED: QueuedError = {
  code: 0x1400006b, library: 'UI routines', routine: 'UI_process', reason: 'processing error', file: '../crypto/ui/ui_lib.c', line: 544,
  data: 'while reading strings',
};

export const PEM_PASS_PHRASE_UNREADABLE: readonly QueuedError[] = [
  UI_INTERRUPTED,
  { code: 0x0480006d, library: 'PEM routines', routine: 'PEM_def_callback', reason: 'problems getting password', file: '../crypto/pem/pem_lib.c', line: 62 },
  { code: 0x07880109, library: 'common libcrypto routines', routine: 'do_ui_passphrase', reason: 'interrupted or cancelled', file: '../crypto/passphrase.c', line: 184 },
  { code: 0x1c80009f, library: 'Provider routines', routine: 'p8info_to_encp8', reason: 'unable to get passphrase', file: '../providers/implementations/encode_decode/encode_key2any.c', line: 116 },
];

export const NO_PASS_PHRASE: readonly QueuedError[] = [
  UI_INTERRUPTED,
  { code: 0x07880028, library: 'common libcrypto routines', routine: 'do_ui_passphrase', reason: 'UI lib', file: '../crypto/passphrase.c', line: 187 },
  { code: 0x1c80009f, library: 'Provider routines', routine: 'epki2pki_decode', reason: 'unable to get passphrase', file: '../providers/implementations/encode_decode/decode_epki2pki.c', line: 96 },
];

export function rsaError(code: number, routine: string, reason: string, file: string, line: number): QueuedError {
  return { code: 0x02000000 + code, library: 'rsa routines', routine, reason, file: `../crypto/rsa/${file}`, line };
}

export const PROVIDER_RSA_VERIFY: QueuedError = {
  code: 0x1c880004, library: 'Provider routines', routine: 'rsa_verify', reason: 'RSA lib',
  file: '../providers/implementations/signature/rsa_sig.c', line: 775,
};

export function digestNotAllowed(name: string): QueuedError {
  return {
    code: 0x1c8000ae, library: 'Provider routines', routine: 'rsa_setup_md', reason: 'digest not allowed',
    file: '../providers/implementations/signature/rsa_sig.c', line: 305, data: `digest=${name}`,
  };
}

export function fetchUnsupported(algorithm: string, properties: string): QueuedError {
  return {
    code: 0x0308010c, library: 'digital envelope routines', routine: 'inner_evp_generic_fetch', reason: 'unsupported',
    file: '../crypto/evp/evp_fetch.c', line: 349,
    data: `Global default library context, Algorithm (${algorithm}), Properties (${properties})`,
  };
}

export const DIGEST_INITIALIZATION: QueuedError = {
  code: 0x03000086, library: 'digital envelope routines', routine: 'evp_md_init_internal', reason: 'initialization error',
  file: '../crypto/evp/digest.c', line: 252,
};

export function controlNotSupported(name: string, value: string): QueuedError {
  return {
    code: 0x03000093, library: 'digital envelope routines', routine: 'default_fixup_args', reason: 'command not supported',
    file: '../crypto/evp/ctrl_params_translate.c', line: 582, data: `[action:2, state:4] name=${name}, value=${value}`,
  };
}

export function openFailed(path: string, mode: string, errno: Errno): readonly QueuedError[] {
  return [
    systemFailure(errno, 'BIO_new_file', BSS_FILE, 67, `calling fopen(${path}, ${mode})`),
    errno === 'ENOENT'
      ? { code: 0x10000080, library: 'BIO routines', routine: 'BIO_new_file', reason: 'no such file', file: BSS_FILE, line: 75 }
      : { code: 0x10080002, library: 'BIO routines', routine: 'BIO_new_file', reason: 'system lib', file: BSS_FILE, line: 77 },
  ];
}

export function readFilenameFailed(path: string, errno: Errno): readonly QueuedError[] {
  return [
    systemFailure(errno, 'file_ctrl', BSS_FILE, 297, `calling fopen(${path}, r)`),
    { code: 0x10080002, library: 'BIO routines', routine: 'file_ctrl', reason: 'system lib', file: BSS_FILE, line: 300 },
  ];
}

export const DIRECTORY_READ: readonly QueuedError[] = [
  systemFailure('EISDIR', 'file_read', BSS_FILE, 148, 'calling fread()'),
  { code: 0x10080002, library: 'BIO routines', routine: 'file_read', reason: 'system lib', file: BSS_FILE, line: 150 },
];

const STAT_FAILURES: ReadonlySet<Errno> = new Set<Errno>(['ENOENT', 'ENOTDIR', 'ELOOP']);

export function storeOpenFailed(path: string, errno: Errno): readonly QueuedError[] {
  return [
    UNREGISTERED_SCHEME,
    ...(STAT_FAILURES.has(errno)
      ? [systemFailure(errno, 'file_open', FILE_STORE, 269, `calling stat(${path})`)]
      : openFailed(path, 'rb', errno)),
  ];
}

function threadIdentifier(host: OpenSslHost): string {
  const random = bytesToHex(host.randomBytes(4)).toUpperCase();
  return `40${random[0]}7${random.slice(2)}7F0000`;
}

export function printErrors(host: OpenSslHost, errors: readonly QueuedError[]): string {
  const thread = threadIdentifier(host);
  return errors.map((error) => {
    const code = error.code.toString(16).toUpperCase().padStart(8, '0');
    return `${thread}:error:${code}:${error.library}:${error.routine}:${error.reason}:${error.file}:${error.line}:${error.data ?? ''}`;
  }).join('\n');
}

export function withErrors(host: OpenSslHost, message: string, errors: readonly QueuedError[]): string {
  const queue = errors.length === 0 ? '' : printErrors(host, errors);
  return [message, queue].filter((part) => part !== '').join('\n');
}

export function noStartLine(label: string): QueuedError {
  return {
    code: 0x0480006c, library: 'PEM routines', routine: 'get_name', reason: 'no start line',
    file: '../crypto/pem/pem_lib.c', line: 763, data: `Expecting: ${label}`,
  };
}

const checkedKeyError = (code: number, reason: string, line: number): QueuedError => ({
  code: 0x05800000 + code, library: 'x509 certificate routines', routine: 'X509_check_private_key', reason, file: '../crypto/x509/x509_cmp.c', line,
});

const DIFFERENT_KEY_TYPES: QueuedError = {
  code: 0x03000065, library: 'digital envelope routines', routine: 'evp_keymgmt_util_match', reason: 'different key types',
  file: '../crypto/evp/keymgmt_lib.c', line: 379,
};

export function keyMismatchErrors(left: { readonly algorithm: string }, right: { readonly algorithm: string }): readonly QueuedError[] {
  return left.algorithm === right.algorithm ? [checkedKeyError(0x74, 'key values mismatch', 405)] : [DIFFERENT_KEY_TYPES, checkedKeyError(0x73, 'key type mismatch', 408)];
}
