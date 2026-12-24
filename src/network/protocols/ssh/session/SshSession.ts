/**
 * SshSession — Facade orchestrating host-key verification, authentication
 * and channel multiplexing on top of a TcpConnection.
 *
 * The state is a discriminated union; transition() replaces the value
 * rather than mutating fields, which keeps the lifecycle traceable.
 *
 * Reference: DESIGN-SSH-SFTP.md section 6.
 */

import { simulationNowMs } from '@/network/core/SystemClock';

import {
  decodeUserauthBanner, decodeUserauthFailure, decodeUserauthInfoRequest, encodeUserauthInfoResponse,
  encodeUserauthRequest, type UserauthMethodRequest,
} from '../auth/UserauthMessages';
import {
  SSH_MSG_USERAUTH_BANNER, SSH_MSG_USERAUTH_FAILURE, SSH_MSG_USERAUTH_INFO_REQUEST, SSH_MSG_USERAUTH_PK_OK,
  SSH_MSG_USERAUTH_SUCCESS,
} from '../transport/SshMessageNumbers';
import type { ISshLocalFs } from '../ISshLocalFs';
import type {
  TcpStream as TcpConnection,
  TcpConnector,
} from '@/network/tcp/types';
import { isDialFailure } from '@/network/tcp/types';
import {
  runUserauth,
  type UserauthIdentity,
  type UserauthInfoRequest,
  type UserauthOutcome,
  type UserauthPrompt,
  type UserauthReply,
  type UserauthTransport,
} from '../auth/ClientUserauth';
import { SshKeyPair } from '../SshKeyPair';
import type { AgentPort } from '../agent/AgentService';
import { serveAgentChannel } from '../agent/AgentService';
import { AGENT_CHANNEL_TYPE, agentSignatureFlags, type AgentIdentityEntry } from '../agent/AgentWire';
import { signUserauth, signWithAlgorithm, userauthSignatureAlgorithm, userauthSignedData } from '../auth/UserauthSignature';
import {
  SSH_CERT_TYPE_USER, certificateAlgorithmOf, certificateAuthorityRefusal, parseCertificateBlob, parseCertificateLine,
  type SshCertificate,
} from '../certificate/SshCertificate';
import { lineMatchesName, parseKnownHostsLines } from '../hostkey/KnownHostsLines';
import {
  keygenBlobDigest, keygenLoadPrivate, type SshPrivateKey, sshPublicKeyBlob, sshPublicKeyFromBlob, sshKeyTypeLabel,
} from '@/network/devices/linux/network/SshKeygenMaterial';
import { base64ToBytes, bytesToBase64 } from '@/crypto/encoding';
import type {
  ExecChannelOptions,
  ISshExecChannel,
  ISshSftpChannel,
  ISshShellChannel,
} from '../channels/ISshChannel';
import type { SftpChannelLaunch } from '../channels/SshSftpChannel';
import { SshChannelManager } from '../channels/SshChannelManager';
import type { IHostKeyVerificationStrategy } from '../hostkey/IHostKeyVerificationStrategy';
import { SshKnownHosts } from '../hostkey/SshKnownHosts';
import { createVerificationStrategy } from '../hostkey/VerificationStrategies';
import { type Result, err, ok, propagateErr } from '../Result';
import { OPENSSH_CLIENT_AUTHENTICATION, type SshClientAuthentication, type SshConnectOptions } from '../SshConnectOptions';
import { SshHostKey } from '../SshHostKey';
import {
  type ISshInteractionHandler,
  type SshConnectionInfo,
} from './ISshInteractionHandler';
import type { ISshSession } from './ISshSession';
import {
  type SshSessionState,
  authenticating,
  connected,
  connecting,
  disconnected,
  idle,
  verifyingHostKey,
} from './SshSessionState';
import {
  SshTransport, transportLink, type SshAlgorithmPreferences, type TransportLink, type SshTransportFailure,
} from '../transport/SshTransport';
import { SshConfig } from '../SshConfig';
import { parseRekeyLimit } from '../transport/RekeyLimit';
import { SshConnection, type ConnectionChannel, type SshOpenFailure } from '../connection/SshConnection';
import { channelAsStream } from '../connection/ChannelStream';
import { SSH_OPEN_ADMINISTRATIVELY_PROHIBITED } from '../transport/SshMessageNumbers';
import {
  decodeBoundPort, decodeForwardedTcpip, encodeDirectTcpip, encodeStringPayload, encodeTcpipForward,
} from '../connection/ChannelPayloads';
import { resolveAlgorithmDirectives } from '../transport/SshAlgorithms';
import { SSH_SERVER_IDENTIFICATION } from '../serverIdentification';
import type { NegotiatedAlgorithms } from '../transport/SshKexInit';
import { hostKeyChangedWarning } from '../hostkey/HostKeyChangedWarning';
import { knownHostsLineOf } from '../hostkey/KnownHostsText';
import { knownHostsRevocation, type PresentedHostKey } from '../hostkey/HostKeyRevocation';
import { checkRevocation, revocationFailureText } from '../certificate/RevocationFile';

export interface SshSessionDeps {
  readonly tcpConnector: TcpConnector;
  readonly vfs: ISshLocalFs;
  readonly localUser: string;
  readonly localUid: number;
  readonly localGid: number;
  readonly knownHostsPath: string;
  readonly localFileName?: (path: string) => string;
  readonly knownHostsRemovalHint?: boolean;
  readonly credentialless?: boolean;
  readonly interactionHandler: ISshInteractionHandler;
  readonly clientIdentification?: string;
  readonly clientExtInfo?: boolean;
  readonly agent?: AgentPort;
  readonly hostKeyAuthority?: (host: string, key: SshHostKey) => boolean;
}



const OPEN_FAILURE_REASONS: Readonly<Record<number, string>> = {
  1: 'administratively prohibited',
  2: 'connect failed',
  3: 'unknown channel type',
  4: 'resource shortage',
};

export const SSH_PASSWORD_PROMPTS = OPENSSH_CLIENT_AUTHENTICATION.passwordPrompts;


export interface ForwardedConnection {
  readonly originatorAddress: string;
  readonly originatorPort: number;
  accept(): TcpConnection;
  reject(reason: number, description: string): void;
}

export class SshSession implements ISshSession {
  private _state: SshSessionState = idle();
  private conn: TransportLink | null = null;
  private readonly remoteForwardAcceptors = new Map<number, (connection: ForwardedConnection) => void>();
  private connection: SshConnection | null = null;
  private sessionId: Uint8Array | null = null;
  private hostKeyBlob: Uint8Array | null = null;
  private presentedHostCertificate: SshCertificate | null = null;

  private channelManager = new SshChannelManager();
  private knownHosts: SshKnownHosts;

  constructor(private readonly deps: SshSessionDeps) {
    this.knownHosts = new SshKnownHosts(
      deps.vfs,
      deps.knownHostsPath,
      deps.localUid,
      deps.localGid,
    );
  }

  private fileName(path: string): string {
    return this.deps.localFileName?.(path) ?? path;
  }

  private knownHostsFor(opts: SshConnectOptions): SshKnownHosts {
    const files = opts.knownHosts;
    if (files === undefined) return this.knownHosts;
    return new SshKnownHosts(
      this.deps.vfs,
      files.user[0] ?? '',
      this.deps.localUid,
      this.deps.localGid,
      0o022,
      [...files.global, ...files.user],
    );
  }

  private clientAlgorithms(opts: SshConnectOptions): { algorithms?: SshAlgorithmPreferences } {
    const configPath = this.deps.knownHostsPath.replace(/known_hosts$/, 'config');
    const raw = this.deps.vfs.readFile(configPath);
    const entry = raw === null ? null : SshConfig.parse(raw).resolve(opts.host);
    const configuredRekeyLimit = entry?.rekeyLimit === undefined ? null : parseRekeyLimit(entry.rekeyLimit);
    const configured = entry === null ? {} : {
      ...resolveAlgorithmDirectives({
        kex: entry.kexAlgorithms, hostKey: entry.hostKeyAlgorithms, ciphers: entry.ciphers, macs: entry.macs,
      }),
      ...(configuredRekeyLimit === null ? {} : { rekeyLimit: configuredRekeyLimit }),
    };
    const merged = { ...configured, ...opts.algorithms };
    return Object.keys(merged).length === 0 ? {} : { algorithms: merged };
  }

  get state(): SshSessionState {
    return this._state;
  }

  get serverHostCertificate(): SshCertificate | null {
    return this.presentedHostCertificate;
  }

  get serverHostKeyBlob(): Uint8Array | null {
    return this.hostKeyBlob;
  }

  private peerIdentificationLine: string | null = null;
  private negotiatedAlgorithms: NegotiatedAlgorithms | null = null;

  get negotiated(): NegotiatedAlgorithms | null {
    return this.negotiatedAlgorithms;
  }

  get serverIdentification(): string | null {
    return this.peerIdentificationLine;
  }

  get isConnected(): boolean {
    return this._state.kind === 'connected';
  }

  private authenticatedWith: string | null = null;

  get authenticatedMethod(): string | null {
    return this.authenticatedWith;
  }

  get localEndpoint(): { readonly ip: string; readonly port: number } | null {
    return this.conn === null ? null : { ip: this.conn.localIp, port: this.conn.localPort };
  }

  async connect(
    opts: SshConnectOptions,
  ): Promise<Result<SshConnectionInfo>> {
    this.transition(connecting(opts.host, opts.port));

    const dialed = await this.deps.tcpConnector(opts.host, opts.port);
    if (!dialed || isDialFailure(dialed)) {
      const reason = isDialFailure(dialed) ? dialed.dialFailed : 'refused';
      this.transition(disconnected(
        reason === 'timeout' ? 'connection timed out'
          : reason === 'unreachable' ? 'network is unreachable'
            : 'connection refused'));
      return err({
        kind: reason === 'timeout' ? 'CONNECTION_TIMEOUT'
          : reason === 'unreachable' ? 'CONNECTION_UNREACHABLE'
            : 'CONNECTION_REFUSED',
        host: opts.host,
        port: opts.port,
      });
    }
    dialed.setNoDelay?.(true);
    const transport = new SshTransport(dialed, {
      role: 'client',
      identification: this.deps.clientIdentification ?? SSH_SERVER_IDENTIFICATION,
      ...this.clientAlgorithms(opts),
      ...(this.deps.clientExtInfo === undefined ? {} : { extInfo: this.deps.clientExtInfo }),
    });
    const established = await transport.established;
    if ('kind' in established) {
      this.transition(disconnected('key exchange failed'));
      dialed.close();
      return err({
        kind: 'KEX_FAILED', host: opts.host, port: opts.port,
        message: kexFailureMessage(established, opts.host, opts.port),
      });
    }
    this.sessionId = established.sessionId;
    const presentedCertificate = parseCertificateBlob(established.hostKeyBlob);
    const plainHostKeyBlob = presentedCertificate === null ? established.hostKeyBlob : sshPublicKeyBlob(presentedCertificate.subject);
    this.hostKeyBlob = plainHostKeyBlob;
    this.presentedHostCertificate = presentedCertificate;
    this.peerIdentificationLine = established.peerIdentification.line;
    this.negotiatedAlgorithms = established.algorithms;
    const conn = transportLink(transport, dialed);
    this.conn = conn;
    this.connection = new SshConnection(transport);
    this.acceptForwardedConnections(this.connection, conn);

    const hostKey = SshHostKey.fromFiles(
      bytesToBase64(plainHostKeyBlob),
      '',
      sshPublicKeyFromBlob(plainHostKeyBlob)!.algorithm,
    );

    const revocation = this.hostKeyRevocationLines(opts, { plainBlob: plainHostKeyBlob, certificate: presentedCertificate });
    for (const line of revocation.lines) this.deps.interactionHandler.showWarning(line);
    if (revocation.fatal) {
      this.transition(disconnected('host key revoked'));
      conn.abandon();
      this.conn = null;
      return err({ kind: 'HOST_KEY_REJECTED', host: opts.host, fingerprint: hostKey.fingerprint.toString() });
    }

    const certificateTrusted = presentedCertificate !== null && this.hostCertificateTrusted(opts, presentedCertificate);
    const verifyResult = certificateTrusted ? ok(undefined) : await this.doHostKeyCheck(opts.host, hostKey, opts);
    if (!verifyResult.ok) {
      this.transition(disconnected('host key rejected'));
      conn.abandon();
      this.conn = null;
      return propagateErr(verifyResult);
    }

    this.transition(authenticating(opts.user, opts.host, 3));
    const authResult = await this.doAuthenticate(opts.user, transport, opts);
    if (!authResult.ok) {
      this.transition(disconnected('authentication failed'));
      conn.abandon();
      this.conn = null;
      return propagateErr(authResult);
    }

    // Follow our own transport from here on. A session that does not
    // notice its socket dying reports itself connected forever, which
    // pushes every consumer into probing with a fresh handshake just to
    // find out — and that is what made a remote log an accept/close
    // pair per command.
    conn.onClose((reason) => {
      if (this._state.kind === 'connected') {
        this.transition(disconnected(reason || 'connection closed'));
      }
      this.conn = null;
    });

    const sessionId = `${opts.user}@${opts.host}:${opts.port}#${simulationNowMs()}`;
    this.transition(connected(opts.user, opts.host, sessionId));

    const info: SshConnectionInfo = {
      host: opts.host,
      user: opts.user,
      port: opts.port,
      sessionId,
      hostFingerprint: hostKey.fingerprint,
      connectedAt: simulationNowMs(),
    };
    this.deps.interactionHandler.onConnected(info);
    return ok(info);
  }

  openShellChannel(options?: { readonly forwardAgent?: boolean }): Result<ISshShellChannel> {
    if (!this.connection || !this.isConnected) {
      return err({ kind: 'NOT_AUTHENTICATED' });
    }
    const channel: ISshShellChannel = this.channelManager.openShell(this.connection, options?.forwardAgent === true);
    return ok(channel);
  }

  openExecChannel(command: string, options?: ExecChannelOptions): Result<ISshExecChannel> {
    if (!this.connection || !this.isConnected) {
      return err({ kind: 'NOT_AUTHENTICATED' });
    }
    const channel: ISshExecChannel = this.channelManager.openExec(
      this.connection,
      command,
      options,
    );
    return ok(channel);
  }

  openSftpChannel(launch?: SftpChannelLaunch): Result<ISshSftpChannel> {
    if (!this.connection || !this.isConnected) {
      return err({ kind: 'NOT_AUTHENTICATED' });
    }
    const channel: ISshSftpChannel = this.channelManager.openSftp(this.connection, launch);
    return ok(channel);
  }

  openExecStream(command: string): Promise<ConnectionChannel | null> {
    const connection = this.connection;
    if (!connection || !this.isConnected) return Promise.resolve(null);
    const channel = connection.beginOpen('session');
    return new Promise((resolve) => {
      channel.whenOpened((failure) => {
        if (failure !== null) {
          resolve(null);
          return;
        }
        void channel.request('exec', encodeStringPayload(command), true).then((accepted) => resolve(accepted ? channel : null));
      });
    });
  }

  openDirectTcpip(host: string, port: number): Promise<Result<TcpConnection>> {
    const connection = this.connection;
    const conn = this.conn;
    if (!connection || !conn || !this.isConnected) return Promise.resolve(err({ kind: 'NOT_AUTHENTICATED' }));
    return connection.openChannel('direct-tcpip', encodeDirectTcpip({
      host, port, originatorAddress: conn.localIp, originatorPort: conn.localPort,
    })).then(
      (channel) => ok(channelAsStream(channel, {
        localIp: conn.localIp, localPort: conn.localPort, remoteIp: host, remotePort: port,
      })),
      (failure: SshOpenFailure) => err({
        kind: 'CHANNEL_ERROR', channelId: 0,
        message: `${OPEN_FAILURE_REASONS[failure.reason] ?? `reason ${failure.reason}`}: ${failure.description}`,
      }),
    );
  }

  requestRemoteForwardNow(
    bindAddress: string, port: number, accept: (connection: ForwardedConnection) => void,
    onResult: (result: Result<number>) => void,
  ): void {
    const connection = this.connection;
    if (!connection || !this.isConnected) {
      onResult(err({ kind: 'NOT_AUTHENTICATED' }));
      return;
    }
    connection.sendGlobalRequest('tcpip-forward', encodeTcpipForward({ address: bindAddress, port }), (success, reply) => {
      if (!success) {
        onResult(err({ kind: 'CHANNEL_ERROR', channelId: 0, message: 'remote port forwarding failed' }));
        return;
      }
      const bound = port === 0 ? decodeBoundPort(reply) ?? port : port;
      this.remoteForwardAcceptors.set(bound, accept);
      onResult(ok(bound));
    });
  }

  requestRemoteForward(
    bindAddress: string, port: number, accept: (connection: ForwardedConnection) => void,
  ): Promise<Result<number>> {
    return new Promise((resolve) => this.requestRemoteForwardNow(bindAddress, port, accept, resolve));
  }

  async cancelRemoteForward(bindAddress: string, port: number): Promise<void> {
    this.remoteForwardAcceptors.delete(port);
    await this.connection?.globalRequest('cancel-tcpip-forward', encodeTcpipForward({ address: bindAddress, port }), true);
  }

  forwardAgent(agent: AgentPort): void {
    this.connection?.onChannelOpen(AGENT_CHANNEL_TYPE, (incoming) => serveAgentChannel(incoming.accept(), agent));
  }

  disconnect(): void {
    this.remoteForwardAcceptors.clear();
    this.channelManager.closeAll();
    this.connection?.closeAll();
    this.connection = null;
    this.conn?.close();
    this.conn = null;
    this.transition(disconnected('client disconnected'));
  }

  // ─── private ────────────────────────────────────────────────────────

  private acceptForwardedConnections(connection: SshConnection, conn: TransportLink): void {
    connection.onChannelOpen('forwarded-tcpip', (incoming) => {
      const target = decodeForwardedTcpip(incoming.payload);
      const accept = target === null ? undefined : this.remoteForwardAcceptors.get(target.connectedPort);
      if (target === null || accept === undefined) {
        incoming.reject(SSH_OPEN_ADMINISTRATIVELY_PROHIBITED, 'open failed');
        return;
      }
      accept({
        originatorAddress: target.originatorAddress,
        originatorPort: target.originatorPort,
        accept: () => channelAsStream(incoming.accept(), {
          localIp: conn.localIp, localPort: conn.localPort,
          remoteIp: target.originatorAddress, remotePort: target.originatorPort,
        }),
        reject: (reason, description) => incoming.reject(reason, description),
      });
    });
  }

  private readonly disconnectListeners = new Set<() => void>();

  onDisconnected(listener: () => void): void {
    this.disconnectListeners.add(listener);
  }

  private transition(next: SshSessionState): void {
    const wasDisconnected = this._state.kind === 'disconnected';
    this._state = next;
    if (next.kind !== 'disconnected' || wasDisconnected) return;
    for (const listener of [...this.disconnectListeners]) listener();
  }

  private hostKeyRevocationLines(
    opts: SshConnectOptions, presented: PresentedHostKey,
  ): { readonly lines: string[]; readonly fatal: boolean } {
    if (opts.revokedHostKeys !== undefined) {
      const key = presented.certificate ?? sshPublicKeyFromBlob(presented.plainBlob);
      const verdict = key === null ? { kind: 'ok' as const } : checkRevocation(this.deps.vfs.readFile(opts.revokedHostKeys), key);
      if (key !== null && verdict.kind !== 'ok') {
        return { lines: [revocationFailureText('Host key', this.fileName(opts.revokedHostKeys), key, verdict)], fatal: true };
      }
    }
    const strict = opts.strictHostKeyChecking !== 'no';
    const marked = knownHostsRevocation(this.knownHostsFor(opts).texts(), opts.host, presented, strict);
    if (marked === null) return { lines: [], fatal: false };
    return { lines: marked, fatal: strict };
  }

  private hostCertificateTrusted(opts: SshConnectOptions, certificate: SshCertificate): boolean {
    const authority = bytesToBase64(sshPublicKeyBlob(certificate.caKey));
    const listed = this.knownHostsFor(opts).texts().some((text) => parseKnownHostsLines(text).some((line) => (
      line.marker === 'ca' && line.keyBlob === authority && lineMatchesName(line, opts.host)
    )));
    if (!listed) return false;
    const refusal = certificateAuthorityRefusal(certificate, {
      wantHost: true, requirePrincipal: false, wildcardPattern: false,
      verifyTime: BigInt(Math.floor(simulationNowMs() / 1000)), name: opts.host,
    });
    if (refusal !== null) {
      this.deps.interactionHandler.showWarning(refusal);
      return false;
    }
    if (certificate.critical.length > 0) {
      this.deps.interactionHandler.showWarning(`Certificate for ${opts.host} contains unsupported critical options(s)`);
      return false;
    }
    return true;
  }

  private async doHostKeyCheck(
    host: string,
    key: SshHostKey,
    opts: SshConnectOptions,
  ): Promise<Result<void>> {
    if (this.deps.hostKeyAuthority !== undefined) {
      if (this.deps.hostKeyAuthority(host, key)) return ok(undefined);
      this.deps.interactionHandler.showWarning('Host key verification failed.');
      return err({ kind: 'HOST_KEY_REJECTED', host, fingerprint: key.fingerprint.toString() });
    }
    const strategy: IHostKeyVerificationStrategy = createVerificationStrategy(
      opts.strictHostKeyChecking,
    );
    const knownHosts = this.knownHostsFor(opts);
    const store = knownHosts.load();
    const decision = strategy.verify(host, key, store);

    switch (decision.action) {
      case 'accept_silent':
        return ok(undefined);

      case 'accept_and_save':
        knownHosts.addHost(host, key, { hashed: opts.hashKnownHosts });
        this.deps.interactionHandler.showInfo(
          `Warning: Permanently added '${host}' (${sshKeyTypeLabel(key.algorithm)}) to the list of known hosts.`,
        );
        return ok(undefined);

      case 'prompt': {
        this.transition(verifyingHostKey(host, decision.fingerprint));
        const reply =
          await this.deps.interactionHandler.promptHostKeyConfirmation(
            host,
            decision.fingerprint,
            sshKeyTypeLabel(key.algorithm),
          );
        switch (reply.kind) {
          case 'yes':
            knownHosts.addHost(host, key, { hashed: opts.hashKnownHosts });
            this.deps.interactionHandler.showInfo(
              `Warning: Permanently added '${host}' (${sshKeyTypeLabel(key.algorithm)}) to the list of known hosts.`,
            );
            return ok(undefined);
          case 'fingerprint':
            // SSH-01-R6: accept silently when the user types the exact
            // fingerprint, but do NOT persist to known_hosts.
            if (reply.value === decision.fingerprint) return ok(undefined);
            return err({
              kind: 'HOST_KEY_REJECTED',
              host,
              fingerprint: decision.fingerprint,
            });
          case 'no':
            return err({
              kind: 'HOST_KEY_REJECTED',
              host,
              fingerprint: decision.fingerprint,
            });
        }
      }

      case 'refuse_unknown':
        this.deps.interactionHandler.showWarning(
          `No ${sshKeyTypeLabel(key.algorithm)} host key is known for ${host} and you have requested strict checking.`,
        );
        return err({
          kind: 'HOST_KEY_REJECTED',
          host,
          fingerprint: key.fingerprint.toString(),
        });

      case 'reject': {
        const knownHostsPath = opts.knownHosts?.user[0] ?? this.deps.knownHostsPath;
        this.deps.interactionHandler.showWarning(hostKeyChangedWarning({
          host,
          keyTypeLabel: sshKeyTypeLabel(key.algorithm),
          fingerprint: key.fingerprint.toString(),
          knownHostsPath: this.fileName(knownHostsPath),
          line: knownHostsLineOf(this.deps.vfs.readFile(knownHostsPath) ?? '', host),
          removalHint: this.deps.knownHostsRemovalHint ?? true,
        }));
        const known = store.get(host);
        return err({
          kind: 'HOST_KEY_CHANGED',
          host,
          expected: known?.fingerprint.toString() ?? '',
          got: key.fingerprint.toString(),
        });
      }
    }
  }

  private async doAuthenticate(
    user: string,
    transport: SshTransport,
    opts: SshConnectOptions,
  ): Promise<Result<void>> {
    const handler = this.deps.interactionHandler;
    const suppliedOnce = opts.password !== undefined || handler.canPromptAgain?.() === false;
    let answersGiven = 0;
    let promptsLeft = 0;
    const answer = (ask: () => Promise<string>): Promise<string> => {
      answersGiven++;
      const supplied = opts.password;
      if (supplied === undefined) return ask();
      return Promise.resolve(typeof supplied === 'function' ? supplied() : supplied);
    };
    let closed = false;
    const offClosed = transport.onClose(() => { closed = true; });
    const outcome = await runUserauth(this.userauthTransport(transport, user, () => closed), {
      authentication: opts.authentication,
      identities: await this.userauthIdentities(opts, user),
      interactive: this.deps.credentialless !== true,
      trace: (line) => { this.authTraceLines.push(`debug1: ${line}`); },
    }, {
      canAnswer: () => {
        if (!suppliedOnce || answersGiven === 0) return true;
        promptsLeft = opts.authentication.passwordPrompts - answersGiven;
        return false;
      },
      password: () => answer(() => handler.promptPassword(user, opts.host)),
      keyboardInteractive: ({ prompt, echo }) => answer(() => {
        const shown = `(${user}@${opts.host}) ${prompt}`;
        return handler.promptKeyboardInteractive?.(shown, echo) ?? handler.promptPassword(user, opts.host);
      }),
      retry: () => handler.showAuthFailure?.(user, opts.host),
      inform: (text) => handler.showInfo(text),
    }).finally(() => offClosed?.());
    if (outcome.kind === 'success') {
      this.authenticatedWith = outcome.method ?? 'none';
      return ok(undefined);
    }
    handler.showWarning(userauthFailureLines(outcome, user, opts.host, opts.port));
    return err({
      kind: 'AUTH_FAILED', user, attemptsLeft: promptsLeft,
      ...(outcome.kind === 'denied' ? { methods: outcome.methods } : {}),
    });
  }

  private readonly authTraceLines: string[] = [];

  get authTrace(): readonly string[] {
    return this.authTraceLines;
  }

  private identityLabel(source: string, publicKeyText: string, algorithm: string): string {
    return `${source} ${sshKeyTypeLabel(algorithm)} ${keygenBlobDigest(publicKeyText, 'sha256') ?? ''}`;
  }

  private async userauthIdentities(opts: SshConnectOptions, user: string): Promise<UserauthIdentity[]> {
    const identities: UserauthIdentity[] = [];
    const offered = new Set<string>();
    const agent = this.deps.agent;
    const agentEntries = agent === undefined ? [] : await agent.identities();
    for (const path of opts.certificateFiles) identities.push(...this.explicitCertificateIdentities(path, opts, user, agentEntries));
    for (const entry of agentEntries) {
      const publicKey = sshPublicKeyFromBlob(entry.blob);
      if (publicKey === null) continue;
      const algorithm = userauthSignatureAlgorithm(publicKey);
      const encoded = bytesToBase64(entry.blob);
      offered.add(encoded);
      identities.push({
        label: `${this.identityLabel(entry.comment, encoded, publicKey.algorithm)} agent`,
        algorithm,
        publicKey: encoded,
        sign: async () => {
          if (this.sessionId === null || agent === undefined) return null;
          const signature = await agent.sign(
            entry.blob, userauthSignedData(this.sessionId, user, algorithm, entry.blob), agentSignatureFlags(algorithm),
          );
          return signature === null ? null : bytesToBase64(signature);
        },
      });
    }
    if (opts.certificateFiles.length === 0) {
      for (const path of opts.identityFiles) identities.push(...this.certificateIdentities(path, user));
    }
    for (const path of opts.identityFiles) {
      const pair = SshKeyPair.fromVfs(this.deps.vfs, path);
      if (!pair.ok) continue;
      let blob: Uint8Array;
      try { blob = base64ToBytes(pair.value.publicKeyContent); } catch { continue; }
      const publicKey = sshPublicKeyFromBlob(blob);
      if (publicKey === null) continue;
      if (offered.has(pair.value.publicKeyContent)) continue;
      const algorithm = userauthSignatureAlgorithm(publicKey);
      identities.push({
        label: this.identityLabel(this.fileName(path), pair.value.publicKeyContent, publicKey.algorithm),
        algorithm,
        publicKey: pair.value.publicKeyContent,
        sign: () => this.signUserauthRequest(path, user, algorithm, blob, opts.authentication),
      });
    }
    return identities;
  }

  private explicitCertificateIdentities(
    certificatePath: string, opts: SshConnectOptions, user: string, agentEntries: readonly AgentIdentityEntry[],
  ): UserauthIdentity[] {
    const text = this.deps.vfs.readFile(certificatePath);
    const parsed = text === null ? null : parseCertificateLine(text.split('\n')[0] ?? '');
    if (parsed === null || parsed.certificate.type !== SSH_CERT_TYPE_USER) return [];
    const { certificate } = parsed;
    const subjectBlob = sshPublicKeyBlob(certificate.subject);
    const subject = bytesToBase64(subjectBlob);
    const plainAlgorithm = userauthSignatureAlgorithm(certificate.subject);
    const algorithm = certificateAlgorithmOf(plainAlgorithm);
    const encoded = bytesToBase64(certificate.blob);
    const privatePath = opts.identityFiles.find((path) => {
      const pair = SshKeyPair.fromVfs(this.deps.vfs, path);
      return pair.ok && pair.value.publicKeyContent === subject;
    });
    const agent = this.deps.agent;
    const agentEntry = agentEntries.find((entry) => bytesToBase64(entry.blob) === subject);
    const sign = privatePath !== undefined
      ? () => this.signCertificateRequest(privatePath, user, algorithm, plainAlgorithm, certificate.blob, subjectBlob)
      : agent !== undefined && agentEntry !== undefined
        ? async () => {
          if (this.sessionId === null) return null;
          const signature = await agent.sign(
            agentEntry.blob, userauthSignedData(this.sessionId, user, algorithm, certificate.blob), agentSignatureFlags(plainAlgorithm),
          );
          return signature === null ? null : bytesToBase64(signature);
        }
        : () => {
          this.deps.interactionHandler.showWarning(`Load key "${this.fileName(certificatePath)}": invalid format`);
          return null;
        };
    return [{
      label: `${this.fileName(certificatePath)} ${sshKeyTypeLabel(certificate.subject.algorithm)}-CERT ${keygenBlobDigest(encoded, 'sha256') ?? ''} explicit`,
      algorithm,
      publicKey: encoded,
      sign,
    }];
  }

  private certificateIdentities(identityPath: string, user: string): UserauthIdentity[] {
    const certificatePath = `${identityPath}-cert.pub`;
    const text = this.deps.vfs.readFile(certificatePath);
    const parsed = text === null ? null : parseCertificateLine(text.split('\n')[0] ?? '');
    if (parsed === null || parsed.certificate.type !== SSH_CERT_TYPE_USER) return [];
    const { certificate } = parsed;
    const plainAlgorithm = userauthSignatureAlgorithm(certificate.subject);
    const algorithm = certificateAlgorithmOf(plainAlgorithm);
    const encoded = bytesToBase64(certificate.blob);
    return [{
      label: `${this.fileName(certificatePath)} ${sshKeyTypeLabel(certificate.subject.algorithm)}-CERT ${keygenBlobDigest(encoded, 'sha256') ?? ''} explicit`,
      algorithm,
      publicKey: encoded,
      sign: () => this.signCertificateRequest(identityPath, user, algorithm, plainAlgorithm, certificate.blob, sshPublicKeyBlob(certificate.subject)),
    }];
  }

  private async signCertificateRequest(
    path: string, user: string, algorithm: string, plainAlgorithm: string, certificateBlob: Uint8Array, subjectBlob: Uint8Array,
  ): Promise<string | null> {
    const handler = this.deps.interactionHandler;
    const key = await this.loadIdentityFile(path, OPENSSH_CLIENT_AUTHENTICATION);
    if (key === null) return null;
    if (bytesToBase64(sshPublicKeyBlob(key)) !== bytesToBase64(subjectBlob)) {
      handler.showWarning(`identity_sign: private key ${this.fileName(path)} contents do not match public`);
      return null;
    }
    if (this.sessionId === null) return null;
    return bytesToBase64(signWithAlgorithm(key, plainAlgorithm, userauthSignedData(this.sessionId, user, algorithm, certificateBlob)));
  }

  private async signUserauthRequest(
    path: string, user: string, algorithm: string, blob: Uint8Array, authentication: SshClientAuthentication,
  ): Promise<string | null> {
    const handler = this.deps.interactionHandler;
    const key = await this.loadIdentityFile(path, authentication);
    if (key === null) return null;
    if (bytesToBase64(sshPublicKeyBlob(key)) !== bytesToBase64(blob)) {
      handler.showWarning(`identity_sign: private key ${this.fileName(path)} contents do not match public`);
      return null;
    }
    if (this.sessionId === null) return null;
    return bytesToBase64(signUserauth(key, userauthSignedData(this.sessionId, user, algorithm, blob)));
  }

  private async loadIdentityFile(path: string, authentication: SshClientAuthentication): Promise<SshPrivateKey | null> {
    const handler = this.deps.interactionHandler;
    const material = this.deps.vfs.readFile(path) ?? '';
    const prompt = `Enter passphrase for key '${this.fileName(path).slice(0, 100)}': `;
    for (let attempt = 0; attempt <= authentication.passwordPrompts; attempt++) {
      const passphrase = attempt === 0 ? '' : await (handler.promptPassphrase?.(prompt) ?? Promise.resolve(''));
      if (attempt > 0 && passphrase === '') return null;
      const loaded = keygenLoadPrivate(material, passphrase);
      if (loaded.kind === 'key') return loaded.key;
      if (loaded.kind === 'encrypted' || loaded.kind === 'wrong-passphrase') {
        if (authentication.batchMode) return null;
        continue;
      }
      handler.showWarning(`Load key "${this.fileName(path)}": ${loaded.kind === 'unsupported-cipher' ? 'key encrypted using unsupported cipher' : 'invalid format'}`);
      return null;
    }
    return null;
  }

  private userauthTransport(transport: SshTransport, user: string, closed: () => boolean): UserauthTransport {
    const handler = this.deps.interactionHandler;
    return {
      request: (method, fields, onInfoRequest) => new Promise<UserauthReply>((resolve) => {
        if (closed()) {
          resolve({ kind: 'closed' });
          return;
        }
        let settled = false;
        const finish = (reply: UserauthReply): void => {
          if (settled) return;
          settled = true;
          offMessage();
          offClose();
          resolve(reply);
        };
        const offMessage = transport.onMessage((payload) => {
          const type = payload[0];
          if (type === SSH_MSG_USERAUTH_BANNER) {
            const text = decodeUserauthBanner(payload);
            if (text) handler.showInfo(text.replace(/\r?\n$/, ''));
          } else if (type === SSH_MSG_USERAUTH_SUCCESS) {
            finish({ kind: 'success' });
          } else if (type === SSH_MSG_USERAUTH_FAILURE) {
            const failure = decodeUserauthFailure(payload);
            finish({ kind: 'failure', methods: failure?.methods ?? '', partial: failure?.partialSuccess === true });
          } else if (type === SSH_MSG_USERAUTH_PK_OK && method === 'publickey') {
            finish({ kind: 'pk_ok' });
          } else if (type === SSH_MSG_USERAUTH_INFO_REQUEST && method === 'keyboard-interactive') {
            const request = decodeUserauthInfoRequest(payload);
            if (request === null) return;
            void Promise.resolve(onInfoRequest?.(request) ?? null).then((responses) => {
              if (!settled) transport.send(encodeUserauthInfoResponse(responses ?? []));
            });
          }
        });
        const offClose = transport.onClose(() => {
          const received = transport.peerDisconnect;
          finish(received ? { kind: 'disconnect', reason: received.description } : { kind: 'closed' });
        });
        transport.send(encodeUserauthRequest(user, userauthMethodRequest(method, fields)));
      }),
    };
  }
}

function userauthMethodRequest(method: string, fields: Readonly<Record<string, unknown>>): UserauthMethodRequest {
  if (method === 'password') return { method, password: String(fields.password ?? '') };
  if (method === 'keyboard-interactive') return { method, submethods: String(fields.devices ?? '') };
  if (method === 'publickey') {
    return {
      method,
      algorithm: String(fields.algorithm ?? ''),
      publicKeyBlob: base64ToBytes(String(fields.publicKey ?? '')),
      ...(typeof fields.signature === 'string' ? { signature: base64ToBytes(fields.signature) } : {}),
    };
  }
  return { method };
}

function userauthFailureLines(
  outcome: Exclude<UserauthOutcome, { kind: 'success' }>, user: string, host: string, port: number,
): string {
  if (outcome.kind === 'denied') return `${user}@${host}: Permission denied (${outcome.methods}).`;
  if (outcome.kind === 'closed') return `Connection closed by ${host} port ${port}`;
  return receivedDisconnectLines(host, port, outcome.reason);
}

export function receivedDisconnectLines(host: string, port: number, reason: string): string {
  return `Received disconnect from ${host} port ${port}:2: ${reason}\nDisconnected from ${host} port ${port}`;
}

function kexFailureMessage(failure: SshTransportFailure, host: string, port: number): string {
  if (failure.kind === 'negotiation') return `Unable to negotiate with ${host} port ${port}: ${failure.message}`;
  if (failure.kind === 'disconnect') {
    return `Received disconnect from ${host} port ${port}:${failure.disconnect?.reason ?? 0}: ${failure.message}\n`
      + `Disconnected from ${host} port ${port}`;
  }
  if (failure.kind === 'closed') {
    return failure.identified
      ? `Connection closed by ${host} port ${port}`
      : `kex_exchange_identification: Connection closed by remote host\nConnection closed by ${host} port ${port}`;
  }
  const fatal = `ssh_dispatch_run_fatal: Connection to ${host} port ${port}: ${failure.message}`;
  return failure.log ? `${failure.log}\n${fatal}` : fatal;
}
