/**
 * SshConnectOptions — immutable bundle of parameters for ssh client connect.
 * SshConnectOptionsBuilder — Builder pattern for stepwise construction.
 *
 * Reference: DESIGN-SSH-SFTP.md section 3 + 6.3.
 */

import type { AuthMethodType } from './auth/ISshAuthMethod';
import { firstSshOption, sshFlag } from './SshClientOptions';
import { resolveAlgorithmDirectives } from './transport/SshAlgorithms';
import { parseRekeyLimit } from './transport/RekeyLimit';
import type { SshAlgorithmPreferences } from './transport/SshTransport';

export type StrictHostKeyChecking = 'yes' | 'no' | 'accept-new' | 'ask';

const STRICT_HOST_KEY_CHECKING_WORDS: Readonly<Record<string, StrictHostKeyChecking>> = {
  yes: 'yes', true: 'yes', no: 'no', false: 'no', off: 'no', ask: 'ask', 'accept-new': 'accept-new',
};

export function parseStrictHostKeyChecking(value: string | null | undefined): StrictHostKeyChecking | undefined {
  return value === undefined || value === null ? undefined : STRICT_HOST_KEY_CHECKING_WORDS[value.trim().toLowerCase()];
}

export type SuppliedPassword = string | (() => string);

export const OPENSSH_USERAUTH_METHODS: readonly AuthMethodType[] = ['publickey', 'keyboard-interactive', 'password'];

export const OPENSSH_DEFAULT_IDENTITY_FILES: readonly string[] = [
  'id_rsa', 'id_ecdsa', 'id_ecdsa_sk', 'id_ed25519', 'id_ed25519_sk', 'id_xmss', 'id_dsa',
];

export interface SshClientAuthentication {
  readonly preferred: readonly string[] | null;
  readonly publickey: boolean;
  readonly keyboardInteractive: boolean;
  readonly password: boolean;
  readonly batchMode: boolean;
  readonly passwordPrompts: number;
}

export const OPENSSH_CLIENT_AUTHENTICATION: SshClientAuthentication = Object.freeze({
  preferred: null,
  publickey: true,
  keyboardInteractive: true,
  password: true,
  batchMode: false,
  passwordPrompts: 3,
});

export function sshClientAuthentication(optionValues: readonly string[]): SshClientAuthentication {
  const flag = (name: string, fallback: boolean): boolean => {
    const value = firstSshOption(optionValues, name);
    return value === undefined ? fallback : sshFlag(value) ?? fallback;
  };
  const preferred = firstSshOption(optionValues, 'preferredauthentications');
  const prompts = Number.parseInt(firstSshOption(optionValues, 'numberofpasswordprompts') ?? '', 10);
  const defaults = OPENSSH_CLIENT_AUTHENTICATION;
  return Object.freeze({
    preferred: preferred === undefined ? null : Object.freeze(preferred.split(',').map((m) => m.trim()).filter(Boolean)),
    publickey: flag('pubkeyauthentication', defaults.publickey),
    keyboardInteractive: flag('kbdinteractiveauthentication', defaults.keyboardInteractive),
    password: flag('passwordauthentication', defaults.password),
    batchMode: flag('batchmode', defaults.batchMode),
    passwordPrompts: Number.isInteger(prompts) && prompts >= 0 ? prompts : defaults.passwordPrompts,
  });
}

export function sshClientAlgorithms(optionValues: readonly string[]): SshAlgorithmPreferences {
  const rekeyLimit = parseRekeyLimit(firstSshOption(optionValues, 'rekeylimit') ?? '');
  return {
    ...resolveAlgorithmDirectives({
      kex: firstSshOption(optionValues, 'kexalgorithms'),
      hostKey: firstSshOption(optionValues, 'hostkeyalgorithms'),
      ciphers: firstSshOption(optionValues, 'ciphers'),
      macs: firstSshOption(optionValues, 'macs'),
    }),
    ...(rekeyLimit === null ? {} : { rekeyLimit }),
  };
}

export interface SshConnectOptions {
  readonly host: string;
  readonly port: number;
  readonly user: string;
  readonly identityFiles: readonly string[];
  readonly certificateFiles: readonly string[];
  readonly revokedHostKeys?: string;
  readonly strictHostKeyChecking: StrictHostKeyChecking;
  readonly timeoutMs: number;
  readonly password?: SuppliedPassword;
  /** Mirrors OpenSSH `HashKnownHosts`. When `true`, new entries appended to
   *  `~/.ssh/known_hosts` use the `|1|<salt>|<hash>` shape. */
  readonly hashKnownHosts?: boolean;
  readonly knownHosts?: { readonly user: readonly string[]; readonly global: readonly string[] };
  /**
   * OpenSSH `-t` / `-T` / `-tt`. `'yes'` requests a PTY, `'force'` insists
   * even when stdin is not a TTY, `'no'` disables. `undefined` lets the
   * server pick the default (PTY for interactive, none for exec).
   */
  readonly requestTty?: 'yes' | 'no' | 'force';
  readonly authentication: SshClientAuthentication;
  readonly algorithms?: SshAlgorithmPreferences;
}

export class SshConnectOptionsBuilder {
  private _host?: string;
  private _user?: string;
  private _port = 22;
  private _identityFiles: string[] = [];
  private _certificateFiles: string[] = [];
  private _revokedHostKeys?: string;
  private _strict: StrictHostKeyChecking = 'ask';
  private _timeoutMs = 30_000;
  private _password?: SuppliedPassword;
  private _hashKnownHosts?: boolean;
  private _knownHosts?: { readonly user: readonly string[]; readonly global: readonly string[] };
  private _requestTty?: 'yes' | 'no' | 'force';
  private _authentication: SshClientAuthentication = OPENSSH_CLIENT_AUTHENTICATION;
  private _algorithms?: SshAlgorithmPreferences;

  static create(): SshConnectOptionsBuilder {
    return new SshConnectOptionsBuilder();
  }

  host(h: string): this {
    this._host = h;
    return this;
  }

  port(p: number): this {
    this._port = p;
    return this;
  }

  user(u: string): this {
    this._user = u;
    return this;
  }

  addIdentityFile(path: string): this {
    this._identityFiles.push(path);
    return this;
  }

  revokedHostKeys(path: string): this {
    this._revokedHostKeys = path;
    return this;
  }

  addCertificateFile(path: string): this {
    this._certificateFiles.push(path);
    return this;
  }

  strictHostKeyChecking(mode: StrictHostKeyChecking): this {
    this._strict = mode;
    return this;
  }

  timeoutMs(ms: number): this {
    this._timeoutMs = ms;
    return this;
  }

  password(pw: SuppliedPassword): this {
    this._password = pw;
    return this;
  }

  hashKnownHosts(yes: boolean): this {
    this._hashKnownHosts = yes;
    return this;
  }

  knownHosts(files: { readonly user: readonly string[]; readonly global: readonly string[] }): this {
    this._knownHosts = files;
    return this;
  }

  requestTty(mode: 'yes' | 'no' | 'force'): this {
    this._requestTty = mode;
    return this;
  }

  authentication(auth: SshClientAuthentication): this {
    this._authentication = auth;
    return this;
  }

  algorithms(preferences: SshAlgorithmPreferences): this {
    this._algorithms = preferences;
    return this;
  }

  build(): SshConnectOptions {
    if (!this._host) throw new Error('SshConnectOptions: host is required');
    if (!this._user) throw new Error('SshConnectOptions: user is required');
    return Object.freeze({
      host: this._host,
      port: this._port,
      user: this._user,
      identityFiles: Object.freeze([...this._identityFiles]),
      certificateFiles: Object.freeze([...this._certificateFiles]),
      ...(this._revokedHostKeys === undefined ? {} : { revokedHostKeys: this._revokedHostKeys }),
      strictHostKeyChecking: this._strict,
      timeoutMs: this._timeoutMs,
      password: this._password,
      hashKnownHosts: this._hashKnownHosts,
      knownHosts: this._knownHosts,
      requestTty: this._requestTty,
      authentication: this._authentication,
      algorithms: this._algorithms,
    });
  }
}
