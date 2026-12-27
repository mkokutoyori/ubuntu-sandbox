import { bytesToFileText } from '@/crypto/encoding';
import { privateKeyBlob, publicKeyBlob, vaultedKey, type VaultLevel } from '@/network/pki/MicrosoftKey';
import type { PkiPrivateKey, PkiPublicKey } from '@/network/pki/PkiKeyPair';
import { LIBRARY, namedError } from './namedErrors';
import { fetchUnsupported, NO_PASS_PHRASE, printErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import type { CommandLine } from './OpenSslOptions';
import { providerIsActive } from './OpenSslProviders';

export const VAULT_PROMPT = 'Enter pass phrase for PVK:';

const UNABLE_TO_WRITE = 'unable to write key';
const PUBLIC_VAULT = 'PVK form impossible with public key input';
const CIPHER_MISSING = fetchUnsupported('RC4 : 37', '<null>');
const BAD_PASSWORD = namedError(LIBRARY.pem, 'bad password read', 'i2b_PVK', '../crypto/pem/pvkfmt.c', 1050);

const unsupportedComponents = ({ algorithm }: PkiPublicKey): QueuedError =>
  namedError(LIBRARY.pem, 'unsupported key components', algorithm === 'dsa' ? 'check_bitlen_dsa' : 'check_bitlen_rsa', '../crypto/pem/pvkfmt.c', algorithm === 'dsa' ? 709 : 659);

export type MicrosoftForm = 'blob' | 'vault';

export function microsoftForm(line: CommandLine): MicrosoftForm | null {
  const requested = line.value('outform') ?? '';
  return /^m/i.test(requested) ? 'blob' : /^pvk$/i.test(requested) ? 'vault' : null;
}

function vaultLevel(line: CommandLine): VaultLevel {
  const chosen = line.lastOf(['pvk-strong', 'pvk-weak', 'pvk-none']);
  return chosen === 'pvk-none' ? 'none' : chosen === 'pvk-weak' ? 'weak' : 'strong';
}

export interface WrittenKey {
  readonly privateKey: PkiPrivateKey | null;
  readonly publicKey: PkiPublicKey;
  readonly publicOnly: boolean;
  readonly passPhrase: string | null;
}

export function microsoftContent(host: OpenSslHost, line: CommandLine, form: MicrosoftForm, key: WrittenKey): { readonly content: string } | { readonly refusal: string } {
  const unwritable = (...errors: readonly QueuedError[]) => ({ refusal: errors.length === 0 ? UNABLE_TO_WRITE : `${UNABLE_TO_WRITE}\n${printErrors(host, errors)}` });
  const written = (bytes: Uint8Array | null) => (bytes === null ? unwritable(unsupportedComponents(key.publicKey)) : { content: bytesToFileText(bytes) });
  const { privateKey, passPhrase } = key;
  if (key.publicKey.pss !== undefined) return unwritable();
  if (form === 'blob') return written(key.publicOnly || privateKey === null ? publicKeyBlob(key.publicKey) : privateKeyBlob(privateKey));
  if (privateKey === null) return { refusal: PUBLIC_VAULT };
  if (key.publicOnly) return unwritable();
  const level = vaultLevel(line);
  if (privateKeyBlob(privateKey) === null) return written(null);
  if (level !== 'none' && passPhrase === null) return { refusal: `${VAULT_PROMPT}\n${UNABLE_TO_WRITE}\n${printErrors(host, [...NO_PASS_PHRASE.slice(0, 2), BAD_PASSWORD])}` };
  if (level !== 'none' && !providerIsActive('legacy')) return unwritable(CIPHER_MISSING);
  return written(vaultedKey(privateKey, { level, passPhrase: passPhrase ?? '' }, (length) => host.randomBytes(length)));
}
