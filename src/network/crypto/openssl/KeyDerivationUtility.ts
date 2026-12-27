import { isRegisteredObjectName } from '@/network/pki/der/objectIdentifiers';
import { kdfAlgorithmNamed, type KdfAlgorithm } from './KdfAlgorithms';
import { LIBRARY, namedError, unsupportedCommand } from './namedErrors';
import { fetchUnsupported, SIGNATURE_KEYTYPE_UNSUPPORTED, type QueuedError } from './OpenSslErrorQueue';
import { ParameterRefusal, ProviderParameters } from './ProviderParameters';

const EXCHANGE_KDFS: ReadonlySet<string> = new Set(['hkdf', 'tls1-prf', 'scrypt', 'id-scrypt']);

const PROVIDER_NAMES: Readonly<Record<string, string>> = {
  md: 'digest', digest: 'digest', mode: 'mode', secret: 'secret', hexsecret: 'hexsecret', seed: 'seed', hexseed: 'hexseed', salt: 'salt', hexsalt: 'hexsalt',
  key: 'key', hexkey: 'hexkey', info: 'info', hexinfo: 'hexinfo', pass: 'pass', hexpass: 'hexpass', N: 'n', r: 'r', p: 'p', maxmem_bytes: 'maxmem_bytes',
};
const ACCUMULATED: ReadonlySet<string> = new Set(['seed', 'info']);

const NO_EXCHANGE: QueuedError = { ...SIGNATURE_KEYTYPE_UNSUPPORTED, routine: 'EVP_PKEY_derive_init_ex', file: '../crypto/evp/exchange.c', line: 363 };

export type DerivationChoice = { readonly algorithm: KdfAlgorithm } | { readonly unknown: string } | { readonly errors: readonly QueuedError[] };

export function exchangeKdfNamed(name: string): DerivationChoice {
  if (!isRegisteredObjectName(name)) return { unknown: `The given KDF "${name}" is unknown.` };
  const algorithm = EXCHANGE_KDFS.has(name.toLowerCase()) ? kdfAlgorithmNamed(name) : undefined;
  if (algorithm !== undefined) return { algorithm };
  return { errors: [name === 'RSA' ? NO_EXCHANGE : fetchUnsupported(`${name} : 0`, '<null>')] };
}

export function noKeySet(operation: string): QueuedError {
  const enciphers = operation === 'encrypt' || operation === 'decrypt';
  return enciphers ? namedError(LIBRARY.evp, 'no key set', 'evp_pkey_asym_cipher_init', '../crypto/evp/asymcipher.c', 46)
    : namedError(LIBRARY.evp, 'no key set', 'evp_pkey_signature_init', '../crypto/evp/signature.c', 419);
}

export interface NamedOption { readonly name: string; readonly value: string; readonly shown: string }

export type DerivationOutcome =
  | { readonly key: Uint8Array } | { readonly option: string; readonly errors: readonly QueuedError[] } | { readonly errors: readonly QueuedError[] };

function parameterName(algorithm: KdfAlgorithm, { name }: NamedOption): string | null {
  const own = PROVIDER_NAMES[name];
  return own !== undefined && own.replace(/^hex/, '') in algorithm.types ? own : null;
}

export function derivedWith(algorithm: KdfAlgorithm, options: readonly NamedOption[], length: number): DerivationOutcome {
  const settings: (readonly [string, string])[] = [];
  let derive = algorithm.configure(ProviderParameters.parse([], algorithm.types));
  for (const option of options) {
    const name = parameterName(algorithm, option);
    if (name === null) return { option: option.shown, errors: [unsupportedCommand(option.name, option.value)] };
    const field = name.replace(/^hex/, '');
    const replaced = settings.findIndex(([given]) => given.replace(/^hex/, '') === field);
    if (replaced >= 0 && !ACCUMULATED.has(field)) settings.splice(replaced, 1);
    settings.push([name, option.value]);
    try {
      derive = algorithm.configure(ProviderParameters.parse(settings.map((setting) => setting.join(':')), algorithm.types));
    } catch (error) {
      if (error instanceof ParameterRefusal) return { option: option.shown, errors: error.queue };
      throw error;
    }
  }
  try { return { key: derive(length) }; } catch (error) {
    if (error instanceof ParameterRefusal) return { errors: error.queue };
    throw error;
  }
}
