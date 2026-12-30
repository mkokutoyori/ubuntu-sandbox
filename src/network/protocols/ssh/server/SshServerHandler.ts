/**
 * SshServerHandler — server-side endpoint registered on TCP port 22.
 *
 * Orchestrates the protocol negotiation, authentication and channel dispatch.
 * Depends only on ISshServerContext (Linux/Windows adapters provide it).
 *
 * Reference: DESIGN-SSH-SFTP.md section 8.
 */

import { endedLine } from '@/network/core/EndedLine';
import { RequiredAuthentication } from './RequiredAuthentication';
import { ChannelAgentPort, type AgentPort } from '../agent/AgentService';
import { AGENT_CHANNEL_TYPE, AGENT_FORWARDING_REQUEST } from '../agent/AgentWire';
import { simulationNowMs } from '@/network/core/SystemClock';

import {
  USERAUTH_SUCCESS, decodeUserauthInfoResponse, decodeUserauthRequest, encodeUserauthBanner,
  encodeUserauthFailure, encodeUserauthInfoRequest, encodeUserauthPkOk, type UserauthRequest,
} from '../auth/UserauthMessages';
import {
  SSH_DISCONNECT_PROTOCOL_ERROR, SSH_MSG_USERAUTH_INFO_RESPONSE, SSH_MSG_USERAUTH_REQUEST,
} from '../transport/SshMessageNumbers';
import type { TcpStream as TcpConnection } from '@/network/tcp/types';
import { TimerSet } from '@/events/TimerSet';
import { getDefaultScheduler } from '@/events/Scheduler';
import type { AccountLifecycleVerdict, AskKeyboardInteractive, SshPeer } from '../auth/ISshAuthMethod';
import { PermissionCheckingFSDecorator } from '../sftp/PermissionCheckingFSDecorator';
import { SftpWireSession } from '../sftp/SftpWireSession';
import { DEFAULT_SFTP_SERVER_OPTIONS } from '../sftp/server/SftpServerOptions';
import { parseRsyncServerCommand, serveRsync, type RsyncServerCommand } from '@/network/protocols/rsync/RsyncServer';
import type { RsyncTransport } from '@/network/protocols/rsync/RsyncPeer';
import { isInternalSftp, sftpProgramOf, type SftpLaunch, type SftpServicePlan } from './SftpServicePlan';
import { ScpServerSession, parseScpServerCommand, type ScpServerCommand } from '../scp/ScpServerSession';
import { encodeSftpWirePacket, decodeSftpWirePacket } from '../sftp/SftpWireCodec';
import { SshUserContext } from '../SshUserContext';
import { SSH_SERVER_IDENTIFICATION } from '../serverIdentification';
import { SshConnection, type ConnectionChannel } from '../connection/SshConnection';
import { channelAsStream, pipeChannelToStream } from '../connection/ChannelStream';
import { joinWhenReady } from '../forwardRelay';
import {
  decodeDirectTcpip, decodeEnvRequest, decodePtyRequest, decodeStringPayload, decodeTcpipForward, encodeBoundPort,
  encodeExitStatus, encodeForwardedTcpip, type PtyRequestPayload,
} from '../connection/ChannelPayloads';
import { SSH_EXTENDED_DATA_STDERR, SSH_OPEN_ADMINISTRATIVELY_PROHIBITED, SSH_OPEN_CONNECT_FAILED } from '../transport/SshMessageNumbers';
import { signatureAlgorithmsFor, userauthSignedData, verifyUserauthSignature } from '../auth/UserauthSignature';
import { certificateAlgorithmOf, parseCertificateBlob, plainAlgorithmOf } from '../certificate/SshCertificate';
import { certificateKeyEvidence, certificateOfMaterial } from './UserCertificateAdmission';
import {
  keygenBlobDigest, keygenKeyFacts, keygenPrivateKey, sshPublicKeyBlob, sshPublicKeyFromBlob,
} from '@/network/devices/linux/network/SshKeygenMaterial';
import { base64ToBytes, bytesToBase64, bytesToFileText, fileTextToBytes, concatBytes } from '@/crypto/encoding';
import {
  SshTransport, transportLink, type SshServerHostKey, type SshTransportConfig,
} from '../transport/SshTransport';
import type { SshHostKey } from '../SshHostKey';
import type { HostCertificateBinding, ILinuxShell, ISshServerContext, SshTransportPolicy } from './ISshServerContext';
import type { AuthorizedKeyOptions } from '../SshPureUtils';
import { SshShellSession } from './SshShellSession';
import {
  type ISshServerEventBus,
  SshServerEventBus,
} from './SshServerEvent';

interface SessionChannelInfo {
  started: boolean;
  shellSession: SshShellSession | null;
  pty: PtyRequestPayload | null;
  readonly environment: Map<string, string>;
  agent: AgentPort | null;
  readonly stdin: Uint8Array[];
  inputEnded: boolean;
  readonly keyboard: ChannelLines;
}

class ChannelLines {
  private text = '';
  private ended = false;
  private waiter: ((line: string | null) => void) | null = null;

  push(text: string): void {
    this.text += text;
    this.serve();
  }

  end(): void {
    this.ended = true;
    this.serve();
  }

  next(): Promise<string | null> {
    return new Promise((resolve) => {
      this.waiter = resolve;
      this.serve();
    });
  }

  private serve(): void {
    if (this.waiter === null) return;
    const newline = this.text.indexOf('\n');
    if (newline < 0 && !this.ended) return;
    const waiter = this.waiter;
    this.waiter = null;
    if (newline < 0) {
      waiter(null);
      return;
    }
    const line = this.text.slice(0, newline);
    this.text = this.text.slice(newline + 1);
    waiter(line);
  }
}

function decodeStdin(chunks: readonly Uint8Array[]): string {
  const merged = concatBytes(chunks);
  return bytesToFileText(merged);
}

const PREAUTH_COUNT = new WeakMap<object, { value: number }>();

function preauthSlot(ctx: ISshServerContext): { value: number } {
  const scope = ctx.connectionLimitScope ?? ctx;
  let s = PREAUTH_COUNT.get(scope);
  if (!s) { s = { value: 0 }; PREAUTH_COUNT.set(scope, s); }
  return s;
}

export class SshServerHandler {
  private methodEnabled(user: string, clientIp: string, method: 'password' | 'publickey' | 'keyboard-interactive'): boolean {
    const global = method === 'password' ? this.ctx.config.passwordAuthentication
      : method === 'publickey' ? this.ctx.config.pubkeyAuthentication
        : this.ctx.config.kbdInteractiveAuthentication;
    return this.ctx.authMethodEnabled?.(user, clientIp, method) ?? global === true;
  }


  private readonly eventBus: ISshServerEventBus;

  constructor(
    private readonly ctx: ISshServerContext,
    eventBus?: ISshServerEventBus,
  ) {
    // Prefer the bus the context owns (so reactive subscribers attached to
    // the context — logger, throttler — see every event). Fall back to the
    // explicit bus, or allocate a fresh one for self-contained tests.
    this.eventBus = eventBus ?? ctx.events ?? new SshServerEventBus();
  }

  private wallClockMs(): number {
    return this.ctx.nowMs?.() ?? simulationNowMs();
  }

  get events(): ISshServerEventBus {
    return this.eventBus;
  }

  register(conn: TcpConnection, clientIp: string): void {
    conn.setNoDelay?.(true);
    const ms = this.ctx.config.maxStartups;
    if (ms && ms.start > 0) {
      const slot = preauthSlot(this.ctx);
      const n = slot.value;
      let refuse = false;
      if (n >= ms.full) refuse = true;
      else if (n >= ms.start) {
        const p = ms.rate / 100;
        refuse = Math.random() < p;
      }
      if (refuse) {
        conn.close();
        this.eventBus.emit({
          kind: 'client_disconnected',
          user: '', ip: clientIp,
          reason: 'too_many_failures',
          timestamp: this.wallClockMs(),
        });
        return;
      }
    }
    this.eventBus.emit({
      kind: 'client_connected',
      ip: clientIp,
      port: this.ctx.clientPort?.(clientIp),
      timestamp: this.wallClockMs(),
    });
    if (this.ctx.isClientBlocked?.(clientIp)) {
      conn.close();
      this.eventBus.emit({
        kind: 'client_disconnected',
        user: '',
        ip: clientIp,
        reason: 'throttled',
        timestamp: this.wallClockMs(),
      });
      return;
    }
    this.handleConnection(conn, clientIp);
  }

  private serveScp(channel: ConnectionChannel, user: SshUserContext, clientIp: string, command: ScpServerCommand): void {
    const fs = new PermissionCheckingFSDecorator(this.ctx.getFilesystem(user, clientIp), user);
    const openedAt = simulationNowMs();
    this.eventBus.emit({ kind: 'channel_opened', user: user.username, channelType: 'exec' });
    new ScpServerSession(channel, fs, user.homeDirectory, command, (exitCode) => {
      void channel.request('exit-status', encodeExitStatus(exitCode));
      channel.eof();
      channel.close();
      this.eventBus.emit({
        kind: 'channel_closed', user: user.username, channelType: 'exec', durationMs: simulationNowMs() - openedAt,
      });
    }).start();
  }

  private rsyncCommandOf(asked: string): RsyncServerCommand | null {
    return this.ctx.rsyncAccounts?.() ? parseRsyncServerCommand(asked) : null;
  }

  private serveRsync(channel: ConnectionChannel, user: SshUserContext, clientIp: string, command: RsyncServerCommand): void {
    const fs = new PermissionCheckingFSDecorator(this.ctx.getFilesystem(user, clientIp), user);
    const accounts = this.ctx.rsyncAccounts?.();
    if (!accounts) return;
    const openedAt = simulationNowMs();
    this.eventBus.emit({ kind: 'channel_opened', user: user.username, channelType: 'exec' });
    const transport: RsyncTransport = {
      write: (data) => channel.write(data), eof: () => undefined, close: () => undefined,
      onData: (handler) => channel.onData(handler), onEof: (handler) => channel.onEof(handler), onClose: (handler) => channel.onClose(handler),
    };
    void serveRsync(transport, command, { fs, home: user.homeDirectory, uid: user.uid, accounts, nowSeconds: () => Math.floor(this.wallClockMs() / 1000) }).then((exitCode) => {
      void channel.request('exit-status', encodeExitStatus(exitCode));
      channel.eof();
      channel.close();
      this.eventBus.emit({ kind: 'channel_closed', user: user.username, channelType: 'exec', durationMs: simulationNowMs() - openedAt });
    });
  }

  private sftpPlanFor(
    user: SshUserContext, clientIp: string, launch: SftpLaunch, keyOptions: AuthorizedKeyOptions | null,
  ): SftpServicePlan {
    if (this.ctx.sftpService !== undefined) return this.ctx.sftpService(user, clientIp, launch, keyOptions);
    const named = launch.kind === 'subsystem' && launch.name === 'sftp';
    if (!named || this.ctx.subsystemAdmitted?.('sftp', user) === false) return { kind: 'unavailable' };
    return { kind: 'serve', program: 'sftp-server', options: DEFAULT_SFTP_SERVER_OPTIONS, diagnostics: [] };
  }

  private runSftpPlan(channel: ConnectionChannel, user: SshUserContext, clientIp: string, plan: SftpServicePlan): void {
    if (plan.kind === 'serve') {
      this.serveSftp(channel, user, clientIp, plan);
      return;
    }
    if (plan.kind === 'exits') this.finishWith(channel, plan);
    else if (plan.kind === 'runs') void plan.run().then((result) => this.finishWith(channel, result));
  }

  private finishWith(
    channel: ConnectionChannel, result: { readonly stdout: string; readonly stderr: string; readonly exitCode: number },
  ): void {
    if (result.stderr !== '') channel.writeExtended(SSH_EXTENDED_DATA_STDERR, fileTextToBytes(result.stderr));
    if (result.stdout !== '') channel.write(fileTextToBytes(result.stdout));
    void channel.request('exit-status', encodeExitStatus(result.exitCode));
    channel.eof();
    channel.close();
  }

  private serveSftp(
    channel: ConnectionChannel, user: SshUserContext, clientIp: string,
    plan: Extract<SftpServicePlan, { kind: 'serve' }>,
  ): void {
    const fs = new PermissionCheckingFSDecorator(this.ctx.getFilesystem(user, clientIp), user);
    const pid = 2000 + Math.floor(Math.random() * 8000);
    const sftp = new SftpWireSession({
      vfs: fs, userCtx: user, rootPath: this.ctx.sftpSessionRoot?.(user, clientIp) ?? user.homeDirectory,
      accountNames: this.ctx.accountNames?.(), options: plan.options, clientAddress: clientIp,
      log: (_level, text) => this.eventBus.emit({ kind: 'sftp_log', user: user.username, program: plan.program, pid, text }),
    });
    const openedAt = simulationNowMs();
    this.eventBus.emit({ kind: 'channel_opened', user: user.username, channelType: 'sftp' });
    sftp.begin();
    let pending = new Uint8Array(0);
    channel.onData((bytes) => {
      const merged = new Uint8Array(pending.length + bytes.length);
      merged.set(pending);
      merged.set(bytes, pending.length);
      pending = merged;
      while (pending.length >= 4) {
        const length = ((pending[0] << 24) | (pending[1] << 16) | (pending[2] << 8) | pending[3]) >>> 0;
        if (pending.length < 4 + length) return;
        const packet = decodeSftpWirePacket(pending.subarray(0, 4 + length), sftp.version);
        pending = pending.slice(4 + length);
        if (packet !== null) {
          const reply = sftp.handle(packet);
          channel.write(encodeSftpWirePacket(reply, sftp.version));
        }
      }
    });
    channel.onEof(() => { channel.eof(); channel.close(); });
    channel.onClose(() => {
      sftp.finish();
      this.eventBus.emit({
        kind: 'channel_closed', user: user.username, channelType: 'sftp', durationMs: simulationNowMs() - openedAt,
      });
    });
  }

  private handleConnection(rawConn: TcpConnection, clientIp: string): void {
    const transport = new SshTransport(rawConn, {
      role: 'server',
      identification: this.ctx.serverIdentification?.() ?? SSH_SERVER_IDENTIFICATION,
      hostKeys: [
        ...(this.ctx.hostCertificates?.() ?? []).map(certificateHostKey),
        ...[this.ctx.hostKey, ...(this.ctx.additionalHostKeys?.() ?? [])].flatMap(serverHostKeys),
      ],
      ...transportPolicyConfig(this.ctx.transportPolicy?.()),
    });
    const conn = transportLink(transport, rawConn);
    const sessionChannels = new Map<number, SessionChannelInfo>();
    const remoteForwards = new Map<string, () => void>();
    let connection: SshConnection | null = null;
    let userCtx: SshUserContext | null = null;
    let logoutRecorded = false;
    const recordLogoutOnce = (user: string): void => {
      if (logoutRecorded) return;
      logoutRecorded = true;
      this.ctx.recordLogout?.(user, clientIp);
    };
    let authFailures = 0;
    let authRequests = 0;
    let sessionId: Uint8Array | null = null;
    void transport.established.then((outcome) => {
      if ('sessionId' in outcome) {
        sessionId = outcome.sessionId;
        this.ctx.transportEstablished?.(clientIp, outcome.algorithms);
      }
    });
    let pendingInfoResponse: ((responses: readonly string[] | null) => void) | null = null;
    const askKeyboardInteractive: AskKeyboardInteractive = (round) =>
      new Promise((resolve) => {
        pendingInfoResponse = resolve;
        transport.send(encodeUserauthInfoRequest(round));
      });
    const preauth = preauthSlot(this.ctx);
    preauth.value += 1;
    let preauthDecremented = false;
    const decPreauth = () => { if (!preauthDecremented) { preauth.value = Math.max(0, preauth.value - 1); preauthDecremented = true; } };

    const timers = new TimerSet(() => getDefaultScheduler());
    let graceTimer: symbol | null = null;
    let missedAcks = 0;
    const intervalSec = this.ctx.config.clientAliveInterval ?? 0;
    const maxMissed = this.ctx.config.clientAliveCountMax ?? 0;
    const graceSec = this.ctx.config.loginGraceTime ?? 0;
    if (graceSec > 0) {
      graceTimer = timers.setTimeout(() => {
        if (userCtx) return;
        this.eventBus.emit({
          kind: 'client_disconnected',
          user: '',
          ip: clientIp,
          reason: 'auth_grace_timeout',
          timestamp: this.wallClockMs(),
        });
        conn.close();
      }, graceSec * 1000);
    }
    if (intervalSec > 0 && maxMissed > 0) {
      timers.setInterval(() => {
        if (connection === null) return;
        missedAcks += 1;
        if (missedAcks > maxMissed) {
          this.eventBus.emit({
            kind: 'client_disconnected',
            user: userCtx?.username ?? '',
            ip: clientIp,
            reason: 'client-alive-timeout',
            timestamp: this.wallClockMs(),
          });
          conn.close();
          return;
        }
        connection?.sendGlobalRequest('keepalive@openssh.com', undefined, () => { missedAcks = 0; });
      }, intervalSec * 1000);
    }

    // `exec-timeout` on a network CLI's VTY line: the SERVER hangs an idle
    // EXEC session up, exactly as IOS does — the client only ever learns
    // of it by having its socket closed under it. Re-armed on every line,
    // so activity keeps the line alive.
    let idleTimer: ReturnType<TimerSet['setTimeout']> | null = null;
    const rearmExecIdle = (): void => {
      if (idleTimer !== null) timers.clear(idleTimer);
      idleTimer = null;
      const ms = this.ctx.execIdleTimeoutMs?.(userCtx?.username) ?? null;
      if (ms == null || ms <= 0) return;
      idleTimer = timers.setTimeout(() => {
        this.eventBus.emit({
          kind: 'client_disconnected',
          user: userCtx?.username ?? '',
          ip: clientIp,
          reason: 'exec_timeout',
          timestamp: this.wallClockMs(),
        });
        conn.close();
      }, ms);
    };

    conn.onClose((reason) => {
      pendingInfoResponse?.(null);
      pendingInfoResponse = null;
      const closedUser = userCtx?.username ?? null;
      const closedPort = this.ctx.clientPort?.(clientIp);
      if (closedUser !== null) recordLogoutOnce(closedUser);
      timers.clearAll();
      idleTimer = null;
      decPreauth();
      sessionChannels.clear();
      for (const stop of remoteForwards.values()) stop();
      remoteForwards.clear();
      this.eventBus.emit({
        kind: 'client_disconnected',
        user: userCtx?.username ?? authIdentity?.user ?? '',
        ...(userCtx === null && authIdentity !== null ? { validUser: authIdentity.valid } : {}),
        ip: clientIp,
        port: this.ctx.clientPort?.(clientIp),
        authenticated: userCtx !== null,
        ...(transport.peerIdentification === null ? { beforeIdentification: true } : {}),
        ...(transport.peerDisconnect !== null
          ? { receivedDisconnect: { code: transport.peerDisconnect.reason, description: transport.peerDisconnect.description } }
          : {}),
        reason: reason === 'rst' ? 'reset' : 'closed',
        timestamp: this.wallClockMs(),
      });
      const releaseSession = (): void => {
        if (closedUser !== null) this.ctx.connectionClosed?.(closedUser, clientIp, conn.remotePort);
        this.ctx.connectionEnded?.(clientIp, closedPort);
      };
      if (transport.peerDisconnect === null) releaseSession();
      else queueMicrotask(releaseSession);
      userCtx = null;
    });

    const serveConnection = (
      active: SshConnection, user: SshUserContext, keyOptions: AuthorizedKeyOptions | null,
    ): void => {
      active.onChannelOpen('direct-tcpip', (incoming) => {
        const target = decodeDirectTcpip(incoming.payload);
        if (target === null || !this.ctx.openDirectTcpip) {
          incoming.reject(SSH_OPEN_ADMINISTRATIVELY_PROHIBITED, 'open failed');
          return;
        }
        void this.ctx.openDirectTcpip({ user, clientIp, keyOptions, host: target.host, port: target.port })
          .then((outcome) => {
            if (outcome.kind === 'prohibited') {
              incoming.reject(SSH_OPEN_ADMINISTRATIVELY_PROHIBITED, 'open failed');
              return;
            }
            if (outcome.kind !== 'open') {
              incoming.reject(SSH_OPEN_CONNECT_FAILED, outcome.reason);
              return;
            }
            pipeChannelToStream(incoming.accept(), outcome.stream);
          });
      });
      active.onGlobalRequest((request) => {
        const forward = decodeTcpipForward(request.payload);
        if (request.name === 'cancel-tcpip-forward' && forward !== null) {
          const key = `${forward.address}:${forward.port}`;
          const stop = remoteForwards.get(key);
          remoteForwards.delete(key);
          stop?.();
          request.reply(stop !== undefined);
          return;
        }
        if (request.name !== 'tcpip-forward' || forward === null || !this.ctx.openRemoteForward) {
          request.reply(false);
          return;
        }
        if (remoteForwards.has(`${forward.address}:${forward.port}`)) {
          request.reply(false);
          return;
        }
        const outcome = this.ctx.openRemoteForward({
          user, clientIp, keyOptions, bindAddress: forward.address, port: forward.port,
          onConnection: (stream) => {
            const opened = active.openChannel('forwarded-tcpip', encodeForwardedTcpip({
              connectedAddress: forward.address, connectedPort: outcome.kind === 'listening' ? outcome.port : forward.port,
              originatorAddress: stream.remoteIp, originatorPort: stream.remotePort,
            })).then((channel) => channelAsStream(channel, {
              localIp: stream.localIp, localPort: stream.localPort, remoteIp: stream.remoteIp, remotePort: stream.remotePort,
            }), () => null);
            joinWhenReady(stream, opened);
          },
        });
        if (outcome.kind !== 'listening') {
          request.reply(false);
          return;
        }
        remoteForwards.set(`${forward.address}:${outcome.port}`, outcome.stop);
        request.reply(true, forward.port === 0 ? encodeBoundPort(outcome.port) : undefined);
      });
      active.onChannelOpen('session', (incoming) => {
        if (sessionChannels.size >= this.ctx.config.maxSessions) {
          this.eventBus.emit({
            kind: 'auth_failure',
            port: this.ctx.clientPort?.(clientIp),
            user: user.username,
            reason: 'max_sessions',
            ip: clientIp,
            method: 'open_channel',
          });
          incoming.reject(SSH_OPEN_ADMINISTRATIVELY_PROHIBITED, 'open failed');
          return;
        }
        const channel = incoming.accept();
        const info: SessionChannelInfo = { started: false, shellSession: null, pty: null, environment: new Map(), agent: null, stdin: [], inputEnded: false, keyboard: new ChannelLines() };
        sessionChannels.set(channel.localId, info);
        channel.onData((bytes) => {
          if (!info.started) info.stdin.push(bytes);
          else info.keyboard.push(decodeStdin([bytes]));
        });
        channel.onEof(() => {
          info.inputEnded = true;
          info.keyboard.end();
        });
        channel.onClose(() => {
          info.keyboard.end();
          sessionChannels.delete(channel.localId);
        });
        const runCommand = (command: string, environment: ReadonlyMap<string, string>, stdin: string | undefined): void => {
          if (info.pty !== null) this.ctx.attachTerminal?.(user.username, clientIp);
          const shell = this.ctx.getShell(user, user.homeDirectory, {
            clientIp,
            clientPort: this.ctx.clientPort?.(clientIp),
            exec: { environment, pty: info.pty, keyOptions },
            ...(info.agent === null ? {} : { agent: info.agent }),
          });
          const sessionStart = simulationNowMs();
          this.eventBus.emit({ kind: 'channel_opened', user: user.username, channelType: 'exec' });
          void shell.execute(command, undefined, stdin).then((started) => this.converse(channel, info, shell, stdin, started)).then((result) => {
            const held = shell.takeSessionHold?.() ?? 0;
            if (held > 0) this.ctx.holdSession?.(user, clientIp, held);
            for (const { fd, text } of result.chunks ?? [{ fd: 1, text: result.stdout }, { fd: 2, text: result.stderr }]) {
              if (fd === 1) channel.write(text);
              else channel.writeExtended(SSH_EXTENDED_DATA_STDERR, text);
            }
            void channel.request('exit-status', encodeExitStatus(result.exitCode));
            channel.eof();
            channel.close();
            shell.dispose?.();
            this.eventBus.emit({
              kind: 'channel_closed',
              user: user.username,
              channelType: 'exec',
              durationMs: simulationNowMs() - sessionStart,
            });
          });
        };
        channel.onRequest((request) => {
          switch (request.name) {
            case 'env': {
              const variable = decodeEnvRequest(request.payload);
              const accepted = variable !== null
                && (this.ctx.acceptsEnvironment?.(variable.name) ?? /^(LANG|LC_[A-Z_]+)$/.test(variable.name));
              if (accepted) info.environment.set(variable.name, variable.value);
              request.reply(accepted);
              return;
            }
            case AGENT_FORWARDING_REQUEST: {
              const permitted = info.started === false
                && this.ctx.agentForwardingPermitted?.(user, clientIp, keyOptions) === true;
              if (permitted) info.agent = new ChannelAgentPort(() => active.openChannel(AGENT_CHANNEL_TYPE));
              request.reply(permitted);
              return;
            }
            case 'pty-req': {
              const pty = decodePtyRequest(request.payload);
              const permitted = pty !== null && this.ctx.ptyPermitted?.(user, clientIp, keyOptions) !== false;
              if (permitted) info.pty = pty;
              request.reply(permitted);
              return;
            }
            case 'exec': {
              const asked = decodeStringPayload(request.payload);
              if (asked === null || info.started) {
                request.reply(false);
                return;
              }
              info.started = true;
              request.reply(true);
              const forced = this.ctx.forcedCommand?.(user, clientIp, keyOptions) ?? null;
              if (forced !== null && isInternalSftp(forced)) {
                channel.write('This service allows sftp connections only.\n');
                void channel.request('exit-status', encodeExitStatus(1));
                channel.eof();
                channel.close();
                return;
              }
              const refusedShell = this.ctx.loginShellRefusal?.(user, clientIp) ?? null;
              if (refusedShell !== null) {
                channel.write(refusedShell.output);
                void channel.request('exit-status', encodeExitStatus(refusedShell.exitCode));
                channel.eof();
                channel.close();
                return;
              }
              if (forced === null && sftpProgramOf(asked) === 'sftp-server') {
                const plan = this.sftpPlanFor(user, clientIp, { kind: 'command', command: asked }, keyOptions);
                if (plan.kind !== 'unavailable') {
                  this.runSftpPlan(channel, user, clientIp, plan);
                  return;
                }
              }
              const scpCommand = forced === null ? parseScpServerCommand(asked, /windows/i.test(this.ctx.serverIdentification?.() ?? '')) : null;
              if (scpCommand !== null) {
                this.serveScp(channel, user, clientIp, scpCommand);
                return;
              }
              const rsyncCommand = forced === null ? this.rsyncCommandOf(asked) : null;
              if (rsyncCommand !== null) {
                this.serveRsync(channel, user, clientIp, rsyncCommand);
                return;
              }
              const command = forced === null ? asked : this.ctx.originalCommandLine?.(forced, asked) ?? forced;
              const environment = forced === null || asked === '' ? info.environment : new Map([...info.environment, ['SSH_ORIGINAL_COMMAND', asked]]);
              runCommand(command, environment, info.stdin.length === 0 ? undefined : decodeStdin(info.stdin));
              return;
            }
            case 'subsystem': {
              const name = decodeStringPayload(request.payload);
              const plan = info.started ? { kind: 'unavailable' } as SftpServicePlan
                : this.sftpPlanFor(user, clientIp, { kind: 'subsystem', name }, keyOptions);
              if (plan.kind === 'unavailable') {
                request.reply(false);
                return;
              }
              info.started = true;
              request.reply(true);
              this.runSftpPlan(channel, user, clientIp, plan);
              return;
            }
            case 'shell': {
              if (info.started) {
                request.reply(false);
                return;
              }
              info.started = true;
              request.reply(true);
              const forcedShell = this.ctx.forcedCommand?.(user, clientIp, keyOptions) ?? null;
              const refusedLogin = forcedShell !== null && isInternalSftp(forcedShell) ? null : this.ctx.loginShellRefusal?.(user, clientIp) ?? null;
              if (refusedLogin !== null) {
                channel.write(refusedLogin.output);
                void channel.request('exit-status', encodeExitStatus(refusedLogin.exitCode));
                channel.eof();
                channel.close();
                return;
              }
              if (forcedShell !== null && isInternalSftp(forcedShell)) {
                channel.write('This service allows sftp connections only.\n');
                void channel.request('exit-status', encodeExitStatus(1));
                channel.eof();
                channel.close();
                return;
              }
              const piped = info.stdin.length === 0 ? undefined : decodeStdin(info.stdin);
              if (forcedShell !== null) {
                runCommand(forcedShell, info.environment, piped);
                return;
              }
              if (info.inputEnded && info.pty === null && this.ctx.shellReadsScripts === true) {
                const motd = this.ctx.getMotd({ user: user.username, ip: clientIp, port: this.ctx.clientPort?.(clientIp) });
                if (motd.trim() !== '') channel.write(endedLine(motd));
                runCommand(piped ?? '', info.environment, '');
                return;
              }
              if (info.pty !== null) this.ctx.attachTerminal?.(user.username, clientIp);
              const shell = this.ctx.getShell(user, user.homeDirectory, {
                interactive: true,
                clientIp,
                clientPort: this.ctx.clientPort?.(clientIp),
                ...(info.agent === null ? {} : { agent: info.agent }),
              });
              info.shellSession = new SshShellSession(channel, info.pty, {
                shell,
                interactive: this.ctx.createInteractiveShell?.(user) ?? null,
                motd: `${this.ctx.getMotd({ user: user.username, ip: clientIp, port: this.ctx.clientPort?.(clientIp) })}${shell.greeting ?? ''}`,
                user,
                rearmIdle: rearmExecIdle,
                opened: () => this.eventBus.emit({ kind: 'channel_opened', user: user.username, channelType: 'shell' }),
                closed: (durationMs) => {
                  this.eventBus.emit({
                    kind: 'channel_closed', user: user.username, channelType: 'shell', durationMs,
                  });
                  recordLogoutOnce(user.username);
                },
              });
              info.shellSession.start();
              return;
            }
            default:
              if (info.shellSession !== null) info.shellSession.handleRequest(request);
              else request.reply(false);
          }
        });
      });
    };

    let required = new RequiredAuthentication([], () => true);
    let authIdentity: { readonly user: string; readonly service: string; readonly valid: boolean } | null = null;
    const disconnect = this.ctx.maxAuthTriesDisconnect;
    const endAuthentication = (): void => {
      if (disconnect) transport.disconnect(SSH_DISCONNECT_PROTOCOL_ERROR, disconnect);
      else transport.close();
    };
    const reportMaxTries = (request: UserauthRequest): void => {
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user: request.user,
        reason: 'max_auth_tries',
        ip: clientIp,
        method: request.method,
      });
    };
    transport.onMessage((payload) => {
      if (payload[0] === SSH_MSG_USERAUTH_INFO_RESPONSE) {
        const deliver = pendingInfoResponse;
        pendingInfoResponse = null;
        deliver?.(decodeUserauthInfoResponse(payload) ?? []);
        return;
      }
      if (payload[0] !== SSH_MSG_USERAUTH_REQUEST || userCtx) return;
      const request = decodeUserauthRequest(payload);
      if (request === null) {
        transport.disconnect(SSH_DISCONNECT_PROTOCOL_ERROR, 'Packet corrupt');
        return;
      }
      if (authIdentity === null) {
        authIdentity = { user: request.user, service: request.service, valid: this.passesGetpwnamallow(request.user, clientIp) };
        const banner = this.ctx.bannerFor?.(request.user, clientIp) ?? this.ctx.getBanner?.() ?? null;
        if (banner) transport.send(encodeUserauthBanner(banner));
        required = this.ctx.requiredAuthentication?.(request.user, clientIp) ?? required;
        const peer = { ip: clientIp, port: this.ctx.clientPort?.(clientIp) };
        for (const list of required.skipped) {
          this.eventBus.emit({ kind: 'auth_log', level: 'info', peer, text: `Authentication methods list "${list}" contains disabled method, skipping [preauth]` });
        }
        if (required.impossible) {
          this.eventBus.emit({ kind: 'auth_log', level: 'error', peer, text: 'No AuthenticationMethods left after eliminating disabled methods [preauth]' });
          transport.disconnect(SSH_DISCONNECT_PROTOCOL_ERROR, 'no authentication methods enabled');
          return;
        }
      } else if (authIdentity.user !== request.user || authIdentity.service !== request.service) {
        transport.disconnect(SSH_DISCONNECT_PROTOCOL_ERROR,
          `Change of username or service not allowed: (${authIdentity.user},${authIdentity.service}) -> `
          + `(${request.user},${request.service})`);
        return;
      }
      pendingInfoResponse?.(null);
      pendingInfoResponse = null;
      const cap = this.ctx.maxAuthTriesFor?.(request.user, clientIp) ?? this.ctx.config.maxAuthTries;
      authRequests += 1;
      const penaltyFree = authRequests === 1 && request.method === 'none';
      if (authFailures >= cap) {
        reportMaxTries(request);
        endAuthentication();
        return;
      }
      void this.handleAuth(userauthPayload(request), clientIp, askKeyboardInteractive, authRequests === 1, sessionId, required)
        .then((result) => {
          if (!transport.isOpen) return;
          if ('banner' in result && result.banner !== undefined) transport.send(encodeUserauthBanner(result.banner));
          if ('pkOk' in result && 'publicKeyBlob' in request) {
            transport.send(encodeUserauthPkOk(request.algorithm, request.publicKeyBlob));
            return;
          }
          if (result.ok) {
            userCtx = result.userCtx;
            transport.send(USERAUTH_SUCCESS);
            transport.markAuthenticated();
            connection = new SshConnection(transport);
            serveConnection(connection, result.userCtx, result.keyOptions);
            this.ctx.recordLogin(result.userCtx.username, clientIp, transport.negotiatedAlgorithms());
            timers.clear(graceTimer);
            graceTimer = null;
            decPreauth();
            return;
          }
          const partial = 'partial' in result;
          if (!penaltyFree && !partial) authFailures += 1;
          if (authFailures >= cap) {
            reportMaxTries(request);
            endAuthentication();
            return;
          }
          const available = this.ctx.availableMethodsFor?.(request.user, clientIp) ?? this.ctx.auth.getAvailableMethods();
          transport.send(encodeUserauthFailure(available.filter((method) => required.allows(method)), partial));
        });
    });

  }

  private async converse(
    channel: ConnectionChannel, info: SessionChannelInfo, shell: ILinuxShell, stdin: string | undefined,
    started: Awaited<ReturnType<ILinuxShell['execute']>>,
  ): Promise<Awaited<ReturnType<ILinuxShell['execute']>>> {
    if (started.pendingInput === undefined || shell.provideInput === undefined) return started;
    if (stdin !== undefined) info.keyboard.push(stdin);
    let result = started;
    while (result.pendingInput !== undefined) {
      channel.write(`${endedLine(result.stdout)}${result.pendingInput.promptText.replace(/\s*$/, ' ')}`);
      const answer = await info.keyboard.next();
      channel.write('\n');
      if (answer === null) return { stdout: shell.refuseInput?.() ?? '', stderr: '', exitCode: 1 };
      result = await shell.provideInput(answer);
    }
    return result;
  }

  private passesGetpwnamallow(user: string, clientIp: string): boolean {
    return this.ctx.buildUserContext(user) !== null
      && (this.ctx.userPolicyRefusal?.(user, clientIp) ?? null) === null
      && this.ctx.accountLocked?.(user) !== true;
  }

  private mayConverse(user: string, clientIp: string): boolean {
    return this.passesGetpwnamallow(user, clientIp) && this.ctx.isClientBlocked?.(clientIp, user) !== true
      && (user !== 'root' || (this.ctx.rootMayLogIn?.('password') ?? this.ctx.config.permitRootLogin));
  }

  private announcePolicyRefusal(user: string, clientIp: string): void {
    const reason = this.ctx.userPolicyRefusal?.(user, clientIp) ?? null;
    if (reason === null) return;
    this.eventBus.emit({
      kind: 'auth_policy_refused', user, ip: clientIp, reason, port: this.ctx.clientPort?.(clientIp),
    });
  }

  private async handleAuth(
    payload: Record<string, unknown>,
    clientIp: string,
    askKeyboardInteractive: AskKeyboardInteractive,
    firstRequest: boolean,
    sessionId: Uint8Array | null,
    required: RequiredAuthentication,
  ): Promise<
    | { ok: false; banner?: string }
    | { ok: false; pkOk: true }
    | { ok: false; partial: true }
    | { ok: true; userCtx: SshUserContext; keyOptions: AuthorizedKeyOptions | null }
  > {
    const user = (payload.user as string | undefined) ?? '';
    const peer: SshPeer = { ip: clientIp, port: this.ctx.clientPort?.(clientIp) };
    const credentialless = payload.method === 'none';
    const userExists = this.ctx.buildUserContext(user) !== null;
    if (firstRequest && userExists) this.announcePolicyRefusal(user, clientIp);
    if (firstRequest && !userExists) {
      this.eventBus.emit({
        kind: 'auth_invalid_user',
        user,
        ip: clientIp,
        port: this.ctx.clientPort?.(clientIp),
        timestamp: this.wallClockMs(),
      });
    }
    const emptyPasswordProbe = credentialless && this.ctx.permitEmptyPasswords?.() === true
      && (this.ctx.availableMethodsFor?.(user, clientIp) ?? this.ctx.auth.getAvailableMethods()).includes('password');
    if (credentialless && userExists && !(this.ctx.auth.acceptsWithoutCredential?.(user) ?? false)) return { ok: false };
    if (credentialless && !userExists && !emptyPasswordProbe) return { ok: false };
    if (!credentialless && !required.allows(String(payload.method))) return { ok: false };
    let password = (payload.password as string | undefined) ?? '';
    let conversed: boolean | null = null;
    let responses: readonly string[] | null = null;
    const challenge = payload.method === 'keyboard-interactive'
      ? this.ctx.auth.keyboardInteractive?.(peer) ?? null
      : null;
    if (payload.method === 'keyboard-interactive') {
      if (!challenge) return { ok: false };
      if (challenge.converse !== undefined && this.mayConverse(user, clientIp)) {
        let answered = '';
        conversed = await challenge.converse(user, async (round) => {
          const replies = await askKeyboardInteractive(round);
          if (answered === '') answered = replies?.[0] ?? '';
          return replies;
        });
        responses = [answered];
      } else {
        responses = await askKeyboardInteractive(challenge);
      }
      if (responses === null) return { ok: false };
      password = responses[0] ?? '';
    }
    const method = challenge ? `keyboard-interactive/${challenge.device}` : payload.method as string | undefined;
    const passwordBacked = payload.method === 'password' || challenge !== null;

    // Reactive throttler check: refuse before consulting auth.
    if (this.ctx.isClientBlocked?.(clientIp, user)) {
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: 'throttled',
        ip: clientIp,
        method,
      });
      return { ok: false };
    }

    // Root-login policy is a separate reason from a generic auth failure.
    const rootAllowed = this.ctx.rootMayLogIn?.('password') ?? this.ctx.config.permitRootLogin;
    if (user === 'root' && method !== 'publickey' && !rootAllowed) {
      if (passwordBacked && !credentialless && !challenge) {
        await this.ctx.auth.authenticateDecoy?.(user, password, peer);
      }
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: 'root_login_disabled',
        ip: clientIp,
        method,
      });
      this.ctx.recordAuthFailure?.(user, clientIp, method === 'publickey' ? method : 'root login disabled');
      return { ok: false };
    }

    const policyRefusal = userExists ? this.ctx.userPolicyRefusal?.(user, clientIp) ?? null : null;
    if (policyRefusal !== null) {
      if (passwordBacked && !credentialless && !challenge) {
        await this.ctx.auth.authenticateDecoy?.(user, password, peer);
      }
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: 'user_not_allowed',
        ip: clientIp,
        method,
        validUser: false,
      });
      this.ctx.recordAuthFailure?.(user, clientIp, method === 'publickey' ? method : policyRefusal);
      return { ok: false };
    }

    if (this.ctx.accountLocked?.(user)) {
      this.eventBus.emit({
        kind: 'auth_policy_refused', user, ip: clientIp, reason: 'account locked',
        port: this.ctx.clientPort?.(clientIp),
      });
      this.ctx.recordAuthFailure?.(user, clientIp, method === 'publickey' ? method : 'account locked');
      return { ok: false };
    }

    if (!userExists) {
      if (passwordBacked && !credentialless && !challenge) {
        await this.ctx.auth.authenticateDecoy?.(user, password, peer);
      }
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: 'invalid_user',
        ip: clientIp,
        method,
        validUser: false,
      });
      if (!credentialless) this.ctx.recordAuthFailure?.(user, clientIp, 'invalid user');
      return { ok: false };
    }

    // PermitEmptyPasswords gate (cheaper than calling the user DB).
    if (
      passwordBacked &&
      password.length === 0 &&
      this.ctx.permitEmptyPasswords?.() === false
    ) {
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: 'empty_password_disabled',
        ip: clientIp,
        method,
      });
      return { ok: false };
    }

    let success = false;
    let keyOptions: AuthorizedKeyOptions | null = null;
    let authenticatedKey: string | null = null;
    let rootRefusedAfterKey = false;
    if (credentialless) {
      success = this.ctx.auth.acceptsWithoutCredential?.(user) ?? false;
    } else if (challenge && conversed !== null) {
      success = conversed;
    } else if (challenge && responses) {
      success = challenge.verifyAsync ? await challenge.verifyAsync(user, responses) : challenge.verify(user, responses);
    } else if (method === 'password') {
      success = this.methodEnabled(user, clientIp, 'password') && (
        this.ctx.auth.checkPasswordAsync
          ? await this.ctx.auth.checkPasswordAsync(user, password, peer)
          : this.ctx.auth.checkPassword(user, password)
      );
    } else if (method === 'publickey') {
      const offered = (payload.publicKey as string) ?? '';
      let keyAdmitted: boolean;
      if (this.ctx.admittedKey) {
        const admitted = this.ctx.admittedKey(user, offered, { ip: clientIp });
        rootRefusedAfterKey = user === 'root'
          && !(this.ctx.rootMayLogIn?.('publickey', admitted?.options?.command !== undefined) ?? true);
        keyAdmitted = this.methodEnabled(user, clientIp, 'publickey') && admitted !== null;
        keyOptions = admitted?.options ?? null;
      } else {
        keyAdmitted = this.methodEnabled(user, clientIp, 'publickey') && this.ctx.auth.checkPublicKey(user, offered);
      }
      const signature = payload.signature as string | undefined;
      if (signature === undefined && keyAdmitted) return { ok: false, pkOk: true };
      success = keyAdmitted && signature !== undefined
        && signatureProvesKey(sessionId, user, String(payload.algorithm ?? ''), offered, signature);
      authenticatedKey = offered;
      if (success && rootRefusedAfterKey) {
        this.eventBus.emit({ kind: 'auth_policy_refused', user, ip: clientIp, reason: 'PermitRootLogin', port: this.ctx.clientPort?.(clientIp) });
        success = false;
      }
    }
    if (!success) {
      if (method === 'publickey' && payload.signature === undefined) {
        this.eventBus.emit({
          kind: 'auth_failure', port: this.ctx.clientPort?.(clientIp), user, reason: 'publickey_query', ip: clientIp, method,
        });
        this.ctx.recordAuthFailure?.(user, clientIp, 'publickey');
        return { ok: false };
      }
      this.eventBus.emit({
        kind: 'auth_failure',
        port: this.ctx.clientPort?.(clientIp),
        user,
        reason: passwordBacked ? 'wrong_password' : 'wrong_key',
        ip: clientIp,
        method,
        ...(method === 'publickey' && authenticatedKey !== null ? keyEvidence(authenticatedKey) : {}),
      });
      this.ctx.recordAuthFailure?.(user, clientIp, method ?? 'unknown');
      return { ok: false };
    }

    if (!credentialless && !required.complete(String(payload.method), challenge?.device)) {
      this.eventBus.emit({
        kind: 'auth_log', level: payload.method === 'password' ? 'info' : 'verbose', peer,
        text: `Partial ${method ?? 'unknown'} for ${user} from ${clientIp} port ${peer.port ?? 0} ssh2${authenticatedKey === null ? '' : partialKeySuffix(authenticatedKey)}`,
      });
      return { ok: false, partial: true };
    }

    const lifecycle: AccountLifecycleVerdict =
      this.ctx.auth.checkAccountLifecycle?.(user, peer) ?? { ok: true };
    if (!lifecycle.ok) {
      this.eventBus.emit({
        kind: 'auth_failure',
        port: peer.port,
        user,
        reason: lifecycle.kind === 'account-expired' ? 'account_expired'
          : lifecycle.kind === 'pam-denied' ? 'pam_account_denied' : 'password_expired',
        ip: clientIp,
        method,
        ...('detail' in lifecycle && lifecycle.detail !== undefined ? { detail: lifecycle.detail } : {}),
      });
      this.ctx.recordAuthFailure?.(user, clientIp, lifecycle.kind);
      const banner = lifecycle.messages?.join('') ?? '';
      return banner === '' ? { ok: false } : { ok: false, banner };
    }

    this.eventBus.emit({
      kind: 'auth_success',
      user,
      method: method ?? 'unknown',
      ip: clientIp,
      port: this.ctx.clientPort?.(clientIp),
      timestamp: this.wallClockMs(),
      ...(authenticatedKey === null ? {} : keyEvidence(authenticatedKey)),
    });
    const userCtx =
      this.ctx.buildUserContext(user) ??
      new SshUserContext(user, 1000, 1000, [], `/home/${user}`);
    return { ok: true, userCtx, keyOptions };
  }
}

function signatureProvesKey(
  sessionId: Uint8Array | null, user: string, algorithm: string, publicKey: string, signature: string,
): boolean {
  if (sessionId === null) return false;
  try {
    const blob = base64ToBytes(publicKey);
    const certificate = parseCertificateBlob(blob);
    if (certificate !== null) {
      const signed = signatureAlgorithmsFor(certificate.subject).map(certificateAlgorithmOf);
      const plain = plainAlgorithmOf(algorithm);
      if (plain === null || !signatureAlgorithmsFor(certificate.subject).includes(plain) || !signed.includes(algorithm)) return false;
      return verifyUserauthSignature(
        sshPublicKeyBlob(certificate.subject), plain, base64ToBytes(signature), userauthSignedData(sessionId, user, algorithm, blob));
    }
    const key = sshPublicKeyFromBlob(blob);
    if (key === null || !signatureAlgorithmsFor(key).includes(algorithm)) return false;
    return verifyUserauthSignature(
      blob, algorithm, base64ToBytes(signature), userauthSignedData(sessionId, user, algorithm, blob));
  } catch {
    return false;
  }
}

function keyEvidence(publicKey: string): ReturnType<typeof certificateKeyEvidence> | { keyType: string; keyFingerprint: string } | Record<string, never> {
  const certificate = certificateOfMaterial(publicKey);
  if (certificate !== null) return certificateKeyEvidence(certificate);
  const algorithm = (() => {
    try { return sshPublicKeyFromBlob(base64ToBytes(publicKey))?.algorithm ?? null; } catch { return null; }
  })();
  const fingerprint = keygenBlobDigest(publicKey, 'sha256');
  if (algorithm === null || fingerprint === null) return {};
  return { keyType: keygenKeyFacts(`${algorithm} ${publicKey}`).label, keyFingerprint: fingerprint };
}

function partialKeySuffix(publicKey: string): string {
  const evidence = keyEvidence(publicKey);
  return 'keyType' in evidence ? `: ${evidence.keyType} ${evidence.keyFingerprint}` : '';
}

function userauthPayload(request: UserauthRequest): Record<string, unknown> {
  const payload: Record<string, unknown> = { user: request.user, method: request.method };
  if ('password' in request) payload.password = request.password;
  if ('publicKeyBlob' in request) {
    payload.algorithm = request.algorithm;
    payload.publicKey = bytesToBase64(request.publicKeyBlob);
    if (request.signature) payload.signature = bytesToBase64(request.signature);
  }
  return payload;
}

function transportPolicyConfig(policy: SshTransportPolicy | undefined): Partial<SshTransportConfig> {
  return {
    ...(policy?.algorithms === undefined ? {} : { algorithms: policy.algorithms }),
    ...(policy?.groupExchangeMinBits === undefined ? {} : { groupExchangeMinBits: policy.groupExchangeMinBits }),
    ...(policy?.extInfo === undefined ? {} : { extInfo: policy.extInfo }),
  };
}

const HOST_KEY_SIGNATURES: Readonly<Record<string, readonly string[]>> = {
  'ssh-rsa': ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa'],
};

function certificateHostKey(binding: HostCertificateBinding): SshServerHostKey {
  const { certificate, hostKey } = binding;
  return {
    algorithms: signatureAlgorithmsFor(certificate.subject).map(certificateAlgorithmOf),
    load: () => {
      const privateKey = keygenPrivateKey(hostKey.privateKeyBlob);
      return privateKey === null ? null : { publicKeyBlob: certificate.blob, privateKey };
    },
  };
}

function serverHostKeys(hostKey: SshHostKey): SshServerHostKey[] {
  return [{
    algorithms: HOST_KEY_SIGNATURES[hostKey.algorithm] ?? [hostKey.algorithm],
    load: () => {
      const privateKey = keygenPrivateKey(hostKey.privateKeyBlob);
      return privateKey === null ? null : { publicKeyBlob: base64ToBytes(hostKey.publicKey), privateKey };
    },
  }];
}
