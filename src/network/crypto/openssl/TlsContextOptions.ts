import type { PkiPrivateKey } from '@/network/pki/PkiKeyPair';
import type { X509Certificate } from '@/network/pki/X509Certificate';
import { PathValidation } from '@/network/pki/validation/PathValidation';
import { VERIFY_ERROR, verifyErrorText } from '@/network/pki/validation/verificationErrors';
import { applySslConfCommand, createSslConfState, type SslConfState } from '@/network/tls/legacy/sslConf';
import { configString, readConfiguration } from './OpenSslConfig';
import { OPENSSL_CONFIG_FILE } from './OpenSslConfigFile';
import { withErrors, type QueuedError } from './OpenSslErrorQueue';
import type { OpenSslHost } from './OpenSslHost';
import { loaded, refused, type Loaded } from './OpenSslIo';
import type { CommandLine } from './OpenSslOptions';
import type { TrustStore } from './OpenSslTrust';
import { CONFIGURATION_OPTIONS } from './TlsOptionTables';

const CONFIGURATION_NAMES: ReadonlySet<string> = new Set(CONFIGURATION_OPTIONS.flatMap((entry) => (entry.kind === 'option' ? [entry.name] : [])));

const sslError = (reason: number, routine: string, text: string, file: string, line: number, data?: string): QueuedError => ({
  code: 0x0a000000 + reason, library: 'SSL routines', routine, reason: text, file: `../ssl/${file}`, line, ...(data === undefined ? {} : { data }),
});

const COMMAND_ERRORS: Readonly<Record<string, readonly QueuedError[]>> = {
  cipher: [sslError(0xb9, 'SSL_CTX_set_cipher_list', 'no cipher match', 'ssl_lib.c', 2768)],
  ciphersuites: [sslError(0xb9, 'set_ciphersuites', 'no cipher match', 'ssl_ciph.c', 1325)],
};

export function configuredTls(host: OpenSslHost, line: CommandLine, server: boolean): Loaded<SslConfState> {
  const state = createSslConfState();
  for (const [name, value] of line.inOrder()) {
    if (!CONFIGURATION_NAMES.has(name)) continue;
    const outcome = applySslConfCommand(state, name, value, { mode: 'cmdline', server });
    if (outcome.ok) continue;
    return refused(withErrors(host, `Call to SSL_CONF_cmd(-${name}, ${value === '' ? '<NULL>' : value}) failed`, COMMAND_ERRORS[name] ?? []));
  }
  const section = line.value('ssl_config');
  return section === undefined ? loaded(state) : configuredFromSection(host, state, section, server);
}

function configuredFromSection(host: OpenSslHost, state: SslConfState, name: string, server: boolean): Loaded<SslConfState> {
  const unusable = (error: QueuedError): Loaded<never> => refused(withErrors(host, `Error using configuration "${name}"`, [error]));
  const file = readConfiguration(host, 's_client', OPENSSL_CONFIG_FILE);
  const config = file.ok ? file.value : null;
  const initialization = config === null ? undefined : configString(config, 'default', 'openssl_conf');
  const names = initialization === undefined || config === null ? undefined : configString(config, initialization, 'ssl_conf');
  const commands = config === null || names === undefined ? undefined : config.sections.get(config.sections.get(names)?.find(([entry]) => entry === name)?.[1] ?? '');
  if (commands === undefined) return unusable(sslError(0x71, 'ssl_do_config', 'invalid configuration name', 'ssl_mcnf.c', 43, `name=${name}`));
  for (const [command, value] of commands) {
    const outcome = applySslConfCommand(state, command, value, { mode: 'file', server });
    if (!outcome.ok) return unusable(sslError(0x180, 'ssl_do_config', 'bad value', 'ssl_mcnf.c', 81, `section=${name}, cmd=${command}, arg=${value}`));
  }
  return loaded(state);
}

export interface Credential {
  readonly chain: readonly X509Certificate[];
  readonly privateKey: PkiPrivateKey;
}

export function builtChain(host: OpenSslHost, certificate: X509Certificate, store: readonly X509Certificate[]): Loaded<readonly X509Certificate[]> {
  const { accepted, error, chain } = new PathValidation(certificate, { store, untrusted: [], lists: [] }, { now: host.now() }).validate();
  if (accepted && error === VERIFY_ERROR.OK) return loaded(chain.slice(1));
  return refused(withErrors(host, 'error building certificate chain', [
    sslError(0x86, 'ssl_build_cert_chain', 'certificate verify failed', 'ssl_cert.c', 912, `Verify error:${verifyErrorText(error)}`),
  ]));
}

export function chainFromStore(host: OpenSslHost, certificate: X509Certificate, { certificates }: TrustStore): readonly X509Certificate[] {
  return new PathValidation(certificate, { store: certificates, untrusted: [], lists: [] }, { now: host.now() }).validate().chain.slice(1);
}
